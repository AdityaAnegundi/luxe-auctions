# ADR 0001: Dual-Database Concurrency Locking Strategy

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
A luxury auction house cannot tolerate duplicate winning bids, lost updates, out-of-order bid sequences, or double-spent escrow holds during closing-second bidding bursts. At the same time, local evaluation and portfolio demos need zero-infrastructure startup (SQLite), while production deployments run PostgreSQL 16.

## Decision
We enforce **dual-layer serialization** inside `backend/auction_engine.py`:

1. **Pessimistic write acquisition per dialect:**
   - **SQLite:** `PRAGMA journal_mode=WAL`, `PRAGMA busy_timeout=10000`, `PRAGMA foreign_keys=ON`, and explicit `BEGIN IMMEDIATE` via a `ContextVar` before reading the target `Lot` row. This prevents deferred-transaction read-to-write upgrade deadlocks.
   - **PostgreSQL:** `SELECT ... FROM lots WHERE id = :id FOR UPDATE` acquires a row-level exclusive lock on the target lot without blocking concurrent bidding on other lots.
2. **Optimistic Compare-And-Swap (CAS) & Database Constraints (both dialects):**
   - `UPDATE lots SET ..., version = version + 1 WHERE id = :id AND version = :expected_version` guarantees zero lost updates even if dialect locking semantics differ.
   - `UNIQUE(lot_id, sequence_no)` ensures gapless monotonic ledger history.
   - Partial unique index `uq_bids_winning_amount` (`WHERE status IN ('accepted', 'auto_accepted')`) makes duplicate winning prices physically unrepresentable in the database.
   - Bounded exponential retry backoff (`MAX_LOCK_RETRIES = 6`) recovers transient lock contention cleanly before returning HTTP `409 Conflict`.

## Consequences
- **Positive:** Identical correctness invariants across single-file local SQLite and multi-worker PostgreSQL. Verified by `backend/tests/test_concurrency.py` and the 100-way stress harness in `backend/benchmark.py` (`BENCHMARKS.md`).
- **Trade-off:** SQLite serializes writes database-wide under `BEGIN IMMEDIATE`; production high-throughput sales should run PostgreSQL where locking is scoped per lot row.
