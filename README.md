# LuxeAuctions

[![CI](https://github.com/AdityaAnegundi/luxe-auctions/actions/workflows/ci.yml/badge.svg)](.github/workflows/ci.yml)
![Python 3.9+ / 3.12](https://img.shields.io/badge/python-3.9%2B%20%7C%203.12%20CI-5C1426)
![React 18 + Three.js](https://img.shields.io/badge/frontend-React%2018%20%C2%B7%20Three.js-B8965A)
![FastAPI + SQLAlchemy 2](https://img.shields.io/badge/backend-FastAPI%20%C2%B7%20SQLAlchemy%202-18181B)

Production-grade, full-stack online luxury auction house for **fine watches**, **collector cars**, **rare art**, and **heritage jewelry** — featuring a Colewest-inspired **Interactive Lot Location Map**, persistent **3D WebGL Glass Vitrine**, double-entry **Escrow & Buying-Power Ledger**, **SHA-256 PDF Certificates**, live **Saleroom Bot Simulator**, **Shill-Risk Engine**, **Prometheus Observability**, and **100-way Concurrency Benchmarks**.

- **[Benchmark Report (`BENCHMARKS.md`)](BENCHMARKS.md)** — 100 simultaneous identical bids, 100 staggered/proxy bids, WS fan-out latencies & ledger invariants.
- **[Architecture Decision Records (`docs/adr/`)](docs/adr/)** — Locking strategy, atomic escrow holds, and spatial/3D architecture.

---

## System Architecture & Bid-Lock Sequence

```mermaid
flowchart LR
    subgraph Client["React 18 + TypeScript + Vite"]
        MAP["Lot Location Map (/)<br/>Floorplan & Global Vaults SVG"]
        LOT["Editorial Lot Detail (/lots/:id)<br/>3D Glass Vitrine + Bid Chart"]
        VER["Public Verifier (/verify/:hash)<br/>SHA-256 + PDF"]
        CMD["Command Palette (Ctrl+K)"]
    end

    subgraph API["FastAPI Backend + Observability"]
        MW["X-Request-ID + JSON Log<br/>Prometheus /metrics"]
        ENG["Atomic Auction Engine<br/>Proxy · Soft-Close · Holds"]
        LED["Double-Entry Ledger<br/>25/20/15% Buyer's Premium"]
        RSK["Risk Engine<br/>Shill & Anomaly Alerts"]
        CERT["SHA-256 Registry<br/>fpdf2 PDF Export"]
        SIM["Saleroom Bot Simulator<br/>Geneva · Tokyo · London"]
        WS["WebSocket Room Manager<br/>/ws/lots · /ws/catalog · /ws/user"]
    end

    DB[("SQLite WAL / PostgreSQL 16")]

    MAP & LOT & VER & CMD --> MW --> ENG & LED & CERT & SIM
    ENG --> RSK
    ENG --> LED
    ENG --> CERT
    ENG & LED & RSK & CERT --> DB
    ENG -. post-commit .-> WS -. real-time .-> MAP & LOT
```

```mermaid
sequenceDiagram
    participant C as Bidder Client
    participant A as FastAPI (/bids)
    participant DB as SQLite WAL / Postgres
    participant L as Double-Entry Ledger
    participant R as Risk Scorer
    participant W as WebSocket Manager

    C->>A: POST /api/v1/lots/{id}/bids (Idempotency-Key)
    A->>DB: BEGIN IMMEDIATE / SELECT ... FOR UPDATE
    A->>L: Verify buying power & 10% hold (402 on shortfall)
    A->>DB: Resolve proxy duels, soft-close (+2m inside 30s)
    A->>DB: CAS UPDATE lots SET version = version + 1
    A->>L: Release prior leader hold + debit new 10% hold
    A->>R: Score burst / estimate spike / ping-pong / churn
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

### Pillar 2 — Live Saleroom Simulator, Bid Analytics & Shill-Risk Engine
- **Solo-Demo "Simulate Live Saleroom":** Toggle `Calm | Competitive | Fierce` on any live lot (`POST /api/lots/{id}/simulate`) to spawn realistic competing bids from `Paddle #8821 Geneva`, `Paddle #5504 Tokyo`, and `Paddle #3190 London`.
- **Bid Trajectory & Hammer Estimator Chart:** Architectural SVG chart plotting valid bid progression against the low–high estimate band with a live velocity-adjusted projected hammer range.
- **Integrity & Shill-Risk Scorer (`backend/risk_engine.py`):** Evaluates every bid for `burst_velocity`, `estimate_spike`, `rapid_ping_pong`, and `hold_churn`, surfacing alerts in **Admin → Compliance & Risk** (`Approve` / `Flag`).

### Pillar 3 — Observability, Concurrency Benchmarks & ADRs
- **Telemetry & Prometheus:** Every response carries `X-Request-ID`, structured JSON request logs record `duration_ms`, **`GET /metrics`** exports Prometheus counters/gauges, and **Admin → Telemetry** polls live p50/p95/p99 latencies, WS rooms, and bid conflict rates.
- **Stress Harness (`backend/benchmark.py`):** Spins up an in-process app, runs 100 identical + 100 staggered/proxy bids, measures WS fan-out over 100 room clients, proves ledger conservation invariants, and writes [`BENCHMARKS.md`](BENCHMARKS.md).
- **ADRs:** [`0001-dual-database-concurrency-locking.md`](docs/adr/0001-dual-database-concurrency-locking.md), [`0002-proxy-bidding-and-escrow-holds.md`](docs/adr/0002-proxy-bidding-and-escrow-holds.md), [`0003-3d-vitrine-and-spatial-lot-architecture.md`](docs/adr/0003-3d-vitrine-and-spatial-lot-architecture.md).

### Pillar 4 — Executive Spatial UX & Deployment Readiness
- **Colewest-Inspired Interactive Lot Location Map (`/`):** Switch instantly between the 4-wing **Architectural Salon Floorplan** and the **Global Vaults Vector Map**, with smooth pan/zoom, pointer parallax, numbered status-coded pins, floating preview cards, and real-time `/ws/catalog` sync.
- **Editorial Lot Detail (`/lots/:id`):** Persistent `← Back to Lot Map` pill, full-width framed **3D Glass Vitrine** (`X-Ray`, `Explode`, `Labels`, `Auto-Rotate`, `Reset`), live bidding & proxy desk, procedural Web Audio synthesizer, and `Next Lot →` footer transition.
- **Global Command Palette (`Ctrl + K` / `⌘ + K`):** Jump to any lot, switch maps, open Admin DB/Risk/Telemetry tabs, change demo role, toggle Warm Alabaster / Obsidian themes, mute audio, or trigger Saleroom Simulation.
- **Live Deploy Configs:** Blueprints included at [`render.yaml`](render.yaml) (FastAPI + PostgreSQL) and [`frontend/vercel.json`](frontend/vercel.json) (SPA + API proxy rewrites).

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

### 3. Tests, Lint, Benchmarks & Build
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe -m pytest backend\tests -v
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m backend.benchmark

Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm run build
```

---

## Live Deployment Guide (Render + Vercel)

1. **Backend & PostgreSQL on Render (`render.yaml`):**
   - Push this repo to GitHub and create a **Blueprint** pointing at `render.yaml`.
   - Render provisions a managed PostgreSQL database (`luxe-auctions-db`) and web service (`luxe-auctions-api`), automatically running `alembic -c backend/alembic.ini upgrade head` on build (`backend/config.py` auto-converts `postgres://` to `postgresql+asyncpg://`).
   - Set `CORS_ORIGINS` to your deployed Vercel domain (e.g., `https://luxe-auctions.vercel.app`).
   - Seed once via Render Shell: `python -m backend.seed`.
2. **Frontend on Vercel (`frontend/vercel.json`):**
   - Import the repo into Vercel with **Root Directory = `frontend`**.
   - Update the `destination` host inside `frontend/vercel.json` if your Render service URL differs, and set `VITE_API_BASE_URL` if calling the backend directly for WebSockets (`/ws/*` requires connecting directly to the Render WSS host, since Vercel rewrites proxy HTTP only).
3. **Production Security Flags:** Ensure `ENVIRONMENT=production`, `ENABLE_DEMO_LOGIN=false`, `COOKIE_SECURE=true`, and a strong `JWT_SECRET_KEY`.

---

## Local Database Inspection
- **Web UI:** Sign in as **House Director** → **Admin / DB** (`/admin?tab=db`) to inspect tables, search rows, view schemas, export redacted CSV/JSON, or reset demo data.
- **CLI:** `.\.venv\Scripts\python.exe -m backend.db_inspect --table ledger_entries --limit 20`
- **SQLite file:** `backend/luxe_auctions.db` (compatible with DB Browser for SQLite / VS Code SQLite Viewer).
