"""Authentication, JWT rotation/reuse detection, RBAC, rate limiting, and privacy tests."""

import pytest

from backend.config import get_settings
from backend.rate_limit import rate_limiter
from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_register_cannot_self_assign_admin(client):
    resp = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "attacker@example.com",
            "password": "Password123!",
            "full_name": "Sneaky User",
            "role": "admin",
        },
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_register_login_and_me_never_leak_password_hash(client):
    reg = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "collector@example.com",
            "password": "Password123!",
            "full_name": "Elena Rostova",
            "role": "bidder",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert "password_hash" not in data["user"]
    assert data["user"]["role"] == "bidder"
    assert data["user"]["paddle_handle"].startswith("Paddle #")

    me = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": "Bearer {}".format(data["access_token"])},
    )
    assert me.status_code == 200
    assert me.json()["email"] == "collector@example.com"


@pytest.mark.asyncio
async def test_refresh_rotation_and_reuse_revokes_entire_family(client):
    await create_user("rotate@example.com", password="Password123!")
    login = await client.post(
        "/api/v1/auth/login",
        json={"email": "rotate@example.com", "password": "Password123!"},
    )
    assert login.status_code == 200
    token_v1 = login.json()["refresh_token"]

    # Legitimate rotation v1 -> v2
    r1 = await client.post("/api/v1/auth/refresh", json={"refresh_token": token_v1})
    assert r1.status_code == 200
    token_v2 = r1.json()["refresh_token"]
    assert token_v2 != token_v1

    # Replay stolen v1 -> triggers reuse detection and revokes v2 too!
    reuse = await client.post("/api/v1/auth/refresh", json={"refresh_token": token_v1})
    assert reuse.status_code == 401
    assert "reuse" in reuse.json()["detail"].lower()

    # Now even v2 must be rejected!
    after = await client.post("/api/v1/auth/refresh", json={"refresh_token": token_v2})
    assert after.status_code == 401


@pytest.mark.asyncio
async def test_rbac_enforcement_and_own_lot_bid_blocked(client):
    bidder = await create_user("bidder1@example.com", role="bidder", paddle_handle="Paddle #2001")
    consignor = await create_user("consignor1@example.com", role="consignor", paddle_handle="Paddle #3001")
    admin = await create_user("admin1@example.com", role="admin", paddle_handle="Paddle #0001")
    lot = await create_live_lot(consignor_id=consignor.id, starting_price_cents=100_000)

    # Bidder cannot hit admin or consignor routes
    assert (await client.get("/api/v1/admin/overview", headers=auth_headers(bidder))).status_code == 403
    assert (await client.get("/api/v1/consignor/lots", headers=auth_headers(bidder))).status_code == 403
    assert (await client.get("/api/v1/admin/overview", headers=auth_headers(consignor))).status_code == 403
    assert (await client.get("/api/v1/admin/overview", headers=auth_headers(admin))).status_code == 200

    # Consignor cannot bid on own lot
    own_bid = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 100_000},
        headers=auth_headers(consignor),
    )
    assert own_bid.status_code == 400
    assert own_bid.json()["code"] == "self_bid_forbidden"


@pytest.mark.asyncio
async def test_reserve_and_proxy_ceiling_never_leaked(client):
    consignor = await create_user("c_priv@example.com", role="consignor", paddle_handle="Paddle #3100")
    alice = await create_user("alice_priv@example.com", role="bidder", paddle_handle="Paddle #4100")
    bob = await create_user("bob_priv@example.com", role="bidder", paddle_handle="Paddle #4200")
    lot = await create_live_lot(
        consignor_id=consignor.id,
        starting_price_cents=100_000,
        reserve_price_cents=180_000,
    )

    # Alice places proxy up to $2,500
    r = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 250_000, "is_proxy": True},
        headers=auth_headers(alice),
    )
    assert r.status_code == 201
    assert r.json()["my_proxy_max_cents"] == 250_000

    # Public and rival views must NEVER leak reserve_price_cents, Alice's email, or Alice's proxy max!
    pub = await client.get("/api/v1/lots/{}".format(lot.id))
    assert pub.status_code == 200
    pub_json = pub.json()
    assert "reserve_price_cents" not in pub_json
    assert pub_json["my_proxy_max_cents"] is None
    assert "alice_priv@example.com" not in str(pub_json)

    bob_view = await client.get("/api/v1/lots/{}".format(lot.id), headers=auth_headers(bob))
    assert bob_view.json()["my_proxy_max_cents"] is None

    alice_view = await client.get("/api/v1/lots/{}".format(lot.id), headers=auth_headers(alice))
    assert alice_view.json()["my_proxy_max_cents"] == 250_000


@pytest.mark.asyncio
async def test_rate_limiting_returns_429(client, monkeypatch):
    monkeypatch.setenv("AUTH_RATE_LIMIT_PER_MINUTE", "3")
    get_settings.cache_clear()
    await rate_limiter.reset()

    statuses = []
    for _ in range(4):
        resp = await client.post(
            "/api/v1/auth/login",
            json={"email": "nobody@example.com", "password": "WrongPassword!"},
        )
        statuses.append(resp.status_code)
    assert statuses == [401, 401, 401, 429]


@pytest.mark.asyncio
async def test_demo_accounts_kill_switch(client, monkeypatch):
    enabled = await client.get("/api/v1/auth/demo-accounts")
    assert enabled.status_code == 200
    assert len(enabled.json()) == 4

    monkeypatch.setenv("ENABLE_DEMO_LOGIN", "false")
    get_settings.cache_clear()
    disabled = await client.get("/api/v1/auth/demo-accounts")
    assert disabled.status_code == 404
