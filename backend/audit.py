"""Structured, tamper-evident SHA-256 hash-chained audit logging helper."""

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.database import utc_now
from backend.models import AuditLog

GENESIS_HASH = "0" * 64


def canonical_audit_timestamp(value: Any) -> str:
    """Normalize datetime or ISO string to canonical UTC seconds format."""
    if value is None:
        dt = utc_now()
    elif isinstance(value, str):
        cleaned = value.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
    elif isinstance(value, datetime):
        dt = value
    else:
        dt = utc_now()

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.replace(microsecond=0).isoformat()


def _canonical_metadata(raw: Any) -> Any:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw) if raw.strip() else {}
            return parsed
        except ValueError:
            return raw
    return {}


def compute_audit_entry_hash(
    prev_hash: str,
    chain_seq: int,
    actor_id: Optional[str],
    action: str,
    entity_type: str,
    entity_id: str,
    metadata_json: Any,
    created_at: Any,
) -> str:
    """Compute SHA-256 digest linking prev_hash + canonical payload fields."""
    payload = {
        "chain_seq": int(chain_seq),
        "actor_id": actor_id,
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "metadata": _canonical_metadata(metadata_json),
        "created_at": canonical_audit_timestamp(created_at),
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256((prev_hash + canonical).encode("utf-8")).hexdigest()


def build_audit_log(
    action: str,
    entity_type: str,
    entity_id: str,
    actor_id: Optional[str] = None,
    ip_address: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    chain_seq: int = 1,
    prev_hash: str = GENESIS_HASH,
    created_at: Optional[datetime] = None,
) -> AuditLog:
    now = (created_at or utc_now()).replace(microsecond=0)
    meta_str = json.dumps(metadata or {}, sort_keys=True, default=str)
    entry_hash = compute_audit_entry_hash(
        prev_hash=prev_hash,
        chain_seq=chain_seq,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        metadata_json=meta_str,
        created_at=now,
    )
    return AuditLog(
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        ip_address=ip_address,
        metadata_json=meta_str,
        chain_seq=chain_seq,
        prev_hash=prev_hash,
        entry_hash=entry_hash,
        created_at=now,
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
    """Append a hash-chained audit entry within the active DB transaction."""
    pending = [obj for obj in session.new if isinstance(obj, AuditLog)]
    if pending:
        latest_pending = max(pending, key=lambda o: int(o.chain_seq or 0))
        prev_seq = int(latest_pending.chain_seq or 0)
        prev_hash = str(latest_pending.entry_hash or GENESIS_HASH)
    else:
        latest_row = (
            await session.execute(
                select(AuditLog.chain_seq, AuditLog.entry_hash)
                .order_by(AuditLog.chain_seq.desc(), AuditLog.created_at.desc())
                .limit(1)
            )
        ).first()
        if latest_row is None:
            prev_seq = 0
            prev_hash = GENESIS_HASH
        else:
            prev_seq = int(latest_row.chain_seq or 0)
            prev_hash = str(latest_row.entry_hash or GENESIS_HASH)

    entry = build_audit_log(
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        ip_address=ip_address,
        metadata=metadata,
        chain_seq=prev_seq + 1,
        prev_hash=prev_hash,
    )
    session.add(entry)
    await session.flush()
    return entry


async def verify_audit_chain(session: AsyncSession) -> Dict[str, Any]:
    """Recompute the full SHA-256 audit hash-chain and detect tampering."""
    rows: List[AuditLog] = list(
        (
            await session.scalars(
                select(AuditLog).order_by(
                    AuditLog.chain_seq.asc(),
                    AuditLog.created_at.asc(),
                    AuditLog.id.asc(),
                )
            )
        ).all()
    )
    if not rows:
        return {
            "valid": True,
            "total_checked": 0,
            "first_broken_id": None,
            "latest_hash": GENESIS_HASH,
        }

    expected_prev = GENESIS_HASH
    first_broken_id: Optional[str] = None
    for idx, row in enumerate(rows, start=1):
        expected_hash = compute_audit_entry_hash(
            prev_hash=expected_prev,
            chain_seq=idx,
            actor_id=row.actor_id,
            action=row.action,
            entity_type=row.entity_type,
            entity_id=row.entity_id,
            metadata_json=row.metadata_json,
            created_at=row.created_at,
        )
        if (
            int(row.chain_seq or 0) != idx
            or row.prev_hash != expected_prev
            or row.entry_hash != expected_hash
        ):
            if first_broken_id is None:
                first_broken_id = row.id
        expected_prev = row.entry_hash or expected_hash

    return {
        "valid": first_broken_id is None,
        "total_checked": len(rows),
        "first_broken_id": first_broken_id,
        "latest_hash": str(rows[-1].entry_hash or GENESIS_HASH),
    }
