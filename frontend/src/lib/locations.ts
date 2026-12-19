import type { LotCategory, LotSummary, SalonWing, VaultRegion } from "./types";

export const CLOSING_SOON_MS = 15 * 60 * 1000; // 15 minutes
export const MAP_VIEW_STORAGE_KEY = "luxe_lot_map_state_v1";

export type MapViewMode = "floorplan" | "global";

export interface SavedMapState {
  mode: MapViewMode;
  region: VaultRegion | "All";
  statusFilter: "all" | "live" | "closing_soon" | "upcoming" | "closed";
  categoryFilter: LotCategory | "all";
  wingFilter: SalonWing | "All";
  zoom: number;
  panX: number;
  panY: number;
}

export const DEFAULT_MAP_STATE: SavedMapState = {
  mode: "floorplan",
  region: "All",
  statusFilter: "all",
  categoryFilter: "all",
  wingFilter: "All",
  zoom: 1,
  panX: 0,
  panY: 0,
};

export function loadMapState(): SavedMapState {
  try {
    const raw = sessionStorage.getItem(MAP_VIEW_STORAGE_KEY);
    if (!raw) return DEFAULT_MAP_STATE;
    const parsed = JSON.parse(raw) as Partial<SavedMapState>;
    return {
      mode: parsed.mode === "global" ? "global" : "floorplan",
      region: parsed.region || "All",
      statusFilter: parsed.statusFilter || "all",
      categoryFilter: parsed.categoryFilter || "all",
      wingFilter: parsed.wingFilter || "All",
      zoom: typeof parsed.zoom === "number" && parsed.zoom >= 0.75 && parsed.zoom <= 3.5 ? parsed.zoom : 1,
      panX: typeof parsed.panX === "number" ? parsed.panX : 0,
      panY: typeof parsed.panY === "number" ? parsed.panY : 0,
    };
  } catch {
    return DEFAULT_MAP_STATE;
  }
}

