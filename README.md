# LuxeAuctions

Production-grade, full-stack online luxury auction house for **fine watches**, **collector cars**, **rare art**, and **heritage jewelry** — featuring an atomic real-time bidding engine, WebSocket live rooms, proxy auto-bidding, anti-sniping soft close, an interactive **3D WebGL Glass Vitrine** (Concept 6), and a zero-dependency **Web Audio** saleroom synthesizer.

---

## Architecture & Highlights

### Backend (`backend/`)
- **Stack:** FastAPI, SQLAlchemy 2.0 (async), Alembic migrations, SQLite (WAL mode) for local dev, PostgreSQL-ready via `DATABASE_URL` (`asyncpg`), Redis seam via `REDIS_URL`.
- **Dual-Layer Concurrency Control:**
  - **SQLite:** `PRAGMA journal_mode=WAL`, `busy_timeout=10000`, `foreign_keys=ON`, and explicit `BEGIN IMMEDIATE` write transactions via `ContextVar` before reading lot state.
  - **PostgreSQL:** `SELECT ... FROM lots WHERE id = :id FOR UPDATE`.
  - **Both:** Optimistic CAS `version` update (`WHERE id = :id AND version = :expected_version`), bounded retry backoff, `UNIQUE(lot_id, sequence_no)`, and partial unique index `uq_bids_winning_amount` preventing duplicate winning amounts.
  - Short-lived DB sessions inside `get_current_user` prevent connection-pool self-starvation during high-concurrency bursts.
- **Security:** Argon2id password hashing (`argon2-cffi`), short-lived JWT access tokens + DB-backed rotating refresh tokens (SHA-256 hashed) with **reuse detection revoking the entire token family**, RBAC (`bidder`, `consignor`, `admin`), sliding-window rate limiting on auth/bid endpoints, server-side increment validation, own-lot bid prevention, reserve/proxy ceiling privacy, and magic-byte image upload validation.
- **Real-Time Engine:** Per-lot WebSocket room (`/ws/lots/{lot_id}`), live catalog feed (`/ws/catalog`), and authenticated alert stream (`/ws/user`), publishing **after commit** with `server_now` UTC clock sync.
- **Anti-Sniping & Proxy Bidding:** Bids placed inside the final 30s extend the lot timer by **+2 minutes**. Proxy ceilings auto-bid up to a private max by the tiered Sotheby's-style increment schedule (earlier proxy wins exact ties; raising your own proxy never bids against yourself).
- **Compatibility:** Local runtime syntax is Python 3.9+-compatible while Docker and GitHub Actions CI target **Python 3.12**.

### Frontend (`frontend/`)
- **Stack:** React 18, TypeScript, Vite, Tailwind CSS, Lucide icons, Three.js / React Three Fiber (`@react-three/fiber`, `@react-three/drei`).
- **Editorial Themes:** **Obsidian & Deep Bordeaux Studio** (`#121214` / `#4A0E1C` / `#C6A76E`) and **Warm Daylight Gallery** (`#F7F4EF` / `#4A0E1C` / `#9B7F4E`).
- **3D-First Concept 6 Glass Vitrine Studio (`/` & `/lots/:lotId`):**
  - Boots directly into a persistent `100vw × 100vh` interactive 3D WebGL museum glass case with beveled glass panes, brushed champagne-gold corner stanchions, velvet turntable plinth, reflective studio floor, and dramatic key/Bordeaux/champagne spotlights.
  - Multi-part procedural models per category (tourbillon watch with animated gears/bridge/balance wheel, sculpted collector car with brake discs/multi-spoke wheels/V12, faceted solitaire/heritage jewelry with pearl-tipped prongs, gilded canvas with stretcher braces & bronze sculpture), plus `.GLB` loader fallback.
  - **Inspection Toolbar & Carousel Dock:** **X-Ray**, **Explode**, **Labels**, **Auto-Rotate**, **Reset Camera**, and a horizontal **12-Lot Carousel Dock** that smoothly swaps 3D sculptures in-place with camera easing, turntable spin, and audio shimmer.
  - **Floating Frosted Glass HUD:** Persistent top bar (brand, theme toggle, audio controls, quick Demo User Switcher), left HUD (Lot metadata + `Ledger` / `Provenance` / `Condition` tabs), right HUD (server-synced timer, soft-close badge, quick increments, proxy max-bid, watchlist).
  - **Glass Overlay Drawers:** `/catalog`, `/dashboard`, `/consignor`, `/admin?tab=db` (**Database Explorer**), and `/login` open cleanly as translucent frosted glass overlays above the live 3D studio.
- **Procedural Web Audio (`audioEngine.ts`):** Soft tactile glass clicks, X-Ray/Explode/Labels shimmer whoosh, crystal/brass bid chimes, muted outbid alert, final-10s mechanical watch tick, soft-close harmonic swell, and wooden auctioneer gavel double-strike — with persistent Mute/Volume controls.
- **Dashboards:** Bidder Dashboard (Active Bids, Watchlist, Alerts, Won Lots & printable mock Escrow Invoice), Consignor Studio (submit lots + studio image uploads), and Admin Console (approval queue, auction scheduler, emergency force-close, filterable audit logs).

