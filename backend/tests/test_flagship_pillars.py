"""Tests covering Pillars 1-3: escrow holds/releases, tiered BP, PDF certs, risk, metrics, simulator."""

import pytest
from sqlalchemy import select

from backend.database import get_session_factory
from backend.increments import compute_bid_hold_cents, compute_tiered_buyers_premium
from backend.models import User
from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_tiered_buyers_premium_math():
    p_low, b_low = compute_tiered_buyers_premium(19_000_000)  # $190k -> 25% = $47.5k
    assert p_low == 4_750_000
    assert len(b_low) == 1

    p_mid, b_mid = compute_tiered_buyers_premium(100_000_000)  # $1M -> $125k + $100k = $225k
    assert p_mid == 22_500_000
    assert len(b_mid) == 2

    p_hi, b_hi = compute_tiered_buyers_premium(250_000_000)  # $2.5M -> $125k + $300k + $75k = $500k
    assert p_hi == 50_000_000
    assert len(b_hi) == 3

    assert compute_bid_hold_cents(15_750_000) == 1_575_000


@pytest.mark.asyncio
async def test_escrow_hold_release_and_402_buying_power(client):
    consignor = await create_user("esc_cons@example.com", role="consignor", paddle_handle="Paddle #7100")
    alice = await create_user("esc_alice@example.com", role="bidder", paddle_handle="Paddle #7101")
    bob = await create_user("esc_bob@example.com", role="bidder", paddle_handle="Paddle #7102")
    admin = await create_user("esc_adm@example.com", role="admin", paddle_handle="Paddle #0071")

    # Restrict Alice's buying power to $50,000
    sf = get_session_factory()
    async with sf() as session:
        u = await session.scalar(select(User).where(User.id == alice.id))
        u.credit_limit_cents = 5_000_000
        await session.commit()

    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-ESC-001",
        starting_price_cents=4_000_000,   # $40,000
        reserve_price_cents=4_000_000,
    )

    # Alice bids $40,000 -> 10% hold ($4,000) debited
    r1 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 4_000_000},
        headers=auth_headers(alice),
    )
    assert r1.status_code == 201

    w1 = await client.get("/api/v1/dashboard/wallet", headers=auth_headers(alice))
    assert w1.status_code == 200
    assert w1.json()["held_cents"] == 400_000
    assert w1.json()["available_cents"] == 4_600_000

    # Bob outbids Alice at $42,000 -> Alice's hold MUST be released automatically!
    r2 = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 4_200_000},
        headers=auth_headers(bob),
    )
    assert r2.status_code == 201

    w_alice_after = await client.get("/api/v1/dashboard/wallet", headers=auth_headers(alice))
    assert w_alice_after.json()["held_cents"] == 0
    assert w_alice_after.json()["available_cents"] == 5_000_000

    w_bob_after = await client.get("/api/v1/dashboard/wallet", headers=auth_headers(bob))
    assert w_bob_after.json()["held_cents"] == 420_000

    # Alice attempts to bid $60,000 (exceeds $50k buying power) -> HTTP 402
    r_fail = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 6_000_000},
        headers=auth_headers(alice),
    )
    assert r_fail.status_code == 402
    assert r_fail.json()["code"] == "insufficient_buying_power"

    # Request credit increase & approve as Admin
    req_c = await client.post(
        "/api/v1/dashboard/wallet/request-credit",
        json={"requested_limit_cents": 15_000_000},
        headers=auth_headers(alice),
    )
    assert req_c.status_code == 200
    assert req_c.json()["credit_request_status"] == "pending"

    rev_c = await client.post(
        "/api/v1/admin/credit-requests/{}/review".format(alice.id),
        json={"action": "approve"},
        headers=auth_headers(admin),
    )
    assert rev_c.status_code == 200
    assert rev_c.json()["credit_limit_cents"] == 15_000_000


