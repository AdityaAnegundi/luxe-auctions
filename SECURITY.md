# Security Policy

## Reporting a Vulnerability
If you discover a security vulnerability in LuxeAuctions, please **do not** open a public GitHub issue. Report it privately via email or GitHub Security Advisories with:
1. A concise description of the issue and potential impact.
2. Minimal reproduction steps or a proof-of-concept request.
3. Affected endpoint(s) or commit SHA.

We aim to acknowledge reports within 48 hours and release a fix promptly.

## Implemented Security Controls
- **Authentication & Passwords:** Argon2id password hashing (`argon2-cffi`), short-lived JWT access tokens, and opaque SHA-256 hashed refresh tokens with **rotation and full-family reuse revocation**.
- **Two-Factor Authentication (RFC-6238):** Pure-Python TOTP MFA (`backend/totp.py`) with constant-time `hmac.compare_digest` verification and optional step-up enforcement (`X-MFA-Code`) for bids ≥ `$1,000,000` and Admin force-close operations.
- **Concurrency & Financial Integrity:** SQLite WAL `BEGIN IMMEDIATE` / PostgreSQL `SELECT ... FOR UPDATE`, optimistic CAS `version` updates, `UNIQUE(lot_id, sequence_no)`, partial unique winning-bid index (`uq_bids_winning_amount`), integer-cent arithmetic only, and atomic double-entry escrow hold/release invariants.
- **Webhook SSRF & Signing:** Outbound webhook URLs reject non-HTTP(S) schemes, link-local/metadata/RFC1918 private IPs, and loopback in production; every payload is signed with `X-Luxe-Signature: sha256=<hmac_hex>`.
- **Data Exposure & Redaction:** Sensitive columns (`password_hash`, `token_hash`, `totp_secret`, `secret`) are automatically redacted in the Admin Database Explorer API and CSV/JSON exports. Private reserves and proxy ceilings are never serialized to other bidders.
- **Upload Validation & Rate Limiting:** Image uploads verify both extension and magic-byte headers; sliding-window rate limits guard auth and bidding endpoints; CI runs **Ruff** and **Bandit SAST** on every push.
- **Production Guardrails:** Startup fails fast if `ENVIRONMENT=production` with the placeholder `JWT_SECRET_KEY` or `ENABLE_DEMO_LOGIN=true`.
