"""Deterministic, idempotent seed script for LuxeAuctions.

Usage:
    python -m backend.seed
    python -m backend.seed --reset
"""

import argparse
import asyncio
import json
from datetime import timedelta
from typing import Dict, List, Optional

from sqlalchemy import delete, select

from backend.audit import record_audit_log
from backend.certificates import issue_certificate_for_lot
from backend.config import get_settings
from backend.database import dispose_engine, get_session_factory, init_schema, utc_now
from backend.escrow_ledger import ensure_opening_deposit, record_bid_hold
from backend.increments import (
    DEFAULT_VERIFIED_BUYING_POWER_CENTS,
    compute_bid_hold_cents,
    compute_buyers_premium_cents,
)
from backend.models import (
    AuditLog,
    Bid,
    Certificate,
    ComparableSale,
    EscrowInvoice,
    EveningSaleSession,
    LedgerEntry,
    Lot,
    LotImage,
    Notification,
    PrivateOffer,
    ProvenanceEvent,
    ProxyBid,
    RefreshToken,
    RiskAlert,
    User,
    WatchlistItem,
    WebhookDelivery,
    WebhookEndpoint,
)
from backend.routers.auth import DEMO_DIRECTORY
from backend.security import hash_password
from backend.simulator import SIMULATOR_ACCOUNTS


