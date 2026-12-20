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
      ? "bg-[#A82424] text-[#F8F5EE] border-[#F8F5EE]"
      : state === "live"
        ? "bg-[#A82424] text-[#F8F5EE] border-[#D8D0C3]"
        : state === "upcoming"
          ? "bg-[#F8F5EE] text-[#9C7B4F] border-[#9C7B4F]"
          : "bg-[#F8F5EE] text-[#6B655C] border-[#D8D0C3] opacity-90";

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
              className="absolute inset-0 rounded-full border-2 border-[#A82424] animate-pin-urgent pointer-events-none"
            />
            <span
              className="absolute inset-0.5 rounded-full border border-[#9C7B4F] animate-pin-pulse pointer-events-none"
            />
          </>
        )}
        {state === "live" && (
          <span
            className="absolute inset-0 rounded-full border border-[#A82424]/70 animate-pin-pulse pointer-events-none"
          />
        )}

        {/* Active selection crosshair ring */}
        {active && (
          <span className="absolute -inset-1.5 rounded-full border border-[#9C7B4F] pointer-events-none" />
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
