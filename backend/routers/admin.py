"""Admin console router: lot approvals, scheduling, force close, KPIs, and audit logs."""

import json
from datetime import timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auction_engine import close_lot
from backend.audit import record_audit_log, verify_audit_chain
from backend.database import get_db, utc_now
from backend.escrow_ledger import append_ledger_entry, ensure_opening_deposit
from backend.increments import compute_tiered_buyers_premium
from backend.models import (
    AuditLog,
    Bid,
    Certificate,
    EscrowInvoice,
    Lot,
    Notification,
    RiskAlert,
    User,
)
from backend.observability import telemetry
from backend.rate_limit import get_client_ip
from backend.schemas import (
    AdminApproveRequest,
    AdminCreditReviewRequest,
    AdminLotLocationUpdate,
    AdminOverviewResponse,
    AdminRejectRequest,
    AdminScheduleRequest,
    AuditLogListResponse,
    AuditLogOut,
    AuditVerifyResponse,
    BuyersPremiumTierOut,
    EscrowInvoiceOut,
    FulfillmentUpdateRequest,
    LotAdminOut,
    RiskAlertOut,
    RiskReviewRequest,
)
from backend.security import require_roles
from backend.serializers import primary_image_url, serialize_lot_detail
from backend.simulator import simulator
from backend.totp import verify_totp_code
from backend.webhooks import schedule_webhook_event
from backend.ws_manager import ws_manager

router = APIRouter(prefix="/admin", tags=["admin"])
audit_root_router = APIRouter(prefix="/api/admin/audit", tags=["admin-audit"])


def _to_utc(dt):
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.get("/overview", response_model=AdminOverviewResponse)
async def admin_overview(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AdminOverviewResponse:
    live_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "live"))) or 0)
    upcoming_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "upcoming"))) or 0)
    closed_lots = int((await session.scalar(select(func.count(Lot.id)).where(Lot.status == "closed"))) or 0)
    pending_approvals = int(
        (await session.scalar(select(func.count(Lot.id)).where(Lot.status == "pending_review"))) or 0
    )
    total_bids = int((await session.scalar(select(func.count(Bid.id)))) or 0)
    active_bidders = int((await session.scalar(select(func.count(func.distinct(Bid.bidder_id))))) or 0)
    live_volume = int(
        (await session.scalar(select(func.coalesce(func.sum(Lot.current_price_cents), 0)).where(Lot.status == "live")))
        or 0
    )
    closed_volume = int(
        (
            await session.scalar(
                select(func.coalesce(func.sum(Lot.current_price_cents), 0)).where(
                    Lot.status == "closed",
                    Lot.reserve_met.is_(True),
                    Lot.winner_id.is_not(None),
                )
            )
        )
        or 0
    )
    active_total = live_lots + closed_lots
    met_count = int(
        (
            await session.scalar(
                select(func.count(Lot.id)).where(
                    Lot.status.in_(("live", "closed")),
                    Lot.reserve_met.is_(True),
                )
            )
        )
        or 0
    )
    ratio = round(met_count / active_total, 3) if active_total > 0 else 0.0

    return AdminOverviewResponse(
        live_lots=live_lots,
        upcoming_lots=upcoming_lots,
        closed_lots=closed_lots,
        pending_approvals=pending_approvals,
        total_bids=total_bids,
        active_bidders=active_bidders,
        live_volume_cents=live_volume,
        closed_volume_cents=closed_volume,
        reserve_met_ratio=ratio,
        server_now=utc_now(),
    )


@router.get("/lots", response_model=List[LotAdminOut])
async def admin_list_lots(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[LotAdminOut]:
    stmt = (
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .order_by(Lot.created_at.desc())
    )
    if status_filter and status_filter != "all":
        stmt = stmt.where(Lot.status == status_filter)
    lots = list((await session.scalars(stmt)).all())
    return [
        await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)
        for lot in lots
    ]


