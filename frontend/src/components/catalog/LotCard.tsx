import { Link } from "react-router-dom";
import { Box, Check, Heart, MapPin, Plus } from "lucide-react";
import type { LotSummary } from "../../lib/types";
import { categoryLabel, formatCountdown } from "../../lib/format";
import { useCompare } from "../../context/CompareContext";
import { useCurrency } from "../../context/CurrencyContext";
import { useCountdown } from "../../hooks/useCountdown";
import { StatusPill, ReserveBadge } from "./StatusPill";
import { audioEngine } from "../../lib/audioEngine";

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

  return (
    <article className="group flex flex-col border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-champagne/45 transition-all duration-300 overflow-hidden rounded-sm">
      {/* Studio Image Stage */}
      <div className="relative aspect-[4/3] overflow-hidden bg-obsidian">
        <Link to={`/lots/${lot.id}`} onClick={() => audioEngine.click()}>
          {lot.primary_image_url ? (
            <img
              src={lot.primary_image_url}
              alt={lot.title}
              loading="lazy"
              className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-champagne/50 font-serif text-lg">
              {categoryLabel(lot.category)}
            </div>
          )}
        </Link>

        {/* Top Badges */}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          <StatusPill status={lot.status} />
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] uppercase tracking-[0.12em] bg-black/60 backdrop-blur-md text-champagne border border-white/10">
            <Box className="w-2.5 h-2.5" /> 3D
          </span>
        </div>

        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              toggleCompare(lot);
            }}
            className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-colors ${
              compared
                ? "bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#141416]"
                : "bg-black/45 border-white/15 text-alabaster hover:border-champagne/60"
            }`}
            title={compared ? "Remove from side-by-side comparison" : "Add to side-by-side comparison"}
          >
            {compared ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          </button>

          {onToggleWatch && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                audioEngine.click();
                onToggleWatch(lot.id);
              }}
              className={`w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md border transition-colors ${
                lot.is_watched
                  ? "bg-bordeaux-rich border-champagne/60 text-champagne"
                  : "bg-black/45 border-white/15 text-alabaster hover:border-champagne/60"
              }`}
              title={lot.is_watched ? "Remove from watchlist" : "Save to watchlist"}
            >
              <Heart className={`w-3.5 h-3.5 ${lot.is_watched ? "fill-champagne" : ""}`} />
            </button>
          )}
        </div>

        {/* Timer Overlay */}
        {(lot.status === "live" || lot.status === "upcoming") && (
          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between">
            <div
              className={`px-2.5 py-1 rounded-sm backdrop-blur-md border font-mono text-[11px] tabular-nums ${
                isUrgent
                  ? "bg-bordeaux-rich/90 border-champagne/60 text-alabaster"
                  : "bg-black/60 border-white/10 text-alabaster"
              }`}
            >
              {lot.status === "upcoming" ? "Opens in " : ""}
              {formatCountdown(remaining)}
            </div>
            {lot.extension_count > 0 && lot.status === "live" && (
              <span className="px-2 py-1 rounded-sm bg-black/65 border border-champagne/40 text-[9.5px] font-mono uppercase tracking-wider text-champagne">
                +{lot.extension_count} Ext
              </span>
            )}
          </div>
        )}
      </div>

      {/* Editorial Metadata */}
      <div className="p-5 flex flex-col flex-1 justify-between gap-4">
        <div>
          <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)] mb-1.5">
            <span className="font-mono text-champagne">{lot.lot_number}</span>
            <span>{categoryLabel(lot.category)}</span>
          </div>
          <Link to={`/lots/${lot.id}`} onClick={() => audioEngine.click()}>
            <h3 className="font-serif text-[22px] leading-snug text-[var(--text-primary)] group-hover:text-champagne transition-colors">
              {lot.title}
            </h3>
          </Link>
          <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-1">{lot.subtitle}</p>
          <p className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-secondary)] mt-2">
            <MapPin className="w-3 h-3 text-[var(--accent-gold)] shrink-0" />
            <span className="truncate">{lot.vault_location} · {lot.salon_wing}</span>
          </p>
        </div>

        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-end justify-between gap-2">
          <div>
            <div className="editorial-label text-[var(--text-muted)]">
              {lot.status === "closed"
                ? "Hammer Result"
                : lot.bid_count > 0
                  ? `Current Bid · ${lot.bid_count} ${lot.bid_count === 1 ? "bid" : "bids"}`
                  : "Opening Bid"}
            </div>
            <div className="font-mono text-lg font-medium tabular-nums text-[var(--text-primary)] mt-0.5">
              {formatMoney(priceCents)}
            </div>
          </div>
          <div className="text-right">
            <ReserveBadge status={lot.reserve_status} />
            <div className="text-[10px] text-[var(--text-muted)] mt-0.5 font-mono">
              Est. {formatRange(lot.estimate_low_cents, lot.estimate_high_cents)}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
