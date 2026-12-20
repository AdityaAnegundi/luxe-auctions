import type { LotSummary, SpatialAnnotation } from "./types";

export const MAX_SPATIAL_PINS = 12;

export function getLotInspectionCta(lot: Pick<LotSummary, "model_url" | "status">): string {
  if (lot.model_url) return "Enter 3D Vitrine";
  return lot.status === "passed" ? "Submit Private Offer" : "Inspect Lot";
}

export function clampCoordinate(value: number, min = -2.5, max = 2.5): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(min, Math.min(max, value));
  return Math.round(clamped * 1000) / 1000;
}

export function normalizeRaycastPoint(
  point: [number, number, number],
): [number, number, number] {
  return [
    clampCoordinate(point[0]),
    clampCoordinate(point[1]),
    clampCoordinate(point[2]),
  ];
}

export function createSpatialPin(
  label: string,
  detail: string,
  position: [number, number, number],
  id?: string,
): SpatialAnnotation {
  return {
    id: (id || `pin-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`).trim(),
    label: label.trim(),
    detail: detail.trim(),
    part: "raycast",
    position: normalizeRaycastPoint(position),
  };
}

export function appendSpatialPin(
  existing: SpatialAnnotation[],
  nextPin: SpatialAnnotation,
): { pins: SpatialAnnotation[]; limitReached: boolean } {
  if (existing.length >= MAX_SPATIAL_PINS) {
    return { pins: existing, limitReached: true };
  }
  return { pins: [...existing, nextPin], limitReached: false };
}
