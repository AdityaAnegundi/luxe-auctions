import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Scale, Trash2, X } from "lucide-react";
import { apiRequest } from "../../lib/api";
import { computeTieredBuyersPremium, formatCountdown, formatUsd } from "../../lib/format";
import { useCompare } from "../../context/CompareContext";
import { useCurrency } from "../../context/CurrencyContext";
import type { ValuationReport } from "../../lib/types";
import { ReserveBadge, StatusPill } from "./StatusPill";
import { Modal } from "../ui/Modal";
import { audioEngine } from "../../lib/audioEngine";

function LotCountdownCell({ iso, status }: { iso: string | null; status: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!iso || (status !== "live" && status !== "upcoming")) {
    return <span className="font-mono text-xs uppercase text-[var(--text-muted)]">{status}</span>;
  }
  const ms = Math.max(0, Date.parse(iso) - now);
  return <span className="font-mono text-xs tabular-nums">{formatCountdown(ms)}</span>;
}

export function CompareDrawer() {
  const { items, drawerOpen, setDrawerOpen, removeCompare, clearCompare } = useCompare();
  const { currency, formatMoney, formatRange } = useCurrency();
  const [valuations, setValuations] = useState<Record<string, ValuationReport>>({});

  useEffect(() => {
    if (!drawerOpen || items.length === 0) return;
    items.forEach((lot) => {
      if (valuations[lot.id]) return;
      apiRequest<ValuationReport>(`/api/v1/lots/${lot.id}/valuation`)
        .then((res) => {
          setValuations((prev) => ({ ...prev, [lot.id]: res }));
        })
        .catch(() => {});
    });
  }, [drawerOpen, items, valuations]);

  if (items.length === 0 && !drawerOpen) return null;

  return (
    <>
      {items.length > 0 && (
        <div className="fixed bottom-4 right-4 z-40">
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setDrawerOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] border border-[var(--accent-gold)] shadow-2xl text-[11px] font-mono uppercase tracking-[0.14em] transition-transform hover:scale-[1.02]"
          >
            <Scale className="w-3.5 h-3.5 text-[#DFC89B]" />
            <span>Compare Lots ({items.length}/3)</span>
          </button>
        </div>
      )}

      <Modal
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Side-by-Side Lot Comparison"
        subtitle={`Comparing ${items.length} queued lots · Active FX: ${currency} (Settled in USD)`}
        wide
      >
        {items.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            No lots queued yet. Click <span className="font-mono">+</span> on any lot card or map pin to compare up to 3 pieces side-by-side.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearCompare}
                className="inline-flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider text-[var(--danger-text)] hover:underline"
              >
                <Trash2 className="w-3 h-3" /> Clear Comparison Tray
              </button>
            </div>

            <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-sm">
              <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]">
                    <th className="py-3 px-4 w-44 editorial-label text-[var(--text-muted)] align-top">
                      Metric
                    </th>
                    {items.map((lot) => (
                      <th key={lot.id} className="py-3 px-4 align-top">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] text-[var(--accent-gold-ink)]">
                              {lot.lot_number}
                            </span>
                            <Link
                              to={`/lots/${lot.id}`}
                              onClick={() => setDrawerOpen(false)}
                              className="block font-serif text-lg text-[var(--text-primary)] hover:underline leading-snug"
                            >
                              {lot.title}
                            </Link>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeCompare(lot.id)}
                            className="p-1 rounded-full hover:bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                            title="Remove lot"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Preview</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4">
                        <Link
                          to={`/lots/${lot.id}`}
                          onClick={() => setDrawerOpen(false)}
                          className="block w-full h-28 rounded-sm overflow-hidden border border-[var(--border-subtle)] bg-obsidian"
                        >
                          <img
                            src={lot.primary_image_url || "/static/images/lot-01-patek.jpg"}
                            alt={lot.title}
                            className="w-full h-full object-cover"
                          />
                        </Link>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Status &amp; Reserve</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 space-y-1">
                        <div>
                          <StatusPill status={lot.status} />
                        </div>
                        <div>
                          <ReserveBadge status={lot.reserve_status} />
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Vault &amp; Wing</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 text-[var(--text-secondary)]">
                        <div className="font-medium text-[var(--text-primary)]">{lot.vault_location}</div>
                        <div className="text-[10.5px] font-mono text-[var(--text-muted)]">
                          {lot.salon_wing} · {lot.vault_region}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Current Bid</td>
                    {items.map((lot) => {
                      const price = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono tabular-nums">
                          <div className="text-base font-medium text-[var(--text-primary)]">
                            {formatMoney(price)}
                          </div>
                          {currency !== "USD" && (
                            <div className="text-[10px] text-[var(--text-muted)]">{formatUsd(price)} USD</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">All-In (incl. BP)</td>
                    {items.map((lot) => {
                      const price = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
                      const bp = computeTieredBuyersPremium(price).totalCents;
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono tabular-nums text-[var(--accent-gold-ink)]">
                          {formatMoney(price + bp)}
                          <span className="block text-[9.5px] text-[var(--text-muted)]">
                            +{formatMoney(bp)} Buyer&apos;s Premium
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Valuation Model</td>
                    {items.map((lot) => {
                      const val = valuations[lot.id];
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono">
                          {val ? (
                            <>
                              <span className="text-[var(--accent-gold-ink)] font-semibold">
                                {val.confidence_score}/100 Confidence
                              </span>
                              <span className="block text-[10.5px] text-[var(--text-secondary)] mt-0.5">
                                {formatRange(val.expected_low_cents, val.expected_high_cents)}
                              </span>
                            </>
                          ) : (
                            <span className="text-[var(--text-muted)]">Loading model…</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[var(--text-muted)]">Bids &amp; Clock</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 space-y-0.5">
                        <div className="font-mono text-[var(--text-primary)]">{lot.bid_count} bids</div>
                        <LotCountdownCell
                          iso={lot.status === "upcoming" ? lot.starts_at : lot.ends_at}
                          status={lot.status}
                        />
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