export function saveMapState(state: SavedMapState): void {
  try {
    sessionStorage.setItem(MAP_VIEW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export interface WingDefinition {
  id: SalonWing;
  shortLabel: string;
  code: string;
  category: LotCategory;
  subtitle: string;
  /** Bounds in normalized 0..100 coordinate space */
  x: number;
  y: number;
  w: number;
  h: number;
  defaultFloorX: number;
  defaultFloorY: number;
}

export const SALON_WINGS: WingDefinition[] = [
  {
    id: "Horology Vault",
    shortLabel: "Horology",
    code: "WING I",
    category: "watches",
    subtitle: "Grand Complications & Independent Watchmaking",
    x: 6,
    y: 9,
    w: 36,
    h: 35,
    defaultFloorX: 24,
    defaultFloorY: 25,
  },
  {
    id: "Coachworks Pavilion",
    shortLabel: "Coachworks",
    code: "WING II",
    category: "cars",
    subtitle: "Scaglietti, Homologation & Concours Motorcars",
    x: 58,
    y: 9,
    w: 36,
    h: 35,
    defaultFloorX: 76,
    defaultFloorY: 25,
  },
  {
    id: "Fine Art Gallery",
    shortLabel: "Fine Art",
    code: "WING III",
    category: "art",
    subtitle: "Post-War Abstraction, Sculpture & Works on Paper",
    x: 6,
    y: 56,
    w: 36,
    h: 35,
    defaultFloorX: 24,
    defaultFloorY: 74,
  },
  {
    id: "High Jewelry Salon",
    shortLabel: "High Jewelry",
    code: "WING IV",
    category: "jewelry",
    subtitle: "Type IIa Diamonds, Burmese Rubies & Kashmir Sapphires",
    x: 58,
    y: 56,
    w: 36,
    h: 35,
    defaultFloorX: 76,
    defaultFloorY: 74,
  },
];

export function detectWingFromFloorCoords(fx: number, fy: number): SalonWing {
  if (fx < 50 && fy < 50) return "Horology Vault";
  if (fx >= 50 && fy < 50) return "Coachworks Pavilion";
  if (fx < 50 && fy >= 50) return "Fine Art Gallery";
  return "High Jewelry Salon";
}

export function defaultWingForCategory(category: LotCategory): SalonWing {
  switch (category) {
    case "watches":
      return "Horology Vault";
    case "cars":
      return "Coachworks Pavilion";
    case "art":
      return "Fine Art Gallery";
    case "jewelry":
      return "High Jewelry Salon";
  }
}

export interface VaultRegionPreset {
  id: VaultRegion;
  shortLabel: string;
  /** Focus center in 0..100 normalized space */
  focusX: number;
  focusY: number;
  zoom: number;
}

export const VAULT_REGIONS: VaultRegionPreset[] = [
  { id: "Europe", shortLabel: "Europe", focusX: 50, focusY: 23, zoom: 2.35 },
  { id: "North America", shortLabel: "N. America", focusX: 21, focusY: 29, zoom: 1.9 },
  { id: "Middle East", shortLabel: "Middle East", focusX: 64, focusY: 39, zoom: 2.2 },
  { id: "Asia-Pacific", shortLabel: "Asia-Pacific", focusX: 84, focusY: 42, zoom: 1.85 },
];

export interface VaultHubPreset {
  name: string;
  city: string;
  region: VaultRegion;
  map_x: number;
  map_y: number;
}

/** Projects real (longitude, latitude) into normalized 0..100 world map space. */
export function projectLonLat(lon: number, lat: number): [number, number] {
  const x = ((lon + 160) / 335) * 100;
  const y = ((75 - lat) / 130) * 100;
  return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
}

export const VAULT_HUBS: VaultHubPreset[] = [
  { name: "Geneva Rue du Rhône Vault", city: "Geneva", region: "Europe", map_x: 49.6, map_y: 22.2 },
  { name: "Zurich Bahnhofstrasse Vault", city: "Zurich", region: "Europe", map_x: 50.3, map_y: 21.2 },
  { name: "London Mayfair Vault", city: "London", region: "Europe", map_x: 47.7, map_y: 18.1 },
  { name: "Paris Place Vendôme Salon", city: "Paris", region: "Europe", map_x: 48.4, map_y: 20.1 },
  { name: "Modena Scaglietti Vault", city: "Modena", region: "Europe", map_x: 51.0, map_y: 23.4 },
  { name: "New York Chelsea Gallery", city: "New York", region: "North America", map_x: 25.7, map_y: 26.4 },
  { name: "Monterey Concours Hangar", city: "Monterey", region: "North America", map_x: 11.4, map_y: 29.5 },
  { name: "Dubai DIFC Private Vault", city: "Dubai", region: "Middle East", map_x: 64.3, map_y: 38.3 },
  { name: "Singapore Marina Freeport", city: "Singapore", region: "Asia-Pacific", map_x: 78.7, map_y: 56.7 },
  { name: "Kyoto Higashiyama Pavilion", city: "Kyoto", region: "Asia-Pacific", map_x: 88.3, map_y: 30.8 },
  { name: "Tokyo Ginza Horology Vault", city: "Tokyo", region: "Asia-Pacific", map_x: 89.5, map_y: 30.2 },
];

export function detectRegionFromMapCoords(mx: number, my: number): VaultRegion {
  if (mx < 38) return "North America";
  if (mx >= 56 && mx < 72 && my > 26 && my < 54) return "Middle East";
  if (mx >= 72) return "Asia-Pacific";
  return "Europe";
}

function coordsToPath(points: [number, number][], w = 1000, h = 580): string {
  return (
    points
      .map(([lon, lat], idx) => {
        const [px, py] = projectLonLat(lon, lat);
        const sx = ((px / 100) * w).toFixed(1);
        const sy = ((py / 100) * h).toFixed(1);
        return `${idx === 0 ? "M" : "L"}${sx},${sy}`;
      })
      .join(" ") + " Z"
  );
}

/** Minimalist, geographically aligned architectural continent polygons for viewBox 0 0 1000 580. */
export const WORLD_LAND_PATHS: { id: string; d: string }[] = [
  // North America
  {
    id: "north-america",
    d: coordsToPath([
      [-158, 60], [-152, 70], [-134, 70], [-110, 68], [-94, 62], [-84, 62],
      [-76, 56], [-64, 58], [-55, 52], [-60, 46], [-70, 42], [-75, 35],
      [-81, 25], [-84, 29], [-95, 29], [-97, 22], [-88, 21], [-83, 10],
      [-78, 8], [-82, 8], [-92, 14], [-105, 20], [-114, 31], [-122, 37],
      [-125, 49], [-137, 58], [-150, 60],
    ]),
  },
  // Greenland
  {
    id: "greenland",
    d: coordsToPath([
      [-53, 60], [-42, 60], [-24, 69], [-18, 74], [-34, 74], [-58, 74], [-60, 67],
    ]),
  },
  // South America
  {
    id: "south-america",
    d: coordsToPath([
      [-78, 9], [-66, 10], [-52, 4], [-36, -6], [-39, -15], [-43, -23],
      [-52, -33], [-64, -42], [-67, -53], [-74, -52], [-73, -38], [-71, -18],
      [-80, -4],
    ]),
  },
  // Europe (continental + Iberia + Italy + Balkans + Scandinavia)
  {
    id: "europe",
    d: coordsToPath([
      [-9, 37], [-9, 43], [-2, 44], [-4, 48], [2, 51], [8, 54],
      [9, 57], [5, 61], [14, 68], [28, 71], [40, 67], [46, 56],
      [42, 46], [29, 46], [28, 41], [22, 37], [18, 41], [12, 45],
      [16, 40], [11, 41], [8, 44], [3, 43], [-1, 37], [-6, 36],
    ]),
  },
  // UK & Ireland
  {
    id: "uk",
    d: coordsToPath([
      [-5.5, 50.2], [1.5, 51.2], [1.2, 53], [-2, 58.2], [-5.2, 57.5], [-4.5, 53],
    ]),
  },
  // Africa
  {
    id: "africa",
    d: coordsToPath([
      [-17, 15], [-13, 27], [-6, 35], [10, 37], [15, 32], [25, 32],
      [32, 31], [38, 22], [44, 12], [51, 11], [41, -4], [40, -16],
      [35, -24], [28, -33], [18, -34], [14, -22], [12, -6], [8, 4],
      [-4, 5], [-14, 9],
    ]),
  },
  // Madagascar
  {
    id: "madagascar",
    d: coordsToPath([[44, -25], [47, -25], [50, -13], [46, -15]]),
  },
  // Asia + Middle East + India + SE Asia
  {
    id: "asia",
    d: coordsToPath([
      [27, 40], [36, 36], [42, 44], [44, 56], [40, 67], [68, 72],
      [105, 73], [140, 71], [169, 66], [162, 56], [142, 52], [134, 43],
      [129, 36], [122, 38], [121, 30], [116, 22], [109, 20], [106, 10],
      [103.5, 1.3], [100, 5], [96, 16], [88, 22], [80, 14], [77, 8],
      [72, 20], [66, 25], [57, 25], [56, 22], [59, 21], [52, 16],
      [44, 13], [35, 30], [34, 34], [27, 36],
    ]),
  },
  // Japan Archipelago
  {
    id: "japan",
    d: coordsToPath([
      [130, 31.5], [133, 33.5], [136.5, 34.8], [140.5, 35.5], [142, 39.5],
      [145, 44], [141, 44], [139, 38.5], [135.2, 36], [131.5, 34],
    ]),
  },
  // Sumatra / Borneo / Indonesia hint
  {
    id: "indonesia",
    d: coordsToPath([[96, 5], [105, -5.5], [116, -8], [118, -7], [104, -3], [98, 4]]),
  },
  {
    id: "borneo",
    d: coordsToPath([[109, 1.5], [115, 6], [119, 1], [116, -3], [110, -2]]),
  },
  // Australia
  {
    id: "australia",
    d: coordsToPath([
      [114, -22], [122, -17], [131, -12], [142, -11], [150, -21],
      [153, -28], [149, -37], [140, -37], [131, -32], [115, -34], [113, -26],
    ]),
  },
  // New Zealand
  {
    id: "nz",
    d: coordsToPath([[167, -45], [174, -41], [178, -37], [174, -35], [171, -41], [166, -45]]),
  },
];

export type PinVisualState = "closing_soon" | "live" | "upcoming" | "sold";

export function getPinState(lot: LotSummary, serverOffsetMs: number): PinVisualState {
  if (lot.status === "live") {
    if (lot.ends_at) {
      const remaining = Date.parse(lot.ends_at) - (Date.now() + serverOffsetMs);
      if (remaining > 0 && remaining <= CLOSING_SOON_MS) {
        return "closing_soon";
      }
    }
    return "live";
  }
  if (lot.status === "upcoming") return "upcoming";
  return "sold";
}

export function extractShortLotCode(lotNumber: string): string {
  const parts = lotNumber.split("-");
  const last = parts[parts.length - 1] || lotNumber;
  return last.replace(/^0+/, "") || "0";
}
