import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Compass, Globe2, LayoutGrid, Minus, Plus, RotateCcw, Wifi, WifiOff } from "lucide-react";
import { apiRequest } from "../lib/api";
import { audioEngine } from "../lib/audioEngine";
import {
  SALON_WINGS,
  VAULT_REGIONS,
  getPinState,
  loadMapState,
  saveMapState,
  type MapViewMode,
} from "../lib/locations";
import { ResilientSocket, type WsStatus } from "../lib/ws";
import type { CatalogListResponse, LotCategory, LotSummary, SalonWing, VaultRegion } from "../lib/types";
import { SalonFloorplanSvg } from "../components/map/SalonFloorplanSvg";
import { GlobalVaultsSvg } from "../components/map/GlobalVaultsSvg";
import { LocationPin } from "../components/map/LocationPin";
import { LotPreviewCard } from "../components/map/LotPreviewCard";

const STATUS_FILTERS: { key: "all" | "live" | "closing_soon" | "upcoming" | "closed"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "closing_soon", label: "Closing Soon" },
  { key: "upcoming", label: "Upcoming" },
  { key: "closed", label: "Sold" },
];

const CATEGORY_FILTERS: { key: LotCategory | "all"; label: string }[] = [
  { key: "all", label: "All Wings" },
  { key: "watches", label: "Horology" },
  { key: "cars", label: "Coachworks" },
  { key: "art", label: "Fine Art" },
  { key: "jewelry", label: "High Jewelry" },
];

interface PositionedLot {
  lot: LotSummary;
  xPct: number;
  yPct: number;
}

/**
 * Fans pins that share nearly identical coordinates on the Global Vaults Map
 * (e.g., multiple lots housed at Geneva Rue du Rhône Vault) so every pin stays clickable.
 */
function spreadOverlappingPins(
  lots: LotSummary[],
  mode: MapViewMode,
  zoom: number,
): PositionedLot[] {
  const placed: PositionedLot[] = lots.map((lot) => ({
    lot,
    xPct: mode === "floorplan" ? lot.floor_x : lot.map_x,
    yPct: mode === "floorplan" ? lot.floor_y : lot.map_y,
  }));

  if (mode === "floorplan") return placed;

  const threshold = 2.6;
  const visited = new Set<number>();

  for (let i = 0; i < placed.length; i++) {
    if (visited.has(i)) continue;
    const cluster = [i];
    visited.add(i);
    for (let j = i + 1; j < placed.length; j++) {
      if (visited.has(j)) continue;
      const dist = Math.hypot(placed[i].xPct - placed[j].xPct, placed[i].yPct - placed[j].yPct);
      if (dist < threshold) {
        cluster.push(j);
        visited.add(j);
      }
    }
    if (cluster.length > 1) {
      const radius = Math.max(1.4, 2.7 / Math.pow(zoom, 0.55));
      const cx = cluster.reduce((sum, idx) => sum + placed[idx].xPct, 0) / cluster.length;
      const cy = cluster.reduce((sum, idx) => sum + placed[idx].yPct, 0) / cluster.length;
      cluster.forEach((idx, pos) => {
        const angle = (pos / cluster.length) * Math.PI * 2 - Math.PI / 2;
        placed[idx].xPct = cx + Math.cos(angle) * radius * 1.15;
        placed[idx].yPct = cy + Math.sin(angle) * radius * 1.45;
      });
    }
  }
  return placed;
}

interface LotMapPageProps {
  embedded?: boolean;
  forcedMode?: MapViewMode;
  onSelectGrid?: () => void;
}

