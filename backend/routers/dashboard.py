"""Bidder dashboard router: active bids, watchlist, wallet ledger, notifications, and escrow invoices."""

from typing import Dict, List, Set

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.audit import record_audit_log
from backend.certificates import issue_certificate_for_lot
from backend.database import get_db, utc_now
from backend.escrow_ledger import (
    append_ledger_entry,
    ensure_opening_deposit,
    get_wallet_summary,
    release_lot_hold,
)
from backend.increments import compute_tiered_buyers_premium, format_usd_cents
from backend.models import (
    Bid,
    Certificate,
    EscrowInvoice,
    Lot,
    Notification,
    ProxyBid,
    User,
    WatchlistItem,
)
from backend.rate_limit import get_client_ip
from backend.schemas import (
    BidderLotEntry,
    BuyersPremiumTierOut,
    CreditIncreaseRequest,
    EscrowInvoiceOut,
    LotSummaryOut,
    NotificationOut,
    WalletSummaryOut,
)
from backend.security import get_current_user
from backend.serializers import (
    fetch_user_handles,
    fetch_watched_lot_ids,
    primary_image_url,
    serialize_lot_summary,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


async def _serialize_invoice(session: AsyncSession, inv: EscrowInvoice) -> EscrowInvoiceOut:
    _, breakdown = compute_tiered_buyers_premium(inv.hammer_price_cents)
    cert_hash = await session.scalar(select(Certificate.cert_hash).where(Certificate.lot_id == inv.lot_id))
    return EscrowInvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
        lot_id=inv.lot_id,
        lot_number=inv.lot.lot_number,
        lot_title=inv.lot.title,
        lot_image_url=primary_image_url(inv.lot),
        hammer_price_cents=inv.hammer_price_cents,
        buyers_premium_cents=inv.buyers_premium_cents,
        buyers_premium_breakdown=[BuyersPremiumTierOut(**t) for t in breakdown],
        insurance_shipping_cents=inv.insurance_shipping_cents,
        total_cents=inv.total_cents,
        wire_reference=inv.wire_reference,
        status=inv.status,
        fulfillment_stage=inv.fulfillment_stage,
        fulfillment_updated_at=inv.fulfillment_updated_at,
        fulfillment_notes=inv.fulfillment_notes,
        cert_hash=cert_hash,
        issued_at=inv.issued_at,
        paid_at=inv.paid_at,
    )


@router.get("/wallet", response_model=WalletSummaryOut)
async def get_my_wallet(
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> WalletSummaryOut:
    user = await session.scalar(select(User).where(User.id == current_user.id))
    assert user is not None
    summary = await get_wallet_summary(session, user)
    await session.commit()
    return WalletSummaryOut(**summary)


@router.post("/wallet/request-credit", response_model=WalletSummaryOut)
async def request_credit_increase(
    payload: CreditIncreaseRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> WalletSummaryOut:
    user = await session.scalar(select(User).where(User.id == current_user.id))
    assert user is not None
    if payload.requested_limit_cents <= user.credit_limit_cents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Requested buying power must exceed your current limit of {}.".format(
                format_usd_cents(user.credit_limit_cents)
            ),
        )
    user.credit_request_status = "pending"
    user.credit_request_cents = payload.requested_limit_cents
    await record_audit_log(
        session=session,
        action="wallet.credit_requested",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        ip_address=get_client_ip(request),
        metadata={"requested_limit_cents": payload.requested_limit_cents},
    )
    summary = await get_wallet_summary(session, user)
    await session.commit()
    return WalletSummaryOut(**summary)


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
    return [await _serialize_invoice(session, inv) for inv in rows]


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
        now = utc_now()
        buyer = await session.scalar(select(User).where(User.id == inv.buyer_id))
        if buyer is not None:
            await ensure_opening_deposit(session, buyer, now=now)
            await release_lot_hold(
                session,
                user_id=buyer.id,
                lot_id=inv.lot_id,
                lot_number=inv.lot.lot_number,
                reason="applied to escrow settlement {}".format(inv.invoice_number),
                now=now,
            )
            await append_ledger_entry(
                session,
                user_id=buyer.id,
                lot_id=inv.lot_id,
                entry_type="settlement",
                direction="debit",
                amount_cents=inv.hammer_price_cents,
                reference_code=inv.invoice_number,
                description="Hammer settlement for {}".format(inv.lot.lot_number),
                now=now,
            )
            if inv.buyers_premium_cents > 0:
                await append_ledger_entry(
                    session,
                    user_id=buyer.id,
                    lot_id=inv.lot_id,
                    entry_type="buyers_premium",
                    direction="debit",
                    amount_cents=inv.buyers_premium_cents,
                    reference_code=inv.invoice_number,
                    description="Tiered buyer's premium on {}".format(inv.lot.lot_number),
                    now=now,
                )
            await issue_certificate_for_lot(
                session,
                lot=inv.lot,
                winner_id=buyer.id,
                winner_handle=buyer.paddle_handle,
                invoice=inv,
                issued_at=now,
            )

        inv.status = "paid_mock"
        inv.paid_at = now
        inv.fulfillment_stage = "escrow_funded"
        inv.fulfillment_updated_at = now
        inv.fulfillment_notes = "Mock escrow wire received. Scheduled for vault authenticity sign-off."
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

    return await _serialize_invoice(session, inv)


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
