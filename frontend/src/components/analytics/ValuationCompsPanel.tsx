import { useEffect, useState } from "react";
import { BarChart3, ShieldCheck, TrendingDown, TrendingUp } from "lucide-react";
import { apiRequest } from "../../lib/api";
import { formatUsd } from "../../lib/format";
import { useCurrency } from "../../context/CurrencyContext";
import type { ValuationReport } from "../../lib/types";

interface ValuationCompsPanelProps {
  lotId: string;
  currentPriceCents: number;
  estimateLowCents: number;
  estimateHighCents: number;
}

export function ValuationCompsPanel({
  lotId,
  currentPriceCents,
  estimateLowCents,
  estimateHighCents,
}: ValuationCompsPanelProps) {
  const { currency, formatMoney, formatRange } = useCurrency();
  const [report, setReport] = useState<ValuationReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTip, setActiveTip] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<ValuationReport>(`/api/v1/lots/${lotId}/valuation`)
      .then((res) => {
        if (active) setReport(res);
      })
      .catch(() => {
        if (active) setReport(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lotId, currentPriceCents]);

  if (loading) {
    return (
      <div className="p-8 text-center text-xs font-mono text-[var(--text-muted)] animate-pulse">
        Computing explainable comps model…
      </div>
    );
  }

  if (!report) {
    return (
      <div className="p-6 text-center text-xs text-[var(--text-muted)]">
        Historical comparable model unavailable for this lot.
      </div>
    );
  }

  const maxAbsPct = Math.max(
    10,
    ...report.factors.map((f) => Math.abs(f.impact_pct)),
  );
  const confidenceTier =
    report.confidence_score >= 86
      ? "Institutional High Conviction"
      : report.confidence_score >= 74
      ? "Market Consensus"
      : "Selective Discovery";

  const bandMin = Math.min(estimateLowCents, report.expected_low_cents, currentPriceCents || estimateLowCents);
  const bandMax = Math.max(estimateHighCents, report.expected_high_cents, currentPriceCents || estimateHighCents);
  const span = Math.max(1, bandMax - bandMin);
  const curMarkerPct =
    currentPriceCents > 0
      ? Math.max(0, Math.min(100, ((currentPriceCents - bandMin) / span) * 100))
      : null;

  return (
    <div className="space-y-6">
      {/* CONFIDENCE GAUGE & PROJECTED HAMMER BAND */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        <div className="md:col-span-4 rounded-sm border border-[var(--border-gold)] bg-[var(--bg-subtle)] p-4 flex items-center gap-4">
          <div className="relative w-16 h-16 shrink-0 flex items-center justify-center rounded-full border-2 border-[var(--accent-gold)] bg-[var(--bg-elevated)]">
            <span className="font-mono text-lg font-semibold text-[var(--accent-gold-ink)]">
              {report.confidence_score}
            </span>
          </div>
          <div>
            <div className="editorial-label text-[var(--text-muted)]">Confidence Score</div>
            <div className="font-serif text-lg text-[var(--text-primary)] leading-tight mt-0.5">
              {confidenceTier}
            </div>
            <div className="text-[10px] font-mono text-[var(--accent-gold-ink)] mt-0.5">
              {report.comparables.length} matched saleroom comps
            </div>
          </div>
        </div>

        <div className="md:col-span-8 rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <div className="editorial-label text-[var(--text-muted)] flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                Projected Hammer Band
              </div>
              <div className="font-serif text-2xl text-[var(--text-primary)] mt-0.5">
                {formatRange(report.expected_low_cents, report.expected_high_cents)}
              </div>
            </div>
            <div className="text-right font-mono text-xs">
              <div className="text-[var(--text-muted)]">Model Midpoint</div>
              <div className="text-[var(--accent-gold-ink)] font-semibold">
                {formatMoney(report.expected_mid_cents)}
              </div>
            </div>
          </div>

          {/* Visual Band Bar */}
          <div className="relative h-2.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-hidden">
            <div
              className="absolute top-0 bottom-0 bg-[var(--accent-gold)]/35 border-x border-[var(--accent-gold)]"
              style={{
                left: `${Math.max(0, ((report.expected_low_cents - bandMin) / span) * 100)}%`,
                right: `${Math.max(0, ((bandMax - report.expected_high_cents) / span) * 100)}%`,
              }}
            />
            {curMarkerPct !== null && (
              <div
                className="absolute top-0 bottom-0 w-1 bg-[var(--accent-bordeaux)]"
                style={{ left: `calc(${curMarkerPct}% - 2px)` }}
                title={`Current Bid: ${formatMoney(currentPriceCents)}`}
              />
            )}
          </div>
          <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)]">
            <span>Comp Median: {formatMoney(report.comp_median_cents)}</span>
            {currentPriceCents > 0 && (
              <span className="text-[var(--accent-bordeaux)]">
                Current Bid: {formatMoney(currentPriceCents)}
              </span>
            )}
          </div>
          {currency !== "USD" && (
            <div className="text-[9.5px] font-mono text-[var(--text-muted)]">
              Midpoint settles in USD ({formatUsd(report.expected_mid_cents)})
            </div>
          )}
        </div>
      </div>

      {/* HORIZONTAL FACTOR CONTRIBUTION CHART */}
      <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="editorial-label text-[var(--accent-gold-ink)]">
            Explainable Factor Attribution
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            Click or hover driver for rationale
          </span>
        </div>
        <div className="space-y-3">
          {report.factors.map((f) => {
            const positive = f.impact_pct >= 0;
            const widthPct = Math.max(4, (Math.abs(f.impact_pct) / maxAbsPct) * 100);
            const showDetail = activeTip === f.label;
            return (
              <div
                key={f.label}
                onMouseEnter={() => setActiveTip(f.label)}
                onClick={() => setActiveTip(showDetail ? null : f.label)}
                className="cursor-pointer group space-y-1"
              >
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
                    {positive ? (
                      <TrendingUp className="w-3.5 h-3.5 text-[var(--accent-gold-ink)]" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5 text-[var(--accent-bordeaux)]" />
                    )}
                    {f.label}
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      positive ? "text-[var(--accent-gold-ink)]" : "text-[var(--accent-bordeaux)]"
                    }`}
                  >
                    {f.impact_pct > 0 ? `+${f.impact_pct}%` : `${f.impact_pct}%`} (
                    {f.impact_cents >= 0 ? `+${formatMoney(f.impact_cents)}` : formatMoney(f.impact_cents)})
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      positive ? "bg-[var(--accent-gold)]" : "bg-[var(--accent-bordeaux)]"
                    }`}
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
                <div className="text-[11px] text-[var(--text-muted)] leading-snug">
                  {f.rationale}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* MATCHED HISTORICAL COMPARABLE SALES TABLE */}
      <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" /> Matched Historical Auction Comparables
          </span>
          <span className="text-[10px] font-mono text-[var(--text-muted)]">
            FX: {currency} (Settled USD)
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 px-4">Lot &amp; Ref</th>
                <th className="py-2.5 px-4">House &amp; Year</th>
                <th className="py-2.5 px-4">Provenance</th>
                <th className="py-2.5 px-4 text-right">Hammer Result</th>
                <th className="py-2.5 px-4 text-right">Match</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {report.comparables.map((comp) => (
                <tr key={comp.id} className="hover:bg-[var(--bg-subtle)]">
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-[var(--text-primary)]">{comp.title}</div>
                    <div className="font-mono text-[10px] text-[var(--text-muted)]">
                      {comp.reference_code} · {comp.condition_grade}
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                    {comp.house_name} · {comp.sale_year}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[10px] uppercase text-[var(--accent-gold-ink)]">
                    {comp.provenance_tier}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-[var(--text-primary)]">
                    {formatMoney(comp.hammer_price_cents)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-[11px] text-[var(--accent-gold-ink)]">
                    {comp.relevance_score.toFixed(0)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
