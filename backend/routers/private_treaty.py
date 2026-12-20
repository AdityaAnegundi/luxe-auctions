"""Private Treaty Negotiation Desk routes for closed-unsold ('passed') lots."""

import uuid
from datetime import timedelta
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.audit import record_audit_log
from backend.certificates import issue_certificate_for_lot
from backend.config import get_settings
from backend.database import get_db, get_session_factory, immediate_write_mode, utc_now
from backend.escrow_ledger import (
    append_ledger_entry,
    ensure_opening_deposit,
    get_lot_active_hold,
    get_wallet_summary,
    record_bid_hold,
    release_lot_hold,
)
from backend.increments import (
    compute_bid_hold_cents,
    compute_buyers_premium_cents,
    format_usd_cents,
)
from backend.models import EscrowInvoice, Lot, Notification, PrivateOffer, User
from backend.rate_limit import get_client_ip
from backend.schemas import (
    PrivateOfferCounterRequest,
    PrivateOfferCreateRequest,
    PrivateOfferOut,
    PrivateOfferRespondRequest,
)
from backend.security import get_current_user
from backend.webhooks import schedule_webhook_event
from backend.ws_manager import ws_manager

router = APIRouter(prefix="/api/v1", tags=["private-treaty"])


def _serialize_offer(offer: PrivateOffer) -> PrivateOfferOut:
    lot = offer.lot
    buyer = offer.buyer
    primary = None
    if lot and lot.images:
        primary = next((img.url for img in lot.images if img.is_primary), None) or lot.images[0].url
    return PrivateOfferOut(
        id=offer.id,
        lot_id=offer.lot_id,
        lot_number=lot.lot_number if lot else "",
        lot_title=lot.title if lot else "",
        lot_status=lot.status if lot else "",
        lot_estimate_low_cents=lot.estimate_low_cents if lot else 0,
        lot_estimate_high_cents=lot.estimate_high_cents if lot else 0,
        lot_primary_image_url=primary,
        buyer_id=offer.buyer_id,
        buyer_handle=buyer.paddle_handle if buyer else "",
        buyer_name=buyer.full_name if buyer else "",
        consignor_id=lot.consignor_id if lot else "",
        offer_cents=offer.offer_cents,
        counter_cents=offer.counter_cents,
        status=offer.status,
        note=offer.note,
        expires_at=offer.expires_at,
        created_at=offer.created_at,
        updated_at=offer.updated_at,
    )


async def _load_offer_full(session: AsyncSession, offer_id: str) -> Optional[PrivateOffer]:
    return await session.scalar(
        select(PrivateOffer)
        .options(
            selectinload(PrivateOffer.buyer),
            selectinload(PrivateOffer.lot).selectinload(Lot.images),
        )
        .where(PrivateOffer.id == offer_id)
    )


