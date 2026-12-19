"""Shared ORM-to-schema serialization helpers."""

import json
from typing import Dict, List, Optional, Set

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auction_engine import reserve_status_label
from backend.config import get_settings
from backend.database import utc_now
from backend.increments import compute_min_next_bid_cents
from backend.models import Bid, Certificate, Lot, ProxyBid, User, WatchlistItem
from backend.schemas import (
    BidOut,
    LotAdminOut,
    LotDetailOut,
    LotImageOut,
    LotSummaryOut,
    ProvenanceEventOut,
    SpatialAnnotation,
)


def parse_json_dict(raw: Optional[str]) -> Dict:
    if not raw:
        return {}
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def parse_annotations(raw: Optional[str]) -> List[SpatialAnnotation]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, list):
            return []
        result: List[SpatialAnnotation] = []
        for item in parsed:
            if isinstance(item, dict):
                result.append(SpatialAnnotation(**item))
        return result
    except Exception:
        return []


def primary_image_url(lot: Lot) -> Optional[str]:
    if not lot.images:
        return None
    for img in lot.images:
        if img.is_primary:
            return img.url
    return lot.images[0].url


def serialize_bid_out(bid: Bid, bidder_handle: str, viewer_id: Optional[str] = None) -> BidOut:
    return BidOut(
        id=bid.id,
        lot_id=bid.lot_id,
        sequence_no=bid.sequence_no,
        amount_cents=bid.amount_cents,
        bidder_handle=bidder_handle,
        status=bid.status,
        is_auto=bid.is_auto,
        triggered_soft_close=bid.triggered_soft_close,
        is_mine=viewer_id is not None and bid.bidder_id == viewer_id,
        created_at=bid.created_at,
    )


async def fetch_watched_lot_ids(
    session: AsyncSession, user_id: Optional[str], lot_ids: List[str]
) -> Set[str]:
    if not user_id or not lot_ids:
        return set()
    rows = await session.scalars(
        select(WatchlistItem.lot_id).where(
            WatchlistItem.user_id == user_id,
            WatchlistItem.lot_id.in_(lot_ids),
        )
    )
    return set(rows.all())


async def fetch_user_handles(session: AsyncSession, user_ids: Set[str]) -> Dict[str, str]:
    clean_ids = [uid for uid in user_ids if uid]
    if not clean_ids:
        return {}
    rows = await session.execute(
        select(User.id, User.paddle_handle).where(User.id.in_(clean_ids))
    )
    return {uid: handle for uid, handle in rows.all()}


def serialize_lot_summary(
    lot: Lot,
    high_bidder_handle: Optional[str] = None,
    watched_ids: Optional[Set[str]] = None,
    viewer_id: Optional[str] = None,
) -> LotSummaryOut:
    min_next = compute_min_next_bid_cents(
        lot.starting_price_cents, lot.current_price_cents, lot.bid_count
    )
    return LotSummaryOut(
        id=lot.id,
        lot_number=lot.lot_number,
        title=lot.title,
        subtitle=lot.subtitle,
        maker=lot.maker,
        year_label=lot.year_label,
        category=lot.category,
        status=lot.status,
        condition_grade=lot.condition_grade,
        estimate_low_cents=lot.estimate_low_cents,
        estimate_high_cents=lot.estimate_high_cents,
        starting_price_cents=lot.starting_price_cents,
        current_price_cents=lot.current_price_cents,
        min_next_bid_cents=min_next,
        bid_count=lot.bid_count,
        reserve_status=reserve_status_label(lot),
        high_bidder_handle=high_bidder_handle,
        primary_image_url=primary_image_url(lot),
        model_variant=lot.model_variant,
        model_url=lot.model_url,
        vault_region=lot.vault_region,
        vault_location=lot.vault_location,
        salon_wing=lot.salon_wing,
        map_x=float(lot.map_x),
        map_y=float(lot.map_y),
        floor_x=float(lot.floor_x),
        floor_y=float(lot.floor_y),
        starts_at=lot.starts_at,
        ends_at=lot.ends_at,
        extension_count=lot.extension_count,
        is_featured=lot.is_featured,
        is_watched=bool(watched_ids and lot.id in watched_ids),
        you_are_leading=bool(viewer_id and lot.high_bidder_id == viewer_id),
    )


