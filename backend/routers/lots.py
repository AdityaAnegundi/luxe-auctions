"""Catalog, lot detail, live bidding, bid history, and watchlist router."""

import math
from typing import List, Optional, Set

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auction_engine import AuctionError, place_bid
from backend.config import get_settings
from backend.database import get_db, utc_now
from backend.models import Bid, Lot, User, WatchlistItem
from backend.rate_limit import enforce_rate_limit, get_client_ip
from backend.schemas import (
    BidListResponse,
    CatalogListResponse,
    LotDetailOut,
    LotSummaryOut,
    PlaceBidRequest,
    PlaceBidResponse,
    ValuationReportOut,
    WatchlistToggleResponse,
)
from backend.security import get_current_user, get_optional_user
from backend.serializers import (
    fetch_user_handles,
    fetch_watched_lot_ids,
    serialize_bid_out,
    serialize_lot_detail,
    serialize_lot_summary,
)
from backend.totp import verify_totp_code
from backend.valuation_engine import compute_lot_valuation

router = APIRouter(prefix="/lots", tags=["lots"])

PUBLIC_STATUSES = ("upcoming", "live", "closed", "passed", "sold")


@router.get("", response_model=CatalogListResponse)
async def list_lots(
    q: Optional[str] = Query(default=None, max_length=120),
    category: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None, alias="status"),
    region: Optional[str] = Query(default=None, max_length=64),
    wing: Optional[str] = Query(default=None, max_length=64),
    min_price_cents: Optional[int] = Query(default=None, ge=0),
    max_price_cents: Optional[int] = Query(default=None, ge=0),
    featured: Optional[bool] = Query(default=None),
    sort: str = Query(default="ending_soonest"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=60),
    viewer: Optional[User] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db),
) -> CatalogListResponse:
    filters = [Lot.status.in_(PUBLIC_STATUSES)]

    if category and category.lower() != "all":
        filters.append(Lot.category == category.lower().strip())

    if region and region.lower() != "all":
        filters.append(func.lower(Lot.vault_region) == region.lower().strip())

    if wing and wing.lower() != "all":
        filters.append(func.lower(Lot.salon_wing) == wing.lower().strip())

    if status_filter and status_filter.lower() != "all":
        norm_status = status_filter.lower().strip()
        if norm_status not in PUBLIC_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status filter. Use live, upcoming, closed, passed, or sold.",
            )
        filters.append(Lot.status == norm_status)

    effective_price = func.coalesce(
        func.nullif(Lot.current_price_cents, 0),
        Lot.starting_price_cents,
    )
    if min_price_cents is not None:
        filters.append(effective_price >= min_price_cents)
    if max_price_cents is not None:
        filters.append(effective_price <= max_price_cents)
    if featured is not None:
        filters.append(Lot.is_featured.is_(featured))

    if q and q.strip():
        pattern = "%{}%".format(q.strip().lower())
        filters.append(
            or_(
                func.lower(Lot.title).like(pattern),
                func.lower(Lot.subtitle).like(pattern),
                func.lower(Lot.maker).like(pattern),
                func.lower(Lot.lot_number).like(pattern),
                func.lower(Lot.description).like(pattern),
            )
        )

    total = int((await session.scalar(select(func.count(Lot.id)).where(*filters))) or 0)

    sort_key = sort.lower().strip()
    if sort_key == "highest_bid":
        order_clauses = (effective_price.desc(), Lot.bid_count.desc())
    elif sort_key == "lowest_bid":
        order_clauses = (effective_price.asc(), Lot.ends_at.asc())
    elif sort_key == "newest":
        order_clauses = (Lot.created_at.desc(),)
    elif sort_key == "most_bids":
        order_clauses = (Lot.bid_count.desc(), effective_price.desc())
    else:
        # ending_soonest: live lots first (soonest closing), then upcoming, then closed
        order_clauses = (
            func.coalesce(Lot.ends_at, Lot.created_at).asc(),
            Lot.lot_number.asc(),
        )

    stmt = (
        select(Lot)
        .options(selectinload(Lot.images))
        .where(*filters)
        .order_by(*order_clauses)
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    lots = list((await session.scalars(stmt)).all())

    leader_ids: Set[str] = {lot.high_bidder_id for lot in lots if lot.high_bidder_id}
    handles = await fetch_user_handles(session, leader_ids)
    watched_ids = await fetch_watched_lot_ids(
        session, viewer.id if viewer else None, [lot.id for lot in lots]
    )

    items: List[LotSummaryOut] = [
        serialize_lot_summary(
            lot,
            high_bidder_handle=handles.get(lot.high_bidder_id) if lot.high_bidder_id else None,
            watched_ids=watched_ids,
            viewer_id=viewer.id if viewer else None,
        )
        for lot in lots
    ]
    pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    return CatalogListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        pages=pages,
        server_now=utc_now(),
    )


