import { extractShortLotCode, type PinVisualState } from "../../lib/locations";
import type { LotSummary } from "../../lib/types";

interface LocationPinProps {
  lot: LotSummary;
  xPct: number;
  yPct: number;
  state: PinVisualState;
  active: boolean;
  zoom: number;
  onHoverStart: (lot: LotSummary, el: HTMLButtonElement) => void;
  onHoverEnd: () => void;
  onClick: (lot: LotSummary, el: HTMLButtonElement) => void;
}

export function LocationPin({
  lot,
  xPct,
  yPct,
  state,
  active,
  zoom,
  onHoverStart,
  onHoverEnd,
  onClick,
}: LocationPinProps) {
  const shortNum = extractShortLotCode(lot.lot_number);
  const invScale = 1 / Math.pow(Math.max(0.8, zoom), 0.72);

  // Palette per status state — crisp & legible on both Warm Alabaster and Obsidian
  const coreClass =
    state === "closing_soon"
      ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[#DFC89B] shadow-[0_6px_20px_-4px_rgba(92,20,38,0.65)]"
      : state === "live"
        ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)] shadow-[0_6px_18px_-4px_rgba(92,20,38,0.5)]"
        : state === "upcoming"
          ? "bg-[var(--bg-elevated)] text-[var(--accent-gold-ink)] border-[var(--accent-gold)] shadow-[0_4px_14px_-4px_rgba(24,24,27,0.2)]"
          : "bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-strong)] opacity-85";

  return (
    <div
      style={{
        left: `${xPct}%`,
        top: `${yPct}%`,
        transform: `translate(-50%, -50%) scale(${invScale})`,
        zIndex: active ? 40 : state === "closing_soon" ? 30 : state === "live" ? 20 : 10,
      }}
      className="absolute pointer-events-auto will-change-transform"
    >
      <button
        type="button"
        data-pin="true"
        onMouseEnter={(e) => onHoverStart(lot, e.currentTarget)}
        onMouseLeave={onHoverEnd}
        onFocus={(e) => onHoverStart(lot, e.currentTarget)}
        onClick={(e) => {
          e.stopPropagation();
          onClick(lot, e.currentTarget);
        }}
        aria-label={`Lot ${lot.lot_number}: ${lot.title} (${lot.vault_location})`}
        className="group relative flex items-center justify-center w-9 h-9 focus:outline-none cursor-pointer"
      >
        {/* Ambient pulsing ring for live / closing soon */}
        {state === "closing_soon" && (
          <>
            <span
              className="absolute inset-0 rounded-full border-2 border-[var(--accent-bordeaux)] animate-pin-urgent pointer-events-none"
            />
            <span
              className="absolute inset-0.5 rounded-full border border-[var(--accent-gold)] animate-pin-pulse pointer-events-none"
            />
          </>
        )}
        {state === "live" && (
          <span
            className="absolute inset-0 rounded-full border border-[var(--accent-gold)] animate-pin-pulse pointer-events-none"
          />
        )}

        {/* Active selection crosshair ring */}
        {active && (
          <span className="absolute -inset-1.5 rounded-full border border-[var(--accent-gold)] pointer-events-none" />
        )}

        {/* Numbered Architectural Disc */}
        <span
          className={`relative flex items-center justify-center rounded-full border-[1.5px] font-mono text-[10.5px] font-semibold tabular-nums transition-transform duration-200 ${coreClass} ${
            active ? "w-8 h-8 scale-110" : "w-7 h-7 group-hover:scale-110"
          }`}
        >
          {shortNum.padStart(2, "0")}
        </span>
      </button>
    </div>
  );
}
