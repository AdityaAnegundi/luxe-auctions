"""Atomic double-entry escrow & buying-power ledger helpers (integer cents only)."""

from datetime import datetime
from typing import Dict, List, Optional, Tuple

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database import utc_now
from backend.increments import DEFAULT_VERIFIED_BUYING_POWER_CENTS, format_usd_cents
from backend.models import LedgerEntry, User


async def compute_ledger_totals(session: AsyncSession, user_id: str) -> Tuple[int, int, int]:
    """Return (available_cents, total_held_cents, entry_count) from immutable ledger rows."""
    row = await session.execute(
        select(
            func.coalesce(
                func.sum(
                    case(
                        (LedgerEntry.direction == "credit", LedgerEntry.amount_cents),
                        else_=-LedgerEntry.amount_cents,
                    )
                ),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (LedgerEntry.entry_type == "hold", LedgerEntry.amount_cents),
                        (LedgerEntry.entry_type == "release", -LedgerEntry.amount_cents),
                        else_=0,
                    )
                ),
                0,
            ),
            func.count(LedgerEntry.id),
        ).where(LedgerEntry.user_id == user_id)
    )
    available, held, count = row.one()
    return int(available or 0), max(0, int(held or 0)), int(count or 0)


async def ensure_opening_deposit(
    session: AsyncSession,
    user: User,
    now: Optional[datetime] = None,
) -> Tuple[int, int]:
    """Guarantee user has an opening verified buying-power deposit entry in the ledger.

    Returns (available_cents, total_held_cents).
    """
    available, held, count = await compute_ledger_totals(session, user.id)
    if count > 0:
        return available, held

    ts = now or utc_now()
    opening = int(user.credit_limit_cents or DEFAULT_VERIFIED_BUYING_POWER_CENTS)
    if opening <= 0:
        return 0, 0
    entry = LedgerEntry(
        user_id=user.id,
        lot_id=None,
        bid_id=None,
        entry_type="deposit",
        direction="credit",
        amount_cents=opening,
        balance_after_cents=opening,
        hold_total_after_cents=0,
        reference_code="OPEN-{}".format(user.id[:8].upper()),
        description="Verified buying-power opening deposit ({})".format(user.paddle_handle),
        created_at=ts,
    )
    session.add(entry)
    await session.flush()
    return opening, 0


async def get_lot_active_hold(session: AsyncSession, user_id: str, lot_id: str) -> int:
    """Return net active refundable hold (sum(hold) - sum(release)) for a user on a lot."""
    val = await session.scalar(
        select(
            func.coalesce(
                func.sum(
                    case(
                        (LedgerEntry.entry_type == "hold", LedgerEntry.amount_cents),
                        (LedgerEntry.entry_type == "release", -LedgerEntry.amount_cents),
                        else_=0,
                    )
                ),
                0,
            )
        ).where(
            LedgerEntry.user_id == user_id,
            LedgerEntry.lot_id == lot_id,
            LedgerEntry.entry_type.in_(("hold", "release")),
        )
    )
    return max(0, int(val or 0))


async def append_ledger_entry(
    session: AsyncSession,
    *,
    user_id: str,
    entry_type: str,
    direction: str,
    amount_cents: int,
    reference_code: str,
    description: str,
    lot_id: Optional[str] = None,
    bid_id: Optional[str] = None,
    now: Optional[datetime] = None,
) -> LedgerEntry:
    """Append an immutable double-entry row and snapshot resulting balance & hold totals."""
    if amount_cents <= 0:
        raise ValueError("Ledger entry amount must be strictly positive.")
    available, held, _ = await compute_ledger_totals(session, user_id)
    new_available = available + amount_cents if direction == "credit" else available - amount_cents
    new_held = held
    if entry_type == "hold":
        new_held = held + amount_cents
    elif entry_type == "release":
        new_held = max(0, held - amount_cents)

    entry = LedgerEntry(
        user_id=user_id,
        lot_id=lot_id,
        bid_id=bid_id,
        entry_type=entry_type,
        direction=direction,
        amount_cents=amount_cents,
        balance_after_cents=new_available,
        hold_total_after_cents=new_held,
        reference_code=reference_code,
        description=description,
        created_at=now or utc_now(),
    )
    session.add(entry)
    await session.flush()
    return entry


async def record_bid_hold(
    session: AsyncSession,
    *,
    user: User,
    lot_id: str,
    lot_number: str,
    amount_cents: int,
    bid_id: Optional[str] = None,
    now: Optional[datetime] = None,
) -> Optional[LedgerEntry]:
    if amount_cents <= 0:
        return None
    await ensure_opening_deposit(session, user, now=now)
    return await append_ledger_entry(
        session,
        user_id=user.id,
        lot_id=lot_id,
        bid_id=bid_id,
        entry_type="hold",
        direction="debit",
        amount_cents=amount_cents,
        reference_code="HOLD-{}".format(lot_number),
        description="10% refundable bid hold on {} ({})".format(lot_number, format_usd_cents(amount_cents)),
        now=now,
    )


async def release_lot_hold(
    session: AsyncSession,
    *,
    user_id: str,
    lot_id: str,
    lot_number: str,
    reason: str = "outbid",
    now: Optional[datetime] = None,
) -> Optional[LedgerEntry]:
    active_hold = await get_lot_active_hold(session, user_id, lot_id)
    if active_hold <= 0:
        return None
    return await append_ledger_entry(
        session,
        user_id=user_id,
        lot_id=lot_id,
        entry_type="release",
        direction="credit",
        amount_cents=active_hold,
        reference_code="REL-{}".format(lot_number),
        description="Released 10% hold on {} ({})".format(lot_number, reason),
        now=now,
    )


async def get_wallet_summary(session: AsyncSession, user: User) -> Dict:
    available, held = await ensure_opening_deposit(session, user)
    rows = list(
        (
            await session.scalars(
                select(LedgerEntry)
                .where(LedgerEntry.user_id == user.id)
                .order_by(LedgerEntry.created_at.desc(), LedgerEntry.id.desc())
                .limit(60)
            )
        ).all()
    )
    entries: List[Dict] = [
        {
            "id": e.id,
            "lot_id": e.lot_id,
            "bid_id": e.bid_id,
            "entry_type": e.entry_type,
            "direction": e.direction,
            "amount_cents": e.amount_cents,
            "balance_after_cents": e.balance_after_cents,
            "hold_total_after_cents": e.hold_total_after_cents,
            "reference_code": e.reference_code,
            "description": e.description,
            "created_at": e.created_at.isoformat(),
        }
        for e in rows
    ]
    return {
        "credit_limit_cents": int(user.credit_limit_cents),
        "available_cents": available,
        "held_cents": held,
        "total_equity_cents": available + held,
        "credit_request_status": user.credit_request_status,
        "credit_request_cents": user.credit_request_cents,
        "entries": entries,
    }
