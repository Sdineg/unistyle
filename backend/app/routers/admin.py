"""Admin-only endpoints protected by RBAC role verification."""

from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.database import get_db
from app.models import GeneratedFile, Project, ProjectAsset, User
from app.schemas import AdminStatsOut, UserOut
from app.security import require_admin

router = APIRouter(prefix="/admin", tags=["Admin (RBAC)"])


@router.get("/users", response_model=list[UserOut], summary="Список зарегистрированных пользователей (только admin)")
async def admin_list_users(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(User).options(selectinload(User.role)).order_by(desc(User.created_at))
    )
    return [UserOut.model_validate(u) for u in res.scalars().all()]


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
