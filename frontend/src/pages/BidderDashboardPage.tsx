import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Bell,
  CheckCircle2,
  FileText,
  Heart,
  Printer,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { apiRequest } from "../lib/api";
import { formatRelativeTime, formatUsd } from "../lib/format";
import type {
  BidderLotEntry,
  EscrowInvoice,
  LotSummary,
  NotificationItem,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { LotCard } from "../components/catalog/LotCard";
import { Modal } from "../components/ui/Modal";
import { audioEngine } from "../lib/audioEngine";

type DashTab = "bids" | "watchlist" | "alerts" | "invoices";

export function BidderDashboardPage() {
  const [params, setParams] = useSearchParams();
  const initialTab = (params.get("tab") as DashTab) || "bids";
  const [tab, setTab] = useState<DashTab>(initialTab);
  const [bids, setBids] = useState<BidderLotEntry[]>([]);
  const [watchlist, setWatchlist] = useState<LotSummary[]>([]);
  const [alerts, setAlerts] = useState<NotificationItem[]>([]);
  const [invoices, setInvoices] = useState<EscrowInvoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<EscrowInvoice | null>(null);
  const [loading, setLoading] = useState(true);

  const { user, setUnreadNotifications } = useAuth();
  const { pushToast } = useToast();

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [b, w, n, i] = await Promise.all([
        apiRequest<BidderLotEntry[]>("/api/v1/dashboard/bids"),
        apiRequest<LotSummary[]>("/api/v1/dashboard/watchlist"),
        apiRequest<NotificationItem[]>("/api/v1/dashboard/notifications"),
        apiRequest<EscrowInvoice[]>("/api/v1/dashboard/invoices"),
      ]);
      setBids(b);
      setWatchlist(w);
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

  const handlePayMock = async (inv: EscrowInvoice) => {
    audioEngine.click();
    try {
      const updated = await apiRequest<EscrowInvoice>(`/api/v1/dashboard/invoices/${inv.id}/pay-mock`, {
        method: "POST",
      });
      setInvoices((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
      setSelectedInvoice(updated);
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Mock Escrow Settled", message: `Invoice ${updated.invoice_number} marked paid.` });
    } catch {
      pushToast({ tone: "danger", title: "Could not settle invoice" });
    }
  };

  if (!user) {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <h1 className="font-serif text-4xl">Collector Dashboard</h1>
        <p className="text-sm text-[var(--text-muted)]">Sign in to view your active bids, watchlist, alerts, and escrow invoices.</p>
        <Link to="/login" className="inline-block px-6 py-3 rounded-full bg-bordeaux-rich text-alabaster text-xs uppercase tracking-[0.16em] border border-champagne/40">
          Sign In
        </Link>
      </div>
    );
  }

  const winningCount = bids.filter((b) => b.position === "winning").length;
  const outbidCount = bids.filter((b) => b.position === "outbid").length;
  const unreadCount = alerts.filter((a) => !a.is_read).length;

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12 space-y-8">
      {/* Header & Summary */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-7 border-b border-[var(--border-subtle)]">
        <div>
          <div className="editorial-label text-champagne mb-1.5">Collector Portfolio · {user.paddle_handle}</div>
          <h1 className="font-serif text-5xl text-[var(--text-primary)]">{user.full_name}</h1>
        </div>
        <div className="grid grid-cols-3 gap-4 sm:gap-6">
          <div className="border-l border-champagne/40 pl-4">
            <div className="editorial-label text-[var(--text-muted)]">Leading</div>
            <div className="font-mono text-2xl text-champagne mt-0.5">{winningCount}</div>
          </div>
          <div className="border-l border-[var(--border-subtle)] pl-4">
            <div className="editorial-label text-[var(--text-muted)]">Outbid</div>
            <div className="font-mono text-2xl text-[var(--text-primary)] mt-0.5">{outbidCount}</div>
          </div>
          <div className="border-l border-[var(--border-subtle)] pl-4">
            <div className="editorial-label text-[var(--text-muted)]">Won Lots</div>
            <div className="font-mono text-2xl text-[var(--text-primary)] mt-0.5">{invoices.length}</div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-6 border-b border-[var(--border-subtle)] overflow-x-auto">
        {([
          { id: "bids", label: `Active Bids (${bids.length})`, icon: TrendingUp },
          { id: "watchlist", label: `Watchlist (${watchlist.length})`, icon: Heart },
          { id: "alerts", label: `Alerts${unreadCount ? ` (${unreadCount})` : ""}`, icon: Bell },
          { id: "invoices", label: `Won & Escrow (${invoices.length})`, icon: FileText },
        ] as const).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => switchTab(t.id)}
              className={`inline-flex items-center gap-2 pb-3 text-xs uppercase tracking-[0.14em] border-b-2 transition-colors whitespace-nowrap ${
                active ? "border-champagne text-champagne font-medium" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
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
                  You haven&apos;t placed any bids yet. <Link to="/catalog" className="text-champagne hover:underline">Explore live lots.</Link>
                </div>
              ) : (
                bids.map((entry) => (
                  <div
                    key={entry.lot.id}
                    className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-champagne/40 transition-colors"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <img
                        src={entry.lot.primary_image_url || ""}
                        alt={entry.lot.title}
                        className="w-20 h-16 object-cover rounded-sm bg-obsidian shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-mono text-[10px] text-champagne">{entry.lot.lot_number}</div>
                        <Link to={`/lots/${entry.lot.id}`} className="font-serif text-xl text-[var(--text-primary)] hover:text-champagne truncate block">
                          {entry.lot.title}
                        </Link>
                        <div className="text-xs text-[var(--text-muted)] flex flex-wrap gap-3 mt-0.5 font-mono">
                          <span>My High: {formatUsd(entry.my_highest_bid_cents)}</span>
                          {entry.my_proxy_max_cents && (
                            <span className="text-champagne">Proxy Cap: {formatUsd(entry.my_proxy_max_cents)}</span>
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
                        className="px-4 py-2 rounded-full border border-[var(--border-subtle)] hover:border-champagne/50 text-[11px] uppercase tracking-wider whitespace-nowrap"
                      >
                        Open Room
                      </Link>
                    </div>
                  </div>
                ))
              )}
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
                    className="text-xs uppercase tracking-[0.14em] text-champagne hover:underline"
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
                        : "border-champagne/45 bg-bordeaux/20"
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
                        className="text-[10.5px] uppercase tracking-wider text-champagne hover:underline shrink-0"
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
                invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-4">
                      {inv.lot_image_url && (
                        <img src={inv.lot_image_url} alt={inv.lot_title} className="w-20 h-16 object-cover rounded-sm" />
                      )}
                      <div>
                        <div className="font-mono text-[10.5px] text-champagne">{inv.invoice_number} · {inv.lot_number}</div>
                        <div className="font-serif text-2xl">{inv.lot_title}</div>
                        <div className="text-xs font-mono text-[var(--text-muted)] mt-0.5">
                          Total Due: {formatUsd(inv.total_cents)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`px-3 py-1 rounded-full text-[10px] uppercase tracking-[0.14em] border ${
                          inv.status === "paid_mock"
                            ? "border-champagne/60 bg-champagne/15 text-champagne"
                            : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {inv.status === "paid_mock" ? "Escrow Settled (Mock)" : "Pending Escrow"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.click();
                          setSelectedInvoice(inv);
                        }}
                        className="px-4 py-2 rounded-full bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-[11px] uppercase tracking-wider border border-champagne/40"
                      >
                        View Invoice
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}

      {/* Printable Mock Escrow Invoice Modal */}
      <Modal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={selectedInvoice ? `Escrow Invoice ${selectedInvoice.invoice_number}` : ""}
        subtitle="Insured Digital Saleroom Settlement Statement (Mock Demo)"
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
                <div className="text-champagne">{selectedInvoice.wire_reference}</div>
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
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Buyer&apos;s Premium (20%)</span>
                <span className="font-mono tabular-nums">{formatUsd(selectedInvoice.buyers_premium_cents, true)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">White-Glove Insured Shipping</span>
                <span className="font-mono tabular-nums">{formatUsd(selectedInvoice.insurance_shipping_cents, true)}</span>
              </div>
              <div className="flex justify-between pt-3 border-t border-champagne/40 text-lg font-medium">
                <span className="font-serif text-2xl">Total Escrow Amount</span>
                <span className="font-mono tabular-nums text-champagne">{formatUsd(selectedInvoice.total_cents, true)}</span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] bg-white/5 border border-[var(--border-subtle)] rounded-lg p-3">
              <ShieldCheck className="w-4 h-4 text-champagne shrink-0" />
              <span>This is a simulated escrow invoice for demonstration. No real payment or bank wire is executed.</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-[var(--border-subtle)] hover:border-champagne/50 text-xs uppercase tracking-wider"
              >
                <Printer className="w-3.5 h-3.5" /> Print
              </button>
              {selectedInvoice.status === "pending_escrow" ? (
                <button
                  type="button"
                  onClick={() => handlePayMock(selectedInvoice)}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-xs uppercase tracking-[0.14em] border border-champagne/50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Simulate Escrow Wire Settlement
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-xs text-champagne font-mono">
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
