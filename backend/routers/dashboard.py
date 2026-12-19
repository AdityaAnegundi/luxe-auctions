"""Bidder dashboard router: active bids, watchlist, notifications, and escrow invoices."""

from typing import Dict, List, Set

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.audit import record_audit_log
from backend.database import get_db, utc_now
from backend.models import Bid, EscrowInvoice, Lot, Notification, ProxyBid, User, WatchlistItem
from backend.rate_limit import get_client_ip
from backend.schemas import (
    BidderLotEntry,
    EscrowInvoiceOut,
    LotSummaryOut,
    NotificationOut,
)
from backend.security import get_current_user
from backend.serializers import (
    fetch_user_handles,
    fetch_watched_lot_ids,
    primary_image_url,
    serialize_lot_summary,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


@router.get("/bids", response_model=List[BidderLotEntry])
async def get_my_bids(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> List[BidderLotEntry]:
    highest_rows = await session.execute(
        select(Bid.lot_id, func.max(Bid.amount_cents))
        .where(Bid.bidder_id == current_user.id)
        .group_by(Bid.lot_id)
    )
    highest_by_lot: Dict[str, int] = {lot_id: int(amt) for lot_id, amt in highest_rows.all()}
    if not highest_by_lot:
        return []

    lot_ids = list(highest_by_lot.keys())
    lots = list(
        (
            await session.scalars(
                select(Lot)
                .options(selectinload(Lot.images))
                .where(Lot.id.in_(lot_ids))
                .order_by(Lot.status.asc(), func.coalesce(Lot.ends_at, Lot.created_at).asc())
            )
        ).all()
    )
    proxy_rows = await session.execute(
        select(ProxyBid.lot_id, ProxyBid.max_amount_cents).where(
            ProxyBid.bidder_id == current_user.id,
            ProxyBid.lot_id.in_(lot_ids),
            ProxyBid.is_active.is_(True),
        )
    )
    proxies = {lid: int(m) for lid, m in proxy_rows.all()}
    leader_ids: Set[str] = {lot.high_bidder_id for lot in lots if lot.high_bidder_id}
    handles = await fetch_user_handles(session, leader_ids)
    watched_ids = await fetch_watched_lot_ids(session, current_user.id, lot_ids)

    entries: List[BidderLotEntry] = []
    for lot in lots:
        if lot.status == "closed":
            position = "won" if lot.winner_id == current_user.id else "lost"
        else:
            position = "winning" if lot.high_bidder_id == current_user.id else "outbid"
        summary = serialize_lot_summary(
            lot,
            high_bidder_handle=handles.get(lot.high_bidder_id) if lot.high_bidder_id else None,
            watched_ids=watched_ids,
            viewer_id=current_user.id,
        )
        entries.append(
            BidderLotEntry(
                lot=summary,
                my_highest_bid_cents=highest_by_lot[lot.id],
                my_proxy_max_cents=proxies.get(lot.id),
                position=position,
            )
        )
    return entries


@router.get("/watchlist", response_model=List[LotSummaryOut])
async def get_my_watchlist(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> List[LotSummaryOut]:
    lot_ids = list(
        (
            await session.scalars(
                select(WatchlistItem.lot_id)
                .where(WatchlistItem.user_id == current_user.id)
                .order_by(WatchlistItem.created_at.desc())
            )
        ).all()
    )
    if not lot_ids:
        return []
    lots = list(
        (
            await session.scalars(
                select(Lot).options(selectinload(Lot.images)).where(Lot.id.in_(lot_ids))
            )
        ).all()
    )
    lots_by_id = {lot.id: lot for lot in lots}
    ordered = [lots_by_id[lid] for lid in lot_ids if lid in lots_by_id]
    handles = await fetch_user_handles(
        session, {lot.high_bidder_id for lot in ordered if lot.high_bidder_id}
    )
    watched_set = set(lot_ids)
    return [
        serialize_lot_summary(
            lot,
            high_bidder_handle=handles.get(lot.high_bidder_id) if lot.high_bidder_id else None,
            watched_ids=watched_set,
            viewer_id=current_user.id,
        )
        for lot in ordered
    ]


@router.get("/invoices", response_model=List[EscrowInvoiceOut])
async def get_my_invoices(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> List[EscrowInvoiceOut]:
    rows = list(
        (
            await session.scalars(
                select(EscrowInvoice)
                .options(selectinload(EscrowInvoice.lot).selectinload(Lot.images))
                .where(EscrowInvoice.buyer_id == current_user.id)
                .order_by(EscrowInvoice.issued_at.desc())
            )
        ).all()
    )
    return [
        EscrowInvoiceOut(
            id=inv.id,
            invoice_number=inv.invoice_number,
            lot_id=inv.lot_id,
            lot_number=inv.lot.lot_number,
            lot_title=inv.lot.title,
            lot_image_url=primary_image_url(inv.lot),
            hammer_price_cents=inv.hammer_price_cents,
            buyers_premium_cents=inv.buyers_premium_cents,
            insurance_shipping_cents=inv.insurance_shipping_cents,
            total_cents=inv.total_cents,
            wire_reference=inv.wire_reference,
            status=inv.status,
            issued_at=inv.issued_at,
            paid_at=inv.paid_at,
        )
        for inv in rows
    ]


@router.post("/invoices/{invoice_id}/pay-mock", response_model=EscrowInvoiceOut)
async def pay_mock_invoice(
    invoice_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> EscrowInvoiceOut:
    inv = await session.scalar(
        select(EscrowInvoice)
        .options(selectinload(EscrowInvoice.lot).selectinload(Lot.images))
        .where(EscrowInvoice.id == invoice_id)
    )
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    if inv.buyer_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized for this invoice.")

    if inv.status == "pending_escrow":
        inv.status = "paid_mock"
        inv.paid_at = utc_now()
        await record_audit_log(
            session=session,
            action="invoice.mock_paid",
            entity_type="escrow_invoice",
            entity_id=inv.id,
            actor_id=current_user.id,
            ip_address=get_client_ip(request),
            metadata={"invoice_number": inv.invoice_number, "total_cents": inv.total_cents},
        )
        await session.commit()

    return EscrowInvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
        lot_id=inv.lot_id,
        lot_number=inv.lot.lot_number,
        lot_title=inv.lot.title,
        lot_image_url=primary_image_url(inv.lot),
        hammer_price_cents=inv.hammer_price_cents,
        buyers_premium_cents=inv.buyers_premium_cents,
        insurance_shipping_cents=inv.insurance_shipping_cents,
        total_cents=inv.total_cents,
        wire_reference=inv.wire_reference,
        status=inv.status,
        issued_at=inv.issued_at,
        paid_at=inv.paid_at,
    )


@router.get("/notifications", response_model=List[NotificationOut])
async def get_my_notifications(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> List[NotificationOut]:
    rows = list(
        (
            await session.scalars(
                select(Notification)
                .where(Notification.user_id == current_user.id)
                .order_by(Notification.created_at.desc())
                .limit(50)
            )
        ).all()
    )
    return [NotificationOut.model_validate(n) for n in rows]


@router.post("/notifications/{notification_id}/read", response_model=NotificationOut)
async def mark_notification_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> NotificationOut:
    notif = await session.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == current_user.id,
        )
    )
    if notif is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found.")
    notif.is_read = True
    await session.commit()
    return NotificationOut.model_validate(notif)


@router.post("/notifications/read-all", status_code=status.HTTP_200_OK)
async def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> dict:
    await session.execute(
        update(Notification)
        .where(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    await session.commit()
    return {"status": "ok"}
