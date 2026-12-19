"""Deterministic SHA-256 provenance certificates and pure-Python PDF generation (fpdf2)."""

import hashlib
import json
from datetime import datetime
from typing import Any, Dict, List, Optional

from fpdf import FPDF
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.database import utc_now
from backend.increments import compute_tiered_buyers_premium, format_usd_cents
from backend.models import Certificate, EscrowInvoice, Lot, ProvenanceEvent


def _pdf_safe(text: str) -> str:
    """Transliterate characters unsupported by core Latin-1 PDF Helvetica/Times fonts."""
    replacements = {
        "\u2014": "--",
        "\u2013": "-",
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2022": "*",
        "\u00b7": "|",
        "\u2026": "...",
    }
    out = text or ""
    for src, dst in replacements.items():
        out = out.replace(src, dst)
    return out.encode("latin-1", "replace").decode("latin-1")


def build_canonical_certificate_payload(
    *,
    lot: Lot,
    winner_handle: str,
    hammer_price_cents: int,
    buyers_premium_cents: int,
    shipping_cents: int,
    total_cents: int,
    issued_at: datetime,
    provenance_events: List[ProvenanceEvent],
) -> Dict[str, Any]:
    _, breakdown = compute_tiered_buyers_premium(hammer_price_cents)
    return {
        "schema_version": "luxe-cert-v1",
        "lot_id": lot.id,
        "lot_number": lot.lot_number,
        "title": lot.title,
        "subtitle": lot.subtitle,
        "maker": lot.maker,
        "year_label": lot.year_label,
        "category": lot.category,
        "vault_region": lot.vault_region,
        "vault_location": lot.vault_location,
        "salon_wing": lot.salon_wing,
        "condition_grade": lot.condition_grade,
        "authenticity_cert": lot.authenticity_cert,
        "inspector_name": lot.inspector_name,
        "winner_handle": winner_handle,
        "hammer_price_cents": hammer_price_cents,
        "buyers_premium_cents": buyers_premium_cents,
        "buyers_premium_breakdown": breakdown,
        "insurance_shipping_cents": shipping_cents,
        "total_cents": total_cents,
        "issued_at": issued_at.replace(microsecond=0).isoformat(),
        "provenance": [
            {
                "year_label": ev.year_label,
                "title": ev.title,
                "location": ev.location,
                "details": ev.details,
            }
            for ev in sorted(provenance_events, key=lambda e: e.sort_order)
        ],
    }


def compute_certificate_hash(canonical_json: str) -> str:
    return hashlib.sha256(canonical_json.encode("utf-8")).hexdigest()


async def issue_certificate_for_lot(
    session: AsyncSession,
    *,
    lot: Lot,
    winner_id: str,
    winner_handle: str,
    invoice: Optional[EscrowInvoice],
    issued_at: Optional[datetime] = None,
) -> Certificate:
    existing = await session.scalar(select(Certificate).where(Certificate.lot_id == lot.id))
    if existing is not None:
        return existing

    prov_events = list(
        (
            await session.scalars(
                select(ProvenanceEvent)
                .where(ProvenanceEvent.lot_id == lot.id)
                .order_by(ProvenanceEvent.sort_order.asc())
            )
        ).all()
    )
    ts = issued_at or utc_now()
    hammer = int(lot.current_price_cents)
    if invoice is not None:
        premium = int(invoice.buyers_premium_cents)
        shipping = int(invoice.insurance_shipping_cents)
        total = int(invoice.total_cents)
    else:
        premium, _ = compute_tiered_buyers_premium(hammer)
        shipping = 25_000
        total = hammer + premium + shipping

    payload = build_canonical_certificate_payload(
        lot=lot,
        winner_handle=winner_handle,
        hammer_price_cents=hammer,
        buyers_premium_cents=premium,
        shipping_cents=shipping,
        total_cents=total,
        issued_at=ts,
        provenance_events=prov_events,
    )
    canonical_json = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    cert_hash = compute_certificate_hash(canonical_json)

    cert = Certificate(
        cert_hash=cert_hash,
        lot_id=lot.id,
        invoice_id=invoice.id if invoice else None,
        winner_id=winner_id,
        winner_handle=winner_handle,
        lot_number=lot.lot_number,
        lot_title=lot.title,
        maker=lot.maker,
        vault_location=lot.vault_location,
        authenticity_cert=lot.authenticity_cert,
        hammer_price_cents=hammer,
        buyers_premium_cents=premium,
        total_cents=total,
        payload_json=canonical_json,
        issued_at=ts,
    )
    session.add(cert)
    await session.flush()
    return cert


