/**
 * Headless Microsoft Edge E2E smoke test suite for LuxeAuctions.
 * Expects backend (127.0.0.1:8000) and frontend (localhost:5173) running.
 *
 * Usage:
 *   node frontend/scripts/e2e_smoke.mjs
 */

import { chromium } from "playwright-core";

const BASE_URL = process.env.BASE_URL || "http://localhost:5173";
const API_URL = process.env.API_URL || "http://127.0.0.1:8000";

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`E2E Assertion Failed: ${msg}`);
  }
}

async function main() {
  const lotsRes = await fetch(`${API_URL}/api/v1/lots?page_size=24`);
  assert(lotsRes.ok, `Expected 200 from /api/v1/lots, got ${lotsRes.status}`);
  const lotsData = await lotsRes.json();
  const liveLot = lotsData.items.find((l) => l.status === "live") || lotsData.items[0];
  const closedLot =
    lotsData.items.find((l) => l.status === "closed" && l.lot_number === "LA-2026-012") ||
    lotsData.items.find((l) => l.status === "closed");

  assert(Boolean(liveLot), "At least one lot must exist in catalog");

  let certHash = null;
  if (closedLot) {
    const detRes = await fetch(`${API_URL}/api/v1/lots/${closedLot.id}`);
    if (detRes.ok) {
      const det = await detRes.json();
      certHash = det.cert_hash || null;
    }
  }

  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: [
      "--enable-webgl",
      "--use-gl=angle",
      "--use-angle=swiftshader-webgl",
      "--enable-unsafe-swiftshader",
    ],
  });

  const pageErrors = [];
  const consoleErrors = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on("pageerror", (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    // 1. Default Architectural Niche Catalog (/)
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByText(/Museum Exhibition Catalogue/i).waitFor({ timeout: 15000 });
    console.log("1. Architectural Niche Catalog loaded on /");

    // 2. Salon Floorplan <-> Global Vaults <-> Architectural Grid switch
    await page.getByRole("button", { name: /Salon Floorplan/i }).click();
    await page.waitForSelector('[data-pin="true"]', { timeout: 10000 });
    await page.getByRole("button", { name: /Global Vaults/i }).click();
    await page.getByRole("button", { name: /Europe/i }).waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: /Architectural Grid/i }).click();
    console.log("2. Architectural Grid / Salon / Global switch verified");

    // 3. Lot Detail + Tadao Ando 3D Monolith / Studio Stage
    await page.goto(`${BASE_URL}/lots/${liveLot.id}`, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /3× Loupe|3x Loupe/i }).waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: /3× Loupe|3x Loupe/i }).click();
    const xrayBtn = page.getByRole("button", { name: /X-Ray/i });
    if ((await xrayBtn.count()) > 0) {
      await xrayBtn.first().click();
      await page.getByRole("button", { name: /Explode/i }).first().click();
    }
    console.log("3. Lot Detail & Tadao Ando Stage HUD verified");

    // 4. Valuation & Comps tab
    await page.getByRole("button", { name: /Valuation & Comps/i }).click();
    await page.getByText(/Confidence Score/i).waitFor({ timeout: 10000 });
    console.log("4. Valuation & Comps tab verified");

    // 5. 3x Macro Loupe
    await page.getByRole("button", { name: /Studio Gallery & 3× Loupe/i }).click();
    const loupeBtn = page.locator("#loupe-gallery button[aria-pressed]").filter({ hasText: /3× Loupe/i }).first();
    await loupeBtn.scrollIntoViewIfNeeded();
    await loupeBtn.click();
    const pressed = await loupeBtn.getAttribute("aria-pressed");
    assert(pressed === "true", "Expected 3x Loupe aria-pressed to be true");
    console.log("5. 3x Macro Loupe verified");

    // 6. Compare Drawer
    await page.getByRole("button", { name: /^Compare$/i }).first().click();
    const pill = page.getByRole("button", { name: /Compare Lots \(1\/3\)/i });
    await pill.waitFor({ timeout: 5000 });
    await pill.click();
    await page.getByText(/Side-by-Side Lot Comparison/i).waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    console.log("6. Compare Drawer verified");

    // 7. Evening Sale Stage
    await page.goto(`${BASE_URL}/evening-sale`, { waitUntil: "networkidle" });
    await page.getByText(/Evening Sale/i).first().waitFor({ timeout: 10000 });
    console.log("7. Evening Sale stage verified");

    // 8. Public SHA-256 Certificate Verification
    if (certHash) {
      await page.goto(`${BASE_URL}/verify/${certHash}`, { waitUntil: "networkidle" });
      await page.getByText(/EXACT MATCH/i).waitFor({ timeout: 10000 });
      console.log("8. Certificate verification page verified");
    }

    assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(" | ")}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(" | ")}`);
    console.log("E2E SMOKE SUITE PASSED (0 page errors, 0 console errors)");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("E2E smoke failed:", err);
  process.exit(1);
});
