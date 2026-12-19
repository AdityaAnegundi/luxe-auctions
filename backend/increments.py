"""Tiered Sotheby's-style bid increments & buyer's premium schedule (integer cents only)."""

from typing import Any, Dict, List, Optional, Tuple

# (upper_bound_exclusive_cents, increment_cents)
INCREMENT_TIERS_CENTS: List[Tuple[int, int]] = [
    (100_000, 5_000),          # Under $1,000 -> $50
    (500_000, 10_000),         # $1,000 - $4,999.99 -> $100
    (1_000_000, 25_000),       # $5,000 - $9,999.99 -> $250
    (2_500_000, 50_000),       # $10,000 - $24,999.99 -> $500
    (10_000_000, 100_000),     # $25,000 - $99,999.99 -> $1,000
    (25_000_000, 250_000),     # $100,000 - $249,999.99 -> $2,500
    (100_000_000, 500_000),    # $250,000 - $999,999.99 -> $5,000
    (500_000_000, 2_500_000),  # $1,000,000 - $4,999,999.99 -> $25,000
]
TOP_TIER_INCREMENT_CENTS: int = 5_000_000  # $5,000,000+ -> $50,000

# Tiered buyer's premium schedule (marginal brackets in integer cents & bps):
# - 25% up to $500,000
# - 20% from $500,000 to $2,000,000
# - 15% above $2,000,000
BUYERS_PREMIUM_BRACKETS: List[Tuple[Optional[int], int, str]] = [
    (50_000_000, 2500, "Up to $500,000"),
    (200_000_000, 2000, "$500,000 – $2,000,000"),
    (None, 1500, "Above $2,000,000"),
]

BID_HOLD_BPS: int = 1000  # 10% refundable hold on active high bid
DEFAULT_VERIFIED_BUYING_POWER_CENTS: int = 250_000_000  # $2,500,000
MAX_ALLOWED_BID_CENTS: int = 100_000_000_000  # $1,000,000,000 safety ceiling


def get_increment_cents(current_price_cents: int) -> int:
    """Return the minimum bid increment for a given current lot price in cents."""
    if current_price_cents < 0:
        raise ValueError("Price cannot be negative.")
    for upper_bound, increment in INCREMENT_TIERS_CENTS:
        if current_price_cents < upper_bound:
            return increment
    return TOP_TIER_INCREMENT_CENTS


def compute_min_next_bid_cents(
    starting_price_cents: int,
    current_price_cents: int,
    bid_count: int,
) -> int:
    """Return the minimum legal next bid in cents.

    If no bids have been placed yet, the opening bid equals starting_price_cents.
    """
    if bid_count == 0 or current_price_cents == 0:
        return starting_price_cents
    return current_price_cents + get_increment_cents(current_price_cents)


def compute_tiered_buyers_premium(hammer_price_cents: int) -> Tuple[int, List[Dict[str, Any]]]:
    """Compute marginal tiered buyer's premium (25% / 20% / 15%) in integer cents."""
    if hammer_price_cents <= 0:
        return 0, []
    total_premium = 0
    breakdown: List[Dict[str, Any]] = []
    lower = 0
    for upper, bps, label in BUYERS_PREMIUM_BRACKETS:
        if hammer_price_cents <= lower:
            break
        slice_top = hammer_price_cents if upper is None else min(hammer_price_cents, upper)
        slice_amount = slice_top - lower
        slice_fee = (slice_amount * bps + 5_000) // 10_000
        total_premium += slice_fee
        breakdown.append(
            {
                "label": label,
                "rate_bps": bps,
                "taxable_cents": slice_amount,
                "fee_cents": slice_fee,
            }
        )
        if upper is None:
            break
        lower = upper
    return total_premium, breakdown


def compute_buyers_premium_cents(hammer_price_cents: int, bps: Optional[int] = None) -> int:
    """Compute buyer's premium in integer cents.

    Uses the marginal tiered schedule (25% / 20% / 15%) when bps is None,
    or a flat rate in basis points when explicitly provided.
    """
    if bps is None:
        total, _ = compute_tiered_buyers_premium(hammer_price_cents)
        return total
    return (hammer_price_cents * bps + 5_000) // 10_000


def compute_bid_hold_cents(bid_amount_cents: int, hold_bps: int = BID_HOLD_BPS) -> int:
    """Compute refundable buying-power hold (default 10%) in integer cents."""
    if bid_amount_cents <= 0:
        return 0
    return (bid_amount_cents * hold_bps + 5_000) // 10_000


def format_usd_cents(amount_cents: int) -> str:
    """Format integer cents cleanly as USD (e.g. $125,000)."""
    dollars, cents = divmod(abs(amount_cents), 100)
    sign = "-" if amount_cents < 0 else ""
    if cents == 0:
        return "{}${:,}".format(sign, dollars)
    return "{}${:,}.{:02d}".format(sign, dollars, cents)
