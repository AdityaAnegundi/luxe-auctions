"""Shared pytest fixtures using an isolated WAL-mode SQLite file per test."""

import os
from datetime import timedelta
from pathlib import Path
from typing import Dict, Optional

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from backend.config import get_settings
from backend.database import (
    build_async_engine,
    configure_database,
    dispose_engine,
    get_session_factory,
    init_schema,
    utc_now,
)
from backend.main import create_app
from backend.models import Lot, User
from backend.rate_limit import rate_limiter
from backend.security import create_access_token, hash_password
from backend.webhooks import drain_pending_webhooks


@pytest.fixture(autouse=True)
def _reset_env_and_caches(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "test")
    monkeypatch.setenv("ENABLE_LIFECYCLE_WORKER", "false")
    monkeypatch.setenv("ENABLE_DEMO_LOGIN", "true")
    monkeypatch.setenv("AUTH_RATE_LIMIT_PER_MINUTE", "100")
    monkeypatch.setenv("BID_RATE_LIMIT_PER_MINUTE", "100")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest_asyncio.fixture
async def db_engine(tmp_path: Path, monkeypatch):
    db_file = tmp_path / "test_luxe.db"
    url = "sqlite+aiosqlite:///" + db_file.as_posix()
    monkeypatch.setenv("DATABASE_URL", url)
    get_settings.cache_clear()

    engine = build_async_engine(url)
    configure_database(engine)
    await init_schema(engine)
    await rate_limiter.reset()
    yield engine
    await drain_pending_webhooks()
    await dispose_engine()
    if db_file.exists():
        os.remove(db_file)


@pytest_asyncio.fixture
async def app(db_engine):
    return create_app()


@pytest_asyncio.fixture
async def client(app):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac


async def create_user(
    email: str,
    password: str = "StrongPass123!",
    full_name: str = "Test Collector",
    role: str = "bidder",
    paddle_handle: Optional[str] = None,
) -> User:
    session_factory = get_session_factory()
    pw_hash = await hash_password(password)
    handle = paddle_handle or "Paddle #{}".format(abs(hash(email)) % 9000 + 1000)
    async with session_factory() as session:
        user = User(
            email=email.lower(),
            password_hash=pw_hash,
            full_name=full_name,
            paddle_handle=handle,
            role=role,
            is_active=True,
        )
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user


def auth_headers(user: User) -> Dict[str, str]:
    token = create_access_token(user)
    return {"Authorization": "Bearer {}".format(token)}


async def create_live_lot(
    consignor_id: str,
    lot_number: str = "LA-TEST-001",
    starting_price_cents: int = 100_000,
    reserve_price_cents: Optional[int] = 150_000,
    ends_in_seconds: int = 3600,
    status: str = "live",
    category: str = "watches",
) -> Lot:
    now = utc_now()
    session_factory = get_session_factory()
    async with session_factory() as session:
        lot = Lot(
            lot_number=lot_number,
            title="Test Chronometer {}".format(lot_number),
            subtitle="Precision Auction Lot",
            maker="Maison Test",
            year_label="2024",
            category=category,
            description="Authentic museum-grade test lot for automated verification.",
            consignor_id=consignor_id,
            status=status,
            estimate_low_cents=starting_price_cents,
            estimate_high_cents=starting_price_cents * 2,
            starting_price_cents=starting_price_cents,
            reserve_price_cents=reserve_price_cents,
            current_price_cents=0,
            reserve_met=(reserve_price_cents is None),
            starts_at=now - timedelta(hours=1),
            ends_at=now + timedelta(seconds=ends_in_seconds),
            original_ends_at=now + timedelta(seconds=ends_in_seconds),
        )
        session.add(lot)
        await session.commit()
        await session.refresh(lot)
        return lot
