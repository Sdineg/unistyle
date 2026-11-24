"""Personal bibliography sources library (GOST 7.1-2003 / STO SGAU Appendix G)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import BibliographySource, User
from app.schemas import BibSourceCreate, BibSourceOut, MessageResponse
from app.security import get_current_user
from app.services.sto_parser import BibEntry, format_sto_bib_record

router = APIRouter(prefix="/bibliography", tags=["Bibliography"])


def _to_bib_out(src: BibliographySource) -> BibSourceOut:
    entry = BibEntry(
        id=str(src.id),
        cite_key=src.cite_key,
        type=src.source_type,
        authors=src.authors or "",
        title=src.title,
        year=src.year or "",
        city=src.city or "",
        publisher=src.publisher or "",
        pages=src.pages or "",
        url=src.url or "",
        access_date=src.access_date or "",
        journal=src.journal or "",
        volume=src.volume or "",
        issue=src.issue or "",
        gost_number=src.gost_number or "",
    )
    return BibSourceOut(
        id=src.id,
        cite_key=src.cite_key,
        source_type=src.source_type,
        authors=src.authors,
        title=src.title,
        year=src.year,
        city=src.city,
        publisher=src.publisher,
        pages=src.pages,
        url=src.url,
        access_date=src.access_date,
        journal=src.journal,
        volume=src.volume,
        issue=src.issue,
        gost_number=src.gost_number,
        formatted_text=format_sto_bib_record(entry),
        created_at=src.created_at,
    )


@router.get("", response_model=list[BibSourceOut], summary="Личная библиотека библиографических источников")
async def list_sources(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(BibliographySource)
        .where(BibliographySource.owner_id == current_user.id)
        .order_by(desc(BibliographySource.created_at))
    )
    return [_to_bib_out(s) for s in res.scalars().all()]


@router.post("", response_model=BibSourceOut, status_code=status.HTTP_201_CREATED, summary="Сохранить источник в библиотеку")
async def create_source(
    payload: BibSourceCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    src = BibliographySource(
        owner_id=current_user.id,
        cite_key=payload.cite_key.strip(),
        source_type=payload.source_type,
        authors=payload.authors,
        title=payload.title.strip(),
        year=payload.year,
        city=payload.city,
        publisher=payload.publisher,
        pages=payload.pages,
        url=payload.url,
        access_date=payload.access_date,
        journal=payload.journal,
        volume=payload.volume,
        issue=payload.issue,
        gost_number=payload.gost_number,
    )
    db.add(src)
    await db.commit()
    await db.refresh(src)
    return _to_bib_out(src)


@router.delete("/{source_id}", response_model=MessageResponse, summary="Удалить источник из библиотеки")
async def delete_source(
    source_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(BibliographySource).where(
            BibliographySource.id == source_id,
            BibliographySource.owner_id == current_user.id,
        )
    )
    src = res.scalar_one_or_none()
    if not src:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Источник не найден.")
    await db.delete(src)
    await db.commit()
    return MessageResponse(message="Источник удален.")
