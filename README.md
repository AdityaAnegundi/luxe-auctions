# LuxeAuctions

[![CI](https://github.com/AdityaAnegundi/luxe-auctions/actions/workflows/ci.yml/badge.svg)](https://github.com/AdityaAnegundi/luxe-auctions/actions/workflows/ci.yml)
![Release v1.1.0](https://img.shields.io/badge/release-v1.1.0-9C7B4F)
[![License: MIT](https://img.shields.io/badge/license-MIT-161513)](LICENSE)
![Backend FastAPI · Python](https://img.shields.io/badge/backend-FastAPI%20%C2%B7%20Python%203.12-5C1426)
![Frontend React 18 · TypeScript · Three.js](https://img.shields.io/badge/frontend-React%2018%20%C2%B7%20TypeScript%20%C2%B7%20Three.js-9C7B4F)

Full-stack luxury auction house for **fine watches**, **collector cars**, **rare art**, and **heritage jewelry** — featuring a **Daylight Museum UI** with recessed travertine niches, a **Tadao Ando 3D Monolith Stage** (`.glb` upload/authoring, raycast spatial callout pins, studio PBR lighting, and in-place `3D` ↔ `3× Optical Loupe` toggle), **Interactive Salon Floorplan & Global Vaults Map**, **Live Evening Sale Rostrum**, **Explainable Valuation & Comps**, **Private Treaty Desk**, double-entry **Escrow & Buying-Power Ledger**, **SHA-256 Audit Hash-Chain**, and **Cryptographic PDF Certificates**.

- **[Benchmark Report (`BENCHMARKS.md`)](BENCHMARKS.md)** — 100 simultaneous identical bids, 100 staggered/proxy bids, WebSocket fan-out latencies, and ledger conservation invariants.
- **[Postman Collection (`docs/LuxeAuctions.postman_collection.json`)](docs/LuxeAuctions.postman_collection.json)** — Ready-to-import v2.0 API suite.
- **[Architecture Decision Records (`docs/adr/`)](docs/adr/)** — Locking strategy, atomic escrow holds, and 3D/spatial lot architecture.

---

## Daylight Museum Showcase

| Architectural Niche Catalog (`/`) | Tadao Ando 3D Monolith Stage (`/lots/:id`) |
| --- | --- |
| ![Architectural Niche Catalog](docs/screenshots/catalog-niche-grid.png) | ![Tadao Ando 3D Monolith Stage](docs/screenshots/lot-ando-3d-vitrine.png) |
| *Warm travertine recessed wall niches with live bid standings and honest `3D` / `INSPECT LOT` / `SUBMIT PRIVATE OFFER` indicators.* | *Lot 01 Patek Philippe `.glb` rendered on the Tadao Ando concrete & travertine monolith plinth with studio PBR lighting, numbered bronze callouts, and `[ 3D ORBIT ]` / `[ 3× LOUPE ]` hero toggle.* |

| Live Evening Sale Stage (`/evening-sale`) | Salon Floorplan Blueprint (`/salon`) |
| --- | --- |
| ![Live Evening Sale Stage](docs/screenshots/evening-sale-stage.png) | ![Salon Floorplan Blueprint](docs/screenshots/salon-floorplan-map.png) |
| *Synchronized Geneva auctioneer rostrum with live stage calls, floor log, and paddle bidding.* | *Interactive 4-wing architectural salon blueprint with live, upcoming, and settled lot pins.* |

---

## Platform Feature Overview

- **Daylight Architectural Catalog & Salon Blueprint (`/`, `/catalog`, `/salon`):** Switch seamlessly between the travertine **Architectural Grid**, 4-wing **Salon Floorplan**, and **Global Vaults** vector map with smooth pan/zoom, live WebSocket status badges, and honest `3D` indicators gated on `lot.model_url`.
- **Interactive 3D Monolith Stage & Macro Inspection (`/lots/:id`):** Lazy-loaded WebGL `GlassVitrineCanvas` (`X-Ray`, `Explode`, `3D Orbit`, raycast `Author Pins`, `.glb` asset upload/reset) paired with `MuseumStudioStage` and `MacroLoupe` (`3.0×` optical reticle) plus side-by-side `CompareDrawer` (up to 3 lots) and `Ctrl + K` Command Palette.
- **Live Evening Sale & Private Treaty (`/evening-sale`):** Synchronized auctioneer stage calls (`On The Block`, `Going Once`, `Going Twice`, `Fair Warning`, `Hammer Down`, `Passed`) with Web Audio gavel acoustics, solo-demo Saleroom Simulator (`Calm | Competitive | Fierce`), explainable comparable sales valuation (`GET /api/v1/lots/{id}/valuation`), and Private Treaty negotiation on `passed` lots.

---

## Pillar 1 — System Architecture

The frontend is built with **React 18.3**, **TypeScript 5.6**, and **Vite 5.4** (`tsc --noEmit && vite build`), using **React Three Fiber 8.17**, **@react-three/drei 9.117**, and **Three.js 0.170** (aliased to source modules and split into acyclic `three-math`, `three-shaders`, `three-core`, and `three-renderer` chunks alongside a bundled local Draco decoder in `frontend/public/draco/`). The backend runs **FastAPI** and **SQLAlchemy 2** async sessions over SQLite WAL locally (or PostgreSQL via `asyncpg`) with Alembic migrations.

```mermaid
flowchart LR
    subgraph Client["Client Layer · React 18 + TypeScript + Vite 5.4"]
        CAT["Daylight Architectural Niche Catalog (/)<br/>Salon Floorplan & Global Vaults (/salon)"]
        VIT["3D Monolith Vitrine (/lots/:id)<br/>R3F + Three.js 0.170 (useGLTF + Draco) · 3x Loupe"]
        EVE["Evening Sale Stage (/evening-sale)<br/>Private Treaty · Compare · Ctrl+K"]
        WS_CLI["ResilientSocket WS Client<br/>/ws/lots · /ws/catalog · /ws/evening-sale · /ws/user"]
    end

    subgraph API["API & Real-Time Layer · FastAPI"]
        MW["Observability & Security Middleware<br/>X-Request-ID · JSON Logs · Security Headers · /metrics"]
        AUTH["Auth & Session Service<br/>Argon2id · HS256 JWT · HttpOnly Refresh · RFC-6238 TOTP"]
        REST["REST Routers (/api/v1/*)<br/>Lots · Bids · Evening Sale · Private Treaty · Admin"]
        MEDIA["3D Asset & Certificate Routes<br/>.glb Validator (/static/models/*.glb model/gltf-binary)<br/>SHA-256 Verifier & fpdf2 PDF"]
        HUB["WebSocket Broadcast Hub (ws_manager)<br/>Post-Commit Fan-Out · Optional Redis Pub/Sub"]
    end

    subgraph Persistence["Persistence & Integrity Layer"]
        DB[("SQLAlchemy 2 Async + Alembic<br/>SQLite WAL (local) / PostgreSQL")]
        LOCK["Transactional Bid Lock & Anti-Snipe<br/>BEGIN IMMEDIATE / FOR UPDATE + CAS version + Soft-Close"]
        LEDGER["Double-Entry Escrow Ledger<br/>10% Bid Holds · 25/20/15% Tiered Buyer's Premium"]
        HASH["SHA-256 Integrity Services<br/>Canonical Certificates · Hash-Chained Audit & Risk Engine"]
    end

    CAT & VIT & EVE --> REST & MEDIA
    WS_CLI <--> HUB
    REST & MEDIA --> MW --> AUTH & LOCK & LEDGER & HASH
    LOCK & LEDGER & HASH --> DB
    LOCK -. post-commit .-> HUB
```

---

## Pillar 2 — Auction Integrity & Security

| Control Domain | Verified Implementation |
| --- | --- |
| **Atomic Bid Concurrency & Proxy Engine** | Integer-cent Sotheby's-style bid increment schedule (`$50` to `$50,000` tiers in `backend/increments.py`). Writes acquire `BEGIN IMMEDIATE` (SQLite) or `SELECT ... FOR UPDATE` (PostgreSQL) and execute an optimistic CAS update (`WHERE id = lot_id AND version = expected_version`, up to `6` retries), returning HTTP `409 concurrent_conflict` if contention exhausts retries. Supports `Idempotency-Key` / `client_request_id` replay safety and sealed proxy max-bid duels. |
| **Anti-Sniping Soft-Close** | Any price-advancing bid received with `0 < remaining_seconds <= 30` (`soft_close_window_seconds`) atomically extends `ends_at` by `+120s` (`soft_close_extension_seconds`), increments `extension_count`, flags the bid `triggered_soft_close = True`, and broadcasts `lot_extended` post-commit. |
| **Double-Entry Escrow Ledger** | Every active leader carries an immutable `10%` refundable buying-power hold (`BID_HOLD_BPS = 1000`); prior leaders are released atomically when outbid, and shortfalls fail fast with HTTP `402 insufficient_buying_power`. Hammer settlement computes marginal tiered Buyer's Premium (`25%` up to `$500k`, `20%` `$500k–$2M`, `15%` above `$2M`). |
| **Cryptographic Provenance & Audit Chain** | Settled lots serialize a canonical `luxe-cert-v1` JSON payload hashed with `SHA-256` (`backend/certificates.py`), publicly verifiable via `GET /api/certificates/{cert_hash}` (recomputes digest and returns `verified: true/false`) and `GET /api/certificates/{cert_hash}/pdf` (`fpdf2`). All mutations append to a SHA-256 hash-chained `audit_logs` ledger (`chain_seq`, `prev_hash`, `entry_hash`) verifiable at `GET /api/admin/audit/verify`. |
| **Strict 3D `.glb` Validation & MIME** | `POST /api/v1/lots/{lot_id}/model` enforces `.glb` extension, `20 MB` max size (`max_glb_upload_bytes`), binary glTF v2 header (`magic == b"glTF"`, `version == 2`), and exact payload byte-length match (`declared_length == len(data)`). `backend/main.py` registers `mimetypes.add_type("model/gltf-binary", ".glb")` before mounting `/static` so `/static/models/*.glb` never falls back to `text/plain`. |
| **Auth, TOTP MFA, RBAC & Hardening** | Passwords hashed with Argon2id; short-lived HS256 JWT access tokens (`15m`) paired with opaque SHA-256-hashed rotating refresh tokens (`7d`) stored in `HttpOnly` cookies (`luxe_refresh_token`) with family revocation on token reuse. Role guards enforce `bidder`, `consignor`, and `admin` permissions; optional RFC-6238 TOTP (`X-MFA-Code` step-up required for bids `>= $1,000,000` when enabled). Includes sliding-window rate limits (`15/min` auth, `30/min` bids), strict CORS origin list, and `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy` headers. |

---

## Pillar 3 — Quality Gates & Verification Matrix

| Gate | Exact Command | Scope Covered | Verified Result |
| --- | --- | --- | --- |
| **Backend Test Suite** | `.\.venv\Scripts\python.exe -m pytest backend\tests -q` | Auth & MFA, atomic bid concurrency, proxy duels, soft-close, escrow ledger, evening sale, private treaty, `.glb` validation & `model/gltf-binary` MIME, SHA-256 certificates, WebSockets, admin DB explorer | **53 passed** |
| **Backend Lint & SAST (CI)** | `.\.venv\Scripts\python.exe -m ruff check backend` & `.\.venv\Scripts\python.exe -m bandit -r backend -x backend\tests -ll` | Python style, imports, static security scan (excluding tests), plus Alembic head migration check (`alembic -c backend/alembic.ini upgrade head`) | Configured in [ci.yml](.github/workflows/ci.yml) |
| **Frontend Unit Suite** | `npm test` *(inside `frontend/`)* | Vitest domain tests (`src/__tests__/domain.test.ts`): tiered Buyer's Premium, 10% hold, FX conversion, countdowns, bid increments, compare queue, raycast clamping/pins, split-origin URLs, honest vitrine CTA rules | **12 passed** |
| **Production Bundle Gate** | `npm run build` *(inside `frontend/`)* | `tsc --noEmit && vite build` with Three.js acyclic manual chunking (`three-math`, `three-shaders`, `three-core`, `three-renderer`, `react-vendor`, `r3f-vendor`, `ui-vendor`) | **0 TS errors**, **0 circular chunk warnings**, **0 `>500 kB` chunks** (max `287.03 kB`) |
| **End-to-End Browser Smoke** | `node frontend\scripts\e2e_smoke.mjs` | Headless Microsoft Edge Playwright suite: catalog grid/floorplan/global map, lot detail HUD & 3× Loupe, valuation comps, compare drawer, evening sale, SHA-256 certificate verification | Runnable against local servers |

---

## Pillar 4 — API, WebSocket & Local Evaluation Reference

### Core REST Endpoints

| Method | Path | Purpose | Auth Role |
| --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register`, `/login`, `/refresh`, `/logout` | Account registration, login, HttpOnly cookie refresh rotation, and family logout | Public / Authenticated |
| `GET` | `/api/v1/auth/me`, `/api/v1/auth/demo-accounts` | Active session profile and local demo directory (when `ENABLE_DEMO_LOGIN=true`) | Authenticated / Public (dev) |
| `GET` | `/api/v1/lots`, `/api/v1/lots/{lot_id}` | Filtered exhibition catalog and full lot detail with provenance, bids & annotations | Public (viewer-aware) |
| `GET` | `/api/v1/lots/{lot_id}/bids`, `/valuation` | Paginated bid history and explainable comparable-sales valuation report | Public |
| `POST` | `/api/v1/lots/{lot_id}/bids`, `/watchlist` | Atomic manual/proxy bid placement (`Idempotency-Key`, `X-MFA-Code`) & watchlist toggle | Authenticated (`bidder` / any role) |
| `POST` / `DELETE` | `/api/v1/lots/{lot_id}/model` | Upload validated binary `.glb` asset or reset lot back to procedural geometry | Owning `consignor` or `admin` |
| `PUT` | `/api/v1/lots/{lot_id}/annotations` | Save up to 12 clamped 3D raycast spatial callout pins (`[-5.0, 5.0]`) | Owning `consignor` or `admin` |
| `GET` / `POST` | `/api/v1/evening-sale/state`, `/start`, `/call`, `/next-lot`, `/stop` | Synchronized live Evening Sale state and rostrum stage progression | Public (`GET`) / `admin` (`POST`) |
| `GET` / `POST` | `/api/v1/private-offers`, `/lots/{lot_id}/private-offers`, `/private-offers/{offer_id}/counter\|respond` | Post-sale Private Treaty offers, counters, acceptance, and escrow settlement | Authenticated buyer / `consignor` / `admin` |
| `GET` / `POST` | `/api/v1/dashboard/wallet`, `/wallet/request-credit`, `/invoices/{invoice_id}/pay-mock` | Double-entry ledger balance, buying-power credit request, and mock escrow settlement | Authenticated |
| `GET` / `POST` | `/api/v1/consignor/lots`, `/uploads` | Consignor lot submissions, drafts, and studio image uploads | `consignor` or `admin` |
| `GET` | `/api/certificates/{cert_hash}`, `/api/certificates/{cert_hash}/pdf` | Public SHA-256 certificate verification and streamed `fpdf2` PDF download | Public |
| `GET` / `POST` | `/api/v1/admin/overview`, `/lots/{id}/approve`, `/audit/verify`, `/telemetry` | Admin lot approvals, hash-chain verification, risk alerts, and latency telemetry | `admin` |
| `GET` | `/healthz`, `/metrics` | Service health check and Prometheus metrics exposition | Public |

### Real-Time WebSocket Events

| Channel / Path | Event Type | Payload / Trigger |
| --- | --- | --- |
| `/ws/lots/{lot_id}` | `snapshot`, `bid_placed`, `lot_extended`, `lot_closed`, `pong` | Initial/requested lot snapshot with recent 15 bids, post-commit bid & price updates, `+120s` soft-close extension notices, and hammer closeout |
| `/ws/catalog` | `connected`, `bid_placed`, `lot_started`, `lot_closed`, `lot_location_updated`, `pong` | Global live price ticks, lot status transitions, and salon/vault pin relocations |
| `/ws/evening-sale` | `connected`, `stage_call`, `paddle_raised`, `lot_advanced`, `session_status`, `pong` | Auctioneer call stage changes (`on_the_block` through `hammer_down` / `passed`), live floor paddle flashes, and queue advancement |
| `/ws/user?token=<jwt>` | `connected`, `outbid`, `pong` | JWT-authenticated personal outbid alerts and private notifications |

### Local Demo Accounts *(Local Evaluation Only)*

> Exposed strictly for local development when `ENABLE_DEMO_LOGIN=true` (blocked at startup if `ENVIRONMENT=production` with `ENABLE_DEMO_LOGIN=true`). Seeded in `backend/seed.py` and `backend/routers/auth.py` with **$2,500,000** initial verified buying power.

| Role | Name | Email | Password | Paddle |
| --- | --- | --- | --- | --- |
| Collector Bidder (`bidder`) | Claire Ashford | `bidder@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #4018` |
| Rival Bidder (`bidder`) | Henrik Lindqvist | `rival@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #7294` |
| Estate Consignor (`consignor`) | Julian Beaumont | `consignor@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #1102` |
| House Director (`admin`) | Victoria Sterling | `admin@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #0001` |

*(Plus 3 virtual simulator paddles seeded with `$25M` buying power for live solo-demo saleroom simulation.)*

---

## Windows PowerShell Quick Start

### 1. First-Time Setup
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r backend\requirements-dev.txt
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
.\.venv\Scripts\python.exe -m backend.seed --reset

Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm install
```

### 2. Start Both Servers with One Command (Recommended)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\start.ps1                # or .\start.bat
.\start.ps1 -Reset         # or .\start.bat --reset (re-seeds fresh live timers)
```
- **App:** `http://localhost:5173`
- **API Docs:** `http://127.0.0.1:8000/docs`
- **Health / Metrics:** `http://127.0.0.1:8000/healthz` · `http://127.0.0.1:8000/metrics`
- Press **`Ctrl + C`** once to terminate both process trees cleanly (Windows Job Object + `taskkill /F /T /PID` fallback).

<details>
<summary><strong>Alternative: Manual 2-Terminal Start</strong></summary>

```powershell
# Terminal 1 (Backend)
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000

# Terminal 2 (Frontend)
Set-Location frontend; npm run dev
```
</details>

### 3. Tests, Lint, E2E Smoke, Showcase & Benchmarks
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m bandit -r backend -x backend\tests -ll
.\.venv\Scripts\python.exe -m pytest backend\tests -q
.\.venv\Scripts\python.exe -m backend.benchmark

Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm test
npm run build
```

With both local servers running (`.\start.ps1`), you can also run the headless Microsoft Edge E2E smoke suite or capture `1440×900` showcase PNGs into `docs/screenshots/`:
```powershell
node frontend\scripts\e2e_smoke.mjs
node frontend\scripts\capture_showcase.mjs
```

---

## Local Database Inspection
- **Web UI:** Sign in as **House Director** → **Admin / DB** (`/admin?tab=db`) to inspect tables, search rows, view schemas, export redacted CSV/JSON, or reset demo data.
- **CLI:** `.\.venv\Scripts\python.exe -m backend.db_inspect --table ledger_entries --limit 20`
- **SQLite file:** `backend/luxe_auctions.db` (compatible with DB Browser for SQLite / VS Code SQLite Viewer).

---

## License

Released under the [MIT License](LICENSE).
