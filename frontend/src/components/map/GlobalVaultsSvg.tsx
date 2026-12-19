import { VAULT_HUBS, WORLD_LAND_PATHS, projectLonLat } from "../../lib/locations";
import type { LotSummary, VaultRegion } from "../../lib/types";

interface GlobalVaultsSvgProps {
  lots: LotSummary[];
  activeRegion: VaultRegion | "All";
  onSelectHub?: (hubName: string, region: VaultRegion) => void;
  compact?: boolean;
}

const W = 1000;
const H = 580;

// Geodesic arcs originate from the Geneva HQ Vault
const HQ = projectLonLat(6.1, 46.2);

function arcPath(targetX: number, targetY: number): string {
  const x1 = (HQ[0] / 100) * W;
  const y1 = (HQ[1] / 100) * H;
  const x2 = (targetX / 100) * W;
  const y2 = (targetY / 100) * H;
  const mx = (x1 + x2) / 2;
  const dist = Math.hypot(x2 - x1, y2 - y1);
  const my = (y1 + y2) / 2 - Math.min(82, dist * 0.22);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * Stylized minimalist architectural world vector map showing LuxeAuctions vault hubs.
 * ViewBox 0 0 1000 580 maps linearly to normalized 0..100 map_x/map_y coordinates.
 */
export function GlobalVaultsSvg({
  lots,
  activeRegion,
  onSelectHub,
  compact = false,
}: GlobalVaultsSvgProps) {
  const hubCounts = lots.reduce<Record<string, number>>((acc, l) => {
    acc[l.vault_location] = (acc[l.vault_location] || 0) + 1;
    return acc;
  }, {});

  const latitudeLines = [60, 40, 20, 0, -20, -40];
  const longitudeLines = [-120, -80, -40, 0, 40, 80, 120, 160];

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-full block select-none"
      role="img"
      aria-label="LuxeAuctions Global Vaults Interactive Map"
    >
      <rect x="0" y="0" width={W} height={H} fill="var(--blueprint-ocean)" />

      {/* Delicate architectural lat/lon graticule */}
      <g stroke="var(--blueprint-grid)" strokeWidth="0.9">
        {latitudeLines.map((lat) => {
          const [, py] = projectLonLat(0, lat);
          const y = (py / 100) * H;
          return (
            <line
              key={`lat-${lat}`}
              x1="0"
              y1={y}
              x2={W}
              y2={y}
              strokeDasharray={lat === 0 ? "5 5" : undefined}
              strokeOpacity={lat === 0 ? 1.5 : 1}
            />
          );
        })}
        {longitudeLines.map((lon) => {
          const [px] = projectLonLat(lon, 0);
          const x = (px / 100) * W;
          return <line key={`lon-${lon}`} x1={x} y1="0" x2={x} y2={H} />;
        })}
      </g>

      {/* Continents */}
      <g>
        {WORLD_LAND_PATHS.map((land) => (
          <path
            key={land.id}
            d={land.d}
            fill="var(--blueprint-land)"
            stroke="var(--blueprint-land-stroke)"
            strokeWidth={compact ? "0.9" : "1.1"}
            strokeLinejoin="round"
          />
        ))}
      </g>

      {/* Geodesic vault network arcs from Geneva HQ */}
      <g fill="none" stroke="var(--blueprint-arc)" strokeWidth={compact ? "0.8" : "1.0"} strokeDasharray="3 4">
        {VAULT_HUBS.filter((h) => h.city !== "Geneva").map((hub) => {
          const inRegion = activeRegion === "All" || activeRegion === hub.region;
          const count = hubCounts[hub.name] || 0;
          if (!count && !inRegion) return null;
          return (
            <path
              key={`arc-${hub.name}`}
              d={arcPath(hub.map_x, hub.map_y)}
              opacity={inRegion ? (count > 0 ? 0.72 : 0.25) : 0.14}
            />
          );
        })}
      </g>

      {/* Vault Hub Anchor Markers & Labels */}
      {!compact &&
        VAULT_HUBS.map((hub) => {
          const hx = (hub.map_x / 100) * W;
          const hy = (hub.map_y / 100) * H;
          const count = hubCounts[hub.name] || 0;
          const inRegion = activeRegion === "All" || activeRegion === hub.region;
          const labelOffsetY =
            hub.city === "London"
              ? -12
              : hub.city === "Zurich"
                ? -11
                : hub.city === "Paris"
                  ? 15
                  : hub.city === "Geneva"
                    ? 19
                    : hub.city === "Modena"
                      ? 14
                      : hub.city === "Tokyo"
                        ? -11
                        : 16;
          const labelOffsetX =
            hub.city === "London"
              ? -10
              : hub.city === "Zurich"
                ? 12
                : hub.city === "Paris"
                  ? -14
                  : hub.city === "Modena"
                    ? 16
                    : hub.city === "Kyoto"
                      ? -14
                      : 0;

          return (
            <g
              key={hub.name}
              style={{ opacity: inRegion ? 1 : 0.3, transition: "opacity 240ms ease" }}
              className={onSelectHub ? "cursor-pointer" : undefined}
              onClick={(e) => {
                if (!onSelectHub) return;
                e.stopPropagation();
                onSelectHub(hub.name, hub.region);
              }}
            >
              <circle
                cx={hx}
                cy={hy}
                r={count > 0 ? 3.6 : 2.2}
                fill={count > 0 ? "var(--accent-gold)" : "var(--text-muted)"}
              />
              {/* Show labels cleanly: always show non-Europe hubs & Geneva; show all Europe hubs when zoomed/filtered */}
              {(activeRegion === "Europe" ||
                hub.region !== "Europe" ||
                hub.city === "Geneva" ||
                hub.city === "London") && (
                <text
                  x={hx + labelOffsetX}
                  y={hy + labelOffsetY}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize={activeRegion === "Europe" && hub.region === "Europe" ? "7.2" : "8.2"}
                  fontFamily="JetBrains Mono, monospace"
                  letterSpacing="1.1"
                >
                  {hub.city.toUpperCase()}
                  {count > 0 ? ` (${count})` : ""}
                </text>
              )}
            </g>
          );
        })}

      {/* Architectural map legend watermark */}
      {!compact && (
        <g>
          <text
            x="28"
            y={H - 22}
            fill="var(--text-muted)"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="2.2"
          >
            GLOBAL VAULT NETWORK · EQUIRECTANGULAR PROJECTION
          </text>
          <text
            x={W - 28}
            y={H - 22}
            textAnchor="end"
            fill="var(--accent-gold-ink)"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="2"
          >
            HQ · GENEVA 46.2°N 6.1°E
          </text>
        </g>
      )}
    </svg>
  );
}
