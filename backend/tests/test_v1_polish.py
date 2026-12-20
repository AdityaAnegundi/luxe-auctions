"""Tests for v1.0 production polish: HMAC webhooks, SSRF guard, RFC-6238 TOTP MFA step-up, and WS fallback."""

import hashlib
import hmac
import json
from unittest.mock import AsyncMock, patch

import pytest

from backend.config import get_settings
from backend.tests.conftest import auth_headers, create_live_lot, create_user
from backend.totp import (
    build_otpauth_uri,
    compute_totp_code,
    generate_totp_secret,
    verify_totp_code,
)
from backend.webhooks import _deliver_one, sign_webhook_payload, validate_webhook_url
from backend.ws_manager import WebSocketManager


def test_totp_rfc6238_generation_and_skew():
    secret = generate_totp_secret()
    ts = 1_700_000_000
    code_now = compute_totp_code(secret, timestamp=ts)
    code_prev = compute_totp_code(secret, timestamp=ts - 30)
    code_next = compute_totp_code(secret, timestamp=ts + 30)
    code_stale = compute_totp_code(secret, timestamp=ts - 120)

    assert len(code_now) == 6 and code_now.isdigit()
    assert verify_totp_code(secret, code_now, timestamp=ts)
    assert verify_totp_code(secret, code_prev, timestamp=ts)
    assert verify_totp_code(secret, code_next, timestamp=ts)
    assert not verify_totp_code(secret, code_stale, timestamp=ts)
    assert not verify_totp_code(secret, "000000", timestamp=ts) or code_now == "000000"
    assert build_otpauth_uri("user@example.com", secret).startswith("otpauth://totp/")


def test_webhook_hmac_signing_and_ssrf_guard(monkeypatch):
    payload = b'{"event":"bid.placed","data":{"amount":100}}'
    sig = sign_webhook_payload("whsec_test123", payload)
    expected = "sha256=" + hmac.new(b"whsec_test123", payload, hashlib.sha256).hexdigest()
    assert sig == expected

    # Private RFC1918 & link-local metadata URLs always blocked
    with pytest.raises(ValueError):
        validate_webhook_url("http://169.254.169.254/latest/meta-data/")
    with pytest.raises(ValueError):
        validate_webhook_url("http://10.0.0.5/hook")
    with pytest.raises(ValueError):
        validate_webhook_url("ftp://example.com/hook")

    # Loopback allowed in dev/test, blocked in production
    assert validate_webhook_url("http://127.0.0.1:9999/hook") == "http://127.0.0.1:9999/hook"
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("JWT_SECRET_KEY", "prod-secret-key-at-least-32-bytes-long")
    monkeypatch.setenv("ENABLE_DEMO_LOGIN", "false")
    get_settings.cache_clear()
    with pytest.raises(ValueError):
        validate_webhook_url("http://127.0.0.1:9999/hook")


@pytest.mark.asyncio
async def test_webhook_admin_crud_and_retry_backoff(client):
    admin = await create_user("wh_admin@example.com", role="admin", paddle_handle="Paddle #0088")
    bidder = await create_user("wh_bid@example.com", role="bidder", paddle_handle="Paddle #8801")

    # RBAC: bidder blocked
    assert (await client.get("/api/admin/webhooks", headers=auth_headers(bidder))).status_code == 403

    created = await client.post(
        "/api/admin/webhooks",
        json={"name": "Audit Sink", "url": "http://127.0.0.1:9876/hook", "events": ["bid.placed", "lot.closed"]},
        headers=auth_headers(admin),
    )
    assert created.status_code == 201
    ep_id = created.json()["id"]
    secret = created.json()["secret"]
    assert secret.startswith("whsec_")

    # Verify HMAC signature & 3-attempt retry on transient failure
    attempts = {"count": 0}
    captured_headers = {}

    class _FakeResp:
        def __init__(self, code):
            self.status_code = code

    async def _fake_post(self, url, content=None, headers=None):
        attempts["count"] += 1
        captured_headers.update(headers or {})
        return _FakeResp(500 if attempts["count"] < 3 else 200)

    with patch("httpx.AsyncClient.post", new=_fake_post):
        delivery = await _deliver_one(
            ep_id,
            "http://127.0.0.1:9876/hook",
            secret,
            "bid.placed",
            {"price": 100},
            backoff_base_seconds=0.01,
        )
    assert attempts["count"] == 3
    assert delivery["status"] == "delivered"
    assert delivery["attempt_count"] == 3
    assert captured_headers["X-Luxe-Event"] == "bid.placed"
    assert captured_headers["X-Luxe-Signature"].startswith("sha256=")

    deliveries = await client.get("/api/admin/webhooks/deliveries", headers=auth_headers(admin))
    assert deliveries.status_code == 200
    assert len(deliveries.json()) == 1

    # Delete endpoint
    assert (await client.delete("/api/admin/webhooks/{}".format(ep_id), headers=auth_headers(admin))).status_code == 204


