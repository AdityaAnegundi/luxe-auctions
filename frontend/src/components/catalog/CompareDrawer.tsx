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
    return <span className="font-mono text-xs uppercase text-[#6B655C]">{status}</span>;
  }
  const ms = Math.max(0, Date.parse(iso) - now);
  return <span className="font-mono text-xs tabular-nums text-[#161513]">{formatCountdown(ms)}</span>;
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
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] border border-[#D8D0C3] text-[10.5px] font-mono uppercase tracking-[0.16em] transition-colors"
          >
            <Scale className="w-3.5 h-3.5" />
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
          <div className="py-10 text-center text-sm text-[#6B655C]">
            No lots queued yet. Click <span className="font-mono">+</span> on any lot card or map pin to compare up to 3 pieces side-by-side.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={clearCompare}
                className="inline-flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider text-[#A82424] hover:underline"
              >
                <Trash2 className="w-3 h-3" /> Clear Comparison Tray
              </button>
            </div>

            <div className="overflow-x-auto border border-[#D8D0C3]">
              <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-[#D8D0C3] bg-[#F4F0E8]">
                    <th className="py-3 px-4 w-44 editorial-label text-[#6B655C] align-top">
                      Metric
                    </th>
                    {items.map((lot) => (
                      <th key={lot.id} className="py-3 px-4 align-top border-l border-[#D8D0C3]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-mono text-[10px] text-[#9C7B4F]">
                              {lot.lot_number}
                            </span>
                            <Link
                              to={`/lots/${lot.id}`}
                              onClick={() => setDrawerOpen(false)}
                              className="block font-serif uppercase text-lg text-[#161513] hover:text-[#9C7B4F] leading-snug"
                            >
                              {lot.title}
                            </Link>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeCompare(lot.id)}
                            className="p-1 hover:bg-[#EAE3D6] text-[#6B655C]"
                            title="Remove lot"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8D0C3] bg-[#F8F5EE]">
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Preview</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 border-l border-[#D8D0C3]">
                        <Link
                          to={`/lots/${lot.id}`}
                          onClick={() => setDrawerOpen(false)}
                          className="block w-full h-28 overflow-hidden border border-[#D8D0C3] bg-[#F4F0E8]"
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
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Status &amp; Reserve</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 space-y-1 border-l border-[#D8D0C3]">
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
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Vault &amp; Wing</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 text-[#3F3B35] border-l border-[#D8D0C3]">
                        <div className="font-medium text-[#161513]">{lot.vault_location}</div>
                        <div className="text-[10.5px] font-mono text-[#6B655C]">
                          {lot.salon_wing} · {lot.vault_region}
                        </div>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Current Bid</td>
                    {items.map((lot) => {
                      const price = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono tabular-nums border-l border-[#D8D0C3]">
                          <div className="text-base font-medium text-[#161513]">
                            {formatMoney(price)}
                          </div>
                          {currency !== "USD" && (
                            <div className="text-[10px] text-[#6B655C]">{formatUsd(price)} USD</div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">All-In (incl. BP)</td>
                    {items.map((lot) => {
                      const price = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
                      const bp = computeTieredBuyersPremium(price).totalCents;
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono tabular-nums text-[#7D6038] border-l border-[#D8D0C3]">
                          {formatMoney(price + bp)}
                          <span className="block text-[9.5px] text-[#6B655C]">
                            +{formatMoney(bp)} Buyer&apos;s Premium
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Valuation Model</td>
                    {items.map((lot) => {
                      const val = valuations[lot.id];
                      return (
                        <td key={lot.id} className="py-3 px-4 font-mono border-l border-[#D8D0C3]">
                          {val ? (
                            <>
                              <span className="text-[#7D6038] font-semibold">
                                {val.confidence_score}/100 Confidence
                              </span>
                              <span className="block text-[10.5px] text-[#3F3B35] mt-0.5">
                                {formatRange(val.expected_low_cents, val.expected_high_cents)}
                              </span>
                            </>
                          ) : (
                            <span className="text-[#6B655C]">Loading model…</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 editorial-label text-[#6B655C]">Bids &amp; Clock</td>
                    {items.map((lot) => (
                      <td key={lot.id} className="py-3 px-4 space-y-0.5 border-l border-[#D8D0C3]">
                        <div className="font-mono text-[#161513]">{lot.bid_count} bids</div>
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
