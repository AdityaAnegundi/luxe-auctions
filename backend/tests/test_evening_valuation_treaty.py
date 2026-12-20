"""Tests covering Evening Sale Stage Mode, Explainable Valuation Engine, Tamper-Evident Audit Hash-Chain, and Private Treaty Desk."""

import pytest
from sqlalchemy import select, text

from backend.database import get_session_factory, utc_now
from backend.escrow_ledger import get_lot_active_hold, get_wallet_summary
from backend.increments import compute_bid_hold_cents, compute_buyers_premium_cents
from backend.models import (
    AuditLog,
    Certificate,
    ComparableSale,
    EscrowInvoice,
    LedgerEntry,
    Lot,
    PrivateOffer,
    User,
)
from backend.seed import _build_comparables_spec
from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_evening_sale_stage_calls_and_hammer_settlement(client):
    consignor = await create_user("es_cons@example.com", role="consignor", paddle_handle="Paddle #8100")
    bidder = await create_user("es_bid@example.com", role="bidder", paddle_handle="Paddle #8101")
    admin = await create_user("es_adm@example.com", role="admin", paddle_handle="Paddle #0081")

    lot1 = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-ES-001",
        starting_price_cents=10_000_000,
        reserve_price_cents=11_000_000,
    )
    lot2 = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-ES-002",
        starting_price_cents=5_000_000,
        reserve_price_cents=6_000_000,
    )

    # Non-admin cannot start evening sale
    forbidden = await client.post(
        "/api/v1/evening-sale/start",
        json={"lot_ids": [lot1.id, lot2.id]},
        headers=auth_headers(bidder),
    )
    assert forbidden.status_code == 403

    # Admin starts live evening sale queueing both lots
    started = await client.post(
        "/api/v1/evening-sale/start",
        json={"title": "Geneva Evening Test Sale", "lot_ids": [lot1.id, lot2.id]},
        headers=auth_headers(admin),
    )
    assert started.status_code == 200
    sdata = started.json()
    assert sdata["session"]["status"] == "live"
    assert sdata["session"]["call_stage"] == "on_the_block"
    assert sdata["active_lot"]["id"] == lot1.id

    # Bidder raises paddle above reserve
    bid_res = await client.post(
        "/api/v1/lots/{}/bids".format(lot1.id),
        json={"amount_cents": 12_000_000},
        headers=auth_headers(bidder),
    )
    assert bid_res.status_code == 201

    # Auctioneer escalates calls then drops hammer
    for stage in ("going_once", "going_twice", "fair_warning"):
        call_res = await client.post(
            "/api/v1/evening-sale/call",
            json={"call_stage": stage},
            headers=auth_headers(admin),
        )
        assert call_res.status_code == 200
        assert call_res.json()["session"]["call_stage"] == stage

    hammer_res = await client.post(
        "/api/v1/evening-sale/call",
        json={"call_stage": "hammer_down"},
        headers=auth_headers(admin),
    )
    assert hammer_res.status_code == 200
    assert hammer_res.json()["active_lot"]["status"] == "closed"
    assert hammer_res.json()["active_lot"]["winner_handle"] == "Paddle #8101"

    # Verify atomic EscrowInvoice & Certificate generation
    sf = get_session_factory()
    async with sf() as session:
        inv = await session.scalar(select(EscrowInvoice).where(EscrowInvoice.lot_id == lot1.id))
        cert = await session.scalar(select(Certificate).where(Certificate.lot_id == lot1.id))
        assert inv is not None
        assert inv.hammer_price_cents == 12_000_000
        assert cert is not None
        assert len(cert.cert_hash) == 64

    # Advance to Lot 2 and pass it cleanly
    nxt = await client.post("/api/v1/evening-sale/next-lot", headers=auth_headers(admin))
    assert nxt.status_code == 200
    assert nxt.json()["session"]["current_index"] == 1
    assert nxt.json()["active_lot"]["id"] == lot2.id

    passed = await client.post(
        "/api/v1/evening-sale/call",
        json={"call_stage": "passed"},
        headers=auth_headers(admin),
    )
    assert passed.status_code == 200
    assert passed.json()["active_lot"]["status"] == "passed"

    stopped = await client.post("/api/v1/evening-sale/stop", headers=auth_headers(admin))
    assert stopped.status_code == 200
    assert stopped.json()["session"]["status"] == "ended"


