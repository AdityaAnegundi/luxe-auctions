"""Live Evening Sale (Auctioneer Stage Mode) routes under /api/v1/evening-sale."""

import json
from datetime import timedelta
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auction_engine import close_lot, reserve_status_label
from backend.audit import record_audit_log
from backend.database import get_db, utc_now
from backend.increments import compute_min_next_bid_cents
from backend.models import AuditLog, EveningSaleSession, Lot, User
from backend.rate_limit import get_client_ip
from backend.schemas import (
    EveningSaleCallRequest,
    EveningSaleQueueItemOut,
    EveningSaleSessionOut,
    EveningSaleStartRequest,
    EveningSaleStateOut,
)
from backend.security import require_roles
from backend.ws_manager import ws_manager

router = APIRouter(prefix="/api/v1/evening-sale", tags=["evening-sale"])

_CALL_STAGE_LABELS = {
    "on_the_block": "ON THE BLOCK",
    "going_once": "GOING ONCE",
    "going_twice": "GOING TWICE",
    "fair_warning": "FAIR WARNING",
    "hammer_down": "HAMMER DOWN — SOLD",
    "passed": "PASSED — PRIVATE TREATY",
}


def _parse_queue(raw: Optional[str]) -> List[str]:
    try:
        data = json.loads(raw or "[]")
        if isinstance(data, list):
            return [str(x) for x in data if x]
    except ValueError:
        pass
    return []


def _serialize_session(sess: EveningSaleSession) -> EveningSaleSessionOut:
    return EveningSaleSessionOut(
        id=sess.id,
        title=sess.title,
        status=sess.status,
        lot_queue=_parse_queue(sess.lot_queue_json),
        current_index=sess.current_index,
        call_stage=sess.call_stage,
        started_at=sess.started_at,
        updated_at=sess.updated_at,
    )


async def _serialize_stage_lot(session: AsyncSession, lot_id: str) -> Optional[Dict[str, Any]]:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.high_bidder))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        return None
    primary = next((img.url for img in lot.images if img.is_primary), None)
    if primary is None and lot.images:
        primary = lot.images[0].url
    min_next = compute_min_next_bid_cents(lot.starting_price_cents, lot.current_price_cents, lot.bid_count)
    try:
        palette = json.loads(lot.model_palette_json or "{}")
    except ValueError:
        palette = {}
    try:
        annotations = json.loads(lot.annotations_json or "[]")
    except ValueError:
        annotations = []

    winner_handle = None
    if lot.winner_id:
        winner_handle = await session.scalar(select(User.paddle_handle).where(User.id == lot.winner_id))

    return {
        "id": lot.id,
        "lot_number": lot.lot_number,
        "title": lot.title,
        "subtitle": lot.subtitle,
        "maker": lot.maker,
        "year_label": lot.year_label,
        "category": lot.category,
        "status": lot.status,
        "condition_grade": lot.condition_grade,
        "vault_region": lot.vault_region,
        "vault_location": lot.vault_location,
        "salon_wing": lot.salon_wing,
        "estimate_low_cents": lot.estimate_low_cents,
        "estimate_high_cents": lot.estimate_high_cents,
        "starting_price_cents": lot.starting_price_cents,
        "current_price_cents": lot.current_price_cents,
        "min_next_bid_cents": min_next,
        "bid_count": lot.bid_count,
        "reserve_status": reserve_status_label(lot),
        "high_bidder_handle": lot.high_bidder.paddle_handle if lot.high_bidder else None,
        "winner_handle": winner_handle,
        "primary_image_url": primary,
        "images": [{"url": img.url, "alt_text": img.alt_text} for img in lot.images],
        "model_variant": lot.model_variant,
        "model_url": lot.model_url,
        "model_palette": palette,
        "annotations": annotations,
        "starts_at": lot.starts_at.isoformat() if lot.starts_at else None,
        "ends_at": lot.ends_at.isoformat() if lot.ends_at else None,
        "extension_count": lot.extension_count,
    }


