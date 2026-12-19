"""FastAPI application entrypoint for LuxeAuctions."""

import asyncio
import contextlib
import logging
from typing import AsyncGenerator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.config import IMAGES_DIR, STATIC_DIR, UPLOADS_DIR, get_settings
from backend.database import dispose_engine, init_schema, utc_now
from backend.lifecycle import lifecycle_loop
from backend.routers import admin, admin_db, auth, consignor, dashboard, lots, ws

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    settings = get_settings()
    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

    # Ensure schema exists in local dev if migrations weren't run yet.
    if not settings.is_production:
        await init_schema()

    stop_event = asyncio.Event()
    worker_task = None
    if settings.enable_lifecycle_worker:
        worker_task = asyncio.create_task(
            lifecycle_loop(stop_event, tick_seconds=settings.lifecycle_tick_seconds)
        )
    try:
        yield
    finally:
        stop_event.set()
        if worker_task is not None:
            worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await worker_task
        await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="LuxeAuctions API",
        version="1.0.0",
        description="Real-time luxury auction house API for fine watches, collector cars, rare art, and heritage jewelry.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")

    @app.get("/healthz", tags=["system"])
    async def healthz() -> dict:
        return {
            "status": "ok",
            "service": "luxe-auctions",
            "environment": settings.environment,
            "server_now": utc_now().isoformat(),
        }

    prefix = settings.api_prefix
    app.include_router(auth.router, prefix=prefix)
    app.include_router(lots.router, prefix=prefix)
    app.include_router(dashboard.router, prefix=prefix)
    app.include_router(consignor.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)
    app.include_router(admin_db.router)
    app.include_router(ws.router)

    return app


app = create_app()
