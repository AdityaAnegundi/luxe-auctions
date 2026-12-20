"""Admin-only signed outbound webhook management endpoints under /api/admin/webhooks."""

import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.audit import record_audit_log
from backend.database import get_db, utc_now
from backend.models import User, WebhookDelivery, WebhookEndpoint
from backend.rate_limit import get_client_ip
from backend.schemas import WebhookCreateRequest, WebhookDeliveryOut, WebhookEndpointOut
from backend.security import require_roles
from backend.webhooks import (
    WEBHOOK_EVENTS,
    _deliver_one,
    generate_webhook_secret,
    validate_webhook_url,
)

router = APIRouter(prefix="/api/admin/webhooks", tags=["admin-webhooks"])


def _serialize_endpoint(ep: WebhookEndpoint) -> WebhookEndpointOut:
    try:
        events = json.loads(ep.events_json or "[]")
    except Exception:
        events = []
    return WebhookEndpointOut(
        id=ep.id,
        name=ep.name,
        url=ep.url,
        secret_preview="{}…{}".format(ep.secret[:8], ep.secret[-4:]) if len(ep.secret) > 12 else "••••",
        events=[str(e) for e in events],
        is_active=ep.is_active,
        created_at=ep.created_at,
    )


@router.get("", response_model=List[WebhookEndpointOut])
async def list_webhooks(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[WebhookEndpointOut]:
    rows = list(
        (await session.scalars(select(WebhookEndpoint).order_by(WebhookEndpoint.created_at.desc()))).all()
    )
    return [_serialize_endpoint(ep) for ep in rows]


@router.post("", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
async def create_webhook(
    payload: WebhookCreateRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    try:
        safe_url = validate_webhook_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    events = [e.strip() for e in payload.events if e.strip() in WEBHOOK_EVENTS or e.strip() == "*"]
    if not events:
        events = ["bid.placed", "lot.extended", "lot.closed", "risk.flagged"]

    secret = payload.secret.strip() if payload.secret and payload.secret.strip() else generate_webhook_secret()
    ep = WebhookEndpoint(
        name=payload.name.strip(),
        url=safe_url,
        secret=secret,
        events_json=json.dumps(events),
        is_active=True,
        created_at=utc_now(),
    )
    session.add(ep)
    await session.flush()
    await record_audit_log(
        session=session,
        action="webhook.created",
        entity_type="webhook_endpoint",
        entity_id=ep.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"name": ep.name, "url": ep.url, "events": events},
    )
    await session.commit()
    out = _serialize_endpoint(ep).model_dump()
    out["secret"] = secret  # Returned once upon creation for receiver HMAC verification
    return out


@router.delete("/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_webhook(
    webhook_id: str,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> None:
    ep = await session.scalar(select(WebhookEndpoint).where(WebhookEndpoint.id == webhook_id))
    if ep is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook endpoint not found.")
    await record_audit_log(
        session=session,
        action="webhook.deleted",
        entity_type="webhook_endpoint",
        entity_id=ep.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"name": ep.name},
    )
    await session.delete(ep)
    await session.commit()


@router.post("/{webhook_id}/test")
async def test_webhook_ping(
    webhook_id: str,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    ep = await session.scalar(select(WebhookEndpoint).where(WebhookEndpoint.id == webhook_id))
    if ep is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook endpoint not found.")
    result = await _deliver_one(
        ep.id,
        ep.url,
        ep.secret,
        "webhook.test",
        {"message": "LuxeAuctions signed webhook connectivity test", "triggered_by": current_user.paddle_handle},
        backoff_base_seconds=0.1,
    )
    return result


@router.get("/deliveries", response_model=List[WebhookDeliveryOut])
async def list_webhook_deliveries(
    endpoint_id: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[WebhookDeliveryOut]:
    stmt = select(WebhookDelivery).order_by(WebhookDelivery.created_at.desc()).limit(limit)
    if endpoint_id:
        stmt = stmt.where(WebhookDelivery.endpoint_id == endpoint_id)
    rows = list((await session.scalars(stmt)).all())
    return [WebhookDeliveryOut.model_validate(r) for r in rows]
