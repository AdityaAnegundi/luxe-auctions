"""End-to-end API tests: catalog filtering, consignor->admin->live->close->escrow invoice."""

from datetime import timedelta

import pytest

from backend.database import utc_now
from backend.tests.conftest import auth_headers, create_user


@pytest.mark.asyncio
async def test_full_consignor_to_admin_to_escrow_invoice_lifecycle(client):
    consignor = await create_user("cons@example.com", role="consignor", paddle_handle="Paddle #1500")
    admin = await create_user("adm@example.com", role="admin", paddle_handle="Paddle #0002")
    buyer = await create_user("buy@example.com", role="bidder", paddle_handle="Paddle #4500")
    other = await create_user("oth@example.com", role="bidder", paddle_handle="Paddle #4600")

    # 1. Consignor submits lot with 3D metadata & provenance
    sub = await client.post(
        "/api/v1/consignor/lots",
        json={
            "title": "Cartier Crash London 1991",
            "subtitle": "Limited Numbered Yellow Gold Edition",
            "maker": "Cartier London",
            "year_label": "1991",
            "category": "watches",
            "description": "Iconic asymmetric yellow gold dress watch with original deployant clasp.",
            "estimate_low_cents": 20_000_000,
            "estimate_high_cents": 30_000_000,
            "starting_price_cents": 15_000_000,
            "reserve_price_cents": 18_000_000,
            "model_variant": "chronograph_platinum",
            "provenance_events": [{"year_label": "1991", "title": "Bond Street Boutique", "location": "London"}],
            "submit_immediately": True,
        },
        headers=auth_headers(consignor),
    )
    assert sub.status_code == 201
    lot_id = sub.json()["id"]
    assert sub.json()["status"] == "pending_review"

    # Pending lot must NOT appear in public catalog yet
    cat_before = await client.get("/api/v1/lots")
    assert all(item["id"] != lot_id for item in cat_before.json()["items"])

    # 2. Admin approves & schedules immediately live
    now = utc_now()
    appr = await client.post(
        "/api/v1/admin/lots/{}/approve".format(lot_id),
        json={
            "starts_at": (now - timedelta(minutes=5)).isoformat(),
            "ends_at": (now + timedelta(hours=2)).isoformat(),
            "is_featured": True,
        },
        headers=auth_headers(admin),
    )
    assert appr.status_code == 200
    assert appr.json()["status"] == "live"

    # 3. Search & filter catalog finds the approved lot
    cat = await client.get("/api/v1/lots?category=watches&status=live&q=crash")
    assert cat.status_code == 200
    assert len(cat.json()["items"]) == 1
    assert cat.json()["items"][0]["id"] == lot_id

    # 4. Buyer toggles watchlist and bids above reserve
    watch = await client.post("/api/v1/lots/{}/watchlist".format(lot_id), headers=auth_headers(buyer))
    assert watch.status_code == 200 and watch.json()["is_watched"] is True

    bid = await client.post(
        "/api/v1/lots/{}/bids".format(lot_id),
        json={"amount_cents": 19_000_000},
        headers=auth_headers(buyer),
    )
    assert bid.status_code == 201
    assert bid.json()["reserve_status"] == "met"

    # 5. Admin force-closes -> winner assigned & escrow invoice issued
    closed = await client.post("/api/v1/admin/lots/{}/force-close".format(lot_id), headers=auth_headers(admin))
    assert closed.status_code == 200
    assert closed.json()["sold"] is True
    assert closed.json()["winner_handle"] == "Paddle #4500"

    # 6. Buyer sees escrow invoice and pays mock; other user is blocked (403)
    invs = await client.get("/api/v1/dashboard/invoices", headers=auth_headers(buyer))
    assert invs.status_code == 200
    assert len(invs.json()) == 1
    inv_id = invs.json()[0]["id"]
    # Tiered buyer's premium: 25% on amounts up to $500,000 ($190,000 * 25% = $47,500)
    assert invs.json()[0]["buyers_premium_cents"] == 4_750_000

    forbidden = await client.post("/api/v1/dashboard/invoices/{}/pay-mock".format(inv_id), headers=auth_headers(other))
    assert forbidden.status_code == 403

    paid = await client.post("/api/v1/dashboard/invoices/{}/pay-mock".format(inv_id), headers=auth_headers(buyer))
    assert paid.status_code == 200
    assert paid.json()["status"] == "paid_mock"

    # 7. Audit logs captured every action
    logs = await client.get("/api/v1/admin/audit-logs", headers=auth_headers(admin))
    assert logs.status_code == 200
    actions = {entry["action"] for entry in logs.json()["items"]}
    assert {"lot.submitted", "lot.approved", "bid.placed", "lot.closed", "invoice.mock_paid"}.issubset(actions)


@pytest.mark.asyncio
async def test_upload_rejects_disguised_non_image(client):
    consignor = await create_user("up@example.com", role="consignor", paddle_handle="Paddle #1555")
    resp = await client.post(
        "/api/v1/consignor/uploads",
        files={"file": ("evil.png", b"not actually a png header", "image/png")},
        headers=auth_headers(consignor),
    )
    assert resp.status_code == 400
