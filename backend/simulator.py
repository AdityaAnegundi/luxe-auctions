"""Solo-demo Live Saleroom Bot Simulator spawning realistic competing bids."""

import asyncio
import contextlib
import logging
import random
from dataclasses import dataclass
from typing import Dict, List, Optional

from sqlalchemy import select

from backend.auction_engine import AuctionError, place_bid
from backend.database import get_session_factory
from backend.increments import compute_min_next_bid_cents, get_increment_cents
from backend.models import Lot, User

logger = logging.getLogger(__name__)

SIMULATOR_ACCOUNTS: List[Dict[str, str]] = [
    {
        "email": "sim-geneva@luxeauctions.com",
        "full_name": "Henri Delacroix",
        "paddle_handle": "Paddle #8821 Geneva",
    },
    {
        "email": "sim-tokyo@luxeauctions.com",
        "full_name": "Kenji Sato",
        "paddle_handle": "Paddle #5504 Tokyo",
    },
    {
        "email": "sim-london@luxeauctions.com",
        "full_name": "Eleanor Vance",
        "paddle_handle": "Paddle #3190 London",
    },
]

INTENSITY_PROFILES = {
    "calm": {"min_delay": 4.2, "max_delay": 7.0, "max_steps": 1, "proxy_chance": 0.12},
    "competitive": {"min_delay": 2.0, "max_delay": 3.8, "max_steps": 2, "proxy_chance": 0.25},
    "fierce": {"min_delay": 0.9, "max_delay": 1.8, "max_steps": 3, "proxy_chance": 0.35},
}

MAX_SIM_BIDS_PER_RUN = 35


@dataclass
class SimSession:
    lot_id: str
    intensity: str
    task: asyncio.Task
    bids_placed: int = 0


class SaleroomSimulator:
    def __init__(self) -> None:
        self._sessions: Dict[str, SimSession] = {}

    def is_running(self, lot_id: str) -> bool:
        sess = self._sessions.get(lot_id)
        return sess is not None and not sess.task.done()

    def active_count(self) -> int:
        self._prune()
        return len(self._sessions)

    def status(self, lot_id: str) -> Dict:
        self._prune()
        sess = self._sessions.get(lot_id)
        if not sess:
            return {"running": False, "lot_id": lot_id, "intensity": None, "bids_placed": 0}
        return {
            "running": True,
            "lot_id": lot_id,
            "intensity": sess.intensity,
            "bids_placed": sess.bids_placed,
        }

    def _prune(self) -> None:
        done_ids = [lid for lid, sess in self._sessions.items() if sess.task.done()]
        for lid in done_ids:
            self._sessions.pop(lid, None)

    async def start(self, lot_id: str, intensity: str = "competitive") -> Dict:
        norm = intensity.lower().strip()
        if norm not in INTENSITY_PROFILES:
            norm = "competitive"
        await self.stop(lot_id)
        task = asyncio.create_task(self._run_loop(lot_id, norm))
        self._sessions[lot_id] = SimSession(lot_id=lot_id, intensity=norm, task=task)
        return self.status(lot_id)

    async def stop(self, lot_id: str) -> Dict:
        sess = self._sessions.pop(lot_id, None)
        if sess is not None and not sess.task.done():
            sess.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await sess.task
        return {"running": False, "lot_id": lot_id, "intensity": None, "bids_placed": 0}

    async def stop_all(self) -> None:
        for lid in list(self._sessions.keys()):
            await self.stop(lid)

    async def _run_loop(self, lot_id: str, intensity: str) -> None:
        profile = INTENSITY_PROFILES[intensity]
        session_factory = get_session_factory()
        sim_emails = [a["email"] for a in SIMULATOR_ACCOUNTS]

        try:
            async with session_factory() as session:
                users = list(
                    (
                        await session.scalars(
                            select(User).where(User.email.in_(sim_emails), User.is_active.is_(True))
                        )
                    ).all()
                )
            if not users:
                logger.warning("Simulator found no seeded virtual paddles.")
                return

            last_bidder_id: Optional[str] = None
            for _ in range(MAX_SIM_BIDS_PER_RUN):
                await asyncio.sleep(random.uniform(profile["min_delay"], profile["max_delay"]))
                async with session_factory() as session:
                    lot = await session.scalar(select(Lot).where(Lot.id == lot_id))
                    if lot is None or lot.status != "live":
                        return
                    current_leader = lot.high_bidder_id
                    min_next = compute_min_next_bid_cents(
                        lot.starting_price_cents, lot.current_price_cents, lot.bid_count
                    )
                    inc = get_increment_cents(max(min_next, lot.current_price_cents))

                candidates = [u for u in users if u.id != current_leader and u.id != last_bidder_id]
                if not candidates:
                    candidates = [u for u in users if u.id != current_leader]
                if not candidates:
                    continue
                chosen = random.choice(candidates)
                steps = random.randint(0, max(0, int(profile["max_steps"]) - 1))
                is_proxy = random.random() < float(profile["proxy_chance"])
                bid_amt = min_next + (steps * inc)
                if is_proxy:
                    bid_amt += inc * random.randint(1, 2)

                try:
                    await place_bid(
                        lot_id=lot_id,
                        bidder_id=chosen.id,
                        amount_cents=bid_amt,
                        is_proxy=is_proxy,
                        client_request_id="sim-{}-{}".format(lot_id[:6], random.randint(100000, 999999)),
                        ip_address="127.0.0.1-sim",
                    )
                    last_bidder_id = chosen.id
                    sess = self._sessions.get(lot_id)
                    if sess:
                        sess.bids_placed += 1
                except AuctionError as exc:
                    if exc.code in ("auction_ended", "lot_not_live", "lot_not_found"):
                        return
                    continue
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Simulator error for lot %s: %s", lot_id, exc)


simulator = SaleroomSimulator()
