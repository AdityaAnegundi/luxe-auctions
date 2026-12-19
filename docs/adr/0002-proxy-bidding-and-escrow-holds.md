# ADR 0002: Atomic Proxy Auto-Bidding and Double-Entry Escrow Holds

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
Luxury salerooms rely on confidential maximum (proxy) bids alongside strict bidder solvency controls. Storing mutable `balance` columns risks silent drift when bids fail, tie, or outbid one another concurrently.

## Decision
1. **Immutable Double-Entry Ledger (`ledger_entries`):**
   - Every monetary movement appends an immutable row (`deposit`, `hold`, `release`, `settlement`, `buyers_premium`, `credit_adjustment`) with explicit `credit`/`debit` direction, strictly positive integer-cent `amount_cents`, and post-entry snapshots (`balance_after_cents`, `hold_total_after_cents`).
   - Available buying power is always derived from `SUM(credit) - SUM(debit)`; active held funds derive from `SUM(hold) - SUM(release)`.
2. **Same-Transaction 10% Hold / Release Invariant:**
   - Before accepting a challenger bid, buying power is verified (HTTP `402 Payment Required` on shortfall).
   - Inside the exact same atomic transaction that advances `lots.current_price_cents`, the displaced high bidder's net active hold is released (`release` credit) and the new leader's 10% hold is debited (`hold`).
   - When an existing proxy holder auto-defends a lower bid, only the incremental hold delta is debited—never bidding against oneself and never leaking the private proxy ceiling.
3. **Tie-Breaking & Marginal Buyer's Premium:**
   - Exact ties against an active proxy ceiling award the lead to the **earlier** proxy holder.
   - Buyer's premium uses exact marginal integer-cent brackets: **25%** up to $500k, **20%** from $500k–$2M, and **15%** above $2M.

## Consequences
- **Positive:** Mathematically auditable buying power (`sum(active_holds) == 10% of current high bid`), zero floating-point rounding drift, and instant refund of holds on outbid or unsold closeout.
- **Trade-off:** Adds indexed aggregate queries inside the bid transaction; mitigated by composite index `ix_ledger_user_lot (user_id, lot_id, entry_type)`.
