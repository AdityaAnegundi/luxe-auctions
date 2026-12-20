"""Deterministic explainable valuation and historical comparable-sales engine."""

import math
import re
import statistics
from typing import Any, Dict, List

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.models import ComparableSale, Lot

_CATEGORY_CANONICAL: Dict[str, str] = {
    "watches": "watches",
    "cars": "collector_cars",
    "collector_cars": "collector_cars",
    "art": "fine_art",
    "fine_art": "fine_art",
    "jewelry": "jewelry",
}

_CATEGORY_ALIASES: Dict[str, List[str]] = {
    "watches": ["watches"],
    "collector_cars": ["collector_cars", "cars"],
    "fine_art": ["fine_art", "art"],
    "jewelry": ["jewelry"],
}

_STOPWORDS = {"the", "and", "for", "with", "circa", "lot", "ref", "edition", "series"}


def canonicalize_comp_category(category: str) -> str:
    return _CATEGORY_CANONICAL.get(category.strip().lower(), category.strip().lower())


def _tokenize(text: str) -> set:
    tokens = set(re.findall(r"[a-z0-9]{3,}", (text or "").lower()))
    return {t for t in tokens if t not in _STOPWORDS}


def _score_comparable(lot: Lot, comp: ComparableSale, lot_mid_est: int) -> float:
    lot_tokens = _tokenize("{} {} {}".format(lot.title, lot.maker, lot.authenticity_cert))
    comp_tokens = _tokenize("{} {} {}".format(comp.title, comp.reference_code, comp.house_name))
    overlap = len(lot_tokens & comp_tokens)
    keyword_score = min(35.0, overlap * 12.0)

    ratio = max(comp.hammer_price_cents, 1) / max(lot_mid_est, 1)
    log_dist = abs(math.log10(ratio))
    price_score = 45.0 / (1.0 + log_dist * 1.8)

    recency_bonus = max(0.0, min(14.0, (comp.sale_year - 2018) * 1.75))
    tier_bonus = {"royal": 6.0, "museum": 5.0, "estate": 3.5, "private": 2.5}.get(
        (comp.provenance_tier or "").lower(), 2.0
    )
    return round(min(99.5, keyword_score + price_score + recency_bonus + tier_bonus), 1)


