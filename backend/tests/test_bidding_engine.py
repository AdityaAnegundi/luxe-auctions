"""Domain tests for manual bids, proxy auto-bidding, tie handling, soft close, and idempotency."""

from datetime import datetime, timezone

import pytest

from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_proxy_defends_against_manual_bid_and_tie_goes_to_first_proxy(client):
    consignor = await create_user("c_px@example.com", role="consignor", paddle_handle="Paddle #3010")
    alice = await create_user("alice_px@example.com", role="bidder", paddle_handle="Paddle #4010")
    bob = await create_user("bob_px@example.com", role="bidder", paddle_handle="Paddle #4020")
    lot = await create_live_lot(
        consignor_id=consignor.id,
        starting_price_cents=1_000_000,   # $10,000
        reserve_price_cents=1_200_000,    # $12,000
    )

    # Alice sets proxy max $15,000 -> opens at starting price $10,000
    r1 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_500_000, "is_proxy": True},
        headers=auth_headers(alice),
    )
    assert r1.status_code == 201
    assert r1.json()["current_price_cents"] == 1_000_000
    assert r1.json()["reserve_status"] == "not_met"

    # Bob manually bids $12,000 -> Alice auto-defends at $12,500 ($500 increment tier)
    r2 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_200_000, "is_proxy": False},
        headers=auth_headers(bob),
    )
    assert r2.status_code == 201
    assert r2.json()["outcome"] == "outbid_by_proxy"
    assert r2.json()["current_price_cents"] == 1_250_000
    assert r2.json()["high_bidder_handle"] == "Paddle #4010"
    assert r2.json()["reserve_status"] == "met"

    # Bob manually matches Alice's exact ceiling $15,000 -> earlier proxy (Alice) wins the tie!
    r3 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_500_000, "is_proxy": False},
        headers=auth_headers(bob),
    )
    assert r3.status_code == 201
    assert r3.json()["outcome"] == "outbid_by_proxy"
    assert r3.json()["current_price_cents"] == 1_500_000
    assert r3.json()["high_bidder_handle"] == "Paddle #4010"

    # Bob raises above Alice's ceiling with manual $16,000 -> Bob now leads at $16,000
    r4 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_600_000, "is_proxy": False},
        headers=auth_headers(bob),
    )
    assert r4.status_code == 201
    assert r4.json()["outcome"] == "accepted"
    assert r4.json()["current_price_cents"] == 1_600_000
    assert r4.json()["high_bidder_handle"] == "Paddle #4020"


@pytest.mark.asyncio
async def test_proxy_vs_proxy_and_silent_self_raise(client):
    consignor = await create_user("c_pp@example.com", role="consignor", paddle_handle="Paddle #3030")
    alice = await create_user("alice_pp@example.com", role="bidder", paddle_handle="Paddle #4030")
    bob = await create_user("bob_pp@example.com", role="bidder", paddle_handle="Paddle #4040")
    lot = await create_live_lot(
        consignor_id=consignor.id,
        starting_price_cents=1_000_000,
        reserve_price_cents=None,
    )

    # Alice proxy $12,000
    await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_200_000, "is_proxy": True},
        headers=auth_headers(alice),
    )
    # Alice silently raises her own proxy to $14,000 -> price MUST stay $10,000!
    raise_resp = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 1_400_000, "is_proxy": True},
        headers=auth_headers(alice),
    )
    assert raise_resp.status_code == 201
    assert raise_resp.json()["outcome"] == "proxy_updated"
    assert raise_resp.json()["current_price_cents"] == 1_000_000
    assert raise_resp.json()["my_proxy_max_cents"] == 1_400_000

    # Bob sets higher proxy $20,000 -> Bob wins at $14,000 + $500 = $14,500
    bob_resp = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 2_000_000, "is_proxy": True},
        headers=auth_headers(bob),
    )
    assert bob_resp.status_code == 201
    assert bob_resp.json()["outcome"] == "auto_accepted"
    assert bob_resp.json()["current_price_cents"] == 1_450_000
    assert bob_resp.json()["high_bidder_handle"] == "Paddle #4040"


@pytest.mark.asyncio
async def test_soft_close_extends_timer_inside_30s_only(client):
    consignor = await create_user("c_sc@example.com", role="consignor", paddle_handle="Paddle #3050")
    alice = await create_user("alice_sc@example.com", role="bidder", paddle_handle="Paddle #4050")

    # Lot A: 20s remaining -> MUST trigger +120s soft close extension
    lot_soon = await create_live_lot(
        consignor_id=consignor.id, lot_number="LA-SC-1", ends_in_seconds=20, starting_price_cents=100_000
    )
    before_end = lot_soon.ends_at.replace(tzinfo=timezone.utc) if lot_soon.ends_at.tzinfo is None else lot_soon.ends_at
    r_soon = await client.post(
        "/api/v1/lots/{}/bids".format(lot_soon.id),
        json={"amount_cents": 100_000},
        headers=auth_headers(alice),
    )
    assert r_soon.status_code == 201
    assert r_soon.json()["extended"] is True
    assert r_soon.json()["extension_count"] == 1
    new_end = datetime.fromisoformat(r_soon.json()["ends_at"].replace("Z", "+00:00"))
    assert round((new_end - before_end).total_seconds()) == 120

    # Lot B: 90s remaining -> MUST NOT extend
    lot_later = await create_live_lot(
        consignor_id=consignor.id, lot_number="LA-SC-2", ends_in_seconds=90, starting_price_cents=100_000
    )
    r_later = await client.post(
        "/api/v1/lots/{}/bids".format(lot_later.id),
        json={"amount_cents": 100_000},
        headers=auth_headers(alice),
    )
    assert r_later.status_code == 201
    assert r_later.json()["extended"] is False
    assert r_later.json()["extension_count"] == 0


@pytest.mark.asyncio
async def test_expired_lot_rejected_and_idempotency_replay(client):
    consignor = await create_user("c_exp@example.com", role="consignor", paddle_handle="Paddle #3070")
    alice = await create_user("alice_exp@example.com", role="bidder", paddle_handle="Paddle #4070")

    expired = await create_live_lot(consignor_id=consignor.id, lot_number="LA-EXP-1", ends_in_seconds=-5)
    r_exp = await client.post(
        "/api/v1/lots/{}/bids".format(expired.id),
        json={"amount_cents": 100_000},
        headers=auth_headers(alice),
    )
    assert r_exp.status_code == 400
    assert r_exp.json()["code"] == "auction_ended"

    active = await create_live_lot(consignor_id=consignor.id, lot_number="LA-IDEMP-1", starting_price_cents=100_000)
    headers = dict(auth_headers(alice))
    headers["Idempotency-Key"] = "req-abc-123"
    r1 = await client.post("/api/v1/lots/{}/bids".format(active.id), json={"amount_cents": 100_000}, headers=headers)
    r2 = await client.post("/api/v1/lots/{}/bids".format(active.id), json={"amount_cents": 100_000}, headers=headers)
    assert r1.status_code == 201
    assert r2.status_code == 201
    assert r2.json()["idempotent_replay"] is True
    assert r2.json()["bid_count"] == 1
