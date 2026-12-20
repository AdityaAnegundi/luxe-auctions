import { Box, Crosshair, Image as ImageIcon, Layers, RotateCw, ScanEye, Search } from "lucide-react";
import { audioEngine } from "../../lib/audioEngine";

interface VitrineHudProps {
  hasGlb?: boolean;
  xray: boolean;
  explode: boolean;
  autoRotate: boolean;
  loupeActive?: boolean;
  canAuthor?: boolean;
  authorMode?: boolean;
  onToggleOrbit: () => void;
  onToggleExplode: () => void;
  onToggleXray: () => void;
  onOpenLoupe: () => void;
  onToggleAuthor?: () => void;
  onOpenModelModal?: () => void;
}

export function VitrineHud({
  hasGlb = true,
  xray,
  explode,
  autoRotate,
  loupeActive = false,
  canAuthor = false,
  authorMode = false,
  onToggleOrbit,
  onToggleExplode,
  onToggleXray,
  onOpenLoupe,
  onToggleAuthor,
  onOpenModelModal,
}: VitrineHudProps) {
  const btnClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] transition-colors whitespace-nowrap ${
      active
        ? "bg-[#9C7B4F] text-[#F8F5EE]"
        : "text-[#161513] hover:bg-[#EAE3D6]/70"
    }`;

  return (
    <div className="bg-[#F8F5EE]/94 backdrop-blur-md border border-[#D8D0C3] px-1.5 py-1 flex items-center gap-0.5 flex-wrap justify-center">
      {hasGlb ? (
        <>
          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.click();
              onToggleOrbit();
            }}
            className={btnClass(!loupeActive)}
            aria-pressed={!loupeActive}
            title={loupeActive ? "Return to 3D orbit" : autoRotate ? "Pause 3D orbit rotation" : "Resume 3D orbit rotation"}
          >
            <RotateCw className="w-3 h-3" />
            <span>3D Orbit</span>
          </button>

          <span className="h-4 w-px bg-[#D8D0C3]" />

          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.modeToggle("explode", !explode);
              onToggleExplode();
            }}
            className={btnClass(explode)}
            title="Toggle exploded assembly view"
          >
            <Layers className="w-3 h-3" />
            <span>Explode</span>
          </button>

          <span className="h-4 w-px bg-[#D8D0C3]" />

          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.modeToggle("xray", !xray);
              onToggleXray();
            }}
            className={btnClass(xray)}
            title="Toggle translucent X-Ray inspection"
          >
            <ScanEye className="w-3 h-3" />
            <span>X-Ray</span>
          </button>

          <span className="h-4 w-px bg-[#D8D0C3]" />
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] text-[#6B655C]">
            <ImageIcon className="w-3 h-3 text-[#9C7B4F]" />
            <span>Studio Stage</span>
          </span>
          <span className="h-4 w-px bg-[#D8D0C3]" />
        </>
      )}

      <button
        type="button"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.click();
          onOpenLoupe();
        }}
        className={btnClass(loupeActive)}
        aria-pressed={loupeActive}
        title={
          hasGlb
            ? loupeActive
              ? "Return to interactive 3D Vitrine"
              : "Toggle hero stage to 2D 3× Optical Loupe"
            : "Toggle 3× Optical Loupe on stage"
        }
      >
        <Search className="w-3 h-3" />
        <span>3× Loupe</span>
      </button>

      {hasGlb && canAuthor && onToggleAuthor && (
        <>
          <span className="h-4 w-px bg-[#D8D0C3]" />
          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.click();
              onToggleAuthor();
            }}
            className={btnClass(authorMode)}
            title="Click 3D surface to author spatial pins"
          >
            <Crosshair className="w-3 h-3" />
            <span>Author Pins</span>
          </button>
        </>
      )}

      {canAuthor && onOpenModelModal && (
        <>
          <span className="h-4 w-px bg-[#D8D0C3]" />
          <button
            type="button"
            onClick={() => {
              audioEngine.unlock();
              audioEngine.click();
              onOpenModelModal();
            }}
            className={btnClass(false)}
            title={hasGlb ? "Replace or reset custom .GLB 3D mesh" : "Upload 3D .GLB model for interactive WebGL view"}
          >
            <Box className="w-3 h-3 text-[#9C7B4F]" />
            <span>{hasGlb ? "3D .GLB" : "Upload 3D .GLB"}</span>
          </button>
        </>
      )}
    </div>
  );
}
