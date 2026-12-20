import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Box, MapPin, Plus, UploadCloud } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { formatUsd, parseDollarsToCents } from "../lib/format";
import { defaultWingForCategory, SALON_WINGS } from "../lib/locations";
import type { ConsignorSummary, LotAdmin, LotCategory } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { StatusPill } from "../components/catalog/StatusPill";
import { Modal } from "../components/ui/Modal";
import { MiniMapPicker, type LotLocationValue } from "../components/map/MiniMapPicker";
import { ModelUploadPanel } from "../components/vitrine/ModelUploadModal";
import { PrivateTreatyDesk } from "../components/treaty/PrivateTreatyDesk";
import { audioEngine } from "../lib/audioEngine";

function makeDefaultLocation(category: LotCategory): LotLocationValue {
  const wingId = defaultWingForCategory(category);
  const wing = SALON_WINGS.find((w) => w.id === wingId) || SALON_WINGS[0];
  return {
    vault_region: "Europe",
    vault_location: "Geneva Rue du Rhône Vault",
    salon_wing: wing.id,
    map_x: 49.6,
    map_y: 22.2,
    floor_x: wing.defaultFloorX,
    floor_y: wing.defaultFloorY,
  };
}

export function ConsignorPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();

  const [summary, setSummary] = useState<ConsignorSummary | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [maker, setMaker] = useState("");
  const [yearLabel, setYearLabel] = useState("");
  const [category, setCategory] = useState<LotCategory>("watches");
  const [description, setDescription] = useState("");
  const [conditionGrade, setConditionGrade] = useState("Mint / Box & Papers");
  const [authenticityCert, setAuthenticityCert] = useState("");
  const [estimateLow, setEstimateLow] = useState("25000");
  const [estimateHigh, setEstimateHigh] = useState("35000");
  const [startingPrice, setStartingPrice] = useState("20000");
  const [reservePrice, setReservePrice] = useState("24000");
  const [imageUrl, setImageUrl] = useState("");
  const [provYear, setProvYear] = useState("2020");
  const [provTitle, setProvTitle] = useState("Private European Collection");
  const [locationValue, setLocationValue] = useState<LotLocationValue>(() => makeDefaultLocation("watches"));

  // Location & 3D .GLB modals for existing consignments
  const [editTarget, setEditTarget] = useState<LotAdmin | null>(null);
  const [editLoc, setEditLoc] = useState<LotLocationValue | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);
  const [modelTarget, setModelTarget] = useState<LotAdmin | null>(null);

  const loadLots = useCallback(async () => {
    if (!user || (user.role !== "consignor" && user.role !== "admin")) return;
    try {
      const data = await apiRequest<ConsignorSummary>("/api/v1/consignor/lots");
      setSummary(data);
    } catch {
      pushToast({ tone: "danger", title: "Failed to load consigned lots" });
    }
  }, [user, pushToast]);

  useEffect(() => {
    loadLots();
  }, [loadLots]);

  const handleCategoryChange = (next: LotCategory) => {
    setCategory(next);
    const wingId = defaultWingForCategory(next);
    const wing = SALON_WINGS.find((w) => w.id === wingId);
    if (wing) {
      setLocationValue((prev) => ({
        ...prev,
        salon_wing: wing.id,
        floor_x: wing.defaultFloorX,
        floor_y: wing.defaultFloorY,
      }));
    }
  };

  const handleUpload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await apiRequest<{ url: string }>("/api/v1/consignor/uploads", {
        method: "POST",
        body: fd,
      });
      setImageUrl(res.url);
      pushToast({ tone: "gold", title: "Studio image uploaded" });
    } catch (err) {
      pushToast({ tone: "danger", title: "Upload failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.unlock();
    const low = parseDollarsToCents(estimateLow);
    const high = parseDollarsToCents(estimateHigh);
    const start = parseDollarsToCents(startingPrice);
    const resv = reservePrice.trim() ? parseDollarsToCents(reservePrice) : null;
    if (!low || !high || !start) {
      pushToast({ tone: "danger", title: "Enter valid monetary values" });
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest("/api/v1/consignor/lots", {
        method: "POST",
        body: JSON.stringify({
          title,
          subtitle,
          maker,
          year_label: yearLabel,
          category,
          description,
          condition_grade: conditionGrade,
          authenticity_cert: authenticityCert,
          estimate_low_cents: low,
          estimate_high_cents: high,
          starting_price_cents: start,
          reserve_price_cents: resv,
          vault_region: locationValue.vault_region,
          vault_location: locationValue.vault_location,
          salon_wing: locationValue.salon_wing,
          map_x: locationValue.map_x,
          map_y: locationValue.map_y,
          floor_x: locationValue.floor_x,
          floor_y: locationValue.floor_y,
          model_variant:
            category === "cars"
              ? "grand_tourer_v12"
              : category === "jewelry"
                ? "solitaire_diamond"
                : category === "art"
                  ? "framed_canvas_crimson"
                  : "chronograph_platinum",
          images: imageUrl ? [{ url: imageUrl, alt_text: title, is_primary: true }] : [],
          provenance_events: provTitle ? [{ year_label: provYear, title: provTitle, location: "Geneva" }] : [],
          submit_immediately: true,
        }),
      });
      audioEngine.bidChime(true);
      pushToast({
        tone: "gold",
        title: "Lot Submitted for Review",
        message: "Location coordinates saved. The House Director will schedule your auction window.",
      });
      setShowForm(false);
      setTitle("");
      setSubtitle("");
      setMaker("");
      setDescription("");
      setImageUrl("");
      setLocationValue(makeDefaultLocation("watches"));
      loadLots();
    } catch (err) {
      pushToast({ tone: "danger", title: "Submission failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveLocation = async () => {
    if (!editTarget || !editLoc) return;
    setSavingLoc(true);
    try {
      await apiRequest(`/api/v1/consignor/lots/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify(editLoc),
      });
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Location Updated", message: `${editTarget.lot_number} pin saved.` });
      setEditTarget(null);
      setEditLoc(null);
      loadLots();
    } catch (err) {
      pushToast({ tone: "danger", title: "Could not update location", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setSavingLoc(false);
    }
  };

  if (!user || (user.role !== "consignor" && user.role !== "admin")) {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <h1 className="font-serif text-4xl">Consignor Studio</h1>
        <p className="text-sm text-[var(--text-muted)]">Consignor or Admin access required.</p>
        <Link to="/login" className="inline-block px-6 py-3 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.16em] border border-[var(--accent-gold)]/50">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12 space-y-8 animate-editorial-in">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-7 border-b border-[var(--border-subtle)]">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] mb-1.5">Estate Consignment Portal</div>
          <h1 className="font-serif text-5xl">Consignor Studio</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            audioEngine.click();
            setShowForm((v) => !v);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-xs uppercase tracking-[0.15em] border border-[var(--accent-gold)]/50 transition-colors"
        >
          <Plus className="w-4 h-4" />
          {showForm ? "Close Form" : "Submit New Lot"}
        </button>
      </div>

      {/* KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: "Total Lots", value: String(summary.total_lots) },
            { label: "Live Now", value: String(summary.live_count) },
            { label: "Pending Review", value: String(summary.pending_count) },
            { label: "Gross Hammer Sold", value: formatUsd(summary.gross_hammer_cents) },
          ].map((k) => (
            <div key={k.label} className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5">
              <div className="editorial-label text-[var(--text-muted)]">{k.label}</div>
              <div className="font-mono text-2xl text-[var(--text-primary)] mt-1 tabular-nums">{k.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Submission Form with Colewest-style Live Mini-Map Placement */}
      {showForm && (
        <form onSubmit={handleSubmit} className="rounded-sm bg-[var(--bg-elevated)] p-6 md:p-8 border border-[var(--border-gold)] space-y-5 shadow-gallery">
          <h2 className="font-serif text-3xl">Submit Consignment Dossier</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input required placeholder="Lot Title (e.g., Rolex Daytona 6263)" value={title} onChange={(e) => setTitle(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
            <input placeholder="Editorial Subtitle" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
            <input required placeholder="Maker / Artist" value={maker} onChange={(e) => setMaker(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
            <div className="grid grid-cols-2 gap-3">
              <input placeholder="Year (e.g., 1974)" value={yearLabel} onChange={(e) => setYearLabel(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
              <select value={category} onChange={(e) => handleCategoryChange(e.target.value as LotCategory)} className="px-4 py-2.5 rounded-sm editorial-input text-sm">
                <option value="watches">Fine Watches</option>
                <option value="cars">Collector Cars</option>
                <option value="art">Rare Art</option>
                <option value="jewelry">Heritage Jewelry</option>
              </select>
            </div>
            <input placeholder="Condition Grade" value={conditionGrade} onChange={(e) => setConditionGrade(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
            <input placeholder="Authenticity Certificate ID" value={authenticityCert} onChange={(e) => setAuthenticityCert(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm font-mono" />
          </div>

          <textarea required minLength={10} rows={3} placeholder="Catalogue essay & craftsmanship description…" value={description} onChange={(e) => setDescription(e.target.value)} className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm" />

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="editorial-label text-[var(--text-muted)] block mb-1">Estimate Low ($)</label>
              <input required type="number" value={estimateLow} onChange={(e) => setEstimateLow(e.target.value)} className="w-full px-3 py-2 rounded-sm editorial-input font-mono text-sm" />
            </div>
            <div>
              <label className="editorial-label text-[var(--text-muted)] block mb-1">Estimate High ($)</label>
              <input required type="number" value={estimateHigh} onChange={(e) => setEstimateHigh(e.target.value)} className="w-full px-3 py-2 rounded-sm editorial-input font-mono text-sm" />
            </div>
            <div>
              <label className="editorial-label text-[var(--text-muted)] block mb-1">Starting Bid ($)</label>
              <input required type="number" value={startingPrice} onChange={(e) => setStartingPrice(e.target.value)} className="w-full px-3 py-2 rounded-sm editorial-input font-mono text-sm" />
            </div>
            <div>
              <label className="editorial-label text-[var(--text-muted)] block mb-1">Reserve ($ opt.)</label>
              <input type="number" value={reservePrice} onChange={(e) => setReservePrice(e.target.value)} className="w-full px-3 py-2 rounded-sm editorial-input font-mono text-sm" />
            </div>
          </div>

          {/* Interactive Mini-Map Location Picker */}
          <MiniMapPicker value={locationValue} onChange={setLocationValue} title="Vault & Architectural Floorplan Placement" />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <input placeholder="Provenance Year" value={provYear} onChange={(e) => setProvYear(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm font-mono" />
            <input placeholder="Provenance Milestone" value={provTitle} onChange={(e) => setProvTitle(e.target.value)} className="px-4 py-2.5 rounded-sm editorial-input text-sm" />
            <label className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm border border-dashed border-[var(--border-gold)] cursor-pointer hover:bg-[var(--bg-subtle)] text-xs text-[var(--accent-gold-ink)]">
              <UploadCloud className="w-4 h-4" />
              <span>{uploading ? "Uploading…" : imageUrl ? "Image Attached" : "Upload Studio Photo"}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleUpload(e.target.files[0])}
              />
            </label>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-5 py-2.5 rounded-full border border-[var(--border-subtle)] text-xs uppercase tracking-wider">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-6 py-2.5 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.15em] border border-[var(--accent-gold)]/55">
              {submitting ? "Submitting…" : "Submit for Approval"}
            </button>
          </div>
        </form>
      )}

      {/* Consigned Lots Table */}
      <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)]">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
            <tr>
              <th className="py-3.5 px-4">Lot &amp; Location</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4">Starting / Current</th>
              <th className="py-3.5 px-4">Reserve</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {summary?.lots.map((lot) => {
              const canEditLoc =
                user.role === "admin" ||
                lot.status === "draft" ||
                lot.status === "pending_review" ||
                lot.status === "rejected";
              return (
                <tr key={lot.id} className="hover:bg-[var(--bg-subtle)]">
                  <td className="py-3.5 px-4">
                    <div className="font-mono text-[10.5px] text-[var(--accent-gold-ink)]">{lot.lot_number}</div>
                    <div className="font-serif text-lg text-[var(--text-primary)]">{lot.title}</div>
                    <div className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted)] mt-0.5">
                      <MapPin className="w-3 h-3 text-[var(--accent-gold)]" />
                      {lot.vault_location} · {lot.salon_wing}
                    </div>
                    {lot.rejection_reason && (
                      <div className="text-[11px] text-[var(--danger-text)] mt-0.5">Note: {lot.rejection_reason}</div>
                    )}
                  </td>
                  <td className="py-3.5 px-4"><StatusPill status={lot.status} /></td>
                  <td className="py-3.5 px-4 font-mono tabular-nums">
                    {formatUsd(lot.current_price_cents || lot.starting_price_cents)}
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-[var(--text-muted)]">
                    {lot.reserve_price_cents ? formatUsd(lot.reserve_price_cents) : "No Reserve"}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-3 whitespace-nowrap">
                    {canEditLoc && (
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.click();
                          setEditTarget(lot);
                          setEditLoc({
                            vault_region: lot.vault_region,
                            vault_location: lot.vault_location,
                            salon_wing: lot.salon_wing,
                            map_x: lot.map_x,
                            map_y: lot.map_y,
                            floor_x: lot.floor_x,
                            floor_y: lot.floor_y,
                          });
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] uppercase tracking-wider text-[10px]"
                      >
                        <MapPin className="w-3 h-3" /> Location
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.click();
                        setModelTarget(lot);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)] uppercase tracking-wider text-[10px]"
                    >
                      <Box className="w-3 h-3 text-[var(--accent-gold)]" />{" "}
                      {lot.model_url ? "3D .GLB ✓" : "3D Model"}
                    </button>
                    <Link to={`/lots/${lot.id}`} className="text-[var(--accent-gold-ink)] hover:underline uppercase tracking-wider text-[10.5px]">
                      Inspect
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Private Treaty Offers on Passed Lots */}
      <div className="space-y-4 pt-4 border-t border-[var(--border-subtle)]">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)]">Post-Sale Negotiation</div>
          <h2 className="font-serif text-3xl text-[var(--text-primary)] mt-1">
            Private Treaty Desk
          </h2>
        </div>
        <PrivateTreatyDesk onSettled={loadLots} />
      </div>

      {/* Edit Lot Location Modal */}
      <Modal
        open={Boolean(editTarget && editLoc)}
        onClose={() => {
          setEditTarget(null);
          setEditLoc(null);
        }}
        title={`Edit Location · ${editTarget?.lot_number || ""}`}
        subtitle={editTarget?.title}
        wide
      >
        {editLoc && (
          <div className="space-y-4">
            <MiniMapPicker value={editLoc} onChange={setEditLoc} />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setEditTarget(null);
                  setEditLoc(null);
                }}
                className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs uppercase tracking-wider"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingLoc}
                onClick={handleSaveLocation}
                className="px-5 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55 disabled:opacity-50"
              >
                {savingLoc ? "Saving…" : "Save Pin Location"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(modelTarget)}
        onClose={() => setModelTarget(null)}
        title={`3D Vitrine Asset · ${modelTarget?.lot_number || ""}`}
        subtitle={modelTarget?.title}
      >
        {modelTarget && (
          <ModelUploadPanel
            lotId={modelTarget.id}
            lotNumber={modelTarget.lot_number}
            modelUrl={modelTarget.model_url}
            onUpdated={() => {
              setModelTarget(null);
              loadLots();
            }}
          />
        )}
      </Modal>
    </div>
  );
}