---

## Demo Accounts (Seeded)

Visible on the Sign In page via the **Demo Access Switcher** when `ENABLE_DEMO_LOGIN=true` (automatically blocked when `ENVIRONMENT=production` or `ENABLE_DEMO_LOGIN=false`).

| Role | Name | Email | Password | Paddle |
| --- | --- | --- | --- | --- |
| Collector Bidder | Claire Ashford | `bidder@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #4018` |
| Rival Bidder | Henrik Lindqvist | `rival@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #7294` |
| Estate Consignor | Julian Beaumont | `consignor@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #1102` |
| House Director (`admin`) | Victoria Sterling | `admin@luxeauctions.com` | `LuxeDemo2026!` | `Paddle #0001` |

> Tip: `LA-2026-001` (*Patek Philippe Ref. 5270P-001*) seeds with ~2m40s remaining so you can immediately test **anti-sniping soft close**, **proxy bidding**, and **final-10s watch-tick audio**. Run `python -m backend.seed --reset` anytime to refresh timers.

---

## Windows PowerShell Quick Start

### 1. Setup Backend & Seed Database (First Time)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r backend\requirements-dev.txt
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
.\.venv\Scripts\python.exe -m backend.seed --reset
```

### 2. Setup Frontend (First Time)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm install
```

### 3. Start Both Servers with One Command (Recommended)
Run the launcher from the project root (`run.py`, `start.bat`, or `start.ps1`) to stream both `[BACKEND]` and `[FRONTEND]` logs in a single terminal:

**Command Prompt or PowerShell (`start.bat`):**
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\start.bat

# Reset & re-seed the demo database with fresh live timers before starting:
.\start.bat --reset
```

**PowerShell (`start.ps1`):**
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\start.ps1

# Reset & re-seed before starting:
.\start.ps1 -Reset
```

**Directly via Python (`run.py`, stdlib only):**
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe run.py
.\.venv\Scripts\python.exe run.py --reset
```

- App URL: `http://localhost:5173`
- API Docs: `http://127.0.0.1:8000/docs`
- Health Check: `http://127.0.0.1:8000/healthz`
- Press **`Ctrl + C`** once to terminate both process trees cleanly (uses `taskkill /F /T /PID` on Windows so no orphan `node.exe` or `uvicorn` workers stay bound to ports `8000` or `5173`).

<details>
<summary><strong>Alternative: Manual 2-Terminal Start</strong></summary>

**Terminal 1 — Backend API (`http://127.0.0.1:8000`):**
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

**Terminal 2 — Frontend Dev Server (`http://localhost:5173`):**
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm run dev
```

Press **`Ctrl + C`** in each terminal window. If a background process remains bound to ports `8000` or `5173`:
```powershell
Get-NetTCPConnection -LocalPort 8000,5173 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```
</details>

### 4. Run Tests, Lint & Build
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
.\.venv\Scripts\python.exe -m pytest backend\tests -v
.\.venv\Scripts\python.exe -m ruff check backend

Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\frontend
npm run build
```

---

## Backend Database Architecture & Usage

### Connection Strings & Local Storage
- **Default local SQLite file:** `backend/luxe_auctions.db` (persistent WAL-mode SQLite file created automatically by Alembic migrations or app startup in dev).
- **Configured via `.env` (copy from `.env.example`):**
  ```env
  # Local Development (default SQLite)
  DATABASE_URL=sqlite+aiosqlite:///./backend/luxe_auctions.db

  # Docker / Production (PostgreSQL 16 + asyncpg)
  # DATABASE_URL=postgresql+asyncpg://luxe:luxe_secret@localhost:5432/luxe_auctions
  ```

### Complete Table Directory