async def serialize_lot_detail(
    session: AsyncSession,
    lot: Lot,
    viewer: Optional[User] = None,
    include_admin_fields: bool = False,
) -> LotDetailOut:
    settings = get_settings()
    viewer_id = viewer.id if viewer else None

    handle_ids: Set[str] = {lot.consignor_id}
    if lot.high_bidder_id:
        handle_ids.add(lot.high_bidder_id)
    if lot.winner_id:
        handle_ids.add(lot.winner_id)

    recent_bid_rows = list(
        (
            await session.scalars(
                select(Bid)
                .where(Bid.lot_id == lot.id)
                .order_by(Bid.sequence_no.desc())
                .limit(50)
            )
        ).all()
    )
    for b in recent_bid_rows:
        handle_ids.add(b.bidder_id)

    handles = await fetch_user_handles(session, handle_ids)
    watched_ids = await fetch_watched_lot_ids(session, viewer_id, [lot.id])

    my_proxy_max: Optional[int] = None
    if viewer_id:
        my_proxy_max = await session.scalar(
            select(ProxyBid.max_amount_cents).where(
                ProxyBid.lot_id == lot.id,
                ProxyBid.bidder_id == viewer_id,
                ProxyBid.is_active.is_(True),
            )
        )

    cert_hash = await session.scalar(select(Certificate.cert_hash).where(Certificate.lot_id == lot.id))
    min_next = compute_min_next_bid_cents(
        lot.starting_price_cents, lot.current_price_cents, lot.bid_count
    )

    common = dict(
        id=lot.id,
        lot_number=lot.lot_number,
        title=lot.title,
        subtitle=lot.subtitle,
        maker=lot.maker,
        year_label=lot.year_label,
        category=lot.category,
        status=lot.status,
        condition_grade=lot.condition_grade,
        estimate_low_cents=lot.estimate_low_cents,
        estimate_high_cents=lot.estimate_high_cents,
        starting_price_cents=lot.starting_price_cents,
        current_price_cents=lot.current_price_cents,
        min_next_bid_cents=min_next,
        bid_count=lot.bid_count,
        reserve_status=reserve_status_label(lot),
        high_bidder_handle=handles.get(lot.high_bidder_id) if lot.high_bidder_id else None,
        primary_image_url=primary_image_url(lot),
        model_variant=lot.model_variant,
        model_url=lot.model_url,
        vault_region=lot.vault_region,
        vault_location=lot.vault_location,
        salon_wing=lot.salon_wing,
        map_x=float(lot.map_x),
        map_y=float(lot.map_y),
        floor_x=float(lot.floor_x),
        floor_y=float(lot.floor_y),
        starts_at=lot.starts_at,
        ends_at=lot.ends_at,
        extension_count=lot.extension_count,
        is_featured=lot.is_featured,
        is_watched=lot.id in watched_ids,
        you_are_leading=bool(viewer_id and lot.high_bidder_id == viewer_id),
        description=lot.description,
        authenticity_cert=lot.authenticity_cert,
        inspector_name=lot.inspector_name,
        condition_notes=lot.condition_notes,
        consignor_handle=handles.get(lot.consignor_id, "Private Consignor"),
        is_own_lot=bool(viewer_id and lot.consignor_id == viewer_id),
        original_ends_at=lot.original_ends_at,
        closed_at=lot.closed_at,
        winner_handle=handles.get(lot.winner_id) if lot.winner_id else None,
        you_won=bool(viewer_id and lot.winner_id == viewer_id),
        buyers_premium_bps=settings.buyers_premium_bps,
        my_proxy_max_cents=my_proxy_max,
        cert_hash=cert_hash,
        model_palette=parse_json_dict(lot.model_palette_json),
        annotations=parse_annotations(lot.annotations_json),
        images=[LotImageOut.model_validate(img) for img in lot.images],
        provenance_events=[ProvenanceEventOut.model_validate(ev) for ev in lot.provenance_events],
        recent_bids=[
            serialize_bid_out(b, handles.get(b.bidder_id, "Paddle #----"), viewer_id)
            for b in recent_bid_rows
        ],
        server_now=utc_now(),
    )

    if include_admin_fields:
        consignor_email = await session.scalar(
            select(User.email).where(User.id == lot.consignor_id)
        )
        return LotAdminOut(
            **common,
            reserve_price_cents=lot.reserve_price_cents,
            consignor_email=consignor_email,
            rejection_reason=lot.rejection_reason,
        )
    return LotDetailOut(**common)