@pytest.mark.asyncio
async def test_valuation_engine_explainable_factors_and_comps(client):
    consignor = await create_user("val_cons@example.com", role="consignor", paddle_handle="Paddle #8200")
    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-VAL-001",
        starting_price_cents=15_000_000,
        reserve_price_cents=17_000_000,
    )

    sf = get_session_factory()
    async with sf() as session:
        for spec in _build_comparables_spec():
            session.add(ComparableSale(**spec))
        await session.commit()

    resp = await client.get("/api/v1/lots/{}/valuation".format(lot.id))
    assert resp.status_code == 200
    data = resp.json()
    assert data["lot_id"] == lot.id
    assert data["expected_low_cents"] <= data["expected_mid_cents"] <= data["expected_high_cents"]
    assert 0 <= data["confidence_score"] <= 100
    assert len(data["factors"]) >= 4
    assert all("label" in f and "impact_pct" in f and "impact_cents" in f and "rationale" in f for f in data["factors"])
    assert len(data["comparables"]) >= 4
    scores = [c["relevance_score"] for c in data["comparables"]]
    assert scores == sorted(scores, reverse=True)


@pytest.mark.asyncio
async def test_audit_hash_chain_verify_and_sqlite_tamper_detection(client):
    consignor = await create_user("aud_cons@example.com", role="consignor", paddle_handle="Paddle #8300")
    bidder = await create_user("aud_bid@example.com", role="bidder", paddle_handle="Paddle #8301")
    admin = await create_user("aud_adm@example.com", role="admin", paddle_handle="Paddle #0083")

    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-AUD-001",
        starting_price_cents=8_000_000,
        reserve_price_cents=8_500_000,
    )
    b1 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 8_000_000},
        headers=auth_headers(bidder),
    )
    assert b1.status_code == 201

    close_res = await client.post(
        "/api/v1/admin/lots/{}/force-close".format(lot.id),
        headers=auth_headers(admin),
    )
    assert close_res.status_code == 200

    # Verify intact chain
    verify_ok = await client.get("/api/admin/audit/verify", headers=auth_headers(admin))
    assert verify_ok.status_code == 200
    ok_body = verify_ok.json()
    assert ok_body["valid"] is True
    assert ok_body["total_checked"] >= 2
    assert ok_body["first_broken_id"] is None
    assert len(ok_body["latest_hash"]) == 64

    # Directly tamper with row #1 in SQLite and confirm verifier catches tampering
    sf = get_session_factory()
    async with sf() as session:
        row1_id = await session.scalar(select(AuditLog.id).where(AuditLog.chain_seq == 1))
        assert row1_id is not None
        await session.execute(
            text("UPDATE audit_logs SET metadata_json = '{\"tampered\": true}' WHERE id = :id"),
            {"id": row1_id},
        )
        await session.commit()

    verify_broken = await client.get("/api/admin/audit/verify", headers=auth_headers(admin))
    assert verify_broken.status_code == 200
    broken_body = verify_broken.json()
    assert broken_body["valid"] is False
    assert broken_body["first_broken_id"] == row1_id


