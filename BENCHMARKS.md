# LuxeAuctions Concurrency & Ledger Stress Benchmarks

> Generated automatically via `python -m backend.benchmark` on `2026-12-20 07:00 UTC` (Python 3.9.13, Windows, SQLite WAL `BEGIN IMMEDIATE` + CAS optimistic locking).

## Executive Summary

| Scenario | Requests | Wall Time | Throughput | p50 | p95 | p99 | Result |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| **100 Simultaneous Identical Bids** (Thundering Herd) | 100 | 2.05s | 48.7 req/s | 1153.35 ms | 1827.83 ms | 1916.35 ms | **1 winner / 99 HTTP 409** |
| **100 Concurrent Staggered + Proxy Bids** | 100 | 2.79s | 35.8 req/s | 1332.73 ms | 2514.1 ms | 2726.79 ms | **23 accepted / 25 ledger rows** |
| **WebSocket Fan-Out (100 Room Clients, 25 Waves)** | 2,500 msgs | — | — | 0.03 ms | 0.04 ms | 0.05 ms | **0 dropped frames** |

## Consistency & Escrow Ledger Invariants

| Invariant | Verified | Details |
| --- | --- | --- |
| Identical-bid uniqueness | PASS | Exactly `1` winner and `99` conflicts out of `100` concurrent bidders |
| Strictly monotonic `sequence_no` | PASS | `1..25` with zero gaps or duplicates |
| Zero duplicate winning amounts | PASS | All `25` `accepted`/`auto_accepted` bids strictly ascending |
| Double-entry 10% hold conservation (Lot 1) | PASS | Net held `100000` cents == expected `100000` cents |
| Double-entry 10% hold conservation (Lot 2) | PASS | Net held `1080000` cents == expected `1080000` cents |
| Optimistic / WAL lock retries observed | PASS | `0` retries recovered transparently within bounded backoff |

## Reproducing Locally

```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe -m backend.benchmark
```

*Note: Production deployments target PostgreSQL 16 (`SELECT ... FOR UPDATE`) with identical CAS `version` guards and partial unique indexes (`uq_bids_winning_amount`), providing even lower write-lock contention.*