@pytest.mark.asyncio
async def test_mfa_step_up_on_high_value_bid_and_force_close(client):
    consignor = await create_user("mfa_cons@example.com", role="consignor", paddle_handle="Paddle #7700")
    whale = await create_user("mfa_whale@example.com", role="bidder", paddle_handle="Paddle #7701")
    admin = await create_user("mfa_admin@example.com", role="admin", paddle_handle="Paddle #0077")

    # Setup & enable MFA for whale bidder
    setup = await client.post("/api/v1/auth/mfa/setup", headers=auth_headers(whale))
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    valid_code = compute_totp_code(secret)
    ver = await client.post(
        "/api/v1/auth/mfa/verify",
        json={"code": valid_code},
        headers=auth_headers(whale),
    )
    assert ver.status_code == 200 and ver.json()["totp_enabled"] is True

    lot = await create_live_lot(
        consignor_id=consignor.id,
        lot_number="LA-MFA-001",
        starting_price_cents=120_000_000,  # $1.2M >= $1M threshold
        reserve_price_cents=120_000_000,
    )

    # High-value bid WITHOUT X-MFA-Code rejected (403)
    blocked = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 120_000_000},
        headers=auth_headers(whale),
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "mfa_step_up_required"

    # High-value bid WITH valid X-MFA-Code succeeds (201)
    hdrs = dict(auth_headers(whale))
    hdrs["X-MFA-Code"] = valid_code
    ok = await client.post(
        "/api/v1/lots/{}/bids".format(lot.id),
        json={"amount_cents": 120_000_000},
        headers=hdrs,
    )
    assert ok.status_code == 201

    # Enable MFA for admin -> force-close requires X-MFA-Code
    a_setup = await client.post("/api/v1/auth/mfa/setup", headers=auth_headers(admin))
    a_code = compute_totp_code(a_setup.json()["secret"])
    await client.post("/api/v1/auth/mfa/verify", json={"code": a_code}, headers=auth_headers(admin))

    assert (await client.post("/api/v1/admin/lots/{}/force-close".format(lot.id), headers=auth_headers(admin))).status_code == 403
    a_hdrs = dict(auth_headers(admin))
    a_hdrs["X-MFA-Code"] = a_code
    closed = await client.post("/api/v1/admin/lots/{}/force-close".format(lot.id), headers=a_hdrs)
    assert closed.status_code == 200


@pytest.mark.asyncio
async def test_ws_manager_inmemory_fallback_and_stats():
    mgr = WebSocketManager()
    assert mgr.mode == "memory"

    mock_ws = AsyncMock()
    await mgr.connect_lot("lot-xyz", mock_ws)
    assert mgr.stats()["active_lot_rooms"] == 1
    assert mgr.stats()["transport_mode"] == "memory"

    await mgr.broadcast_lot("lot-xyz", "bid_placed", {"current_price_cents": 500_000})
    mock_ws.send_text.assert_awaited_once()
    sent = json.loads(mock_ws.send_text.call_args[0][0])
    assert sent["type"] == "bid_placed"
    await mgr.disconnect_lot("lot-xyz", mock_ws)
    assert mgr.stats()["active_lot_rooms"] == 0