@pytest.mark.asyncio
async def test_private_treaty_offer_counter_accept_settlement_and_explorer(client):
    consignor = await create_user("pt_cons@example.com", role="consignor", paddle_handle="Paddle #8400")
    alice = await create_user("pt_alice@example.com", role="bidder", paddle_handle="Paddle #8401")
    rival = await create_user("pt_rival@example.com", role="bidder", paddle_handle="Paddle #8402")
    admin = await create_user("pt_adm@example.com", role="admin", paddle_handle="Paddle #0084")

    live_lot = await create_live_lot(consignor_id=consignor.id, lot_number="LA-PT-LIVE")
    passed_lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-PT-PASS",
        starting_price_cents=6_000_000,
        reserve_price_cents=7_500_000,
    )
    sf = get_session_factory()
    async with sf() as session:
        row = await session.scalar(select(Lot).where(Lot.id == passed_lot.id))
        row.status = "passed"
        row.closed_at = utc_now()
        await session.commit()

    # Reject offer on non-passed live lot
    bad_offer = await client.post(
        "/api/v1/lots/{}/private-offers".format(live_lot.id),
        json={"offer_cents": 6_000_000},
        headers=auth_headers(alice),
    )
    assert bad_offer.status_code == 400

    # Alice & Rival both submit private offers on passed lot -> 10% holds reserved
    o_alice = await client.post(
        "/api/v1/lots/{}/private-offers".format(passed_lot.id),
        json={"offer_cents": 6_500_000, "note": "Immediate settlement ready"},
        headers=auth_headers(alice),
    )
    assert o_alice.status_code == 201
    alice_offer_id = o_alice.json()["id"]

    o_rival = await client.post(
        "/api/v1/lots/{}/private-offers".format(passed_lot.id),
        json={"offer_cents": 6_400_000, "note": "Backup inquiry"},
        headers=auth_headers(rival),
    )
    assert o_rival.status_code == 201
    rival_offer_id = o_rival.json()["id"]

    async with sf() as session:
        assert await get_lot_active_hold(session, alice.id, passed_lot.id) == compute_bid_hold_cents(6_500_000)
        assert await get_lot_active_hold(session, rival.id, passed_lot.id) == compute_bid_hold_cents(6_400_000)

    # Consignor counters Alice at $70,000
    cnt = await client.post(
        "/api/v1/private-offers/{}/counter".format(alice_offer_id),
        json={"counter_cents": 7_000_000, "note": "Consignor minimum private clearance"},
        headers=auth_headers(consignor),
    )
    assert cnt.status_code == 200
    assert cnt.json()["status"] == "countered"
    assert cnt.json()["counter_cents"] == 7_000_000

    # Alice accepts counter -> atomic settlement + certificate + rival hold released + lot status sold
    acc = await client.post(
        "/api/v1/private-offers/{}/respond".format(alice_offer_id),
        json={"action": "accept"},
        headers=auth_headers(alice),
    )
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"
    assert acc.json()["lot_status"] == "sold"

    async with sf() as session:
        lot_row = await session.scalar(select(Lot).where(Lot.id == passed_lot.id))
        inv = await session.scalar(select(EscrowInvoice).where(EscrowInvoice.lot_id == passed_lot.id))
        cert = await session.scalar(select(Certificate).where(Certificate.lot_id == passed_lot.id))
        rival_offer_row = await session.scalar(select(PrivateOffer).where(PrivateOffer.id == rival_offer_id))
        rival_user = await session.scalar(select(User).where(User.id == rival.id))
        rival_wallet = await get_wallet_summary(session, rival_user)
        ledger_entries = list(
            (await session.scalars(select(LedgerEntry).where(LedgerEntry.lot_id == passed_lot.id))).all()
        )

        assert lot_row.status == "sold"
        assert lot_row.winner_id == alice.id
        assert lot_row.current_price_cents == 7_000_000
        assert inv is not None
        assert inv.buyers_premium_cents == compute_buyers_premium_cents(7_000_000)
        assert inv.status == "paid_mock"
        assert cert is not None and len(cert.cert_hash) == 64
        assert rival_offer_row.status == "rejected"
        assert rival_wallet["held_cents"] == 0
        assert any(le.entry_type == "settlement" for le in ledger_entries)
        assert any(le.entry_type == "buyers_premium" for le in ledger_entries)

    # Confirm new tables appear automatically in Admin Database Explorer
    db_tables = await client.get("/api/admin/db/tables", headers=auth_headers(admin))
    assert db_tables.status_code == 200
    names = {t["name"] for t in db_tables.json()["tables"]}
    assert {"evening_sale_sessions", "comparable_sales", "private_offers"}.issubset(names)
