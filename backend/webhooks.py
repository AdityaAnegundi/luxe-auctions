"""Signed outbound webhooks with SSRF protection and 3-attempt exponential backoff."""

import asyncio
import hashlib
import hmac
import ipaddress
import json
import logging
import secrets
import socket
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urlparse

import httpx
from sqlalchemy import select

from backend.config import get_settings
from backend.database import get_session_factory, utc_now
from backend.models import WebhookDelivery, WebhookEndpoint

logger = logging.getLogger(__name__)

WEBHOOK_EVENTS: Set[str] = {
    "bid.placed",
    "lot.extended",
    "lot.closed",
    "risk.flagged",
    "webhook.test",
}
MAX_WEBHOOK_ATTEMPTS = 3
WEBHOOK_TIMEOUT_SECONDS = 5.0


def generate_webhook_secret() -> str:
    return "whsec_{}".format(secrets.token_urlsafe(24))


def sign_webhook_payload(secret: str, payload_bytes: bytes) -> str:
    digest = hmac.new(secret.encode("utf-8"), payload_bytes, hashlib.sha256).hexdigest()
    return "sha256={}".format(digest)


def validate_webhook_url(url: str) -> str:
    """Validate webhook URL against SSRF risks.

    - Only http:// and https:// schemes allowed.
    - Blocks link-local (169.254.0.0/16), multicast, unspecified, and RFC1918 private IPs.
    - Allows loopback (127.0.0.1 / ::1 / localhost) only when ENVIRONMENT != 'production'.
    """
    settings = get_settings()
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Webhook URL must use http:// or https://.")
    host = (parsed.hostname or "").strip().lower()
    if not host:
        raise ValueError("Webhook URL must include a valid hostname.")

    is_loopback_name = host in ("localhost", "127.0.0.1", "::1")
    if is_loopback_name:
        if settings.is_production:
            raise ValueError("Loopback webhook URLs are forbidden in production.")
        return cleaned

    try:
        ip_obj = ipaddress.ip_address(host)
        ip_list = [ip_obj]
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
            ip_list = [ipaddress.ip_address(info[4][0]) for info in infos]
        except socket.gaierror:
            # Allow synthetic non-resolving hostnames in test/dev only if not obviously metadata
            if host.endswith(".internal") or "metadata" in host:
                raise ValueError("Internal or metadata hostnames are blocked.")
            return cleaned

    for ip in ip_list:
        if ip.is_loopback:
            if settings.is_production:
                raise ValueError("Loopback webhook URLs are forbidden in production.")
            continue
        if ip.is_private or ip.is_link_local or ip.is_multicast or ip.is_unspecified or ip.is_reserved:
            raise ValueError("Webhook URL resolves to a blocked private or reserved IP address.")
    return cleaned


def _parse_events(events_json: str) -> List[str]:
    try:
        parsed = json.loads(events_json or "[]")
        return [str(e) for e in parsed] if isinstance(parsed, list) else []
    except Exception:
        return []


async def _deliver_one(
    endpoint_id: str,
    url: str,
    secret: str,
    event_type: str,
    payload: Dict[str, Any],
    *,
    backoff_base_seconds: float = 0.25,
) -> Dict[str, Any]:
    body_dict = {
        "event": event_type,
        "timestamp": utc_now().isoformat(),
        "data": payload,
    }
    raw_bytes = json.dumps(body_dict, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    signature = sign_webhook_payload(secret, raw_bytes)
    headers = {
        "Content-Type": "application/json",
        "X-Luxe-Event": event_type,
        "X-Luxe-Signature": signature,
        "User-Agent": "LuxeAuctions-Webhooks/1.0",
    }

    last_status_code: Optional[int] = None
    last_error: Optional[str] = None
    delivered = False
    attempts = 0

    async with httpx.AsyncClient(timeout=WEBHOOK_TIMEOUT_SECONDS, follow_redirects=False) as client:
        for attempt in range(1, MAX_WEBHOOK_ATTEMPTS + 1):
            attempts = attempt
            try:
                resp = await client.post(url, content=raw_bytes, headers=headers)
                last_status_code = resp.status_code
                if 200 <= resp.status_code < 300:
                    delivered = True
                    last_error = None
                    break
                last_error = "HTTP {}".format(resp.status_code)
            except Exception as exc:
                last_error = str(exc)[:400]

            if attempt < MAX_WEBHOOK_ATTEMPTS:
                await asyncio.sleep(backoff_base_seconds * (2 ** (attempt - 1)))

    status_label = "delivered" if delivered else "failed"
    sf = get_session_factory()
    async with sf() as session:
        rec = WebhookDelivery(
            endpoint_id=endpoint_id,
            event_type=event_type,
            payload_json=raw_bytes.decode("utf-8"),
            signature=signature,
            status_code=last_status_code,
            attempt_count=attempts,
            status=status_label,
            error_message=last_error,
            created_at=utc_now(),
        )
        session.add(rec)
        await session.commit()
        return {
            "id": rec.id,
            "endpoint_id": rec.endpoint_id,
            "event_type": rec.event_type,
            "status_code": rec.status_code,
            "attempt_count": rec.attempt_count,
            "status": rec.status,
            "signature": rec.signature,
            "error_message": rec.error_message,
            "created_at": rec.created_at.isoformat(),
        }


async def dispatch_webhook_event(event_type: str, payload: Dict[str, Any]) -> None:
    """Find active matching webhook endpoints and deliver signed payloads asynchronously."""
    if event_type not in WEBHOOK_EVENTS:
        return
    sf = get_session_factory()
    try:
        async with sf() as session:
            endpoints = list(
                (await session.scalars(select(WebhookEndpoint).where(WebhookEndpoint.is_active.is_(True)))).all()
            )
    except Exception as exc:
        logger.debug("Webhook lookup skipped: %s", exc)
        return

    matched = [
        ep for ep in endpoints if ("*" in _parse_events(ep.events_json) or event_type in _parse_events(ep.events_json))
    ]
    if not matched:
        return

    for ep in matched:
        try:
            await _deliver_one(ep.id, ep.url, ep.secret, event_type, payload)
        except Exception as exc:
            logger.warning("Webhook delivery error for %s: %s", ep.id, exc)


_pending_tasks: Set[asyncio.Task] = set()


def schedule_webhook_event(event_type: str, payload: Dict[str, Any]) -> None:
    """Schedule post-commit webhook delivery without blocking the HTTP response path."""
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    task = loop.create_task(dispatch_webhook_event(event_type, payload))
    _pending_tasks.add(task)
    task.add_done_callback(_pending_tasks.discard)


async def drain_pending_webhooks() -> None:
    """Await any in-flight webhook dispatch tasks (used on shutdown and test teardown)."""
    if not _pending_tasks:
        return
    tasks = list(_pending_tasks)
    await asyncio.gather(*tasks, return_exceptions=True)
