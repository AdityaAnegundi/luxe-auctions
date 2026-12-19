"""Unit tests for tiered bid increment rules and monetary formatting."""

import pytest

from backend.increments import (
    compute_buyers_premium_cents,
    compute_min_next_bid_cents,
    format_usd_cents,
    get_increment_cents,
)


@pytest.mark.parametrize(
    "price_cents,expected_inc",
    [
        (0, 5_000),
        (99_999, 5_000),
        (100_000, 10_000),
        (499_999, 10_000),
        (500_000, 25_000),
        (1_000_000, 50_000),
        (2_500_000, 100_000),
        (10_000_000, 250_000),
        (25_000_000, 500_000),
        (100_000_000, 2_500_000),
        (500_000_000, 5_000_000),
        (1_200_000_000, 5_000_000),
    ],
)
def test_tiered_increment_boundaries(price_cents, expected_inc):
    assert get_increment_cents(price_cents) == expected_inc


def test_negative_price_rejected():
    with pytest.raises(ValueError):
        get_increment_cents(-1)


def test_opening_bid_equals_starting_price():
    assert compute_min_next_bid_cents(1_000_000, 0, 0) == 1_000_000
    assert compute_min_next_bid_cents(1_000_000, 1_000_000, 1) == 1_050_000


def test_buyers_premium_and_formatting():
    assert compute_buyers_premium_cents(10_000_000, 2000) == 2_000_000
    assert compute_buyers_premium_cents(15_750_000, 2000) == 3_150_000
    assert format_usd_cents(15_750_000) == "$157,500"
    assert format_usd_cents(12_345) == "$123.45"
