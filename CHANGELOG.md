# Changelog

All notable changes to **LuxeAuctions** are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [1.1.0] — 2026-12-20

### Changed & Fixed
- **Daylight Museum UI Overhaul:** Transitioned the saleroom to a warm travertine & Tadao Ando poured-concrete daylight aesthetic across the Architectural Niche Catalog (`/`), Salon Floorplan (`/salon`), Evening Sale Stage (`/evening-sale`), and Lot Detail Monolith (`/lots/:id`), with honest `Enter 3D Vitrine` / `Inspect Lot` / `Submit Private Offer` CTAs and `3D` indicators gated on `lot.model_url`.
- **Collapsed Spatial Callout Pins & Studio PBR Lighting:** Replaced cluttered always-open labels with compact numbered brushed-bronze pins (`01`–`12`) that expand cleanly on hover/click, paired with procedural concrete formwork, travertine plinths, diagonal skylight shafts, and studio softbox `<Lightformer>` reflections.
- **In-Place 3D ↔ 3× Loupe Hero Toggle & Visible GLB Errors:** Defaulted lots with `.glb` models to `GlassVitrineCanvas`, enabled `[ 3× LOUPE ]` to toggle in-place between 2D `MuseumStudioStage` macro loupe and 3D WebGL (with `[ 3D ORBIT ]` returning to 3D), and added visible `console.error` + alert notices with `Retry 3D` in `VitrineErrorBoundary` and `GlassVitrineCanvas`.
- **`.glb` Binary MIME Fix:** Registered `mimetypes.add_type("model/gltf-binary", ".glb")` in `backend/main.py` before mounting `/static` so `/static/models/*.glb` assets consistently serve as `model/gltf-binary` on Windows.

## [2.0.0] — 2026-12-20

### Added
- **Live Evening Sale Stage (`/evening-sale` & `/ws/evening-sale`):** Real-time synchronized Geneva auctioneer rostrum with escalating stage calls (`On The Block`, `Going Once`, `Going Twice`, `Fair Warning`, `Hammer Down`, `Passed`), live paddle flashes, atomic hammer settlement, Web Audio call cues, and queue progression (`backend/routers/evening_sale.py`).
- **Explainable Valuation & Historical Comps (`backend/valuation_engine.py`):** Computes matched comparable auction sales (`comparable_sales`), projected hammer range, confidence score (`0–100`), and itemized factor attribution exposed via `GET /api/v1/lots/{id}/valuation` and `ValuationCompsPanel`.
- **Private Treaty Negotiation Desk (`backend/routers/private_treaty.py`):** Post-sale offer/counter/accept/withdraw workflow on `passed` lots with 10% escrow hold reservation, automatic competing-hold release, atomic `sold` settlement, and SHA-256 certificate issuance.
- **Tamper-Evident SHA-256 Audit Hash-Chain (`backend/audit.py`):** Chained `chain_seq`, `prev_hash`, and `entry_hash` digests across all audit log writes with live verification endpoint `GET /api/admin/audit/verify` and Admin Console verifier UI.
- **3D `.GLB` Authoring & Raycast Spatial Pin Editor (`backend/routers/lot_media.py`):** Validated glTF 2.0 binary `.glb` uploads (`POST`/`DELETE /api/v1/lots/{id}/model`, max 20 MB, served at `/static/models/`), bounding-box plinth normalization + nested sub-mesh `X-Ray`/`Explode` in `GlbModelLoader`, and interactive Three.js raycast pin creation/editing/deletion (`PUT /api/v1/lots/{id}/annotations`).
- **3× Optical Macro Loupe & Side-by-Side Lot Comparison:** `MacroLoupe` cursor/touch 3× zoom lens in `LotDetailPage` studio gallery, plus `CompareContext` + `CompareDrawer` (max 3 lots in `sessionStorage`, active FX pricing, All-In Buyer's Premium, Valuation Confidence, Reserve, Bid Count, and Live Countdown) integrated across `LotCard`, `LotPreviewCard`, `LotDetailPage`, and `Ctrl + K` Command Palette.
- **Split-Origin Cloud Hardening & E2E Tooling:** Support for `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` (`https://` + `wss://`) with automatic same-origin fallback, Playwright E2E smoke script (`frontend/scripts/e2e_smoke.mjs`), 5-view visual showcase script (`frontend/scripts/capture_showcase.mjs`), `docs/DEPLOYMENT_CHECKLIST.md`, and updated `docs/LuxeAuctions.postman_collection.json` (v2.0).

## [1.0.0] — 2026-12-19

### Added
- **Interactive Lot Location Explorer (`/`):** Full-bleed Colewest-inspired landing view with instant switching between a 4-wing **Architectural Salon Floorplan** (`Horology Vault`, `Coachworks Pavilion`, `High Jewelry Salon`, `Fine Art Gallery`) and an equirectangular **Global Vaults Vector Map**, complete with pan/zoom, pointer parallax, floating preview cards, live WebSocket pin updates, and a Consignor/Admin mini-map placement picker.
- **3D Glass Vitrine & Web Audio:** Lazy-loaded React Three Fiber / Three.js inspection showcase (`X-Ray`, `Explode`, `Labels`, `Auto-Rotate`, `Reset`) wrapped in `VitrineErrorBoundary` with procedural models, `.GLB` extensibility, and zero-dependency Web Audio saleroom acoustics.
- **Atomic Auction Engine & Escrow Ledger:** Dual-layer locking (SQLite WAL `BEGIN IMMEDIATE` / PostgreSQL `SELECT FOR UPDATE` + CAS `version` updates), proxy auto-bidding, anti-sniping soft close (+2m inside 30s), immutable double-entry `ledger_entries`, **10% refundable bid holds**, HTTP `402` buying-power enforcement, credit increase workflow, and marginal **tiered Buyer's Premium** (25% / 20% / 15%).
- **Cryptographic Certificates & Fulfillment:** Deterministic **SHA-256** provenance certificates stored in `certificates`, public `/verify/:hash` verification page, pure-Python PDF export (`GET /api/certificates/{hash}/pdf` via `fpdf2`), and 4-stage post-win fulfillment tracking.
- **Event-Driven Webhooks & Multi-Worker Redis Pub/Sub:** HMAC-SHA256 signed outbound webhooks (`bid.placed`, `lot.extended`, `lot.closed`, `risk.flagged`) with SSRF protection, 3-attempt exponential backoff, Admin delivery inspector, and optional Redis Pub/Sub fan-out in `backend/ws_manager.py`.
- **Security & Compliance:** Argon2id passwords, rotating refresh token families with reuse detection, pure-Python **RFC-6238 TOTP MFA** (`X-MFA-Code` step-up for bids ≥ `$1M` and admin force-closes), inline SVG QR setup, deterministic **Shill-Risk Engine**, and Bandit SAST CI scanning.
- **Observability, Benchmarks & DX:** `X-Request-ID` middleware, structured JSON logs, Prometheus `GET /metrics`, Admin Telemetry & Database Explorer tabs, `backend/benchmark.py` (`BENCHMARKS.md`), `docs/adr/`, single-command Windows launcher (`run.py`, `start.bat`, `start.ps1`), multi-currency FX toggle (`USD | EUR | GBP | CHF | JPY`), global `Ctrl+K` Command Palette, Vitest unit tests, and Render/Vercel deployment blueprints.
