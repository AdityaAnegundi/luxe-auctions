import { useRef, useState } from "react";
import type { LotCategory, SpatialAnnotation } from "../../lib/types";

interface MuseumStudioStageProps {
  title: string;
  subtitle: string;
  category: LotCategory;
  imageUrl: string | null;
  annotations: SpatialAnnotation[];
  loupeActive: boolean;
  onToggleLoupe: () => void;
  bidPulseSignal?: number;
}

/**
 * Full-bleed Tadao Ando daylight concrete & travertine architectural hero stage
 * for lots without an uploaded .GLB model. Features mouse-move 3D perspective tilt/parallax,
 * grounded shadow on a honed travertine plinth, compact collapsible callout pins, and inline 3x Macro Loupe.
 */
export function MuseumStudioStage({
  title,
  subtitle,
  category,
  imageUrl,
  annotations,
  loupeActive,
  onToggleLoupe,
  bidPulseSignal = 0,
}: MuseumStudioStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [hoveringFrame, setHoveringFrame] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, tx: 0, ty: 0 });
  const [loupeCoords, setLoupeCoords] = useState({
    x: 240,
    y: 180,
    width: 480,
    height: 360,
  });
  const [activePinId, setActivePinId] = useState<string | null>(null);

  const handleStageMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!stageRef.current || loupeActive) return;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: -ny * 5.5,
      ry: nx * 6.5,
      tx: -nx * 10,
      ty: -ny * 7,
    });
  };

  const handleFramePointer = (clientX: number, clientY: number) => {
    if (!frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    setLoupeCoords({ x, y, width: rect.width, height: rect.height });
  };

  const lensSize = 180;
  const zoomFactor = 3;
  const displaySrc = imageUrl;

  return (
    <div
      ref={stageRef}
      onMouseMove={handleStageMouseMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0, tx: 0, ty: 0 })}
      onClick={() => setActivePinId(null)}
      className="relative w-full h-full overflow-hidden bg-[#ECE6DB] select-none flex flex-col items-center justify-end"
    >
      {/* Tadao Ando Poured-Concrete Wall Backdrop (Formwork Seams + Tie-Rod Cones) */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundColor: "#D6D0C6",
          backgroundImage: `
            radial-gradient(circle at 64px 64px, rgba(72,67,60,0.22) 3px, rgba(255,252,246,0.2) 4px, transparent 5px),
            linear-gradient(to right, rgba(22,21,19,0.08) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(22,21,19,0.11) 1px, transparent 1px)
          `,
          backgroundSize: "192px 192px, 384px 192px, 192px 192px",
        }}
      />

      {/* Warm Honed Travertine Architectural Side Columns */}
      <div className="pointer-events-none absolute inset-y-0 left-[12%] w-16 md:w-24 bg-gradient-to-r from-[#E7E0D4] to-[#DCD4C5] border-x border-[#D8D0C3]/70 opacity-85" />
      <div className="pointer-events-none absolute inset-y-0 right-[12%] w-16 md:w-24 bg-gradient-to-l from-[#E7E0D4] to-[#DCD4C5] border-x border-[#D8D0C3]/70 opacity-85" />

      {/* Diagonal Skylight Shaft */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(124deg, rgba(255,253,248,0.58) 0%, rgba(255,253,248,0.2) 38%, transparent 64%)",
        }}
      />

      {/* Live WebSocket Bid Bronze Rim Pulse */}
      <div
        key={bidPulseSignal}
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
          bidPulseSignal > 0 ? "animate-soft-close opacity-45" : "opacity-0"
        }`}
        style={{
          background:
            "radial-gradient(circle at 50% 45%, rgba(156,123,79,0.28) 0%, transparent 58%)",
        }}
      />

      {/* Pale Honed Travertine Gallery Floor Horizon */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[26%] bg-gradient-to-b from-[#E5DEC9] to-[#DDD5C3] border-t border-[#D8D0C3]" />

      {/* Center Stage: Studio Photography Composited Above Monolithic Travertine Plinth */}
      <div className="relative z-10 flex flex-col items-center justify-end w-full max-w-[680px] px-6 pb-20">
        {/* Perspective-tilted Studio Plate */}
        <div
          ref={frameRef}
          onMouseEnter={(e) => {
            setHoveringFrame(true);
            handleFramePointer(e.clientX, e.clientY);
          }}
          onMouseLeave={() => setHoveringFrame(false)}
          onMouseMove={(e) => {
            if (loupeActive) handleFramePointer(e.clientX, e.clientY);
          }}
          onTouchStart={(e) => {
            if (loupeActive && e.touches[0]) {
              setHoveringFrame(true);
              handleFramePointer(e.touches[0].clientX, e.touches[0].clientY);
            }
          }}
          onTouchMove={(e) => {
            if (loupeActive && e.touches[0]) {
              handleFramePointer(e.touches[0].clientX, e.touches[0].clientY);
            }
          }}
          onTouchEnd={() => setHoveringFrame(false)}
          onClick={(e) => {
            e.stopPropagation();
            if (!loupeActive) onToggleLoupe();
          }}
          style={{
            transform: loupeActive
              ? "perspective(1200px) rotateX(0deg) rotateY(0deg)"
              : `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translate3d(${tilt.tx}px, ${tilt.ty}px, 0)`,
            transition: "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className={`relative w-full ${
            category === "cars" ? "max-w-[540px] aspect-[16/10]" : "max-w-[450px] aspect-[4/3]"
          } bg-[#F8F5EE] border border-[#D8D0C3] overflow-hidden ${
            loupeActive && hoveringFrame ? "cursor-none" : "cursor-zoom-in"
          }`}
        >
          {displaySrc ? (
            <img
              src={displaySrc}
              alt={title}
              draggable={false}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-xs font-mono uppercase tracking-[0.18em] text-[#6B655C]">
              Studio Plate Unavailable
            </div>
          )}

          {loupeActive && displaySrc && !hoveringFrame && (
            <div className="pointer-events-none absolute top-3 right-3 z-20 px-2.5 py-1 bg-[#9C7B4F] text-[#F8F5EE] text-[9.5px] font-mono uppercase tracking-[0.16em]">
              3.0× Loupe Active · Hover to Magnify
            </div>
          )}

          {/* Compact Collapsible Numbered Bronze Pins on Studio Plate */}
          {!loupeActive &&
            annotations.slice(0, 5).map((ann, idx) => {
              const numLabel = idx + 1 < 10 ? `0${idx + 1}` : String(idx + 1);
              const leftPct = Math.max(14, Math.min(86, 50 + ann.position[0] * 18));
              const topPct = Math.max(16, Math.min(82, 52 - ann.position[1] * 22));
              const isOpen = activePinId === ann.id;
              const openLeft = leftPct > 55;
              return (
                <div
                  key={ann.id}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
                  onMouseEnter={() => setActivePinId(ann.id)}
                  onMouseLeave={() => setActivePinId((cur) => (cur === ann.id ? null : cur))}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivePinId(isOpen ? null : ann.id);
                    }}
                    className={`w-[26px] h-[26px] rounded-full flex items-center justify-center font-mono text-[10px] font-semibold border transition-transform ${
                      isOpen
                        ? "bg-[#161513] text-[#F8F5EE] border-[#9C7B4F] scale-110"
                        : "bg-[#9C7B4F] text-[#F8F5EE] border-[#F8F5EE] hover:scale-110"
                    }`}
                    aria-label={`Inspect callout ${numLabel}: ${ann.label}`}
                  >
                    {numLabel}
                  </button>
                  {isOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`absolute top-1/2 -translate-y-1/2 flex items-center z-30 ${
                        openLeft ? "right-[26px] flex-row-reverse" : "left-[26px] flex-row"
                      }`}
                    >
                      <span className="w-4 h-px bg-[#9C7B4F] shrink-0" />
                      <div className="w-[200px] bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] px-2.5 py-2 text-left">
                        <div className="text-[10.5px] font-medium text-[#161513] leading-tight">
                          <span className="font-mono text-[#9C7B4F] mr-1">{numLabel}</span>
                          {ann.label}
                        </div>
                        {ann.detail && (
                          <div className="text-[9.5px] text-[#6B655C] mt-0.5 leading-snug">
                            {ann.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

          {/* Inline 3x Macro Loupe Optical Lens */}
          {loupeActive && hoveringFrame && displaySrc && (
            <div
              style={{
                width: lensSize,
                height: lensSize,
                left: loupeCoords.x - lensSize / 2,
                top: loupeCoords.y - lensSize / 2,
                backgroundImage: `url("${displaySrc}")`,
                backgroundRepeat: "no-repeat",
                backgroundSize: `${loupeCoords.width * zoomFactor}px ${loupeCoords.height * zoomFactor}px`,
                backgroundPosition: `${-(loupeCoords.x * zoomFactor - lensSize / 2)}px ${-(
                  loupeCoords.y * zoomFactor -
                  lensSize / 2
                )}px`,
              }}
              className="pointer-events-none absolute z-30 rounded-full border-2 border-[#9C7B4F] overflow-hidden"
            >
              <div className="absolute inset-x-0 top-1/2 h-px bg-[#9C7B4F]/45" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-[#9C7B4F]/45" />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-[#9C7B4F]" />
              <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 bg-[#F8F5EE]/90 border border-[#D8D0C3] text-[8.5px] font-mono tracking-[0.18em] text-[#161513]">
                3.0×
              </span>
            </div>
          )}
        </div>

        {/* Grounded Soft Contact Shadow + Honed Travertine Monolith Plinth with 2cm Bronze Reveal */}
        <div className="relative mt-2 flex flex-col items-center w-full max-w-[420px]">
          <div className="w-[74%] h-3 bg-[#161513]/20 blur-md rounded-full -mb-1.5 z-10" />
          <div className="w-full h-11 bg-gradient-to-b from-[#ECE6DA] to-[#E2DACB] border border-[#D8D0C3] flex items-center justify-center px-4">
            <span className="text-[9.5px] font-mono uppercase tracking-[0.2em] text-[#6B655C] truncate">
              {subtitle || title}
            </span>
          </div>
          {/* Recessed 2cm Brushed-Bronze Base Reveal */}
          <div className="w-[92%] h-[5px] bg-[#9C7B4F]" />
        </div>
      </div>
    </div>
  );
}
