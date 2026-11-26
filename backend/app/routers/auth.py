"""Authentication, registration, JWT refresh rotation, logout, and student profile endpoints."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import get_settings
from app.database import get_db
from app.models import RefreshSession, Role, User
from app.schemas import (
    LogoutRequest,
    MessageResponse,
    PasswordChange,
    RefreshRequest,
    TokenPair,
    UserLogin,
    UserOut,
    UserRegister,
    UserUpdate,
)
from app.security import (
    create_access_token,
    create_refresh_token,
    get_current_user,
    get_optional_user,
    hash_password,
    hash_refresh_token,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["Auth"])
settings = get_settings()


async def _issue_token_pair(user: User, db: AsyncSession) -> TokenPair:
    raw_refresh, token_hash, expires_at = create_refresh_token()
    session_row = RefreshSession(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=expires_at,
    )
    db.add(session_row)
    await db.commit()

    access = create_access_token(user.id, user.role.code)
    return TokenPair(
        access_token=access,
        refresh_token=raw_refresh,
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserOut.model_validate(user),
    )


@router.post("/register", response_model=TokenPair, status_code=status.HTTP_201_CREATED, summary="Регистрация студента")
async def register(payload: UserRegister, db: AsyncSession = Depends(get_db)):
    existing = await db.execute(select(User).where(User.email == payload.email.lower()))
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пользователь с таким email уже зарегистрирован.",
        )

    role_res = await db.execute(select(Role).where(Role.code == "student"))
    student_role = role_res.scalar_one_or_none()
    if not student_role:
        student_role = Role(code="student", name="Студент")
        db.add(student_role)
        await db.flush()

    user = User(
        email=payload.email.lower(),
        password_hash=hash_password(payload.password),
        full_name=payload.full_name.strip(),
        student_group=payload.student_group.strip() if payload.student_group else None,
        institute=payload.institute.strip() if payload.institute else None,
        faculty=payload.faculty.strip() if payload.faculty else None,
        department=payload.department.strip() if payload.department else None,
        role_id=student_role.id,
        is_active=True,
    )
    db.add(user)
    await db.flush()

    loaded = await db.execute(select(User).options(selectinload(User.role)).where(User.id == user.id))
    user_with_role = loaded.scalar_one()
    return await _issue_token_pair(user_with_role, db)


@router.post("/login", response_model=TokenPair, summary="Вход по email и паролю")
async def login(payload: UserLogin, db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(User).options(selectinload(User.role)).where(User.email == payload.email.lower())
    )
    user = res.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Учетная запись отключена.",
        )
    return await _issue_token_pair(user, db)


@router.post("/token", response_model=TokenPair, summary="OAuth2 Password вход для Swagger UI")
async def login_swagger_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(User).options(selectinload(User.role)).where(User.email == form_data.username.lower())
    )
    user = res.scalar_one_or_none()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Неверный email или пароль.",
        )
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Учетная запись отключена.")
    return await _issue_token_pair(user, db)


@router.post("/refresh", response_model=TokenPair, summary="Обновление пары JWT-токенов")
async def refresh_tokens(payload: RefreshRequest, db: AsyncSession = Depends(get_db)):
    token_hash = hash_refresh_token(payload.refresh_token)
    res = await db.execute(
        select(RefreshSession)
        .options(selectinload(RefreshSession.user).selectinload(User.role))
        .where(RefreshSession.token_hash == token_hash)
    )
    session_row = res.scalar_one_or_none()
    now = datetime.now(timezone.utc)

    if (
        not session_row
        or session_row.revoked_at is not None
        or session_row.expires_at <= now
        or not session_row.user.is_active
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh-токен недействителен или отозван.",
        )

    # Rotate refresh token
    session_row.revoked_at = now
    return await _issue_token_pair(session_row.user, db)


@router.post("/logout", response_model=MessageResponse, summary="Выход из аккаунта с отзывом сессии")
async def logout(
    payload: LogoutRequest,
    current_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    if payload.refresh_token:
        token_hash = hash_refresh_token(payload.refresh_token)
        stmt = select(RefreshSession).where(RefreshSession.token_hash == token_hash)
        if current_user is not None:
            stmt = stmt.where(RefreshSession.user_id == current_user.id)
        res = await db.execute(stmt)
        row = res.scalar_one_or_none()
        if row and row.revoked_at is None:
            row.revoked_at = now
    elif current_user is not None:
        res = await db.execute(
            select(RefreshSession).where(
                RefreshSession.user_id == current_user.id,
                RefreshSession.revoked_at.is_(None),
            )
        )
        for row in res.scalars().all():
            row.revoked_at = now
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Не указан токен для завершения сессии.",
        )

    await db.commit()
    return MessageResponse(message="Выход выполнен, сессия успешно завершена.")


@router.post("/change-password", response_model=MessageResponse, summary="Смена пароля с отзывом refresh-сессий")
async def change_password(
    payload: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Текущий пароль указан неверно.",
        )

    current_user.password_hash = hash_password(payload.new_password)

    now = datetime.now(timezone.utc)
    sessions_res = await db.execute(
        select(RefreshSession).where(
            RefreshSession.user_id == current_user.id,
            RefreshSession.revoked_at.is_(None),
        )
    )
    for session_row in sessions_res.scalars().all():
        session_row.revoked_at = now

    await db.commit()
    return MessageResponse(message="Пароль изменен. Все refresh-сессии отозваны.")


@router.get("/me", response_model=UserOut, summary="Текущий пользователь")
async def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.patch("/me", response_model=UserOut, summary="Обновление академического профиля пользователя")
async def update_me(
    payload: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.student_group is not None:
        current_user.student_group = payload.student_group.strip() or None
    if payload.institute is not None:
        current_user.institute = payload.institute.strip() or None
    if payload.faculty is not None:
        current_user.faculty = payload.faculty.strip() or None
    if payload.department is not None:
        current_user.department = payload.department.strip() or None

    await db.commit()
    await db.refresh(current_user)
    res = await db.execute(select(User).options(selectinload(User.role)).where(User.id == current_user.id))
    return UserOut.model_validate(res.scalar_one())
