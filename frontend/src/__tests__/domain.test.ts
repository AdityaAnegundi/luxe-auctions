import { describe, expect, it } from "vitest";
import {
  computeBidHoldCents,
  computeTieredBuyersPremium,
  formatCountdown,
  getIncrementCents,
} from "../lib/format";
import { convertUsdCentsToDisplay } from "../context/CurrencyContext";
import {
  MAX_COMPARE_LOTS,
  toggleCompareQueue,
  upsertCompareItem,
} from "../lib/compareHelpers";
import type { LotSummary } from "../lib/types";
import { resolveApiUrl, resolveWsUrl } from "../lib/api";
import {
  MAX_SPATIAL_PINS,
  appendSpatialPin,
  clampCoordinate,
  createSpatialPin,
  getLotInspectionCta,
  normalizeRaycastPoint,
} from "../lib/vitrineHelpers";

describe("Tiered Buyer's Premium Calculator", () => {
  it("applies 25% up to $500,000", () => {
    const res = computeTieredBuyersPremium(19_000_000); // $190,000
    expect(res.totalCents).toBe(4_750_000); // $47,500
    expect(res.breakdown).toHaveLength(1);
    expect(res.breakdown[0].ratePct).toBe(25);
  });

  it("applies marginal 25% + 20% between $500k and $2M", () => {
    const res = computeTieredBuyersPremium(100_000_000); // $1,000,000
    expect(res.totalCents).toBe(22_500_000); // $125k + $100k = $225k
    expect(res.breakdown).toHaveLength(2);
  });

  it("applies marginal 25% + 20% + 15% above $2M", () => {
    const res = computeTieredBuyersPremium(250_000_000); // $2,500,000
    expect(res.totalCents).toBe(50_000_000); // $125k + $300k + $75k = $500k
    expect(res.breakdown).toHaveLength(3);
  });

  it("computes exact 10% refundable bid hold", () => {
    expect(computeBidHoldCents(15_750_000)).toBe(1_575_000);
    expect(computeBidHoldCents(0)).toBe(0);
  });
});

describe("Institutional Multi-Currency FX Conversion", () => {
  it("formats USD, EUR, GBP, CHF, and JPY accurately", () => {
    expect(convertUsdCentsToDisplay(10_000_000, "USD")).toBe("$100,000");
    expect(convertUsdCentsToDisplay(10_000_000, "EUR")).toBe("€92,000");
    expect(convertUsdCentsToDisplay(10_000_000, "GBP")).toBe("£79,000");
    expect(convertUsdCentsToDisplay(10_000_000, "CHF")).toBe("CHF 88,000");
    expect(convertUsdCentsToDisplay(10_000_000, "JPY")).toBe("¥15,200,000");
  });
});

describe("Countdown Formatting Edge Cases", () => {
  it("clamps negative and zero values cleanly", () => {
    expect(formatCountdown(-5000)).toBe("00:00");
    expect(formatCountdown(0)).toBe("00:00");
  });

  it("formats mm:ss, hh:mm:ss, and days cleanly", () => {
    expect(formatCountdown(65_000)).toBe("01:05");
    expect(formatCountdown(3_661_000)).toBe("01:01:01");
    expect(formatCountdown(90_060_000)).toBe("1d 01h 01m");
  });
});

describe("Bid Increment Schedule", () => {
  it("matches Sotheby's-style luxury tiers", () => {
    expect(getIncrementCents(50_000)).toBe(5_000);
    expect(getIncrementCents(100_000)).toBe(10_000);
    expect(getIncrementCents(500_000)).toBe(25_000);
    expect(getIncrementCents(10_000_000)).toBe(250_000);
    expect(getIncrementCents(100_000_000)).toBe(2_500_000);
    expect(getIncrementCents(600_000_000)).toBe(5_000_000);
  });
});

function makeStubLot(id: string, title = "Lot"): LotSummary {
  return {
    id,
    lot_number: `LA-2026-${id}`,
    title: `${title} ${id}`,
    subtitle: "",
    maker: "Maison",
    year_label: "2024",
    category: "watches",
    status: "live",
    condition_grade: "Mint",
    estimate_low_cents: 100_000,
    estimate_high_cents: 200_000,
    starting_price_cents: 100_000,
    current_price_cents: 150_000,
    min_next_bid_cents: 160_000,
    bid_count: 1,
    reserve_status: "met",
    high_bidder_handle: "Paddle #1001",
    primary_image_url: null,
    model_variant: "default",
    model_url: null,
    vault_region: "Europe",
    vault_location: "Geneva",
    salon_wing: "Horology Vault",
    map_x: 50,
    map_y: 25,
    floor_x: 20,
    floor_y: 20,
    starts_at: null,
    ends_at: null,
    extension_count: 0,
    is_featured: false,
    is_watched: false,
    you_are_leading: false,
  };
}

