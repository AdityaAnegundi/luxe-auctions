import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Box,
  ChevronRight,
  Gavel,
  Hand,
  Image as ImageIcon,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Square,
  Wifi,
  WifiOff,
} from "lucide-react";
import { ApiError, apiRequest } from "../lib/api";
import { audioEngine } from "../lib/audioEngine";
import { formatCountdown, formatUsd } from "../lib/format";
import { ResilientSocket, type WsStatus } from "../lib/ws";
import type {
  EveningSaleCallStage,
  EveningSaleState,
  PlaceBidResponse,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useCurrency } from "../context/CurrencyContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";
import { useCountdown } from "../hooks/useCountdown";
import { VitrineErrorBoundary } from "../components/vitrine/VitrineErrorBoundary";
import { ReserveBadge, StatusPill } from "../components/catalog/StatusPill";

const GlassVitrineCanvas = lazy(() =>
  import("../components/vitrine/GlassVitrineCanvas").then((m) => ({ default: m.GlassVitrineCanvas })),
);

interface FeedItem {
  id: string;
  label: string;
  detail: string;
  tone: "gold" | "bordeaux" | "neutral";
  ts: string;
}

const CALL_META: Record<
  EveningSaleCallStage,
  { title: string; subtitle: string; badgeCls: string; urgent: boolean }
> = {
  on_the_block: {
    title: "ON THE BLOCK",
    subtitle: "Floor, telephone & digital paddles open",
    badgeCls: "bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-gold)]",
    urgent: false,
  },
  going_once: {
    title: "GOING ONCE",
    subtitle: "First call from the Geneva rostrum",
    badgeCls: "bg-[var(--accent-gold)]/18 text-[var(--accent-gold-ink)] border-[var(--accent-gold)]",
    urgent: false,
  },
  going_twice: {
    title: "GOING TWICE",
    subtitle: "Second call — final bids invited",
    badgeCls: "bg-[var(--accent-bordeaux)]/85 text-[#F6F2EB] border-[var(--accent-gold)]",
    urgent: true,
  },
  fair_warning: {
    title: "FAIR WARNING",
    subtitle: "Gavel poised — last instant to raise paddle",
    badgeCls: "bg-[var(--accent-bordeaux)] text-[#DFC89B] border-[#DFC89B] animate-pulse",
    urgent: true,
  },
  hammer_down: {
    title: "HAMMER DOWN — SOLD",
    subtitle: "Settled atomically with escrow & SHA-256 certificate",
    badgeCls: "bg-[var(--accent-gold)] text-[#141416] border-[var(--accent-gold)]",
    urgent: false,
  },
  passed: {
    title: "PASSED — PRIVATE TREATY",
    subtitle: "Lot closed below reserve — open for Private Treaty negotiation",
    badgeCls: "bg-[var(--bg-subtle)] text-[var(--accent-bordeaux)] border-[var(--accent-bordeaux)]/45",
    urgent: false,
  },
};

