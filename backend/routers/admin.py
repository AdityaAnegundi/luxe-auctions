"""Admin console router: lot approvals, scheduling, force close, KPIs, and audit logs."""

import json
from datetime import timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auction_engine import close_lot
from backend.audit import record_audit_log
from backend.database import get_db, utc_now
from backend.models import AuditLog, Bid, Lot, Notification, User
from backend.rate_limit import get_client_ip
from backend.schemas import (
    AdminApproveRequest,
    AdminLotLocationUpdate,
    AdminOverviewResponse,
    AdminRejectRequest,
    AdminScheduleRequest,
    AuditLogListResponse,
    AuditLogOut,
    LotAdminOut,
)
from backend.security import require_roles
from backend.serializers import serialize_lot_detail
from backend.ws_manager import ws_manager

router = APIRouter(prefix="/admin", tags=["admin"])


def _to_utc(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.get("/overview", response_model=AdminOverviewResponse)
async def admin_overview(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AdminOverviewResponse:
    live_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "live"))) or 0)
    upcoming_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "upcoming"))) or 0)
    closed_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "closed"))) or 0)
    pending_approvals = int(
        (await session.scalar(select(func.count(Lot.id)).where(Lot.status == "pending_review"))) or 0
    )
    total_bids = int((await session.scalar(select(func.count(Bid.id)))) or 0)
    active_bidders = int((await session.scalar(select(func.count(func.distinct(Bid.bidder_id))))) or 0)
    live_volume = int(
        (await session.scalar(select(func.coalesce(func.sum(Lot.current_price_cents), 0)).where(Lot.status == "live")))
        or 0
    )
    closed_volume = int(
        (
            await session.scalar(
                select(func.coalesce(func.sum(Lot.current_price_cents), 0)).where(
                    Lot.status == "closed",
                    Lot.reserve_met.is_(True),
                    Lot.winner_id.is_not(None),
                )
            )
        )
        or 0
    )
    active_total = live_lots + closed_lots
    met_count = int(
        (
            await session.scalar(
                select(func.count(Lot.id)).where(
                    Lot.status.in_(("live", "closed")),
                    Lot.reserve_met.is_(True),
                )
            )
        )
        or 0
    )
    ratio = round(met_count / active_total, 3) if active_total > 0 else 0.0

    return AdminOverviewResponse(
        live_lots=live_lots,
        upcoming_lots=upcoming_lots,
        closed_lots=closed_lots,
        pending_approvals=pending_approvals,
        total_bids=total_bids,
        active_bidders=active_bidders,
        live_volume_cents=live_volume,
        closed_volume_cents=closed_volume,
        reserve_met_ratio=ratio,
        server_now=utc_now(),
    )


@router.get("/lots", response_model=List[LotAdminOut])
async def admin_list_lots(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[LotAdminOut]:
    stmt = (
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .order_by(Lot.created_at.desc())
    )
    if status_filter and status_filter != "all":
        stmt = stmt.where(Lot.status == status_filter)
    lots = list((await session.scalars(stmt)).all())
    return [
        await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)
        for lot in lots
    ]