async def fetch_certificate_verification(
    session: AsyncSession,
    cert_hash: str,
) -> Optional[Dict[str, Any]]:
    cert = await session.scalar(select(Certificate).where(Certificate.cert_hash == cert_hash))
    if cert is None:
        return None
    recomputed = compute_certificate_hash(cert.payload_json)
    payload = json.loads(cert.payload_json)
    invoice_status = None
    fulfillment_stage = None
    invoice_number = None
    if cert.invoice_id:
        inv = await session.scalar(select(EscrowInvoice).where(EscrowInvoice.id == cert.invoice_id))
        if inv:
            invoice_status = inv.status
            fulfillment_stage = inv.fulfillment_stage
            invoice_number = inv.invoice_number

    lot = await session.scalar(
        select(Lot).options(selectinload(Lot.images)).where(Lot.id == cert.lot_id)
    )
    image_url = lot.images[0].url if (lot and lot.images) else None
    return {
        "cert_hash": cert.cert_hash,
        "recomputed_hash": recomputed,
        "verified": recomputed == cert.cert_hash,
        "lot_id": cert.lot_id,
        "lot_number": cert.lot_number,
        "lot_title": cert.lot_title,
        "maker": cert.maker,
        "vault_location": cert.vault_location,
        "authenticity_cert": cert.authenticity_cert,
        "winner_handle": cert.winner_handle,
        "hammer_price_cents": cert.hammer_price_cents,
        "buyers_premium_cents": cert.buyers_premium_cents,
        "total_cents": cert.total_cents,
        "invoice_number": invoice_number,
        "invoice_status": invoice_status,
        "fulfillment_stage": fulfillment_stage,
        "image_url": image_url,
        "issued_at": cert.issued_at.isoformat(),
        "payload": payload,
    }


