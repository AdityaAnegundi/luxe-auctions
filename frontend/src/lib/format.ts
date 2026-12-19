export function formatUsd(cents: number, includeZeroCents = false): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = abs / 100;
  const formatted = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: includeZeroCents || abs % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: includeZeroCents || abs % 100 !== 0 ? 2 : 0,
  }).format(dollars);
  return neg ? `-${formatted}` : formatted;
}

export function formatEstimateRange(lowCents: number, highCents: number): string {
  return `${formatUsd(lowCents)} – ${formatUsd(highCents)}`;
}

export function getIncrementCents(currentPriceCents: number): number {
  if (currentPriceCents < 100_000) return 5_000;
  if (currentPriceCents < 500_000) return 10_000;
  if (currentPriceCents < 1_000_000) return 25_000;
  if (currentPriceCents < 2_500_000) return 50_000;
  if (currentPriceCents < 10_000_000) return 100_000;
  if (currentPriceCents < 25_000_000) return 250_000;
  if (currentPriceCents < 100_000_000) return 500_000;
  if (currentPriceCents < 500_000_000) return 2_500_000;
  return 5_000_000;
}

export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return "00:00";
  const totalSec = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (days > 0) return `${days}d ${pad(hours)}h ${pad(minutes)}m`;
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function categoryLabel(category: string): string {
  switch (category) {
    case "watches":
      return "Fine Watches";
    case "cars":
      return "Collector Cars";
    case "art":
      return "Rare Art";
    case "jewelry":
      return "Heritage Jewelry";
    default:
      return category;
  }
}

export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100);
}
