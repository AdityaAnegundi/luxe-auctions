import { Box } from "lucide-react";
import type { LotSummary } from "../../lib/types";
import { formatUsd } from "../../lib/format";
import { audioEngine } from "../../lib/audioEngine";

interface VitrineCarouselDockProps {
  lots: LotSummary[];
  activeLotId: string | null;
  onSelectLot: (lot: LotSummary) => void;
}

export function VitrineCarouselDock({
  lots,
  activeLotId,
  onSelectLot,
}: VitrineCarouselDockProps) {
  if (lots.length === 0) return null;

  return (
    <div className="glass-hud rounded-2xl px-2.5 py-2 max-w-[min(96vw,1180px)] mx-auto overflow-x-auto flex items-center gap-2">
      {lots.map((lot) => {
        const active = lot.id === activeLotId;
        const price = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
        return (
          <button
            key={lot.id}
            type="button"
            onClick={() => {
              if (!active) {
                audioEngine.unlock();
                audioEngine.lotSwitch();
                onSelectLot(lot);
              }
            }}
            className={`group shrink-0 flex items-center gap-2.5 rounded-xl p-1.5 pr-3 border transition-all text-left ${
              active
                ? "bg-bordeaux-rich/85 border-champagne/70 shadow-lg scale-[1.02]"
                : "bg-black/20 border-white/5 hover:border-champagne/40 hover:bg-white/10"
            }`}
          >
            <div className="relative w-12 h-10 rounded-lg overflow-hidden bg-obsidian shrink-0">
              {lot.primary_image_url ? (
                <img
                  src={lot.primary_image_url}
                  alt={lot.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-champagne/60">
                  <Box className="w-4 h-4" />
                </div>
              )}
              {lot.status === "live" && (
                <span className="absolute top-1 left-1 w-2 h-2 rounded-full bg-champagne ring-2 ring-black/60 animate-live-dot" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[9.5px] text-champagne leading-none">
                  {lot.lot_number.replace("LA-2026-", "#")}
                </span>
                <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)] leading-none">
                  {lot.status}
                </span>
              </div>
              <div className="text-[11px] font-medium text-[var(--text-primary)] truncate max-w-[104px] leading-tight mt-0.5">
                {lot.maker}
              </div>
              <div className="font-mono text-[10px] tabular-nums text-[var(--text-secondary)] leading-none mt-0.5">
                {formatUsd(price)}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
