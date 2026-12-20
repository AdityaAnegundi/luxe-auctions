import { useState } from "react";
import { Box, RotateCcw, UploadCloud } from "lucide-react";
import { ApiError, apiRequest } from "../../lib/api";
import { audioEngine } from "../../lib/audioEngine";
import { useToast } from "../../context/ToastContext";
import type { LotDetail } from "../../lib/types";

interface ModelUploadPanelProps {
  lotId: string;
  lotNumber: string;
  modelUrl: string | null;
  onUpdated: (nextModelUrl: string | null) => void;
}

export function ModelUploadPanel({
  lotId,
  lotNumber,
  modelUrl,
  onUpdated,
}: ModelUploadPanelProps) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".glb")) {
      pushToast({ tone: "danger", title: "Invalid Format", message: "Please select a binary .glb (glTF 2.0) asset." });
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      pushToast({ tone: "danger", title: "File Too Large", message: "Maximum .glb upload size is 20 MB." });
      return;
    }
    audioEngine.unlock();
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const updated = await apiRequest<LotDetail>(`/api/v1/lots/${lotId}/model`, {
        method: "POST",
        body: fd,
      });
      audioEngine.bidChime(true);
      onUpdated(updated.model_url || null);
      pushToast({
        tone: "gold",
        title: "3D .GLB Attached",
        message: `${lotNumber} Glass Vitrine updated with custom glTF mesh.`,
      });
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Upload Rejected",
        message: err instanceof ApiError ? err.message : "Could not upload .glb model",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    audioEngine.unlock();
    setBusy(true);
    try {
      const updated = await apiRequest<LotDetail>(`/api/v1/lots/${lotId}/model`, {
        method: "DELETE",
      });
      audioEngine.click();
      onUpdated(updated.model_url || null);
      pushToast({
        tone: "neutral",
        title: "Procedural Sculpture Restored",
        message: `${lotNumber} reverted to built-in WebGL geometry.`,
      });
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Reset Failed",
        message: err instanceof ApiError ? err.message : "Could not reset 3D model",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 flex items-start gap-3">
        <Box className="w-5 h-5 text-[var(--accent-gold)] shrink-0 mt-0.5" />
        <div className="text-xs space-y-1">
          <div className="font-mono uppercase tracking-wider text-[var(--accent-gold-ink)]">
            {modelUrl ? "Custom .GLB Active" : "Built-In Procedural Vitrine Sculpture"}
          </div>
          <div className="text-[var(--text-secondary)]">
            {modelUrl
              ? `Serving asset ${modelUrl}. Bounding box auto-scales cleanly onto the plinth with X-Ray & Explode enabled.`
              : "Upload a validated glTF 2.0 binary (.glb, max 20 MB) to showcase a scanned or studio-modeled 3D asset inside this lot's Vitrine."}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] border border-[var(--accent-gold)]/60 text-xs font-mono uppercase tracking-[0.14em] cursor-pointer">
          <UploadCloud className="w-4 h-4 text-[#DFC89B]" />
          <span>{busy ? "Validating glTF v2…" : "Upload .GLB Asset"}</span>
          <input
            type="file"
            accept=".glb,model/gltf-binary"
            disabled={busy}
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0] || null;
              e.target.value = "";
              handleFileChange(picked);
            }}
          />
        </label>

        {modelUrl && (
          <button
            type="button"
            disabled={busy}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-xs font-mono uppercase tracking-wider text-[var(--text-secondary)] disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Revert to Procedural
          </button>
        )}
      </div>
    </div>
  );
}
