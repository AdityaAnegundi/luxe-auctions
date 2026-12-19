"""Simulated concurrent-bid race-condition tests verifying locking and uniqueness invariants."""

import asyncio

import pytest
from sqlalchemy import select

from backend.database import get_session_factory
from backend.models import Bid, Lot
from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_20_simultaneous_identical_bids_allow_exactly_one_winner(client):
    consignor = await create_user("c_race@example.com", role="consignor", paddle_handle="Paddle #9000")
    bidders = [
        await create_user("racer{}@example.com".format(i), role="bidder", paddle_handle="Paddle #{:04d}".format(5000 + i))
        for i in range(20)
    ]
    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-RACE-SAME",
        starting_price_cents=500_000,
        reserve_price_cents=500_000,
    )

    async def _fire(user):
        return await client.post(
            "/api/v1/lots/{}/bids".format(lot.id),
            json={"amount_cents": 500_000},
            headers=auth_headers(user),
        )

    responses = await asyncio.gather(*[_fire(u) for u in bidders])
    statuses = [r.status_code for r in responses]
    assert statuses.count(201) == 1, "Expected exactly 1 winning bid, got statuses: {}".format(statuses)
    assert statuses.count(409) == 19, "Expected 19 conflicts, got statuses: {}".format(statuses)

    session_factory = get_session_factory()
    async with session_factory() as session:
        refreshed = await session.scalar(select(Lot).where(Lot.id == lot.id))
        bids = list((await session.scalars(select(Bid).where(Bid.lot_id == lot.id))).all())
        assert refreshed.bid_count == 1
        assert refreshed.current_price_cents == 500_000
        assert len(bids) == 1
        assert bids[0].bidder_id == refreshed.high_bidder_id


@pytest.mark.asyncio
async def test_concurrent_staggered_and_proxy_bids_keep_strict_consistency(client):
    consignor = await create_user("c_race2@example.com", role="consignor", paddle_handle="Paddle #9001")
    bidders = [
        await create_user("stagger{}@example.com".format(i), role="bidder", paddle_handle="Paddle #{:04d}".format(6000 + i))
        for i in range(12)
    ]
    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-RACE-ASC",
        starting_price_cents=1_000_000,
        reserve_price_cents=1_200_000,
    )

    async def _fire_stagger(idx: int, user):
        amt = 1_000_000 + (idx * 100_000)
        return await client.post(
            "/api/v1/lots/{}/bids".format(lot.id),
            json={"amount_cents": amt, "is_proxy": (idx % 3 == 0)},
            headers=auth_headers(user),
        )

    await asyncio.gather(*[_fire_stagger(i, u) for i, u in enumerate(bidders)])

    session_factory = get_session_factory()
    async with session_factory() as session:
        refreshed = await session.scalar(select(Lot).where(Lot.id == lot.id))
        bids = list(
            (await session.scalars(select(Bid).where(Bid.lot_id == lot.id).order_by(Bid.sequence_no.asc()))).all()
        )
        assert refreshed.bid_count == len(bids)
        assert len(bids) >= 1

        # Strictly monotonic sequence numbers
        seqs = [b.sequence_no for b in bids]
        assert seqs == list(range(1, len(bids) + 1))

        # ZERO duplicate winning amounts across accepted / auto_accepted bids
        winning_bids = [b for b in bids if b.status in ("accepted", "auto_accepted")]
        win_amounts = [b.amount_cents for b in winning_bids]
        assert len(win_amounts) == len(set(win_amounts)), "Duplicate winning amounts detected: {}".format(win_amounts)
        assert win_amounts == sorted(win_amounts), "Winning amounts not monotonic: {}".format(win_amounts)

        # Lot header state MUST agree with the highest accepted bid
        top_bid = winning_bids[-1]
        assert refreshed.current_price_cents == top_bid.amount_cents
        assert refreshed.high_bidder_id == top_bid.bidder_id