def _build_lots_spec(now) -> List[Dict]:
    """Return 12 curated luxury lots (3 per category; 6 live, 3 upcoming, 3 closed)."""
    return [
        # ── FINE WATCHES (3) ───────────────────────────────────────────
        {
            "lot_number": "LA-2026-001",
            "title": "Patek Philippe Ref. 5270P-001",
            "subtitle": "Perpetual Calendar Chronograph in Platinum, Salmon Dial",
            "maker": "Patek Philippe",
            "year_label": "2022",
            "category": "watches",
            "status": "live",
            "is_featured": True,
            "condition_grade": "Unworn / Full Set",
            "authenticity_cert": "PP-EXT-2026-88412",
            "inspector_name": "Martin Keller, Horology Dept.",
            "condition_notes": "Factory-sealed lugs with zero polishing. Complete Geneva presentation box, certificate of origin, setting pin, and solid platinum interchangeable caseback.",
            "description": "A milestone grand complication housed in 41mm 950 platinum, pairing a luminous gilt opaline salmon dial with blackened white gold Baton markers and the in-house manually wound Caliber CH 29-535 PS Q.",
            "estimate_low_cents": 16_000_000,
            "estimate_high_cents": 22_000_000,
            "starting_price_cents": 14_000_000,
            "reserve_price_cents": 15_500_000,
            "starts_at": now - timedelta(hours=18),
            "ends_at": now + timedelta(minutes=2, seconds=40),  # Closing soon for soft-close demo!
            "extension_count": 1,
            "model_variant": "chronograph_platinum",
            "vault_region": "Europe",
            "vault_location": "Geneva Rue du Rhône Vault",
            "salon_wing": "Horology Vault",
            "map_x": 49.6,
            "map_y": 22.2,
            "floor_x": 17.0,
            "floor_y": 21.5,
            "model_palette": {"metal": "#D6D8DC", "dial": "#C98B6B", "accent": "#C6A76E", "strap": "#26181A"},
            "annotations": [
                {"id": "caliber", "label": "Caliber CH 29-535 PS Q", "detail": "Hand-finished perpetual calendar chronograph movement, 456 components.", "part": "movement", "position": [0.0, 0.25, -0.35]},
                {"id": "dial", "label": "Salmon Opaline Dial", "detail": "Applied blackened white gold indices & twin day/month apertures.", "part": "dial", "position": [0.32, 0.36, 0.22]},
                {"id": "hallmark", "label": "950 Platinum Hallmark", "detail": "Diamond set between lower lugs at 6 o'clock verifying platinum case.", "part": "case", "position": [0.0, -0.18, 0.42]},
                {"id": "crystal", "label": "Box Sapphire Crystal", "detail": "Anti-reflective domed crystal protecting tachymeter scale.", "part": "crystal", "position": [-0.36, 0.48, 0.15]},
            ],
            "images": [
                ("/static/images/lot-01-patek.jpg", "Patek Philippe Ref. 5270P-001 platinum perpetual calendar chronograph"),
            ],
            "provenance": [
                ("2022", "First Retail Allocation", "Geneva Salon, Switzerland", "Delivered to a prominent European collector directly through Rue du Rhône."),
                ("2024", "Climate-Controlled Vault Storage", "Zurich, Switzerland", "Maintained unworn in original sealed packaging with annual winding inspection."),
                ("2026", "Consigned to LuxeAuctions", "London / Digital Saleroom", "Verified with Geneva Extract from the Archives and UV lume check."),
            ],
            "bids": [
                ("rival", 14_000_000, "accepted", False, False, 90),
                ("bidder", 14_250_000, "accepted", False, False, 70),
                ("rival", 14_500_000, "accepted", False, False, 52),
                ("bidder", 14_750_000, "accepted", False, False, 35),
                ("rival", 15_000_000, "auto_accepted", True, False, 20),
                ("bidder", 15_500_000, "accepted", False, False, 9),
                ("rival", 15_750_000, "auto_accepted", True, True, 3),
            ],
            "proxy": ("rival", 17_000_000),
        },
        {
            "lot_number": "LA-2026-002",
            "title": "Audemars Piguet Royal Oak 'Jumbo' 16202BC",
            "subtitle": "Ultra-Thin 39mm White Gold with Smoked Blue Petite Tapisserie",
            "maker": "Audemars Piguet",
            "year_label": "2023",
            "category": "watches",
            "status": "live",
            "is_featured": False,
            "condition_grade": "Mint / Box & Papers",
            "authenticity_cert": "AP-ARCH-2026-3091",
            "inspector_name": "Martin Keller, Horology Dept.",
            "condition_notes": "Razor-sharp satin brushing on octagonal bezel and integrated bracelet. Includes full links and digital warranty registration.",
            "description": "Celebrating fifty years of the Royal Oak silhouette, this 18k white gold 'Jumbo' houses the Caliber 7121 with rose-toned openworked oscillating weight.",
            "estimate_low_cents": 8_500_000,
            "estimate_high_cents": 11_500_000,
            "starting_price_cents": 7_500_000,
            "reserve_price_cents": 8_200_000,
            "starts_at": now - timedelta(hours=12),
            "ends_at": now + timedelta(hours=3, minutes=15),
            "model_variant": "octagonal_gold",
            "vault_region": "Europe",
            "vault_location": "Zurich Bahnhofstrasse Vault",
            "salon_wing": "Horology Vault",
            "map_x": 50.3,
            "map_y": 21.2,
            "floor_x": 31.5,
            "floor_y": 19.5,
            "model_palette": {"metal": "#E3E5E8", "dial": "#1E3148", "accent": "#C6A76E", "strap": "#D1D5DB"},
            "annotations": [
                {"id": "bezel", "label": "Octagonal Bezel", "detail": "Eight hexagonal white gold screws hand-aligned to 45° slots.", "part": "bezel", "position": [0.35, 0.35, 0.2]},
                {"id": "rotor", "label": "Caliber 7121 Rotor", "detail": "Ultra-thin automatic movement measuring only 3.2mm high.", "part": "movement", "position": [0.0, 0.1, -0.35]},
                {"id": "dial", "label": "Smoked Petite Tapisserie", "detail": "Engine-turned guilloché dial with sunray vignette.", "part": "dial", "position": [-0.28, 0.3, 0.25]},
            ],
            "images": [
                ("/static/images/lot-02-royaloak.jpg", "Audemars Piguet Royal Oak Jumbo 16202BC white gold"),
            ],
            "provenance": [
                ("2023", "AP House Boutique Delivery", "Milan, Italy", "Allocated to original collector with full 5-year warranty."),
                ("2026", "Direct Private Consignment", "Geneva, Switzerland", "Inspected for amplitude (298°) and water resistance."),
            ],
            "bids": [
                ("bidder", 7_500_000, "accepted", False, False, 140),
                ("rival", 7_600_000, "accepted", False, False, 100),
                ("bidder", 7_800_000, "accepted", False, False, 55),
            ],
            "proxy": None,
        },
        {
            "lot_number": "LA-2026-003",
            "title": "F.P. Journe Chronomètre Bleu",
            "subtitle": "Tantalum Case with Mirror-Polished Chrome Blue Dial",
            "maker": "F.P. Journe",
            "year_label": "2019",
            "category": "watches",
            "status": "upcoming",
            "is_featured": False,
            "condition_grade": "Excellent / Archive Verified",
            "authenticity_cert": "FPJ-2026-1174",
            "inspector_name": "Martin Keller, Horology Dept.",
            "condition_notes": "Virtually unmarked tantalum case. Movement crafted in solid 18k rose gold inspected in Paris.",
            "description": "One of modern independent horology's icons, pairing dark blue-grey tantalum with a seven-layer lacquered chrome-blue dial and twin-barrel Caliber 1304.",
            "estimate_low_cents": 7_200_000,
            "estimate_high_cents": 9_600_000,
            "starting_price_cents": 6_200_000,
            "reserve_price_cents": 7_000_000,
            "starts_at": now + timedelta(hours=3),
            "ends_at": now + timedelta(days=2),
            "model_variant": "dress_tantalum",
            "vault_region": "Asia-Pacific",
            "vault_location": "Tokyo Ginza Horology Vault",
            "salon_wing": "Horology Vault",
            "map_x": 89.5,
            "map_y": 30.2,
            "floor_x": 25.0,
            "floor_y": 35.5,
            "model_palette": {"metal": "#5D6673", "dial": "#1846A0", "accent": "#D69E72", "strap": "#1E222B"},
            "annotations": [
                {"id": "case", "label": "Tantalum Midcase", "detail": "Rare refractory metal with characteristic slate-blue sheen.", "part": "case", "position": [0.4, 0.15, 0.15]},
                {"id": "movement", "label": "18k Rose Gold Cal. 1304", "detail": "Solid gold bridges and baseplate with Geneva striping.", "part": "movement", "position": [0.0, 0.18, -0.35]},
            ],
            "images": [
                ("/static/images/lot-03-journe.jpg", "F.P. Journe Chronometre Bleu tantalum"),
            ],
            "provenance": [
                ("2019", "F.P. Journe Boutique", "Tokyo, Japan", "Purchased new with signed guarantee card."),
                ("2025", "Private Collector Acquisition", "New York, USA", "Held in single-owner independent watch collection."),
            ],
            "bids": [],
            "proxy": None,
        },
        # ── COLLECTOR CARS (3) ─────────────────────────────────────────
        {
            "lot_number": "LA-2026-004",
            "title": "1964 Ferrari 250 GT Lusso",
            "subtitle": "Scaglietti Berlinetta in Grigio Ferro over Bordeaux Leather",
            "maker": "Ferrari S.p.A.",
            "year_label": "1964",
            "category": "cars",
            "status": "live",
            "is_featured": True,
            "condition_grade": "Concours Grade / Classiche Certified",
            "authenticity_cert": "FC-RED-BOOK-5411",
            "inspector_name": "Lorenzo Conti, Motorcars Dept.",
            "condition_notes": "Matching-numbers 3.0L Colombo V12, four-speed gearbox, and original Scaglietti aluminum-and-steel coachwork documented by Ferrari Classiche Red Book.",
            "description": "Widely regarded as the purest grand touring silhouette ever penned by Pininfarina. Example #248 of just 350 built, finished in period-correct Grigio Ferro with Oxblood hides.",
            "estimate_low_cents": 165_000_000,
            "estimate_high_cents": 215_000_000,
            "starting_price_cents": 145_000_000,
            "reserve_price_cents": 160_000_000,
            "starts_at": now - timedelta(hours=24),
            "ends_at": now + timedelta(hours=6, minutes=45),
            "model_variant": "grand_tourer_v12",
            "vault_region": "Europe",
            "vault_location": "Modena Scaglietti Vault",
            "salon_wing": "Coachworks Pavilion",
            "map_x": 51.0,
            "map_y": 23.4,
            "floor_x": 70.0,
            "floor_y": 20.5,
            "model_palette": {"body": "#5C6066", "interior": "#4A0E1C", "accent": "#C6A76E", "rim": "#D4D7DC"},
            "annotations": [
                {"id": "engine", "label": "Colombo 3.0L V12", "detail": "Matching-numbers Tipo 168/U engine with triple Weber 36 DCS carbs.", "part": "engine", "position": [0.0, 0.35, 0.72]},
                {"id": "body", "label": "Scaglietti Coachwork", "detail": "Hand-formed steel body with aluminum hood, doors, and trunk lid.", "part": "body", "position": [0.55, 0.55, -0.1]},
                {"id": "cabin", "label": "Bordeaux Connolly Hide", "detail": "Restored period leather interior with twin hooded gauges.", "part": "cabin", "position": [-0.25, 0.62, -0.2]},
                {"id": "wheel", "label": "Borrani Wire Wheels", "detail": "15-inch knock-off alloy-rimmed RW3591 wire wheels.", "part": "wheel", "position": [0.68, 0.15, 0.6]},
            ],
            "images": [
                ("/static/images/lot-04-ferrari.jpg", "1964 Ferrari 250 GT Lusso Grigio Ferro"),
            ],
            "provenance": [
                ("1964", "Completed at Maranello", "Modena, Italy", "Delivered via Luigi Chinetti Motors to its first owner in Greenwich, CT."),
                ("1998", "Concours Restoration", "Santa Barbara, California", "Awarded Platinum at Cavallino Classic and Pebble Beach class honor."),
                ("2026", "Ferrari Classiche Verification", "Maranello, Italy", "Red Book certification renewed prior to auction consignment."),
            ],
            "bids": [
                ("rival", 145_000_000, "accepted", False, False, 180),
                ("bidder", 147_500_000, "accepted", False, False, 120),
                ("rival", 150_000_000, "accepted", False, False, 75),
                ("bidder", 152_500_000, "accepted", False, False, 30),
            ],
            "proxy": ("bidder", 162_500_000),
        },
        {
            "lot_number": "LA-2026-005",
            "title": "1973 Porsche 911 Carrera RS 2.7",
            "subtitle": "Touring Specification (M472) in Grand Prix White & Gold",
            "maker": "Porsche AG",
            "year_label": "1973",
            "category": "cars",
            "status": "live",
            "is_featured": False,
            "condition_grade": "Matching Numbers / Documented",
            "authenticity_cert": "PAG-COA-1973-0918",
            "inspector_name": "Lorenzo Conti, Motorcars Dept.",
            "condition_notes": "Retains original 911/83 mechanical fuel-injected flat-six and correct ducktail engine lid. Complete Kardex & Porsche Certificate of Authenticity.",
            "description": "Homologation legend built for Group 4 racing, uniting a featherweight chassis with unmistakable 'Entenbürzel' rear spoiler and forged Fuchs alloys.",
            "estimate_low_cents": 58_000_000,
            "estimate_high_cents": 76_000_000,
            "starting_price_cents": 50_000_000,
            "reserve_price_cents": 56_000_000,
            "starts_at": now - timedelta(hours=8),
            "ends_at": now + timedelta(hours=11, minutes=20),
            "model_variant": "coupe_rs",
            "vault_region": "North America",
            "vault_location": "Monterey Concours Hangar",
            "salon_wing": "Coachworks Pavilion",
            "map_x": 11.4,
            "map_y": 29.5,
            "floor_x": 84.5,
            "floor_y": 29.0,
            "model_palette": {"body": "#EDE9DF", "interior": "#1E1E22", "accent": "#C6A76E", "rim": "#1F1F23"},
            "annotations": [
                {"id": "flat6", "label": "Type 911/83 Flat-Six", "detail": "2.7L Nikasil-lined air-cooled engine producing 210 hp.", "part": "engine", "position": [0.0, 0.35, -0.78]},
                {"id": "spoiler", "label": "Ducktail Aero Spoiler", "detail": "Factory fiberglass Entenbürzel reducing rear lift at speed.", "part": "body", "position": [0.0, 0.6, -0.92]},
            ],
            "images": [
                ("/static/images/lot-05-porsche.jpg", "1973 Porsche 911 Carrera RS 2.7"),
            ],
            "provenance": [
                ("1973", "Factory Delivery", "Stuttgart, Germany", "Ordered new in Grand Prix White with gold script decals."),
                ("2016", "Bare-Metal Preservation", "Munich, Germany", "Mechanical rebuild documented across 400+ archive photographs."),
            ],
            "bids": [
                ("rival", 50_000_000, "accepted", False, False, 110),
                ("bidder", 50_500_000, "accepted", False, False, 65),
                ("rival", 51_500_000, "accepted", False, False, 24),
            ],
            "proxy": None,
        },
        {
            "lot_number": "LA-2026-006",
            "title": "1965 Aston Martin DB5 Saloon",
            "subtitle": "Silver Birch over Black Vaumol Leather, Vantage Spec",
            "maker": "Aston Martin Lagonda",
            "year_label": "1965",
            "category": "cars",
            "status": "closed",
            "is_featured": False,
            "condition_grade": "Museum Restoration",
            "authenticity_cert": "AMHT-DB5-2104",
            "inspector_name": "Lorenzo Conti, Motorcars Dept.",
            "condition_notes": "Sold following spirited saleroom bidding. Accompanied by Aston Martin Heritage Trust build sheet and restored tool roll.",
            "description": "Touring Superleggera aluminum bodywork draped over a tubular steel chassis, powered by the 4.0L DOHC straight-six with ZF five-speed transmission.",
            "estimate_low_cents": 82_000_000,
            "estimate_high_cents": 105_000_000,
            "starting_price_cents": 72_000_000,
            "reserve_price_cents": 80_000_000,
            "starts_at": now - timedelta(days=5),
            "ends_at": now - timedelta(days=1, hours=3),
            "closed_at": now - timedelta(days=1, hours=3),
            "model_variant": "grand_tourer_silver",
            "vault_region": "Europe",
            "vault_location": "London Mayfair Vault",
            "salon_wing": "Coachworks Pavilion",
            "map_x": 47.7,
            "map_y": 18.1,
            "floor_x": 67.5,
            "floor_y": 36.5,
            "model_palette": {"body": "#C5C8CD", "interior": "#18181B", "accent": "#C6A76E", "rim": "#D9DCE0"},
            "annotations": [
                {"id": "superleggera", "label": "Superleggera Body", "detail": "Hand-formed aluminum skin over slender tubular framework.", "part": "body", "position": [0.45, 0.5, 0.0]},
            ],
            "images": [
                ("/static/images/lot-06-aston.jpg", "1965 Aston Martin DB5 Silver Birch"),
            ],
            "provenance": [
                ("1965", "Newport Pagnell Build", "Buckinghamshire, UK", "First registered in Mayfair, London."),
                ("2026", "Hammered Sold", "LuxeAuctions Evening Sale", "Secured by Paddle #7294 above reserve."),
            ],
            "bids": [
                ("bidder", 72_000_000, "accepted", False, False, 4800),
                ("rival", 78_000_000, "accepted", False, False, 4200),
                ("bidder", 83_000_000, "accepted", False, False, 3500),
                ("rival", 88_000_000, "accepted", False, False, 2100),
            ],
            "proxy": None,
            "winner_key": "rival",
        },
        # ── RARE ART (3) ───────────────────────────────────────────────
        {
            "lot_number": "LA-2026-007",
            "title": "Nocturne in Crimson & Ochre IV",
            "subtitle": "Oil and Raw Pigment on Belgian Linen, Signed & Dated 1961",
            "maker": "Elena Varga (1919–1994)",
            "year_label": "1961",
            "category": "art",
            "status": "live",
            "is_featured": True,
            "condition_grade": "Museum Quality / Unlined Canvas",
            "authenticity_cert": "EVF-CR-1961-044",
            "inspector_name": "Dr. Camille Laurent, Fine Art Dept.",
            "condition_notes": "Original stretcher, rich impasto surface intact, minor age-appropriate craquelure visible under raking light. Examined under UV fluorescence — zero overpainting.",
            "description": "A monumental mid-century abstraction juxtaposing deep Bordeaux glazes with luminous ochre strata and gold-leaf undertones, housed in a hand-gilded museum float frame.",
            "estimate_low_cents": 42_000_000,
            "estimate_high_cents": 60_000_000,
            "starting_price_cents": 34_000_000,
            "reserve_price_cents": 40_000_000,
            "starts_at": now - timedelta(hours=16),
            "ends_at": now + timedelta(hours=14, minutes=30),
            "model_variant": "framed_canvas_crimson",
            "vault_region": "North America",
            "vault_location": "New York Chelsea Gallery",
            "salon_wing": "Fine Art Gallery",
            "map_x": 25.7,
            "map_y": 26.4,
            "floor_x": 18.0,
            "floor_y": 67.5,
            "model_palette": {"frame": "#C6A76E", "canvasA": "#4A0E1C", "canvasB": "#A8743F", "canvasC": "#191518"},
            "annotations": [
                {"id": "impasto", "label": "Layered Oil Impasto", "detail": "Hand-ground mineral crimson glazed over raw sienna ground.", "part": "canvas", "position": [0.1, 0.3, 0.2]},
                {"id": "frame", "label": "22k Water-Gilded Frame", "detail": "Custom museum float frame preserving original deckled edges.", "part": "frame", "position": [0.68, 0.52, 0.1]},
                {"id": "seal", "label": "Verso Estate Stamp", "detail": "Catalogue raisonné wax seal & exhibition labels on stretcher.", "part": "backing", "position": [-0.25, 0.15, -0.2]},
            ],
            "images": [
                ("/static/images/lot-07-art.jpg", "Nocturne in Crimson and Ochre IV abstract painting"),
            ],
            "provenance": [
                ("1961", "Galerie Saint-Honoré", "Paris, France", "Acquired directly from the artist's debut retrospective."),
                ("1989", "Private Foundation", "Basel, Switzerland", "Exhibited at Kunsthalle Basel 'Pigment & Silence' survey."),
                ("2026", "Estate Consignment", "London, UK", "Included in the forthcoming revised Catalogue Raisonné."),
            ],
            "bids": [
                ("bidder", 34_000_000, "accepted", False, False, 160),
                ("rival", 35_000_000, "accepted", False, False, 115),
                ("bidder", 36_500_000, "accepted", False, False, 60),
                ("rival", 38_000_000, "accepted", False, False, 28),
            ],
            "proxy": None,
        },
        {
            "lot_number": "LA-2026-008",
            "title": "Arch of Equilibrium No. 7",
            "subtitle": "Patinaed Lost-Wax Bronze on Nero Marquina Plinth",
            "maker": "Kenji Takahashi (b. 1958)",
            "year_label": "2014",
            "category": "art",
            "status": "upcoming",
            "is_featured": False,
            "condition_grade": "Unique Edition 1/1",
            "authenticity_cert": "KT-STU-2014-07",
            "inspector_name": "Dr. Camille Laurent, Fine Art Dept.",
            "condition_notes": "Original hand-rubbed bronze patina undisturbed. Signed and stamped '1/1' at base interior.",
            "description": "Balanced tension rendered in cast bronze, tracing a sweeping ribbon arc suspended above dark veined Spanish marble.",
            "estimate_low_cents": 12_000_000,
            "estimate_high_cents": 18_000_000,
            "starting_price_cents": 10_000_000,
            "reserve_price_cents": 11_500_000,
            "starts_at": now + timedelta(hours=22),
            "ends_at": now + timedelta(days=3),
            "model_variant": "bronze_sculpture",
            "vault_region": "Asia-Pacific",
            "vault_location": "Kyoto Higashiyama Pavilion",
            "salon_wing": "Fine Art Gallery",
            "map_x": 88.3,
            "map_y": 30.8,
            "floor_x": 33.0,
            "floor_y": 73.0,
            "model_palette": {"frame": "#9E7E4B", "canvasA": "#322A22", "canvasB": "#C6A76E", "canvasC": "#121214"},
            "annotations": [
                {"id": "bronze", "label": "Lost-Wax Patina", "detail": "Hand-applied ferric nitrate & beeswax antique finish.", "part": "canvas", "position": [0.15, 0.5, 0.15]},
            ],
            "images": [
                ("/static/images/lot-08-sculpture.jpg", "Arch of Equilibrium bronze sculpture on marble plinth"),
            ],
            "provenance": [
                ("2014", "Kyoto Foundry Casting", "Kyoto, Japan", "Unique artist's proof cast directly from plaster maquette."),
                ("2020", "Private Architectural Residence", "San Francisco, USA", "Displayed indoors away from direct sunlight."),
            ],
            "bids": [],
            "proxy": None,
        },
        {
            "lot_number": "LA-2026-009",
            "title": "Study for Winter Conservatory",
            "subtitle": "Gouache, Charcoal & Gold Leaf on Arches Cotton Rag",
            "maker": "Marguerite Delacroix (1932–2008)",
            "year_label": "1978",
            "category": "art",
            "status": "passed",
            "is_featured": False,
            "condition_grade": "Fine / Unsold (Below Reserve)",
            "authenticity_cert": "MD-EST-78-112",
            "inspector_name": "Dr. Camille Laurent, Fine Art Dept.",
            "condition_notes": "Clean margins, archivally hinged behind UV museum glass. Did not meet confidential reserve during evening close.",
            "description": "Atmospheric architectural study fusing glasshouse ironwork geometry with warm gold-leaf light shafts.",
            "estimate_low_cents": 6_500_000,
            "estimate_high_cents": 8_500_000,
            "starting_price_cents": 5_000_000,
            "reserve_price_cents": 6_500_000,
            "starts_at": now - timedelta(days=4),
            "ends_at": now - timedelta(hours=18),
            "closed_at": now - timedelta(hours=18),
            "model_variant": "framed_canvas_ivory",
            "vault_region": "Europe",
            "vault_location": "Paris Place Vendôme Salon",
            "salon_wing": "Fine Art Gallery",
            "map_x": 48.4,
            "map_y": 20.1,
            "floor_x": 20.5,
            "floor_y": 83.5,
            "model_palette": {"frame": "#C6A76E", "canvasA": "#E6DEC8", "canvasB": "#6B5D4D", "canvasC": "#C6A76E"},
            "annotations": [
                {"id": "paper", "label": "Arches 300gsm Rag", "detail": "Intact deckle border with visible blind watermark.", "part": "canvas", "position": [0.0, 0.25, 0.12]},
            ],
            "images": [
                ("/static/images/lot-09-study.jpg", "Study for Winter Conservatory framed work on paper"),
            ],
            "provenance": [
                ("1978", "Artist Studio Sale", "Lyon, France", "Held in estate archives through 2012."),
            ],
            "bids": [
                ("bidder", 5_000_000, "accepted", False, False, 1500),
                ("rival", 5_500_000, "accepted", False, False, 1300),
            ],
            "proxy": None,
            "force_unsold": True,
        },
        # ── HERITAGE JEWELRY (3) ───────────────────────────────────────
        {
            "lot_number": "LA-2026-010",
            "title": "The Maison Lumière 6.42ct Diamond Ring",
            "subtitle": "Type IIa D-Color Flawless Emerald-Cut Solitaire in Platinum",
            "maker": "House of Cartier (Period Setting)",
            "year_label": "c. 1938",
            "category": "jewelry",
            "status": "live",
            "is_featured": True,
            "condition_grade": "Museum Grade / GIA Type IIa",
            "authenticity_cert": "GIA-642891003",
            "inspector_name": "Nadia Al-Mansoor, High Jewelry Dept.",
            "condition_notes": "GIA report certifies D Color, Internally Flawless clarity, Excellent polish, and Type IIa optical purity (fewer than 2% of gem diamonds).",
            "description": "A breathtaking Art Deco step-cut solitaire flanked by tapered baguette shoulders, mounted in hand-engraved platinum gallery prongs echoing 1930s Place Vendôme geometry.",
            "estimate_low_cents": 48_000_000,
            "estimate_high_cents": 64_000_000,
            "starting_price_cents": 42_000_000,
            "reserve_price_cents": 46_000_000,
            "starts_at": now - timedelta(hours=10),
            "ends_at": now + timedelta(hours=1, minutes=52),
            "model_variant": "solitaire_diamond",
            "vault_region": "Middle East",
            "vault_location": "Dubai DIFC Private Vault",
            "salon_wing": "High Jewelry Salon",
            "map_x": 64.3,
            "map_y": 38.3,
            "floor_x": 68.5,
            "floor_y": 67.0,
            "model_palette": {"gem": "#F2F7FF", "metal": "#DCE0E6", "accent": "#C6A76E", "secondary": "#B9D1F2"},
            "annotations": [
                {"id": "stone", "label": "6.42ct Type IIa Diamond", "detail": "GIA D-IF emerald cut displaying extraordinary hall-of-mirrors dispersion.", "part": "gem", "position": [0.0, 0.65, 0.15]},
                {"id": "prongs", "label": "Art Deco Gallery Prongs", "detail": "Hand-pierced platinum basket allowing 360° light return.", "part": "setting", "position": [0.34, 0.35, 0.18]},
                {"id": "hallmark", "label": "French Platinum Stamp", "detail": "Dog's-head assay hallmark & maker's lozenge inside shank.", "part": "band", "position": [-0.32, -0.15, 0.25]},
            ],
            "images": [
                ("/static/images/lot-10-diamond.svg", "Maison Lumiere 6.42ct D-IF emerald cut diamond ring"),
            ],
            "provenance": [
                ("1938", "Place Vendôme Commission", "Paris, France", "Originally acquired as an anniversary gift for a Parisian salonnière."),
                ("2006", "GIA Re-Certification", "New York, USA", "Confirmed chemically pure Type IIa classification."),
                ("2026", "LuxeAuctions Magnificent Jewels", "Geneva / Digital Saleroom", "Offered publicly for the first time in nearly two decades."),
            ],
            "bids": [
                ("rival", 42_000_000, "accepted", False, False, 150),
                ("bidder", 43_000_000, "accepted", False, False, 92),
                ("rival", 44_000_000, "accepted", False, False, 48),
                ("bidder", 45_000_000, "accepted", False, False, 18),
            ],
            "proxy": ("bidder", 52_000_000),
        },
        {
            "lot_number": "LA-2026-011",
            "title": "Burmese Pigeon-Blood Ruby Necklace",
            "subtitle": "Unheated Mogok Rubies & 18k Yellow Gold articulated Rivière",
            "maker": "Van Cleef & Arpels (Attributed)",
            "year_label": "1957",
            "category": "jewelry",
            "status": "upcoming",
            "is_featured": False,
            "condition_grade": "Fine / SSEF & Gübelin Certified",
            "authenticity_cert": "SSEF-129044-BURMA",
            "inspector_name": "Nadia Al-Mansoor, High Jewelry Dept.",
            "condition_notes": "Total ruby weight 14.80ct, zero indication of thermal enhancement. Articulated links flex cleanly with original concealed box clasp.",
            "description": "Graduated cushion-cut Burmese rubies glowing with vivid 'pigeon blood' fluorescence, encircled by old-mine diamond halos in brushed champagne gold.",
            "estimate_low_cents": 28_000_000,
            "estimate_high_cents": 38_000_000,
            "starting_price_cents": 24_000_000,
            "reserve_price_cents": 27_000_000,
            "starts_at": now + timedelta(days=1, hours=4),
            "ends_at": now + timedelta(days=4),
            "model_variant": "ruby_pendant",
            "vault_region": "Asia-Pacific",
            "vault_location": "Singapore Marina Freeport",
            "salon_wing": "High Jewelry Salon",
            "map_x": 78.7,
            "map_y": 56.7,
            "floor_x": 83.5,
            "floor_y": 74.0,
            "model_palette": {"gem": "#8A1026", "metal": "#C6A76E", "accent": "#E8D2A2", "secondary": "#4A0E1C"},
            "annotations": [
                {"id": "ruby", "label": "Mogok Unheated Ruby", "detail": "SSEF confirmed natural Burmese origin with zero heat treatment.", "part": "gem", "position": [0.0, 0.58, 0.15]},
                {"id": "gold", "label": "18k Brushed Gold Links", "detail": "Hand-articulated collet mounts crafted circa 1957.", "part": "setting", "position": [0.4, 0.1, 0.12]},
            ],
            "images": [
                ("/static/images/lot-11-ruby.jpg", "Burmese pigeon-blood ruby heritage necklace"),
            ],
            "provenance": [
                ("1957", "Royal Collection Origin", "Monte Carlo, Monaco", "Private commission worn at the 1958 Red Cross Gala."),
                ("2026", "SSEF Origin Report", "Basel, Switzerland", "Full gemological dossier prepared for auction preview."),
            ],
            "bids": [],
            "proxy": None,
        },
        {
            "lot_number": "LA-2026-012",
            "title": "Art Deco Kashmir Sapphire Brooch",
            "subtitle": "5.18ct Velvety Cornflower Sapphire with Rose-Cut Diamonds",
            "maker": "Boucheron",
            "year_label": "1929",
            "category": "jewelry",
            "status": "closed",
            "is_featured": False,
            "condition_grade": "Museum Grade / Sold",
            "authenticity_cert": "GUB-29104-KASH",
            "inspector_name": "Nadia Al-Mansoor, High Jewelry Dept.",
            "condition_notes": "Delivered with Gübelin report and original fitted burgundy Morocco leather case. Ready for escrow settlement.",
            "description": "A dazzling platinum and rose-cut diamond plaque centering an unheated Kashmir sapphire celebrated for its signature velvety blue saturation.",
            "estimate_low_cents": 19_000_000,
            "estimate_high_cents": 26_000_000,
            "starting_price_cents": 16_000_000,
            "reserve_price_cents": 18_500_000,
            "starts_at": now - timedelta(days=6),
            "ends_at": now - timedelta(days=2),
            "closed_at": now - timedelta(days=2),
            "model_variant": "sapphire_brooch",
            "vault_region": "Europe",
            "vault_location": "Geneva Rue du Rhône Vault",
            "salon_wing": "High Jewelry Salon",
            "map_x": 49.6,
            "map_y": 22.2,
            "floor_x": 70.5,
            "floor_y": 84.0,
            "model_palette": {"gem": "#1D3B8B", "metal": "#DDE2EA", "accent": "#C6A76E", "secondary": "#8EA9EB"},
            "annotations": [
                {"id": "sapphire", "label": "5.18ct Kashmir Sapphire", "detail": "Classic velvety cornflower hue confirmed unheated.", "part": "gem", "position": [0.0, 0.55, 0.15]},
            ],
            "images": [
                ("/static/images/lot-12-sapphire.jpg", "Art Deco Kashmir sapphire brooch"),
            ],
            "provenance": [
                ("1929", "Boucheron Archives", "Paris, France", "Recorded in maison ledger #4482."),
                ("2026", "Hammered Sold", "LuxeAuctions Digital Saleroom", "Won by Paddle #4018 — Escrow invoice generated."),
            ],
            "bids": [
                ("rival", 16_000_000, "accepted", False, False, 5200),
                ("bidder", 17_000_000, "accepted", False, False, 4900),
                ("rival", 18_500_000, "accepted", False, False, 4400),
                ("bidder", 20_500_000, "accepted", False, False, 3900),
            ],
            "proxy": None,
            "winner_key": "bidder",  # Demo bidder owns a won lot + escrow invoice out of the box!
        },
    ]


