"""Public certificate verification/PDF, live Saleroom Simulator, and Prometheus /metrics."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import PlainTextResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.certificates import fetch_certificate_verification, render_certificate_pdf
from backend.config import get_settings
from backend.database import get_db
from backend.models import Lot
from backend.observability import telemetry
from backend.schemas import SimulateRequest
from backend.simulator import simulator
from backend.ws_manager import ws_manager

router = APIRouter(tags=["certificates-telemetry-simulator"])


@router.get("/api/certificates/{cert_hash}")
async def verify_certificate(
    cert_hash: str,
    session: AsyncSession = Depends(get_db),
) -> dict:
    data = await fetch_certificate_verification(session, cert_hash.strip().lower())
    if data is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Certificate hash not found in the LuxeAuctions registry.",
        )
    return data


@router.get("/api/certificates/{cert_hash}/pdf")
async def download_certificate_pdf(
    cert_hash: str,
    session: AsyncSession = Depends(get_db),
) -> Response:
    data = await fetch_certificate_verification(session, cert_hash.strip().lower())
    if data is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Certificate hash not found in the LuxeAuctions registry.",
        )
    pdf_bytes = render_certificate_pdf(data)
    filename = "LuxeAuctions_Certificate_{}.pdf".format(data["lot_number"])
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'inline; filename="{}"'.format(filename)},
    )


@router.get("/api/lots/{lot_id}/simulate")
async def get_simulator_status(lot_id: str) -> dict:
    return simulator.status(lot_id)


@router.post("/api/lots/{lot_id}/simulate")
async def control_simulator(
    lot_id: str,
    payload: SimulateRequest,
    session: AsyncSession = Depends(get_db),
) -> dict:
    settings = get_settings()
    if not settings.enable_demo_login and settings.is_production:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Saleroom simulation is disabled in production mode.",
        )

    action = payload.action.lower().strip()
    if action == "stop":
        return await simulator.stop(lot_id)

    lot = await session.scalar(select(Lot).where(Lot.id == lot_id))
    if lot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lot not found.")
    if lot.status != "live":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Saleroom simulator can only run on live lots.",
        )
    return await simulator.start(lot_id, intensity=payload.intensity)


@router.get("/metrics", response_class=PlainTextResponse)
async def prometheus_metrics() -> PlainTextResponse:
    body = telemetry.render_prometheus(ws_manager.stats())
    return PlainTextResponse(content=body, media_type="text/plain; version=0.0.4; charset=utf-8")
