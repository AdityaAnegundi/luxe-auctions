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
const OUT_DIR = path.join(ROOT, "docs", "media");
const BASE_URL = process.env.BASE_URL || "http://localhost:5173";
const API_URL = process.env.API_URL || "http://127.0.0.1:8000";

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const lotsRes = await fetch(`${API_URL}/api/v1/lots?page_size=24`);
  const lotsData = await lotsRes.json();
  const liveLot = lotsData.items.find((l) => l.status === "live") || lotsData.items[0];
  const closedLot =
    lotsData.items.find((l) => l.status === "closed" && l.lot_number === "LA-2026-012") ||
    lotsData.items.find((l) => l.status === "closed");

  let certHash = null;
  if (closedLot) {
    const det = await (await fetch(`${API_URL}/api/v1/lots/${closedLot.id}`)).json();
    certHash = det.cert_hash || null;
  }

  const browser = await chromium.launch({
    channel: "msedge",
    headless: true,
    args: ["--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader-webgl", "--enable-unsafe-swiftshader"],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    // 1. Warm Alabaster Lot Location Map
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.evaluate(() => localStorage.setItem("luxe_studio_theme", "light"));
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT_DIR, "lot-map-daylight.png") });
    console.log("Captured lot-map-daylight.png");

    // 2. Obsidian 3D Vitrine Lot Detail
    if (liveLot) {
      await page.evaluate(() => localStorage.setItem("luxe_studio_theme", "dark"));
      await page.goto(`${BASE_URL}/lots/${liveLot.id}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(2800);
      await page.screenshot({ path: path.join(OUT_DIR, "vitrine-3d-obsidian.png") });
      console.log("Captured vitrine-3d-obsidian.png");
    }

    // 3. Sign in as House Director & capture Live Evening Sale Stage
    await page.evaluate(() => localStorage.setItem("luxe_studio_theme", "light"));
    await page.goto(`${BASE_URL}/login`, { waitUntil: "networkidle" });
    await page.getByText("House Director").first().click();
    await page.waitForTimeout(1000);

    await page.goto(`${BASE_URL}/evening-sale`, { waitUntil: "networkidle" });
    const commenceBtn = page.getByRole("button", { name: /Commence Live Evening Sale|Launch Evening Sale Now/i }).first();
    if (await commenceBtn.isVisible().catch(() => false)) {
      await commenceBtn.click();
      await page.waitForTimeout(1200);
    }
    await page.waitForTimeout(1000);
    await page.screenshot({ path: path.join(OUT_DIR, "evening-sale.png") });
    console.log("Captured evening-sale.png");

    // 4. Admin Telemetry
    await page.goto(`${BASE_URL}/admin?tab=telemetry`, { waitUntil: "networkidle" });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(OUT_DIR, "admin-telemetry.png") });
    console.log("Captured admin-telemetry.png");

    // 5. Public SHA-256 Certificate Verification Page
    if (certHash) {
      await page.goto(`${BASE_URL}/verify/${certHash}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(OUT_DIR, "certificate-verify.png") });
      console.log("Captured certificate-verify.png");
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("Showcase capture failed:", err);
  process.exit(1);
});
