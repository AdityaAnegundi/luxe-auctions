"""Consignor studio router: lot submission, updates, and validated image uploads."""

import json
import uuid
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.audit import record_audit_log
from backend.config import UPLOADS_DIR, get_settings
from backend.database import get_db, utc_now
from backend.models import Lot, LotImage, ProvenanceEvent, User
from backend.rate_limit import get_client_ip
from backend.schemas import (
    ConsignorLotCreate,
    ConsignorLotUpdate,
    ConsignorSummaryResponse,
    LotAdminOut,
)
from backend.security import require_roles
from backend.serializers import serialize_lot_detail

router = APIRouter(prefix="/consignor", tags=["consignor"])

ALLOWED_IMAGE_EXTENSIONS = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}

DEFAULT_WING_BY_CATEGORY = {
    "watches": "Horology Vault",
    "cars": "Coachworks Pavilion",
    "art": "Fine Art Gallery",
    "jewelry": "High Jewelry Salon",
}


async def _next_lot_number(session: AsyncSession) -> str:
    year = utc_now().year
    count = int((await session.scalar(select(func.count(Lot.id)))) or 0)
    candidate_num = count + 1
    for offset in range(100):
        lot_number = "LA-{}-{:03d}".format(year, candidate_num + offset)
        exists = await session.scalar(select(Lot.id).where(Lot.lot_number == lot_number))
        if exists is None:
            return lot_number
    return "LA-{}-{}".format(year, uuid.uuid4().hex[:5].upper())


@router.get("/lots", response_model=ConsignorSummaryResponse)
async def list_consignor_lots(
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> ConsignorSummaryResponse:
    stmt = (
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.consignor_id == current_user.id)
        .order_by(Lot.created_at.desc())
    )
    lots = list((await session.scalars(stmt)).all())
    serialized: List[LotAdminOut] = [
        await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)
        for lot in lots
    ]
    live_count = sum(1 for lot in lots if lot.status == "live")
    pending_count = sum(1 for lot in lots if lot.status == "pending_review")
    gross_hammer = sum(
        lot.current_price_cents for lot in lots if lot.status == "closed" and lot.reserve_met and lot.winner_id
    )
    return ConsignorSummaryResponse(
        lots=serialized,
        total_lots=len(lots),
        live_count=live_count,
        pending_count=pending_count,
        gross_hammer_cents=gross_hammer,
    )


@router.post("/lots", response_model=LotAdminOut, status_code=status.HTTP_201_CREATED)
async def submit_lot(
    payload: ConsignorLotCreate,
    request: Request,
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    if payload.estimate_high_cents < payload.estimate_low_cents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Estimate high must be greater than or equal to estimate low.",
        )

    lot_number = await _next_lot_number(session)
    initial_status = "pending_review" if payload.submit_immediately else "draft"

    lot = Lot(
        lot_number=lot_number,
        title=payload.title.strip(),
        subtitle=payload.subtitle.strip(),
        maker=payload.maker.strip(),
        year_label=payload.year_label.strip(),
        category=payload.category,
        description=payload.description.strip(),
        condition_grade=payload.condition_grade.strip(),
        authenticity_cert=payload.authenticity_cert.strip(),
        inspector_name=payload.inspector_name.strip(),
        condition_notes=payload.condition_notes.strip(),
        model_variant=payload.model_variant.strip() or "default",
        model_url=payload.model_url.strip() if payload.model_url else None,
        vault_region=payload.vault_region.strip(),
        vault_location=payload.vault_location.strip(),
        salon_wing=payload.salon_wing or DEFAULT_WING_BY_CATEGORY.get(payload.category, "Horology Vault"),
        map_x=payload.map_x,
        map_y=payload.map_y,
        floor_x=payload.floor_x,
        floor_y=payload.floor_y,
        model_palette_json=json.dumps(payload.model_palette),
        annotations_json=json.dumps([a.model_dump() for a in payload.annotations]),
        consignor_id=current_user.id,
        status=initial_status,
        estimate_low_cents=payload.estimate_low_cents,
        estimate_high_cents=payload.estimate_high_cents,
        starting_price_cents=payload.starting_price_cents,
        reserve_price_cents=payload.reserve_price_cents,
        current_price_cents=0,
        reserve_met=payload.reserve_price_cents is None,
    )
    session.add(lot)
    await session.flush()

    for idx, img in enumerate(payload.images):
        session.add(
            LotImage(
                lot_id=lot.id,
                url=img.url.strip(),
                alt_text=img.alt_text.strip() or lot.title,
                is_primary=img.is_primary or idx == 0,
                sort_order=idx,
            )
        )
    for idx, ev in enumerate(payload.provenance_events):
        session.add(
            ProvenanceEvent(
                lot_id=lot.id,
                year_label=ev.year_label.strip(),
                title=ev.title.strip(),
                location=ev.location.strip(),
                details=ev.details.strip(),
                sort_order=idx,
            )
        )

    await record_audit_log(
        session=session,
        action="lot.submitted" if payload.submit_immediately else "lot.draft_created",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"lot_number": lot.lot_number, "category": lot.category, "status": initial_status},
    )
    await session.commit()

    refreshed = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot.id)
    )
    assert refreshed is not None
    return await serialize_lot_detail(session, refreshed, viewer=current_user, include_admin_fields=True)


@router.patch("/lots/{lot_id}", response_model=LotAdminOut)
async def update_consignor_lot(
    lot_id: str,
    payload: ConsignorLotUpdate,
    request: Request,
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    if current_user.role != "admin" and lot.consignor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to edit this lot.")
    if current_user.role != "admin" and lot.status not in ("draft", "pending_review", "rejected"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only draft, pending, or rejected lots can be edited.",
        )

    updates = payload.model_dump(exclude_unset=True, exclude={"submit_for_review"})
    for field_name, val in updates.items():
        setattr(lot, field_name, val)

    if lot.estimate_high_cents < lot.estimate_low_cents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Estimate high must be greater than or equal to estimate low.",
        )

    if payload.submit_for_review and lot.status in ("draft", "rejected"):
        lot.status = "pending_review"
        lot.rejection_reason = None

    lot.updated_at = utc_now()
    await record_audit_log(
        session=session,
        action="lot.updated",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"fields": list(updates.keys()), "status": lot.status},
    )
    await session.commit()
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.post("/uploads", status_code=status.HTTP_201_CREATED)
async def upload_lot_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("consignor", "admin")),
) -> dict:
    settings = get_settings()
    filename = file.filename or ""
    ext = ""
    if "." in filename:
        ext = "." + filename.rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Allowed: JPG, PNG, WebP.",
        )
    content = await file.read()
    if len(content) == 0 or len(content) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image must be between 1 byte and {} MB.".format(settings.max_upload_bytes // (1024 * 1024)),
        )

    # Lightweight magic-byte validation to reject disguised non-image uploads.
    valid_magic = (
        content.startswith(b"\xff\xd8\xff")
        or content.startswith(b"\x89PNG\r\n\x1a\n")
        or (content[:4] == b"RIFF" and content[8:12] == b"WEBP")
    )
    if not valid_magic:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file contents do not match a valid image header.",
        )

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    safe_name = "{}{}".format(uuid.uuid4().hex, ext)
    dest = UPLOADS_DIR / safe_name
    dest.write_bytes(content)
    return {"url": "/static/images/uploads/{}".format(safe_name), "bytes": len(content)}
