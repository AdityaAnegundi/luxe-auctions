"""3D .GLB model upload/reset and raycast spatial annotation authoring endpoints."""

import json
import math
import re
import struct
import uuid
from pathlib import Path
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.audit import record_audit_log
from backend.config import MODELS_DIR, get_settings
from backend.database import get_db, utc_now
from backend.models import Lot, User
from backend.rate_limit import get_client_ip
from backend.schemas import LotDetailOut, SpatialAnnotation, UpdateAnnotationsRequest
from backend.security import require_roles
from backend.serializers import serialize_lot_detail

router = APIRouter(prefix="/lots", tags=["lot-media"])

GLB_MAGIC = b"glTF"


def validate_glb_bytes(data: bytes, max_bytes: int) -> None:
    """Validate binary glTF 2.0 header (magic, version == 2, exact byte length)."""
    if len(data) < 12 or len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="3D model must be a valid .glb between 12 bytes and {} MB.".format(
                max_bytes // (1024 * 1024)
            ),
        )
    magic, version, declared_length = struct.unpack_from("<4sII", data, 0)
    if magic != GLB_MAGIC or version != 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid 3D model header: expected binary glTF v2 (.glb).",
        )
    if declared_length != len(data):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Corrupt .glb file: declared header byte length does not match payload size.",
        )


def _remove_local_model_file(model_url: str) -> None:
    if not model_url or not model_url.startswith("/static/models/"):
        return
    filename = Path(model_url).name
    if not filename or filename.startswith("."):
        return
    target = (MODELS_DIR / filename).resolve()
    models_root = MODELS_DIR.resolve()
    if models_root in target.parents and target.is_file():
        target.unlink()


async def _load_authorized_lot(
    session: AsyncSession, lot_id: str, actor: User
) -> Lot:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    if actor.role != "admin" and lot.consignor_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only House Admin or the owning Consignor may author 3D assets for this lot.",
        )
    return lot


@router.post("/{lot_id}/model", response_model=LotDetailOut)
async def upload_lot_glb_model(
    lot_id: str,
    request: Request,
    file: UploadFile = File(...),
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> LotDetailOut:
    lot = await _load_authorized_lot(session, lot_id, current_user)
    settings = get_settings()

    filename = (file.filename or "").strip().lower()
    if not filename.endswith(".glb"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only binary .glb glTF 2.0 files are accepted.",
        )

    content = await file.read(settings.max_glb_upload_bytes + 1)
    validate_glb_bytes(content, settings.max_glb_upload_bytes)

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    slug = re.sub(r"[^a-z0-9-]+", "-", lot.lot_number.lower()).strip("-") or "lot"
    safe_name = "{}-{}.glb".format(slug, uuid.uuid4().hex[:10])
    dest = MODELS_DIR / safe_name
    dest.write_bytes(content)

    previous_url = lot.model_url
    lot.model_url = "/static/models/{}".format(safe_name)
    lot.updated_at = utc_now()

    await record_audit_log(
        session=session,
        action="lot.model_uploaded",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={
            "lot_number": lot.lot_number,
            "model_url": lot.model_url,
            "bytes": len(content),
        },
    )
    await session.commit()

    if previous_url and previous_url != lot.model_url:
        _remove_local_model_file(previous_url)

    return await serialize_lot_detail(
        session,
        lot,
        viewer=current_user,
        include_admin_fields=(current_user.role == "admin"),
    )


@router.delete("/{lot_id}/model", response_model=LotDetailOut)
async def delete_lot_glb_model(
    lot_id: str,
    request: Request,
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> LotDetailOut:
    lot = await _load_authorized_lot(session, lot_id, current_user)
    previous_url = lot.model_url
    lot.model_url = None
    lot.updated_at = utc_now()

    await record_audit_log(
        session=session,
        action="lot.model_reset",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"lot_number": lot.lot_number, "previous_model_url": previous_url},
    )
    await session.commit()

    if previous_url:
        _remove_local_model_file(previous_url)

    return await serialize_lot_detail(
        session,
        lot,
        viewer=current_user,
        include_admin_fields=(current_user.role == "admin"),
    )


@router.put("/{lot_id}/annotations")
async def update_lot_annotations(
    lot_id: str,
    payload: UpdateAnnotationsRequest,
    request: Request,
    current_user: User = Depends(require_roles("consignor", "admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    lot = await _load_authorized_lot(session, lot_id, current_user)
    if len(payload.annotations) > 12:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A maximum of 12 spatial callout pins is allowed per lot.",
        )

    sanitized: List[SpatialAnnotation] = []
    seen_ids = set()
    for idx, pin in enumerate(payload.annotations, start=1):
        if len(pin.position) != 3 or not all(
            isinstance(v, (int, float)) and math.isfinite(float(v)) for v in pin.position
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Each spatial annotation must define finite [x, y, z] coordinates.",
            )
        clamped_pos = [round(max(-5.0, min(5.0, float(v))), 3) for v in pin.position]
        pid = re.sub(r"[^a-zA-Z0-9_-]+", "", (pin.id or "").strip()) or "pin-{}-{}".format(
            idx, uuid.uuid4().hex[:6]
        )
        if pid in seen_ids:
            pid = "{}-{}".format(pid, idx)
        seen_ids.add(pid)
        part = (pin.part or "custom").strip()[:32] or "custom"
        sanitized.append(
            SpatialAnnotation(
                id=pid,
                label=pin.label.strip(),
                detail=pin.detail.strip(),
                part=part,
                position=clamped_pos,
            )
        )

    lot.annotations_json = json.dumps([item.model_dump() for item in sanitized])
    lot.updated_at = utc_now()
    await record_audit_log(
        session=session,
        action="lot.annotations_updated",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"lot_number": lot.lot_number, "pin_count": len(sanitized)},
    )
    await session.commit()
    return {
        "lot_id": lot.id,
        "annotations": [item.model_dump() for item in sanitized],
    }
