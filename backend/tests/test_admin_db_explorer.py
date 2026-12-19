"""Security and functional tests for /api/admin/db live database explorer endpoints."""

import pytest

from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_admin_db_explorer_rbac_and_redaction(client):
    bidder = await create_user("db_bidder@example.com", role="bidder", paddle_handle="Paddle #8101")
    consignor = await create_user("db_cons@example.com", role="consignor", paddle_handle="Paddle #8102")
    admin = await create_user("db_admin@example.com", role="admin", paddle_handle="Paddle #0010")
    await create_live_lot(consignor_id=consignor.id, lot_number="LA-DB-001")

    # Non-admins strictly blocked
    assert (await client.get("/api/admin/db/tables")).status_code == 401
    assert (await client.get("/api/admin/db/tables", headers=auth_headers(bidder))).status_code == 403
    assert (await client.get("/api/admin/db/tables", headers=auth_headers(consignor))).status_code == 403
    assert (await client.get("/api/admin/db/tables/users", headers=auth_headers(bidder))).status_code == 403
    assert (await client.get("/api/admin/db/export/users?format=csv", headers=auth_headers(bidder))).status_code == 403
    assert (await client.post("/api/admin/db/reset-seed", headers=auth_headers(bidder))).status_code == 403

    # Admin lists all tables with schema & row counts
    tables_resp = await client.get("/api/admin/db/tables", headers=auth_headers(admin))
    assert tables_resp.status_code == 200
    table_names = {t["name"] for t in tables_resp.json()["tables"]}
    assert {"users", "lots", "bids", "proxy_bids", "watchlist_items", "escrow_invoices", "audit_logs"}.issubset(table_names)

    # Admin inspects users -> password_hash is strictly redacted!
    users_resp = await client.get("/api/admin/db/tables/users?search=db_bidder", headers=auth_headers(admin))
    assert users_resp.status_code == 200
    rows = users_resp.json()["rows"]
    assert len(rows) == 1
    assert rows[0]["email"] == "db_bidder@example.com"
    assert "REDACTED" in rows[0]["password_hash"]
    assert "$argon2" not in rows[0]["password_hash"]

    # Friendly alias supported ('watchlists' -> 'watchlist_items')
    alias_resp = await client.get("/api/admin/db/tables/watchlists", headers=auth_headers(admin))
    assert alias_resp.status_code == 200
    assert alias_resp.json()["table"] == "watchlist_items"

    # Unknown table returns 404 cleanly
    assert (await client.get("/api/admin/db/tables/does_not_exist", headers=auth_headers(admin))).status_code == 404


@pytest.mark.asyncio
async def test_admin_db_exports_and_reset_seed(client):
    admin = await create_user("db_exp_admin@example.com", role="admin", paddle_handle="Paddle #0011")

    csv_resp = await client.get("/api/admin/db/export/users?format=csv", headers=auth_headers(admin))
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.headers["content-type"]
    assert "attachment;" in csv_resp.headers["content-disposition"]
    assert "$argon2" not in csv_resp.text
    assert "REDACTED" in csv_resp.text

    json_resp = await client.get("/api/admin/db/export/users?format=json", headers=auth_headers(admin))
    assert json_resp.status_code == 200
    assert "$argon2" not in json_resp.text

    # Trigger admin reset-seed (wipes non-demo users and recreates seeded demo accounts)
    reset_resp = await client.post("/api/admin/db/reset-seed", headers=auth_headers(admin))
    assert reset_resp.status_code == 200
    assert reset_resp.json()["status"] == "ok"

    seeded_login = await client.post(
        "/api/v1/auth/login",
        json={"email": "admin@luxeauctions.com", "password": "LuxeDemo2026!"},
    )
    assert seeded_login.status_code == 200
    seeded_headers = {"Authorization": "Bearer {}".format(seeded_login.json()["access_token"])}

    lots_resp = await client.get("/api/admin/db/tables/lots", headers=seeded_headers)
    assert lots_resp.status_code == 200
    assert lots_resp.json()["total"] == 12
