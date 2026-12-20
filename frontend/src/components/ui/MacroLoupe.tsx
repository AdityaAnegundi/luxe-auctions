import { useRef, useState } from "react";
import { Search } from "lucide-react";
import { audioEngine } from "../../lib/audioEngine";

interface MacroLoupeProps {
  src: string;
  alt: string;
  className?: string;
}

/**
 * Jeweler's 3x optical macro loupe overlay for studio lot photography.
 * Tracks cursor or touch position smoothly inside a champagne-gold circular lens.
 */
export function MacroLoupe({ src, alt, className = "" }: MacroLoupeProps) {
  const [active, setActive] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [coords, setCoords] = useState({ pctX: 50, pctY: 50, x: 0, y: 0, width: 600, height: 400 });
  const wrapRef = useRef<HTMLDivElement>(null);

  const updatePointer = (clientX: number, clientY: number) => {
    if (!wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    setCoords({
      pctX: (x / rect.width) * 100,
      pctY: (y / rect.height) * 100,
      x,
      y,
      width: rect.width,
      height: rect.height,
    });
  };

  const lensSize = 180;
  const zoomFactor = 3;

  return (
    <div
      ref={wrapRef}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onMouseMove={(e) => {
        if (active) updatePointer(e.clientX, e.clientY);
      }}
      onTouchStart={(e) => {
        if (active && e.touches[0]) {
          setHovering(true);
          updatePointer(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchMove={(e) => {
        if (active && e.touches[0]) {
          updatePointer(e.touches[0].clientX, e.touches[0].clientY);
        }
      }}
      onTouchEnd={() => setHovering(false)}
      className={`relative overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-obsidian select-none ${
        active && hovering ? "cursor-none" : ""
      }`}
    >
      <img src={src} alt={alt} className={className} draggable={false} />

      <button
        type="button"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.click();
          setActive((v) => {
            const next = !v;
            if (next && wrapRef.current && coords.x === 0 && coords.y === 0) {
              const rect = wrapRef.current.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                setCoords({
                  pctX: 50,
                  pctY: 50,
                  x: rect.width / 2,
                  y: rect.height / 2,
                  width: rect.width,
                  height: rect.height,
                });
              }
            }
            return next;
          });
        }}
        className={`absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-mono uppercase tracking-[0.14em] border transition-colors ${
          active
            ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)] shadow-lg"
            : "bg-black/55 backdrop-blur-md text-[#DFC89B] border-white/20 hover:border-[var(--accent-gold)]"
        }`}
        aria-pressed={active}
      >
        <Search className="w-3 h-3" />
        <span>{active ? "3× Loupe Active" : "3× Loupe"}</span>
      </button>

      {active && hovering && (
        <div
          style={{
            width: lensSize,
            height: lensSize,
            left: coords.x - lensSize / 2,
            top: coords.y - lensSize / 2,
            backgroundImage: `url("${src}")`,
            backgroundRepeat: "no-repeat",
            backgroundSize: `${coords.width * zoomFactor}px ${coords.height * zoomFactor}px`,
            backgroundPosition: `${-(coords.x * zoomFactor - lensSize / 2)}px ${-(
              coords.y * zoomFactor -
              lensSize / 2
            )}px`,
          }}
          className="pointer-events-none absolute z-30 rounded-full border-2 border-[#C6A76E] shadow-[0_14px_38px_rgba(0,0,0,0.65),inset_0_0_24px_rgba(0,0,0,0.35)] overflow-hidden"
        >
          {/* Delicate Jeweler's Crosshair Reticle */}
          <div className="absolute inset-x-0 top-1/2 h-px bg-[#DFC89B]/35" />
          <div className="absolute inset-y-0 left-1/2 w-px bg-[#DFC89B]/35" />
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-[#DFC89B]/75" />
          <span className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/70 text-[8.5px] font-mono tracking-[0.18em] text-[#DFC89B]">
            3.0×
          </span>
        </div>
      )}
    </div>
  );
}
