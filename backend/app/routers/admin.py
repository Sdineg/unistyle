"""Admin-only endpoints protected by RBAC role verification."""

from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import GeneratedFile, Project, ProjectAsset, RefreshSession, Role, User
from app.schemas import AdminStatsOut, AdminUserUpdate, UserOut
from app.security import require_admin

router = APIRouter(prefix="/admin", tags=["Admin (RBAC)"])


@router.get("/users", response_model=list[UserOut], summary="Список зарегистрированных пользователей (только admin)")
async def admin_list_users(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(User)
        .options(selectinload(User.role))
        .order_by(desc(User.created_at))
        .limit(limit)
        .offset(offset)
    )
    return [UserOut.model_validate(u) for u in res.scalars().all()]


@router.patch(
    "/users/{user_id}",
    response_model=UserOut,
    summary="Изменить статус или роль пользователя (только admin)",
)
async def admin_update_user(
    user_id: uuid.UUID,
    payload: AdminUserUpdate,
    current_admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(User).options(selectinload(User.role)).where(User.id == user_id)
    )
    user = res.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Пользователь не найден.")

    if user.id == current_admin.id:
        if payload.is_active is False:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Нельзя деактивировать собственную учетную запись администратора.",
            )
        if payload.role_code is not None and payload.role_code != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Нельзя понизить собственную учетную запись администратора.",
            )

    if payload.role_code is not None:
        role_res = await db.execute(select(Role).where(Role.code == payload.role_code))
        role = role_res.scalar_one_or_none()
        if not role:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Роль не найдена.")
        user.role_id = role.id

    if payload.is_active is not None:
        user.is_active = payload.is_active
        if payload.is_active is False:
            now = datetime.now(timezone.utc)
            sessions_res = await db.execute(
                select(RefreshSession).where(
                    RefreshSession.user_id == user.id,
                    RefreshSession.revoked_at.is_(None),
                )
            )
            for session_row in sessions_res.scalars().all():
                session_row.revoked_at = now

    user_uuid = user.id
    await db.commit()
    db.expire_all()

    updated_res = await db.execute(
        select(User)
        .options(selectinload(User.role))
        .where(User.id == user_uuid)
        .execution_options(populate_existing=True)
    )
    return UserOut.model_validate(updated_res.scalar_one())


@router.get("/stats", response_model=AdminStatsOut, summary="Сводная статистика сервиса и хранилища (только admin)")
async def admin_stats(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    users_count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    projects_count = (await db.execute(select(func.count(Project.id)))).scalar() or 0
    files_count = (await db.execute(select(func.count(GeneratedFile.id)))).scalar() or 0
    assets_count = (await db.execute(select(func.count(ProjectAsset.id)))).scalar() or 0
    files_bytes = (await db.execute(select(func.coalesce(func.sum(GeneratedFile.size_bytes), 0)))).scalar() or 0
    assets_bytes = (await db.execute(select(func.coalesce(func.sum(ProjectAsset.size_bytes), 0)))).scalar() or 0

    return AdminStatsOut(
        users_count=int(users_count),
        projects_count=int(projects_count),
        generated_files_count=int(files_count),
        assets_count=int(assets_count),
        total_storage_bytes=int(files_bytes) + int(assets_bytes),
    )
