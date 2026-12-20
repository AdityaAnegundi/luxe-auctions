/**
 * Automated visual showcase capture script using Playwright + local Microsoft Edge.
 * Expects both servers running (e.g. via `.\start.bat` or spawned by caller).
 *
 * Usage:
 *   node frontend/scripts/capture_showcase.mjs
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const OUT_DIR = path.join(ROOT, "docs", "screenshots");
const BASE_URL = process.env.BASE_URL || "http://localhost:5173";
const API_URL = process.env.API_URL || "http://127.0.0.1:8000";

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`Showcase capture assertion failed: ${msg}`);
  }
}

async function waitForGlbStageReady(page) {
  await page.locator("canvas").first().waitFor({ state: "visible", timeout: 15000 });
  const loadingStatus = page.locator('[role="status"]').filter({ hasText: /Loading 3D model/i });
  await loadingStatus.waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
  const errorAlert = page.locator('[role="alert"]').filter({ hasText: /unavailable/i });
  if ((await errorAlert.count()) > 0) {
    const msg = await errorAlert.first().innerText();
    throw new Error(`3D vitrine rendered an error notice: ${msg}`);
  }
  await page.waitForTimeout(1800);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const lotsRes = await fetch(`${API_URL}/api/v1/lots?page_size=48`);
  assert(lotsRes.ok, `Expected 200 from /api/v1/lots, got ${lotsRes.status}`);
  const lotsData = await lotsRes.json();
  const lot01 =
    lotsData.items.find((l) => l.lot_number === "LA-2026-001") ||
    lotsData.items.find((l) => Boolean(l.model_url)) ||
    lotsData.items[0];
  assert(Boolean(lot01), "Lot 01 must exist in catalog");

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
        const text = msg.text();
        if (text.includes("401 (Unauthorized)") || text.includes("404 (Not Found)")) return;
        consoleErrors.push(text);
      }
    });

    // 1. Default Daylight Travertine Architectural Niche Catalog on /
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.getByText(/Museum Exhibition Catalogue/i).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT_DIR, "catalog-niche-grid.png") });
    console.log("Captured catalog-niche-grid.png");

    // 2. Lot 01 (Patek Philippe) live 3D .glb watch on Tadao Ando Monolith stage
    await page.goto(`${BASE_URL}/lots/${lot01.id}`, { waitUntil: "networkidle" });
    await waitForGlbStageReady(page);
    await page.screenshot({ path: path.join(OUT_DIR, "lot-ando-3d-vitrine.png") });
    console.log("Captured lot-ando-3d-vitrine.png");

    // 3. Daylight Evening Sale stage (signed in as House Director so rostrum is live)
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await page.getByText("House Director").first().click();
    await page.waitForTimeout(1000);

    await page.goto(`${BASE_URL}/evening-sale`, { waitUntil: "networkidle" });
    const commenceBtn = page
      .getByRole("button", { name: /Commence Live Evening Sale|Launch Evening Sale Now/i })
      .first();
    if (await commenceBtn.isVisible().catch(() => false)) {
      await commenceBtn.click();
      await page.getByText(/ON THE BLOCK/i).first().waitFor({ timeout: 10000 });
    } else {
      await page.getByText(/ON THE BLOCK|GOING ONCE|GOING TWICE|FAIR WARNING|HAMMER DOWN/i).first().waitFor({ timeout: 10000 }).catch(() => {});
    }
    if ((await page.locator("canvas").count()) > 0) {
      await waitForGlbStageReady(page);
    } else {
      await page.waitForTimeout(1400);
    }
    await page.screenshot({ path: path.join(OUT_DIR, "evening-sale-stage.png") });
    console.log("Captured evening-sale-stage.png");

    const endBtn = page.getByRole("button", { name: /End Sale/i }).first();
    if (await endBtn.isVisible().catch(() => false)) {
      await endBtn.click();
      await page.waitForTimeout(600);
    }

    // 4. Daylight Salon Floorplan / Lot Map view
    await page.goto(`${BASE_URL}/salon`, { waitUntil: "networkidle" });
    const floorplanBtn = page.getByRole("button", { name: /Salon Floorplan/i });
    if (await floorplanBtn.isVisible().catch(() => false)) {
      await floorplanBtn.click();
    }
    await page.waitForSelector('[data-pin="true"]', { timeout: 10000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, "salon-floorplan-map.png") });
    console.log("Captured salon-floorplan-map.png");

    assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(" | ")}`);
    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(" | ")}`);
    console.log("Showcase capture completed with 0 page/console errors.");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Showcase capture failed:", err);
  process.exit(1);
});
