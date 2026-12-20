import { ArrowRight, Check, Clock, MapPin, Plus, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { LotSummary } from "../../lib/types";
import { formatCountdown } from "../../lib/format";
import { useCompare } from "../../context/CompareContext";
import { useCurrency } from "../../context/CurrencyContext";
import { useCountdown } from "../../hooks/useCountdown";
import { audioEngine } from "../../lib/audioEngine";
import { ReserveBadge, StatusPill } from "../catalog/StatusPill";

interface LotPreviewCardProps {
  lot: LotSummary;
  anchorRect: { x: number; y: number };
  containerRect: { width: number; height: number };
  serverOffsetMs: number;
  locked: boolean;
  onClose: () => void;
  onInspect: (lot: LotSummary) => void;
  onMouseEnterCard: () => void;
  onMouseLeaveCard: () => void;
}

/**
 * Floating Colewest-inspired architectural preview card anchored near the active map pin.
 * Intelligently flips & clamps so it never overflows the viewport or covers the bottom filter bar.
 */
export function LotPreviewCard({
  lot,
  anchorRect,
  containerRect,
  serverOffsetMs,
  locked,
  onClose,
  onInspect,
  onMouseEnterCard,
  onMouseLeaveCard,
}: LotPreviewCardProps) {
  const targetIso = lot.status === "upcoming" ? lot.starts_at : lot.ends_at;
  const remainingMs = useCountdown(targetIso, serverOffsetMs, 500);
  const { formatMoney, currency } = useCurrency();
  const { isComparing, toggleCompare } = useCompare();
  const compared = isComparing(lot.id);
  const priceCents = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
  const isUrgent = lot.status === "live" && remainingMs > 0 && remainingMs <= 15 * 60 * 1000;

  const cardW = Math.min(312, Math.max(260, containerRect.width - 32));
  const cardEstH = 310;
  const pad = 18;
  const topClearance = 82;
  const bottomClearance = 96;

  // Prefer placing card to the right of pin; flip left if near right edge
  let left = anchorRect.x + 26;
  if (left + cardW > containerRect.width - pad) {
    left = anchorRect.x - cardW - 26;
  }
  left = Math.max(pad, Math.min(left, containerRect.width - cardW - pad));

  let top = anchorRect.y - cardEstH * 0.42;
  top = Math.max(topClearance, Math.min(top, containerRect.height - cardEstH - bottomClearance));

  return (
    <div
      style={{ left, top, width: cardW }}
      onMouseEnter={onMouseEnterCard}
      onMouseLeave={onMouseLeaveCard}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-40 map-preview-card rounded-sm overflow-hidden animate-editorial-in select-text"
    >
      {/* Thumbnail + Status */}
      <div className="relative h-36 bg-obsidian overflow-hidden">
        {lot.primary_image_url ? (
          <img
            src={lot.primary_image_url}
            alt={lot.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center font-serif text-champagne text-lg">
            {lot.lot_number}
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <StatusPill status={lot.status} />
        </div>
        {locked && (
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              onClose();
            }}
            aria-label="Close preview"
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/55 hover:bg-bordeaux-rich text-alabaster flex items-center justify-center border border-white/20 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-alabaster">
          <span>{lot.lot_number}</span>
          {(lot.status === "live" || lot.status === "upcoming") && (
            <span className={`inline-flex items-center gap-1 ${isUrgent ? "text-champagne-light font-semibold" : ""}`}>
              <Clock className="w-3 h-3" />
              {lot.status === "upcoming" ? "Opens " : ""}
              {formatCountdown(remainingMs)}
            </span>
          )}
        </div>
      </div>

      {/* Editorial Body */}
      <div className="p-4 space-y-3">
        <div>
          <h3 className="font-serif text-[21px] leading-tight text-[var(--text-primary)] line-clamp-2">
            {lot.title}
          </h3>
          <div className="flex items-start gap-1.5 mt-1.5 text-[11px] text-[var(--text-muted)]">
            <MapPin className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0 mt-0.5" />
            <span className="leading-snug">
              <strong className="font-medium text-[var(--text-secondary)]">{lot.vault_location}</strong>
              <span className="block text-[10px] uppercase tracking-[0.12em] mt-0.5">
                {lot.salon_wing} · {lot.vault_region}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-end justify-between pt-2.5 border-t border-[var(--border-subtle)]">
          <div>
            <div className="editorial-label text-[var(--text-muted)]">
              {lot.status === "closed"
                ? "Hammer"
                : lot.bid_count > 0
                  ? `Current · ${lot.bid_count} ${lot.bid_count === 1 ? "bid" : "bids"}`
                  : "Opening Bid"}
            </div>
            <div className="font-mono text-lg font-medium tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
              {formatMoney(priceCents)}
            </div>
            {currency !== "USD" && (
              <div className="text-[9px] font-mono text-[var(--text-muted)]">Settled in USD</div>
            )}
          </div>
          <ReserveBadge status={lot.reserve_status} />
        </div>

        <div className="flex items-center gap-2">
          <Link
            to={`/lots/${lot.id}`}
            onClick={() => {
              audioEngine.lotSwitch();
              onInspect(lot);
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-sm bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-[10.5px] font-medium uppercase tracking-[0.15em] border border-[var(--accent-gold)]/55 transition-colors"
          >
            <span>Inspect Lot &amp; 3D Vitrine</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => toggleCompare(lot)}
            title={compared ? "Remove from comparison" : "Compare side-by-side"}
            className={`px-2.5 py-2.5 rounded-sm border text-[10.5px] font-mono uppercase transition-colors ${
              compared
                ? "bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#141416]"
                : "border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[var(--text-secondary)]"
            }`}
          >
            {compared ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