async def _build_state(session: AsyncSession) -> EveningSaleStateOut:
    now = utc_now()
    sess = await session.scalar(
        select(EveningSaleSession)
        .order_by(desc(EveningSaleSession.updated_at))
        .limit(1)
    )
    if sess is None:
        return EveningSaleStateOut(
            session=None,
            active_lot=None,
            queue_preview=[],
            recent_events=[],
            server_now=now,
        )

    queue = _parse_queue(sess.lot_queue_json)
    active_lot_dict: Optional[Dict[str, Any]] = None
    active_id: Optional[str] = None
    if 0 <= sess.current_index < len(queue):
        active_id = queue[sess.current_index]
        active_lot_dict = await _serialize_stage_lot(session, active_id)

    queue_preview: List[EveningSaleQueueItemOut] = []
    if queue:
        lots = list(
            (
                await session.scalars(
                    select(Lot).options(selectinload(Lot.images)).where(Lot.id.in_(queue))
                )
            ).all()
        )
        lot_by_id = {lt.id: lt for lt in lots}
        for idx, qid in enumerate(queue):
            lt = lot_by_id.get(qid)
            if lt is None:
                continue
            primary = next((img.url for img in lt.images if img.is_primary), None)
            if primary is None and lt.images:
                primary = lt.images[0].url
            queue_preview.append(
                EveningSaleQueueItemOut(
                    id=lt.id,
                    lot_number=lt.lot_number,
                    title=lt.title,
                    maker=lt.maker,
                    status=lt.status,
                    current_price_cents=lt.current_price_cents,
                    estimate_low_cents=lt.estimate_low_cents,
                    estimate_high_cents=lt.estimate_high_cents,
                    primary_image_url=primary,
                    salon_wing=lt.salon_wing,
                    is_current=(idx == sess.current_index),
                )
            )

    recent_rows = list(
        (
            await session.scalars(
                select(AuditLog)
                .where(
                    AuditLog.action.in_(
                        (
                            "evening_sale.started",
                            "evening_sale.call",
                            "evening_sale.next_lot",
                            "evening_sale.stopped",
                            "bid.placed",
                            "bid.soft_close_extended",
                            "lot.closed",
                        )
                    )
                )
                .order_by(desc(AuditLog.created_at), desc(AuditLog.chain_seq))
                .limit(12)
            )
        ).all()
    )
    recent_events: List[Dict[str, Any]] = []
    for row in recent_rows:
        try:
            meta = json.loads(row.metadata_json or "{}")
        except ValueError:
            meta = {}
        recent_events.append(
            {
                "id": row.id,
                "action": row.action,
                "entity_id": row.entity_id,
                "metadata": meta,
                "created_at": row.created_at.isoformat(),
            }
        )

    return EveningSaleStateOut(
        session=_serialize_session(sess),
        active_lot=active_lot_dict,
        queue_preview=queue_preview,
        recent_events=recent_events,
        server_now=now,
    )


@router.get("/state", response_model=EveningSaleStateOut)
async def get_evening_sale_state(
    session: AsyncSession = Depends(get_db),
) -> EveningSaleStateOut:
    return await _build_state(session)


