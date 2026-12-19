import { SALON_WINGS } from "../../lib/locations";
import type { LotSummary, SalonWing } from "../../lib/types";

interface SalonFloorplanSvgProps {
  lots: LotSummary[];
  activeWing: SalonWing | "All";
  onSelectWing?: (wing: SalonWing | "All") => void;
  compact?: boolean;
}

/**
 * Crisp architectural top-down floorplan blueprint of LuxeAuctions House.
 * ViewBox 0 0 1000 680 maps linearly to normalized 0..100 floor_x/floor_y coordinates.
 */
export function SalonFloorplanSvg({
  lots,
  activeWing,
  onSelectWing,
  compact = false,
}: SalonFloorplanSvgProps) {
  const wingCounts = SALON_WINGS.reduce<Record<string, { total: number; live: number }>>((acc, w) => {
    const inWing = lots.filter((l) => l.salon_wing === w.id);
    acc[w.id] = {
      total: inWing.length,
      live: inWing.filter((l) => l.status === "live").length,
    };
    return acc;
  }, {});

  const W = 1000;
  const H = 680;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-full block select-none"
      role="img"
      aria-label="LuxeAuctions House Architectural Salon Floorplan"
    >
      <defs>
        <pattern id="archGridMinor" width="25" height="25" patternUnits="userSpaceOnUse">
          <path d="M 25 0 L 0 0 0 25" fill="none" stroke="var(--blueprint-grid)" strokeWidth="0.7" />
        </pattern>
        <pattern id="archGridMajor" width="100" height="100" patternUnits="userSpaceOnUse">
          <rect width="100" height="100" fill="url(#archGridMinor)" />
          <path d="M 100 0 L 0 0 0 100" fill="none" stroke="var(--blueprint-grid)" strokeWidth="1.2" />
        </pattern>
        <pattern id="stoneHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--blueprint-line)" strokeWidth="0.8" />
        </pattern>
      </defs>

      {/* Architectural paper / obsidian drafting ground */}
      <rect x="0" y="0" width={W} height={H} fill="var(--blueprint-bg)" />
      <rect x="0" y="0" width={W} height={H} fill="url(#archGridMajor)" />

      {/* Outer perimeter hairline frame & dimension guides */}
      {!compact && (
        <g stroke="var(--blueprint-line)" strokeWidth="0.8" fill="none">
          <line x1="42" y1="28" x2="958" y2="28" />
          <line x1="42" y1="22" x2="42" y2="34" />
          <line x1="958" y1="22" x2="958" y2="34" />
          <line x1="28" y1="48" x2="28" y2="632" />
          <line x1="22" y1="48" x2="34" y2="48" />
          <line x1="22" y1="632" x2="34" y2="632" />
          <text
            x="500"
            y="22"
            textAnchor="middle"
            fill="var(--text-muted)"
            stroke="none"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="2.4"
          >
            48.0 M — MAIN EXHIBITION LEVEL · PLAN A-01
          </text>
          <text
            x="18"
            y="340"
            textAnchor="middle"
            fill="var(--text-muted)"
            stroke="none"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="2.4"
            transform="rotate(-90 18 340)"
          >
            32.6 M — SALON DEPTH
          </text>
        </g>
      )}

      {/* Outer house structural wall envelope */}
      <rect
        x="42"
        y="48"
        width="916"
        height="584"
        fill="var(--blueprint-wing)"
        fillOpacity="0.45"
        stroke="var(--blueprint-wall)"
        strokeWidth="3"
      />
      <rect
        x="50"
        y="56"
        width="900"
        height="568"
        fill="none"
        stroke="var(--blueprint-wall)"
        strokeWidth="0.9"
      />

      {/* Grand South Entrance Portico recess */}
      <rect
        x="430"
        y="618"
        width="140"
        height="24"
        fill="var(--blueprint-bg)"
        stroke="var(--blueprint-wall)"
        strokeWidth="1.4"
      />
      <line x1="450" y1="624" x2="550" y2="624" stroke="var(--blueprint-line)" strokeWidth="1" />
      <line x1="444" y1="632" x2="556" y2="632" stroke="var(--blueprint-line)" strokeWidth="1" />
      {!compact && (
        <text
          x="500"
          y="658"
          textAnchor="middle"
          fill="var(--text-muted)"
          fontSize="8.5"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="2.6"
        >
          GRAND PORTICO ENTRANCE · RUE DU RHÔNE
        </text>
      )}

      {/* Central Promenade Corridors (Cross Axis) */}
      <rect x="420" y="56" width="160" height="568" fill="var(--blueprint-bg)" fillOpacity="0.6" />
      <rect x="50" y="299" width="900" height="82" fill="var(--blueprint-bg)" fillOpacity="0.6" />

      {/* Dashed skylight ceiling trusses across central gallery promenade */}
      <g stroke="var(--blueprint-line)" strokeWidth="0.7" strokeDasharray="4 6">
        <line x1="420" y1="180" x2="580" y2="180" />
        <line x1="420" y1="500" x2="580" y2="500" />
        <line x1="240" y1="299" x2="240" y2="381" />
        <line x1="760" y1="299" x2="760" y2="381" />
      </g>

      {/* Four Gallery Wings */}
      {SALON_WINGS.map((wing) => {
        const rx = (wing.x / 100) * W;
        const ry = (wing.y / 100) * H;
        const rw = (wing.w / 100) * W;
        const rh = (wing.h / 100) * H;
        const isActive = activeWing === wing.id;
        const isDimmed = activeWing !== "All" && !isActive;
        const counts = wingCounts[wing.id] || { total: 0, live: 0 };

        // Door opening positioned facing central rotunda
        const isLeft = wing.x < 50;
        const isTop = wing.y < 50;
        const doorX = isLeft ? rx + rw : rx;
        const doorY = isTop ? ry + rh - 52 : ry + 52;
        const arcSweep = isLeft ? (isTop ? 0 : 1) : isTop ? 1 : 0;

        return (
          <g
            key={wing.id}
            style={{ opacity: isDimmed ? 0.42 : 1, transition: "opacity 280ms ease" }}
            className={onSelectWing ? "cursor-pointer" : undefined}
            onClick={(e) => {
              if (!onSelectWing) return;
              e.stopPropagation();
              onSelectWing(isActive ? "All" : wing.id);
            }}
          >
            {/* Wing floor slab */}
            <rect
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              fill={isActive ? "var(--blueprint-wing-hover)" : "var(--blueprint-wing)"}
              stroke={isActive ? "var(--accent-gold)" : "var(--blueprint-wall)"}
              strokeWidth={isActive ? 2.2 : 1.5}
              style={{ transition: "fill 240ms ease, stroke 240ms ease" }}
            />
            {/* Inner recessed coffer hairline */}
            <rect
              x={rx + 12}
              y={ry + 12}
              width={rw - 24}
              height={rh - 24}
              fill="none"
              stroke="var(--blueprint-line)"
              strokeWidth="0.7"
            />

            {/* Subtle architectural display vitrine plinth rectangles */}
            <g stroke="var(--blueprint-line)" strokeWidth="0.8" fill="url(#stoneHatch)" opacity="0.45">
              {wing.category === "cars" ? (
                <>
                  <rect x={rx + 56} y={ry + 68} width="92" height="44" rx="2" />
                  <rect x={rx + 206} y={ry + 102} width="92" height="44" rx="2" />
                  <rect x={rx + 78} y={ry + 162} width="92" height="44" rx="2" />
                </>
              ) : (
                <>
                  <rect x={rx + 72} y={ry + 66} width="54" height="54" rx="2" />
                  <rect x={rx + 202} y={ry + 58} width="54" height="54" rx="2" />
                  <rect x={rx + 138} y={ry + 148} width="64" height="42" rx="2" />
                </>
              )}
            </g>

            {/* Architectural corner pilasters */}
            {[
              [rx - 3, ry - 3],
              [rx + rw - 5, ry - 3],
              [rx - 3, ry + rh - 5],
              [rx + rw - 5, ry + rh - 5],
            ].map(([px, py], i) => (
              <rect key={i} x={px} y={py} width="8" height="8" fill="var(--blueprint-wall)" />
            ))}

            {/* Double-door opening & quarter-circle swing arc facing atrium */}
            <line
              x1={doorX}
              y1={doorY - 20}
              x2={doorX}
              y2={doorY + 20}
              stroke="var(--blueprint-bg)"
              strokeWidth="4.5"
            />
            <path
              d={
                isLeft
                  ? `M ${doorX} ${doorY - 20} A 26 26 0 0 ${arcSweep ? 1 : 0} ${doorX - 26} ${doorY}`
                  : `M ${doorX} ${doorY - 20} A 26 26 0 0 ${arcSweep ? 0 : 1} ${doorX + 26} ${doorY}`
              }
              fill="none"
              stroke="var(--blueprint-wall)"
              strokeWidth="0.7"
              strokeDasharray="2 3"
            />

            {/* Wing typographic header & live lot count */}
            <text
              x={rx + 24}
              y={ry + 33}
              fill={isActive ? "var(--accent-gold-ink)" : "var(--text-muted)"}
              fontSize={compact ? "10" : "9"}
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="2.2"
            >
              {wing.code}
            </text>
            <text
              x={rx + 24}
              y={ry + (compact ? 53 : 56)}
              fill="var(--text-primary)"
              fontSize={compact ? "20" : "23"}
              fontFamily="Cormorant Garamond, Georgia, serif"
              fontWeight="500"
              letterSpacing="0.5"
            >
              {wing.id}
            </text>
            {!compact && (
              <>
                <text
                  x={rx + 24}
                  y={ry + 73}
                  fill="var(--text-muted)"
                  fontSize="9.5"
                  fontFamily="Inter, sans-serif"
                >
                  {wing.subtitle}
                </text>
                <g transform={`translate(${rx + rw - 24}, ${ry + 33})`}>
                  <text
                    textAnchor="end"
                    fill={counts.live > 0 ? "var(--accent-bordeaux)" : "var(--text-muted)"}
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                    letterSpacing="1.2"
                  >
                    {counts.total} {counts.total === 1 ? "LOT" : "LOTS"}
                    {counts.live > 0 ? ` · ${counts.live} LIVE` : ""}
                  </text>
                </g>
              </>
            )}
          </g>
        );
      })}

      {/* Central Grand Rotunda Atrium */}
      <g>
        <circle
          cx="500"
          cy="340"
          r="76"
          fill="var(--blueprint-wing)"
          stroke="var(--blueprint-wall)"
          strokeWidth="1.6"
        />
        <circle
          cx="500"
          cy="340"
          r="66"
          fill="none"
          stroke="var(--accent-gold)"
          strokeOpacity="0.45"
          strokeWidth="0.9"
          strokeDasharray="3 4"
        />
        <circle
          cx="500"
          cy="340"
          r="38"
          fill="none"
          stroke="var(--blueprint-line)"
          strokeWidth="0.8"
        />
        {/* Compass axes ticks */}
        <line x1="500" y1="264" x2="500" y2="416" stroke="var(--blueprint-line)" strokeWidth="0.6" />
        <line x1="424" y1="340" x2="576" y2="340" stroke="var(--blueprint-line)" strokeWidth="0.6" />
        <text
          x="500"
          y="336"
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize="13"
          fontFamily="Cormorant Garamond, Georgia, serif"
          letterSpacing="3"
        >
          ROTONDE
        </text>
        <text
          x="500"
          y="351"
          textAnchor="middle"
          fill="var(--accent-gold-ink)"
          fontSize="7.5"
          fontFamily="JetBrains Mono, monospace"
          letterSpacing="2"
        >
          SALON ATRIUM
        </text>
      </g>

      {/* Subtle Compass Rose & Scale Bar in bottom margin */}
      {!compact && (
        <>
          <g transform="translate(84, 594)">
            <circle cx="0" cy="0" r="14" fill="none" stroke="var(--blueprint-line)" strokeWidth="0.8" />
            <path d="M0,-12 L2.5,0 L0,12 L-2.5,0 Z" fill="var(--accent-gold)" fillOpacity="0.85" />
            <text
              x="0"
              y="-18"
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
            >
              N
            </text>
          </g>
          <g transform="translate(846, 598)" stroke="var(--blueprint-wall)" strokeWidth="1">
            <line x1="0" y1="0" x2="80" y2="0" />
            <line x1="0" y1="-4" x2="0" y2="4" />
            <line x1="40" y1="-3" x2="40" y2="3" />
            <line x1="80" y1="-4" x2="80" y2="4" />
            <text
              x="40"
              y="-8"
              textAnchor="middle"
              stroke="none"
              fill="var(--text-muted)"
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
              letterSpacing="1.4"
            >
              0 — 4 M — 8 M
            </text>
          </g>
        </>
      )}
    </svg>
  );
}