@pytest.mark.asyncio
async def test_certificate_sha256_pdf_and_fulfillment_tracker(client):
    consignor = await create_user("cert_cons@example.com", role="consignor", paddle_handle="Paddle #7200")
    buyer = await create_user("cert_buy@example.com", role="bidder", paddle_handle="Paddle #7201")
    admin = await create_user("cert_adm@example.com", role="admin", paddle_handle="Paddle #0072")

    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-CERT-001",
        starting_price_cents=10_000_000,
        reserve_price_cents=10_000_000,
    )
    await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 10_000_000},
        headers=auth_headers(buyer),
    )
    closed = await client.post("/api/v1/admin/lots/{}/force-close".format(lot.id), headers=auth_headers(admin))
    assert closed.status_code == 200
    cert_hash = closed.json()["cert_hash"]
    assert cert_hash and len(cert_hash) == 64

    # Public JSON verification
    ver = await client.get("/api/certificates/{}".format(cert_hash))
    assert ver.status_code == 200
    assert ver.json()["verified"] is True
    assert ver.json()["cert_hash"] == ver.json()["recomputed_hash"]

    # Pure-Python PDF generation
    pdf_resp = await client.get("/api/certificates/{}/pdf".format(cert_hash))
    assert pdf_resp.status_code == 200
    assert "application/pdf" in pdf_resp.headers["content-type"]
    assert pdf_resp.content.startswith(b"%PDF")

    # 4-stage fulfillment tracker update by Admin
    invs = await client.get("/api/v1/dashboard/invoices", headers=auth_headers(buyer))
    inv_id = invs.json()[0]["id"]
    upd = await client.patch(
        "/api/v1/admin/invoices/{}/fulfillment".format(inv_id),
        json={"fulfillment_stage": "vault_inspection", "fulfillment_notes": "Sealed in Zurich vault"},
        headers=auth_headers(admin),
    )
    assert upd.status_code == 200
    assert upd.json()["fulfillment_stage"] == "vault_inspection"


@pytest.mark.asyncio
async def test_risk_engine_metrics_and_simulator_controls(client):
    consignor = await create_user("rk_cons@example.com", role="consignor", paddle_handle="Paddle #7300")
    bidder = await create_user("rk_bid@example.com", role="bidder", paddle_handle="Paddle #7301")
    admin = await create_user("rk_adm@example.com", role="admin", paddle_handle="Paddle #0073")

    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-RISK-001",
        starting_price_cents=1_000_000,   # Estimate high is 2_000_000
        reserve_price_cents=1_000_000,
    )
    # Trigger estimate_spike (>= 1.35 * 2_000_000 = 2_700_000)
    r = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 3_500_000},
        headers=auth_headers(bidder),
    )
    assert r.status_code == 201
    assert "X-Request-ID" in r.headers

    alerts = await client.get("/api/v1/admin/risk-alerts", headers=auth_headers(admin))
    assert alerts.status_code == 200
    assert any(a["rule_code"] == "estimate_spike" for a in alerts.json())

    spike_id = next(a["id"] for a in alerts.json() if a["rule_code"] == "estimate_spike")
    flagged = await client.post(
        "/api/v1/admin/risk-alerts/{}/review".format(spike_id),
        json={"action": "flag"},
        headers=auth_headers(admin),
    )
    assert flagged.status_code == 200
    assert flagged.json()["status"] == "flagged"

    # Prometheus /metrics and Admin telemetry
    metrics = await client.get("/metrics")
    assert metrics.status_code == 200
    assert "luxe_http_requests_total" in metrics.text
    assert "luxe_ws_active_connections" in metrics.text

    tel = await client.get("/api/v1/admin/telemetry", headers=auth_headers(admin))
    assert tel.status_code == 200
    assert "latency_ms" in tel.json()

    # Simulator start/status/stop
    st_start = await client.post(
        "/api/lots/{}/simulate".format(lot.id),
        json={"action": "start", "intensity": "calm"},
    )
    assert st_start.status_code == 200
    assert st_start.json()["running"] is True

    st_stop = await client.post(
        "/api/lots/{}/simulate".format(lot.id),
        json={"action": "stop"},
    )
    assert st_stop.status_code == 200
    assert st_stop.json()["running"] is False