@router.get("/{lot_id}", response_model=LotDetailOut)
async def get_lot_detail(
    lot_id: str,
    viewer: Optional[User] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db),
) -> LotDetailOut:
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.images), selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")

    if lot.status not in PUBLIC_STATUSES:
        can_view = viewer is not None and (viewer.role == "admin" or viewer.id == lot.consignor_id)
        if not can_view:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")

    return await serialize_lot_detail(session, lot, viewer=viewer, include_admin_fields=False)


@router.get("/{lot_id}/bids", response_model=BidListResponse)
async def list_lot_bids(
    lot_id: str,
    after_seq: Optional[int] = Query(default=None, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    viewer: Optional[User] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db),
) -> BidListResponse:
    exists = await session.scalar(select(Lot.id).where(Lot.id == lot_id))
    if exists is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")

    filters = [Bid.lot_id == lot_id]
    if after_seq is not None:
        filters.append(Bid.sequence_no > after_seq)

    total = int((await session.scalar(select(func.count(Bid.id)).where(Bid.lot_id == lot_id))) or 0)
    rows = list(
        (
            await session.scalars(
                select(Bid).where(*filters).order_by(Bid.sequence_no.desc()).limit(limit)
            )
        ).all()
    )
    handles = await fetch_user_handles(session, {b.bidder_id for b in rows})
    viewer_id = viewer.id if viewer else None
    return BidListResponse(
        items=[serialize_bid_out(b, handles.get(b.bidder_id, "Paddle #----"), viewer_id) for b in rows],
        total=total,
        server_now=utc_now(),
    )


@router.post("/{lot_id}/bids", response_model=PlaceBidResponse, status_code=status.HTTP_201_CREATED)
async def submit_bid(
    lot_id: str,
    payload: PlaceBidRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    mfa_code: Optional[str] = Header(default=None, alias="X-MFA-Code"),
):
    settings = get_settings()
    await enforce_rate_limit(
        request,
        scope="place_bid",
        limit=settings.bid_rate_limit_per_minute,
        user_id=current_user.id,
    )
    # Step-up MFA check for high-value bids (>= $1,000,000) when user has TOTP enabled
    if current_user.totp_enabled and payload.amount_cents >= 100_000_000:
        if not verify_totp_code(current_user.totp_secret, mfa_code):
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={
                    "code": "mfa_step_up_required",
                    "detail": "Step-up 6-digit MFA code (X-MFA-Code header) is required for bids of $1,000,000 or more.",
                },
            )
    req_key = (idempotency_key or payload.client_request_id or "").strip() or None

    try:
        result = await place_bid(
            lot_id=lot_id,
            bidder_id=current_user.id,
            amount_cents=payload.amount_cents,
            is_proxy=payload.is_proxy,
            client_request_id=req_key,
            ip_address=get_client_ip(request),
        )
    except AuctionError as exc:
        body = {"code": exc.code, "detail": exc.detail}
        body.update(exc.extra)
        return JSONResponse(status_code=exc.status_code, content=body)

    return PlaceBidResponse(
        outcome=result.outcome,
        message=result.message,
        idempotent_replay=result.idempotent_replay,
        bid=result.primary_bid,
        current_price_cents=result.current_price_cents,
        min_next_bid_cents=result.min_next_bid_cents,
        high_bidder_handle=result.high_bidder_handle,
        you_are_leading=bool(result.high_bidder_id == current_user.id),
        bid_count=result.bid_count,
        reserve_status=result.reserve_status,
        my_proxy_max_cents=result.my_proxy_max_cents,
        ends_at=result.ends_at,
        extended=result.extended,
        extension_count=result.extension_count,
        server_now=result.server_now,
    )


@router.post("/{lot_id}/watchlist", response_model=WatchlistToggleResponse)
async def toggle_watchlist(
    lot_id: str,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
) -> WatchlistToggleResponse:
    lot_exists = await session.scalar(select(Lot.id).where(Lot.id == lot_id, Lot.status.in_(PUBLIC_STATUSES)))
    if lot_exists is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")

    existing = await session.scalar(
        select(WatchlistItem).where(
            WatchlistItem.user_id == current_user.id,
            WatchlistItem.lot_id == lot_id,
        )
    )
    if existing is not None:
        await session.delete(existing)
        await session.commit()
        return WatchlistToggleResponse(lot_id=lot_id, is_watched=False)

    session.add(WatchlistItem(user_id=current_user.id, lot_id=lot_id))
    await session.commit()
    return WatchlistToggleResponse(lot_id=lot_id, is_watched=True)


@router.get("/{lot_id}/valuation", response_model=ValuationReportOut)
async def get_lot_valuation(
    lot_id: str,
    viewer: Optional[User] = Depends(get_optional_user),
    session: AsyncSession = Depends(get_db),
) -> ValuationReportOut:
    lot = await session.scalar(select(Lot).where(Lot.id == lot_id))
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")
    is_public = lot.status in PUBLIC_STATUSES
    is_privileged = viewer is not None and (viewer.role == "admin" or viewer.id == lot.consignor_id)
    if not is_public and not is_privileged:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Auction lot not found.")
    report = await compute_lot_valuation(session, lot_id)
    return ValuationReportOut(**report)
