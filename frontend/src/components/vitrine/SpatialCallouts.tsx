import { useEffect, useState } from "react";
import { Html } from "@react-three/drei";
import type { SpatialAnnotation } from "../../lib/types";

interface SpatialCalloutsProps {
  annotations: SpatialAnnotation[];
  visible: boolean;
  explode: boolean;
  draftPin?: [number, number, number] | null;
  activePinId?: string | null;
  onSelectPin?: (pinId: string | null) => void;
}

export function SpatialCallouts({
  annotations,
  visible,
  explode,
  draftPin = null,
  activePinId: controlledPinId,
  onSelectPin,
}: SpatialCalloutsProps) {
  const [internalPinId, setInternalPinId] = useState<string | null>(null);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  const isControlled = controlledPinId !== undefined;
  const pinnedId = isControlled ? controlledPinId : internalPinId;
  const expandedId = pinnedId ?? hoveredPinId;

  const selectPin = (nextId: string | null) => {
    if (onSelectPin) {
      onSelectPin(nextId);
    }
    if (!isControlled) {
      setInternalPinId(nextId);
    }
  };

  useEffect(() => {
    if (!pinnedId) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-spatial-callout='true']")) return;
      selectPin(null);
    };
    window.addEventListener("pointerdown", handleOutside);
    return () => window.removeEventListener("pointerdown", handleOutside);
  });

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
                item.position[0] * factor * 1.45,
                item.position[1] * factor + 0.35,
                item.position[2] * factor * 1.25,
              ];

          const isExpanded = expandedId === item.id;
          const openLeft = pos[0] < 0;
          const numLabel = idx + 1 < 10 ? `0${idx + 1}` : String(idx + 1);

          return (
            <Html
              key={item.id}
              position={pos}
              center
              distanceFactor={6.4}
              zIndexRange={[20, 0]}
              style={{ pointerEvents: "none" }}
            >
              <div
                data-spatial-callout="true"
                className="relative flex items-center select-none pointer-events-auto"
                onMouseEnter={() => setHoveredPinId(item.id)}
                onMouseLeave={() => setHoveredPinId((cur) => (cur === item.id ? null : cur))}
              >
                {/* Compact 26px Numbered Bronze Dot */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectPin(pinnedId === item.id ? null : item.id);
                  }}
                  aria-expanded={isExpanded}
                  aria-label={`Inspect callout ${numLabel}: ${item.label}`}
                  className={`w-[26px] h-[26px] rounded-full flex items-center justify-center font-mono text-[10px] font-semibold border transition-transform duration-200 cursor-pointer ${
                    isExpanded
                      ? "bg-[#161513] text-[#F8F5EE] border-[#9C7B4F] scale-110"
                      : "bg-[#9C7B4F] text-[#F8F5EE] border-[#F8F5EE] hover:scale-110"
                  }`}
                >
                  {numLabel}
                </button>

                {/* Single Expanded Popover Offset Cleanly to the Side with 1px Leader Line */}
                {isExpanded && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute top-1/2 -translate-y-1/2 flex items-center z-30 ${
                      openLeft ? "right-[26px] flex-row-reverse" : "left-[26px] flex-row"
                    }`}
                  >
                    <span className="w-5 h-px bg-[#9C7B4F] shrink-0" />
                    <div className="w-[210px] max-w-[210px] bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] px-3 py-2 text-left">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[9.5px] text-[#9C7B4F] font-semibold">
                          {numLabel}
                        </span>
                        <span className="text-[10.5px] font-medium tracking-wide text-[#161513] leading-tight">
                          {item.label}
                        </span>
                      </div>
                      {item.detail && (
                        <p className="text-[10px] leading-snug text-[#6B655C] mt-1">
                          {item.detail}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </Html>
          );
        })}

      {draftPin && (
        <mesh position={draftPin}>
          <sphereGeometry args={[0.045, 24, 24]} />
          <meshStandardMaterial
            color="#9C7B4F"
            emissive="#9C7B4F"
            emissiveIntensity={1.4}
          />
        </mesh>
      )}
    </group>
  );
}