@router.post("/lots/{lot_id}/approve", response_model=LotAdminOut)
async def approve_lot(
    lot_id: str,
    payload: AdminApproveRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    if lot.status not in ("pending_review", "draft", "rejected", "approved"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lot in status '{}' cannot be approved.".format(lot.status),
        )

    now = utc_now()
    starts_at = _to_utc(payload.starts_at) or now
    ends_at = _to_utc(payload.ends_at)
    if ends_at is None or ends_at <= starts_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ends_at must be strictly after starts_at.",
        )

    lot.starts_at = starts_at
    lot.ends_at = ends_at
    lot.original_ends_at = ends_at
    lot.is_featured = payload.is_featured
    lot.rejection_reason = None
    lot.status = "live" if starts_at <= now < ends_at else "upcoming"
    lot.version += 1
    lot.updated_at = now

    notif = Notification(
        user_id=lot.consignor_id,
        lot_id=lot.id,
        type="lot_approved",
        title="Lot {} approved".format(lot.lot_number),
        body="Your lot '{}' has been approved and scheduled as '{}'.".format(lot.title, lot.status),
    )
    session.add(notif)
    await record_audit_log(
        session=session,
        action="lot.approved",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={
            "lot_number": lot.lot_number,
            "new_status": lot.status,
            "starts_at": starts_at.isoformat(),
            "ends_at": ends_at.isoformat(),
        },
    )
    await session.commit()

    await ws_manager.broadcast_catalog(
        "lot_started" if lot.status == "live" else "lot_scheduled",
        {"status": lot.status, "starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat()},
        lot_id=lot.id,
    )
    await ws_manager.send_user_event(
        lot.consignor_id,
        "lot_approved",
        {"title": notif.title, "body": notif.body, "lot_id": lot.id},
        lot_id=lot.id,
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.post("/lots/{lot_id}/reject", response_model=LotAdminOut)
async def reject_lot(
    lot_id: str,
    payload: AdminRejectRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")

    lot.status = "rejected"
    lot.rejection_reason = payload.rejection_reason.strip()
    lot.version += 1
    lot.updated_at = utc_now()

    session.add(
        Notification(
            user_id=lot.consignor_id,
            lot_id=lot.id,
            type="lot_rejected",
            title="Lot {} requires revision".format(lot.lot_number),
            body=lot.rejection_reason,
        )
    )
    await record_audit_log(
        session=session,
        action="lot.rejected",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"lot_number": lot.lot_number, "reason": lot.rejection_reason},
    )
    await session.commit()
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.patch("/lots/{lot_id}/schedule", response_model=LotAdminOut)
async def reschedule_lot(
    lot_id: str,
    payload: AdminScheduleRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    starts_at = _to_utc(payload.starts_at)
    ends_at = _to_utc(payload.ends_at)
    if ends_at is None or starts_at is None or ends_at <= starts_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ends_at must be strictly after starts_at.",
        )

    now = utc_now()
    lot.starts_at = starts_at
    lot.ends_at = ends_at
    if lot.status in ("upcoming", "live", "approved"):
        lot.status = "live" if starts_at <= now < ends_at else "upcoming"
    lot.version += 1
    lot.updated_at = now
    await record_audit_log(
        session=session,
        action="lot.rescheduled",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"starts_at": starts_at.isoformat(), "ends_at": ends_at.isoformat(), "status": lot.status},
    )
    await session.commit()

    await ws_manager.broadcast_lot(
        lot.id,
        "lot_extended",
        {"status": lot.status, "ends_at": ends_at.isoformat(), "extension_count": lot.extension_count},
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.patch("/lots/{lot_id}/location", response_model=LotAdminOut)
async def update_lot_location(
    lot_id: str,
    payload: AdminLotLocationUpdate,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> LotAdminOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")

    updates = payload.model_dump(exclude_unset=True)
    for field_name, val in updates.items():
        if val is not None:
            setattr(lot, field_name, val.strip() if isinstance(val, str) else val)

    lot.updated_at = utc_now()
    await record_audit_log(
        session=session,
        action="lot.location_updated",
        entity_type="lot",
        entity_id=lot.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata=updates,
    )
    await session.commit()

    await ws_manager.broadcast_catalog(
        "lot_location_updated",
        {
            "vault_region": lot.vault_region,
            "vault_location": lot.vault_location,
            "salon_wing": lot.salon_wing,
            "map_x": float(lot.map_x),
            "map_y": float(lot.map_y),
            "floor_x": float(lot.floor_x),
            "floor_y": float(lot.floor_y),
        },
        lot_id=lot.id,
    )
    return await serialize_lot_detail(session, lot, viewer=current_user, include_admin_fields=True)


@router.post("/lots/{lot_id}/force-close")
async def force_close_lot(
    lot_id: str,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    mfa_code: Optional[str] = Header(default=None, alias="X-MFA-Code"),
) -> dict:
    if current_user.totp_enabled and not verify_totp_code(current_user.totp_secret, mfa_code):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Step-up 6-digit MFA code (X-MFA-Code header) is required to force-close a lot.",
        )
    result = await close_lot(
        lot_id=lot_id,
        actor_id=current_user.id,
        reason="admin_force_close",
        ip_address=get_client_ip(request),
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Lot does not exist or is not currently live.",
        )
    return result


@router.get("/audit-logs", response_model=AuditLogListResponse)
async def list_audit_logs(
    action: Optional[str] = Query(default=None),
    entity_type: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=40, ge=1, le=200),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AuditLogListResponse:
    filters = []
    if action and action.strip():
        filters.append(AuditLog.action.like("%{}%".format(action.strip())))
    if entity_type and entity_type.strip():
        filters.append(AuditLog.entity_type == entity_type.strip())

    total = int((await session.scalar(select(func.count(AuditLog.id)).where(*filters))) or 0)
    rows = list(
        (
            await session.scalars(
                select(AuditLog)
                .options(selectinload(AuditLog.actor))
                .where(*filters)
                .order_by(AuditLog.chain_seq.desc(), AuditLog.created_at.desc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        ).all()
    )
    items: List[AuditLogOut] = []
    for log in rows:
        try:
            meta = json.loads(log.metadata_json or "{}")
        except Exception:
            meta = {}
        items.append(
            AuditLogOut(
                id=log.id,
                actor_id=log.actor_id,
                actor_email=log.actor.email if log.actor else "system",
                actor_handle=log.actor.paddle_handle if log.actor else "SYSTEM",
                action=log.action,
                entity_type=log.entity_type,
                entity_id=log.entity_id,
                ip_address=log.ip_address,
                metadata=meta,
                chain_seq=log.chain_seq,
                prev_hash=log.prev_hash,
                entry_hash=log.entry_hash,
                created_at=log.created_at,
            )
        )
    return AuditLogListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/audit/verify", response_model=AuditVerifyResponse)
async def verify_audit_chain_v1(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AuditVerifyResponse:
    result = await verify_audit_chain(session)
    return AuditVerifyResponse(**result)


@audit_root_router.get("/verify", response_model=AuditVerifyResponse)
async def verify_audit_chain_root(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> AuditVerifyResponse:
    result = await verify_audit_chain(session)
    return AuditVerifyResponse(**result)


@router.get("/risk-alerts", response_model=List[RiskAlertOut])
async def list_risk_alerts(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[RiskAlertOut]:
    stmt = select(RiskAlert).order_by(RiskAlert.created_at.desc()).limit(100)
    if status_filter and status_filter != "all":
        stmt = stmt.where(RiskAlert.status == status_filter)
    rows = list((await session.scalars(stmt)).all())
    lot_ids = {r.lot_id for r in rows}
    bidder_ids = {r.bidder_id for r in rows if r.bidder_id}
    lot_nums = {}
    if lot_ids:
        res = await session.execute(select(Lot.id, Lot.lot_number).where(Lot.id.in_(lot_ids)))
        lot_nums = {lid: ln for lid, ln in res.all()}
    handles = {}
    if bidder_ids:
        res = await session.execute(select(User.id, User.paddle_handle).where(User.id.in_(bidder_ids)))
        handles = {uid: ph for uid, ph in res.all()}

    out: List[RiskAlertOut] = []
    for r in rows:
        try:
            details = json.loads(r.details_json or "{}")
        except Exception:
            details = {}
        out.append(
            RiskAlertOut(
                id=r.id,
                lot_id=r.lot_id,
                lot_number=lot_nums.get(r.lot_id),
                bid_id=r.bid_id,
                bidder_handle=handles.get(r.bidder_id) if r.bidder_id else None,
                severity=r.severity,
                risk_score=r.risk_score,
                rule_code=r.rule_code,
                summary=r.summary,
                details=details,
                status=r.status,
                reviewed_at=r.reviewed_at,
                created_at=r.created_at,
            )
        )
    return out


@router.post("/risk-alerts/{alert_id}/review", response_model=RiskAlertOut)
async def review_risk_alert(
    alert_id: str,
    payload: RiskReviewRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> RiskAlertOut:
    alert = await session.scalar(select(RiskAlert).where(RiskAlert.id == alert_id))
    if alert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Risk alert not found.")
    action = payload.action.lower().strip()
    if action not in ("approve", "flag"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Action must be 'approve' or 'flag'.")
    alert.status = "approved" if action == "approve" else "flagged"
    alert.reviewed_by_id = current_user.id
    alert.reviewed_at = utc_now()
    await record_audit_log(
        session=session,
        action="risk_alert.{}".format(alert.status),
        entity_type="risk_alert",
        entity_id=alert.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"rule_code": alert.rule_code, "risk_score": alert.risk_score},
    )
    await session.commit()
    if alert.status == "flagged":
        schedule_webhook_event(
            "risk.flagged",
            {
                "alert_id": alert.id,
                "lot_id": alert.lot_id,
                "rule_code": alert.rule_code,
                "risk_score": alert.risk_score,
                "severity": alert.severity,
                "summary": alert.summary,
            },
        )
    lot_num = await session.scalar(select(Lot.lot_number).where(Lot.id == alert.lot_id))
    handle = (
        await session.scalar(select(User.paddle_handle).where(User.id == alert.bidder_id))
        if alert.bidder_id
        else None
    )
    try:
        details = json.loads(alert.details_json or "{}")
    except Exception:
        details = {}
    return RiskAlertOut(
        id=alert.id,
        lot_id=alert.lot_id,
        lot_number=lot_num,
        bid_id=alert.bid_id,
        bidder_handle=handle,
        severity=alert.severity,
        risk_score=alert.risk_score,
        rule_code=alert.rule_code,
        summary=alert.summary,
        details=details,
        status=alert.status,
        reviewed_at=alert.reviewed_at,
        created_at=alert.created_at,
    )


@router.get("/invoices", response_model=List[EscrowInvoiceOut])
async def admin_list_invoices(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[EscrowInvoiceOut]:
    rows = list(
        (
            await session.scalars(
                select(EscrowInvoice)
                .options(selectinload(EscrowInvoice.lot).selectinload(Lot.images))
                .order_by(EscrowInvoice.issued_at.desc())
            )
        ).all()
    )
    out: List[EscrowInvoiceOut] = []
    for inv in rows:
        _, breakdown = compute_tiered_buyers_premium(inv.hammer_price_cents)
        cert_hash = await session.scalar(select(Certificate.cert_hash).where(Certificate.lot_id == inv.lot_id))
        out.append(
            EscrowInvoiceOut(
                id=inv.id,
                invoice_number=inv.invoice_number,
                lot_id=inv.lot_id,
                lot_number=inv.lot.lot_number,
                lot_title=inv.lot.title,
                lot_image_url=primary_image_url(inv.lot),
                hammer_price_cents=inv.hammer_price_cents,
                buyers_premium_cents=inv.buyers_premium_cents,
                buyers_premium_breakdown=[BuyersPremiumTierOut(**t) for t in breakdown],
                insurance_shipping_cents=inv.insurance_shipping_cents,
                total_cents=inv.total_cents,
                wire_reference=inv.wire_reference,
                status=inv.status,
                fulfillment_stage=inv.fulfillment_stage,
                fulfillment_updated_at=inv.fulfillment_updated_at,
                fulfillment_notes=inv.fulfillment_notes,
                cert_hash=cert_hash,
                issued_at=inv.issued_at,
                paid_at=inv.paid_at,
            )
        )
    return out


@router.patch("/invoices/{invoice_id}/fulfillment", response_model=EscrowInvoiceOut)
async def update_invoice_fulfillment(
    invoice_id: str,
    payload: FulfillmentUpdateRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> EscrowInvoiceOut:
    inv = await session.scalar(
        select(EscrowInvoice)
        .options(selectinload(EscrowInvoice.lot).selectinload(Lot.images))
        .where(EscrowInvoice.id == invoice_id)
    )
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invoice not found.")
    inv.fulfillment_stage = payload.fulfillment_stage
    inv.fulfillment_updated_at = utc_now()
    if payload.fulfillment_notes.strip():
        inv.fulfillment_notes = payload.fulfillment_notes.strip()
    if payload.fulfillment_stage in ("escrow_funded", "vault_inspection", "delivered") and inv.status == "pending_escrow":
        inv.status = "paid_mock"
        inv.paid_at = inv.paid_at or utc_now()
    await record_audit_log(
        session=session,
        action="invoice.fulfillment_updated",
        entity_type="escrow_invoice",
        entity_id=inv.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"stage": inv.fulfillment_stage},
    )
    await session.commit()
    _, breakdown = compute_tiered_buyers_premium(inv.hammer_price_cents)
    cert_hash = await session.scalar(select(Certificate.cert_hash).where(Certificate.lot_id == inv.lot_id))
    return EscrowInvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
        lot_id=inv.lot_id,
        lot_number=inv.lot.lot_number,
        lot_title=inv.lot.title,
        lot_image_url=primary_image_url(inv.lot),
        hammer_price_cents=inv.hammer_price_cents,
        buyers_premium_cents=inv.buyers_premium_cents,
        buyers_premium_breakdown=[BuyersPremiumTierOut(**t) for t in breakdown],
        insurance_shipping_cents=inv.insurance_shipping_cents,
        total_cents=inv.total_cents,
        wire_reference=inv.wire_reference,
        status=inv.status,
        fulfillment_stage=inv.fulfillment_stage,
        fulfillment_updated_at=inv.fulfillment_updated_at,
        fulfillment_notes=inv.fulfillment_notes,
        cert_hash=cert_hash,
        issued_at=inv.issued_at,
        paid_at=inv.paid_at,
    )


@router.get("/credit-requests")
async def list_credit_requests(
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> List[dict]:
    users = list(
        (await session.scalars(select(User).where(User.credit_request_status == "pending"))).all()
    )
    return [
        {
            "user_id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "paddle_handle": u.paddle_handle,
            "current_limit_cents": int(u.credit_limit_cents),
            "requested_limit_cents": int(u.credit_request_cents or 0),
        }
        for u in users
    ]


@router.post("/credit-requests/{user_id}/review")
async def review_credit_request(
    user_id: str,
    payload: AdminCreditReviewRequest,
    request: Request,
    current_user: User = Depends(require_roles("admin")),
    session: AsyncSession = Depends(get_db),
) -> dict:
    target = await session.scalar(select(User).where(User.id == user_id))
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    action = payload.action.lower().strip()
    if action == "approve" and target.credit_request_cents and target.credit_request_cents > target.credit_limit_cents:
        delta = int(target.credit_request_cents) - int(target.credit_limit_cents)
        await ensure_opening_deposit(session, target)
        await append_ledger_entry(
            session,
            user_id=target.id,
            entry_type="credit_adjustment",
            direction="credit",
            amount_cents=delta,
            reference_code="CREDIT-{}".format(target.id[:8].upper()),
            description="Approved buying-power credit increase",
        )
        target.credit_limit_cents = int(target.credit_request_cents)
        target.credit_request_status = "approved"
    else:
        target.credit_request_status = "declined"
    await record_audit_log(
        session=session,
        action="wallet.credit_{}".format(target.credit_request_status),
        entity_type="user",
        entity_id=target.id,
        actor_id=current_user.id,
        ip_address=get_client_ip(request),
        metadata={"new_limit_cents": int(target.credit_limit_cents)},
    )
    await session.commit()
    return {
        "user_id": target.id,
        "status": target.credit_request_status,
        "credit_limit_cents": int(target.credit_limit_cents),
    }


@router.get("/telemetry")
async def get_admin_telemetry(
    current_user: User = Depends(require_roles("admin")),
) -> dict:
    return telemetry.snapshot(ws_manager.stats(), active_simulators=simulator.active_count())
