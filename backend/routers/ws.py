"""WebSocket endpoints for per-lot live rooms, catalog stream, and private alerts."""

import json
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from backend.auction_engine import reserve_status_label
from backend.database import get_session_factory
from backend.increments import compute_min_next_bid_cents
from backend.models import Bid, Lot, User
from backend.security import decode_access_token
from backend.ws_manager import make_envelope, ws_manager

router = APIRouter(tags=["websockets"])


async def _build_lot_snapshot(lot_id: str) -> Optional[dict]:
    session_factory = get_session_factory()
    async with session_factory() as session:
        lot = await session.scalar(
            select(Lot).options(selectinload(Lot.high_bidder)).where(Lot.id == lot_id)
        )
        if lot is None:
            return None
        recent_rows = list(
            (
                await session.scalars(
                    select(Bid)
                    .options(selectinload(Bid.bidder))
                    .where(Bid.lot_id == lot_id)
                    .order_by(Bid.sequence_no.desc())
                    .limit(15)
                )
            ).all()
        )
        recent_bids = [
            {
                "id": b.id,
                "lot_id": b.lot_id,
                "sequence_no": b.sequence_no,
                "amount_cents": b.amount_cents,
                "bidder_handle": b.bidder.paddle_handle if b.bidder else "Paddle #----",
                "status": b.status,
                "is_auto": b.is_auto,
                "triggered_soft_close": b.triggered_soft_close,
                "created_at": b.created_at.isoformat(),
            }
            for b in recent_rows
        ]
        return {
            "status": lot.status,
            "current_price_cents": lot.current_price_cents,
            "min_next_bid_cents": compute_min_next_bid_cents(
                lot.starting_price_cents, lot.current_price_cents, lot.bid_count
            ),
            "high_bidder_handle": lot.high_bidder.paddle_handle if lot.high_bidder else None,
            "bid_count": lot.bid_count,
            "reserve_status": reserve_status_label(lot),
            "starts_at": lot.starts_at.isoformat() if lot.starts_at else None,
            "ends_at": lot.ends_at.isoformat() if lot.ends_at else None,
            "extension_count": lot.extension_count,
            "recent_bids": recent_bids,
        }


@router.websocket("/ws/lots/{lot_id}")
async def lot_room_ws(websocket: WebSocket, lot_id: str) -> None:
    snapshot = await _build_lot_snapshot(lot_id)
    if snapshot is None:
        await websocket.close(code=4404, reason="Lot not found")
        return

    await ws_manager.connect_lot(lot_id, websocket)
    try:
        await websocket.send_text(json.dumps(make_envelope("snapshot", snapshot, lot_id=lot_id)))
        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                msg = {"type": raw.strip().lower()}
            msg_type = msg.get("type") if isinstance(msg, dict) else ""
            if msg_type == "ping":
                await websocket.send_text(json.dumps(make_envelope("pong", {}, lot_id=lot_id)))
            elif msg_type == "snapshot":
                fresh = await _build_lot_snapshot(lot_id)
                if fresh is not None:
                    await websocket.send_text(
                        json.dumps(make_envelope("snapshot", fresh, lot_id=lot_id))
                    )
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect_lot(lot_id, websocket)


@router.websocket("/ws/catalog")
async def catalog_ws(websocket: WebSocket) -> None:
    await ws_manager.connect_catalog(websocket)
    try:
        await websocket.send_text(json.dumps(make_envelope("connected", {"stream": "catalog"})))
        while True:
            raw = await websocket.receive_text()
            if "ping" in raw.lower():
                await websocket.send_text(json.dumps(make_envelope("pong", {})))
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect_catalog(websocket)


@router.websocket("/ws/evening-sale")
async def evening_sale_ws(websocket: WebSocket) -> None:
    await ws_manager.connect_evening_sale(websocket)
    try:
        await websocket.send_text(json.dumps(make_envelope("connected", {"stream": "evening-sale"})))
        while True:
            raw = await websocket.receive_text()
            if "ping" in raw.lower():
                await websocket.send_text(json.dumps(make_envelope("pong", {})))
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect_evening_sale(websocket)


@router.websocket("/ws/user")
async def user_notifications_ws(
    websocket: WebSocket,
    token: Optional[str] = Query(default=None),
) -> None:
    if not token:
        await websocket.close(code=4401, reason="Authentication token required")
        return
    try:
        payload = decode_access_token(token)
        user_id = str(payload["sub"])
    except (HTTPException, KeyError):
        await websocket.close(code=4401, reason="Invalid token")
        return

    session_factory = get_session_factory()
    async with session_factory() as session:
        active = await session.scalar(
            select(User.id).where(User.id == user_id, User.is_active.is_(True))
        )
    if active is None:
        await websocket.close(code=4401, reason="Account inactive")
        return

    await ws_manager.connect_user(user_id, websocket)
    try:
        await websocket.send_text(json.dumps(make_envelope("connected", {"stream": "user"})))
        while True:
            raw = await websocket.receive_text()
            if "ping" in raw.lower():
                await websocket.send_text(json.dumps(make_envelope("pong", {})))
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect_user(user_id, websocket)
