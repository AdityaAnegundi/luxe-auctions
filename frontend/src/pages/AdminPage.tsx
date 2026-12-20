import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Activity,
  Box,
  Check,
  CheckCircle2,
  Database,
  Flag,
  Gavel,
  MapPin,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Webhook,
  X,
} from "lucide-react";
import { apiRequest, ApiError, buildApiUrl } from "../lib/api";
import { FULFILLMENT_STAGES, formatUsd } from "../lib/format";
import type {
  AdminOverview,
  AuditLogListResponse,
  AuditVerifyResult,
  CreditRequestItem,
  EscrowInvoice,
  LotAdmin,
  RiskAlert,
  TelemetrySnapshot,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { StatusPill } from "../components/catalog/StatusPill";
import { Modal } from "../components/ui/Modal";
import { DatabaseExplorer } from "../components/admin/DatabaseExplorer";
import { WebhooksPanel } from "../components/admin/WebhooksPanel";
import { PrivateTreatyDesk } from "../components/treaty/PrivateTreatyDesk";
import { ModelUploadPanel } from "../components/vitrine/ModelUploadModal";
import { MfaSecurityCard } from "../components/security/MfaSecurityCard";
import { MiniMapPicker, type LotLocationValue } from "../components/map/MiniMapPicker";
import { audioEngine } from "../lib/audioEngine";

type AdminTab = "lots" | "risk" | "fulfillment" | "webhooks" | "telemetry" | "audit" | "db";

export function AdminPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramTab = searchParams.get("tab") as AdminTab | null;
  const initialTab: AdminTab =
    paramTab && ["lots", "risk", "fulfillment", "webhooks", "telemetry", "audit", "db"].includes(paramTab)
      ? paramTab
      : "lots";

  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [lots, setLots] = useState<LotAdmin[]>([]);
  const [audit, setAudit] = useState<AuditLogListResponse | null>(null);
  const [riskAlerts, setRiskAlerts] = useState<RiskAlert[]>([]);
  const [invoices, setInvoices] = useState<EscrowInvoice[]>([]);
  const [creditRequests, setCreditRequests] = useState<CreditRequestItem[]>([]);
  const [telemetryData, setTelemetryData] = useState<TelemetrySnapshot | null>(null);
  const [actionFilter, setActionFilter] = useState("");
  const [rejectTarget, setRejectTarget] = useState<LotAdmin | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [approveTarget, setApproveTarget] = useState<LotAdmin | null>(null);
  const [durationHours, setDurationHours] = useState("24");
  const [locTarget, setLocTarget] = useState<LotAdmin | null>(null);
  const [locValue, setLocValue] = useState<LotLocationValue | null>(null);
  const [savingLoc, setSavingLoc] = useState(false);
  const [verifyResult, setVerifyResult] = useState<AuditVerifyResult | null>(null);
  const [verifyingAudit, setVerifyingAudit] = useState(false);
  const [modelTarget, setModelTarget] = useState<LotAdmin | null>(null);

  useEffect(() => {
    const t = searchParams.get("tab") as AdminTab | null;
    if (t && ["lots", "risk", "fulfillment", "webhooks", "telemetry", "audit", "db"].includes(t)) {
      setTab(t);
    }
  }, [searchParams]);

  const loadData = useCallback(async () => {
    if (!user || user.role !== "admin") return;
    try {
      const [ov, lotList, auditData, alerts, invs, credits, tel] = await Promise.all([
        apiRequest<AdminOverview>("/api/v1/admin/overview"),
        apiRequest<LotAdmin[]>("/api/v1/admin/lots"),
        apiRequest<AuditLogListResponse>(
          `/api/v1/admin/audit-logs?page_size=50${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ""}`,
        ),
        apiRequest<RiskAlert[]>("/api/v1/admin/risk-alerts"),
        apiRequest<EscrowInvoice[]>("/api/v1/admin/invoices"),
        apiRequest<CreditRequestItem[]>("/api/v1/admin/credit-requests"),
        apiRequest<TelemetrySnapshot>("/api/v1/admin/telemetry"),
      ]);
      setOverview(ov);
      setLots(lotList);
      setAudit(auditData);
      setRiskAlerts(alerts);
      setInvoices(invs);
      setCreditRequests(credits);
      setTelemetryData(tel);
    } catch {
      pushToast({ tone: "danger", title: "Failed to load admin console" });
    }
  }, [user, actionFilter, pushToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Live poll telemetry while Telemetry tab is active
  useEffect(() => {
    if (tab !== "telemetry" || !user || user.role !== "admin") return;
    const id = window.setInterval(() => {
      apiRequest<TelemetrySnapshot>("/api/v1/admin/telemetry")
        .then(setTelemetryData)
        .catch(() => {});
    }, 3000);
    return () => window.clearInterval(id);
  }, [tab, user]);

  const switchTab = (next: AdminTab) => {
    audioEngine.click();
    setTab(next);
    setSearchParams({ tab: next });
  };

  const handleApprove = async () => {
    if (!approveTarget) return;
    audioEngine.click();
    const now = new Date();
    const end = new Date(now.getTime() + Number(durationHours || 24) * 3600_000);
    try {
      await apiRequest(`/api/v1/admin/lots/${approveTarget.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ starts_at: now.toISOString(), ends_at: end.toISOString(), is_featured: false }),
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
      pushToast({ tone: "gold", title: "Lot Closed & Certificate Sealed", message: lot.lot_number });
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
        message: `${locTarget.lot_number} moved to ${locValue.vault_location}.`,
      });
      setLocTarget(null);
      setLocValue(null);
      loadData();
    } catch (err) {
      pushToast({ tone: "danger", title: "Could not update location", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setSavingLoc(false);
    }
  };

  const handleReviewRisk = async (alertId: string, action: "approve" | "flag") => {
    audioEngine.click();
    try {
      const updated = await apiRequest<RiskAlert>(`/api/v1/admin/risk-alerts/${alertId}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      setRiskAlerts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      pushToast({ tone: action === "approve" ? "gold" : "danger", title: `Alert ${updated.status}` });
    } catch {
      pushToast({ tone: "danger", title: "Review failed" });
    }
  };

  const handleUpdateFulfillment = async (invoiceId: string, stage: string) => {
    audioEngine.click();
    try {
      const updated = await apiRequest<EscrowInvoice>(`/api/v1/admin/invoices/${invoiceId}/fulfillment`, {
        method: "PATCH",
        body: JSON.stringify({ fulfillment_stage: stage }),
      });
      setInvoices((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      pushToast({ tone: "gold", title: "Fulfillment Updated", message: `${updated.invoice_number} → ${stage}` });
    } catch {
      pushToast({ tone: "danger", title: "Fulfillment update failed" });
    }
  };

  const handleReviewCredit = async (userId: string, action: "approve" | "decline") => {
    audioEngine.click();
    try {
      await apiRequest(`/api/v1/admin/credit-requests/${userId}/review`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      pushToast({ tone: "gold", title: `Credit request ${action}d` });
      loadData();
    } catch {
      pushToast({ tone: "danger", title: "Credit review failed" });
    }
  };

  const handleVerifyAuditChain = async () => {
    audioEngine.unlock();
    audioEngine.click();
    setVerifyingAudit(true);
    try {
      const res = await apiRequest<AuditVerifyResult>("/api/admin/audit/verify");
      setVerifyResult(res);
      pushToast({
        tone: res.valid ? "gold" : "danger",
        title: res.valid ? "SHA-256 Hash-Chain Verified" : "Audit Tampering Detected",
        message: res.valid
          ? `${res.total_checked} entries verified cleanly.`
          : `Integrity break starting at entry ${res.first_broken_id}`,
      });
    } catch {
      pushToast({ tone: "danger", title: "Verification failed" });
    } finally {
      setVerifyingAudit(false);
    }
  };

  if (!user || user.role !== "admin") {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <Shield className="w-8 h-8 text-[var(--accent-gold)] mx-auto" />
        <h1 className="font-serif text-4xl">House Director Console</h1>
        <p className="text-sm text-[var(--text-muted)]">Administrator privileges required.</p>
        <Link
          to="/login"
          className="inline-block px-6 py-3 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.16em] border border-[var(--accent-gold)]/50"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const openRiskCount = riskAlerts.filter((a) => a.status === "open").length;

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12 space-y-8 animate-editorial-in">
      <div className="pb-7 border-b border-[var(--border-subtle)] flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] mb-1.5">House Operations, Risk &amp; Observability</div>
          <h1 className="font-serif text-5xl">Admin Console</h1>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {([
            { id: "lots", label: `Lots (${overview?.pending_approvals ?? 0})`, icon: Gavel },
            { id: "risk", label: `Compliance & Risk (${openRiskCount})`, icon: ShieldAlert },
            { id: "fulfillment", label: `Fulfillment & Credit (${creditRequests.length})`, icon: Truck },
            { id: "webhooks", label: "Webhooks", icon: Webhook },
            { id: "telemetry", label: "Telemetry", icon: Activity },
            { id: "audit", label: `Audit (${audit?.total ?? 0})`, icon: Shield },
            { id: "db", label: "Database Explorer", icon: Database },
          ] as const).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[10.5px] uppercase tracking-[0.13em] border transition-colors ${
                  active
                    ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: "Live Lots", value: String(overview.live_lots) },
            { label: "Open Risk Alerts", value: String(openRiskCount) },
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
                    <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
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
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.click();
                        setModelTarget(lot);
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)] text-[10px] uppercase"
                    >
                      <Box className="w-3 h-3 text-[var(--accent-gold)]" />{" "}
                      {lot.model_url ? ".GLB ✓" : "3D"}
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

      {tab === "risk" && (
        <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)]">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
              <tr>
                <th className="py-3.5 px-4">Rule &amp; Summary</th>
                <th className="py-3.5 px-4">Lot / Paddle</th>
                <th className="py-3.5 px-4">Score</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {riskAlerts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[var(--text-muted)]">
                    No shill-risk or anomaly alerts recorded.
                  </td>
                </tr>
              ) : (
                riskAlerts.map((a) => (
                  <tr key={a.id} className="hover:bg-[var(--bg-subtle)]">
                    <td className="py-3 px-4">
                      <div className="font-mono text-[10px] uppercase text-[var(--accent-gold-ink)]">{a.rule_code}</div>
                      <div className="text-[var(--text-primary)] font-medium mt-0.5">{a.summary}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <div>{a.lot_number || a.lot_id.slice(0, 8)}</div>
                      <div className="text-[var(--text-muted)]">{a.bidder_handle || "—"}</div>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <div className="flex items-center gap-2">
                        <span className={a.severity === "high" ? "text-[var(--danger-text)] font-semibold" : "text-[var(--accent-gold-ink)]"}>
                          {a.risk_score}
                        </span>
                        <div className="w-16 h-1.5 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                          <div
                            className={`h-full ${a.severity === "high" ? "bg-[var(--danger-text)]" : "bg-[var(--accent-gold)]"}`}
                            style={{ width: `${a.risk_score}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] uppercase font-mono border ${
                          a.status === "flagged"
                            ? "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]"
                            : a.status === "approved"
                              ? "border-[var(--border-gold)] bg-[var(--accent-gold)]/15 text-[var(--accent-gold-ink)]"
                              : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleReviewRisk(a.id, "approve")}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10px] uppercase"
                      >
                        <Check className="w-3 h-3" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReviewRisk(a.id, "flag")}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] hover:bg-[var(--danger-bg)] text-[10px] uppercase"
                      >
                        <Flag className="w-3 h-3" /> Flag
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "fulfillment" && (
        <div className="space-y-8">
          {/* Credit Increase Queue */}
          <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] editorial-label text-[var(--accent-gold-ink)]">
              Pending Credit Increase Requests ({creditRequests.length})
            </div>
            {creditRequests.length === 0 ? (
              <div className="p-6 text-xs text-[var(--text-muted)]">No pending buying-power credit requests.</div>
            ) : (
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {creditRequests.map((req) => (
                    <tr key={req.user_id}>
                      <td className="py-3 px-4">
                        <div className="font-medium">{req.full_name}</div>
                        <div className="font-mono text-[10.5px] text-[var(--text-muted)]">{req.paddle_handle} · {req.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono">
                        {formatUsd(req.current_limit_cents)} → <strong className="text-[var(--accent-gold-ink)]">{formatUsd(req.requested_limit_cents)}</strong>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2">
                        <button
                          type="button"
                          onClick={() => handleReviewCredit(req.user_id, "approve")}
                          className="px-3 py-1.5 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10px] uppercase"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewCredit(req.user_id, "decline")}
                          className="px-3 py-1.5 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10px] uppercase"
                        >
                          Decline
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* 4-Stage Post-Win Fulfillment Tracker */}
          <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto">
            <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] editorial-label text-[var(--accent-gold-ink)]">
              Post-Win Escrow &amp; Armored Transit Fulfillment ({invoices.length})
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
                <tr>
                  <th className="py-3 px-4">Invoice / Lot</th>
                  <th className="py-3 px-4">Total</th>
                  <th className="py-3 px-4">Certificate</th>
                  <th className="py-3 px-4">Fulfillment Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-3 px-4">
                      <div className="font-mono text-[10px] text-[var(--accent-gold-ink)]">{inv.invoice_number} · {inv.lot_number}</div>
                      <div className="font-serif text-lg">{inv.lot_title}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">{formatUsd(inv.total_cents)}</td>
                    <td className="py-3 px-4 font-mono text-[10.5px]">
                      {inv.cert_hash ? (
                        <Link to={`/verify/${inv.cert_hash}`} className="text-[var(--accent-gold-ink)] underline">
                          {inv.cert_hash.slice(0, 12)}…
                        </Link>
                      ) : "—"}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={inv.fulfillment_stage}
                        onChange={(e) => handleUpdateFulfillment(inv.id, e.target.value)}
                        className="px-3 py-1.5 rounded-sm editorial-input text-xs font-mono"
                      >
                        {FULFILLMENT_STAGES.map((st) => (
                          <option key={st.key} value={st.key}>{st.label}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 pt-2">
            <div className="editorial-label text-[var(--accent-gold-ink)]">
              Private Treaty Desk (Passed Lots)
            </div>
            <PrivateTreatyDesk onSettled={loadData} />
          </div>
        </div>
      )}

      {tab === "webhooks" && (
        <div className="space-y-6">
          <WebhooksPanel />
          <MfaSecurityCard />
        </div>
      )}

      {tab === "telemetry" && telemetryData && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: "Uptime", val: `${telemetryData.uptime_seconds}s` },
              { label: "HTTP p95 Latency", val: `${telemetryData.latency_ms.p95} ms` },
              { label: "Active WS Connections", val: `${telemetryData.websockets.total_connections} (${telemetryData.websockets.active_lot_rooms} rooms)` },
              { label: "Bid Conflict Rate", val: `${(telemetryData.bids.conflict_rate * 100).toFixed(2)}%` },
              { label: "Total Requests", val: `${telemetryData.requests_total} (${telemetryData.requests_4xx} 4xx / ${telemetryData.requests_5xx} 5xx)` },
              { label: "Bids Accepted / 402", val: `${telemetryData.bids.accepted} / ${telemetryData.bids.insufficient_power}` },
              { label: "DB Lock Retries", val: String(telemetryData.bids.lock_retries) },
              { label: "Active Simulators", val: String(telemetryData.active_simulators) },
            ].map((m) => (
              <div key={m.label} className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
                <div className="editorial-label text-[var(--text-muted)]">{m.label}</div>
                <div className="font-mono text-lg text-[var(--text-primary)] mt-1 tabular-nums">{m.val}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[var(--text-muted)]">
            <span>
              WS Mode:{" "}
              <strong className="text-[var(--accent-gold-ink)] uppercase">
                {(telemetryData.websockets as { transport_mode?: string }).transport_mode || "memory"}
              </strong>{" "}
              · Auto-refreshing every 3s · Prometheus:{" "}
              <a href={buildApiUrl("/metrics")} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-gold-ink)] underline">
                GET /metrics
              </a>
            </span>
            <span>p50: {telemetryData.latency_ms.p50} ms · p99: {telemetryData.latency_ms.p99} ms</span>
          </div>

          <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)] max-h-[420px]">
            <table className="w-full text-left text-[11px] font-mono">
              <thead className="sticky top-0 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)] text-[var(--accent-gold-ink)]">
                <tr>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Request ID</th>
                  <th className="py-2.5 px-4">Method / Path</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {telemetryData.recent_requests.map((r) => (
                  <tr key={r.request_id + r.ts} className="hover:bg-[var(--bg-subtle)]">
                    <td className="py-2 px-4 text-[var(--text-muted)] whitespace-nowrap">{r.ts.replace("T", " ").replace("Z", "")}</td>
                    <td className="py-2 px-4 text-[var(--text-muted)]">{r.request_id.slice(0, 12)}…</td>
                    <td className="py-2 px-4 text-[var(--text-primary)]">{r.method} {r.path}</td>
                    <td className={`py-2 px-4 ${r.status >= 400 ? "text-[var(--danger-text)]" : "text-[var(--accent-gold-ink)]"}`}>{r.status}</td>
                    <td className="py-2 px-4 text-right tabular-nums">{r.duration_ms} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              placeholder="Filter by action (e.g., bid.placed, lot.location_updated, risk_alert.flagged)…"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="w-full max-w-md px-4 py-2 rounded-full editorial-input text-xs font-mono"
            />
            <div className="flex flex-wrap items-center gap-3">
              {verifyResult && (
                <div
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-[11px] font-mono border ${
                    verifyResult.valid
                      ? "bg-[var(--accent-gold)]/15 text-[var(--accent-gold-ink)] border-[var(--accent-gold)]"
                      : "bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]"
                  }`}
                >
                  {verifyResult.valid ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {verifyResult.valid
                      ? `Verified · ${verifyResult.total_checked} chained entries`
                      : `Tamper Detected (${verifyResult.first_broken_id?.slice(0, 8)}…)`}
                  </span>
                  <span className="opacity-70 hidden sm:inline">
                    · Tip: {verifyResult.latest_hash.slice(0, 10)}…
                  </span>
                </div>
              )}
              <button
                type="button"
                disabled={verifyingAudit}
                onClick={handleVerifyAuditChain}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] border border-[var(--accent-gold)] text-[10.5px] font-mono uppercase tracking-[0.14em] disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#DFC89B]" />
                {verifyingAudit ? "Verifying Chain…" : "Verify Hash Chain"}
              </button>
            </div>
          </div>
          <div className="border border-[var(--border-subtle)] rounded-sm overflow-x-auto bg-[var(--bg-elevated)]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] editorial-label text-[var(--text-muted)]">
                <tr>
                  <th className="py-3 px-4">Seq</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Entity</th>
                  <th className="py-3 px-4">SHA-256 Hash Preview</th>
                  <th className="py-3 px-4">Metadata</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] font-mono text-[11px]">
                {audit?.items.map((log) => (
                  <tr key={log.id} className="hover:bg-[var(--bg-subtle)]">
                    <td className="py-2.5 px-4 text-[var(--accent-gold-ink)]">#{log.chain_seq ?? "—"}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-[var(--accent-gold-ink)]">{log.action}</td>
                    <td className="py-2.5 px-4">{log.actor_handle || "SYSTEM"}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)]">{log.entity_type}:{log.entity_id.slice(0, 8)}</td>
                    <td className="py-2.5 px-4 text-[var(--text-muted)]" title={log.entry_hash || ""}>
                      {log.entry_hash ? `${log.entry_hash.slice(0, 12)}…` : "—"}
                    </td>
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

      {tab === "db" && <DatabaseExplorer onDataReset={() => loadData()} />}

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
              loadData();
            }}
          />
        )}
      </Modal>
    </div>
  );
}
