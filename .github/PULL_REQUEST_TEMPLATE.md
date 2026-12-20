## Summary
Describe what changed and why.

## Checklist
- [ ] Python 3.9+ typing compatibility preserved in `backend/`
- [ ] Alembic migration added if ORM models changed
- [ ] `ruff check backend` passes
- [ ] `bandit -r backend -x backend/tests -ll` passes
- [ ] `pytest backend/tests -v` passes
- [ ] Frontend `npm test` and `npm run build` pass