@router.post("/lots/{lot_id}/approve", response_model=LotAdminOut)
async def approve_lot(
    lot_id: str,
    payload: AdminApproveRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    if lot.status not in ("pending_review", "draft", "rejected", "approved"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lot in status '{}' cannot be approved.".format(lot.status),
        )

    now = utc_now()
    starts_at = _to_utc(payload.starts_at) or now
    ends_at = _to_utc(payload.ends_at)
    if ends_at is None or ends_at <= starts_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ends_at must be strictly after starts_at.",
        )

    lot.starts_at = starts_at
    lot.ends_at = ends_at
    lot.original_ends_at = ends_at
    lot.is_featured = payload.is_featured
    lot.rejection_reason = None
    lot.status = "live" if starts_at <= now < ends_at else "upcoming"
    lot.version += 1
    lot.updated_at = now

    notif = Notification(
        user_id=lot.consignor_id,
        lot_id=lot.id,
        type="lot_approved",
        title="Lot {} approved".format(lot.lot_number),
        body="Your lot '{}' has been approved and scheduled as '{}'.".format(lot.title, lot.status),
    )
    session.add(notif)
    await record_audit_log(
        session=session,
        action="lot.approved",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={
            "lot_number": lot.lot_number,
            "new_status": lot.status,
            "starts_at": starts_at.isoformat(),
            "ends_at": ends_at.isoformat(),
        },
    )
    await session.commit()

    await ws_manager.broadcast_catalog(
        "lot_started" if lot.status == "live" else "lot_scheduled",
        {"status": lot.status, "starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat()},
        lot_id=lot.id,
    )
    await ws_manager.send_user_event(
        lot.consignor_id,
        "lot_approved",
        {"title": notif.title, "body": notif.body, "lot_id": lot.id},
        lot_id=lot.id,
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.post("/lots/{lot_id}/reject", response_model=LotAdminOut)
async def reject_lot(
    lot_id: str,
    payload: AdminRejectRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")

    lot.status = "rejected"
    lot.rejection_reason = payload.rejection_reason.strip()
    lot.version += 1
    lot.updated_at = utc_now()

    session.add(
        Notification(
            user_id=lot.consignor_id,
            lot_id=lot.id,
            type="lot_rejected",
            title="Lot {} requires revision".format(lot.lot_number),
            body=lot.rejection_reason,
        )
    )
    await record_audit_log(
        session=session,
        action="lot.rejected",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"lot_number": lot.lot_number, "reason": lot.rejection_reason},
    )
    await session.commit()
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.patch("/lots/{lot_id}/schedule", response_model=LotAdminOut)
async def reschedule_lot(
    lot_id: str,
    payload: AdminScheduleRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    starts_at = _to_utc(payload.starts_at)
    ends_at = _to_utc(payload.ends_at)
    if ends_at is None or starts_at is None or ends_at <= starts_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ends_at must be strictly after starts_at.",
        )

    now = utc_now()
    lot.starts_at = starts_at
    lot.ends_at = ends_at
    if lot.status in ("upcoming", "live", "approved"):
        lot.status = "live" if starts_at <= now < ends_at else "upcoming"
    lot.version += 1
    lot.updated_at = now
    await record_audit_log(
        session=session,
        action="lot.rescheduled",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat(), "status": lot.status},
    )
    await session.commit()

    await ws_manager.broadcast_lot(
        lot.id,
        "lot_extended",
        {"status": lot.status, "ends_at": ends_at.isoformat(), "extension_count": lot.extension_count},
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.patch("/lots/{lot_id}/location", response_model=LotAdminOut)
async def update_lot_location(
    lot_id: str,
    payload: AdminLotLocationUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")

    updates = payload.model_dump(exclude_unset=True)
    for field_name, val in updates.items():
        if val is not None:
            setattr(lot, field_name, val.strip() if isinstance(val, str) else val)

    lot.updated_at = utc_now()
    await record_audit_log(
        session=session,
        action="lot.location_updated",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata=updates,
    )
    await session.commit()

    await ws_manager.broadcast_catalog(
        "lot_location_updated",
        {
            "vault_region": lot.vault_region,
            "vault_location": lot.vault_location,
            "salon_wing": lot.salon_wing,
            "map_x": float(lot.map_x),
            "map_y": float(lot.map_y),
            "floor_x": float(lot.floor_x),
            "floor_y": float(lot.floor_y),
        },
        lot_id=lot.id,
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.post("/lots/{lot_id}/force-close")
async def force_close_lot(
    lot_id: str,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
) -> dict:
    result = await close_lot(
        lot_id=lot_id,
        actor_id=current_user.id,
        reason="admin_force_close",
        ip_address=get_client_ip(request),
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lot does not exist or is not currently live.",
        )
    return result


@router.get("/audit-logs", response_model=AuditLogListResponse)
async def list_audit_logs(
    action: Optional[str] = Query(default=None),
    entity_type: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=40, ge=1, le=200),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AuditLogListResponse:
    filters = []
    if action and action.strip():
        filters.append(AuditLog.action.like("%{}%".format(action.strip())))
    if entity_type and entity_type.strip():
        filters.append(AuditLog.entity_type == entity_type.strip())

    total = int((await session.scalar(select(func.count(AuditLog.id)).where(*filters))) or 0)
    rows = list(
        (
            await session.scalars(
                select(AuditLog)
                .options(selectinload(AuditLog.actor))
                .where(*filters)
                .order_by(AuditLog.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).all()
    )
    items: List[AuditLogOut] = []
    for log in rows:
        try:
            meta = json.loads(log.metadata_json or "{}")
        except Exception:
            meta = {}
        items.append(
            AuditLogOut(
                id=log.id,
                actor_id=log.actor_id,
                actor_email=log.actor.email if log.actor else "system",
                actor_handle=log.actor.paddle_handle if log.actor else "SYSTEM",
                action=log.action,
                entity_type=log.entity_type,
                entity_id=log.entity_id,
                ip_address=log.ip_address,
                metadata=meta,
                created_at=log.created_at,
            )
        )
    return AuditLogListResponse(items=items, total=total, page=page, page_size=page_size)
