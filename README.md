# LuxeAuctions

[![CI](https://github.com/AdityaAnegundi/luxe-auctions/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
![Python 3.9+ / 3.12](https://img.shields.io/badge/python-3.9%2B%20%7C%203.12%20CI-5C1426)
![React 18 + Three.js](https://img.shields.io/badge/frontend-React%2018%20%C2%B7%20Three.js-B8965A)
![FastAPI + SQLAlchemy 2](https://img.shields.io/badge/backend-FastAPI%20%C2%B7%20SQLAlchemy%202-18181B)

Production-grade, full-stack online luxury auction house for **fine watches**, **collector cars**, **rare art**, and **heritage jewelry** — featuring a Colewest-inspired **Interactive Lot Location Map**, persistent **3D WebGL Glass Vitrine** (with `.GLB` authoring & Three.js raycast spatial pins), **Live Evening Sale Stage**, **Explainable Valuation & Comps**, **Private Treaty Desk**, double-entry **Escrow & Buying-Power Ledger**, **Tamper-Evident SHA-256 Audit Hash-Chain**, **SHA-256 PDF Certificates**, **Shill-Risk Engine**, **Prometheus Observability**, and **100-way Concurrency Benchmarks**.

- **[Benchmark Report (`BENCHMARKS.md`)](BENCHMARKS.md)** — 100 simultaneous identical bids, 100 staggered/proxy bids, WS fan-out latencies & ledger invariants.
- **[Deployment Checklist (`docs/DEPLOYMENT_CHECKLIST.md`)](docs/DEPLOYMENT_CHECKLIST.md)** — Split-origin Render + Vercel & Docker Compose hardening guide.
- **[Postman Collection (`docs/LuxeAuctions.postman_collection.json`)](docs/LuxeAuctions.postman_collection.json)** — Ready-to-import v2.0 API suite.
- **[Architecture Decision Records (`docs/adr/`)](docs/adr/)** — Locking strategy, atomic escrow holds, and spatial/3D architecture.

---

## Daylight Museum Showcase

| Architectural Niche Catalog (`/`) | Tadao Ando 3D Monolith Stage (`/lots/:id`) |
| --- | --- |
| ![Architectural Niche Catalog](docs/screenshots/catalog-niche-grid.png) | ![Tadao Ando 3D Monolith Stage](docs/screenshots/lot-ando-3d-vitrine.png) |
| *Warm travertine recessed wall niches with live bid standings and honest `3D` / `INSPECT LOT` indicators.* | *Lot 01 Patek Philippe `.glb` rendered on the Tadao Ando concrete & travertine monolith plinth with studio PBR lighting, numbered bronze callouts, and `[ 3D ORBIT ]` / `[ 3× LOUPE ]` hero toggle.* |

| Live Evening Sale Stage (`/evening-sale`) | Salon Floorplan Blueprint (`/salon`) |
| --- | --- |
| ![Live Evening Sale Stage](docs/screenshots/evening-sale-stage.png) | ![Salon Floorplan Blueprint](docs/screenshots/salon-floorplan-map.png) |
| *Synchronized Geneva auctioneer rostrum with live stage calls, floor log, and paddle bidding.* | *Interactive 4-wing architectural salon blueprint with live, upcoming, and settled lot pins.* |

---

## System Architecture & Bid-Lock Sequence

```mermaid
flowchart LR
    subgraph Client["React 18 + TypeScript + Vite"]
        MAP["Lot Location Map (/)<br/>Floorplan & Global Vaults SVG"]
        EVE["Evening Sale Stage (/evening-sale)<br/>Live Auctioneer & Paddle Calls"]
        LOT["Editorial Lot Detail (/lots/:id)<br/>3D .GLB Vitrine · 3x Loupe · Compare"]
        VER["Public Verifier (/verify/:hash)<br/>SHA-256 + PDF"]
        CMD["Command Palette (Ctrl+K)"]
    end

    subgraph API["FastAPI Backend + Observability"]
        MW["X-Request-ID + JSON Log<br/>Prometheus /metrics"]
        ENG["Atomic Auction Engine<br/>Proxy · Soft-Close · Holds · Treaty"]
        VAL["Valuation Engine<br/>Historical Comps & Attribution"]
        LED["Double-Entry Ledger<br/>25/20/15% Buyer's Premium"]
        AUD["SHA-256 Hash-Chained Audit<br/>& Shill-Risk Engine"]
        CERT["SHA-256 Registry & fpdf2 PDF"]
        MED["3D .GLB Validator & Static Media"]
        WS["WebSocket Room Manager<br/>/ws/lots · /ws/catalog · /ws/evening-sale"]
    end

    DB[("SQLite WAL / PostgreSQL 16")]

    MAP & EVE & LOT & VER & CMD --> MW --> ENG & VAL & LED & CERT & MED
    ENG --> AUD
    ENG --> LED
    ENG --> CERT
    ENG & VAL & LED & AUD & CERT & MED --> DB
    ENG -. post-commit .-> WS -. real-time .-> MAP & EVE & LOT
```

```mermaid
sequenceDiagram
    participant C as Bidder Client
    participant A as FastAPI (/bids)
    participant DB as SQLite WAL / Postgres
    participant L as Double-Entry Ledger
    participant R as Risk & Hash Audit
    participant W as WebSocket Manager

    C->>A: POST /api/v1/lots/{id}/bids (Idempotency-Key)
    A->>DB: BEGIN IMMEDIATE / SELECT ... FOR UPDATE
    A->>L: Verify buying power & 10% hold (402 on shortfall)
    A->>DB: Resolve proxy duels, soft-close (+2m inside 30s)
    A->>DB: CAS UPDATE lots SET version = version + 1
    A->>L: Release prior leader hold + debit new 10% hold
    A->>R: Score burst/churn & append SHA-256 hash-chained audit entry
    A->>DB: COMMIT
    A-->>W: Broadcast bid_placed (+ lot_extended / outbid)
    A-->>C: 201 Created (X-Request-ID, server_now)
```

---

## Flagship Engineering Highlights

### Pillar 1 — Fintech Escrow Ledger, Buying Power & Cryptographic Certificates
- **Immutable Double-Entry Ledger (`ledger_entries`):** Every deposit, 10% refundable bid hold, outbid release, settlement, tiered buyer's premium, and credit adjustment is recorded as an immutable `credit`/`debit` row.
- **Verified Buying Power & 10% Holds:** Demo bidders start with **$2,500,000** verified buying power. Bids exceeding available buying power return HTTP **`402 insufficient_buying_power`** with a direct **Request Credit Increase** workflow in `/dashboard?tab=wallet`.
- **Tiered Buyer's Premium Calculator:** Marginal **25%** up to `$500k`, **20%** from `$500k–$2M`, and **15%** above `$2M` — displayed live ("All-in estimate incl. Buyer's Premium") and itemized on invoices & PDFs.
- **SHA-256 Certificates & PDF Export:** Every sold lot seals a deterministic canonical JSON payload into `certificates` with a SHA-256 digest. Inspect publicly at `/verify/:hash` or stream the editorial PDF from `GET /api/certificates/{hash}/pdf` (`fpdf2`).
- **4-Stage Post-Win Fulfillment Tracker:** `Escrow Pending` → `Escrow Funded` → `Vault Inspection` → `Armored Transit & Delivered`.

### Pillar 2 — Live Evening Sale Stage, Private Treaty & Explainable Comps
- **Live Evening Sale Auctioneer Stage (`/evening-sale`):** Real-time synchronized rostrum supporting `On The Block`, `Going Once`, `Going Twice`, `Fair Warning`, `Hammer Down`, and `Passed` calls over `/ws/evening-sale` with Web Audio gavel acoustics and live paddle flashes.
- **Explainable Valuation & Comps (`ValuationCompsPanel`):** Matches historical benchmark sales (`comparable_sales`), produces a `0–100` confidence gauge and projected hammer range, and explains each condition/provenance factor contribution.
- **Private Treaty Desk (`backend/routers/private_treaty.py`):** Buyers, consignors, and admins negotiate offers/counters on `passed` lots with 10% escrow holds, competing hold release, and atomic `sold` settlement.
- **Solo-Demo "Simulate Live Saleroom" & Shill-Risk Engine:** Toggle `Calm | Competitive | Fierce` on any live lot (`POST /api/lots/{id}/simulate`) while `backend/risk_engine.py` monitors `burst_velocity`, `estimate_spike`, `rapid_ping_pong`, and `hold_churn`.

### Pillar 3 — Observability, Tamper-Evident Audit Chain, Benchmarks & ADRs
- **Tamper-Evident SHA-256 Audit Chain (`backend/audit.py`):** Every audit entry chains `chain_seq`, `prev_hash`, and `entry_hash`, verifiable live via `GET /api/admin/audit/verify` in **Admin → Audit**.
- **Telemetry & Prometheus:** Every response carries `X-Request-ID`, structured JSON logs record `duration_ms`, **`GET /metrics`** exports Prometheus metrics, and **Admin → Telemetry** polls live p50/p95/p99 latencies, WS rooms, and conflict rates.
- **Stress Harness (`backend/benchmark.py`):** Runs 100 identical + 100 staggered/proxy bids, measures WS fan-out over 100 room clients, proves ledger conservation invariants, and updates [`BENCHMARKS.md`](BENCHMARKS.md).
- **ADRs:** [`0001-dual-database-concurrency-locking.md`](docs/adr/0001-dual-database-concurrency-locking.md), [`0002-proxy-bidding-and-escrow-holds.md`](docs/adr/0002-proxy-bidding-and-escrow-holds.md), [`0003-3d-vitrine-and-spatial-lot-architecture.md`](docs/adr/0003-3d-vitrine-and-spatial-lot-architecture.md).

### Pillar 4 — 3D `.GLB` Authoring, Macro Loupe, Comparison & Spatial UX
- **Colewest-Inspired Interactive Lot Location Map (`/`):** Switch instantly between the 4-wing **Architectural Salon Floorplan** and the **Global Vaults Vector Map**, with smooth pan/zoom, pointer parallax, numbered status-coded pins, floating preview cards, and real-time `/ws/catalog` sync.
- **3D Glass Vitrine + `.GLB` Upload & Raycast Pins (`/lots/:id`):** Persistent `← Back to Lot Map` pill, lazy-loaded WebGL Glass Vitrine (`X-Ray`, `Explode`, `Labels`, `Author Pins`, `Auto-Rotate`, `Reset`), validated binary glTF 2.0 `.glb` upload/reset (`POST`/`DELETE /api/v1/lots/{id}/model`), and Three.js raycast spatial pin authoring (`PUT /api/v1/lots/{id}/annotations`).
- **3× Optical Macro Loupe & Side-by-Side Comparison:** Inspect studio photography with the champagne-gold **3× Loupe** reticle (`MacroLoupe`), and queue up to 3 lots in `CompareDrawer` from cards, map pins, lot detail, or **`Ctrl + K` Command Palette**.
- **Split-Origin Cloud Configs:** Configured for Render (`render.yaml`), Vercel (`frontend/vercel.json`), and Docker Compose (`docker-compose.yml`) with `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` (`https://` REST + `wss://` WebSockets).

---

## Demo Accounts (Seeded)

| Role | Name | Email | Password | Paddle | Buying Power |
| --- | --- | --- | --- | --- | --- |
| Collector Bidder | Claire Ashford | `bidder@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #4018` | `$2,500,000` |
| Rival Bidder | Henrik Lindqvist | `rival@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #7294` | `$2,500,000` |
| Estate Consignor | Julian Beaumont | `consignor@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #1102` | `$2,500,000` |
| House Director (`admin`) | Victoria Sterling | `admin@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #0001` | `$2,500,000` |

*(Plus 3 virtual simulator paddles seeded with `$25M` buying power for live solo-demo bidding.)*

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
.\start.bat                # or .\start.ps1
.\start.bat --reset        # or .\start.ps1 -Reset (re-seeds fresh live timers)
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
.\.venv\Scripts\python.exe -m pytest backend\tests -v
.\.venv\Scripts\python.exe -m backend.benchmark

Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm test
npm run build
```

With both local servers running (`.\start.bat`), you can also run the headless Microsoft Edge E2E smoke suite or capture `1440×900` showcase PNGs into `docs/screenshots/`:
```powershell
node frontend\scripts\e2e_smoke.mjs
node frontend\scripts\capture_showcase.mjs
```

---

## Live Deployment Guide (Render + Vercel)

See [`docs/DEPLOYMENT_CHECKLIST.md`](docs/DEPLOYMENT_CHECKLIST.md) for the full pre-flight & post-deploy verification checklist.

1. **Backend & PostgreSQL on Render (`render.yaml`):**
   - Push this repo to GitHub and create a **Blueprint** pointing at `render.yaml`.
   - Render provisions a managed PostgreSQL database (`luxe-auctions-db`) and web service (`luxe-auctions-api`), automatically running `alembic -c backend/alembic.ini upgrade head` at startup (`backend/config.py` auto-converts `postgres://` to `postgresql+asyncpg://`).
   - Set `CORS_ORIGINS` to your deployed Vercel domain (e.g., `https://luxe-auctions.vercel.app`).
   - Seed once via Render Shell: `python -m backend.seed`.
2. **Frontend on Vercel (`frontend/vercel.json`):**
   - Import the repo into Vercel with **Root Directory = `frontend`**.
   - Update the `destination` host inside `frontend/vercel.json` if your Render service URL differs, and set `VITE_WS_BASE_URL=wss://<your-api>.onrender.com` (and optionally `VITE_API_BASE_URL=https://<your-api>.onrender.com`) so WebSockets connect cleanly over TLS.
3. **Production Security Flags:** Ensure `ENVIRONMENT=production`, `ENABLE_DEMO_LOGIN=false`, `COOKIE_SECURE=true`, `COOKIE_SAMESITE=none`, and a strong `JWT_SECRET_KEY`.

---

## Local Database Inspection
- **Web UI:** Sign in as **House Director** → **Admin / DB** (`/admin?tab=db`) to inspect tables, search rows, view schemas, export redacted CSV/JSON, or reset demo data.
- **CLI:** `.\.venv\Scripts\python.exe -m backend.db_inspect --table ledger_entries --limit 20`
- **SQLite file:** `backend/luxe_auctions.db` (compatible with DB Browser for SQLite / VS Code SQLite Viewer).
