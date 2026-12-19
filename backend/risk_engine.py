"""Deterministic shill-bidding and anomaly risk scorer for bid compliance."""

import json
from datetime import timedelta
from typing import List, Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database import utc_now
from backend.models import Bid, LedgerEntry, Lot, RiskAlert


async def _recent_alert_exists(
    session: AsyncSession,
    *,
    lot_id: str,
    bidder_id: str,
    rule_code: str,
    cooldown_seconds: int = 30,
) -> bool:
    cutoff = utc_now() - timedelta(seconds=cooldown_seconds)
    existing = await session.scalar(
        select(RiskAlert.id)
        .where(
            RiskAlert.lot_id == lot_id,
            RiskAlert.bidder_id == bidder_id,
            RiskAlert.rule_code == rule_code,
            RiskAlert.created_at >= cutoff,
        )
        .limit(1)
    )
    return existing is not None


async def evaluate_bid_risk(
    session: AsyncSession,
    *,
    lot: Lot,
    bid_id: Optional[str],
    bidder_id: str,
    bid_amount_cents: int,
) -> List[RiskAlert]:
    """Evaluate a committed bid against deterministic anomaly heuristics.

    Never raises or blocks valid bids; appends structured RiskAlert records for Admin review.
    """
    now = utc_now()
    alerts: List[RiskAlert] = []

    # 1. Burst velocity: >= 4 bids on this lot by the same bidder in the last 15 seconds
    vel_cutoff = now - timedelta(seconds=15)
    burst_count = int(
        (
            await session.scalar(
                select(func.count(Bid.id)).where(
                    Bid.lot_id == lot.id,
                    Bid.bidder_id == bidder_id,
                    Bid.created_at >= vel_cutoff,
                )
            )
        )
        or 0
    )
    if burst_count >= 4 and not await _recent_alert_exists(
        session, lot_id=lot.id, bidder_id=bidder_id, rule_code="burst_velocity"
    ):
        score = min(96, 52 + burst_count * 7)
        severity = "high" if burst_count >= 6 else "medium"
        alert = RiskAlert(
            lot_id=lot.id,
            bid_id=bid_id,
            bidder_id=bidder_id,
            severity=severity,
            risk_score=score,
            rule_code="burst_velocity",
            summary="Burst velocity: {} bids within 15s on {}".format(burst_count, lot.lot_number),
            details_json=json.dumps({"bids_in_15s": burst_count, "bid_amount_cents": bid_amount_cents}),
            status="open",
            created_at=now,
        )
        session.add(alert)
        alerts.append(alert)

    # 2. Estimate spike: bid jumps >= 35% above high auction estimate
    if lot.estimate_high_cents > 0 and bid_amount_cents >= int(lot.estimate_high_cents * 1.35):
        if not await _recent_alert_exists(
            session, lot_id=lot.id, bidder_id=bidder_id, rule_code="estimate_spike", cooldown_seconds=120
        ):
            ratio = round(bid_amount_cents / lot.estimate_high_cents, 2)
            alert = RiskAlert(
                lot_id=lot.id,
                bid_id=bid_id,
                bidder_id=bidder_id,
                severity="high",
                risk_score=min(98, int(62 + (ratio - 1.35) * 40)),
                rule_code="estimate_spike",
                summary="Bid spiked to {:.2f}x high estimate on {}".format(ratio, lot.lot_number),
                details_json=json.dumps(
                    {
                        "bid_amount_cents": bid_amount_cents,
                        "estimate_high_cents": lot.estimate_high_cents,
                        "ratio": ratio,
                    }
                ),
                status="open",
                created_at=now,
            )
            session.add(alert)
            alerts.append(alert)

    # 3. Rapid two-party ping-pong (potential shill duel): >= 6 recent alternating bids in 60s
    pp_cutoff = now - timedelta(seconds=60)
    recent_bidders = list(
        (
            await session.scalars(
                select(Bid.bidder_id)
                .where(Bid.lot_id == lot.id, Bid.created_at >= pp_cutoff)
                .order_by(Bid.sequence_no.desc())
                .limit(6)
            )
        ).all()
    )
    if len(recent_bidders) == 6 and len(set(recent_bidders)) == 2:
        alternating = all(recent_bidders[i] != recent_bidders[i + 1] for i in range(5))
        if alternating and not await _recent_alert_exists(
            session, lot_id=lot.id, bidder_id=bidder_id, rule_code="rapid_ping_pong", cooldown_seconds=60
        ):
            alert = RiskAlert(
                lot_id=lot.id,
                bid_id=bid_id,
                bidder_id=bidder_id,
                severity="medium",
                risk_score=68,
                rule_code="rapid_ping_pong",
                summary="Rapid alternating two-paddle bidding duel on {}".format(lot.lot_number),
                details_json=json.dumps({"window_seconds": 60, "distinct_paddles": 2}),
                status="open",
                created_at=now,
            )
            session.add(alert)
            alerts.append(alert)

    # 4. High hold/release churn: >= 4 ledger hold/release events in 120s
    churn_cutoff = now - timedelta(seconds=120)
    churn_count = int(
        (
            await session.scalar(
                select(func.count(LedgerEntry.id)).where(
                    LedgerEntry.lot_id == lot.id,
                    LedgerEntry.user_id == bidder_id,
                    LedgerEntry.entry_type.in_(("hold", "release")),
                    LedgerEntry.created_at >= churn_cutoff,
                )
            )
        )
        or 0
    )
    if churn_count >= 6 and not await _recent_alert_exists(
        session, lot_id=lot.id, bidder_id=bidder_id, rule_code="hold_churn", cooldown_seconds=90
    ):
        alert = RiskAlert(
            lot_id=lot.id,
            bid_id=bid_id,
            bidder_id=bidder_id,
            severity="high",
            risk_score=76,
            rule_code="hold_churn",
            summary="High escrow hold/release churn ({} events / 120s) on {}".format(churn_count, lot.lot_number),
            details_json=json.dumps({"churn_events_120s": churn_count}),
            status="open",
            created_at=now,
        )
        session.add(alert)
        alerts.append(alert)

    return alerts
