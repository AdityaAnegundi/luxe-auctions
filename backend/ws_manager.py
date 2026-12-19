"""WebSocket room manager with InMemory default and Redis Pub/Sub seam."""

import asyncio
import json
import logging
import time
from typing import Any, Dict, List, Optional, Set

from fastapi import WebSocket

from backend.database import utc_now
from backend.observability import telemetry

logger = logging.getLogger(__name__)


def make_envelope(event_type: str, payload: Dict[str, Any], lot_id: Optional[str] = None) -> Dict[str, Any]:
    return {
        "type": event_type,
        "lot_id": lot_id,
        "server_now": utc_now().isoformat(),
        "payload": payload,
    }


class WebSocketManager:
    """Manages per-lot auction rooms, global catalog stream, and user notification sockets.

    All broadcasts happen *after* database commit so clients never receive phantom events.
    A Redis Pub/Sub adapter can hook into publish_* when REDIS_URL is configured for multi-worker deployments.
    """

    def __init__(self) -> None:
        self._lot_rooms: Dict[str, Set[WebSocket]] = {}
        self._catalog_clients: Set[WebSocket] = set()
        self._user_clients: Dict[str, Set[WebSocket]] = {}
        self._lock = asyncio.Lock()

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

    def stats(self) -> Dict[str, int]:
        lot_conns = sum(len(room) for room in self._lot_rooms.values())
        catalog_conns = len(self._catalog_clients)
        user_conns = sum(len(socks) for socks in self._user_clients.values())
        return {
            "active_lot_rooms": len(self._lot_rooms),
            "lot_connections": lot_conns,
            "catalog_connections": catalog_conns,
            "user_connections": user_conns,
            "total_connections": lot_conns + catalog_conns + user_conns,
        }

    async def broadcast_lot(self, lot_id: str, event_type: str, payload: Dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._lot_rooms.get(lot_id, ()))
        if not targets:
            return
        message = json.dumps(make_envelope(event_type, payload, lot_id=lot_id), default=str)
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                room = self._lot_rooms.get(lot_id)
                if room:
                    for ws in dead:
                        room.discard(ws)
                    if not room:
                        self._lot_rooms.pop(lot_id, None)

    async def broadcast_catalog(self, event_type: str, payload: Dict[str, Any], lot_id: Optional[str] = None) -> None:
        async with self._lock:
            targets = list(self._catalog_clients)
        if not targets:
            return
        message = json.dumps(make_envelope(event_type, payload, lot_id=lot_id), default=str)
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._catalog_clients.discard(ws)

    async def send_user_event(
        self,
        user_id: str,
        event_type: str,
        payload: Dict[str, Any],
        lot_id: Optional[str] = None,
    ) -> None:
        async with self._lock:
            targets = list(self._user_clients.get(user_id, ()))
        if not targets:
            return
        message = json.dumps(make_envelope(event_type, payload, lot_id=lot_id), default=str)
        dead = await self._send_batch(targets, message)
        if dead:
            async with self._lock:
                sockets = self._user_clients.get(user_id)
                if sockets:
                    for ws in dead:
                        sockets.discard(ws)
                    if not sockets:
                        self._user_clients.pop(user_id, None)


ws_manager = WebSocketManager()