@router.get("/private-offers", response_model=List[PrivateOfferOut])
async def list_private_offers(
    lot_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> List[PrivateOfferOut]:
    stmt = (
        select(PrivateOffer)
        .join(Lot, Lot.id == PrivateOffer.lot_id)
        .options(
            selectinload(PrivateOffer.buyer),
            selectinload(PrivateOffer.lot).selectinload(Lot.images),
        )
        .order_by(desc(PrivateOffer.created_at))
    )
    if lot_id:
        stmt = stmt.where(PrivateOffer.lot_id == lot_id)

    if current_user.role == "admin":
        pass
    elif current_user.role == "consignor":
        stmt = stmt.where(
            (PrivateOffer.buyer_id == current_user.id) | (Lot.consignor_id == current_user.id)
        )
    else:
        stmt = stmt.where(PrivateOffer.buyer_id == current_user.id)

    rows = list((await session.scalars(stmt)).all())
    return [_serialize_offer(row) for row in rows]


@router.post("/lots/{lot_id}/private-offers", response_model=PrivateOfferOut, status_code=201)
async def submit_private_offer(
    lot_id: str,
    payload: PrivateOfferCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
) -> PrivateOfferOut:
    session_factory = get_session_factory()
    now = utc_now()
    ip_addr = get_client_ip(request)

    with immediate_write_mode():
        async with session_factory() as session:
            lot = await session.scalar(
                select(Lot).options(selectinload(Lot.images)).where(Lot.id == lot_id)
            )
            if lot is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
            if lot.status != "passed":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Private Treaty offers are only accepted on passed (closed-unsold) lots.",
                )
            if lot.consignor_id == current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Consignors cannot submit private treaty offers on their own lots.",
                )

            existing_open = await session.scalar(
                select(PrivateOffer).where(
                    PrivateOffer.lot_id == lot_id,
                    PrivateOffer.buyer_id == current_user.id,
                    PrivateOffer.status.in_(("pending", "countered")),
                )
            )
            if existing_open is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="You already have an active private treaty offer on this lot. Withdraw it before submitting another.",
                )

            buyer = await session.scalar(select(User).where(User.id == current_user.id))
            if buyer is None:
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account unavailable.")

            await ensure_opening_deposit(session, buyer, now=now)
            wallet = await get_wallet_summary(session, buyer)
            existing_hold = await get_lot_active_hold(session, buyer.id, lot_id)
            needed_hold = compute_bid_hold_cents(payload.offer_cents)
            extra_hold = max(0, needed_hold - existing_hold)
            if extra_hold > wallet["available_cents"]:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail="Insufficient verified buying power for the 10% private treaty escrow hold ({} required, {} available).".format(
                        format_usd_cents(extra_hold),
                        format_usd_cents(wallet["available_cents"]),
                    ),
                )

            offer = PrivateOffer(
                lot_id=lot_id,
                buyer_id=buyer.id,
                offer_cents=payload.offer_cents,
                status="pending",
                note=(payload.note or "").strip(),
                expires_at=now + timedelta(days=7),
                created_at=now,
                updated_at=now,
            )
            session.add(offer)
            await session.flush()

            if extra_hold > 0:
                await record_bid_hold(
                    session,
                    user=buyer,
                    lot_id=lot_id,
                    lot_number=lot.lot_number,
                    amount_cents=extra_hold,
                    now=now,
                )

            session.add(
                Notification(
                    user_id=lot.consignor_id,
                    lot_id=lot_id,
                    type="system",
                    title="Private Treaty Offer on {}".format(lot.lot_number),
                    body="{} submitted a private offer of {} on '{}'.".format(
                        buyer.paddle_handle,
                        format_usd_cents(payload.offer_cents),
                        lot.title,
                    ),
                    created_at=now,
                )
            )
            await record_audit_log(
                session=session,
                action="private_offer.submitted",
                entity_type="private_offer",
                entity_id=offer.id,
                actor_id=buyer.id,
                ip_address=ip_addr,
                metadata={
                    "lot_id": lot_id,
                    "lot_number": lot.lot_number,
                    "offer_cents": payload.offer_cents,
                    "hold_cents": needed_hold,
                },
            )
            await session.commit()
            loaded = await _load_offer_full(session, offer.id)
            return _serialize_offer(loaded or offer)


@router.post("/private-offers/{offer_id}/counter", response_model=PrivateOfferOut)
async def counter_private_offer(
    offer_id: str,
    payload: PrivateOfferCounterRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
) -> PrivateOfferOut:
    session_factory = get_session_factory()
    now = utc_now()
    ip_addr = get_client_ip(request)

    with immediate_write_mode():
        async with session_factory() as session:
            offer = await _load_offer_full(session, offer_id)
            if offer is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Private offer not found.")
            if current_user.role != "admin" and offer.lot.consignor_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the consignor or house admin can counter private offers.",
                )
            if offer.lot.status != "passed" or offer.status not in ("pending", "countered"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Only active offers on passed lots can be countered.",
                )

            offer.counter_cents = payload.counter_cents
            offer.status = "countered"
            if payload.note.strip():
                offer.note = payload.note.strip()
            offer.updated_at = now

            session.add(
                Notification(
                    user_id=offer.buyer_id,
                    lot_id=offer.lot_id,
                    type="system",
                    title="Counter-Offer on {}".format(offer.lot.lot_number),
                    body="House/Consignor countered your offer on '{}' at {}.".format(
                        offer.lot.title,
                        format_usd_cents(payload.counter_cents),
                    ),
                    created_at=now,
                )
            )
            await record_audit_log(
                session=session,
                action="private_offer.countered",
                entity_type="private_offer",
                entity_id=offer.id,
                actor_id=current_user.id,
                ip_address=ip_addr,
                metadata={
                    "lot_id": offer.lot_id,
                    "counter_cents": payload.counter_cents,
                },
            )
            await session.commit()
            loaded = await _load_offer_full(session, offer.id)
            return _serialize_offer(loaded or offer)


