import { Html } from "@react-three/drei";
import type { SpatialAnnotation } from "../../lib/types";

interface SpatialCalloutsProps {
  annotations: SpatialAnnotation[];
  visible: boolean;
  explode: boolean;
  draftPin?: [number, number, number] | null;
}

export function SpatialCallouts({
  annotations,
  visible,
  explode,
  draftPin = null,
}: SpatialCalloutsProps) {
  const showPins = visible && annotations.length > 0;
  if (!showPins && !draftPin) return null;

  return (
    <group>
      {showPins &&
        annotations.map((item, idx) => {
          const isRaycast = item.part === "raycast" || item.part === "custom";
          const factor = explode ? 1.38 : 1.08;
          const pos: [number, number, number] = isRaycast
            ? [
                item.position[0] * (explode ? 1.14 : 1.0),
                item.position[1] * (explode ? 1.14 : 1.0) + 0.04,
                item.position[2] * (explode ? 1.14 : 1.0),
              ]
            : [
                item.position[0] * factor * 1.65,
                item.position[1] * factor + 0.55,
                item.position[2] * factor * 1.4,
              ];
          return (
            <Html
              key={item.id}
              position={pos}
              center
              distanceFactor={6.2}
              style={{ pointerEvents: "none" }}
            >
              <div className="flex items-start gap-2 select-none whitespace-nowrap">
                <div className="mt-1.5 w-2 h-2 rounded-full bg-champagne ring-4 ring-champagne/25 shrink-0" />
                <div className="glass-hud-strong rounded-lg px-2.5 py-1.5 border border-champagne/35 shadow-glass max-w-[180px] whitespace-normal">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[9px] text-champagne">
                      {idx + 1 < 10 ? `0${idx + 1}` : idx + 1}
                    </span>
                    <span className="text-[10px] font-medium tracking-wide text-[var(--text-primary)] leading-tight">
                      {item.label}
                    </span>
                  </div>
                  <p className="text-[9.5px] leading-snug text-[var(--text-secondary)] mt-0.5">
                    {item.detail}
                  </p>
                </div>
              </div>
            </Html>
          );
        })}

      {draftPin && (
        <mesh position={draftPin}>
          <sphereGeometry args={[0.045, 16, 16]} />
          <meshStandardMaterial
            color="#DFC89B"
            emissive="#C6A76E"
            emissiveIntensity={1.6}
          />
        </mesh>
      )}
    </group>
  );
}
