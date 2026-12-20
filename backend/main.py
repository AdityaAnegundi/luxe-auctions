"""FastAPI application entrypoint for LuxeAuctions."""

import asyncio
import contextlib
import logging
import mimetypes
import time
import uuid
from typing import AsyncGenerator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.config import IMAGES_DIR, MODELS_DIR, STATIC_DIR, UPLOADS_DIR, get_settings
from backend.database import dispose_engine, init_schema, utc_now
from backend.lifecycle import lifecycle_loop
from backend.observability import telemetry
from backend.routers import (
    admin,
    admin_db,
    auth,
    consignor,
    dashboard,
    evening_sale,
    extras,
    lot_media,
    lots,
    private_treaty,
    webhooks_admin,
    ws,
)
from backend.simulator import simulator
from backend.webhooks import drain_pending_webhooks
from backend.ws_manager import ws_manager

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
    MODELS_DIR.mkdir(parents=True, exist_ok=True)

    # Ensure schema exists in local dev if migrations weren't run yet.
    if not settings.is_production:
        await init_schema()

    stop_event = asyncio.Event()
    await ws_manager.start_pubsub()
    worker_task = None
    if settings.enable_lifecycle_worker:
        worker_task = asyncio.create_task(
            lifecycle_loop(stop_event, tick_seconds=settings.lifecycle_tick_seconds)
        )
    try:
        yield
    finally:
        stop_event.set()
        await simulator.stop_all()
        if worker_task is not None:
            worker_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await worker_task
        await ws_manager.stop_pubsub()
        await drain_pending_webhooks()
        await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    # Windows may associate .glb with text/plain. Serve binary glTF consistently.
    mimetypes.add_type("model/gltf-binary", ".glb")
    app = FastAPI(
        title="LuxeAuctions API",
        version="2.0.0",
        description="Real-time luxury auction house API for fine watches, collector cars, rare art, and heritage jewelry.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )

    @app.middleware("http")
    async def observability_and_security_headers(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
        t0 = time.perf_counter()
        response = await call_next(request)
        duration_ms = (time.perf_counter() - t0) * 1000.0
        response.headers["X-Request-ID"] = req_id
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        if request.url.path != "/metrics":
            telemetry.record_request(
                request_id=req_id,
                method=request.method,
                path=request.url.path,
                status_code=response.status_code,
                duration_ms=duration_ms,
            )
        return response

    STATIC_DIR.mkdir(parents=True, exist_ok=True)
    IMAGES_DIR.mkdir(parents=True, exist_ok=True)
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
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
    app.include_router(lot_media.router, prefix=prefix)
    app.include_router(dashboard.router, prefix=prefix)
    app.include_router(consignor.router, prefix=prefix)
    app.include_router(admin.router, prefix=prefix)
    app.include_router(evening_sale.router)
    app.include_router(private_treaty.router)
    app.include_router(admin.audit_root_router)
    app.include_router(admin_db.router)
    app.include_router(webhooks_admin.router)
    app.include_router(extras.router)
    app.include_router(ws.router)

    return app


app = create_app()