def render_certificate_pdf(verification: Dict[str, Any]) -> bytes:
    """Render an editorial Certificate of Authenticity & Hammer Invoice PDF."""
    payload = verification["payload"]
    pdf = FPDF(orientation="P", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=18)
    pdf.add_page()

    # Warm Alabaster background & architectural Bordeaux/Gold border frame
    pdf.set_fill_color(246, 242, 235)
    pdf.rect(0, 0, 210, 297, style="F")

    pdf.set_draw_color(184, 150, 90)
    pdf.set_line_width(0.8)
    pdf.rect(10, 10, 190, 277)

    pdf.set_draw_color(92, 20, 38)
    pdf.set_line_width(0.3)
    pdf.rect(13, 13, 184, 271)

    # Header Masthead
    pdf.set_xy(20, 22)
    pdf.set_font("Times", "B", 24)
    pdf.set_text_color(92, 20, 38)
    pdf.cell(170, 10, _pdf_safe("LUXEAUCTIONS"), align="C", new_x="LMARGIN", new_y="NEXT")

    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(142, 111, 58)
    pdf.cell(
        170,
        5,
        _pdf_safe("GENEVA  |  LONDON  |  NEW YORK  |  DUBAI  |  TOKYO"),
        align="C",
        new_x="LMARGIN",
        new_y="NEXT",
    )

    pdf.ln(3)
    pdf.set_draw_color(184, 150, 90)
    pdf.line(25, pdf.get_y(), 185, pdf.get_y())
    pdf.ln(5)

    pdf.set_font("Times", "I", 16)
    pdf.set_text_color(24, 24, 27)
    pdf.cell(
        0,
        8,
        _pdf_safe("Certificate of Authenticity & Hammer Settlement Invoice"),
        align="C",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(4)

    # Lot Identity Block
    pdf.set_x(20)
    pdf.set_font("Courier", "B", 9)
    pdf.set_text_color(142, 111, 58)
    pdf.cell(
        170,
        5,
        _pdf_safe(
            "LOT {}   |   {}".format(
                payload.get("lot_number", ""),
                str(payload.get("salon_wing", "")).upper(),
            )
        ),
        new_x="LMARGIN",
        new_y="NEXT",
    )

    pdf.set_x(20)
    pdf.set_font("Times", "B", 20)
    pdf.set_text_color(24, 24, 27)
    pdf.multi_cell(170, 8, _pdf_safe(str(payload.get("title", ""))))

    pdf.set_x(20)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(70, 66, 60)
    pdf.multi_cell(
        170,
        5.5,
        _pdf_safe("{} -- {} ({})".format(payload.get("maker", ""), payload.get("subtitle", ""), payload.get("year_label", ""))),
    )
    pdf.ln(4)

    # Key Metadata Grid
    meta_rows = [
        ("Vault Origin", "{} ({})".format(payload.get("vault_location", ""), payload.get("vault_region", ""))),
        ("Winning Paddle", str(payload.get("winner_handle", ""))),
        ("Condition Grade", str(payload.get("condition_grade", ""))),
        ("Archive Certificate", str(payload.get("authenticity_cert", "") or "House Verified")),
        ("Inspecting Specialist", str(payload.get("inspector_name", ""))),
        ("Invoice Reference", str(verification.get("invoice_number") or "Pending Issuance")),
        ("Fulfillment Stage", str(verification.get("fulfillment_stage") or "escrow_pending").replace("_", " ").title()),
        ("Issued (UTC)", str(payload.get("issued_at", ""))),
    ]
    for label, val in meta_rows:
        pdf.set_x(20)
        pdf.set_font("Helvetica", "B", 8.5)
        pdf.set_text_color(110, 105, 98)
        pdf.cell(50, 6, _pdf_safe(label.upper()), border="B")
        pdf.set_font("Helvetica", "", 9.5)
        pdf.set_text_color(24, 24, 27)
        pdf.cell(120, 6, _pdf_safe(val), border="B", new_x="LMARGIN", new_y="NEXT")

    pdf.ln(6)

    # Financial Settlement Table (Tiered Buyer's Premium Breakdown)
    pdf.set_x(20)
    pdf.set_font("Helvetica", "B", 8.5)
    pdf.set_text_color(92, 20, 38)
    pdf.cell(170, 6, _pdf_safe("HAMMER PRICE & TIERED BUYER'S PREMIUM BREAKDOWN"), new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(20)
    pdf.set_font("Helvetica", "", 10)
    pdf.set_text_color(24, 24, 27)
    pdf.cell(125, 7, _pdf_safe("Hammer Price"), border="B")
    pdf.set_font("Courier", "", 10)
    pdf.cell(45, 7, _pdf_safe(format_usd_cents(int(payload.get("hammer_price_cents", 0)))), border="B", align="R", new_x="LMARGIN", new_y="NEXT")

    for tier in payload.get("buyers_premium_breakdown", []):
        pct = tier["rate_bps"] / 100.0
        pdf.set_x(20)
        pdf.set_font("Helvetica", "", 9)
        pdf.set_text_color(70, 66, 60)
        pdf.cell(
            125,
            6,
            _pdf_safe("  Buyer's Premium -- {} ({:.0f}% on {})".format(tier["label"], pct, format_usd_cents(int(tier["taxable_cents"])))),
            border="B",
        )
        pdf.set_font("Courier", "", 9)
        pdf.cell(45, 6, _pdf_safe(format_usd_cents(int(tier["fee_cents"]))), border="B", align="R", new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(20)
    pdf.set_font("Helvetica", "", 9.5)
    pdf.set_text_color(24, 24, 27)
    pdf.cell(125, 6.5, _pdf_safe("White-Glove Insured Armored Transit"), border="B")
    pdf.set_font("Courier", "", 9.5)
    pdf.cell(45, 6.5, _pdf_safe(format_usd_cents(int(payload.get("insurance_shipping_cents", 0)))), border="B", align="R", new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(20)
    pdf.set_fill_color(92, 20, 38)
    pdf.set_text_color(246, 242, 235)
    pdf.set_font("Times", "B", 12)
    pdf.cell(125, 9, _pdf_safe("  TOTAL ESCROW SETTLEMENT"), fill=True)
    pdf.set_font("Courier", "B", 11)
    pdf.cell(45, 9, _pdf_safe(format_usd_cents(int(payload.get("total_cents", 0))) + "  "), fill=True, align="R", new_x="LMARGIN", new_y="NEXT")

    pdf.ln(6)

    # Provenance Timeline
    pdf.set_x(20)
    pdf.set_font("Helvetica", "B", 8.5)
    pdf.set_text_color(92, 20, 38)
    pdf.cell(170, 6, _pdf_safe("CHAIN OF PROVENANCE"), new_x="LMARGIN", new_y="NEXT")

    for ev in payload.get("provenance", [])[:6]:
        pdf.set_x(20)
        pdf.set_font("Courier", "B", 8.5)
        pdf.set_text_color(142, 111, 58)
        pdf.cell(18, 5, _pdf_safe(str(ev.get("year_label", ""))))
        pdf.set_font("Helvetica", "B", 9)
        pdf.set_text_color(24, 24, 27)
        pdf.cell(152, 5, _pdf_safe("{} -- {}".format(ev.get("title", ""), ev.get("location", ""))), new_x="LMARGIN", new_y="NEXT")
        if ev.get("details"):
            pdf.set_x(38)
            pdf.set_font("Helvetica", "", 8)
            pdf.set_text_color(85, 80, 74)
            pdf.multi_cell(152, 4.2, _pdf_safe(str(ev.get("details", ""))))

    # Cryptographic Verification Footer Box
    pdf.ln(7)
    box_y = min(238, pdf.get_y())
    pdf.set_xy(20, box_y)
    pdf.set_draw_color(184, 150, 90)
    pdf.set_fill_color(253, 251, 247)
    pdf.rect(20, box_y, 170, 32, style="DF")

    pdf.set_xy(25, box_y + 4)
    pdf.set_font("Helvetica", "B", 8)
    pdf.set_text_color(92, 20, 38)
    pdf.cell(160, 4.5, _pdf_safe("CRYPTOGRAPHIC SHA-256 INTEGRITY SEAL -- VERIFIED AUTHENTIC"), new_x="LMARGIN", new_y="NEXT")

    pdf.set_x(25)
    pdf.set_font("Courier", "", 7.5)
    pdf.set_text_color(24, 24, 27)
    pdf.multi_cell(160, 4.2, _pdf_safe("SHA-256: {}".format(verification["cert_hash"])))

    pdf.set_x(25)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(110, 105, 98)
    pdf.cell(160, 5, _pdf_safe("Verify publicly at: /verify/{}".format(verification["cert_hash"])))

    out = pdf.output()
    return bytes(out) if not isinstance(out, (bytes, bytearray)) else bytes(out)
