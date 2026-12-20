import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bell,
  CheckCircle2,
  Download,
  FileText,
  Handshake,
  Heart,
  Printer,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { MfaSecurityCard } from "../components/security/MfaSecurityCard";
import { PrivateTreatyDesk } from "../components/treaty/PrivateTreatyDesk";
import { apiRequest, ApiError, buildApiUrl } from "../lib/api";
import {
  FULFILLMENT_STAGES,
  formatRelativeTime,
  formatUsd,
  parseDollarsToCents,
} from "../lib/format";
import type {
  BidderLotEntry,
  EscrowInvoice,
  LotSummary,
  NotificationItem,
  WalletSummary,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { LotCard } from "../components/catalog/LotCard";
import { Modal } from "../components/ui/Modal";
import { audioEngine } from "../lib/audioEngine";

type DashTab = "bids" | "treaty" | "watchlist" | "wallet" | "alerts" | "invoices" | "security";

export function BidderDashboardPage() {
  const [params, setParams] = useSearchParams();
  const initialTab = (params.get("tab") as DashTab) || "bids";
  const [tab, setTab] = useState<DashTab>(initialTab);
  const [bids, setBids] = useState<BidderLotEntry[]>([]);
  const [watchlist, setWatchlist] = useState<LotSummary[]>([]);
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [creditInput, setCreditInput] = useState("5000000");
  const [requestingCredit, setRequestingCredit] = useState(false);
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const [invoices, setInvoices] = useState<EscrowInvoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<EscrowInvoice | null>(null);
  const [loading, setLoading] = useState(true);

  const { user, setUnreadNotifications } = useAuth();
  const { pushToast } = useToast();

  useEffect(() => {
    const t = params.get("tab") as DashTab | null;
    if (t && ["bids", "treaty", "watchlist", "wallet", "alerts", "invoices", "security"].includes(t)) {
      setTab(t);
    }
  }, [params]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [b, w, wl, n, i] = await Promise.all([
        apiRequest<BidderLotEntry[]>("/api/v1/dashboard/bids"),
        apiRequest<LotSummary[]>("/api/v1/dashboard/watchlist"),
        apiRequest<WalletSummary>("/api/v1/dashboard/wallet"),
        apiRequest<NotificationItem[]>("/api/v1/dashboard/notifications"),
        apiRequest<EscrowInvoice[]>("/api/v1/dashboard/invoices"),
      ]);
      setBids(b);
      setWatchlist(w);
      setWallet(wl);
      setAlerts(n);
      setInvoices(i);
      setUnreadNotifications(n.filter((x) => !x.is_read).length);
    } catch {
      pushToast({ tone: "danger", title: "Could not load dashboard" });
    } finally {
      setLoading(false);
    }
  }, [user, pushToast, setUnreadNotifications]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const switchTab = (next: DashTab) => {
    audioEngine.click();
    setTab(next);
    setParams({ tab: next });
  };

  const handleMarkAllRead = async () => {
    audioEngine.click();
    await apiRequest("/api/v1/dashboard/notifications/read-all", { method: "POST" });
    setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
    setUnreadNotifications(0);
  };

  const handleRequestCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = parseDollarsToCents(creditInput);
    if (!cents) {
      pushToast({ tone: "danger", title: "Enter a valid buying power amount" });
      return;
    }
    setRequestingCredit(true);
    try {
      const res = await apiRequest<WalletSummary>("/api/v1/dashboard/wallet/request-credit", {
        method: "POST",
        body: JSON.stringify({ requested_limit_cents: cents }),
      });
      setWallet(res);
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Credit Increase Requested", message: "Awaiting House Director review." });
    } catch (err) {
      pushToast({ tone: "danger", title: "Request failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setRequestingCredit(false);
    }
  };

  const handlePayMock = async (inv: EscrowInvoice) => {
    audioEngine.click();
    try {
      const updated = await apiRequest<EscrowInvoice>(`/api/v1/dashboard/invoices/${inv.id}/pay-mock`, {
        method: "POST",
      });
      setInvoices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setSelectedInvoice(updated);
      audioEngine.bidChime(true);
      pushToast({
        tone: "gold",
        title: "Escrow Funded (Mock)",
        message: `Invoice ${updated.invoice_number} settled & ledger updated.`,
      });
      loadAll();
    } catch {
      pushToast({ tone: "danger", title: "Could not settle invoice" });
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <h1 className="font-serif text-4xl">Collector Dashboard</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Sign in to view your buying power, active bids, watchlist, alerts, and SHA-256 certificates.
        </p>
        <Link
          to="/login"
          className="inline-block px-6 py-3 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-xs uppercase tracking-[0.16em] border border-[var(--accent-gold)]/50"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const winningCount = bids.filter((b) => b.position === "winning").length;
  const unreadCount = alerts.filter((a) => !a.is_read).length;

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12 space-y-8 animate-editorial-in">
      {/* Header & Summary */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-7 border-b border-[var(--border-subtle)]">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] mb-1.5">
            Collector Portfolio · {user.paddle_handle}
          </div>
          <h1 className="font-serif text-5xl text-[var(--text-primary)]">{user.full_name}</h1>
        </div>
        <div className="grid grid-cols-3 gap-4 sm:gap-6">
          <div className="border-l border-[var(--border-gold)] pl-4">
            <div className="editorial-label text-[var(--text-muted)]">Available Power</div>
            <div className="font-mono text-xl sm:text-2xl text-[var(--accent-gold-ink)] mt-0.5 tabular-nums">
              {wallet ? formatUsd(wallet.available_cents) : "—"}
            </div>
          </div>
          <div className="border-l border-[var(--border-subtle)] pl-4">
            <div className="editorial-label text-[var(--text-muted)]">10% Bid Holds</div>
            <div className="font-mono text-xl sm:text-2xl text-[var(--text-primary)] mt-0.5 tabular-nums">
              {wallet ? formatUsd(wallet.held_cents) : "—"}
            </div>
          </div>
          <div className="border-l border-[var(--border-subtle)] pl-4">
            <div className="editorial-label text-[var(--text-muted)]">Leading / Won</div>
            <div className="font-mono text-xl sm:text-2xl text-[var(--text-primary)] mt-0.5 tabular-nums">
              {winningCount} / {invoices.length}
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] overflow-x-auto">
        {([
          { id: "bids", label: `Active Bids (${bids.length})`, icon: TrendingUp },
          { id: "treaty", label: "Private Treaty", icon: Handshake },
          { id: "wallet", label: "Wallet & Ledger", icon: Wallet },
          { id: "watchlist", label: `Watchlist (${watchlist.length})`, icon: Heart },
          { id: "alerts", label: `Alerts${unreadCount ? ` (${unreadCount})` : ""}`, icon: Bell },
          { id: "invoices", label: `Won & Escrow (${invoices.length})`, icon: FileText },
          { id: "security", label: "Security / MFA", icon: ShieldCheck },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-2 pb-3 text-xs uppercase tracking-[0.14em] border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? "border-[var(--accent-gold)] text-[var(--accent-bordeaux)] font-medium"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm text-[var(--text-muted)] animate-pulse">Loading portfolio…</div>
      ) : (
        <>
          {tab === "bids" && (
            <div className="space-y-3">
              {bids.length === 0 ? (
                <div className="py-16 text-center border border-[var(--border-subtle)] rounded-sm text-sm text-[var(--text-muted)]">
                  You haven&apos;t placed any bids yet.{" "}
                  <Link to="/catalog" className="text-[var(--accent-gold-ink)] hover:underline">
                    Explore live lots.
                  </Link>
                </div>
              ) : (
                bids.map((entry) => (
                  <div
                    key={entry.lot.id}
                    className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[var(--border-gold)] transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <img
                        src={entry.lot.primary_image_url || ""}
                        alt={entry.lot.title}
                        className="w-20 h-16 object-cover border border-[#D8D0C3] bg-[#EAE3D6] shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-mono text-[10px] text-[var(--accent-gold-ink)]">{entry.lot.lot_number}</div>
                        <Link to={`/lots/${entry.lot.id}`} className="font-serif text-xl text-[var(--text-primary)] hover:text-[var(--accent-gold-ink)] truncate block">
                          {entry.lot.title}
                        </Link>
                        <div className="text-xs text-[var(--text-muted)] flex flex-wrap gap-3 mt-0.5 font-mono">
                          <span>My High: {formatUsd(entry.my_highest_bid_cents)}</span>
                          {entry.my_proxy_max_cents && (
                            <span className="text-[var(--accent-gold-ink)]">Proxy Cap: {formatUsd(entry.my_proxy_max_cents)}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4">
                      <div className="text-right">
                        <div className="editorial-label text-[var(--text-muted)]">Current</div>
                        <div className="font-mono text-lg tabular-nums">{formatUsd(entry.lot.current_price_cents)}</div>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-[10px] uppercase tracking-[0.14em] border ${
                          entry.position === "winning" || entry.position === "won"
                            ? "border-[var(--border-gold)] bg-[var(--accent-gold)]/15 text-[var(--accent-gold-ink)]"
                            : "border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]"
                        }`}
                      >
                        {entry.position}
                      </span>
                      <Link
                        to={`/lots/${entry.lot.id}`}
                        className="px-4 py-2 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[11px] uppercase tracking-wider whitespace-nowrap"
                      >
                        Open Room
                      </Link>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "wallet" && wallet && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[
                  { label: "Verified Buying Power Limit", val: formatUsd(wallet.credit_limit_cents), sub: "Approved house credit line" },
                  { label: "Available to Bid", val: formatUsd(wallet.available_cents), sub: "Credits minus active holds & settlements" },
                  { label: "Refundable 10% Bid Holds", val: formatUsd(wallet.held_cents), sub: "Auto-released immediately if outbid" },
                ].map((c) => (
                  <div key={c.label} className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-1">
                    <div className="editorial-label text-[var(--text-muted)]">{c.label}</div>
                    <div className="font-mono text-2xl tabular-nums text-[var(--text-primary)]">{c.val}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{c.sub}</div>
                  </div>
                ))}
              </div>

              {/* Request Credit Increase */}
              <form
                onSubmit={handleRequestCredit}
                className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="editorial-label text-[var(--accent-gold-ink)]">Request Credit Increase</div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Need higher buying power for collector cars or grand complications? Submit a request to the House Director.
                    {wallet.credit_request_status === "pending" && wallet.credit_request_cents && (
                      <span className="ml-2 font-mono text-[var(--accent-bordeaux)]">
                        Pending review: {formatUsd(wallet.credit_request_cents)}
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={1000}
                    step={50000}
                    value={creditInput}
                    onChange={(e) => setCreditInput(e.target.value)}
                    className="w-40 px-3 py-2 rounded-sm editorial-input font-mono text-xs"
                    placeholder="USD amount"
                  />
                  <button
                    type="submit"
                    disabled={requestingCredit}
                    className="px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55 disabled:opacity-50"
                  >
                    {requestingCredit ? "Sending…" : "Request Increase"}
                  </button>
                </div>
              </form>

              {/* Double-Entry Ledger Table */}
              <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto">
                <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
                  <span className="editorial-label text-[var(--accent-gold-ink)]">
                    Immutable Double-Entry Escrow Ledger
                  </span>
                  <span className="font-mono text-[10px] text-[var(--text-muted)]">
                    {wallet.entries.length} entries
                  </span>
                </div>
                <table className="w-full text-left text-xs font-mono">
                  <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Reference</th>
                      <th className="py-2.5 px-4">Description</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-4 text-right">Balance After</th>
                      <th className="py-2.5 px-4 text-right">Held Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {wallet.entries.map((row) => (
                      <tr key={row.id} className="hover:bg-[var(--bg-subtle)]">
                        <td className="py-2.5 px-4 uppercase text-[10px] text-[var(--accent-gold-ink)]">
                          {row.entry_type}
                        </td>
                        <td className="py-2.5 px-4 text-[var(--text-muted)]">{row.reference_code}</td>
                        <td className="py-2.5 px-4 font-sans text-[var(--text-secondary)]">{row.description}</td>
                        <td
                          className={`py-2.5 px-4 text-right tabular-nums ${
                            row.direction === "credit" ? "text-[var(--accent-gold-ink)]" : "text-[var(--text-primary)]"
                          }`}
                        >
                          {row.direction === "credit" ? "+" : "−"}
                          {formatUsd(row.amount_cents)}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">{formatUsd(row.balance_after_cents)}</td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-[var(--text-muted)]">
                          {formatUsd(row.hold_total_after_cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "watchlist" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {watchlist.length === 0 ? (
                <div className="col-span-full py-16 text-center border border-[var(--border-subtle)] rounded-sm text-sm text-[var(--text-muted)]">
                  Your watchlist is empty.
                </div>
              ) : (
                watchlist.map((lot) => (
                  <LotCard
                    key={lot.id}
                    lot={lot}
                    serverOffsetMs={0}
                    onToggleWatch={async (id) => {
                      await apiRequest(`/api/v1/lots/${id}/watchlist`, { method: "POST" });
                      setWatchlist((prev) => prev.filter((l) => l.id !== id));
                    }}
                  />
                ))
              )}
            </div>
          )}

          {tab === "alerts" && (
            <div className="space-y-3">
              {unreadCount > 0 && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="text-xs uppercase tracking-[0.14em] text-[var(--accent-gold-ink)] hover:underline"
                  >
                    Mark All Read
                  </button>
                </div>
              )}
              {alerts.length === 0 ? (
                <div className="py-16 text-center border border-[var(--border-subtle)] rounded-sm text-sm text-[var(--text-muted)]">
                  No alerts yet.
                </div>
              ) : (
                alerts.map((n) => (
                  <div
                    key={n.id}
                    className={`rounded-sm border p-4 flex items-start justify-between gap-4 ${
                      n.is_read
                        ? "border-[var(--border-subtle)] bg-[var(--bg-elevated)] opacity-75"
                        : "border-[var(--border-gold)] bg-[var(--accent-bordeaux)]/10"
                    }`}
                  >
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">{n.title}</div>
                      <p className="text-xs text-[var(--text-secondary)] mt-1">{n.body}</p>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] mt-1.5">
                        {formatRelativeTime(n.created_at)}
                      </div>
                    </div>
                    {n.lot_id && (
                      <Link
                        to={`/lots/${n.lot_id}`}
                        className="text-[10.5px] uppercase tracking-wider text-[var(--accent-gold-ink)] hover:underline shrink-0"
                      >
                        View Lot
                      </Link>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "invoices" && (
            <div className="space-y-4">
              {invoices.length === 0 ? (
                <div className="py-16 text-center border border-[var(--border-subtle)] rounded-sm text-sm text-[var(--text-muted)]">
                  No won lots or escrow invoices yet.
                </div>
              ) : (
                invoices.map((inv) => {
                  const stageIdx = Math.max(
                    0,
                    FULFILLMENT_STAGES.findIndex((s) => s.key === (inv.fulfillment_stage || "escrow_pending")),
                  );
                  return (
                    <div
                      key={inv.id}
                      className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                          {inv.lot_image_url && (
                            <img src={inv.lot_image_url} alt={inv.lot_title} className="w-20 h-16 object-cover rounded-sm" />
                          )}
                          <div>
                            <div className="font-mono text-[10.5px] text-[var(--accent-gold-ink)]">
                              {inv.invoice_number} · {inv.lot_number}
                            </div>
                            <div className="font-serif text-2xl">{inv.lot_title}</div>
                            <div className="text-xs font-mono text-[var(--text-muted)] mt-0.5">
                              Total Due: {formatUsd(inv.total_cents)}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {inv.cert_hash && (
                            <Link
                              to={`/verify/${inv.cert_hash}`}
                              className="px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[10px] font-mono uppercase text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)]"
                            >
                              Verify SHA-256
                            </Link>
                          )}
                          {inv.cert_hash && (
                            <a
                              href={buildApiUrl(`/api/certificates/${inv.cert_hash}/pdf`)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10px] font-mono uppercase"
                            >
                              <Download className="w-3 h-3" /> PDF
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              audioEngine.click();
                              setSelectedInvoice(inv);
                            }}
                            className="px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-[10.5px] uppercase tracking-wider border border-[var(--accent-gold)]/50"
                          >
                            View Invoice
                          </button>
                        </div>
                      </div>

                      {/* 4-Stage Fulfillment Tracker */}
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-3 border-t border-[var(--border-subtle)]">
                        {FULFILLMENT_STAGES.map((st, idx) => {
                          const reached = idx <= stageIdx;
                          return (
                            <div
                              key={st.key}
                              className={`px-3 py-2 rounded-sm border text-[10px] flex items-center gap-1.5 ${
                                reached
                                  ? "border-[var(--border-gold)] bg-[var(--accent-bordeaux)]/10 text-[var(--text-primary)]"
                                  : "border-[var(--border-subtle)] text-[var(--text-muted)] opacity-60"
                              }`}
                            >
                              <CheckCircle2 className={`w-3 h-3 shrink-0 ${reached ? "text-[var(--accent-gold)]" : "opacity-40"}`} />
                              <span className="font-medium leading-tight">{st.label}</span>
                            </div>
                          );
                        })}
                      </div>
                      {inv.fulfillment_notes && (
                        <div className="text-[11px] text-[var(--text-muted)] font-mono">
                          Logistics note: {inv.fulfillment_notes}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
          {tab === "treaty" && <PrivateTreatyDesk onSettled={loadAll} />}
          {tab === "security" && <MfaSecurityCard />}
        </>
      )}

      {/* Printable Mock Escrow Invoice Modal */}
      <Modal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? `Escrow Invoice ${selectedInvoice.invoice_number}` : ""}
        subtitle="Tiered Buyer's Premium & Cryptographic Settlement Statement"
        wide
      >
        {selectedInvoice && (
          <div className="space-y-6">
            <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-4">
              <div>
                <div className="font-serif text-2xl">LuxeAuctions Escrow Vault</div>
                <div className="text-xs text-[var(--text-muted)] mt-1">
                  Lot {selectedInvoice.lot_number} — {selectedInvoice.lot_title}
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <div className="text-[var(--accent-gold-ink)]">{selectedInvoice.wire_reference}</div>
                <div className="text-[var(--text-muted)] mt-1">
                  Issued {new Date(selectedInvoice.issued_at).toLocaleDateString()}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Hammer Price</span>
                <span className="font-mono tabular-nums">{formatUsd(selectedInvoice.hammer_price_cents, true)}</span>
              </div>
              {selectedInvoice.buyers_premium_breakdown && selectedInvoice.buyers_premium_breakdown.length > 0 ? (
                selectedInvoice.buyers_premium_breakdown.map((tier) => (
                  <div key={tier.label} className="flex justify-between text-xs pl-3 text-[var(--text-muted)]">
                    <span>
                      Buyer&apos;s Premium — {tier.label} ({(tier.rate_bps / 100).toFixed(0)}% on {formatUsd(tier.taxable_cents)})
                    </span>
                    <span className="font-mono tabular-nums">{formatUsd(tier.fee_cents, true)}</span>
                  </div>
                ))
              ) : (
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Tiered Buyer&apos;s Premium</span>
                  <span className="font-mono tabular-nums">{formatUsd(selectedInvoice.buyers_premium_cents, true)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">White-Glove Armored Shipping</span>
                <span className="font-mono tabular-nums">{formatUsd(selectedInvoice.insurance_shipping_cents, true)}</span>
              </div>
              <div className="flex justify-between pt-3 border-t border-[var(--border-gold)] text-lg font-medium">
                <span className="font-serif text-2xl">Total Escrow Amount</span>
                <span className="font-mono tabular-nums text-[var(--accent-gold-ink)]">{formatUsd(selectedInvoice.total_cents, true)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-sm p-3">
              <ShieldCheck className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
              <span>This is a simulated escrow invoice for demonstration. No real payment or bank wire is executed.</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              {selectedInvoice.cert_hash && (
                <a
                  href={buildApiUrl(`/api/certificates/${selectedInvoice.cert_hash}/pdf`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] text-xs uppercase tracking-wider"
                >
                  <Download className="w-3.5 h-3.5" /> PDF Cert
                </a>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs uppercase tracking-wider"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              {selectedInvoice.status === "pending_escrow" ? (
                <button
                  type="button"
                  onClick={() => handlePayMock(selectedInvoice)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-xs uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Fund Escrow (Mock)
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--accent-gold-ink)] font-mono">
                  <CheckCircle2 className="w-4 h-4" /> Settled (Mock)
                </span>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
