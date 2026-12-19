"""Async SQLAlchemy 2.0 engine, session management, and dual SQLite/PostgreSQL locking."""

from contextlib import contextmanager
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any, AsyncGenerator, Iterator, Optional

from sqlalchemy import DateTime, event
from sqlalchemy.engine import Dialect
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.pool import NullPool
from sqlalchemy.types import TypeDecorator

from backend.config import get_settings

# Controls whether SQLite begins the next transaction with BEGIN IMMEDIATE
# so concurrent writers serialize before reading lot rows (preventing upgrade deadlocks).
_use_immediate_begin: ContextVar[bool] = ContextVar("use_immediate_begin", default=False)


class Base(DeclarativeBase):
    """Declarative base for all ORM models."""


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC DateTime portable across SQLite and PostgreSQL.

    SQLite strips tzinfo when reading DateTime values back; this decorator
    normalizes writes to UTC and re-attaches timezone.utc on read.
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    def process_result_value(self, value: Optional[datetime], dialect: Dialect) -> Optional[datetime]:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


def utc_now() -> datetime:
    """Return current UTC timestamp (Python 3.9+ compatible)."""
    return datetime.now(timezone.utc)


@contextmanager
def immediate_write_mode() -> Iterator[None]:
    """Request SQLite BEGIN IMMEDIATE for transactions started inside this block."""
    token = _use_immediate_begin.set(True)
    try:
        yield
    finally:
        _use_immediate_begin.reset(token)


def build_async_engine(database_url: Optional[str] = None, use_null_pool: bool = False) -> AsyncEngine:
    url = database_url or get_settings().database_url
    is_sqlite = url.startswith("sqlite")

    kwargs: dict = {
        "echo": False,
        "future": True,
    }
    if is_sqlite:
        kwargs["connect_args"] = {"timeout": 30.0}
        if use_null_pool or ":memory:" in url:
            kwargs["poolclass"] = NullPool
    else:
        kwargs["pool_pre_ping"] = True
        kwargs["pool_size"] = 10
        kwargs["max_overflow"] = 20

    engine = create_async_engine(url, **kwargs)

    if is_sqlite:
        @event.listens_for(engine.sync_engine, "connect")
        def _configure_sqlite(dbapi_connection: Any, connection_record: Any) -> None:
            # Let SQLAlchemy emit explicit BEGIN / BEGIN IMMEDIATE statements.
            dbapi_connection.isolation_level = None
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=10000")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA synchronous=NORMAL")
            cursor.close()

        @event.listens_for(engine.sync_engine, "begin")
        def _sqlite_begin(conn: Any) -> None:
            if _use_immediate_begin.get():
                conn.exec_driver_sql("BEGIN IMMEDIATE")
            else:
                conn.exec_driver_sql("BEGIN")

    return engine


_engine: Optional[AsyncEngine] = None
_session_factory: Optional[async_sessionmaker] = None


def get_engine() -> AsyncEngine:
    global _engine
    if _engine is None:
        _engine = build_async_engine()
    return _engine


def get_session_factory() -> async_sessionmaker:
    global _session_factory
    if _session_factory is None:
        _session_factory = async_sessionmaker(
            bind=get_engine(),
            class_=AsyncSession,
            expire_on_commit=False,
            autoflush=False,
        )
    return _session_factory


def configure_database(engine: AsyncEngine) -> None:
    """Override the module-level engine/session factory (used by test fixtures)."""
    global _engine, _session_factory
    _engine = engine
    _session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


async def dispose_engine() -> None:
    global _engine, _session_factory
    if _engine is not None:
        await _engine.dispose()
    _engine = None
    _session_factory = None


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    session_factory = get_session_factory()
    async with session_factory() as session:
        try:
            yield session
        except Exception:
            if session.in_transaction():
                await session.rollback()
            raise


async def init_schema(engine: Optional[AsyncEngine] = None) -> None:
    """Create all tables (convenience for tests; production uses Alembic)."""
    import backend.models  # noqa: F401

    target = engine or get_engine()
    async with target.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
