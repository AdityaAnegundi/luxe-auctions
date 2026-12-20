"""Atomic auction engine: locking, proxy bidding, anti-sniping soft close, and closeout."""

import asyncio
import json
import logging
import random
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.audit import record_audit_log
from backend.certificates import issue_certificate_for_lot
from backend.config import get_settings
from backend.database import get_session_factory, immediate_write_mode, utc_now
from backend.escrow_ledger import (
    ensure_opening_deposit,
    get_lot_active_hold,
    record_bid_hold,
    release_lot_hold,
)
from backend.increments import (
    MAX_ALLOWED_BID_CENTS,
    compute_bid_hold_cents,
    compute_buyers_premium_cents,
    compute_min_next_bid_cents,
    format_usd_cents,
    get_increment_cents,
)
from backend.models import Bid, EscrowInvoice, EveningSaleSession, Lot, Notification, ProxyBid, User
from backend.observability import telemetry
from backend.risk_engine import evaluate_bid_risk
from backend.webhooks import schedule_webhook_event
from backend.ws_manager import ws_manager

logger = logging.getLogger(__name__)

MAX_LOCK_RETRIES = 6


class AuctionError(Exception):
    """Domain error mapped cleanly to HTTP status codes in routers."""

    def __init__(
        self,
        status_code: int,
        code: str,
        detail: str,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.detail = detail
        self.extra = extra or {}


class _RetryableConflict(Exception):
    """Internal signal to retry an optimistic/busy transaction."""


@dataclass
class BidResult:
    outcome: str
    message: str
    lot_id: str
    current_price_cents: int
    min_next_bid_cents: int
    high_bidder_id: Optional[str]
    high_bidder_handle: Optional[str]
    bid_count: int
    reserve_status: str
    my_proxy_max_cents: Optional[int]
    ends_at: Optional[datetime]
    extended: bool
    extension_count: int
    server_now: datetime
    primary_bid: Optional[Dict[str, Any]] = None
    emitted_bids: List[Dict[str, Any]] = field(default_factory=list)
    outbid_user_id: Optional[str] = None
    outbid_notification: Optional[Dict[str, Any]] = None
    idempotent_replay: bool = False
    evening_sale_event: Optional[Dict[str, Any]] = None


def reserve_status_label(lot: Lot) -> str:
    if lot.reserve_price_cents is None:
        return "no_reserve"
    return "met" if lot.reserve_met else "not_met"


def _serialize_bid(bid: Bid, bidder_handle: str, viewer_id: Optional[str] = None) -> Dict[str, Any]:
    return {
        "id": bid.id,
        "lot_id": bid.lot_id,
        "sequence_no": bid.sequence_no,
        "amount_cents": bid.amount_cents,
        "bidder_handle": bidder_handle,
        "status": bid.status,
        "is_auto": bid.is_auto,
        "triggered_soft_close": bid.triggered_soft_close,
        "is_mine": viewer_id is not None and bid.bidder_id == viewer_id,
        "created_at": bid.created_at,
    }


def _is_retryable_db_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    return any(tok in msg for tok in ("locked", "busy", "deadlock", "serialization"))


def _ensure_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


async def _load_lot_for_write(session: AsyncSession, lot_id: str) -> Optional[Lot]:
    stmt = select(Lot).where(Lot.id == lot_id)
    bind = session.get_bind()
    if bind is not None and bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()
    return await session.scalar(stmt)


async def _next_sequence_no(session: AsyncSession, lot_id: str) -> int:
    current_max = await session.scalar(
        select(func.coalesce(func.max(Bid.sequence_no), 0)).where(Bid.lot_id == lot_id)
    )
    return int(current_max or 0) + 1


async def _place_bid_once(
    lot_id: str,
    bidder_id: str,
    amount_cents: int,
    is_proxy: bool,
    client_request_id: Optional[str],
    ip_address: Optional[str],
) -> BidResult:
    settings = get_settings()
    session_factory = get_session_factory()
    now = utc_now()

    with immediate_write_mode():
        async with session_factory() as session:
            # 1. Lock the lot row (BEGIN IMMEDIATE on SQLite, SELECT FOR UPDATE on Postgres)
            lot = await _load_lot_for_write(session, lot_id)
            if lot is None:
                raise AuctionError(404, "lot_not_found", "Auction lot not found.")

            bidder = await session.scalar(select(User).where(User.id == bidder_id))
            if bidder is None or not bidder.is_active:
                raise AuctionError(401, "inactive_user", "Bidder account is inactive.")

            # 2. Idempotency replay check (makes optimistic client retries completely safe)
            if client_request_id:
                existing = await session.scalar(
                    select(Bid).where(
                        Bid.lot_id == lot_id,
                        Bid.bidder_id == bidder_id,
                        Bid.client_request_id == client_request_id,
                    )
                )
                if existing is not None:
                    leader_handle: Optional[str] = None
                    if lot.high_bidder_id:
                        leader_handle = await session.scalar(
                            select(User.paddle_handle).where(User.id == lot.high_bidder_id)
                        )
                    my_proxy = await session.scalar(
                        select(ProxyBid.max_amount_cents).where(
                            ProxyBid.lot_id == lot_id,
                            ProxyBid.bidder_id == bidder_id,
                            ProxyBid.is_active.is_(True),
                        )
                    )
                    return BidResult(
                        outcome=existing.status,
                        message="Bid request already processed.",
                        lot_id=lot_id,
                        current_price_cents=lot.current_price_cents,
                        min_next_bid_cents=compute_min_next_bid_cents(
                            lot.starting_price_cents, lot.current_price_cents, lot.bid_count
                        ),
                        high_bidder_id=lot.high_bidder_id,
                        high_bidder_handle=leader_handle,
                        bid_count=lot.bid_count,
                        reserve_status=reserve_status_label(lot),
                        my_proxy_max_cents=my_proxy,
                        ends_at=lot.ends_at,
                        extended=existing.triggered_soft_close,
                        extension_count=lot.extension_count,
                        server_now=now,
                        primary_bid=_serialize_bid(existing, bidder.paddle_handle, bidder.id),
                        idempotent_replay=True,
                    )

            # 3. Validate auction window & ownership
            starts_at = _ensure_utc(lot.starts_at)
            ends_at = _ensure_utc(lot.ends_at)
            if lot.status != "live":
                raise AuctionError(
                    400,
                    "lot_not_live",
                    "This lot is currently '{}' and is not accepting bids.".format(lot.status),
                )
            if starts_at and now < starts_at:
                raise AuctionError(400, "auction_not_started", "Bidding has not opened yet for this lot.")
            if ends_at and now >= ends_at:
                raise AuctionError(400, "auction_ended", "Bidding has closed for this lot.")
            if lot.consignor_id == bidder.id:
                raise AuctionError(400, "self_bid_forbidden", "Consignors cannot bid on their own lot.")
            if amount_cents <= 0 or amount_cents > MAX_ALLOWED_BID_CENTS:
                raise AuctionError(400, "invalid_amount", "Bid amount is outside allowed bounds.")

            min_next = compute_min_next_bid_cents(
                lot.starting_price_cents, lot.current_price_cents, lot.bid_count
            )
            previous_leader_id = lot.high_bidder_id
            previous_leader_handle: Optional[str] = None
            previous_leader_proxy: Optional[ProxyBid] = None
            if previous_leader_id:
                previous_leader_handle = await session.scalar(
                    select(User.paddle_handle).where(User.id == previous_leader_id)
                )
                previous_leader_proxy = await session.scalar(
                    select(ProxyBid).where(
                        ProxyBid.lot_id == lot_id,
                        ProxyBid.bidder_id == previous_leader_id,
                        ProxyBid.is_active.is_(True),
                    )
                )

            challenger_proxy = await session.scalar(
                select(ProxyBid).where(
                    ProxyBid.lot_id == lot_id,
                    ProxyBid.bidder_id == bidder.id,
                )
            )

            expected_version = lot.version
            seq = await _next_sequence_no(session, lot_id)

            # Ensure bidder has verified opening deposit & check buying power before locking bid
            available_cents, _ = await ensure_opening_deposit(session, bidder, now=now)
            existing_challenger_hold = await get_lot_active_hold(session, bidder.id, lot_id)
            effective_buying_power = available_cents + existing_challenger_hold

            if previous_leader_id != bidder.id:
                # Required hold on active bid = 10%; also ensure bid itself doesn't exceed available buying power
                projected_hold = compute_bid_hold_cents(amount_cents)
                if amount_cents > effective_buying_power or projected_hold > effective_buying_power:
                    telemetry.record_bid_outcome("insufficient_power")
                    raise AuctionError(
                        402,
                        "insufficient_buying_power",
                        "Bid of {} exceeds your available verified buying power of {} (10% refundable hold required: {}). Request a credit increase in your Collector Dashboard.".format(
                            format_usd_cents(amount_cents),
                            format_usd_cents(effective_buying_power),
                            format_usd_cents(projected_hold),
                        ),
                        extra={
                            "available_buying_power_cents": effective_buying_power,
                            "required_hold_cents": projected_hold,
                        },
                    )

            created_bids: List[Tuple[Bid, str]] = []
            new_price = lot.current_price_cents
            new_leader_id = previous_leader_id
            new_leader_handle = previous_leader_handle
            new_bid_count = lot.bid_count
            outcome = "accepted"
            message = "Your bid of {} is now leading.".format(format_usd_cents(amount_cents))
            my_proxy_max: Optional[int] = (
                challenger_proxy.max_amount_cents
                if (challenger_proxy and challenger_proxy.is_active)
                else None
            )
            price_advanced = False

            # 4. Bidding & Proxy state machine
            if previous_leader_id == bidder.id:
                if not is_proxy:
                    raise AuctionError(
                        400,
                        "already_leading",
                        "You are already the high bidder. Set a higher proxy maximum to increase your protection.",
                    )
                # Raising own active proxy ceiling silently (never bids against self)
                current_max = challenger_proxy.max_amount_cents if (challenger_proxy and challenger_proxy.is_active) else 0
                floor_required = max(current_max + 1, min_next) if current_max > 0 else min_next
                if amount_cents < floor_required:
                    if current_max > 0 and amount_cents <= current_max:
                        raise AuctionError(
                            400,
                            "proxy_not_higher",
                            "New proxy maximum must exceed your current maximum of {}.".format(
                                format_usd_cents(current_max)
                            ),
                        )
                    raise AuctionError(
                        400,
                        "bid_too_low",
                        "Proxy maximum must be at least {}.".format(format_usd_cents(min_next)),
                        extra={"current_price_cents": lot.current_price_cents, "min_next_bid_cents": min_next},
                    )
                if challenger_proxy is None:
                    challenger_proxy = ProxyBid(
                        lot_id=lot_id,
                        bidder_id=bidder.id,
                        max_amount_cents=amount_cents,
                        is_active=True,
                    )
                    session.add(challenger_proxy)
                else:
                    challenger_proxy.max_amount_cents = amount_cents
                    challenger_proxy.is_active = True
                    challenger_proxy.updated_at = now
                my_proxy_max = amount_cents
                outcome = "proxy_updated"
                message = "Proxy ceiling updated to {} while you remain high bidder.".format(
                    format_usd_cents(amount_cents)
                )
            else:
                # Challenger is a different bidder than current leader (or first bid)
                if amount_cents < min_next:
                    raise AuctionError(
                        409 if lot.bid_count > 0 else 400,
                        "bid_too_low",
                        "Minimum next bid is {} (current price: {}).".format(
                            format_usd_cents(min_next), format_usd_cents(lot.current_price_cents)
                        ),
                        extra={
                            "current_price_cents": lot.current_price_cents,
                            "min_next_bid_cents": min_next,
                        },
                    )

                def _append_bid(
                    target_bidder_id: str,
                    target_handle: str,
                    bid_amount: int,
                    status_val: str,
                    is_auto_val: bool,
                    req_id: Optional[str] = None,
                ) -> Bid:
                    nonlocal seq
                    bid_row = Bid(
                        lot_id=lot_id,
                        bidder_id=target_bidder_id,
                        sequence_no=seq,
                        amount_cents=bid_amount,
                        status=status_val,
                        is_auto=is_auto_val,
                        triggered_soft_close=False,
                        client_request_id=req_id,
                        created_at=now,
                    )
                    seq += 1
                    session.add(bid_row)
                    created_bids.append((bid_row, target_handle))
                    return bid_row

                def _upsert_proxy(max_val: int, active: bool) -> None:
                    nonlocal challenger_proxy, my_proxy_max
                    if challenger_proxy is None:
                        challenger_proxy = ProxyBid(
                            lot_id=lot_id,
                            bidder_id=bidder.id,
                            max_amount_cents=max_val,
                            is_active=active,
                            created_at=now,
                            updated_at=now,
                        )
                        session.add(challenger_proxy)
                    else:
                        challenger_proxy.max_amount_cents = max_val
                        challenger_proxy.is_active = active
                        challenger_proxy.updated_at = now
                    my_proxy_max = max_val if active else None

                price_advanced = True
                active_leader_max = (
                    previous_leader_proxy.max_amount_cents
                    if (
                        previous_leader_id
                        and previous_leader_proxy
                        and previous_leader_proxy.is_active
                        and previous_leader_proxy.max_amount_cents > lot.current_price_cents
                    )
                    else None
                )

                if lot.bid_count == 0 or active_leader_max is None:
                    # Case A / C: First bid or no defending proxy above current price
                    if is_proxy:
                        opening_price = min_next
                        _upsert_proxy(amount_cents, True)
                        _append_bid(
                            bidder.id,
                            bidder.paddle_handle,
                            opening_price,
                            "accepted",
                            False,
                            req_id=client_request_id,
                        )
                        new_price = opening_price
                        outcome = "accepted"
                        message = "Proxy active up to {}. Current leading bid is {}.".format(
                            format_usd_cents(amount_cents), format_usd_cents(opening_price)
                        )
                    else:
                        _append_bid(
                            bidder.id,
                            bidder.paddle_handle,
                            amount_cents,
                            "accepted",
                            False,
                            req_id=client_request_id,
                        )
                        new_price = amount_cents
                        outcome = "accepted"
                        message = "Your bid of {} is now leading.".format(format_usd_cents(amount_cents))
                    new_leader_id = bidder.id
                    new_leader_handle = bidder.paddle_handle
                    new_bid_count += 1
                else:
                    # Case D: Existing leader has an active defending proxy above current_price
                    assert previous_leader_id is not None
                    assert previous_leader_proxy is not None
                    assert previous_leader_handle is not None
                    leader_max = active_leader_max

                    if amount_cents < leader_max:
                        # Challenger is strictly below leader's ceiling -> leader auto-defends
                        if is_proxy:
                            _upsert_proxy(amount_cents, False)
                        _append_bid(
                            bidder.id,
                            bidder.paddle_handle,
                            amount_cents,
                            "outbid_by_proxy",
                            False,
                            req_id=client_request_id,
                        )
                        defense_price = min(leader_max, amount_cents + get_increment_cents(amount_cents))
                        _append_bid(
                            previous_leader_id,
                            previous_leader_handle,
                            defense_price,
                            "auto_accepted",
                            True,
                        )
                        new_price = defense_price
                        new_leader_id = previous_leader_id
                        new_leader_handle = previous_leader_handle
                        new_bid_count += 2
                        outcome = "outbid_by_proxy"
                        message = "You were instantly outbid by an existing proxy maximum. Current price is {}.".format(
                            format_usd_cents(defense_price)
                        )
                    elif amount_cents == leader_max:
                        # Exact tie goes to the earlier proxy holder!
                        if is_proxy:
                            _upsert_proxy(amount_cents, False)
                        _append_bid(
                            bidder.id,
                            bidder.paddle_handle,
                            amount_cents,
                            "outbid_by_proxy",
                            False,
                            req_id=client_request_id,
                        )
                        _append_bid(
                            previous_leader_id,
                            previous_leader_handle,
                            leader_max,
                            "auto_accepted",
                            True,
                        )
                        new_price = leader_max
                        new_leader_id = previous_leader_id
                        new_leader_handle = previous_leader_handle
                        new_bid_count += 2
                        outcome = "outbid_by_proxy"
                        message = "An earlier proxy bid matched {}. That bidder retains the lead.".format(
                            format_usd_cents(leader_max)
                        )
                    else:
                        # Challenger beats leader's proxy ceiling!
                        previous_leader_proxy.is_active = False
                        previous_leader_proxy.updated_at = now
                        _append_bid(
                            previous_leader_id,
                            previous_leader_handle,
                            leader_max,
                            "auto_accepted",
                            True,
                        )
                        if is_proxy:
                            win_price = min(amount_cents, leader_max + get_increment_cents(leader_max))
                            _upsert_proxy(amount_cents, True)
                            _append_bid(
                                bidder.id,
                                bidder.paddle_handle,
                                win_price,
                                "auto_accepted",
                                True,
                                req_id=client_request_id,
                            )
                            new_price = win_price
                            outcome = "auto_accepted"
                            message = "Proxy active up to {}. You outbid the prior proxy and lead at {}.".format(
                                format_usd_cents(amount_cents), format_usd_cents(win_price)
                            )
                        else:
                            _append_bid(
                                bidder.id,
                                bidder.paddle_handle,
                                amount_cents,
                                "accepted",
                                False,
                                req_id=client_request_id,
                            )
                            new_price = amount_cents
                            outcome = "accepted"
                            message = "Your bid of {} is now leading.".format(format_usd_cents(amount_cents))
                        new_leader_id = bidder.id
                        new_leader_handle = bidder.paddle_handle
                        new_bid_count += 2

            # 5. Anti-sniping soft close check (extend by 2m if within final 30s)
            extended = False
            new_ends_at = ends_at
            new_ext_count = lot.extension_count
            if price_advanced and ends_at is not None:
                remaining_seconds = (ends_at - now).total_seconds()
                if 0 < remaining_seconds <= settings.soft_close_window_seconds:
                    extended = True
                    new_ends_at = ends_at + timedelta(seconds=settings.soft_close_extension_seconds)
                    new_ext_count += 1
                    if created_bids:
                        created_bids[-1][0].triggered_soft_close = True

            # 6. Reserve status check
            new_reserve_met = (lot.reserve_price_cents is None) or (new_price >= lot.reserve_price_cents)

            # 7. Optimistic CAS UPDATE on lots (guards against lost updates on both SQLite and Postgres)
            result = await session.execute(
                update(Lot)
                .where(Lot.id == lot_id, Lot.version == expected_version)
                .values(
                    current_price_cents=new_price,
                    high_bidder_id=new_leader_id,
                    bid_count=new_bid_count,
                    reserve_met=new_reserve_met,
                    ends_at=new_ends_at,
                    extension_count=new_ext_count,
                    version=expected_version + 1,
                    updated_at=now,
                )
            )
            if result.rowcount != 1:
                await session.rollback()
                raise _RetryableConflict("Lot version changed concurrently.")

            # 7b. Double-entry escrow hold / release invariants (atomic inside same DB transaction)
            if price_advanced and new_leader_id:
                await session.flush()
                leader_bid_obj = created_bids[-1][0] if created_bids else None
                target_hold = compute_bid_hold_cents(new_price)
                if previous_leader_id and new_leader_id != previous_leader_id:
                    await release_lot_hold(
                        session,
                        user_id=previous_leader_id,
                        lot_id=lot_id,
                        lot_number=lot.lot_number,
                        reason="outbid by {}".format(new_leader_handle or "rival bidder"),
                        now=now,
                    )
                    await record_bid_hold(
                        session,
                        user=bidder,
                        lot_id=lot_id,
                        lot_number=lot.lot_number,
                        amount_cents=target_hold,
                        bid_id=leader_bid_obj.id if leader_bid_obj else None,
                        now=now,
                    )
                elif new_leader_id == previous_leader_id:
                    # Existing leader auto-defended higher: hold only the delta
                    existing_leader_hold = await get_lot_active_hold(session, new_leader_id, lot_id)
                    delta_hold = target_hold - existing_leader_hold
                    if delta_hold > 0:
                        leader_user = await session.scalar(select(User).where(User.id == new_leader_id))
                        if leader_user is not None:
                            await record_bid_hold(
                                session,
                                user=leader_user,
                                lot_id=lot_id,
                                lot_number=lot.lot_number,
                                amount_cents=delta_hold,
                                bid_id=leader_bid_obj.id if leader_bid_obj else None,
                                now=now,
                            )
                else:
                    await record_bid_hold(
                        session,
                        user=bidder,
                        lot_id=lot_id,
                        lot_number=lot.lot_number,
                        amount_cents=target_hold,
                        bid_id=leader_bid_obj.id if leader_bid_obj else None,
                        now=now,
                    )

                # 7c. Deterministic shill-bid & anomaly risk scoring (never blocks bid)
                await evaluate_bid_risk(
                    session,
                    lot=lot,
                    bid_id=leader_bid_obj.id if leader_bid_obj else None,
                    bidder_id=bidder.id,
                    bid_amount_cents=new_price,
                )

            # 8. Outbid notification (only when the lead changed hands)
            outbid_user_id: Optional[str] = None
            outbid_notif_payload: Optional[Dict[str, Any]] = None
            if previous_leader_id and new_leader_id != previous_leader_id:
                outbid_user_id = previous_leader_id
                notif = Notification(
                    user_id=previous_leader_id,
                    lot_id=lot_id,
                    type="outbid",
                    title="Outbid on {}".format(lot.lot_number),
                    body="{} surpassed your bid on '{}'. Current price is {}.".format(
                        new_leader_handle or "Another bidder",
                        lot.title,
                        format_usd_cents(new_price),
                    ),
                )
                session.add(notif)
                await session.flush()
                outbid_notif_payload = {
                    "id": notif.id,
                    "lot_id": lot_id,
                    "type": notif.type,
                    "title": notif.title,
                    "body": notif.body,
                    "current_price_cents": new_price,
                    "created_at": notif.created_at.isoformat(),
                }

            # 9. Audit trail (chained SHA-256)
            audit_action = "bid.soft_close_extended" if extended else ("proxy.updated" if outcome == "proxy_updated" else "bid.placed")
            await record_audit_log(
                session,
                action=audit_action,
                entity_type="lot",
                entity_id=lot_id,
                actor_id=bidder.id,
                ip_address=ip_address,
                metadata={
                    "lot_number": lot.lot_number,
                    "outcome": outcome,
                    "is_proxy": is_proxy,
                    "requested_amount_cents": amount_cents if not is_proxy else None,
                    "current_price_cents": new_price,
                    "extended": extended,
                    "new_ends_at": new_ends_at.isoformat() if new_ends_at else None,
                },
            )

            # 10. If a live Evening Sale targets this lot, reset going/fair-warning to on_the_block & emit stage paddle flash
            evening_sale_event: Optional[Dict[str, Any]] = None
            if outcome != "proxy_updated":
                active_sale = await session.scalar(
                    select(EveningSaleSession).where(EveningSaleSession.status == "live").limit(1)
                )
                if active_sale is not None:
                    try:
                        queue = json.loads(active_sale.lot_queue_json or "[]")
                    except ValueError:
                        queue = []
                    if 0 <= active_sale.current_index < len(queue) and queue[active_sale.current_index] == lot_id:
                        if active_sale.call_stage in ("going_once", "going_twice", "fair_warning"):
                            active_sale.call_stage = "on_the_block"
                            active_sale.updated_at = now
                        evening_sale_event = {
                            "session_id": active_sale.id,
                            "lot_id": lot_id,
                            "lot_number": lot.lot_number,
                            "paddle_handle": new_leader_handle,
                            "current_price_cents": new_price,
                            "bid_count": new_bid_count,
                            "call_stage": active_sale.call_stage,
                            "extended": extended,
                        }

            try:
                await session.commit()
            except (IntegrityError, OperationalError) as exc:
                await session.rollback()
                if isinstance(exc, IntegrityError) or _is_retryable_db_error(exc):
                    raise _RetryableConflict(str(exc)) from exc
                raise

            # Build serialized outputs after commit succeeds
            emitted_public: List[Dict[str, Any]] = [
                _serialize_bid(b, handle, viewer_id=None) for b, handle in created_bids
            ]
            primary_for_caller: Optional[Dict[str, Any]] = None
            for b, handle in created_bids:
                if b.bidder_id == bidder.id:
                    primary_for_caller = _serialize_bid(b, handle, viewer_id=bidder.id)
                    break

            next_min = compute_min_next_bid_cents(
                lot.starting_price_cents, new_price, new_bid_count
            )
            res_status = "no_reserve" if lot.reserve_price_cents is None else ("met" if new_reserve_met else "not_met")

            return BidResult(
                outcome=outcome,
                message=message,
                lot_id=lot_id,
                current_price_cents=new_price,
                min_next_bid_cents=next_min,
                high_bidder_id=new_leader_id,
                high_bidder_handle=new_leader_handle,
                bid_count=new_bid_count,
                reserve_status=res_status,
                my_proxy_max_cents=my_proxy_max,
                ends_at=new_ends_at,
                extended=extended,
                extension_count=new_ext_count,
                server_now=now,
                primary_bid=primary_for_caller,
                emitted_bids=emitted_public,
                outbid_user_id=outbid_user_id,
                outbid_notification=outbid_notif_payload,
                evening_sale_event=evening_sale_event,
            )


async def place_bid(
    lot_id: str,
    bidder_id: str,
    amount_cents: int,
    is_proxy: bool = False,
    client_request_id: Optional[str] = None,
    ip_address: Optional[str] = None,
) -> BidResult:
    """Place a manual or proxy bid with bounded retry on concurrent lock contention."""
    last_err: Optional[Exception] = None
    for attempt in range(MAX_LOCK_RETRIES):
        try:
            res = await _place_bid_once(
                lot_id=lot_id,
                bidder_id=bidder_id,
                amount_cents=amount_cents,
                is_proxy=is_proxy,
                client_request_id=client_request_id,
                ip_address=ip_address,
            )
            # Post-commit broadcasts only (skip silent proxy-only raises to preserve secrecy!)
            telemetry.record_bid_outcome("accepted")
            if not res.idempotent_replay and res.outcome != "proxy_updated":
                ws_payload = {
                    "current_price_cents": res.current_price_cents,
                    "min_next_bid_cents": res.min_next_bid_cents,
                    "high_bidder_handle": res.high_bidder_handle,
                    "bid_count": res.bid_count,
                    "reserve_status": res.reserve_status,
                    "status": "live",
                    "ends_at": res.ends_at.isoformat() if res.ends_at else None,
                    "extended": res.extended,
                    "extension_count": res.extension_count,
                    "latest_bids": res.emitted_bids,
                    "latest_bid": res.emitted_bids[-1] if res.emitted_bids else None,
                }
                await ws_manager.broadcast_lot(lot_id, "bid_placed", ws_payload)
                schedule_webhook_event("bid.placed", {"lot_id": lot_id, **ws_payload})
                if res.extended:
                    await ws_manager.broadcast_lot(lot_id, "lot_extended", ws_payload)
                    schedule_webhook_event("lot.extended", {"lot_id": lot_id, **ws_payload})
                await ws_manager.broadcast_catalog("bid_placed", ws_payload, lot_id=lot_id)

                if res.outbid_user_id and res.outbid_notification:
                    await ws_manager.send_user_event(
                        res.outbid_user_id,
                        "outbid",
                        res.outbid_notification,
                        lot_id=lot_id,
                    )
                if res.evening_sale_event is not None:
                    await ws_manager.broadcast_evening_sale(
                        "paddle_raised",
                        {**res.evening_sale_event, **ws_payload},
                        lot_id=lot_id,
                    )
            return res
        except (_RetryableConflict, OperationalError) as exc:
            if isinstance(exc, OperationalError) and not _is_retryable_db_error(exc):
                raise
            last_err = exc
            telemetry.record_lock_retry()
            if attempt < MAX_LOCK_RETRIES - 1:
                await asyncio.sleep(0.015 * (2 ** attempt) + random.uniform(0.0, 0.02))
            continue

    logger.warning("Bid contention exhausted retries for lot %s: %s", lot_id, last_err)
    telemetry.record_bid_outcome("conflict")
    raise AuctionError(
        409,
        "concurrent_conflict",
        "High bidding activity on this lot. Please confirm the current price and retry.",
    )


async def close_lot(
    lot_id: str,
    actor_id: Optional[str] = None,
    reason: str = "scheduled_close",
    ip_address: Optional[str] = None,
    force_passed: bool = False,
    unsold_status: str = "closed",
) -> Optional[Dict[str, Any]]:
    """Atomically close a live lot, issue escrow invoice if sold, notify winner, and broadcast."""
    settings = get_settings()
    session_factory = get_session_factory()
    now = utc_now()
    broadcast_payload: Optional[Dict[str, Any]] = None
    winner_event: Optional[Tuple[str, Dict[str, Any]]] = None

    with immediate_write_mode():
        async with session_factory() as session:
            lot = await _load_lot_for_write(session, lot_id)
            if lot is None or lot.status != "live":
                return None

            expected_version = lot.version
            sold = False if force_passed else bool(lot.high_bidder_id and lot.bid_count > 0 and lot.reserve_met)
            target_status = "closed" if sold else unsold_status
            winner_id = lot.high_bidder_id if sold else None
            winning_bid_id: Optional[str] = None
            winner_handle: Optional[str] = None
            if sold and winner_id:
                winning_bid_id = await session.scalar(
                    select(Bid.id)
                    .where(
                        Bid.lot_id == lot_id,
                        Bid.bidder_id == winner_id,
                        Bid.status.in_(("accepted", "auto_accepted")),
                    )
                    .order_by(Bid.sequence_no.desc())
                    .limit(1)
                )
                winner_handle = await session.scalar(
                    select(User.paddle_handle).where(User.id == winner_id)
                )

            upd = await session.execute(
                update(Lot)
                .where(Lot.id == lot_id, Lot.version == expected_version, Lot.status == "live")
                .values(
                    status=target_status,
                    closed_at=now,
                    winner_id=winner_id,
                    winning_bid_id=winning_bid_id,
                    version=expected_version + 1,
                    updated_at=now,
                )
            )
            if upd.rowcount != 1:
                await session.rollback()
                return None

            invoice_number: Optional[str] = None
            cert_hash: Optional[str] = None
            if sold and winner_id:
                existing_inv = await session.scalar(
                    select(EscrowInvoice).where(EscrowInvoice.lot_id == lot_id)
                )
                if existing_inv is None:
                    premium = compute_buyers_premium_cents(lot.current_price_cents)
                    shipping = settings.default_shipping_insurance_cents
                    total = lot.current_price_cents + premium + shipping
                    invoice_number = "INV-{}-{}".format(
                        now.year, str(uuid.uuid4())[:8].upper()
                    )
                    wire_ref = "LUXE-ESC-{}".format(str(uuid.uuid4())[:10].upper())
                    inv = EscrowInvoice(
                        invoice_number=invoice_number,
                        lot_id=lot_id,
                        buyer_id=winner_id,
                        hammer_price_cents=lot.current_price_cents,
                        buyers_premium_cents=premium,
                        insurance_shipping_cents=shipping,
                        total_cents=total,
                        wire_reference=wire_ref,
                        status="pending_escrow",
                        fulfillment_stage="escrow_pending",
                        issued_at=now,
                    )
                    session.add(inv)
                    await session.flush()
                else:
                    inv = existing_inv
                    invoice_number = inv.invoice_number

                cert = await issue_certificate_for_lot(
                    session,
                    lot=lot,
                    winner_id=winner_id,
                    winner_handle=winner_handle or "Paddle #----",
                    invoice=inv,
                    issued_at=now,
                )
                cert_hash = cert.cert_hash

                notif = Notification(
                    user_id=winner_id,
                    lot_id=lot_id,
                    type="won",
                    title="Congratulations — You won {}".format(lot.lot_number),
                    body="Hammer price {} on '{}'. Your escrow invoice {} and SHA-256 certificate are ready in your dashboard.".format(
                        format_usd_cents(lot.current_price_cents),
                        lot.title,
                        invoice_number or "",
                    ),
                )
                session.add(notif)
                await session.flush()
                winner_event = (
                    winner_id,
                    {
                        "id": notif.id,
                        "lot_id": lot_id,
                        "type": "won",
                        "title": notif.title,
                        "body": notif.body,
                        "cert_hash": cert_hash,
                        "created_at": notif.created_at.isoformat(),
                    },
                )
            elif lot.high_bidder_id:
                # Lot closed unsold (below reserve) — refund high bidder's 10% hold!
                await release_lot_hold(
                    session,
                    user_id=lot.high_bidder_id,
                    lot_id=lot_id,
                    lot_number=lot.lot_number,
                    reason="lot closed below reserve",
                    now=now,
                )

            await record_audit_log(
                session,
                action="lot.closed",
                entity_type="lot",
                entity_id=lot_id,
                actor_id=actor_id,
                ip_address=ip_address,
                metadata={
                    "lot_number": lot.lot_number,
                    "reason": reason,
                    "sold": sold,
                    "status": target_status,
                    "winner_handle": winner_handle,
                    "final_price_cents": lot.current_price_cents,
                    "invoice_number": invoice_number,
                    "cert_hash": cert_hash,
                },
            )
            await session.commit()

            broadcast_payload = {
                "status": target_status,
                "sold": sold,
                "winner_handle": winner_handle,
                "current_price_cents": lot.current_price_cents,
                "reserve_status": reserve_status_label(lot),
                "bid_count": lot.bid_count,
                "cert_hash": cert_hash,
                "closed_at": now.isoformat(),
            }

    if broadcast_payload is not None:
        await ws_manager.broadcast_lot(lot_id, "lot_closed", broadcast_payload)
        await ws_manager.broadcast_catalog("lot_closed", broadcast_payload, lot_id=lot_id)
        schedule_webhook_event("lot.closed", {"lot_id": lot_id, **broadcast_payload})
    if winner_event is not None:
        await ws_manager.send_user_event(winner_event[0], "won", winner_event[1], lot_id=lot_id)
    return broadcast_payload


async def activate_lot_if_due(lot_id: str) -> bool:
    """Transition an upcoming lot to live if its starts_at window has arrived."""
    session_factory = get_session_factory()
    now = utc_now()
    payload: Optional[Dict[str, Any]] = None

    with immediate_write_mode():
        async with session_factory() as session:
            lot = await _load_lot_for_write(session, lot_id)
            if lot is None or lot.status != "upcoming":
                return False
            starts_at = _ensure_utc(lot.starts_at)
            if starts_at is None or starts_at > now:
                return False
            upd = await session.execute(
                update(Lot)
                .where(Lot.id == lot_id, Lot.version == lot.version, Lot.status == "upcoming")
                .values(status="live", version=lot.version + 1, updated_at=now)
            )
            if upd.rowcount != 1:
                await session.rollback()
                return False
            await record_audit_log(
                session,
                action="lot.started",
                entity_type="lot",
                entity_id=lot_id,
                actor_id=None,
                metadata={"lot_number": lot.lot_number},
            )
            await session.commit()
            payload = {
                "status": "live",
                "starts_at": starts_at.isoformat(),
                "ends_at": lot.ends_at.isoformat() if lot.ends_at else None,
                "current_price_cents": lot.current_price_cents,
                "min_next_bid_cents": compute_min_next_bid_cents(
                    lot.starting_price_cents, lot.current_price_cents, lot.bid_count
                ),
            }

    if payload is not None:
        await ws_manager.broadcast_lot(lot_id, "lot_started", payload)
        await ws_manager.broadcast_catalog("lot_started", payload, lot_id=lot_id)
        return True
    return False
