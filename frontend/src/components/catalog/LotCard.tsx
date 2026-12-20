import { Link } from "react-router-dom";
import { ArrowRight, Box, Check, Heart, Plus } from "lucide-react";
import type { LotSummary } from "../../lib/types";
import { categoryLabel, formatCountdown } from "../../lib/format";
import { useCompare } from "../../context/CompareContext";
import { useCurrency } from "../../context/CurrencyContext";
import { useCountdown } from "../../hooks/useCountdown";
import { StatusPill, ReserveBadge } from "./StatusPill";
import { audioEngine } from "../../lib/audioEngine";
import { getLotInspectionCta } from "../../lib/vitrineHelpers";

interface LotCardProps {
  lot: LotSummary;
  serverOffsetMs: number;
  onToggleWatch?: (lotId: string) => void;
}

export function LotCard({ lot, serverOffsetMs, onToggleWatch }: LotCardProps) {
  const targetIso = lot.status === "upcoming" ? lot.starts_at : lot.ends_at;
  const remaining = useCountdown(targetIso, serverOffsetMs, 1000);
  const { formatMoney, formatRange } = useCurrency();
  const { isComparing, toggleCompare } = useCompare();
  const compared = isComparing(lot.id);
  const priceCents = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
  const isUrgent = lot.status === "live" && remaining > 0 && remaining <= 180_000;
  const ctaLabel = getLotInspectionCta(lot);

  return (
    <article className="group flex flex-col bg-[#F4F0E8] hover:bg-[#F8F5EE] border-r border-b border-[#D8D0C3] transition-colors duration-300">
      {/* Recessed Sunlit Travertine Wall Niche */}
      <div className="relative p-5 pb-0">
        <div className="relative aspect-[4/3] museum-niche museum-niche-recess border border-[#D8D0C3] overflow-hidden flex flex-col justify-between">
          {/* Top-Left Status & 3D Tag */}
          <div className="relative z-20 p-3 flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <StatusPill status={lot.status} />
              {lot.model_url && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-mono uppercase tracking-[0.16em] bg-[#F8F5EE]/90 text-[#7D6038] border border-[#9C7B4F]/45">
                  <Box className="w-2.5 h-2.5" />
                  <span>3D</span>
                </span>
              )}
            </div>

            {onToggleWatch && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  audioEngine.click();
                  onToggleWatch(lot.id);
                }}
                className={`w-7 h-7 flex items-center justify-center border transition-colors ${
                  lot.is_watched
                    ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                    : "bg-[#F8F5EE]/90 border-[#D8D0C3] text-[#6B655C] hover:border-[#9C7B4F] hover:text-[#161513]"
                }`}
                title={lot.is_watched ? "Remove from watchlist" : "Save to watchlist"}
              >
                <Heart className={`w-3.5 h-3.5 ${lot.is_watched ? "fill-current" : ""}`} />
              </button>
            )}
          </div>

          {/* Lot Preview Positioned on Niche Floor / Plinth */}
          <Link
            to={`/lots/${lot.id}`}
            onClick={() => audioEngine.click()}
            className="relative z-10 flex-1 mx-5 mb-2 flex items-center justify-center overflow-hidden border border-[#D8D0C3]/80 bg-[#F8F5EE]"
          >
            {lot.primary_image_url ? (
              <img
                src={lot.primary_image_url}
                alt={lot.title}
                loading="lazy"
                className="w-full h-full object-cover transition-all duration-500 group-hover:scale-[1.025] group-hover:brightness-[1.04]"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-[#6B655C] font-serif text-lg uppercase tracking-wider">
                {categoryLabel(lot.category)}
              </div>
            )}
            {/* Soft museum diagonal daylight reflection */}
            <div
              className="pointer-events-none absolute inset-0 opacity-60 group-hover:opacity-80 transition-opacity duration-500"
              style={{
                background:
                  "linear-gradient(125deg, rgba(255,253,248,0.28) 0%, transparent 45%)",
              }}
            />
          </Link>

          {/* Miniature Travertine Plinth Step */}
          <div className="relative z-20 h-7 px-3 border-t border-[#D8D0C3] bg-gradient-to-b from-[#ECE5D7] to-[#E1D8C6] flex items-center justify-between text-[10px] font-mono tabular-nums">
            {lot.status === "live" || lot.status === "upcoming" ? (
              <span className={isUrgent ? "text-[#A82424] font-semibold" : "text-[#161513]"}>
                {lot.status === "upcoming" ? "OPENS " : ""}
                {formatCountdown(remaining)}
              </span>
            ) : (
              <span className="text-[#6B655C] uppercase tracking-[0.14em]">{lot.status}</span>
            )}
            {lot.extension_count > 0 && lot.status === "live" ? (
              <span className="text-[#A82424] uppercase tracking-wider">
                +{lot.extension_count} EXT
              </span>
            ) : (
              <span className="text-[#6B655C] truncate max-w-[140px]">{lot.salon_wing}</span>
            )}
          </div>
        </div>
      </div>

      {/* Editorial Metadata Below Niche */}
      <div className="p-5 pt-4 flex flex-col flex-1 justify-between gap-4">
        <div>
          <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.2em] text-[#6B655C] mb-1.5">
            <span className="text-[#9C7B4F] font-medium">
              {lot.lot_number} · {categoryLabel(lot.category)}
            </span>
            <span>{lot.year_label}</span>
          </div>

          <Link to={`/lots/${lot.id}`} onClick={() => audioEngine.click()}>
            <h3 className="font-serif uppercase tracking-[0.04em] text-[21px] leading-[1.16] text-[#161513] group-hover:text-[#9C7B4F] transition-colors">
              {lot.title}
            </h3>
          </Link>

          <p className="text-xs text-[#6B655C] mt-1.5 line-clamp-1">
            {lot.subtitle || lot.maker} · {lot.vault_location}
          </p>
        </div>

        <div className="space-y-3">
          <div className="pt-3 border-t border-[#D8D0C3] grid grid-cols-2 gap-3 items-end">
            <div>
              <div className="editorial-label text-[#6B655C]">
                {lot.status === "closed" || lot.status === "sold"
                  ? "Hammer Result"
                  : lot.bid_count > 0
                    ? `Current Bid · ${lot.bid_count}`
                    : "Opening Bid"}
              </div>
              <div className="font-serif text-2xl font-medium tabular-nums text-[#161513] leading-none mt-1">
                {formatMoney(priceCents)}
              </div>
            </div>

            <div className="text-right space-y-1">
              <div>
                {lot.status === "passed" ? (
                  <span className="text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#9C7B4F] font-medium">
                    Private Treaty
                  </span>
                ) : (
                  <ReserveBadge status={lot.reserve_status} />
                )}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-[#6B655C]">
                Est. {formatRange(lot.estimate_low_cents, lot.estimate_high_cents)}
              </div>
            </div>
          </div>

          {/* Hairline Footer Row */}
          <div className="pt-3 border-t border-[#D8D0C3] flex items-center justify-between gap-2">
            <Link
              to={`/lots/${lot.id}`}
              onClick={() => audioEngine.click()}
              className="inline-flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-[0.16em] text-[#161513] hover:text-[#9C7B4F] transition-colors"
            >
              <span>{ctaLabel}</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>

            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                toggleCompare(lot);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 border text-[9.5px] font-mono uppercase tracking-[0.14em] transition-colors ${
                compared
                  ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                  : "border-[#D8D0C3] text-[#6B655C] hover:border-[#9C7B4F] hover:text-[#161513]"
              }`}
              title={compared ? "Remove from side-by-side comparison" : "Add to side-by-side comparison"}
            >
              {compared ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              <span>{compared ? "Comparing" : "Compare"}</span>
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