@router.post("/private-offers/{offer_id}/respond", response_model=PrivateOfferOut)
async def respond_private_offer(
    offer_id: str,
    payload: PrivateOfferRespondRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
) -> PrivateOfferOut:
    settings = get_settings()
    session_factory = get_session_factory()
    now = utc_now()
    ip_addr = get_client_ip(request)
    ws_sold_payload: Optional[Dict[str, object]] = None
    lot_id_broadcast: Optional[str] = None

    with immediate_write_mode():
        async with session_factory() as session:
            offer = await _load_offer_full(session, offer_id)
            if offer is None:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Private offer not found.")

            lot = offer.lot
            is_admin = current_user.role == "admin"
            is_consignor = lot.consignor_id == current_user.id
            is_buyer = offer.buyer_id == current_user.id

            if offer.status not in ("pending", "countered"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="This private offer is already '{}'.".format(offer.status),
                )

            action = payload.action
            if action == "withdraw":
                if not (is_buyer or is_admin):
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the buyer can withdraw.")
                await release_lot_hold(
                    session,
                    user_id=offer.buyer_id,
                    lot_id=offer.lot_id,
                    lot_number=lot.lot_number,
                    reason="private treaty offer withdrawn",
                    now=now,
                )
                offer.status = "withdrawn"
                if payload.note.strip():
                    offer.note = payload.note.strip()
                offer.updated_at = now
                await record_audit_log(
                    session=session,
                    action="private_offer.withdrawn",
                    entity_type="private_offer",
                    entity_id=offer.id,
                    actor_id=current_user.id,
                    ip_address=ip_addr,
                    metadata={"lot_id": offer.lot_id},
                )
                await session.commit()
                loaded = await _load_offer_full(session, offer.id)
                return _serialize_offer(loaded or offer)

            if action == "reject":
                if offer.status == "pending" and not (is_consignor or is_admin):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Only consignor or admin can decline a buyer offer.",
                    )
                if offer.status == "countered" and not (is_buyer or is_consignor or is_admin):
                    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized.")
                await release_lot_hold(
                    session,
                    user_id=offer.buyer_id,
                    lot_id=offer.lot_id,
                    lot_number=lot.lot_number,
                    reason="private treaty offer declined",
                    now=now,
                )
                offer.status = "rejected"
                if payload.note.strip():
                    offer.note = payload.note.strip()
                offer.updated_at = now
                await record_audit_log(
                    session=session,
                    action="private_offer.rejected",
                    entity_type="private_offer",
                    entity_id=offer.id,
                    actor_id=current_user.id,
                    ip_address=ip_addr,
                    metadata={"lot_id": offer.lot_id},
                )
                await session.commit()
                loaded = await _load_offer_full(session, offer.id)
                return _serialize_offer(loaded or offer)

            # action == "accept"
            if lot.status != "passed":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Lot is no longer available for private treaty settlement.",
                )
            if offer.status == "pending" and not (is_consignor or is_admin):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only consignor or admin can accept a pending offer.",
                )
            if offer.status == "countered" and not (is_buyer or is_admin):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only the buyer (or admin) can accept a countered offer.",
                )

            agreed_cents = (
                int(offer.counter_cents)
                if offer.status == "countered" and offer.counter_cents is not None
                else int(offer.offer_cents)
            )
            buyer = await session.scalar(select(User).where(User.id == offer.buyer_id))
            if buyer is None:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Buyer account missing.")

            await ensure_opening_deposit(session, buyer, now=now)
            existing_hold = await get_lot_active_hold(session, buyer.id, lot.id)
            required_hold = compute_bid_hold_cents(agreed_cents)
            if required_hold > existing_hold:
                wallet = await get_wallet_summary(session, buyer)
                delta = required_hold - existing_hold
                if delta > wallet["available_cents"]:
                    raise HTTPException(
                        status_code=status.HTTP_402_PAYMENT_REQUIRED,
                        detail="Insufficient buying power to cover the countered treaty amount.",
                    )

            # Release buyer's hold cleanly and settle full amount + tiered Buyer's Premium
            await release_lot_hold(
                session,
                user_id=buyer.id,
                lot_id=lot.id,
                lot_number=lot.lot_number,
                reason="applied to private treaty settlement {}".format(lot.lot_number),
                now=now,
            )

            premium = compute_buyers_premium_cents(agreed_cents)
            shipping = settings.default_shipping_insurance_cents
            total = agreed_cents + premium + shipping
            invoice_number = "PT-{}-{}".format(now.year, str(uuid.uuid4())[:8].upper())
            wire_ref = "LUXE-PT-{}".format(str(uuid.uuid4())[:10].upper())

            inv = await session.scalar(select(EscrowInvoice).where(EscrowInvoice.lot_id == lot.id))
            if inv is None:
                inv = EscrowInvoice(
                    invoice_number=invoice_number,
                    lot_id=lot.id,
                    buyer_id=buyer.id,
                    hammer_price_cents=agreed_cents,
                    buyers_premium_cents=premium,
                    insurance_shipping_cents=shipping,
                    total_cents=total,
                    wire_reference=wire_ref,
                    status="paid_mock",
                    fulfillment_stage="escrow_funded",
                    fulfillment_notes="Settled via Private Treaty Negotiation Desk.",
                    fulfillment_updated_at=now,
                    issued_at=now,
                    paid_at=now,
                )
                session.add(inv)
                await session.flush()

            await append_ledger_entry(
                session,
                user_id=buyer.id,
                lot_id=lot.id,
                entry_type="settlement",
                direction="debit",
                amount_cents=agreed_cents,
                reference_code=inv.invoice_number,
                description="Private treaty settlement for {}".format(lot.lot_number),
                now=now,
            )
            if premium > 0:
                await append_ledger_entry(
                    session,
                    user_id=buyer.id,
                    lot_id=lot.id,
                    entry_type="buyers_premium",
                    direction="debit",
                    amount_cents=premium,
                    reference_code=inv.invoice_number,
                    description="Tiered buyer's premium on {}".format(lot.lot_number),
                    now=now,
                )

            lot.status = "sold"
            lot.winner_id = buyer.id
            lot.high_bidder_id = buyer.id
            lot.current_price_cents = agreed_cents
            lot.reserve_met = True
            lot.closed_at = now
            lot.updated_at = now
            lot.version = int(lot.version or 1) + 1
            await session.flush()

            cert = await issue_certificate_for_lot(
                session,
                lot=lot,
                winner_id=buyer.id,
                winner_handle=buyer.paddle_handle,
                invoice=inv,
                issued_at=now,
            )

            # Release any competing buyers' holds on this lot and close competing offers
            other_offers = list(
                (
                    await session.scalars(
                        select(PrivateOffer).where(
                            PrivateOffer.lot_id == lot.id,
                            PrivateOffer.id != offer.id,
                            PrivateOffer.status.in_(("pending", "countered")),
                        )
                    )
                ).all()
            )
            for rival_offer in other_offers:
                await release_lot_hold(
                    session,
                    user_id=rival_offer.buyer_id,
                    lot_id=lot.id,
                    lot_number=lot.lot_number,
                    reason="superseded by accepted private treaty",
                    now=now,
                )
                rival_offer.status = "rejected"
                rival_offer.updated_at = now

            offer.status = "accepted"
            if payload.note.strip():
                offer.note = payload.note.strip()
            offer.updated_at = now

            session.add(
                Notification(
                    user_id=buyer.id,
                    lot_id=lot.id,
                    type="won",
                    title="Private Treaty Accepted — {}".format(lot.lot_number),
                    body="Agreed price {} on '{}'. Invoice {} & Certificate {} issued.".format(
                        format_usd_cents(agreed_cents),
                        lot.title,
                        inv.invoice_number,
                        cert.cert_hash[:12],
                    ),
                    created_at=now,
                )
            )
            session.add(
                Notification(
                    user_id=lot.consignor_id,
                    lot_id=lot.id,
                    type="system",
                    title="Private Treaty Settled — {}".format(lot.lot_number),
                    body="Lot sold via private treaty at {} to {}.".format(
                        format_usd_cents(agreed_cents), buyer.paddle_handle
                    ),
                    created_at=now,
                )
            )
            await record_audit_log(
                session=session,
                action="private_offer.accepted",
                entity_type="private_offer",
                entity_id=offer.id,
                actor_id=current_user.id,
                ip_address=ip_addr,
                metadata={
                    "lot_id": lot.id,
                    "lot_number": lot.lot_number,
                    "agreed_cents": agreed_cents,
                    "invoice_number": inv.invoice_number,
                    "cert_hash": cert.cert_hash,
                },
            )
            await session.commit()

            lot_id_broadcast = lot.id
            ws_sold_payload = {
                "status": "sold",
                "sold": True,
                "winner_handle": buyer.paddle_handle,
                "current_price_cents": agreed_cents,
                "reserve_status": "met",
                "bid_count": lot.bid_count,
                "cert_hash": cert.cert_hash,
                "closed_at": now.isoformat(),
            }
            loaded = await _load_offer_full(session, offer.id)
            result = _serialize_offer(loaded or offer)

    if ws_sold_payload is not None and lot_id_broadcast is not None:
        await ws_manager.broadcast_lot(lot_id_broadcast, "lot_closed", ws_sold_payload)
        await ws_manager.broadcast_catalog("lot_closed", ws_sold_payload, lot_id=lot_id_broadcast)
        schedule_webhook_event("lot.closed", {"lot_id": lot_id_broadcast, **ws_sold_payload})

    return result