@router.post("/start", response_model=EveningSaleStateOut)
async def start_evening_sale(
    payload: EveningSaleStartRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> EveningSaleStateOut:
    now = utc_now()
    if payload.lot_ids:
        chosen = list(
            (
                await session.scalars(
                    select(Lot).where(Lot.id.in_(payload.lot_ids))
                )
            ).all()
        )
        lot_map = {lt.id: lt for lt in chosen}
        queue_lots = [lot_map[lid] for lid in payload.lot_ids if lid in lot_map]
    else:
        live_lots = list(
            (
                await session.scalars(
                    select(Lot)
                    .where(Lot.status == "live")
                    .order_by(Lot.ends_at.asc(), Lot.lot_number.asc())
                )
            ).all()
        )
        upcoming_lots = list(
            (
                await session.scalars(
                    select(Lot)
                    .where(Lot.status == "upcoming")
                    .order_by(Lot.starts_at.asc(), Lot.lot_number.asc())
                    .limit(4)
                )
            ).all()
        )
        queue_lots = live_lots + upcoming_lots

    if not queue_lots:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No live or upcoming lots available to queue for an Evening Sale.",
        )

    # Ensure lead lot is live on the block
    lead_lot = queue_lots[0]
    if lead_lot.status == "upcoming":
        lead_lot.status = "live"
        lead_lot.starts_at = now
        if not lead_lot.ends_at or lead_lot.ends_at <= now:
            lead_lot.ends_at = now + timedelta(minutes=20)
            lead_lot.original_ends_at = lead_lot.ends_at
        lead_lot.updated_at = now

    queue_ids = [lt.id for lt in queue_lots]
    existing = await session.scalar(
        select(EveningSaleSession).where(EveningSaleSession.status.in_(("live", "paused"))).limit(1)
    )
    title = (payload.title or "").strip() or "Geneva Autumn Evening Sale"
    if existing is None:
        sale = EveningSaleSession(
            title=title,
            status="live",
            lot_queue_json=json.dumps(queue_ids),
            current_index=0,
            call_stage="on_the_block",
            started_at=now,
            updated_at=now,
        )
        session.add(sale)
        await session.flush()
    else:
        existing.title = title
        existing.status = "live"
        existing.lot_queue_json = json.dumps(queue_ids)
        existing.current_index = 0
        existing.call_stage = "on_the_block"
        existing.started_at = now
        existing.updated_at = now
        sale = existing

    await record_audit_log(
        session=session,
        action="evening_sale.started",
        entity_type="evening_sale_session",
        entity_id=sale.id,
        actor_id=admin.id,
        ip_address=get_client_ip(request),
        metadata={"title": sale.title, "lot_count": len(queue_ids), "active_lot_id": lead_lot.id},
    )
    await session.commit()

    state = await _build_state(session)
    await ws_manager.broadcast_evening_sale(
        "session_status",
        {"status": "live", "session": state.session.model_dump(mode="json") if state.session else None, "active_lot": state.active_lot},
        lot_id=lead_lot.id,
    )
    return state


@router.post("/call", response_model=EveningSaleStateOut)
async def call_evening_sale_stage(
    payload: EveningSaleCallRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> EveningSaleStateOut:
    now = utc_now()
    sale = await session.scalar(
        select(EveningSaleSession).where(EveningSaleSession.status == "live").limit(1)
    )
    if sale is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No active Evening Sale session is running.",
        )

    queue = _parse_queue(sale.lot_queue_json)
    if not (0 <= sale.current_index < len(queue)):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Queue has no active lot.")
    active_lot_id = queue[sale.current_index]

    stage = payload.call_stage
    sale.call_stage = stage
    sale.updated_at = now

    await record_audit_log(
        session=session,
        action="evening_sale.call",
        entity_type="evening_sale_session",
        entity_id=sale.id,
        actor_id=admin.id,
        ip_address=get_client_ip(request),
        metadata={
            "lot_id": active_lot_id,
            "call_stage": stage,
            "label": _CALL_STAGE_LABELS.get(stage, stage),
        },
    )
    # Release DB write lock cleanly before close_lot acquires immediate_write_mode()
    await session.commit()

    close_result: Optional[Dict[str, Any]] = None
    if stage in ("hammer_down", "passed"):
        close_result = await close_lot(
            active_lot_id,
            actor_id=admin.id,
            reason="evening_sale_{}".format(stage),
            ip_address=get_client_ip(request),
            force_passed=(stage == "passed"),
            unsold_status="passed",
        )
        # If reserve was not met or zero bids on hammer_down, update call_stage to passed
        if stage == "hammer_down" and close_result is not None and not close_result.get("sold"):
            sale_refresh = await session.scalar(
                select(EveningSaleSession).where(EveningSaleSession.id == sale.id)
            )
            if sale_refresh is not None:
                sale_refresh.call_stage = "passed"
                sale_refresh.updated_at = utc_now()
                await session.commit()

    state = await _build_state(session)
    await ws_manager.broadcast_evening_sale(
        "stage_call",
        {
            "session_id": sale.id,
            "lot_id": active_lot_id,
            "call_stage": state.session.call_stage if state.session else stage,
            "label": _CALL_STAGE_LABELS.get(state.session.call_stage if state.session else stage, stage),
            "close_result": close_result,
            "active_lot": state.active_lot,
        },
        lot_id=active_lot_id,
    )
    return state


