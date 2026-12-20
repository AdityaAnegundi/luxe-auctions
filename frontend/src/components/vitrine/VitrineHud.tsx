import {
  Crosshair,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ScanEye,
  Tag,
  Volume2,
  VolumeX,
} from "lucide-react";
import { audioEngine } from "../../lib/audioEngine";
import { useAudio } from "../../context/AudioContext";

interface VitrineHudProps {
  xray: boolean;
  explode: boolean;
  labels: boolean;
  autoRotate: boolean;
  canAuthor?: boolean;
  authorMode?: boolean;
  onToggleXray: () => void;
  onToggleExplode: () => void;
  onToggleLabels: () => void;
  onToggleAutoRotate: () => void;
  onResetCamera: () => void;
  onToggleAuthor?: () => void;
}

export function VitrineHud({
  xray,
  explode,
  labels,
  autoRotate,
  canAuthor = false,
  authorMode = false,
  onToggleXray,
  onToggleExplode,
  onToggleLabels,
  onToggleAutoRotate,
  onResetCamera,
  onToggleAuthor,
}: VitrineHudProps) {
  const { muted, toggleMute } = useAudio();

  const btnClass = (active: boolean) =>
    `flex items-center gap-1.5 px-3 py-2 rounded-full text-[11px] font-medium tracking-wider uppercase transition-all whitespace-nowrap ${
      active
        ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)]/70 shadow-lg"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-transparent"
    }`;

  return (
    <div className="glass-hud rounded-full px-2 py-1.5 flex items-center gap-1 flex-wrap justify-center">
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
        <ScanEye className="w-3.5 h-3.5" />
        <span>X-Ray</span>
      </button>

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
        <Layers className="w-3.5 h-3.5" />
        <span>Explode</span>
      </button>

      <button
        type="button"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.modeToggle("labels", !labels);
          onToggleLabels();
        }}
        className={btnClass(labels)}
        title="Toggle 3D spatial callout pins"
      >
        <Tag className="w-3.5 h-3.5" />
        <span>Labels</span>
      </button>

      {canAuthor && onToggleAuthor && (
        <button
          type="button"
          onClick={() => {
            audioEngine.unlock();
            audioEngine.click();
            onToggleAuthor();
          }}
          className={btnClass(authorMode)}
          title="Click 3D mesh surface to place callout pins"
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Author Pins</span>
        </button>
      )}

      <span className="h-4 w-px bg-[var(--border-subtle)] mx-1 hidden sm:block" />

      <button
        type="button"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.click();
          onToggleAutoRotate();
        }}
        className={btnClass(false)}
        title={autoRotate ? "Pause turntable rotation" : "Resume turntable rotation"}
      >
        {autoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        <span className="hidden md:inline">{autoRotate ? "Pause" : "Rotate"}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.click();
          onResetCamera();
        }}
        className={btnClass(false)}
        title="Reset camera angle"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Reset</span>
      </button>

      <button
        type="button"
        onClick={toggleMute}
        className={btnClass(!muted)}
        title={muted ? "Unmute saleroom audio" : "Mute saleroom audio"}
      >
        {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
}