def _build_comparables_spec() -> List[dict]:
    """28 realistic historical auction comparables across all 4 specialist departments."""
    return [
        # ── HOROLOGY (watches) ──
        {"category": "watches", "title": "Patek Philippe Ref. 5270P-001 Perpetual Calendar Chronograph", "house_name": "Phillips Geneva", "sale_year": 2024, "hammer_price_cents": 19_200_000, "condition_grade": "Museum Grade", "provenance_tier": "private", "reference_code": "GVA-5270P-24"},
        {"category": "watches", "title": "Patek Philippe Ref. 5270G-014 Grand Complication", "house_name": "Christie's Geneva", "sale_year": 2023, "hammer_price_cents": 17_600_000, "condition_grade": "Unworn / Box & Papers", "provenance_tier": "estate", "reference_code": "CHR-5270G-23"},
        {"category": "watches", "title": "Patek Philippe Ref. 5004P Split-Seconds Perpetual", "house_name": "Sotheby's Hong Kong", "sale_year": 2024, "hammer_price_cents": 23_400_000, "condition_grade": "Museum Archive", "provenance_tier": "museum", "reference_code": "HKG-5004P-24"},
        {"category": "watches", "title": "Rolex Cosmograph Daytona Ref. 6239 'Paul Newman'", "house_name": "Phillips New York", "sale_year": 2024, "hammer_price_cents": 10_800_000, "condition_grade": "Well Preserved / Original Dial", "provenance_tier": "private", "reference_code": "NYC-6239-24"},
        {"category": "watches", "title": "Rolex Daytona Ref. 6241 Pump-Pusher Paul Newman", "house_name": "Sotheby's Geneva", "sale_year": 2023, "hammer_price_cents": 9_400_000, "condition_grade": "Crisp Original Case", "provenance_tier": "estate", "reference_code": "GVA-6241-23"},
        {"category": "watches", "title": "A. Lange & Söhne Datograph Perpetual Tourbillon Platinum", "house_name": "Phillips Geneva", "sale_year": 2024, "hammer_price_cents": 8_900_000, "condition_grade": "Mint / Sealed Papers", "provenance_tier": "private", "reference_code": "GVA-DATO-24"},
        {"category": "watches", "title": "F.P. Journe Tourbillon Souverain Remontoir Rose Gold", "house_name": "Antiquorum Geneva", "sale_year": 2022, "hammer_price_cents": 7_950_000, "condition_grade": "Fine / Extract Included", "provenance_tier": "private", "reference_code": "ANT-FPJ-22"},
        # ── COACHWORKS (collector_cars) ──
        {"category": "collector_cars", "title": "1966 Ferrari 275 GTB/2 Long-Nose Scaglietti", "house_name": "RM Sotheby's Monterey", "sale_year": 2024, "hammer_price_cents": 188_000_000, "condition_grade": "Ferrari Classiche Certified", "provenance_tier": "museum", "reference_code": "MON-275L-24"},
        {"category": "collector_cars", "title": "1965 Ferrari 275 GTB Alloy Body by Scaglietti", "house_name": "Gooding & Company Pebble Beach", "sale_year": 2023, "hammer_price_cents": 212_000_000, "condition_grade": "Concours Matching Numbers", "provenance_tier": "private", "reference_code": "PBH-275A-23"},
        {"category": "collector_cars", "title": "1967 Ferrari 330 GTS Spyder Pininfarina", "house_name": "Bonhams Quail Lodge", "sale_year": 2024, "hammer_price_cents": 162_000_000, "condition_grade": "Restored / Red Book", "provenance_tier": "estate", "reference_code": "BON-330-24"},
        {"category": "collector_cars", "title": "1956 Mercedes-Benz 300SL Gullwing Alloy Spec", "house_name": "RM Sotheby's Villa Erba", "sale_year": 2023, "hammer_price_cents": 96_000_000, "condition_grade": "Factory Matching Chassis", "provenance_tier": "museum", "reference_code": "ERB-300SL-23"},
        {"category": "collector_cars", "title": "1955 Mercedes-Benz 300SL Coupe Rudge Wheels", "house_name": "Gooding & Company Amelia", "sale_year": 2024, "hammer_price_cents": 84_500_000, "condition_grade": "Concours Winner", "provenance_tier": "private", "reference_code": "AML-300SL-24"},
        {"category": "collector_cars", "title": "1973 Porsche 911 Carrera RS 2.7 Touring", "house_name": "RM Sotheby's Paris", "sale_year": 2024, "hammer_price_cents": 68_000_000, "condition_grade": "Kardex Verified Original", "provenance_tier": "private", "reference_code": "PAR-27RS-24"},
        {"category": "collector_cars", "title": "1973 Porsche 911 Carrera RS 2.7 Lightweight", "house_name": "Broad Arrow Monterey", "sale_year": 2022, "hammer_price_cents": 73_500_000, "condition_grade": "Rare Signal Yellow Spec", "provenance_tier": "estate", "reference_code": "MON-27LT-22"},
        # ── FINE ART (fine_art) ──
        {"category": "fine_art", "title": "Post-War Lyrical Abstraction Oil on Linen (210x165cm)", "house_name": "Sotheby's London", "sale_year": 2024, "hammer_price_cents": 52_000_000, "condition_grade": "Museum Exhibition Provenance", "provenance_tier": "museum", "reference_code": "LDN-ABST-24"},
        {"category": "fine_art", "title": "Geometric Nocturne Oil & Pigment on Belgian Canvas", "house_name": "Christie's Paris", "sale_year": 2023, "hammer_price_cents": 47_500_000, "condition_grade": "Original Artist Strecher", "provenance_tier": "estate", "reference_code": "PAR-NOCT-23"},
        {"category": "fine_art", "title": "Large-Scale Chiaroscuro Salon Study in Ultramarine", "house_name": "Phillips London", "sale_year": 2024, "hammer_price_cents": 56_000_000, "condition_grade": "Mint Archival Varnish", "provenance_tier": "private", "reference_code": "PHI-ULTR-24"},
        {"category": "fine_art", "title": "Cast Bronze Architectural Form on Travertine Plinth", "house_name": "Christie's New York", "sale_year": 2024, "hammer_price_cents": 15_200_000, "condition_grade": "Foundry Patina Proof", "provenance_tier": "private", "reference_code": "NYC-BRNZ-24"},
        {"category": "fine_art", "title": "Monolithic Balanced Bronze No. 4 (Unique Edition)", "house_name": "Sotheby's Tokyo", "sale_year": 2023, "hammer_price_cents": 14_100_000, "condition_grade": "Artist Estate Stamped", "provenance_tier": "estate", "reference_code": "TYO-MON4-23"},
        {"category": "fine_art", "title": "Marguerite Delacroix: Salon Conservatory Study in Gouache", "house_name": "Artcurial Paris", "sale_year": 2023, "hammer_price_cents": 7_100_000, "condition_grade": "Fine on Arches Rag", "provenance_tier": "estate", "reference_code": "ART-DEL78-23"},
        {"category": "fine_art", "title": "Marguerite Delacroix: Jardin d'Hiver Gold Leaf on Paper", "house_name": "Christie's Paris", "sale_year": 2021, "hammer_price_cents": 6_400_000, "condition_grade": "Clean Deckle Margins", "provenance_tier": "private", "reference_code": "CHR-DEL76-21"},
        # ── HIGH JEWELRY (jewelry) ──
        {"category": "jewelry", "title": "6.18ct Type IIa D-Flawless Emerald-Cut Diamond Ring", "house_name": "Christie's Geneva", "sale_year": 2024, "hammer_price_cents": 58_500_000, "condition_grade": "GIA Type IIa D-IF", "provenance_tier": "private", "reference_code": "GVA-DIIA-24"},
        {"category": "jewelry", "title": "6.80ct Cartier Art Deco Emerald-Cut Platinum Solitaire", "house_name": "Sotheby's Geneva", "sale_year": 2023, "hammer_price_cents": 61_000_000, "condition_grade": "Period Setting / GIA D-VVS1", "provenance_tier": "royal", "reference_code": "GVA-CART-23"},
        {"category": "jewelry", "title": "5.95ct Type IIa Internally Flawless Step-Cut Ring", "house_name": "Bonhams London", "sale_year": 2024, "hammer_price_cents": 49_800_000, "condition_grade": "GIA Certified", "provenance_tier": "private", "reference_code": "BON-IIAF-24"},
        {"category": "jewelry", "title": "Van Cleef & Arpels Burmese Ruby & Diamond Necklace", "house_name": "Christie's Hong Kong", "sale_year": 2024, "hammer_price_cents": 33_800_000, "condition_grade": "SSEF Unheated Pigeon Blood", "provenance_tier": "royal", "reference_code": "HKG-RUBY-24"},
        {"category": "jewelry", "title": "13.4ct Mogok Unheated Ruby Rivière in 18k Gold", "house_name": "Sotheby's Geneva", "sale_year": 2023, "hammer_price_cents": 31_200_000, "condition_grade": "Gübelin Certified", "provenance_tier": "estate", "reference_code": "GVA-MOGK-23"},
        {"category": "jewelry", "title": "5.40ct Kashmir Sapphire & Diamond Art Deco Brooch", "house_name": "Phillips Geneva", "sale_year": 2024, "hammer_price_cents": 23_500_000, "condition_grade": "Gübelin Unheated Kashmir", "provenance_tier": "museum", "reference_code": "GVA-KASH-24"},
        {"category": "jewelry", "title": "Boucheron 1930 Platinum Kashmir Sapphire Plaque Brooch", "house_name": "Christie's Paris", "sale_year": 2022, "hammer_price_cents": 21_400_000, "condition_grade": "Fitted Leather Box", "provenance_tier": "estate", "reference_code": "PAR-KASH-22"},
    ]


