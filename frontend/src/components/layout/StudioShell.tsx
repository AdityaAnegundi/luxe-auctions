import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CheckCircle2,
  Clock,
  Heart,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api";
import { audioEngine } from "../../lib/audioEngine";
import {
  categoryLabel,
  formatCountdown,
  formatEstimateRange,
  formatRelativeTime,
  formatUsd,
  getIncrementCents,
  parseDollarsToCents,
} from "../../lib/format";
import { ResilientSocket, type WsStatus } from "../../lib/ws";
import type {
  BidEntry,
  CatalogListResponse,
  LotDetail,
  LotSummary,
  PlaceBidResponse,
} from "../../lib/types";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useToast } from "../../context/ToastContext";
import { useCountdown } from "../../hooks/useCountdown";
import { GlassVitrineCanvas } from "../vitrine/GlassVitrineCanvas";
import { VitrineHud } from "../vitrine/VitrineHud";
import { VitrineCarouselDock } from "../vitrine/VitrineCarouselDock";
import { StudioTopBar } from "./StudioTopBar";
import { ReserveBadge, StatusPill } from "../catalog/StatusPill";

interface StudioShellProps {
  children: React.ReactNode;
}

/**
 * Persistent 3D-first Concept 6 Glass Vitrine Studio.
 * The WebGL showcase stays mounted at 100vw x 100vh across all routes;
 * secondary routes (/catalog, /dashboard, /consignor, /admin, /login)
 * float cleanly as translucent frosted-glass overlay drawers above it.
 */
