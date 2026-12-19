"""Structured audit logging helper."""

import json
from typing import Any, Dict, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from backend.models import AuditLog


def build_audit_log(
    action: str,
    entity_type: str,
    entity_id: str,
    actor_id: Optional[str] = None,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    return AuditLog(
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        ip_address=ip_address,
        metadata_json=json.dumps(metadata or {}, default=str),
    )


async def record_audit_log(
    session: AsyncSession,
    action: str,
    entity_type: str,
    entity_id: str,
    actor_id: Optional[str] = None,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> AuditLog:
    entry = build_audit_log(
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        ip_address=ip_address,
        metadata=metadata,
    )
    session.add(entry)
    await session.flush()
    return entry