describe("Comparison Queue Limits & Deduplication", () => {
  it("enforces max 3 lots, deduplicates via toggle removal, and updates snapshots", () => {
    const l1 = makeStubLot("1");
    const l2 = makeStubLot("2");
    const l3 = makeStubLot("3");
    const l4 = makeStubLot("4");

    const r1 = toggleCompareQueue([], l1);
    expect(r1.action).toBe("added");
    expect(r1.items.map((x) => x.id)).toEqual(["1"]);

    const r2 = toggleCompareQueue(r1.items, l2);
    const r3 = toggleCompareQueue(r2.items, l3);
    expect(r3.action).toBe("added");
    expect(r3.items).toHaveLength(MAX_COMPARE_LOTS);

    // 4th distinct lot hits queue limit
    const r4 = toggleCompareQueue(r3.items, l4);
    expect(r4.action).toBe("limit_reached");
    expect(r4.items).toHaveLength(MAX_COMPARE_LOTS);

    // Toggling an existing lot removes it instead of duplicating
    const rem = toggleCompareQueue(r3.items, l2);
    expect(rem.action).toBe("removed");
    expect(rem.items.map((x) => x.id)).toEqual(["1", "3"]);

    // Upsert refreshes live snapshot price without adding duplicates
    const updated = upsertCompareItem(rem.items, { ...l3, current_price_cents: 999_000 });
    expect(updated.find((x) => x.id === "3")?.current_price_cents).toBe(999_000);
    expect(upsertCompareItem(rem.items, l4)).toHaveLength(2);
  });
});

describe("Raycast Coordinate Clamping & Pin Helpers", () => {
  it("clamps coordinates to vitrine bounds, handles non-finite inputs, and caps at 12 pins", () => {
    expect(clampCoordinate(4.12345)).toBe(2.5);
    expect(clampCoordinate(-9.5)).toBe(-2.5);
    expect(clampCoordinate(Number.NaN)).toBe(0);
    expect(clampCoordinate(Number.POSITIVE_INFINITY)).toBe(0);
    expect(clampCoordinate(0.45678)).toBe(0.457);

    expect(normalizeRaycastPoint([3.2, -4.1, 1.23456])).toEqual([2.5, -2.5, 1.235]);

    const pin = createSpatialPin("  Bezel Mark  ", "  Hand engraved  ", [3.0, 1.1234, -3.0], "pin-custom");
    expect(pin).toEqual({
      id: "pin-custom",
      label: "Bezel Mark",
      detail: "Hand engraved",
      part: "raycast",
      position: [2.5, 1.123, -2.5],
    });

    let pins = [] as ReturnType<typeof createSpatialPin>[];
    for (let i = 0; i < MAX_SPATIAL_PINS; i++) {
      const res = appendSpatialPin(pins, createSpatialPin(`Pin ${i}`, "", [0, 0, 0], `p-${i}`));
      expect(res.limitReached).toBe(false);
      pins = res.pins;
    }
    expect(pins).toHaveLength(MAX_SPATIAL_PINS);

    const overflow = appendSpatialPin(pins, createSpatialPin("Extra", "", [0, 0, 0], "p-extra"));
    expect(overflow.limitReached).toBe(true);
    expect(overflow.pins).toHaveLength(MAX_SPATIAL_PINS);
  });
});

describe("Split-Origin REST & WebSocket URL Builders", () => {
  it("supports split-origin https REST + wss WebSockets and same-origin fallback", () => {
    expect(resolveApiUrl("/api/v1/lots", "https://api.luxe.example/")).toBe(
      "https://api.luxe.example/api/v1/lots",
    );
    expect(resolveApiUrl("/api/v1/lots", "")).toBe("/api/v1/lots");

    // Explicit VITE_WS_BASE_URL overrides VITE_API_BASE_URL
    expect(
      resolveWsUrl("/ws/lots/123", {
        wsBase: "wss://ws.luxe.example/",
        apiBase: "https://api.luxe.example/",
      }),
    ).toBe("wss://ws.luxe.example/ws/lots/123");

    // Normalizes https:// in VITE_WS_BASE_URL to wss://
    expect(
      resolveWsUrl("/ws/evening-sale", {
        wsBase: "https://api.luxe.example/",
        apiBase: "",
      }),
    ).toBe("wss://api.luxe.example/ws/evening-sale");

    // Derives wss:// from VITE_API_BASE_URL when VITE_WS_BASE_URL is omitted
    expect(
      resolveWsUrl("/ws/catalog", {
        wsBase: "",
        apiBase: "https://luxe-auctions-api.onrender.com",
      }),
    ).toBe("wss://luxe-auctions-api.onrender.com/ws/catalog");

    // Same-origin fallback in dev (http -> ws) and proxied HTTPS (https -> wss)
    expect(
      resolveWsUrl("/ws/catalog", {
        wsBase: "",
        apiBase: "",
        protocol: "http:",
        host: "localhost:5173",
      }),
    ).toBe("ws://localhost:5173/ws/catalog");
    expect(
      resolveWsUrl("/ws/catalog", {
        wsBase: "",
        apiBase: "",
        protocol: "https:",
        host: "luxe-auctions.vercel.app",
      }),
    ).toBe("wss://luxe-auctions.vercel.app/ws/catalog");
  });
});

describe("Honest Catalogue Lot Inspection CTAs", () => {
  it("shows Enter 3D Vitrine only when model_url is present, and honest fallbacks otherwise", () => {
    expect(getLotInspectionCta({ model_url: "/static/models/lot.glb", status: "live" })).toBe(
      "Enter 3D Vitrine",
    );
    expect(getLotInspectionCta({ model_url: "/static/models/lot.glb", status: "passed" })).toBe(
      "Enter 3D Vitrine",
    );
    expect(getLotInspectionCta({ model_url: null, status: "live" })).toBe("Inspect Lot");
    expect(getLotInspectionCta({ model_url: null, status: "upcoming" })).toBe("Inspect Lot");
    expect(getLotInspectionCta({ model_url: null, status: "closed" })).toBe("Inspect Lot");
    expect(getLotInspectionCta({ model_url: null, status: "passed" })).toBe("Submit Private Offer");
  });
});
