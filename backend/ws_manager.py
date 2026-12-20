"""WebSocket room manager with InMemory default and optional Redis Pub/Sub fan-out."""

import asyncio
import contextlib
import json
import logging
import time
import uuid
from typing import Any, Dict, List, Optional, Set

from fastapi import WebSocket

from backend.config import get_settings
from backend.database import utc_now
from backend.observability import telemetry

logger = logging.getLogger(__name__)

REDIS_CHANNEL = "luxe:ws:events"


def make_envelope(event_type: str, payload: Dict[str, Any], lot_id: Optional[str] = None) -> Dict[str, Any]:
    return {
        "type": event_type,
        "lot_id": lot_id,
        "server_now": utc_now().isoformat(),
        "payload": payload,
    }


class WebSocketManager:
    """Manages per-lot auction rooms, global catalog stream, and user notification sockets.

    When REDIS_URL is configured (and `redis.asyncio` is installed & reachable),
    events publish to a Redis pub/sub channel so multiple uvicorn workers stay in sync.
    Falls back seamlessly to local in-memory broadcast when REDIS_URL is unset or unavailable.
    """

    def __init__(self) -> None:
        self._lot_rooms: Dict[str, Set[WebSocket]] = {}
        self._catalog_clients: Set[WebSocket] = set()
        self._user_clients: Dict[str, Set[WebSocket]] = {}
        self._evening_sale_clients: Set[WebSocket] = set()
        self._lock = asyncio.Lock()
        self._worker_id = uuid.uuid4().hex
        self._redis = None
        self._pubsub_task: Optional[asyncio.Task] = None
        self._mode = "memory"

    @property
    def mode(self) -> str:
        return self._mode

    async def start_pubsub(self) -> None:
        """Optionally connect to Redis Pub/Sub when REDIS_URL is configured."""
        settings = get_settings()
        if not settings.redis_url:
            self._mode = "memory"
            return
        try:
            import redis.asyncio as aioredis  # type: ignore[import-not-found]

            client = aioredis.from_url(settings.redis_url, decode_responses=True)
            await client.ping()
            self._redis = client
            self._mode = "redis"
            self._pubsub_task = asyncio.create_task(self._listen_redis(client))
            logger.info("WebSocketManager connected to Redis Pub/Sub (%s).", REDIS_CHANNEL)
        except Exception as exc:
            logger.warning("Redis Pub/Sub unavailable (%s); falling back to in-memory broadcast.", exc)
            self._redis = None
            self._mode = "memory"

    async def stop_pubsub(self) -> None:
        if self._pubsub_task is not None:
            self._pubsub_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._pubsub_task
            self._pubsub_task = None
        if self._redis is not None:
            with contextlib.suppress(Exception):
                await self._redis.close()
            self._redis = None
        self._mode = "memory"

    async def _listen_redis(self, client: Any) -> None:
        pubsub = client.pubsub()
        await pubsub.subscribe(REDIS_CHANNEL)
        try:
            async for msg in pubsub.listen():
                if not msg or msg.get("type") != "message":
                    continue
                try:
                    envelope = json.loads(msg["data"])
                except Exception:
                    continue
                if envelope.get("origin") == self._worker_id:
                    continue
                scope = envelope.get("scope")
                raw_msg = json.dumps(envelope["frame"], default=str)
                if scope == "lot":
                    await self._deliver_local_lot(str(envelope["target"]), raw_msg)
                elif scope == "catalog":
                    await self._deliver_local_catalog(raw_msg)
                elif scope == "user":
                    await self._deliver_local_user(str(envelope["target"]), raw_msg)
                elif scope == "evening_sale":
                    await self._deliver_local_evening_sale(raw_msg)
        except asyncio.CancelledError:
            raise
        finally:
            with contextlib.suppress(Exception):
                await pubsub.unsubscribe(REDIS_CHANNEL)
                await pubsub.close()

    async def _publish_redis(self, scope: str, target: str, frame: Dict[str, Any]) -> None:
        if self._redis is None:
            return
        try:
            packet = json.dumps(
                {"origin": self._worker_id, "scope": scope, "target": target, "frame": frame},
                default=str,
            )
            await self._redis.publish(REDIS_CHANNEL, packet)
        except Exception as exc:
            logger.debug("Redis publish failed; local delivery already succeeded: %s", exc)

    async def connect_lot(self, lot_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._lot_rooms.setdefault(lot_id, set()).add(websocket)

    async def disconnect_lot(self, lot_id: str, websocket: WebSocket) -> None:
        async with self._lock:
            room = self._lot_rooms.get(lot_id)
            if room:
                room.discard(websocket)
                if not room:
                    self._lot_rooms.pop(lot_id, None)

    async def connect_catalog(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._catalog_clients.add(websocket)

    async def disconnect_catalog(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._catalog_clients.discard(websocket)

    async def connect_user(self, user_id: str, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._user_clients.setdefault(user_id, set()).add(websocket)

    async def disconnect_user(self, user_id: str, websocket: WebSocket) -> None:
        async with self._lock:
            sockets = self._user_clients.get(user_id)
            if sockets:
                sockets.discard(websocket)
                if not sockets:
                    self._user_clients.pop(user_id, None)

    async def connect_evening_sale(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._evening_sale_clients.add(websocket)

    async def disconnect_evening_sale(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._evening_sale_clients.discard(websocket)

    async def _send_batch(self, targets: List[WebSocket], message: str) -> List[WebSocket]:
        t0 = time.perf_counter()
        dead: List[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        telemetry.record_ws_broadcast((time.perf_counter() - t0) * 1000.0)
        return dead

    async def _deliver_local_lot(self, lot_id: str, message: str) -> None:
        async with self._lock:
            targets = list(self._lot_rooms.get(lot_id, ()))
        if not targets:
            return
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                room = self._lot_rooms.get(lot_id)
                if room:
                    for ws in dead:
                        room.discard(ws)
                    if not room:
                        self._lot_rooms.pop(lot_id, None)

    async def _deliver_local_catalog(self, message: str) -> None:
        async with self._lock:
            targets = list(self._catalog_clients)
        if not targets:
            return
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._catalog_clients.discard(ws)

    async def _deliver_local_user(self, user_id: str, message: str) -> None:
        async with self._lock:
            targets = list(self._user_clients.get(user_id, ()))
        if not targets:
            return
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                sockets = self._user_clients.get(user_id)
                if sockets:
                    for ws in dead:
                        sockets.discard(ws)
                    if not sockets:
                        self._user_clients.pop(user_id, None)

    async def _deliver_local_evening_sale(self, message: str) -> None:
        async with self._lock:
            targets = list(self._evening_sale_clients)
        if not targets:
            return
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._evening_sale_clients.discard(ws)

    def stats(self) -> Dict[str, Any]:
        lot_conns = sum(len(room) for room in self._lot_rooms.values())
        catalog_conns = len(self._catalog_clients)
        user_conns = sum(len(socks) for socks in self._user_clients.values())
        evening_conns = len(self._evening_sale_clients)
        return {
            "active_lot_rooms": len(self._lot_rooms),
            "lot_connections": lot_conns,
            "catalog_connections": catalog_conns,
            "user_connections": user_conns,
            "evening_sale_connections": evening_conns,
            "total_connections": lot_conns + catalog_conns + user_conns + evening_conns,
            "transport_mode": self._mode,
        }

    async def broadcast_lot(self, lot_id: str, event_type: str, payload: Dict[str, Any]) -> None:
        frame = make_envelope(event_type, payload, lot_id=lot_id)
        await self._deliver_local_lot(lot_id, json.dumps(frame, default=str))
        await self._publish_redis("lot", lot_id, frame)

    async def broadcast_catalog(self, event_type: str, payload: Dict[str, Any], lot_id: Optional[str] = None) -> None:
        frame = make_envelope(event_type, payload, lot_id=lot_id)
        await self._deliver_local_catalog(json.dumps(frame, default=str))
        await self._publish_redis("catalog", "all", frame)

    async def broadcast_evening_sale(
        self,
        event_type: str,
        payload: Dict[str, Any],
        lot_id: Optional[str] = None,
    ) -> None:
        frame = make_envelope(event_type, payload, lot_id=lot_id)
        await self._deliver_local_evening_sale(json.dumps(frame, default=str))
        await self._publish_redis("evening_sale", lot_id or "stage", frame)

    async def send_user_event(
        self,
        user_id: str,
        event_type: str,
        payload: Dict[str, Any],
        lot_id: Optional[str] = None,
    ) -> None:
        frame = make_envelope(event_type, payload, lot_id=lot_id)
        await self._deliver_local_user(user_id, json.dumps(frame, default=str))
        await self._publish_redis("user", user_id, frame)


ws_manager = WebSocketManager()
