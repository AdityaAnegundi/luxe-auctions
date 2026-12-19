"""Production observability: request IDs, structured JSON logs, latency percentiles, and /metrics."""

import json
import logging
import math
import threading
import time
from collections import deque
from typing import Any, Deque, Dict, List

logger = logging.getLogger("luxe.http")


def _percentile(sorted_vals: List[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 2)
    idx = (pct / 100.0) * (len(sorted_vals) - 1)
    lo = math.floor(idx)
    hi = math.ceil(idx)
    if lo == hi:
        return round(sorted_vals[lo], 2)
    frac = idx - lo
    return round(sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * frac, 2)


class TelemetryStore:
    """Thread-safe in-memory telemetry & Prometheus counter reservoir."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.started_at = time.time()
        self.requests_total = 0
        self.requests_4xx = 0
        self.requests_5xx = 0
        self.bids_accepted = 0
        self.bids_conflict = 0
        self.bids_insufficient_power = 0
        self.lock_retries = 0
        self.ws_broadcasts = 0
        self.ws_last_fanout_ms = 0.0
        self._latencies_ms: Deque[float] = deque(maxlen=500)
        self._recent_requests: Deque[Dict[str, Any]] = deque(maxlen=80)

    def record_request(
        self,
        *,
        request_id: str,
        method: str,
        path: str,
        status_code: int,
        duration_ms: float,
    ) -> None:
        with self._lock:
            self.requests_total += 1
            if 400 <= status_code < 500:
                self.requests_4xx += 1
            elif status_code >= 500:
                self.requests_5xx += 1
            self._latencies_ms.append(duration_ms)
            self._recent_requests.appendleft(
                {
                    "request_id": request_id,
                    "method": method,
                    "path": path,
                    "status": status_code,
                    "duration_ms": round(duration_ms, 2),
                    "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                }
            )
        logger.info(
            json.dumps(
                {
                    "event": "http_request",
                    "request_id": request_id,
                    "method": method,
                    "path": path,
                    "status": status_code,
                    "duration_ms": round(duration_ms, 2),
                }
            )
        )

    def record_bid_outcome(self, outcome: str) -> None:
        with self._lock:
            if outcome == "accepted":
                self.bids_accepted += 1
            elif outcome == "conflict":
                self.bids_conflict += 1
            elif outcome == "insufficient_power":
                self.bids_insufficient_power += 1

    def record_lock_retry(self) -> None:
        with self._lock:
            self.lock_retries += 1

    def record_ws_broadcast(self, duration_ms: float) -> None:
        with self._lock:
            self.ws_broadcasts += 1
            self.ws_last_fanout_ms = round(duration_ms, 3)

    def snapshot(self, ws_stats: Dict[str, int], active_simulators: int = 0) -> Dict[str, Any]:
        with self._lock:
            sorted_lat = sorted(self._latencies_ms)
            total_bids = self.bids_accepted + self.bids_conflict + self.bids_insufficient_power
            conflict_rate = round(self.bids_conflict / total_bids, 4) if total_bids > 0 else 0.0
            return {
                "uptime_seconds": round(time.time() - self.started_at, 1),
                "requests_total": self.requests_total,
                "requests_4xx": self.requests_4xx,
                "requests_5xx": self.requests_5xx,
                "latency_ms": {
                    "p50": _percentile(sorted_lat, 50),
                    "p95": _percentile(sorted_lat, 95),
                    "p99": _percentile(sorted_lat, 99),
                    "samples": len(sorted_lat),
                },
                "bids": {
                    "accepted": self.bids_accepted,
                    "conflicts": self.bids_conflict,
                    "insufficient_power": self.bids_insufficient_power,
                    "lock_retries": self.lock_retries,
                    "conflict_rate": conflict_rate,
                },
                "websockets": ws_stats,
                "ws_broadcasts": self.ws_broadcasts,
                "ws_last_fanout_ms": self.ws_last_fanout_ms,
                "active_simulators": active_simulators,
                "recent_requests": list(self._recent_requests)[:40],
            }

    def render_prometheus(self, ws_stats: Dict[str, int]) -> str:
        snap = self.snapshot(ws_stats)
        lines = [
            "# HELP luxe_http_requests_total Total HTTP requests handled.",
            "# TYPE luxe_http_requests_total counter",
            "luxe_http_requests_total {}".format(snap["requests_total"]),
            "# HELP luxe_http_requests_errors_total Total 4xx and 5xx HTTP responses.",
            "# TYPE luxe_http_requests_errors_total counter",
            'luxe_http_requests_errors_total{{class="4xx"}} {}'.format(snap["requests_4xx"]),
            'luxe_http_requests_errors_total{{class="5xx"}} {}'.format(snap["requests_5xx"]),
            "# HELP luxe_http_request_duration_ms HTTP request latency percentiles in milliseconds.",
            "# TYPE luxe_http_request_duration_ms gauge",
            'luxe_http_request_duration_ms{{quantile="0.5"}} {}'.format(snap["latency_ms"]["p50"]),
            'luxe_http_request_duration_ms{{quantile="0.95"}} {}'.format(snap["latency_ms"]["p95"]),
            'luxe_http_request_duration_ms{{quantile="0.99"}} {}'.format(snap["latency_ms"]["p99"]),
            "# HELP luxe_bids_total Bid outcomes recorded by the atomic auction engine.",
            "# TYPE luxe_bids_total counter",
            'luxe_bids_total{{outcome="accepted"}} {}'.format(snap["bids"]["accepted"]),
            'luxe_bids_total{{outcome="conflict"}} {}'.format(snap["bids"]["conflicts"]),
            'luxe_bids_total{{outcome="insufficient_power"}} {}'.format(snap["bids"]["insufficient_power"]),
            "# HELP luxe_db_lock_retries_total Optimistic/WAL lock retries inside bid transactions.",
            "# TYPE luxe_db_lock_retries_total counter",
            "luxe_db_lock_retries_total {}".format(snap["bids"]["lock_retries"]),
            "# HELP luxe_ws_active_connections Currently open WebSocket connections.",
            "# TYPE luxe_ws_active_connections gauge",
            'luxe_ws_active_connections{{channel="lot_rooms"}} {}'.format(ws_stats.get("lot_connections", 0)),
            'luxe_ws_active_connections{{channel="catalog"}} {}'.format(ws_stats.get("catalog_connections", 0)),
            'luxe_ws_active_connections{{channel="user"}} {}'.format(ws_stats.get("user_connections", 0)),
            'luxe_ws_active_connections{{channel="total"}} {}'.format(ws_stats.get("total_connections", 0)),
            "# HELP luxe_ws_active_rooms Distinct lot rooms with active viewers.",
            "# TYPE luxe_ws_active_rooms gauge",
            "luxe_ws_active_rooms {}".format(ws_stats.get("active_lot_rooms", 0)),
            "",
        ]
        return "\n".join(lines)


telemetry = TelemetryStore()