@router.post("/next-lot", response_model=EveningSaleStateOut)
async def advance_evening_sale_lot(
    request: Request,
    admin: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> EveningSaleStateOut:
    now = utc_now()
    sale = await session.scalar(
        select(EveningSaleSession).where(EveningSaleSession.status == "live").limit(1)
    )
    if sale is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No live Evening Sale session.")

    queue = _parse_queue(sale.lot_queue_json)
    next_index = sale.current_index + 1

    if next_index >= len(queue):
        sale.status = "ended"
        sale.updated_at = now
        await record_audit_log(
            session=session,
            action="evening_sale.stopped",
            entity_type="evening_sale_session",
            entity_id=sale.id,
            actor_id=admin.id,
            ip_address=get_client_ip(request),
            metadata={"reason": "queue_completed"},
        )
        await session.commit()
        state = await _build_state(session)
        await ws_manager.broadcast_evening_sale(
            "session_status",
            {"status": "ended", "session": state.session.model_dump(mode="json") if state.session else None},
        )
        return state

    sale.current_index = next_index
    sale.call_stage = "on_the_block"
    sale.updated_at = now
    next_lot_id = queue[next_index]
    next_lot = await session.scalar(select(Lot).where(Lot.id == next_lot_id))
    if next_lot is not None and next_lot.status == "upcoming":
        next_lot.status = "live"
        next_lot.starts_at = now
        if not next_lot.ends_at or next_lot.ends_at <= now:
            next_lot.ends_at = now + timedelta(minutes=20)
            next_lot.original_ends_at = next_lot.ends_at
        next_lot.updated_at = now

    await record_audit_log(
        session=session,
        action="evening_sale.next_lot",
        entity_type="evening_sale_session",
        entity_id=sale.id,
        actor_id=admin.id,
        ip_address=get_client_ip(request),
        metadata={"current_index": next_index, "lot_id": next_lot_id},
    )
    await session.commit()

    state = await _build_state(session)
    await ws_manager.broadcast_evening_sale(
        "lot_advanced",
        {
            "session_id": sale.id,
            "current_index": next_index,
            "call_stage": "on_the_block",
            "active_lot": state.active_lot,
            "queue_preview": [item.model_dump(mode="json") for item in state.queue_preview],
        },
        lot_id=next_lot_id,
    )
    return state


@router.post("/stop", response_model=EveningSaleStateOut)
async def stop_evening_sale(
    request: Request,
    admin: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> EveningSaleStateOut:
    now = utc_now()
    sale = await session.scalar(
        select(EveningSaleSession).where(EveningSaleSession.status.in_(("live", "paused"))).limit(1)
    )
    if sale is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active Evening Sale session.")

    sale.status = "ended"
    sale.updated_at = now
    await record_audit_log(
        session=session,
        action="evening_sale.stopped",
        entity_type="evening_sale_session",
        entity_id=sale.id,
        actor_id=admin.id,
        ip_address=get_client_ip(request),
        metadata={"reason": "admin_stopped"},
    )
    await session.commit()

    state = await _build_state(session)
    await ws_manager.broadcast_evening_sale(
        "session_status",
        {"status": "ended", "session": state.session.model_dump(mode="json") if state.session else None},
    )
    return state
