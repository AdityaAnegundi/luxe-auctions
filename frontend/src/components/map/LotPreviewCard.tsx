import { ArrowRight, Box, Check, Clock, MapPin, Plus, X } from "lucide-react";
import { Link } from "react-router-dom";
import type { LotSummary } from "../../lib/types";
import { formatCountdown } from "../../lib/format";
import { useCompare } from "../../context/CompareContext";
import { useCurrency } from "../../context/CurrencyContext";
import { useCountdown } from "../../hooks/useCountdown";
import { audioEngine } from "../../lib/audioEngine";
import { getLotInspectionCta } from "../../lib/vitrineHelpers";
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
 * Floating daylight architectural preview card anchored near the active map pin.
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
      className="fixed z-40 bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] overflow-hidden animate-editorial-in select-text"
    >
      {/* Thumbnail + Status */}
      <div className="relative h-36 bg-[#EDE6D8] border-b border-[#D8D0C3] overflow-hidden">
        {lot.primary_image_url ? (
          <img
            src={lot.primary_image_url}
            alt={lot.title}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center font-serif text-[#9C7B4F] text-lg">
            {lot.lot_number}
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#161513]/55 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <StatusPill status={lot.status} />
          {lot.model_url && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[9px] font-mono uppercase tracking-[0.16em] bg-[#F8F5EE]/92 text-[#7D6038] border border-[#9C7B4F]/45">
              <Box className="w-2.5 h-2.5" />
              <span>3D</span>
            </span>
          )}
        </div>
        {locked && (
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              onClose();
            }}
            aria-label="Close preview"
            className="absolute top-2.5 right-2.5 w-7 h-7 bg-[#F8F5EE]/90 hover:bg-[#9C7B4F] text-[#161513] hover:text-[#F8F5EE] flex items-center justify-center border border-[#D8D0C3] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-[#F8F5EE]">
          <span>{lot.lot_number}</span>
          {(lot.status === "live" || lot.status === "upcoming") && (
            <span className={`inline-flex items-center gap-1 ${isUrgent ? "font-semibold" : ""}`}>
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
          <h3 className="font-serif uppercase text-[20px] leading-tight text-[#161513] line-clamp-2">
            {lot.title}
          </h3>
          <div className="flex items-start gap-1.5 mt-1.5 text-[11px] text-[#6B655C]">
            <MapPin className="w-3.5 h-3.5 text-[#9C7B4F] shrink-0 mt-0.5" />
            <span className="leading-snug">
              <strong className="font-medium text-[#3F3B35]">{lot.vault_location}</strong>
              <span className="block text-[9.5px] font-mono uppercase tracking-[0.12em] mt-0.5">
                {lot.salon_wing} · {lot.vault_region}
              </span>
            </span>
          </div>
        </div>

        <div className="flex items-end justify-between pt-2.5 border-t border-[#D8D0C3]">
          <div>
            <div className="editorial-label text-[#6B655C]">
              {lot.status === "closed" || lot.status === "sold"
                ? "Hammer"
                : lot.bid_count > 0
                  ? `Current · ${lot.bid_count} ${lot.bid_count === 1 ? "bid" : "bids"}`
                  : "Opening Bid"}
            </div>
            <div className="font-serif text-2xl font-medium tabular-nums text-[#161513] leading-tight mt-0.5">
              {formatMoney(priceCents)}
            </div>
            {currency !== "USD" && (
              <div className="text-[9px] font-mono text-[#6B655C]">Settled in USD</div>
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
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-[10px] font-mono uppercase tracking-[0.16em] transition-colors"
          >
            <span>{getLotInspectionCta(lot)}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <button
            type="button"
            onClick={() => toggleCompare(lot)}
            title={compared ? "Remove from comparison" : "Compare side-by-side"}
            className={`p-2.5 border text-[10.5px] font-mono uppercase transition-colors ${
              compared
                ? "bg-[#161513] border-[#161513] text-[#F8F5EE]"
                : "border-[#D8D0C3] hover:border-[#9C7B4F] text-[#6B655C] hover:text-[#161513]"
            }`}
          >
            {compared ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