export function LotMapPage({
  embedded = false,
  forcedMode,
  onSelectGrid,
}: LotMapPageProps = {}) {
  const initialState = useMemo(() => loadMapState(), []);
  const [lots, setLots] = useState<LotSummary[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [loading, setLoading] = useState(true);
  const [, setClockTick] = useState(0);

  const [mode, setMode] = useState<MapViewMode>(forcedMode ?? initialState.mode);
  const [region, setRegion] = useState<VaultRegion | "All">(initialState.region);
  const [wingFilter, setWingFilter] = useState<SalonWing | "All">(initialState.wingFilter);
  const [statusFilter, setStatusFilter] = useState(initialState.statusFilter);
  const [categoryFilter, setCategoryFilter] = useState<LotCategory | "all">(initialState.categoryFilter);

  // Pan / Zoom / Subtle Pointer Parallax
  const [zoom, setZoom] = useState(initialState.zoom);
  const [pan, setPan] = useState({ x: initialState.panX, y: initialState.panY });
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  // Preview Card State (hover preview OR click-locked)
  const [activeLot, setActiveLot] = useState<LotSummary | null>(null);
  const [lockedPin, setLockedPin] = useState(false);
  const [anchorPos, setAnchorPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const activeBtnRef = useRef<HTMLButtonElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const hoverLeaveTimer = useRef<number | null>(null);

  // Persist view state so returning from /lots/:id restores exact view
  useEffect(() => {
    saveMapState({
      mode,
      region,
      wingFilter,
      statusFilter,
      categoryFilter,
      zoom,
      panX: pan.x,
      panY: pan.y,
    });
  }, [mode, region, wingFilter, statusFilter, categoryFilter, zoom, pan]);

  useEffect(() => {
    if (forcedMode && forcedMode !== mode) {
      setMode(forcedMode);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setActiveLot(null);
      setLockedPin(false);
    }
  }, [forcedMode, mode]);

  // Listen for Command Palette switching floorplan <-> global
  useEffect(() => {
    const sync = () => {
      if (forcedMode) return;
      const next = loadMapState();
      setMode(next.mode);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    };
    window.addEventListener("luxe:map-state-changed", sync);
    return () => window.removeEventListener("luxe:map-state-changed", sync);
  }, [forcedMode]);

  // Periodic tick so Closing Soon pulse threshold stays accurate
  useEffect(() => {
    const id = window.setInterval(() => setClockTick((t) => t + 1), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const fetchLots = useCallback(async () => {
    try {
      const res = await apiRequest<CatalogListResponse>("/api/v1/lots?page_size=48&sort=ending_soonest");
      setLots(res.items);
      setServerOffsetMs(Date.parse(res.server_now) - Date.now());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchLots();
  }, [fetchLots]);

  // Real-time WebSocket stream for live prices, statuses, soft-close extensions, and relocated pins
  useEffect(() => {
    const sock = new ResilientSocket({
      path: "/ws/catalog",
      onStatus: setWsStatus,
      onMessage: (env) => {
        if (env.server_now) setServerOffsetMs(Date.parse(env.server_now) - Date.now());
        if (!env.lot_id) return;
        const p = env.payload;
        setLots((prev) =>
          prev.map((l) => {
            if (l.id !== env.lot_id) return l;
            if (env.type === "bid_placed") {
              return {
                ...l,
                current_price_cents: Number(p.current_price_cents ?? l.current_price_cents),
                min_next_bid_cents: Number(p.min_next_bid_cents ?? l.min_next_bid_cents),
                bid_count: Number(p.bid_count ?? l.bid_count),
                high_bidder_handle: (p.high_bidder_handle as string | null) ?? l.high_bidder_handle,
                reserve_status: (p.reserve_status as LotSummary["reserve_status"]) ?? l.reserve_status,
                ends_at: (p.ends_at as string | null) ?? l.ends_at,
                extension_count: Number(p.extension_count ?? l.extension_count),
              };
            }
            if (env.type === "lot_location_updated") {
              return {
                ...l,
                vault_region: String(p.vault_region ?? l.vault_region),
                vault_location: String(p.vault_location ?? l.vault_location),
                salon_wing: (p.salon_wing as SalonWing) ?? l.salon_wing,
                map_x: Number(p.map_x ?? l.map_x),
                map_y: Number(p.map_y ?? l.map_y),
                floor_x: Number(p.floor_x ?? l.floor_x),
                floor_y: Number(p.floor_y ?? l.floor_y),
              };
            }
            if (env.type === "lot_closed") return { ...l, status: "closed" };
            if (env.type === "lot_started") return { ...l, status: "live" };
            return l;
          }),
        );
      },
    });
    return () => sock.close();
  }, []);

  // Keep preview card synchronized with live WebSocket lot mutations
  const syncedActiveLot = useMemo(() => {
    if (!activeLot) return null;
    return lots.find((l) => l.id === activeLot.id) || activeLot;
  }, [activeLot, lots]);

  // Update anchor screen position when panning/zooming if card is open
  useEffect(() => {
    if (!activeBtnRef.current) return;
    const rect = activeBtnRef.current.getBoundingClientRect();
    setAnchorPos({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  }, [pan, zoom, mode, parallax]);

  const handleResetView = useCallback(() => {
    audioEngine.click();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRegion("All");
    setWingFilter("All");
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveLot(null);
        setLockedPin(false);
        activeBtnRef.current = null;
      } else if (e.key === "+" || e.key === "=") {
        setZoom((z) => Math.min(3.2, Math.round((z + 0.25) * 100) / 100));
      } else if (e.key === "-") {
        setZoom((z) => Math.max(0.85, Math.round((z - 0.25) * 100) / 100));
      } else if (e.key === "0") {
        handleResetView();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleResetView]);

  const handleSwitchMode = (next: MapViewMode) => {
    if (next === mode) return;
    audioEngine.unlock();
    audioEngine.mapSwitch();
    setMode(next);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setActiveLot(null);
    setLockedPin(false);
    activeBtnRef.current = null;
  };

  const handleFocusRegion = (next: VaultRegion | "All") => {
    audioEngine.click();
    setRegion(next);
    setActiveLot(null);
    setLockedPin(false);
    activeBtnRef.current = null;
    if (next === "All") {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const preset = VAULT_REGIONS.find((r) => r.id === next);
    const rect = containerRef.current?.getBoundingClientRect();
    if (!preset || !rect) return;
    // Center the region preset smoothly inside the viewport
    const dx = (0.5 - preset.focusX / 100) * Math.min(rect.width * 0.92, 1180);
    const dy = (0.5 - preset.focusY / 100) * Math.min(rect.height * 0.84, 684);
    setZoom(preset.zoom);
    setPan({ x: dx * preset.zoom, y: dy * preset.zoom });
  };

  const filteredLots = useMemo(() => {
    return lots.filter((lot) => {
      if (categoryFilter !== "all" && lot.category !== categoryFilter) return false;
      if (mode === "floorplan" && wingFilter !== "All" && lot.salon_wing !== wingFilter) return false;
      if (mode === "global" && region !== "All" && lot.vault_region !== region) return false;
      if (statusFilter !== "all") {
        const st = getPinState(lot, serverOffsetMs);
        if (statusFilter === "live" && st !== "live" && st !== "closing_soon") return false;
        if (statusFilter === "closing_soon" && st !== "closing_soon") return false;
        if (statusFilter === "upcoming" && st !== "upcoming") return false;
        if (statusFilter === "closed" && st !== "sold") return false;
      }
      return true;
    });
  }, [lots, categoryFilter, mode, wingFilter, region, statusFilter, serverOffsetMs]);

  const positionedLots = useMemo(
    () => spreadOverlappingPins(filteredLots, mode, zoom),
    [filteredLots, mode, zoom],
  );

  const liveCount = useMemo(() => lots.filter((l) => l.status === "live").length, [lots]);
  const closingSoonCount = useMemo(
    () => lots.filter((l) => getPinState(l, serverOffsetMs) === "closing_soon").length,
    [lots, serverOffsetMs],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((z) => Math.max(0.85, Math.min(3.2, Math.round(z * factor * 100) / 100)));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("[data-pin='true']")) return;
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && !isDragging) {
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      setParallax({ x: -nx * 14, y: -ny * 10 });
    }
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handlePinHoverStart = (lot: LotSummary, el: HTMLButtonElement) => {
    if (hoverLeaveTimer.current) {
      window.clearTimeout(hoverLeaveTimer.current);
      hoverLeaveTimer.current = null;
    }
    if (lockedPin && activeLot && activeLot.id !== lot.id) return;
    if (activeLot?.id !== lot.id) audioEngine.mapHover();
    activeBtnRef.current = el;
    const rect = el.getBoundingClientRect();
    setAnchorPos({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    setActiveLot(lot);
  };

  const handlePinHoverEnd = () => {
    if (lockedPin) return;
    hoverLeaveTimer.current = window.setTimeout(() => {
      setActiveLot(null);
      activeBtnRef.current = null;
    }, 180);
  };

  const handlePinClick = (lot: LotSummary, el: HTMLButtonElement) => {
    audioEngine.unlock();
    audioEngine.click();
    activeBtnRef.current = el;
    const rect = el.getBoundingClientRect();
    setAnchorPos({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
    if (lockedPin && activeLot?.id === lot.id) {
      setLockedPin(false);
      setActiveLot(null);
      activeBtnRef.current = null;
    } else {
      setActiveLot(lot);
      setLockedPin(true);
    }
  };

  const containerSize = containerRef.current?.getBoundingClientRect() || {
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  };

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onClick={() => {
        if (lockedPin || activeLot) {
          setLockedPin(false);
          setActiveLot(null);
          activeBtnRef.current = null;
        }
      }}
      className={`${
        embedded
          ? "relative w-full h-[640px] border border-[#D8D0C3]"
          : "fixed inset-0 pt-14"
      } overflow-hidden bg-[#EFEAE0] text-[#161513] select-none ${
        isDragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {/* TOP-LEFT FLOATING ARCHITECTURAL VIEW SWITCH */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          embedded ? "absolute top-4 left-4" : "fixed top-[72px] left-4 md:left-6"
        } z-30 flex flex-col gap-2.5 max-w-[92vw]`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {!embedded && (
            <div className="bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] p-0.5 inline-flex items-center">
              <button
                type="button"
                onClick={() => handleSwitchMode("floorplan")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.15em] transition-colors ${
                  mode === "floorplan"
                    ? "bg-[#9C7B4F] text-[#F8F5EE] font-medium"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                Salon Floorplan
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("global")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.15em] transition-colors ${
                  mode === "global"
                    ? "bg-[#9C7B4F] text-[#F8F5EE] font-medium"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                Global Vaults
              </button>
              {onSelectGrid ? (
                <button
                  type="button"
                  onClick={onSelectGrid}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border-l border-[#D8D0C3] text-[10px] font-mono uppercase tracking-[0.15em] text-[#6B655C] hover:text-[#161513] transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#9C7B4F]" />
                  Architectural Grid
                </button>
              ) : (
                <Link
                  to="/"
                  onClick={() => audioEngine.mapSwitch()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border-l border-[#D8D0C3] text-[10px] font-mono uppercase tracking-[0.15em] text-[#6B655C] hover:text-[#161513] transition-colors"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#9C7B4F]" />
                  Architectural Grid
                </Link>
              )}
            </div>
          )}

          <div className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] text-[10px] font-mono uppercase tracking-[0.14em] text-[#6B655C]">
            {wsStatus === "connected" ? (
              <Wifi className="w-3 h-3 text-[#9C7B4F]" />
            ) : (
              <WifiOff className="w-3 h-3 text-[#A82424]" />
            )}
            <span>
              {liveCount} Live{closingSoonCount > 0 ? ` · ${closingSoonCount} Closing` : ""}
            </span>
          </div>
        </div>

        {/* Region Filter Chips (Global Vaults mode) OR Wing Chips (Floorplan mode) */}
        {mode === "global" ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => handleFocusRegion("All")}
              className={`px-3 py-1 text-[10px] font-mono uppercase tracking-[0.14em] border transition-colors ${
                region === "All"
                  ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                  : "bg-[#F8F5EE]/95 border-[#D8D0C3] text-[#6B655C] hover:text-[#161513]"
              }`}
            >
              All ({lots.length})
            </button>
            {VAULT_REGIONS.map((r) => {
              const count = lots.filter((l) => l.vault_region === r.id).length;
              const active = region === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleFocusRegion(r.id)}
                  className={`px-3 py-1 text-[10px] font-mono uppercase tracking-[0.14em] border transition-colors ${
                    active
                      ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE] font-medium"
                      : "bg-[#F8F5EE]/95 border-[#D8D0C3] text-[#6B655C] hover:text-[#161513]"
                  }`}
                >
                  {r.shortLabel} ({count})
                </button>
              );
            })}
          </div>
        ) : (
          wingFilter !== "All" && (
            <button
              type="button"
              onClick={() => {
                audioEngine.click();
                setWingFilter("All");
              }}
              className="self-start px-3 py-1 text-[10px] font-mono uppercase tracking-[0.14em] bg-[#F8F5EE] border border-[#9C7B4F] text-[#7D6038]"
            >
              {wingFilter} × Show All Wings
            </button>
          )
        )}
      </div>

      {/* INTERACTIVE DAYLIGHT ARCHITECTURAL BLUEPRINT STAGE */}
      <div className={`w-full h-full flex items-center justify-center ${embedded ? "p-4 pb-16" : "pt-6 pb-16 px-2 md:px-8"}`}>
        <div
          style={{
            transform: `translate3d(${pan.x + parallax.x}px, ${pan.y + parallax.y}px, 0) scale(${zoom})`,
            transition: isDragging ? "none" : "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className={`relative w-full ${
            mode === "floorplan"
              ? "max-w-[1120px] aspect-[1000/680]"
              : "max-w-[1200px] aspect-[1000/580]"
          } ${embedded ? "max-h-[540px]" : "max-h-[calc(100vh-11.5rem)]"} will-change-transform`}
        >
          {mode === "floorplan" ? (
            <SalonFloorplanSvg
              lots={lots}
              activeWing={wingFilter}
              onSelectWing={(wing) => {
                audioEngine.click();
                setWingFilter(wing);
              }}
            />
          ) : (
            <GlobalVaultsSvg
              lots={lots}
              activeRegion={region}
              onSelectHub={(_, hubRegion) => handleFocusRegion(hubRegion)}
            />
          )}

          {/* LIVE LOT PINS OVERLAY */}
          <div className="absolute inset-0 pointer-events-none">
            {positionedLots.map(({ lot, xPct, yPct }) => (
              <LocationPin
                key={lot.id}
                lot={lot}
                xPct={xPct}
                yPct={yPct}
                state={getPinState(lot, serverOffsetMs)}
                active={syncedActiveLot?.id === lot.id}
                zoom={zoom}
                onHoverStart={handlePinHoverStart}
                onHoverEnd={handlePinHoverEnd}
                onClick={handlePinClick}
              />
            ))}
          </div>
        </div>
      </div>

      {/* EMPTY / LOADING NOTICE */}
      {!loading && filteredLots.length === 0 && (
        <div className={`${embedded ? "absolute" : "fixed"} inset-0 pointer-events-none flex items-center justify-center z-20`}>
          <div className="pointer-events-auto bg-[#F8F5EE] px-6 py-4 text-center space-y-2 border border-[#D8D0C3]">
            <div className="font-serif uppercase text-xl text-[#161513]">No lots match these filters</div>
            <button
              type="button"
              onClick={() => {
                audioEngine.click();
                setStatusFilter("all");
                setCategoryFilter("all");
                setWingFilter("All");
                setRegion("All");
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#9C7B4F] underline"
            >
              Reset Map Filters
            </button>
          </div>
        </div>
      )}

      {/* RIGHT-EDGE MINIMAL ZOOM / PAN CONTROLS */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${embedded ? "absolute right-4 bottom-14" : "fixed right-4 md:right-6 bottom-[82px] md:bottom-6"} z-30 flex flex-col gap-1.5`}
      >
        <div className="bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] p-0.5 flex flex-col items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setZoom((z) => Math.min(3.2, Math.round((z + 0.3) * 100) / 100));
            }}
            aria-label="Zoom in"
            className="w-8 h-8 flex items-center justify-center text-[#6B655C] hover:text-[#161513] hover:bg-[#EAE3D6] transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[9.5px] text-[#6B655C] tabular-nums py-0.5">
            {zoom.toFixed(1)}×
          </span>
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setZoom((z) => Math.max(0.85, Math.round((z - 0.3) * 100) / 100));
            }}
            aria-label="Zoom out"
            className="w-8 h-8 flex items-center justify-center text-[#6B655C] hover:text-[#161513] hover:bg-[#EAE3D6] transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="w-5 h-px bg-[#D8D0C3] my-0.5" />
          <button
            type="button"
            onClick={handleResetView}
            aria-label="Reset view"
            title="Reset map zoom & position (0)"
            className="w-8 h-8 flex items-center justify-center text-[#6B655C] hover:text-[#9C7B4F] hover:bg-[#EAE3D6] transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* BOTTOM FLOATING STATUS & CATEGORY FILTER STRIP */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${embedded ? "absolute bottom-3" : "fixed bottom-4"} left-4 right-4 z-30 flex flex-wrap items-center justify-center gap-2 pointer-events-none`}
      >
        <div className="pointer-events-auto bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] px-1.5 py-1 flex items-center gap-1 overflow-x-auto max-w-full">
          {STATUS_FILTERS.map((st) => {
            const active = statusFilter === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setStatusFilter(st.key);
                }}
                className={`px-3 py-1 text-[10px] font-mono uppercase tracking-[0.14em] transition-colors whitespace-nowrap flex items-center gap-1.5 ${
                  active
                    ? st.key === "live" || st.key === "closing_soon"
                      ? "bg-[#A82424] text-[#F8F5EE]"
                      : "bg-[#9C7B4F] text-[#F8F5EE]"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                {st.key === "live" && (
                  <span className={`w-1.5 h-1.5 rounded-full ${active ? "bg-[#F8F5EE]" : "bg-[#A82424]"} animate-live-dot`} />
                )}
                {st.key === "closing_soon" && (
                  <span className={`w-1.5 h-1.5 rounded-full ${active ? "bg-[#F8F5EE]" : "bg-[#A82424]"} animate-pulse`} />
                )}
                {st.label}
              </button>
            );
          })}

          <span className="h-4 w-px bg-[#D8D0C3] mx-1 shrink-0" />

          {CATEGORY_FILTERS.map((cat) => {
            const active = categoryFilter === cat.key;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setCategoryFilter(cat.key);
                  if (mode === "floorplan") {
                    const matchedWing = SALON_WINGS.find((w) => w.category === cat.key);
                    setWingFilter(cat.key === "all" ? "All" : matchedWing?.id || "All");
                  }
                }}
                className={`px-2.5 py-1 text-[10px] font-mono uppercase tracking-[0.14em] transition-colors whitespace-nowrap border ${
                  active
                    ? "bg-[#F4F0E8] text-[#161513] border-[#9C7B4F] font-medium"
                    : "text-[#6B655C] hover:text-[#161513] border-transparent"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* LEGEND MICRO-BADGE (bottom-left on desktop) */}
      <div className={`hidden xl:flex ${embedded ? "absolute left-4 bottom-4" : "fixed left-6 bottom-5"} z-20 items-center gap-3.5 text-[9.5px] font-mono uppercase tracking-[0.14em] text-[#6B655C] pointer-events-none`}>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#A82424] border border-[#D8D0C3]" />
          Live
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F8F5EE] border border-[#9C7B4F]" />
          Upcoming
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F8F5EE] border border-[#D8D0C3]" />
          Sold
        </span>
        <span className="opacity-70">· {filteredLots.length} Shown</span>
      </div>

      {/* FLOATING ARCHITECTURAL PREVIEW CARD */}
      {syncedActiveLot && (
        <LotPreviewCard
          lot={syncedActiveLot}
          anchorRect={anchorPos}
          containerRect={{ width: containerSize.width, height: containerSize.height }}
          serverOffsetMs={serverOffsetMs}
          locked={lockedPin}
          onClose={() => {
            setLockedPin(false);
            setActiveLot(null);
            activeBtnRef.current = null;
          }}
          onInspect={() => {
            saveMapState({
              mode,
              region,
              wingFilter,
              statusFilter,
              categoryFilter,
              zoom,
              panX: pan.x,
              panY: pan.y,
            });
          }}
          onMouseEnterCard={() => {
            if (hoverLeaveTimer.current) {
              window.clearTimeout(hoverLeaveTimer.current);
              hoverLeaveTimer.current = null;
            }
          }}
          onMouseLeaveCard={() => {
            if (!lockedPin) {
              setActiveLot(null);
              activeBtnRef.current = null;
            }
          }}
        />
      )}
    </div>
  );
}
