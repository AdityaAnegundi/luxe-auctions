import React, { useRef, useState } from "react";
import { Compass, Globe2, MapPin } from "lucide-react";
import {
  SALON_WINGS,
  VAULT_HUBS,
  VAULT_REGIONS,
  detectRegionFromMapCoords,
  detectWingFromFloorCoords,
} from "../../lib/locations";
import type { SalonWing, VaultRegion } from "../../lib/types";
import { SalonFloorplanSvg } from "./SalonFloorplanSvg";
import { GlobalVaultsSvg } from "./GlobalVaultsSvg";
import { audioEngine } from "../../lib/audioEngine";

export interface LotLocationValue {
  vault_region: string;
  vault_location: string;
  salon_wing: SalonWing;
  map_x: number;
  map_y: number;
  floor_x: number;
  floor_y: number;
}

interface MiniMapPickerProps {
  value: LotLocationValue;
  onChange: (next: LotLocationValue) => void;
  title?: string;
}

/**
 * Colewest-style live-preview interactive mini-map picker for Consignor & Admin forms.
 * Clicking directly places the pin and auto-detects salon wing / vault region.
 */
export function MiniMapPicker({ value, onChange, title = "Lot Location Placement" }: MiniMapPickerProps) {
  const [mapMode, setMapMode] = useState<"floorplan" | "global">("floorplan");
  const stageRef = useRef<HTMLDivElement>(null);

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rx = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10));
    const ry = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10));
    audioEngine.click();

    if (mapMode === "floorplan") {
      const detectedWing = detectWingFromFloorCoords(rx, ry);
      onChange({ ...value, floor_x: rx, floor_y: ry, salon_wing: detectedWing });
    } else {
      const detectedRegion = detectRegionFromMapCoords(rx, ry);
      onChange({ ...value, map_x: rx, map_y: ry, vault_region: detectedRegion });
    }
  };

  const applyHubPreset = (hubName: string) => {
    const hub = VAULT_HUBS.find((h) => h.name === hubName);
    if (!hub) return;
    audioEngine.click();
    onChange({
      ...value,
      vault_region: hub.region,
      vault_location: hub.name,
      map_x: hub.map_x,
      map_y: hub.map_y,
    });
  };

  const applyWingPreset = (wingId: SalonWing) => {
    const wing = SALON_WINGS.find((w) => w.id === wingId);
    if (!wing) return;
    audioEngine.click();
    onChange({
      ...value,
      salon_wing: wing.id,
      floor_x: wing.defaultFloorX,
      floor_y: wing.defaultFloorY,
    });
  };

  const pinX = mapMode === "floorplan" ? value.floor_x : value.map_x;
  const pinY = mapMode === "floorplan" ? value.floor_y : value.map_y;

  return (
    <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-1.5">
            <MapPin className="w-3 h-3" /> {title}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Click anywhere on the {mapMode === "floorplan" ? "Salon Floorplan" : "Global Vaults Map"} to position this lot&apos;s live pin.
          </p>
        </div>

        <div className="inline-flex rounded-full p-0.5 border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
          <button
            type="button"
            onClick={() => {
              audioEngine.mapSwitch();
              setMapMode("floorplan");
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] uppercase tracking-[0.12em] transition-colors ${
              mapMode === "floorplan"
                ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Compass className="w-3 h-3" /> Floorplan
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.mapSwitch();
              setMapMode("global");
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] uppercase tracking-[0.12em] transition-colors ${
              mapMode === "global"
                ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Globe2 className="w-3 h-3" /> Global Vault
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="editorial-label text-[var(--text-muted)] block mb-1">Vault Region</label>
          <select
            value={value.vault_region}
            onChange={(e) => onChange({ ...value, vault_region: e.target.value as VaultRegion })}
            className="w-full px-3 py-2 rounded-sm editorial-input text-xs"
          >
            {VAULT_REGIONS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="editorial-label text-[var(--text-muted)] block mb-1">Vault Hub Preset</label>
          <select
            value={VAULT_HUBS.some((h) => h.name === value.vault_location) ? value.vault_location : ""}
            onChange={(e) => applyHubPreset(e.target.value)}
            className="w-full px-3 py-2 rounded-sm editorial-input text-xs"
          >
            <option value="">Custom Location…</option>
            {VAULT_HUBS.map((h) => (
              <option key={h.name} value={h.name}>
                {h.city} — {h.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="editorial-label text-[var(--text-muted)] block mb-1">Salon Wing</label>
          <select
            value={value.salon_wing}
            onChange={(e) => applyWingPreset(e.target.value as SalonWing)}
            className="w-full px-3 py-2 rounded-sm editorial-input text-xs"
          >
            {SALON_WINGS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.id}
              </option>
            ))}
          </select>
        </div>
      </div>

      <input
        type="text"
        value={value.vault_location}
        onChange={(e) => onChange({ ...value, vault_location: e.target.value })}
        placeholder="Specific vault / gallery hub name"
        className="w-full px-3.5 py-2 rounded-sm editorial-input text-xs"
      />

      {/* Interactive Live-Preview Mini-Map */}
      <div
        ref={stageRef}
        onClick={handleStageClick}
        className={`relative w-full ${
          mapMode === "floorplan" ? "aspect-[1000/680]" : "aspect-[1000/580]"
        } max-h-[340px] rounded-sm overflow-hidden border border-[var(--border-gold)] cursor-crosshair bg-[var(--blueprint-bg)]`}
      >
        {mapMode === "floorplan" ? (
          <SalonFloorplanSvg lots={[]} activeWing={value.salon_wing} compact />
        ) : (
          <GlobalVaultsSvg lots={[]} activeRegion={value.vault_region as VaultRegion} compact />
        )}

        {/* Placed Pin Preview */}
        <div
          style={{ left: `${pinX}%`, top: `${pinY}%`, transform: "translate(-50%, -50%)" }}
          className="absolute pointer-events-none z-20"
        >
          <div className="relative flex items-center justify-center w-8 h-8">
            <span className="absolute inset-0 rounded-full border border-[var(--accent-gold)] animate-pin-pulse" />
            <span className="w-4 h-4 rounded-full bg-[var(--accent-bordeaux)] border-2 border-[var(--accent-gold)] shadow-lg" />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono text-[var(--text-muted)]">
        <span>
          Floor: ({value.floor_x.toFixed(1)}, {value.floor_y.toFixed(1)}) · Wing:{" "}
          <strong className="text-[var(--text-primary)]">{value.salon_wing}</strong>
        </span>
        <span>
          Global: ({value.map_x.toFixed(1)}, {value.map_y.toFixed(1)}) · {value.vault_region}
        </span>
      </div>
    </div>
  );
}