export function EveningSalePage() {
  const { user } = useAuth();
  const { currency, formatMoney, formatRange } = useCurrency();
  const { theme } = useTheme();
  const { pushToast } = useToast();

  const [state, setState] = useState<EveningSaleState | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
  const [viewMode, setViewMode] = useState<"studio" | "vitrine">("studio");
  const [xray, setXray] = useState(false);
  const [bidBusy, setBidBusy] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [paddleFlash, setPaddleFlash] = useState<{
    handle: string;
    amountCents: number;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [needsMfaPrompt, setNeedsMfaPrompt] = useState(false);
  const [feed, setFeed] = useState<FeedItem[]>([]);

  const loadState = useCallback(async () => {
    try {
      const data = await apiRequest<EveningSaleState>("/api/v1/evening-sale/state");
      setState(data);
      const initialFeed: FeedItem[] = (data.recent_events || []).slice(0, 8).map((ev) => ({
        id: ev.id,
        label: ev.action.replace("evening_sale.", "").replace(".", " ").toUpperCase(),
        detail:
          (ev.metadata?.label as string) ||
          (ev.metadata?.lot_number as string) ||
          "Saleroom activity recorded",
        tone: ev.action.includes("closed") || ev.action.includes("call") ? "bordeaux" : "neutral",
        ts: ev.created_at,
      }));
      setFeed(initialFeed);
      window.dispatchEvent(new Event("luxe:evening-sale-updated"));
    } catch {
      // ignore transient errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadState();
  }, [loadState]);

  useEffect(() => {
    const socket = new ResilientSocket({
      path: "/ws/evening-sale",
      onStatus: setWsStatus,
      onMessage: (env) => {
        const payload = (env.payload || {}) as Record<string, unknown>;
        if (env.type === "stage_call") {
          const callStage = (payload.call_stage as EveningSaleCallStage) || "on_the_block";
          audioEngine.auctioneerCall(callStage);
          loadState();
          setFeed((prev) => [
            {
              id: `${Date.now()}-call`,
              label: (payload.label as string) || callStage.toUpperCase(),
              detail: "Auctioneer Stage Call",
              tone: callStage === "fair_warning" || callStage === "going_twice" ? "bordeaux" : "gold",
              ts: env.server_now,
            },
            ...prev.slice(0, 11),
          ]);
        } else if (env.type === "paddle_raised") {
          const handle = String(payload.paddle_handle || "Paddle");
          const amountCents = Number(payload.current_price_cents || 0);
          audioEngine.bidChime(false);
          setPaddleFlash({ handle, amountCents });
          window.setTimeout(() => setPaddleFlash(null), 2600);
          setState((prev) => {
            if (!prev || !prev.active_lot) return prev;
            if (prev.active_lot.id !== String(payload.lot_id || env.lot_id || "")) return prev;
            return {
              ...prev,
              session: prev.session
                ? {
                    ...prev.session,
                    call_stage: (payload.call_stage as EveningSaleCallStage) || "on_the_block",
                  }
                : prev.session,
              active_lot: {
                ...prev.active_lot,
                current_price_cents: amountCents,
                min_next_bid_cents: Number(
                  payload.min_next_bid_cents || prev.active_lot.min_next_bid_cents,
                ),
                bid_count: Number(payload.bid_count || prev.active_lot.bid_count),
                high_bidder_handle: handle,
                reserve_status:
                  (payload.reserve_status as EveningSaleState["active_lot"] extends null
                    ? never
                    : NonNullable<EveningSaleState["active_lot"]>["reserve_status"]) ||
                  prev.active_lot.reserve_status,
                ends_at: (payload.ends_at as string) || prev.active_lot.ends_at,
                extension_count: Number(
                  payload.extension_count ?? prev.active_lot.extension_count,
                ),
              },
            };
          });
          setFeed((prev) => [
            {
              id: `${Date.now()}-paddle`,
              label: `PADDLE ${handle}`,
              detail: `Bid advanced to ${formatUsd(amountCents)}`,
              tone: "gold",
              ts: env.server_now,
            },
            ...prev.slice(0, 11),
          ]);
        } else if (env.type === "lot_advanced") {
          audioEngine.lotSwitch();
          loadState();
          setSimRunning(false);
        } else if (env.type === "session_status") {
          loadState();
          setSimRunning(false);
        }
      },
    });
    return () => socket.close();
  }, [loadState]);

  const activeLot = state?.active_lot || null;
  const session = state?.session || null;
  const remainingMs = useCountdown(activeLot?.ends_at || null);
  const callStage: EveningSaleCallStage = session?.call_stage || "on_the_block";
  const callInfo = CALL_META[callStage] || CALL_META.on_the_block;

  const handleAdminAction = async (
    endpoint: string,
    body?: Record<string, unknown>,
    cue?: EveningSaleCallStage,
  ) => {
    if (!user) return;
    audioEngine.unlock();
    if (cue) audioEngine.auctioneerCall(cue);
    else audioEngine.click();
    setAdminBusy(true);
    try {
      const next = await apiRequest<EveningSaleState>(endpoint, {
        method: "POST",
        body: body ? JSON.stringify(body) : undefined,
      });
      setState(next);
      window.dispatchEvent(new Event("luxe:evening-sale-updated"));
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Auctioneer Action Blocked",
        message: err instanceof ApiError ? err.message : "Could not update evening sale",
      });
    } finally {
      setAdminBusy(false);
    }
  };

  const handleRaisePaddle = async () => {
    if (!activeLot) return;
    if (!user) {
      pushToast({
        tone: "gold",
        title: "Sign in to raise your paddle",
        message: "Use the Demo Switcher in the top bar to place live bids.",
      });
      return;
    }
    audioEngine.unlock();
    setBidBusy(true);
    try {
      const headers: Record<string, string> = {};
      if (mfaCode.trim()) headers["X-MFA-Code"] = mfaCode.trim();
      const res = await apiRequest<PlaceBidResponse>(`/api/v1/lots/${activeLot.id}/bids`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          amount_cents: activeLot.min_next_bid_cents,
          is_proxy: false,
          client_request_id: `evening-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        }),
      });
      audioEngine.bidChime(true);
      setNeedsMfaPrompt(false);
      setMfaCode("");
      pushToast({
        tone: "gold",
        title: "Paddle Recognized",
        message: `${user.paddle_handle} leads at ${formatMoney(res.current_price_cents)}`,
      });
      await loadState();
    } catch (err) {
      if (err instanceof ApiError && err.message.toLowerCase().includes("mfa")) {
        setNeedsMfaPrompt(true);
      }
      pushToast({
        tone: "danger",
        title: "Bid Rejected",
        message: err instanceof ApiError ? err.message : "Could not register paddle",
      });
    } finally {
      setBidBusy(false);
    }
  };

  const toggleSimulator = async () => {
    if (!activeLot || !user) return;
    audioEngine.unlock();
    audioEngine.click();
    const action = simRunning ? "stop" : "start";
    try {
      await apiRequest(`/api/lots/${activeLot.id}/simulate`, {
        method: "POST",
        body: JSON.stringify({ action, intensity: "competitive" }),
      });
      setSimRunning(!simRunning);
      pushToast({
        tone: "gold",
        title: simRunning ? "Saleroom Simulator Paused" : "Rival Saleroom Paddles Active",
        message: simRunning
          ? "Automated Geneva/Tokyo/London bidders stood down."
          : "Automated desks are now bidding against the floor.",
      });
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Simulator Error",
        message: err instanceof ApiError ? err.message : "Unable to control simulator",
      });
    }
  };

  const isSaleLive = session?.status === "live";

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] pt-20 pb-20">
      <div className="max-w-7xl mx-auto px-4 md:px-8 space-y-6">
        {/* TOP HEADER & STAGE STATUS BANNER */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-[0.16em] border ${
                  isSaleLive
                    ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)]"
                    : "bg-[var(--bg-elevated)] text-[var(--text-muted)] border-[var(--border-subtle)]"
                }`}
              >
                <Radio className={`w-3 h-3 ${isSaleLive ? "animate-pulse text-[#DFC89B]" : ""}`} />
                {isSaleLive ? "Evening Sale Live" : session?.status === "ended" ? "Sale Concluded" : "Saleroom Standing By"}
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-[var(--text-muted)]">
                {wsStatus === "connected" ? (
                  <>
                    <Wifi className="w-3 h-3 text-[var(--accent-gold-ink)]" /> Stage WS Live
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3" /> {wsStatus}
                  </>
                )}
              </span>
            </div>
            <h1 className="font-serif text-3xl md:text-5xl text-[var(--text-primary)] mt-2">
              {session?.title || "Geneva Autumn Evening Sale"}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {user?.role === "admin" && (
              <>
                {!isSaleLive ? (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => handleAdminAction("/api/v1/evening-sale/start", { title: "Geneva Autumn Evening Sale" }, "on_the_block")}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] border border-[var(--accent-gold)] text-[11px] font-mono uppercase tracking-[0.16em] transition-colors"
                  >
                    <Gavel className="w-3.5 h-3.5 text-[#DFC89B]" />
                    Commence Live Evening Sale
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => handleAdminAction("/api/v1/evening-sale/stop")}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10.5px] font-mono uppercase tracking-[0.14em] hover:bg-[var(--danger-bg)] transition-colors"
                  >
                    <Square className="w-3 h-3" /> End Sale
                  </button>
                )}
              </>
            )}
            <Link
              to="/catalog"
              className="px-4 py-2 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10.5px] font-mono uppercase tracking-[0.14em] text-[var(--text-secondary)]"
            >
              Full Catalogue
            </Link>
          </div>
        </div>

        {/* STAGE CONTENT */}
        {loading ? (
          <div className="p-16 text-center rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-serif text-2xl text-[var(--text-muted)]">
            Preparing Saleroom Rostrum…
          </div>
        ) : !activeLot || !isSaleLive ? (
          <div className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-10 md:p-14 text-center space-y-5">
            <div className="w-12 h-12 mx-auto rounded-full bg-[var(--accent-bordeaux)]/15 border border-[var(--border-gold)] flex items-center justify-center">
              <Gavel className="w-5 h-5 text-[var(--accent-bordeaux)]" />
            </div>
            <h2 className="font-serif text-3xl text-[var(--text-primary)]">
              {session?.status === "ended"
                ? "This Evening Sale session has concluded."
                : "The Geneva Rostrum is ready for opening gavel."}
            </h2>
            <p className="max-w-xl mx-auto text-sm text-[var(--text-secondary)]">
              {user?.role === "admin"
                ? "Click Commence Live Evening Sale above to queue live catalogue lots onto the block with real-time synchronized stage calls, escalating Web Audio bells, and atomic hammer settlement."
                : "Switch to House Admin via the top-bar Demo Switcher to call lots from the rostrum, or remain on this channel to receive live auctioneer broadcasts."}
            </p>
            {user?.role === "admin" && (
              <button
                type="button"
                disabled={adminBusy}
                onClick={() => handleAdminAction("/api/v1/evening-sale/start", { title: "Geneva Autumn Evening Sale" }, "on_the_block")}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)] text-xs font-mono uppercase tracking-[0.16em]"
              >
                <Sparkles className="w-4 h-4 text-[#DFC89B]" /> Launch Evening Sale Now
              </button>
            )}
          </div>
        ) : (
          <>
            {/* BOLD AUCTIONEER CALL MARQUEE */}
            <div
              className={`rounded-sm border px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-all ${callInfo.badgeCls}`}
            >
              <div className="flex items-center gap-3">
                <Gavel className="w-5 h-5 shrink-0" />
                <div>
                  <div className="text-xs font-mono uppercase tracking-[0.22em] font-semibold">
                    {callInfo.title}
                  </div>
                  <div className="text-[11px] opacity-85">{callInfo.subtitle}</div>
                </div>
              </div>
              <div className="text-right font-mono text-[11px] uppercase tracking-[0.14em]">
                Lot {session.current_index + 1} of {session.lot_queue.length} · {activeLot.lot_number}
              </div>
            </div>

            {/* MAIN STAGE GRID */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* LEFT: HERO STAGE VISUAL (STUDIO OR 3D VITRINE) */}
              <div className="lg:col-span-7 space-y-4">
                <div className="relative rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-hidden aspect-[4/3]">
                  {viewMode === "vitrine" ? (
                    <VitrineErrorBoundary
                      fallbackImageUrl={activeLot.primary_image_url}
                      title={activeLot.title}
                    >
                      <Suspense
                        fallback={
                          <div className="w-full h-full flex items-center justify-center font-serif text-xl text-[var(--text-muted)]">
                            Initializing 3D Glass Vitrine…
                          </div>
                        }
                      >
                        <GlassVitrineCanvas
                          lotKey={activeLot.id}
                          category={activeLot.category}
                          variant={activeLot.model_variant}
                          palette={activeLot.model_palette}
                          modelUrl={null}
                          annotations={activeLot.annotations || []}
                          theme={theme}
                          xray={xray}
                          explode={false}
                          labels={false}
                          autoRotate
                          resetSignal={0}
                        />
                      </Suspense>
                    </VitrineErrorBoundary>
                  ) : (
                    <img
                      src={activeLot.primary_image_url || "/static/images/lot-01-patek.jpg"}
                      alt={activeLot.title}
                      className="w-full h-full object-cover"
                    />
                  )}

                  {/* PADDLE RAISE FLASH OVERLAY */}
                  {paddleFlash && (
                    <div className="absolute top-4 left-4 right-4 z-20 px-4 py-2.5 rounded-sm bg-[var(--accent-bordeaux)]/95 text-[#F6F2EB] border border-[var(--accent-gold)] flex items-center justify-between shadow-lg animate-bounce">
                      <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.16em]">
                        <Hand className="w-4 h-4 text-[#DFC89B]" />
                        Paddle Raised · {paddleFlash.handle}
                      </div>
                      <span className="font-serif text-lg text-[#DFC89B]">
                        {formatMoney(paddleFlash.amountCents)}
                      </span>
                    </div>
                  )}

                  {/* STUDIO vs 3D VITRINE TOGGLE */}
                  <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1.5 glass-hud px-2 py-1 rounded-full">
                    <button
                      type="button"
                      onClick={() => setViewMode("studio")}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider ${
                        viewMode === "studio"
                          ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      <ImageIcon className="w-3 h-3" /> Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("vitrine")}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-mono uppercase tracking-wider ${
                        viewMode === "vitrine"
                          ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      <Box className="w-3 h-3" /> 3D Vitrine
                    </button>
                    {viewMode === "vitrine" && (
                      <button
                        type="button"
                        onClick={() => setXray((v) => !v)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-mono uppercase ${
                          xray ? "text-[var(--accent-gold-ink)] font-semibold" : "text-[var(--text-muted)]"
                        }`}
                      >
                        X-Ray
                      </button>
                    )}
                  </div>
                </div>

                {/* LOT METADATA STRIP */}
                <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--accent-gold-ink)]">
                      {activeLot.lot_number} · {activeLot.salon_wing} · {activeLot.vault_location}
                    </span>
                    <div className="flex items-center gap-2">
                      <StatusPill status={activeLot.status} />
                      <ReserveBadge status={activeLot.reserve_status} />
                    </div>
                  </div>
                  <h2 className="font-serif text-2xl md:text-3xl text-[var(--text-primary)]">
                    {activeLot.title}
                  </h2>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {activeLot.maker} · {activeLot.year_label} · {activeLot.condition_grade}
                  </p>
                  <div className="pt-1">
                    <Link
                      to={`/lots/${activeLot.id}`}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--accent-gold-ink)] hover:underline"
                    >
                      Open Full Catalogue Dossier & Valuation Comps <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>

              {/* RIGHT: PADDLE CONSOLE, ADMIN DECK & STAGE TAPE */}
              <div className="lg:col-span-5 space-y-5">
                {/* BIDDING CARD */}
                <div className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-6 space-y-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <div className="editorial-label text-[var(--text-muted)]">
                        {activeLot.bid_count > 0 ? "Current Saleroom Bid" : "Opening Ask"}
                      </div>
                      <div className="font-serif text-4xl text-[var(--text-primary)] mt-1">
                        {formatMoney(
                          activeLot.current_price_cents > 0
                            ? activeLot.current_price_cents
                            : activeLot.starting_price_cents,
                        )}
                      </div>
                      {currency !== "USD" && (
                        <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                          Settled in USD ·{" "}
                          {formatUsd(
                            activeLot.current_price_cents > 0
                              ? activeLot.current_price_cents
                              : activeLot.starting_price_cents,
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="editorial-label text-[var(--text-muted)]">Clock</div>
                      <div className="font-mono text-lg text-[var(--text-primary)] mt-1">
                        {activeLot.status === "live" ? formatCountdown(remainingMs) : activeLot.status.toUpperCase()}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 py-3 border-y border-[var(--border-subtle)] text-center">
                    <div>
                      <div className="text-[9.5px] font-mono uppercase text-[var(--text-muted)]">Estimate</div>
                      <div className="text-xs font-mono text-[var(--text-primary)] mt-0.5">
                        {formatRange(activeLot.estimate_low_cents, activeLot.estimate_high_cents)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] font-mono uppercase text-[var(--text-muted)]">Leading</div>
                      <div className="text-xs font-mono text-[var(--accent-gold-ink)] mt-0.5">
                        {activeLot.winner_handle || activeLot.high_bidder_handle || "No Bids"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] font-mono uppercase text-[var(--text-muted)]">Bids</div>
                      <div className="text-xs font-mono text-[var(--text-primary)] mt-0.5">
                        {activeLot.bid_count}
                      </div>
                    </div>
                  </div>

                  {needsMfaPrompt && (
                    <div className="p-3 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-gold)] space-y-1.5">
                      <div className="text-[10px] font-mono uppercase text-[var(--accent-gold-ink)] flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> High-Value TOTP Step-Up Required
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Enter 6-digit authenticator code"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        className="w-full px-3 py-1.5 text-sm font-mono bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-sm"
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={bidBusy || activeLot.status !== "live"}
                    onClick={handleRaisePaddle}
                    className="w-full py-3.5 px-5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] disabled:opacity-45 text-[#F6F2EB] border border-[var(--accent-gold)] font-mono text-xs uppercase tracking-[0.18em] flex items-center justify-center gap-2 transition-colors"
                  >
                    <Hand className="w-4 h-4 text-[#DFC89B]" />
                    {activeLot.status === "live"
                      ? bidBusy
                        ? "Registering Paddle…"
                        : `Raise Paddle · ${formatMoney(activeLot.min_next_bid_cents)}`
                      : `Lot ${activeLot.status.toUpperCase()}`}
                  </button>
                  {currency !== "USD" && activeLot.status === "live" && (
                    <div className="text-center text-[10px] font-mono text-[var(--text-muted)]">
                      Next binding increment settled in USD: {formatUsd(activeLot.min_next_bid_cents)}
                    </div>
                  )}
                </div>

                {/* AUCTIONEER CONTROL DECK (ADMIN) */}
                {user?.role === "admin" ? (
                  <div className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="editorial-label text-[var(--accent-gold-ink)]">
                        Auctioneer Rostrum Deck
                      </span>
                      <button
                        type="button"
                        onClick={toggleSimulator}
                        disabled={activeLot.status !== "live"}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[var(--border-gold)] text-[10px] font-mono uppercase tracking-wider hover:bg-[var(--bg-subtle)] disabled:opacity-45"
                      >
                        {simRunning ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                        {simRunning ? "Stop Rivals" : "Simulate Paddles"}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ["on_the_block", "On The Block"],
                          ["going_once", "Going Once"],
                          ["going_twice", "Going Twice"],
                          ["fair_warning", "Fair Warning"],
                          ["hammer_down", "Hammer Down"],
                          ["passed", "Pass Lot"],
                        ] as [EveningSaleCallStage, string][]
                      ).map(([stageKey, label]) => (
                        <button
                          key={stageKey}
                          type="button"
                          disabled={adminBusy || (activeLot.status !== "live" && (stageKey === "hammer_down" || stageKey === "passed"))}
                          onClick={() =>
                            handleAdminAction(
                              "/api/v1/evening-sale/call",
                              { call_stage: stageKey },
                              stageKey,
                            )
                          }
                          className={`px-3 py-2 rounded-sm text-[10.5px] font-mono uppercase tracking-[0.12em] border transition-colors ${
                            callStage === stageKey
                              ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)]"
                              : stageKey === "hammer_down"
                              ? "border-[var(--accent-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--accent-gold)]/12"
                              : "border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          } disabled:opacity-40`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={adminBusy}
                      onClick={() => handleAdminAction("/api/v1/evening-sale/next-lot", undefined, "on_the_block")}
                      className="w-full py-2.5 rounded-sm bg-[var(--bg-subtle)] hover:bg-[var(--border-subtle)] border border-[var(--border-gold)] text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--text-primary)] flex items-center justify-center gap-1.5"
                    >
                      Advance to Next Lot <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-muted)]">
                    Rostrum controls (Going Once / Going Twice / Fair Warning / Hammer) unlock for{" "}
                    <span className="text-[var(--text-primary)] font-medium">House Admin</span> via the top-bar Demo Switcher.
                  </div>
                )}

                {/* LIVE STAGE TAPE */}
                <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2.5">
                  <div className="editorial-label text-[var(--text-muted)]">Saleroom Floor Log</div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {feed.length === 0 ? (
                      <div className="text-xs text-[var(--text-muted)] py-3">Awaiting rostrum dispatches…</div>
                    ) : (
                      feed.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-start justify-between gap-2 text-xs py-1.5 border-b border-[var(--border-subtle)]/60 last:border-b-0"
                        >
                          <div>
                            <span
                              className={`font-mono text-[10px] uppercase tracking-wider mr-2 ${
                                item.tone === "gold"
                                  ? "text-[var(--accent-gold-ink)]"
                                  : item.tone === "bordeaux"
                                  ? "text-[var(--accent-bordeaux)] font-semibold"
                                  : "text-[var(--text-muted)]"
                              }`}
                            >
                              {item.label}
                            </span>
                            <span className="text-[var(--text-secondary)]">{item.detail}</span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* UPCOMING LOT QUEUE STRIP */}
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <div className="editorial-label text-[var(--text-muted)]">
                Evening Sale Running Order
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(state?.queue_preview || []).map((item, idx) => (
                  <Link
                    key={item.id}
                    to={`/lots/${item.id}`}
                    className={`rounded-sm border p-3 flex items-center gap-3 transition-colors ${
                      item.is_current
                        ? "border-[var(--accent-gold)] bg-[var(--accent-bordeaux)]/8"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-gold)]"
                    }`}
                  >
                    <img
                      src={item.primary_image_url || "/static/images/lot-01-patek.jpg"}
                      alt={item.title}
                      className="w-14 h-14 object-cover rounded-sm shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-mono uppercase text-[var(--accent-gold-ink)]">
                        #{idx + 1} · {item.lot_number} {item.is_current ? "· ON BLOCK" : ""}
                      </div>
                      <div className="font-serif text-sm text-[var(--text-primary)] truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        Est. {formatRange(item.estimate_low_cents, item.estimate_high_cents)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