| Table | Purpose | Key Relationships / Notes |
| --- | --- | --- |
| `users` | Accounts (`bidder`, `consignor`, `admin`), Argon2id `password_hash`, anonymized `paddle_handle` | Referenced by `lots`, `bids`, `proxy_bids`, `refresh_tokens`, `escrow_invoices`, `audit_logs` |
| `refresh_tokens` | DB-backed rotating refresh token families (`jti`, `family_id`, SHA-256 `token_hash`, `revoked_at`) | `FK user_id -> users.id`; reuse of any revoked token revokes the entire `family_id` |
| `lots` | All auction lots, estimates/prices (integer cents), 3D Vitrine metadata (`model_variant`, `model_url`, `model_palette_json`, `annotations_json`), optimistic `version`, soft-close timestamps | `FK consignor_id / high_bidder_id / winner_id -> users.id` |
| `lot_images` | Studio photography & uploaded images per lot | `FK lot_id -> lots.id` (`ON DELETE CASCADE`) |
| `provenance_events` | Chronological chain-of-ownership timeline records | `FK lot_id -> lots.id` (`ON DELETE CASCADE`) |
| `bids` | Immutable bid ledger (`sequence_no`, `amount_cents`, `status`, `is_auto`, `triggered_soft_close`, `client_request_id`) | Partial unique index `uq_bids_winning_amount` guarantees zero duplicate winning amounts |
| `proxy_bids` | Private auto-bid ceilings (`max_amount_cents`, `is_active`) | `UNIQUE(lot_id, bidder_id)`; never exposed to other bidders |
| `watchlist_items` | Saved lots per collector (`watchlists` alias in Admin DB API) | `UNIQUE(user_id, lot_id)` |
| `notifications` | Outbid, won, approval, and rejection alerts | `FK user_id -> users.id`, optional `FK lot_id -> lots.id` |
| `escrow_invoices` | Post-close mock settlement invoices (`hammer_price_cents`, 20% buyer's premium, shipping, `wire_reference`, `status`) (`invoices` alias in Admin DB API) | `UNIQUE(lot_id)`, `UNIQUE(invoice_number)` |
| `audit_logs` | Structured compliance/audit trail for auth, bids, soft-close extensions, approvals, closures, invoice payments, and DB resets | `FK actor_id -> users.id` (nullable for system lifecycle worker) |

### 4 Ways to View & Manage the Database

#### 1. Built-In Web UI — **Admin → Database Explorer**
1. Open `http://localhost:5173/`, click the top-right **Quick Demo Switcher**, and choose **House Director** (`admin@luxeauctions.com` / `LuxeDemo2026!`, `Paddle #0001`).
2. Click **Admin / DB** in the top glass HUD bar (or navigate to `http://localhost:5173/admin?tab=db`).
3. Browse every table with live row counts, search rows, toggle **Schema**, click **Refresh** to watch bids/proxy caps/invoices update live, click **CSV / JSON** to export (sensitive hashes automatically redacted), or click **Reset Demo Data** to re-seed fresh closing timers.
4. Direct Admin REST endpoints:
   - `GET /api/admin/db/tables`
   - `GET /api/admin/db/tables/{table_name}?limit=50&offset=0&search=`
   - `GET /api/admin/db/export/{table_name}?format=csv|json`
   - `POST /api/admin/db/reset-seed`

#### 2. PowerShell CLI Inspector (`backend/db_inspect.py`)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions

# List every table with live row & column counts
.\.venv\Scripts\python.exe -m backend.db_inspect

# Print full column schemas for all tables
.\.venv\Scripts\python.exe -m backend.db_inspect --schema

# Inspect recent rows of a specific table (hashes redacted automatically)
.\.venv\Scripts\python.exe -m backend.db_inspect --table bids --limit 20
.\.venv\Scripts\python.exe -m backend.db_inspect --table lots --schema
```

#### 3. External SQLite GUI Tools
Point either tool directly at `C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions\backend\luxe_auctions.db`:
- **DB Browser for SQLite** (https://sqlitebrowser.org/) — File → Open Database → browse tables or execute custom SQL.
- **VS Code SQLite Viewer** extension — click `backend/luxe_auctions.db` in the Explorer sidebar for live read-only inspection.

#### 4. Alembic Migrations, Seeding & PostgreSQL (`docker compose` / `psql`)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions

# Apply Alembic migrations
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head

# Idempotent seed (safe to re-run without duplicates)
.\.venv\Scripts\python.exe -m backend.seed

# Reset all tables & regenerate 12 lots with fresh live timers
.\.venv\Scripts\python.exe -m backend.seed --reset

# Docker PostgreSQL inspection via psql
docker compose up --build
docker compose exec db psql -U luxe -d luxe_auctions -c "\dt"
docker compose exec db psql -U luxe -d luxe_auctions -c "SELECT lot_number, status, current_price_cents, bid_count FROM lots ORDER BY lot_number;"
```

---

## Docker Compose (PostgreSQL 16 + Redis 7)
```powershell
Set-Location C:\Users\shail\OneDrive\Documents\Desktop\luxe-auctions
docker compose up --build
```
- Frontend: `http://localhost:8080`
- Backend API: `http://localhost:8000`
- Seed inside Docker: `docker compose exec backend python -m backend.seed`

## Key Environment Variables (`.env.example`)
- `DATABASE_URL` — `sqlite+aiosqlite:///./backend/luxe_auctions.db` (default) or `postgresql+asyncpg://...`
- `REDIS_URL` — optional Redis endpoint for multi-worker deployments
- `JWT_SECRET_KEY` — signing secret (must be overridden in production)
- `ENABLE_DEMO_LOGIN` — `true` for local evaluation, must be `false` in production
- `SOFT_CLOSE_WINDOW_SECONDS` (`30`) / `SOFT_CLOSE_EXTENSION_SECONDS` (`120`)
- `BUYERS_PREMIUM_BPS` (`2000` = 20%)