async def compute_lot_valuation(session: AsyncSession, lot_id: str) -> Dict[str, Any]:
    """Compute an explainable valuation range, itemized factor drivers, and matched comps."""
    lot = await session.scalar(
        select(Lot)
        .options(selectinload(Lot.provenance_events))
        .where(Lot.id == lot_id)
    )
    if lot is None:
        raise ValueError("Lot not found")

    canonical_cat = canonicalize_comp_category(lot.category)
    candidates = _CATEGORY_ALIASES.get(canonical_cat, [canonical_cat, lot.category])
    all_comps = list(
        (
            await session.scalars(
                select(ComparableSale).where(ComparableSale.category.in_(candidates))
            )
        ).all()
    )

    lot_mid_est = max(1, (int(lot.estimate_low_cents) + int(lot.estimate_high_cents)) // 2)
    scored: List[tuple] = []
    for comp in all_comps:
        rel = _score_comparable(lot, comp, lot_mid_est)
        scored.append((rel, comp))
    scored.sort(key=lambda item: (-item[0], -item[1].sale_year, item[1].id))
    top_scored = scored[:5]

    if top_scored:
        comp_prices = [int(c.hammer_price_cents) for _, c in top_scored]
        comp_median_cents = int(statistics.median(comp_prices))
    else:
        comp_median_cents = lot_mid_est

    # Condition grade driver
    cond_lower = (lot.condition_grade or "").lower()
    if any(k in cond_lower for k in ("museum", "concours", "unworn", "type iia", "mint")):
        cond_pct = 6.0
        cond_reason = "Top-decile condition tier ({}) outperforms category average.".format(
            lot.condition_grade
        )
    elif any(k in cond_lower for k in ("unsold", "restored", "fair", "below")):
        cond_pct = -3.5
        cond_reason = "Secondary/restoration grading ({}) trims aggressive top-end bids.".format(
            lot.condition_grade
        )
    else:
        cond_pct = 2.0
        cond_reason = "Well-preserved collector condition ({}).".format(lot.condition_grade)

    # Provenance & certification driver
    prov_count = len(lot.provenance_events or [])
    has_cert = bool((lot.authenticity_cert or "").strip())
    if prov_count >= 3 and has_cert:
        prov_pct = 5.0
        prov_reason = "{} documented chain events + archival/lab dossier ({}).".format(
            prov_count, lot.authenticity_cert
        )
    elif prov_count >= 2 or has_cert:
        prov_pct = 2.5
        prov_reason = "Verified dossier ({}) with {} provenance milestone(s).".format(
            lot.authenticity_cert or "house file", prov_count
        )
    else:
        prov_pct = -1.5
        prov_reason = "Limited historical trail narrows institutional bidder conviction."

    # Live saleroom momentum & bid discovery driver
    bid_count = int(lot.bid_count or 0)
    current_price = int(lot.current_price_cents or 0)
    if lot.status == "passed":
        momentum_pct = -4.5
        momentum_reason = "Lot passed below reserve in live saleroom; priced for private treaty clearance."
    elif bid_count >= 6 or (current_price > 0 and current_price >= int(lot.estimate_high_cents)):
        momentum_pct = 8.0
        momentum_reason = "Sustained {} bids testing/clearing top catalogue estimate.".format(bid_count)
    elif bid_count >= 3:
        momentum_pct = 4.5
        momentum_reason = "Healthy multi-paddle price discovery ({} bids recorded).".format(bid_count)
    elif bid_count >= 1:
        momentum_pct = 1.5
        momentum_reason = "Initial opening demand established ({} bid).".format(bid_count)
    else:
        momentum_pct = 0.0
        momentum_reason = "Awaiting opening paddle participation; benchmarked purely on historical comps."

    # Reserve coverage & trophy scarcity driver
    if lot.reserve_met and lot.reserve_price_cents is not None:
        reserve_pct = 3.0
        reserve_reason = "Confidential reserve surpassed; cleared to sell removes execution uncertainty."
    elif lot.reserve_price_cents is None:
        reserve_pct = 2.0
        reserve_reason = "Offered without reserve, broadening competitive opening participation."
    else:
        reserve_pct = -2.0
        reserve_reason = "Reserve threshold not yet cleared relative to benchmark median."

    # Featured flagship trophy bonus
    scarcity_pct = 2.5 if lot.is_featured else 0.5
    scarcity_reason = (
        "Flagship catalogue placement draws sovereign & museum acquisition desks."
        if lot.is_featured
        else "Standard collector depth within {} salon wing.".format(lot.salon_wing)
    )

    # Blend anchor smoothly when comp variance is wide so expected_mid respects lot tier
    anchor_cents = int(round(comp_median_cents * 0.72 + lot_mid_est * 0.28))

    raw_factors = [
        ("Condition & Surface", cond_pct, cond_reason),
        ("Provenance & Certificate", prov_pct, prov_reason),
        ("Saleroom Bid Velocity", momentum_pct, momentum_reason),
        ("Reserve Clearing Status", reserve_pct, reserve_reason),
        ("Category Scarcity & Tier", scarcity_pct, scarcity_reason),
    ]

    factors_out: List[Dict[str, Any]] = []
    delta_total = 0
    for label, pct, rationale in raw_factors:
        impact_cents = int(round(anchor_cents * (pct / 100.0)))
        delta_total += impact_cents
        factors_out.append(
            {
                "label": label,
                "impact_pct": round(pct, 1),
                "impact_cents": impact_cents,
                "rationale": rationale,
            }
        )

    expected_mid = max(100, anchor_cents + delta_total)

    confidence = 68
    if len(top_scored) >= 4:
        confidence += 11
    elif len(top_scored) >= 2:
        confidence += 6
    if has_cert:
        confidence += 6
    confidence += min(6, prov_count * 2)
    confidence += min(6, bid_count * 2)
    if lot.status == "passed":
        confidence -= 5
    confidence_score = max(55, min(97, int(confidence)))

    band_ratio = max(0.05, (104 - confidence_score) * 0.0042)
    expected_low = max(100, int(round(expected_mid * (1.0 - band_ratio))))
    expected_high = max(expected_low + 100, int(round(expected_mid * (1.0 + band_ratio))))

    comps_out = [
        {
            "id": comp.id,
            "category": comp.category,
            "title": comp.title,
            "house_name": comp.house_name,
            "sale_year": comp.sale_year,
            "hammer_price_cents": int(comp.hammer_price_cents),
            "condition_grade": comp.condition_grade,
            "provenance_tier": comp.provenance_tier,
            "reference_code": comp.reference_code,
            "relevance_score": rel,
        }
        for rel, comp in top_scored
    ]

    return {
        "lot_id": lot.id,
        "lot_number": lot.lot_number,
        "category": canonical_cat,
        "comp_median_cents": comp_median_cents,
        "expected_low_cents": expected_low,
        "expected_mid_cents": expected_mid,
        "expected_high_cents": expected_high,
        "confidence_score": confidence_score,
        "factors": factors_out,
        "comparables": comps_out,
    }