export function StudioShell({ children }: StudioShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { theme } = useTheme();
  const { pushToast } = useToast();

  const isVitrineHome = location.pathname === "/";
  const lotRouteMatch = location.pathname.match(/^\/lots\/([^/]+)$/);
  const routeLotId = lotRouteMatch ? lotRouteMatch[1] : null;
  const isVitrineFocus = isVitrineHome || Boolean(routeLotId);

  const [catalogLots, setCatalogLots] = useState<LotSummary[]>([]);
  const [activeLotId, setActiveLotId] = useState<string | null>(null);
  const [lot, setLot] = useState<LotDetail | null>(null);
  const [bids, setBids] = useState<BidEntry[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");

  // 3D Inspection modes
  const [xray, setXray] = useState(false);
  const [explode, setExplode] = useState(false);
  const [labels, setLabels] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);

  // Left HUD panel tab
  const [leftTab, setLeftTab] = useState<"ledger" | "provenance" | "condition">("ledger");

  // Right Bidding Desk
  const [bidMode, setBidMode] = useState<"direct" | "proxy">("direct");
  const [customAmount, setCustomAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [bidError, setBidError] = useState<string | null>(null);
  const [softCloseFlash, setSoftCloseFlash] = useState(false);

  const lastTickSecRef = useRef<number | null>(null);
  const userHandleRef = useRef<string | null>(null);
  userHandleRef.current = user?.paddle_handle || null;

  const refreshCatalog = useCallback(async () => {
    try {
      const res = await apiRequest<CatalogListResponse>("/api/v1/lots?page_size=24&sort=ending_soonest");
      setCatalogLots(res.items);
      setServerOffsetMs(Date.parse(res.server_now) - Date.now());
      if (!activeLotId && !routeLotId && res.items.length > 0) {
        const featured = res.items.find((l) => l.is_featured && l.status === "live") || res.items[0];
        setActiveLotId(featured.id);
      }
    } catch {
      // ignore initial offline blip
    }
  }, [activeLotId, routeLotId]);

  useEffect(() => {
    refreshCatalog();
  }, [refreshCatalog]);

  // Sync URL /lots/:id into activeLotId
  useEffect(() => {
    if (routeLotId && routeLotId !== activeLotId) {
      setActiveLotId(routeLotId);
    }
  }, [routeLotId, activeLotId]);

  const loadLotDetail = useCallback(async (id: string) => {
    try {
      const detail = await apiRequest<LotDetail>(`/api/v1/lots/${id}`);
      setLot(detail);
      setBids(detail.recent_bids);
      setServerOffsetMs(Date.parse(detail.server_now) - Date.now());
      setCustomAmount(String(detail.min_next_bid_cents / 100));
      setBidError(null);
    } catch {
      // Leave previous sculpture visible if invalid id
    }
  }, []);

  useEffect(() => {
    if (activeLotId) {
      loadLotDetail(activeLotId);
    }
  }, [activeLotId, user?.id, loadLotDetail]);

  // Live WebSocket room for the active lot inside the Vitrine
  useEffect(() => {
    if (!activeLotId) return;
    const sock = new ResilientSocket({
      path: `/ws/lots/${activeLotId}`,
      onStatus: setWsStatus,
      onMessage: (env) => {
        if (env.server_now) setServerOffsetMs(Date.parse(env.server_now) - Date.now());
        const p = env.payload;
        if (env.type === "snapshot") {
          setLot((prev) =>
            prev && prev.id === activeLotId
              ? {
                  ...prev,
                  status: (p.status as LotDetail["status"]) ?? prev.status,
                  current_price_cents: Number(p.current_price_cents ?? prev.current_price_cents),
                  min_next_bid_cents: Number(p.min_next_bid_cents ?? prev.min_next_bid_cents),
                  high_bidder_handle: (p.high_bidder_handle as string | null) ?? prev.high_bidder_handle,
                  bid_count: Number(p.bid_count ?? prev.bid_count),
                  reserve_status: (p.reserve_status as LotDetail["reserve_status"]) ?? prev.reserve_status,
                  ends_at: (p.ends_at as string | null) ?? prev.ends_at,
                  extension_count: Number(p.extension_count ?? prev.extension_count),
                }
              : prev,
          );
          if (Array.isArray(p.recent_bids)) {
            setBids(
              (p.recent_bids as BidEntry[]).map((b) => ({
                ...b,
                is_mine: b.bidder_handle === userHandleRef.current,
              })),
            );
          }
        } else if (env.type === "bid_placed") {
          const newHigh = (p.high_bidder_handle as string | null) ?? null;
          const isMineLeading = Boolean(userHandleRef.current && newHigh === userHandleRef.current);
          const minNext = Number(p.min_next_bid_cents ?? 0);
          setLot((prev) =>
            prev && prev.id === activeLotId
              ? {
                  ...prev,
                  current_price_cents: Number(p.current_price_cents ?? prev.current_price_cents),
                  min_next_bid_cents: minNext || prev.min_next_bid_cents,
                  high_bidder_handle: newHigh,
                  you_are_leading: isMineLeading,
                  bid_count: Number(p.bid_count ?? prev.bid_count),
                  reserve_status: (p.reserve_status as LotDetail["reserve_status"]) ?? prev.reserve_status,
                  ends_at: (p.ends_at as string | null) ?? prev.ends_at,
                  extension_count: Number(p.extension_count ?? prev.extension_count),
                }
              : prev,
          );
          setCatalogLots((prev) =>
            prev.map((cl) =>
              cl.id === activeLotId
                ? {
                    ...cl,
                    current_price_cents: Number(p.current_price_cents ?? cl.current_price_cents),
                    bid_count: Number(p.bid_count ?? cl.bid_count),
                  }
                : cl,
            ),
          );
          if (minNext > 0) setCustomAmount(String(minNext / 100));

          const incoming = Array.isArray(p.latest_bids)
            ? (p.latest_bids as BidEntry[])
            : p.latest_bid
              ? [p.latest_bid as BidEntry]
              : [];
          if (incoming.length > 0) {
            setBids((prev) => {
              const cleaned = prev.filter((b) => b.status !== "pending");
              const seen = new Set(cleaned.map((b) => b.id));
              const fresh = incoming
                .filter((b) => !seen.has(b.id))
                .map((b) => ({ ...b, is_mine: b.bidder_handle === userHandleRef.current }));
              return [...fresh.reverse(), ...cleaned].slice(0, 60);
            });
            audioEngine.bidChime(isMineLeading);
          }

          if (p.extended) {
            setSoftCloseFlash(true);
            audioEngine.softCloseSwell();
            pushToast({
              tone: "gold",
              title: "Soft-Close Extended (+2 min)",
              message: "Anti-sniping protection added 2 minutes to the clock.",
            });
            window.setTimeout(() => setSoftCloseFlash(false), 3200);
          }
        } else if (env.type === "lot_closed") {
          const won = Boolean(userHandleRef.current && p.winner_handle === userHandleRef.current);
          setLot((prev) =>
            prev && prev.id === activeLotId
              ? {
                  ...prev,
                  status: "closed",
                  winner_handle: (p.winner_handle as string | null) ?? null,
                  you_won: won,
                  current_price_cents: Number(p.current_price_cents ?? prev.current_price_cents),
                }
              : prev,
          );
          audioEngine.gavelClose(won);
        }
      },
    });
    return () => sock.close();
  }, [activeLotId, pushToast]);

  // Listen for live catalog updates on the carousel dock too
  useEffect(() => {
    const sock = new ResilientSocket({
      path: "/ws/catalog",
      onMessage: (env) => {
        if (!env.lot_id) return;
        setCatalogLots((prev) =>
          prev.map((l) => {
            if (l.id !== env.lot_id) return l;
            if (env.type === "bid_placed") {
              return {
                ...l,
                current_price_cents: Number(env.payload.current_price_cents ?? l.current_price_cents),
                bid_count: Number(env.payload.bid_count ?? l.bid_count),
              };
            }
            if (env.type === "lot_closed") return { ...l, status: "closed" };
            if (env.type === "lot_started") return { ...l, status: "live" };
            return l;
          }),
        );
      },
    });
    return () => sock.close();
  }, []);

  const targetIso = lot?.status === "upcoming" ? lot.starts_at : lot?.ends_at || null;
  const remainingMs = useCountdown(targetIso, serverOffsetMs, 250);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const isFinal30s = lot?.status === "live" && remainingMs > 0 && remainingMs <= 30_000;
  const isFinal10s = lot?.status === "live" && remainingMs > 0 && remainingMs <= 10_000;

  useEffect(() => {
    if (!isFinal10s || !isVitrineFocus) {
      lastTickSecRef.current = null;
      return;
    }
    if (lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      audioEngine.watchTick(remainingSec <= 3);
    }
  }, [isFinal10s, isVitrineFocus, remainingSec]);

  const handleToggleWatch = async () => {
    if (!lot) return;
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in to watch lots", message: "Use the Quick Demo Switcher at top-right." });
      return;
    }
    audioEngine.unlock();
    audioEngine.click();
    const prev = lot.is_watched;
    setLot({ ...lot, is_watched: !prev });
    try {
      const res = await apiRequest<{ is_watched: boolean }>(`/api/v1/lots/${lot.id}/watchlist`, { method: "POST" });
      setLot((curr) => (curr ? { ...curr, is_watched: res.is_watched } : curr));
    } catch {
      setLot((curr) => (curr ? { ...curr, is_watched: prev } : curr));
    }
  };

  const submitBidAmount = async (amountCents: number, isProxy: boolean) => {
    if (!lot) return;
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in to bid", message: "Use the Demo Switcher in the top-right HUD." });
      return;
    }
    audioEngine.unlock();
    setBidError(null);
    setSubmitting(true);

    const requestId = `cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (!isProxy) {
      setBids((prev) => [
        {
          id: requestId,
          lot_id: lot.id,
          sequence_no: (bids[0]?.sequence_no || 0) + 1,
          amount_cents: amountCents,
          bidder_handle: user.paddle_handle,
          status: "pending",
          is_auto: false,
          triggered_soft_close: false,
          is_mine: true,
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }

    try {
      const res = await apiRequest<PlaceBidResponse>(`/api/v1/lots/${lot.id}/bids`, {
        method: "POST",
        headers: { "Idempotency-Key": requestId },
        body: JSON.stringify({ amount_cents: amountCents, is_proxy: isProxy, client_request_id: requestId }),
      });
      setBids((prev) => prev.filter((b) => b.id !== requestId));
      setLot((prev) =>
        prev
          ? {
              ...prev,
              current_price_cents: res.current_price_cents,
              min_next_bid_cents: res.min_next_bid_cents,
              high_bidder_handle: res.high_bidder_handle,
              you_are_leading: res.you_are_leading,
              bid_count: res.bid_count,
              reserve_status: res.reserve_status,
              my_proxy_max_cents: res.my_proxy_max_cents,
              ends_at: res.ends_at,
              extension_count: res.extension_count,
            }
          : prev,
      );
      setCustomAmount(String(res.min_next_bid_cents / 100));
      if (res.outcome === "outbid_by_proxy") {
        audioEngine.outbidAlert();
        setBidError(res.message);
        pushToast({ tone: "danger", title: "Outbid by Existing Proxy", message: res.message });
      } else {
        audioEngine.bidChime(true);
        pushToast({ tone: "gold", title: isProxy ? "Proxy Protection Updated" : "Bid Confirmed", message: res.message });
      }
    } catch (err) {
      setBids((prev) => prev.filter((b) => b.id !== requestId));
      const msg = err instanceof ApiError ? err.message : "Bid rejected.";
      setBidError(msg);
      audioEngine.outbidAlert();
      pushToast({ tone: "danger", title: "Bid Not Accepted", message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const displayPrice = lot ? (lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents) : 0;
  const inc = getIncrementCents(displayPrice);
  const quickAmounts = lot
    ? [lot.min_next_bid_cents, lot.min_next_bid_cents + inc, lot.min_next_bid_cents + inc * 2, lot.min_next_bid_cents + inc * 4]
    : [];

  return (
    <div className="fixed inset-0 h-screen w-screen overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] select-none">
      {/* LAYER 0: PERSISTENT FULL-BLEED 3D WEBGL GLASS VITRINE */}
      <div className="absolute inset-0 z-0">
        {lot && (
          <GlassVitrineCanvas
            lotKey={lot.id}
            category={lot.category}
            variant={lot.model_variant}
            palette={lot.model_palette}
            modelUrl={lot.model_url}
            annotations={lot.annotations}
            theme={theme}
            xray={xray && isVitrineFocus}
            explode={explode && isVitrineFocus}
            labels={labels && isVitrineFocus}
            autoRotate={autoRotate}
            resetSignal={resetSignal}
          />
        )}
      </div>

      {/* LAYER 1: FLOATING TOP GLASS BAR */}
      <StudioTopBar />

      {/* LAYER 2-4: CONCEPT 6 FLOATING GLASS HUD PANELS (on / and /lots/:id) */}
      {isVitrineFocus && lot && (
        <>
          {/* LEFT HUD: Lot Metadata + Live Ledger / Provenance / Condition */}
          <aside className="hidden lg:flex flex-col gap-3 fixed top-[74px] bottom-[152px] left-5 z-20 w-[312px]">
            <div className="glass-hud-strong rounded-2xl p-4 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10.5px] text-champagne">{lot.lot_number}</span>
                  <StatusPill status={lot.status} />
                </div>
                <span className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[var(--text-muted)] uppercase">
                  {wsStatus === "connected" ? <Wifi className="w-3 h-3 text-champagne" /> : <WifiOff className="w-3 h-3 text-red-400" />}
                  {wsStatus === "connected" ? "Live" : wsStatus}
                </span>
              </div>

              <div>
                <h1 className="font-serif text-2xl leading-tight text-[var(--text-primary)]">{lot.title}</h1>
                <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 line-clamp-2">{lot.subtitle}</p>
              </div>
              <div className="text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)] flex items-center gap-2">
                <span>{categoryLabel(lot.category)}</span>
                <span>·</span>
                <span className="font-mono">{lot.year_label}</span>
              </div>
            </div>

            {/* Tabbed Ledger / Provenance / Condition */}
            <div className="glass-hud-strong rounded-2xl flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="grid grid-cols-3 border-b border-[var(--border-subtle)] px-1 pt-1">
                {(["ledger", "provenance", "condition"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      audioEngine.click();
                      setLeftTab(t);
                    }}
                    className={`py-2 text-[9.5px] uppercase tracking-[0.14em] border-b-2 transition-colors ${
                      leftTab === t ? "border-champagne text-champagne font-medium" : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              <div className="overflow-y-auto flex-1 select-text">
                {leftTab === "ledger" && (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {bids.length === 0 ? (
                      <div className="p-5 text-center text-xs text-[var(--text-muted)]">
                        Opening bid <span className="font-mono text-[var(--text-primary)]">{formatUsd(lot.starting_price_cents)}</span>
                      </div>
                    ) : (
                      bids.map((b) => (
                        <div
                          key={b.id}
                          className={`px-3.5 py-2 flex items-center justify-between text-xs ${
                            b.status === "pending" ? "opacity-55" : b.is_mine ? "bg-champagne/10" : ""
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-mono text-[10.5px] text-[var(--text-primary)] flex items-center gap-1">
                              <span>{b.bidder_handle}</span>
                              {b.is_auto && <span className="text-[8px] px-1 rounded bg-white/10 text-champagne uppercase">Auto</span>}
                              {b.triggered_soft_close && <span className="text-[8px] px-1 rounded bg-bordeaux-rich text-champagne">+2m</span>}
                            </div>
                            <div className="text-[9.5px] text-[var(--text-muted)]">
                              {b.status === "pending" ? "Confirming…" : b.status === "outbid_by_proxy" ? "Outbid by proxy" : formatRelativeTime(b.created_at)}
                            </div>
                          </div>
                          <div className={`font-mono text-xs tabular-nums ${b.status === "outbid_by_proxy" ? "line-through text-[var(--text-muted)]" : ""}`}>
                            {formatUsd(b.amount_cents)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {leftTab === "provenance" && (
                  <div className="p-4 space-y-4">
                    <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">{lot.description}</p>
                    <div className="border-l border-champagne/40 pl-3.5 space-y-3">
                      {lot.provenance_events.map((ev) => (
                        <div key={ev.id} className="relative">
                          <span className="absolute -left-[19px] top-1 w-2 h-2 rounded-full bg-bordeaux-rich border border-champagne" />
                          <div className="font-mono text-[10px] text-champagne">{ev.year_label}</div>
                          <div className="text-xs font-medium text-[var(--text-primary)]">{ev.title}</div>
                          <div className="text-[10px] text-[var(--text-muted)]">{ev.location}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {leftTab === "condition" && (
                  <div className="p-4 space-y-3">
                    {lot.primary_image_url && (
                      <img src={lot.primary_image_url} alt={lot.title} className="w-full h-36 object-cover rounded-lg border border-[var(--border-subtle)]" />
                    )}
                    <div className="flex items-start gap-2 rounded-lg p-2.5 bg-champagne/10 border border-champagne/30">
                      <ShieldCheck className="w-4 h-4 text-champagne shrink-0 mt-0.5" />
                      <div>
                        <div className="text-[10.5px] font-medium text-champagne">{lot.condition_grade}</div>
                        <div className="text-[9.5px] font-mono text-[var(--text-secondary)]">{lot.authenticity_cert}</div>
                      </div>
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">{lot.condition_notes}</p>
                  </div>
                )}
              </div>
            </div>
          </aside>

          {/* RIGHT HUD: Live Countdown, Current Bid, Quick Increments, Proxy, Watchlist */}
          <aside className="hidden lg:flex flex-col fixed top-[74px] right-5 z-20 w-[312px]">
            <div
              className={`glass-hud-strong rounded-2xl p-4 space-y-3.5 border ${
                softCloseFlash ? "border-champagne animate-soft-close" : "border-[var(--border-subtle)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="editorial-label text-[var(--text-muted)]">
                    {lot.status === "closed" ? "Hammer" : lot.bid_count > 0 ? "Current Bid" : "Opening"}
                  </div>
                  <div className="font-mono text-2xl font-medium tabular-nums text-[var(--text-primary)] mt-0.5">
                    {formatUsd(displayPrice)}
                  </div>
                  <div className="mt-0.5"><ReserveBadge status={lot.reserve_status} /></div>
                </div>
                <div className="text-right">
                  <div className="editorial-label text-[var(--text-muted)] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-champagne" />
                    {lot.status === "upcoming" ? "Opens" : lot.status === "closed" ? "Closed" : "Timer"}
                  </div>
                  <div className={`font-mono text-lg tabular-nums mt-0.5 ${isFinal30s ? "text-champagne animate-pulse font-semibold" : ""}`}>
                    {lot.status === "closed" ? "CLOSED" : formatCountdown(remainingMs)}
                  </div>
                  {lot.extension_count > 0 && (
                    <div className="text-[9px] font-mono text-champagne uppercase">Soft-Close +{lot.extension_count}</div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex-1 flex items-center justify-between text-[10.5px] px-2.5 py-1.5 rounded-lg bg-white/5 border border-[var(--border-subtle)]">
                  <span className="text-[var(--text-muted)]">Leader</span>
                  <span className="font-mono inline-flex items-center gap-1">
                    {lot.you_are_leading && <CheckCircle2 className="w-3 h-3 text-champagne" />}
                    {lot.status === "closed" ? lot.winner_handle || "Unsold" : lot.high_bidder_handle || "—"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleToggleWatch}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center border transition-colors ${
                    lot.is_watched ? "border-champagne/60 bg-bordeaux-rich/70 text-champagne" : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-champagne"
                  }`}
                  title="Watchlist"
                >
                  <Heart className={`w-3.5 h-3.5 ${lot.is_watched ? "fill-champagne" : ""}`} />
                </button>
              </div>

              {lot.my_proxy_max_cents && lot.status === "live" && (
                <div className="flex items-center justify-between text-[10.5px] px-2.5 py-1.5 rounded-lg bg-bordeaux/45 border border-champagne/35">
                  <span className="inline-flex items-center gap-1 text-champagne-light">
                    <Sparkles className="w-3 h-3" /> Proxy Ceiling
                  </span>
                  <span className="font-mono text-champagne">{formatUsd(lot.my_proxy_max_cents)}</span>
                </div>
              )}

              {lot.status === "live" ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 p-0.5 rounded-lg bg-black/30 border border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.click();
                        setBidMode("direct");
                      }}
                      className={`py-1.5 rounded-md text-[10px] uppercase tracking-[0.12em] ${
                        bidMode === "direct" ? "bg-bordeaux-rich text-alabaster font-medium" : "text-[var(--text-muted)]"
                      }`}
                    >
                      Direct
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        audioEngine.click();
                        setBidMode("proxy");
                      }}
                      className={`py-1.5 rounded-md text-[10px] uppercase tracking-[0.12em] ${
                        bidMode === "proxy" ? "bg-bordeaux-rich text-alabaster font-medium" : "text-[var(--text-muted)]"
                      }`}
                    >
                      Proxy Max
                    </button>
                  </div>

                  {bidMode === "direct" && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {quickAmounts.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          disabled={submitting || lot.is_own_lot}
                          onClick={() => submitBidAmount(amt, false)}
                          className="py-1.5 rounded-lg border border-[var(--border-subtle)] hover:border-champagne/60 hover:bg-champagne/10 font-mono text-[11px] tabular-nums disabled:opacity-45"
                        >
                          {formatUsd(amt)}
                        </button>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const cents = parseDollarsToCents(customAmount);
                      if (!cents) {
                        setBidError("Enter a valid dollar amount.");
                        return;
                      }
                      submitBidAmount(cents, bidMode === "proxy");
                    }}
                    className="space-y-2"
                  >
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-champagne">$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={customAmount}
                        onChange={(e) => setCustomAmount(e.target.value)}
                        className="w-full pl-7 pr-3 py-2 rounded-lg bg-black/35 border border-[var(--border-subtle)] focus:border-champagne/60 font-mono text-xs tabular-nums outline-none"
                      />
                    </div>
                    {bidError && (
                      <div className="text-[10.5px] text-red-300 bg-red-950/40 border border-red-700/35 rounded-md px-2 py-1.5">
                        {bidError}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={submitting || lot.is_own_lot}
                      className="w-full py-2.5 rounded-lg bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-[11px] font-medium uppercase tracking-[0.15em] border border-champagne/50 transition-colors disabled:opacity-45"
                    >
                      {lot.is_own_lot ? "Your Lot" : !user ? "Sign In to Bid" : submitting ? "Confirming…" : bidMode === "proxy" ? "Set Proxy Max" : "Place Live Bid"}
                    </button>
                  </form>
                  <div className="text-[9.5px] text-[var(--text-muted)] text-center font-mono">
                    Est. {formatEstimateRange(lot.estimate_low_cents, lot.estimate_high_cents)} · 20% BP
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[var(--text-secondary)] bg-white/5 rounded-lg p-3 border border-[var(--border-subtle)]">
                  {lot.status === "upcoming"
                    ? "Preview this sculpture in 3D before live bidding opens."
                    : `Auction closed${lot.winner_handle ? ` — won by ${lot.winner_handle}` : " (below reserve)"}.`}
                </div>
              )}
            </div>
          </aside>

          {/* MOBILE COMPACT BID STRIP (below lg) */}
          <div className="lg:hidden fixed bottom-[156px] left-3 right-3 z-20 glass-hud-strong rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 border border-champagne/35">
            <div className="min-w-0">
              <div className="text-[9.5px] font-mono text-champagne truncate">
                {lot.lot_number} · {lot.status === "live" ? formatCountdown(remainingMs) : lot.status.toUpperCase()}
              </div>
              <div className="font-mono text-lg tabular-nums leading-tight">{formatUsd(displayPrice)}</div>
            </div>
            {lot.status === "live" && (
              <button
                type="button"
                disabled={submitting || lot.is_own_lot}
                onClick={() => submitBidAmount(lot.min_next_bid_cents, false)}
                className="px-3.5 py-2 rounded-full bg-bordeaux-rich text-alabaster text-[10.5px] font-medium uppercase tracking-[0.12em] border border-champagne/50 shrink-0"
              >
                Bid {formatUsd(lot.min_next_bid_cents)}
              </button>
            )}
          </div>

          {/* BOTTOM HUD: Inspection Toolbar + 12-Lot 3D Vitrine Carousel Dock */}
          <div className="fixed bottom-3 left-3 right-3 z-20 flex flex-col items-center gap-2 pointer-events-none">
            <div className="pointer-events-auto">
              <VitrineHud
                xray={xray}
                explode={explode}
                labels={labels}
                autoRotate={autoRotate}
                onToggleXray={() => setXray((v) => !v)}
                onToggleExplode={() => setExplode((v) => !v)}
                onToggleLabels={() => setLabels((v) => !v)}
                onToggleAutoRotate={() => setAutoRotate((v) => !v)}
                onResetCamera={() => setResetSignal((n) => n + 1)}
              />
            </div>
            <div className="pointer-events-auto w-full flex justify-center">
              <VitrineCarouselDock
                lots={catalogLots}
                activeLotId={lot.id}
                onSelectLot={(picked) => {
                  setActiveLotId(picked.id);
                  if (routeLotId) navigate(`/lots/${picked.id}`);
                }}
              />
            </div>
          </div>
        </>
      )}

      {/* LAYER 5: GLASS OVERLAY DRAWERS FOR SECONDARY ROUTES (/catalog, /dashboard, /consignor, /admin, /login) */}
      {!isVitrineFocus && (
        <div className="fixed inset-0 z-30 pt-20 pb-5 px-3 md:px-6 bg-black/45 backdrop-blur-md flex justify-center items-start overflow-y-auto">
          <div className="relative w-full max-w-[1400px] glass-hud-strong rounded-2xl border border-[var(--border-gold)] shadow-glass max-h-[calc(100vh-6.2rem)] overflow-y-auto select-text">
            <button
              type="button"
              onClick={() => {
                audioEngine.click();
                navigate(activeLotId ? `/lots/${activeLotId}` : "/");
              }}
              className="sticky top-3 float-right mr-3 mt-3 z-20 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black/60 hover:bg-bordeaux-rich border border-champagne/45 text-[10px] uppercase tracking-[0.14em] text-alabaster transition-colors"
              title="Close overlay and return to 3D Vitrine"
            >
              <X className="w-3.5 h-3.5" /> Vitrine
            </button>
            <div className="clear-none">{children}</div>
          </div>
        </div>
      )}
    </div>
  );
}
