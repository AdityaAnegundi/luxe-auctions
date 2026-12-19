import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Database, Gavel, MapPin, Shield, X } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { formatUsd } from "../lib/format";
import type { AdminOverview, AuditLogListResponse, LotAdmin } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { StatusPill } from "../components/catalog/StatusPill";
import { Modal } from "../components/ui/Modal";
import { DatabaseExplorer } from "../components/admin/DatabaseExplorer";
import { MiniMapPicker, type LotLocationValue } from "../components/map/MiniMapPicker";
import { audioEngine } from "../lib/audioEngine";

export function AdminPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get("tab");
  const initialTab: "lots" | "audit" | "db" =
    paramTab === "db" ? "db" : paramTab === "audit" ? "audit" : "lots";

  const [tab, setTab] = useState<"lots" | "audit" | "db">(initialTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [lots, setLots] = useState<LotAdmin[]>([]);
  const [audit, setAudit] = useState<AuditLogListResponse | null>(null);
  const [actionFilter, setActionFilter] = useState("");
  const [rejectTarget, setRejectTarget] = useState<LotAdmin | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [approveTarget, setApproveTarget] = useState<LotAdmin | null>(null);
  const [durationHours, setDurationHours] = useState("24");
  const [locTarget, setLocTarget] = useState<LotAdmin | null>(null);
  const [locValue, setLocValue] = useState<LotLocationValue | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);

  useEffect(() => {
    const t = searchParams.get("tab");
    if (t === "db" || t === "audit" || t === "lots") setTab(t);
  }, [searchParams]);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "admin") return;
    try {
      const [ov, lotList, auditData] = await Promise.all([
        apiRequest<AdminOverview>("/api/v1/admin/overview"),
        apiRequest<LotAdmin[]>("/api/v1/admin/lots"),
        apiRequest<AuditLogListResponse>(
          `/api/v1/admin/audit-logs?page_size=50${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ""}`,
        ),
      ]);
      setOverview(ov);
      setLots(lotList);
      setAudit(auditData);
    } catch {
      pushToast({ tone: "danger", title: "Failed to load admin console" });
    }
  }, [user, actionFilter, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApprove = async () => {
    if (!approveTarget) return;
    audioEngine.click();
    const now = new Date();
    const end = new Date(now.getTime() + Number(durationHours || 24) * 3600_000);
    try {
      await apiRequest(`/api/v1/admin/lots/${approveTarget.id}/approve`, {
        method: "POST",
        body: JSON.stringify({
          starts_at: now.toISOString(),
          ends_at: end.toISOString(),
          is_featured: false,
        }),
      });
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Lot Approved & Live", message: approveTarget.lot_number });
      setApproveTarget(null);
      loadData();
    } catch (err) {
      pushToast({ tone: "danger", title: "Approval failed", message: err instanceof ApiError ? err.message : undefined });
    }
  };

  const handleReject = async () => {
    if (!rejectTarget || !rejectReason.trim()) return;
    try {
      await apiRequest(`/api/v1/admin/lots/${rejectTarget.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ rejection_reason: rejectReason.trim() }),
      });
      pushToast({ tone: "neutral", title: "Lot Rejected", message: rejectTarget.lot_number });
      setRejectTarget(null);
      setRejectReason("");
      loadData();
    } catch {
      pushToast({ tone: "danger", title: "Reject failed" });
    }
  };

  const handleForceClose = async (lot: LotAdmin) => {
    audioEngine.click();
    try {
      await apiRequest(`/api/v1/admin/lots/${lot.id}/force-close`, { method: "POST" });
      audioEngine.gavelClose(false);
      pushToast({ tone: "gold", title: "Lot Closed", message: `${lot.lot_number} hammered closed.` });
      loadData();
    } catch {
      pushToast({ tone: "danger", title: "Could not close lot" });
    }
  };

  const handleSaveLocation = async () => {
    if (!locTarget || !locValue) return;
    setSavingLoc(true);
    try {
      await apiRequest(`/api/v1/admin/lots/${locTarget.id}/location`, {
        method: "PATCH",
        body: JSON.stringify(locValue),
      });
      audioEngine.bidChime(true);
      pushToast({
        tone: "gold",
        title: "Lot Pin Relocated",
        message: `${locTarget.lot_number} moved to ${locValue.vault_location} (${locValue.salon_wing}).`,
      });
      setLocTarget(null);
      setLocValue(null);
      loadData();
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Could not update location",
        message: err instanceof ApiError ? err.message : undefined,
      });
    } finally {
      setSavingLoc(false);
    }
  };

  if (!user || user.role !== "admin") {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <Shield className="w-8 h-8 text-[var(--accent-gold)] mx-auto" />
        <h1 className="font-serif text-4xl">House Director Console</h1>
        <p className="text-sm text-[var(--text-muted)]">Administrator privileges required.</p>
        <Link to="/login" className="inline-block px-6 py-3 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.16em] border border-[var(--accent-gold)]/50">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12 space-y-8 animate-editorial-in">
      <div className="pb-7 border-b border-[var(--border-subtle)] flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] mb-1.5">House Operations &amp; Compliance</div>
          <h1 className="font-serif text-5xl">Admin Console</h1>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setTab("lots");
              setSearchParams({ tab: "lots" });
            }}
            className={`px-4 py-2 rounded-full text-xs uppercase tracking-[0.14em] border ${
              tab === "lots"
                ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            Lots &amp; Queue ({overview?.pending_approvals ?? 0})
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setTab("audit");
              setSearchParams({ tab: "audit" });
            }}
            className={`px-4 py-2 rounded-full text-xs uppercase tracking-[0.14em] border ${
              tab === "audit"
                ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
            }`}
          >
            Audit Logs ({audit?.total ?? 0})
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setTab("db");
              setSearchParams({ tab: "db" });
            }}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs uppercase tracking-[0.14em] border ${
              tab === "db"
                ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                : "border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            Database Explorer
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Live Lots", value: String(overview.live_lots) },
            { label: "Pending Review", value: String(overview.pending_approvals) },
            { label: "Live Volume", value: formatUsd(overview.live_volume_cents) },
            { label: "Closed Volume", value: formatUsd(overview.closed_volume_cents) },
            { label: "Reserve Met", value: `${Math.round(overview.reserve_met_ratio * 100)}%` },
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5">
              <div className="editorial-label text-[var(--text-muted)]">{kpi.label}</div>
              <div className="font-mono text-2xl text-[var(--accent-gold-ink)] mt-1 tabular-nums">{kpi.value}</div>
            </div>
          ))}
        </div>
      )}

      {tab === "lots" && (
        <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
              <tr>
                <th className="py-3.5 px-4">Lot &amp; Vault Location</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4">Current / Bids</th>
                <th className="py-3.5 px-4">Reserve</th>
                <th className="py-3.5 px-4 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {lots.map((lot) => (
                <tr key={lot.id} className="hover:bg-[var(--bg-subtle)]">
                  <td className="py-3.5 px-4">
                    <div className="font-mono text-[10px] text-[var(--accent-gold-ink)]">{lot.lot_number}</div>
                    <Link to={`/lots/${lot.id}`} className="font-serif text-lg hover:text-[var(--accent-gold-ink)]">{lot.title}</Link>
                    <div className="inline-flex items-center gap-1 text-[10.5px] text-[var(--text-muted)] mt-0.5 ml-0 block">
                      <MapPin className="w-3 h-3 text-[var(--accent-gold)] inline mr-1" />
                      {lot.vault_location} · {lot.salon_wing}
                    </div>
                  </td>
                  <td className="py-3.5 px-4"><StatusPill status={lot.status} /></td>
                  <td className="py-3.5 px-4 font-mono tabular-nums">
                    {formatUsd(lot.current_price_cents || lot.starting_price_cents)}
                    <span className="text-[var(--text-muted)] ml-1.5">({lot.bid_count})</span>
                  </td>
                  <td className="py-3.5 px-4 font-mono tabular-nums">
                    {lot.reserve_price_cents ? formatUsd(lot.reserve_price_cents) : "No Reserve"}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.click();
                        setLocTarget(lot);
                        setLocValue({
                          vault_region: lot.vault_region,
                          vault_location: lot.vault_location,
                          salon_wing: lot.salon_wing,
                          map_x: lot.map_x,
                          map_y: lot.map_y,
                          floor_x: lot.floor_x,
                          floor_y: lot.floor_y,
                        });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10px] uppercase"
                    >
                      <MapPin className="w-3 h-3" /> Location
                    </button>
                    {lot.status === "pending_review" && (
                      <>
                        <button
                          type="button"
                          onClick={() => setApproveTarget(lot)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)]/50 text-[10.5px] uppercase"
                        >
                          <Check className="w-3 h-3" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectTarget(lot)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10.5px] uppercase"
                        >
                          <X className="w-3 h-3" /> Reject
                        </button>
                      </>
                    )}
                    {lot.status === "live" && (
                      <button
                        type="button"
                        onClick={() => handleForceClose(lot)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10.5px] uppercase"
                      >
                        <Gavel className="w-3 h-3" /> Force Close
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-4">
          <input
            type="text"
            placeholder="Filter by action (e.g., bid.placed, lot.location_updated, lot.closed)…"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-full max-w-md px-4 py-2 rounded-full editorial-input text-xs font-mono"
          />
          <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-[11px]">
                {audit?.items.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-subtle)]">
                    <td className="py-2.5 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--accent-gold-ink)]">{log.action}</td>
                    <td className="py-2.5 px-4">{log.actor_handle || "SYSTEM"}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)]">{log.entity_type}:{log.entity_id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4 text-[var(--text-secondary)] max-w-xs truncate">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "db" && (
        <DatabaseExplorer onDataReset={() => loadData()} />
      )}

      {/* Relocate Lot Modal */}
      <Modal
        open={Boolean(locTarget && locValue)}
        onClose={() => {
          setLocTarget(null);
          setLocValue(null);
        }}
        title={`Place Lot Pin · ${locTarget?.lot_number || ""}`}
        subtitle={locTarget?.title}
        wide
      >
        {locValue && (
          <div className="space-y-4">
            <MiniMapPicker value={locValue} onChange={setLocValue} title="Admin Map Placement (Syncs Live to All Viewers)" />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setLocTarget(null);
                  setLocValue(null);
                }}
                className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs uppercase"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingLoc}
                onClick={handleSaveLocation}
                className="px-5 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55 disabled:opacity-50"
              >
                {savingLoc ? "Updating…" : "Save & Broadcast Location"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(approveTarget)}
        onClose={() => setApproveTarget(null)}
        title={`Approve ${approveTarget?.lot_number || ""}`}
        subtitle="Schedule auction immediately as Live"
      >
        <div className="space-y-4">
          <label className="editorial-label text-[var(--text-muted)] block">Auction Duration (hours)</label>
          <input
            type="number"
            min={1}
            max={720}
            value={durationHours}
            onChange={(e) => setDurationHours(e.target.value)}
            className="w-full px-4 py-2.5 rounded-sm editorial-input font-mono text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setApproveTarget(null)} className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs uppercase">
              Cancel
            </button>
            <button type="button" onClick={handleApprove} className="px-5 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase border border-[var(--accent-gold)]/50">
              Approve &amp; Go Live
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.lot_number || ""}`}
        subtitle="Provide revision guidance to the consignor"
      >
        <div className="space-y-4">
          <textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for requesting revision…"
            className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs uppercase">
              Cancel
            </button>
            <button type="button" onClick={handleReject} className="px-5 py-2 rounded-full bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-border)] text-xs uppercase">
              Confirm Rejection
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
