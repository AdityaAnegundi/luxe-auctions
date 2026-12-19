"""Background auction lifecycle worker: upcoming->live and live->closed transitions."""

import asyncio
import logging

from sqlalchemy import select

from backend.auction_engine import activate_lot_if_due, close_lot
from backend.database import get_session_factory, utc_now
from backend.models import Lot

logger = logging.getLogger(__name__)


async def run_lifecycle_sweep() -> int:
    """Process due starts and closes once. Returns count of lots transitioned."""
    session_factory = get_session_factory()
    now = utc_now()
    transitioned = 0

    async with session_factory() as session:
        due_start_ids = list(
            (
                await session.scalars(
                    select(Lot.id).where(
                        Lot.status == "upcoming",
                        Lot.starts_at.is_not(None),
                        Lot.starts_at <= now,
                    )
                )
            ).all()
        )
        due_close_ids = list(
            (
                await session.scalars(
                    select(Lot.id).where(
                        Lot.status == "live",
                        Lot.ends_at.is_not(None),
                        Lot.ends_at <= now,
                    )
                )
            ).all()
        )

    for lot_id in due_start_ids:
        try:
            if await activate_lot_if_due(lot_id):
                transitioned += 1
        except Exception:
            logger.exception("Failed to activate upcoming lot %s", lot_id)

    for lot_id in due_close_ids:
        try:
            if await close_lot(lot_id, actor_id=None, reason="scheduled_close"):
                transitioned += 1
        except Exception:
            logger.exception("Failed to close live lot %s", lot_id)

    return transitioned


async def lifecycle_loop(stop_event: asyncio.Event, tick_seconds: float = 1.0) -> None:
    """Continuously sweep auction schedules until stop_event is set."""
    logger.info("Auction lifecycle worker started (tick=%.2fs)", tick_seconds)
    while not stop_event.is_set():
        try:
            await run_lifecycle_sweep()
        except Exception:
            logger.exception("Lifecycle sweep encountered an unexpected error")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=tick_seconds)
        except asyncio.TimeoutError:
            pass
    logger.info("Auction lifecycle worker stopped")
