import type { LotSummary } from "./types";

export const MAX_COMPARE_LOTS = 3;

export interface CompareToggleResult {
  items: LotSummary[];
  action: "added" | "removed" | "limit_reached";
}

export function toggleCompareQueue(
  current: LotSummary[],
  lot: LotSummary,
): CompareToggleResult {
  const exists = current.some((item) => item.id === lot.id);
  if (exists) {
    return {
      items: current.filter((item) => item.id !== lot.id),
      action: "removed",
    };
  }
  if (current.length >= MAX_COMPARE_LOTS) {
    return {
      items: current,
      action: "limit_reached",
    };
  }
  return {
    items: [...current, lot],
    action: "added",
  };
}

export function upsertCompareItem(current: LotSummary[], lot: LotSummary): LotSummary[] {
  const idx = current.findIndex((x) => x.id === lot.id);
  if (idx === -1) return current;
  const copy = [...current];
  copy[idx] = lot;
  return copy;
}