async def seed_database(reset: bool = False) -> None:
    settings = get_settings()
    await init_schema()
    session_factory = get_session_factory()
    now = utc_now()

    async with session_factory() as session:
        if reset:
            for model in (
                AuditLog,
                PrivateOffer,
                EveningSaleSession,
                ComparableSale,
                WebhookDelivery,
                WebhookEndpoint,
                RiskAlert,
                Certificate,
                LedgerEntry,
                EscrowInvoice,
                Notification,
                WatchlistItem,
                ProxyBid,
                Bid,
                ProvenanceEvent,
                LotImage,
                Lot,
                RefreshToken,
                User,
            ):
                await session.execute(delete(model))
            await session.commit()

        # 1. Seed demo users + simulator virtual paddles idempotently
        users_by_key: Dict[str, User] = {}
        key_by_email = {
            "admin@luxeauctions.com": "admin",
            "consignor@luxeauctions.com": "consignor",
            "bidder@luxeauctions.com": "bidder",
            "rival@luxeauctions.com": "rival",
        }
        for entry in DEMO_DIRECTORY:
            email = entry["email"].lower()
            existing = await session.scalar(select(User).where(User.email == email))
            if existing is None:
                pw_hash = await hash_password(entry["password"])
                existing = User(
                    email=email,
                    password_hash=pw_hash,
                    full_name=entry["full_name"],
                    paddle_handle=entry["paddle_handle"],
                    role=entry["role"],
                    is_active=True,
                    is_demo=True,
                    credit_limit_cents=DEFAULT_VERIFIED_BUYING_POWER_CENTS,
                )
                session.add(existing)
                await session.flush()
            users_by_key[key_by_email[email]] = existing
            await ensure_opening_deposit(session, existing, now=now)

        for sim in SIMULATOR_ACCOUNTS:
            email = sim["email"].lower()
            sim_user = await session.scalar(select(User).where(User.email == email))
            if sim_user is None:
                sim_pw = await hash_password("SimPaddle-NoDirectLogin-2026!")
                sim_user = User(
                    email=email,
                    password_hash=sim_pw,
                    full_name=sim["full_name"],
                    paddle_handle=sim["paddle_handle"],
                    role="bidder",
                    is_active=True,
                    is_demo=True,
                    credit_limit_cents=2_500_000_000,  # $25M virtual liquidity
                )
                session.add(sim_user)
                await session.flush()
            await ensure_opening_deposit(session, sim_user, now=now)

        # 2. Seed 12 lots idempotently
        lots_by_number: Dict[str, Lot] = {}
        specs = _build_lots_spec(now)
        for spec in specs:
            existing_lot = await session.scalar(
                select(Lot).where(Lot.lot_number == spec["lot_number"])
            )
            if existing_lot is not None:
                lots_by_number[spec["lot_number"]] = existing_lot
                continue

            bids_spec = spec.get("bids", [])
            current_price = bids_spec[-1][1] if bids_spec else 0
            high_bidder_key = bids_spec[-1][0] if bids_spec else None
            high_bidder_id = users_by_key[high_bidder_key].id if high_bidder_key else None
            reserve_price = spec.get("reserve_price_cents")
            reserve_met = (reserve_price is None) or (current_price >= reserve_price)
            winner_key: Optional[str] = spec.get("winner_key")
            winner_id = users_by_key[winner_key].id if winner_key else None

            lot = Lot(
                lot_number=spec["lot_number"],
                title=spec["title"],
                subtitle=spec["subtitle"],
                maker=spec["maker"],
                year_label=spec["year_label"],
                category=spec["category"],
                description=spec["description"],
                condition_grade=spec["condition_grade"],
                authenticity_cert=spec["authenticity_cert"],
                inspector_name=spec["inspector_name"],
                condition_notes=spec["condition_notes"],
                model_variant=spec["model_variant"],
                model_url=None,
                vault_region=spec["vault_region"],
                vault_location=spec["vault_location"],
                salon_wing=spec["salon_wing"],
                map_x=spec["map_x"],
                map_y=spec["map_y"],
                floor_x=spec["floor_x"],
                floor_y=spec["floor_y"],
                model_palette_json=json.dumps(spec["model_palette"]),
                annotations_json=json.dumps(spec["annotations"]),
                consignor_id=users_by_key["consignor"].id,
                status=spec["status"],
                estimate_low_cents=spec["estimate_low_cents"],
                estimate_high_cents=spec["estimate_high_cents"],
                starting_price_cents=spec["starting_price_cents"],
                reserve_price_cents=reserve_price,
                current_price_cents=current_price,
                high_bidder_id=high_bidder_id,
                winner_id=winner_id,
                bid_count=len(bids_spec),
                reserve_met=reserve_met,
                version=max(1, len(bids_spec) + 1),
                starts_at=spec["starts_at"],
                ends_at=spec["ends_at"],
                original_ends_at=spec["ends_at"] - timedelta(seconds=120 * spec.get("extension_count", 0)),
                extension_count=spec.get("extension_count", 0),
                is_featured=spec.get("is_featured", False),
                closed_at=spec.get("closed_at"),
            )
            session.add(lot)
            await session.flush()

            for idx, (url, alt) in enumerate(spec["images"]):
                session.add(
                    LotImage(lot_id=lot.id, url=url, alt_text=alt, is_primary=(idx == 0), sort_order=idx)
                )

            for idx, (yr, title, loc, details) in enumerate(spec["provenance"]):
                session.add(
                    ProvenanceEvent(
                        lot_id=lot.id,
                        year_label=yr,
                        title=title,
                        location=loc,
                        details=details,
                        sort_order=idx,
                    )
                )

            winning_bid_id: Optional[str] = None
            for seq, (b_key, amt, b_status, is_auto, soft_close, mins_ago) in enumerate(bids_spec, start=1):
                bid_row = Bid(
                    lot_id=lot.id,
                    bidder_id=users_by_key[b_key].id,
                    sequence_no=seq,
                    amount_cents=amt,
                    status=b_status,
                    is_auto=is_auto,
                    triggered_soft_close=soft_close,
                    created_at=now - timedelta(minutes=mins_ago),
                )
                session.add(bid_row)
                await session.flush()
                if winner_id and users_by_key[b_key].id == winner_id:
                    winning_bid_id = bid_row.id

            if winning_bid_id:
                lot.winning_bid_id = winning_bid_id

            proxy_spec = spec.get("proxy")
            if proxy_spec:
                p_key, p_max = proxy_spec
                session.add(
                    ProxyBid(
                        lot_id=lot.id,
                        bidder_id=users_by_key[p_key].id,
                        max_amount_cents=p_max,
                        is_active=True,
                    )
                )

            # Record active 10% hold for live high bidder
            if lot.status == "live" and high_bidder_key and current_price > 0:
                await record_bid_hold(
                    session,
                    user=users_by_key[high_bidder_key],
                    lot_id=lot.id,
                    lot_number=lot.lot_number,
                    amount_cents=compute_bid_hold_cents(current_price),
                    now=now,
                )

            # Generate escrow invoice (tiered BP) & SHA-256 certificate for closed sold lots
            if lot.status == "closed" and winner_id and reserve_met:
                premium = compute_buyers_premium_cents(lot.current_price_cents)
                shipping = settings.default_shipping_insurance_cents
                inv_num = "INV-2026-{}".format(lot.lot_number.split("-")[-1])
                inv = EscrowInvoice(
                    invoice_number=inv_num,
                    lot_id=lot.id,
                    buyer_id=winner_id,
                    hammer_price_cents=lot.current_price_cents,
                    buyers_premium_cents=premium,
                    insurance_shipping_cents=shipping,
                    total_cents=lot.current_price_cents + premium + shipping,
                    wire_reference="LUXE-ESC-{}".format(lot.lot_number.replace("-", "")),
                    status="pending_escrow",
                    fulfillment_stage="escrow_pending",
                    issued_at=lot.closed_at or now,
                )
                session.add(inv)
                await session.flush()
                await issue_certificate_for_lot(
                    session,
                    lot=lot,
                    winner_id=winner_id,
                    winner_handle=users_by_key[winner_key].paddle_handle if winner_key else "Paddle #----",
                    invoice=inv,
                    issued_at=lot.closed_at or now,
                )

            await record_audit_log(
                session=session,
                action="seed.lot_initialized",
                entity_type="lot",
                entity_id=lot.id,
                actor_id=users_by_key["admin"].id,
                metadata={"lot_number": lot.lot_number, "status": lot.status},
            )
            lots_by_number[spec["lot_number"]] = lot

        # 2b. Seed historical auction comparable sales idempotently (28 rows)
        existing_comps = await session.scalar(select(ComparableSale.id).limit(1))
        if existing_comps is None:
            for comp_spec in _build_comparables_spec():
                session.add(ComparableSale(**comp_spec))
            await session.flush()

        # 2c. Seed sample Private Treaty offer on passed lot LA-2026-009
        passed_lot = lots_by_number.get("LA-2026-009")
        existing_offer = (
            await session.scalar(
                select(PrivateOffer.id).where(PrivateOffer.lot_id == passed_lot.id).limit(1)
            )
            if passed_lot is not None
            else None
        )
        if passed_lot is not None and passed_lot.status == "passed" and existing_offer is None:
            rival_user = users_by_key["rival"]
            sample_offer_cents = 5_900_000
            pt_offer = PrivateOffer(
                lot_id=passed_lot.id,
                buyer_id=rival_user.id,
                offer_cents=sample_offer_cents,
                status="pending",
                note="Direct Geneva collector inquiry following evening session pass; willing to settle immediately.",
                expires_at=now + timedelta(days=7),
                created_at=now - timedelta(hours=3),
                updated_at=now - timedelta(hours=3),
            )
            session.add(pt_offer)
            await session.flush()
            await record_bid_hold(
                session,
                user=rival_user,
                lot_id=passed_lot.id,
                lot_number=passed_lot.lot_number,
                amount_cents=compute_bid_hold_cents(sample_offer_cents),
                now=now,
            )
            await record_audit_log(
                session=session,
                action="private_offer.submitted",
                entity_type="private_offer",
                entity_id=pt_offer.id,
                actor_id=rival_user.id,
                metadata={
                    "lot_id": passed_lot.id,
                    "lot_number": passed_lot.lot_number,
                    "offer_cents": sample_offer_cents,
                },
            )

        # 3. Seed demo bidder watchlist & notifications idempotently
        bidder = users_by_key["bidder"]
        for num in ("LA-2026-001", "LA-2026-004", "LA-2026-007", "LA-2026-010"):
            target_lot = lots_by_number.get(num)
            if target_lot is None:
                continue
            exists = await session.scalar(
                select(WatchlistItem.id).where(
                    WatchlistItem.user_id == bidder.id,
                    WatchlistItem.lot_id == target_lot.id,
                )
            )
            if exists is None:
                session.add(WatchlistItem(user_id=bidder.id, lot_id=target_lot.id))

        existing_notifs = await session.scalar(
            select(Notification.id).where(Notification.user_id == bidder.id).limit(1)
        )
        if existing_notifs is None:
            patek = lots_by_number.get("LA-2026-001")
            sapphire = lots_by_number.get("LA-2026-012")
            if patek:
                session.add(
                    Notification(
                        user_id=bidder.id,
                        lot_id=patek.id,
                        type="outbid",
                        title="Outbid on LA-2026-001",
                        body="Paddle #7294 auto-outbid you on Patek Philippe Ref. 5270P-001 at $157,500. Closing soon!",
                        is_read=False,
                    )
                )
            if sapphire:
                session.add(
                    Notification(
                        user_id=bidder.id,
                        lot_id=sapphire.id,
                        type="won",
                        title="Congratulations — You won LA-2026-012",
                        body="Hammer price $205,000 on Art Deco Kashmir Sapphire Brooch. Escrow invoice INV-2026-012 is ready.",
                        is_read=False,
                    )
                )

        existing_alerts = await session.scalar(select(RiskAlert.id).limit(1))
        if existing_alerts is None:
            patek = lots_by_number.get("LA-2026-001")
            ferrari = lots_by_number.get("LA-2026-004")
            if patek:
                session.add(
                    RiskAlert(
                        lot_id=patek.id,
                        bidder_id=users_by_key["rival"].id,
                        severity="medium",
                        risk_score=64,
                        rule_code="rapid_ping_pong",
                        summary="Rapid alternating two-paddle bidding duel on LA-2026-001",
                        details_json=json.dumps({"window_seconds": 60, "distinct_paddles": 2, "note": "Seeded compliance sample"}),
                        status="open",
                    )
                )
            if ferrari:
                session.add(
                    RiskAlert(
                        lot_id=ferrari.id,
                        bidder_id=users_by_key["bidder"].id,
                        severity="low",
                        risk_score=32,
                        rule_code="burst_velocity",
                        summary="Elevated closing-hour bid cadence observed on LA-2026-004",
                        details_json=json.dumps({"bids_in_15s": 3, "note": "Within normal collector bounds"}),
                        status="approved",
                    )
                )

        await session.commit()
        print("Seeded LuxeAuctions: {} users, {} lots.".format(len(users_by_key), len(lots_by_number)))


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed LuxeAuctions database.")
    parser.add_argument("--reset", action="store_true", help="Clear existing data before seeding.")
    args = parser.parse_args()
    asyncio.run(seed_database(reset=args.reset))
    asyncio.run(dispose_engine())


if __name__ == "__main__":
    main()
