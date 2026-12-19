import { useMemo, useState } from "react";
import { TrendingUp } from "lucide-react";
import type { BidEntry } from "../../lib/types";
import { formatUsd } from "../../lib/format";

interface BidTrajectoryChartProps {
  bids: BidEntry[];
  startingPriceCents: number;
  estimateLowCents: number;
  estimateHighCents: number;
  status: string;
}

/**
 * Crisp architectural SVG Bid Trajectory & Velocity-Adjusted Hammer Estimator.
 * Plots accepted/auto_accepted progression against the Low–High auction estimate band.
 */
export function BidTrajectoryChart({
  bids,
  startingPriceCents,
  estimateLowCents,
  estimateHighCents,
  status,
}: BidTrajectoryChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const validBids = useMemo(
    () =>
      bids
        .filter((b) => b.status === "accepted" || b.status === "auto_accepted")
        .slice()
        .sort((a, b) => a.sequence_no - b.sequence_no),
    [bids],
  );

  // Projected hammer range from bid velocity & estimate headroom
  const projection = useMemo(() => {
    const latest = validBids[validBids.length - 1]?.amount_cents || startingPriceCents;
    if (status === "closed") {
      return { low: latest, high: latest, velocityLabel: "Final Hammer" };
    }
    const growth = validBids.length >= 2 ? (latest - validBids[0].amount_cents) / Math.max(1, validBids.length - 1) : 0;
    const momentumSteps = validBids.length >= 5 ? 4 : validBids.length >= 2 ? 2.5 : 1;
    const projLow = Math.max(latest, Math.round(latest + growth * momentumSteps * 0.6));
    const projHigh = Math.max(
      projLow,
      Math.round(Math.max(estimateHighCents * 0.92, latest + growth * momentumSteps * 1.9)),
    );
    const velocityLabel =
      validBids.length >= 6 ? "High Velocity" : validBids.length >= 3 ? "Steady Demand" : "Early Discovery";
    return { low: projLow, high: projHigh, velocityLabel };
  }, [validBids, startingPriceCents, estimateHighCents, status]);

  const W = 440;
  const H = 186;
  const padL = 56;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pointsData = validBids.length > 0 ? validBids : [];
  const allPrices = [
    startingPriceCents,
    estimateLowCents,
    estimateHighCents,
    ...pointsData.map((b) => b.amount_cents),
  ];
  const minVal = Math.min(...allPrices) * 0.92;
  const maxVal = Math.max(...allPrices) * 1.06;
  const span = Math.max(1, maxVal - minVal);

  const yOf = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;
  const xOf = (idx: number, total: number) =>
    total <= 1 ? padL + plotW * 0.5 : padL + (idx / (total - 1)) * plotW;

  const bandTop = yOf(estimateHighCents);
  const bandBot = yOf(estimateLowCents);
  const linePath = pointsData
    .map((b, i) => `${i === 0 ? "M" : "L"}${xOf(i, pointsData.length).toFixed(1)},${yOf(b.amount_cents).toFixed(1)}`)
    .join(" ");
  const areaPath =
    pointsData.length >= 2
      ? `${linePath} L${xOf(pointsData.length - 1, pointsData.length).toFixed(1)},${padT + plotH} L${xOf(0, pointsData.length).toFixed(1)},${padT + plotH} Z`
      : "";

  const hovered = hoverIdx !== null ? pointsData[hoverIdx] : null;
  const compactUsd = (c: number) => {
    const d = c / 100;
    if (d >= 1_000_000) return `$${(d / 1_000_000).toFixed(2)}M`;
    if (d >= 1_000) return `$${Math.round(d / 1000)}k`;
    return `$${Math.round(d)}`;
  };

  return (
    <div className="p-4 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-1.5">
            <TrendingUp className="w-3 h-3" /> Bid Trajectory &amp; Hammer Estimator
          </div>
          <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
            {projection.velocityLabel} · {pointsData.length} valid bids
          </div>
        </div>
        <div className="text-right">
          <div className="text-[9.5px] uppercase tracking-[0.12em] text-[var(--text-muted)]">
            {status === "closed" ? "Hammer" : "Projected Range"}
          </div>
          <div className="font-mono text-xs font-medium text-[var(--accent-bordeaux)] tabular-nums">
            {status === "closed"
              ? formatUsd(projection.low)
              : `${compactUsd(projection.low)} – ${compactUsd(projection.high)}`}
          </div>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block overflow-visible">
        {/* Shaded Estimate Band */}
        <rect
          x={padL}
          y={bandTop}
          width={plotW}
          height={Math.max(2, bandBot - bandTop)}
          fill="var(--accent-gold)"
          fillOpacity="0.12"
        />
        <line
          x1={padL}
          y1={bandTop}
          x2={padL + plotW}
          y2={bandTop}
          stroke="var(--accent-gold)"
          strokeOpacity="0.55"
          strokeDasharray="3 3"
          strokeWidth="0.9"
        />
        <line
          x1={padL}
          y1={bandBot}
          x2={padL + plotW}
          y2={bandBot}
          stroke="var(--accent-gold)"
          strokeOpacity="0.45"
          strokeDasharray="3 3"
          strokeWidth="0.9"
        />

        {/* Y-Axis Labels */}
        <text x={padL - 6} y={bandTop + 3} textAnchor="end" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="var(--accent-gold-ink)">
          {compactUsd(estimateHighCents)}
        </text>
        <text x={padL - 6} y={bandBot + 3} textAnchor="end" fontSize="8.5" fontFamily="JetBrains Mono, monospace" fill="var(--text-muted)">
          {compactUsd(estimateLowCents)}
        </text>
        <text x={padL - 6} y={padT + plotH + 3} textAnchor="end" fontSize="8" fontFamily="JetBrains Mono, monospace" fill="var(--text-muted)">
          {compactUsd(minVal)}
        </text>

        {/* Baseline */}
        <line x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke="var(--border-subtle)" strokeWidth="1" />

        {/* Area & Polyline */}
        {areaPath && <path d={areaPath} fill="var(--accent-bordeaux)" fillOpacity="0.09" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--accent-bordeaux)"
            strokeWidth="2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Bid Dots */}
        {pointsData.map((b, i) => {
          const cx = xOf(i, pointsData.length);
          const cy = yOf(b.amount_cents);
          const active = hoverIdx === i;
          return (
            <circle
              key={b.id}
              cx={cx}
              cy={cy}
              r={active ? 5 : 3.2}
              fill={b.is_auto ? "var(--accent-gold)" : "var(--accent-bordeaux)"}
              stroke="var(--bg-elevated)"
              strokeWidth="1.4"
              className="cursor-pointer transition-all"
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
            />
          );
        })}

        {/* Hover Readout */}
        {hovered && hoverIdx !== null && (
          <g>
            <text
              x={padL + plotW / 2}
              y={H - 6}
              textAnchor="middle"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
              fill="var(--text-primary)"
            >
              #{hovered.sequence_no} · {hovered.bidder_handle} · {formatUsd(hovered.amount_cents)}
              {hovered.is_auto ? " (Proxy)" : ""}
            </text>
          </g>
        )}
        {!hovered && (
          <text
            x={padL + plotW / 2}
            y={H - 6}
            textAnchor="middle"
            fontSize="8"
            fontFamily="JetBrains Mono, monospace"
            fill="var(--text-muted)"
          >
            Shaded band = House Estimate · Hover nodes for bid details
          </text>
        )}
      </svg>
    </div>
  );
}
