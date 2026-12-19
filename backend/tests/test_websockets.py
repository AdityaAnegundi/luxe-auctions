"""WebSocket tests: snapshot, server_now clock sync, anonymization, and auth guard."""

import pytest
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.tests.conftest import auth_headers, create_live_lot, create_user


@pytest.mark.asyncio
async def test_ws_lot_room_snapshot_ping_and_live_broadcast(app):
    consignor = await create_user("ws_c@example.com", role="consignor", paddle_handle="Paddle #3999")
    bidder = await create_user("ws_b@example.com", role="bidder", paddle_handle="Paddle #4999")
    lot = await create_live_lot(consignor_id=consignor.id, lot_number="LA-WS-1", starting_price_cents=100_000)

    with TestClient(app) as tc:
        with tc.websocket_connect("/ws/lots/{}".format(lot.id)) as ws:
            snap = ws.receive_json()
            assert snap["type"] == "snapshot"
            assert snap["lot_id"] == lot.id
            assert "server_now" in snap
            assert snap["payload"]["current_price_cents"] == 0

            # Heartbeat ping/pong
            ws.send_json({"type": "ping"})
            pong = ws.receive_json()
            assert pong["type"] == "pong"
            assert "server_now" in pong

            # Place a bid via HTTP and ensure room broadcasts anonymized update
            r = tc.post(
                "/api/v1/lots/{}/bids".format(lot.id),
                json={"amount_cents": 100_000},
                headers=auth_headers(bidder),
            )
            assert r.status_code == 201

            evt = ws.receive_json()
            assert evt["type"] == "bid_placed"
            assert evt["payload"]["current_price_cents"] == 100_000
            assert evt["payload"]["high_bidder_handle"] == "Paddle #4999"
            assert "ws_b@example.com" not in str(evt)


@pytest.mark.asyncio
async def test_ws_user_requires_valid_token(app):
    with TestClient(app) as tc:
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with tc.websocket_connect("/ws/user"):
                pass
        assert exc_info.value.code == 4401

        with pytest.raises(WebSocketDisconnect) as exc_info2:
            with tc.websocket_connect("/ws/user?token=invalid.jwt.value"):
                pass
        assert exc_info2.value.code == 4401
