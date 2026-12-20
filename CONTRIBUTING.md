# Contributing to LuxeAuctions

Thank you for your interest in contributing to LuxeAuctions!

## Local Setup
```powershell
# Backend (Python 3.9+ locally; CI & Docker run Python 3.12)
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r backend\requirements-dev.txt
.\.venv\Scripts\python.exe -m alembic -c backend\alembic.ini upgrade head
.\.venv\Scripts\python.exe -m backend.seed --reset

# Frontend (Node 20+)
Set-Location frontend
npm install
Set-Location ..

# Start both servers in one terminal
.\start.bat    # or .\start.ps1
```

## Engineering Expectations
- **Python 3.9 Compatibility:** Use `typing.Optional`, `List`, `Dict`, `Tuple` annotations in `backend/` and `run.py`.
- **Database Integrity:** Every schema change requires an Alembic migration under `backend/alembic/versions/` with `render_as_batch=True` compatibility for SQLite and PostgreSQL.
- **Monetary Values:** Always store and compute amounts in integer cents (never floating point).
- **Tests Required:** Add pytest coverage for new backend logic/invariants and Vitest tests for pure frontend domain math.

## Verification Checklist Before Opening a PR
```powershell
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m bandit -r backend -x backend\tests -ll
.\.venv\Scripts\python.exe -m pytest backend\tests -v
Set-Location frontend; npm test; npm run build
```

## Commit Conventions
Use concise [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `perf:`, `security:`, `test:`, `docs:`, `chore:`.
