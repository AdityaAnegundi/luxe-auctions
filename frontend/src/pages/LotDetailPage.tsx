import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Heart,
  MapPin,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import { audioEngine } from "../lib/audioEngine";
import {
  categoryLabel,
  computeBidHoldCents,
  computeTieredBuyersPremium,
  formatCountdown,
  formatEstimateRange,
  formatRelativeTime,
  formatUsd,
  getIncrementCents,
  parseDollarsToCents,
} from "../lib/format";
import { appendSpatialPin, createSpatialPin } from "../lib/vitrineHelpers";
import { ResilientSocket, type WsStatus } from "../lib/ws";
import type { BidEntry, CatalogListResponse, LotDetail, LotSummary, PlaceBidResponse, SpatialAnnotation } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useCompare } from "../context/CompareContext";
import { useCurrency } from "../context/CurrencyContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";
import { useCountdown } from "../hooks/useCountdown";
import { VitrineErrorBoundary } from "../components/vitrine/VitrineErrorBoundary";
import { VitrineHud } from "../components/vitrine/VitrineHud";
import { ModelUploadPanel } from "../components/vitrine/ModelUploadModal";
import { MacroLoupe } from "../components/ui/MacroLoupe";
import { Modal } from "../components/ui/Modal";

const GlassVitrineCanvas = lazy(() =>
  import("../components/vitrine/GlassVitrineCanvas").then((m) => ({ default: m.GlassVitrineCanvas })),
);
import { ReserveBadge, StatusPill } from "../components/catalog/StatusPill";
import { BidTrajectoryChart } from "../components/analytics/BidTrajectoryChart";
import { ValuationCompsPanel } from "../components/analytics/ValuationCompsPanel";
import { PrivateTreatyDesk } from "../components/treaty/PrivateTreatyDesk";

export function LotDetailPage() {
  const { lotId } = useParams<{ lotId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isComparing, toggleCompare } = useCompare();
  const { formatMoney, formatRange, currency } = useCurrency();
  const { theme } = useTheme();
  const { pushToast } = useToast();

  const [lot, setLot] = useState<LotDetail | null>(null);
  const [nextLot, setNextLot] = useState<LotSummary | null>(null);
  const [bids, setBids] = useState<BidEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");

  // 3D Glass Vitrine controls
  const [xray, setXray] = useState(false);
  const [explode, setExplode] = useState(false);
  const [labels, setLabels] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);

  // Live Bidding & Proxy Max Desk
  const [bidMode, setBidMode] = useState<"direct" | "proxy">("direct");
  const [customAmount, setCustomAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [bidError, setBidError] = useState<string | null>(null);
  const [bidErrorCode, setBidErrorCode] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [softCloseFlash, setSoftCloseFlash] = useState(false);

  // Solo-Demo Saleroom Bot Simulator state
  const [simRunning, setSimRunning] = useState(false);
  const [simIntensity, setSimIntensity] = useState<"calm" | "competitive" | "fierce">("competitive");
  const [simBusy, setSimBusy] = useState(false);
  const [dossierTab, setDossierTab] = useState<"dossier" | "valuation">("dossier");

  // 3D Authoring (Raycast Spatial Pins + .GLB Asset Uploader)
  const [authorMode, setAuthorMode] = useState(false);
  const [draftPin, setDraftPin] = useState<[number, number, number] | null>(null);
  const [pinLabel, setPinLabel] = useState("");
  const [pinDetail, setPinDetail] = useState("");
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [editPinLabel, setEditPinLabel] = useState("");
  const [editPinDetail, setEditPinDetail] = useState("");
  const [savingPins, setSavingPins] = useState(false);
  const [modelModalOpen, setModelModalOpen] = useState(false);

  const lastTickSecRef = useRef<number | null>(null);
  const userHandleRef = useRef<string | null>(null);
  userHandleRef.current = user?.paddle_handle || null;

  const loadLot = useCallback(async () => {
    if (!lotId) return;
    setLoading(true);
    setError(null);
    setXray(false);
    setExplode(false);
    setLabels(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const [detail, catalog] = await Promise.all([
        apiRequest<LotDetail>(`/api/v1/lots/${lotId}`),
        apiRequest<CatalogListResponse>("/api/v1/lots?page_size=48&sort=ending_soonest"),
      ]);
      setLot(detail);
      setBids(detail.recent_bids);
      setServerOffsetMs(Date.parse(detail.server_now) - Date.now());
      setCustomAmount(String(detail.min_next_bid_cents / 100));

      const items = catalog.items;
      const idx = items.findIndex((i) => i.id === lotId);
      if (items.length > 1) {
        setNextLot(items[(idx + 1) % items.length]);
      } else {
        setNextLot(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load auction lot.");
    } finally {
      setLoading(false);
    }
  }, [lotId]);

  useEffect(() => {
    loadLot();
  }, [loadLot, user?.id]);

  useEffect(() => {
    if (!lotId) return;
    apiRequest<{ running: boolean; intensity?: string | null }>(`/api/lots/${lotId}/simulate`)
      .then((res) => {
        setSimRunning(Boolean(res.running));
        if (res.intensity === "calm" || res.intensity === "competitive" || res.intensity === "fierce") {
          setSimIntensity(res.intensity);
        }
      })
      .catch(() => {});
  }, [lotId]);

  const toggleSimulator = async () => {
    if (!lot) return;
    audioEngine.unlock();
    audioEngine.click();
    setSimBusy(true);
    try {
      const action = simRunning ? "stop" : "start";
      const res = await apiRequest<{ running: boolean; intensity?: string | null }>(`/api/lots/${lot.id}/simulate`, {
        method: "POST",
        body: JSON.stringify({ action, intensity: simIntensity }),
      });
      setSimRunning(Boolean(res.running));
      pushToast({
        tone: res.running ? "gold" : "neutral",
        title: res.running ? `Saleroom Simulator Active (${simIntensity})` : "Saleroom Simulator Stopped",
        message: res.running
          ? "Virtual paddles from Geneva, Tokyo & London are now competing live."
          : "Automated bidding paused.",
      });
    } catch (err) {
      pushToast({ tone: "danger", title: "Simulator unavailable", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setSimBusy(false);
    }
  };

  // Real-time WebSocket room for this lot
  useEffect(() => {
    if (!lotId) return;
    const sock = new ResilientSocket({
      path: `/ws/lots/${lotId}`,
      onStatus: setWsStatus,
      onMessage: (env) => {
        if (env.server_now) setServerOffsetMs(Date.parse(env.server_now) - Date.now());
        const p = env.payload;
        if (env.type === "snapshot") {
          setLot((prev) =>
            prev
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
            prev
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
              message: "Anti-sniping protection added 2 minutes to the saleroom clock.",
            });
            window.setTimeout(() => setSoftCloseFlash(false), 3200);
          }
        } else if (env.type === "lot_closed") {
          const won = Boolean(userHandleRef.current && p.winner_handle === userHandleRef.current);
          const nextStatus = ((p.status as string) || "closed") as LotDetail["status"];
          setLot((prev) =>
            prev
              ? {
                  ...prev,
                  status: nextStatus,
                  winner_handle: (p.winner_handle as string | null) ?? null,
                  you_won: won,
                  cert_hash: (p.cert_hash as string | null) ?? prev.cert_hash,
                  current_price_cents: Number(p.current_price_cents ?? prev.current_price_cents),
                }
              : prev,
          );
          setSimRunning(false);
          audioEngine.gavelClose(won);
          pushToast({
            tone: won ? "gold" : "neutral",
            title: won ? "Hammer — You Won This Lot!" : "Bidding Closed",
            message: p.sold
              ? `Hammered sold at ${formatUsd(Number(p.current_price_cents || 0))}.`
              : "Lot did not meet reserve.",
          });
        }
      },
    });
    return () => sock.close();
  }, [lotId, pushToast]);

  const targetIso = lot?.status === "upcoming" ? lot.starts_at : lot?.ends_at || null;
  const remainingMs = useCountdown(targetIso, serverOffsetMs, 250);
  const remainingSec = Math.ceil(remainingMs / 1000);
  const isFinal30s = lot?.status === "live" && remainingMs > 0 && remainingMs <= 30_000;
  const isFinal10s = lot?.status === "live" && remainingMs > 0 && remainingMs <= 10_000;

  useEffect(() => {
    if (!isFinal10s) {
      lastTickSecRef.current = null;
      return;
    }
    if (lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      audioEngine.watchTick(remainingSec <= 3);
    }
  }, [isFinal10s, remainingSec]);

  const handleToggleWatch = async () => {
    if (!lot) return;
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in to watch lots", message: "Use the Demo Switcher at top-right." });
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
      pushToast({ tone: "gold", title: "Sign in to bid", message: "Pick a demo collector account in the top bar." });
      return;
    }
    audioEngine.unlock();
    setBidError(null);
    setBidErrorCode(null);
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
      const reqHeaders: Record<string, string> = { "Idempotency-Key": requestId };
      if (mfaCode.trim()) reqHeaders["X-MFA-Code"] = mfaCode.trim();
      const res = await apiRequest<PlaceBidResponse>(`/api/v1/lots/${lot.id}/bids`, {
        method: "POST",
        headers: reqHeaders,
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
        pushToast({
          tone: "gold",
          title: isProxy ? "Proxy Protection Updated" : "Bid Confirmed",
          message: res.message,
        });
      }
    } catch (err) {
      setBids((prev) => prev.filter((b) => b.id !== requestId));
      const msg = err instanceof ApiError ? err.message : "Bid rejected.";
      setBidError(msg);
      setBidErrorCode(err instanceof ApiError ? err.code : null);
      audioEngine.outbidAlert();
      pushToast({ tone: "danger", title: "Bid Not Accepted", message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)]">
        <div className="text-center space-y-2">
          <div className="font-serif text-3xl text-[var(--accent-gold-ink)] animate-pulse">Preparing Lot Dossier…</div>
          <div className="editorial-label text-[var(--text-muted)]">Mounting 3D Glass Vitrine &amp; live socket</div>
        </div>
      </div>
    );
  }

  if (error || !lot) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="font-serif text-4xl">{error || "Lot unavailable"}</h1>
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] text-xs uppercase tracking-[0.15em]"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Lot Map
        </Link>
      </div>
    );
  }

  const displayPrice = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
  const inc = getIncrementCents(displayPrice);
  const quickAmounts = [
    lot.min_next_bid_cents,
    lot.min_next_bid_cents + inc,
    lot.min_next_bid_cents + inc * 2,
    lot.min_next_bid_cents + inc * 4,
  ];
  const bpCalc = computeTieredBuyersPremium(displayPrice);
  const estimatedPremium = bpCalc.totalCents;
  const allInEstimateCents = displayPrice + estimatedPremium;
  const activeHoldCents = computeBidHoldCents(lot.status === "live" ? lot.min_next_bid_cents : displayPrice);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] pt-20 animate-editorial-in">
      {/* PERSISTENT FLOATING "← BACK TO LOT MAP" PILL */}
      <div className="sticky top-[68px] z-30 pointer-events-none px-4 md:px-10 max-w-[1440px] mx-auto mb-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              audioEngine.mapSwitch();
              navigate("/");
            }}
            className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-full glass-hud border border-[var(--border-gold)] text-[10.5px] font-medium uppercase tracking-[0.15em] text-[var(--text-primary)] hover:text-[var(--accent-bordeaux)] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
            Back to Lot Map
          </button>

          <div className="pointer-events-auto flex items-center gap-2 flex-wrap justify-end">
            {lot.status === "live" && (
              <div className="inline-flex items-center gap-1 rounded-full glass-hud p-1 border border-[var(--border-gold)]">
                <select
                  value={simIntensity}
                  onChange={(e) => setSimIntensity(e.target.value as "calm" | "competitive" | "fierce")}
                  disabled={simRunning}
                  aria-label="Simulation intensity"
                  className="bg-transparent text-[10px] font-mono uppercase pl-2 pr-1 py-1 text-[var(--text-secondary)] outline-none cursor-pointer disabled:opacity-60"
                >
                  <option value="calm">Calm</option>
                  <option value="competitive">Competitive</option>
                  <option value="fierce">Fierce</option>
                </select>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={toggleSimulator}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-medium uppercase tracking-[0.13em] transition-colors ${
                    simRunning
                      ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]"
                      : "bg-[var(--bg-elevated)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  {simRunning ? (
                    <>
                      <Square className="w-2.5 h-2.5 fill-current" /> Stop Sim
                    </>
                  ) : (
                    <>
                      <Play className="w-2.5 h-2.5 fill-current" /> Simulate Saleroom
                    </>
                  )}
                </button>
              </div>
            )}
            <div className="hidden sm:inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full glass-hud text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--text-muted)]">
              {wsStatus === "connected" ? (
                <Wifi className="w-3 h-3 text-[var(--accent-gold)]" />
              ) : (
                <WifiOff className="w-3 h-3 text-[var(--danger-text)]" />
              )}
              <span>{wsStatus === "connected" ? "Live Saleroom Sync" : wsStatus}</span>
            </div>
          </div>
        </div>
      </div>

      {/* EDITORIAL MASTHEAD (Colewest-inspired serene typography + hairline metadata row) */}
      <article className="max-w-[1440px] mx-auto px-4 md:px-10 pb-20 space-y-12">
        <header className="space-y-7">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--accent-gold-ink)]">
              {lot.lot_number}
            </span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="editorial-label text-[var(--text-muted)]">{categoryLabel(lot.category)}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">{lot.year_label}</span>
            <StatusPill status={lot.status} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
            <div className="lg:col-span-9">
              <h1 className="font-serif text-4xl sm:text-6xl lg:text-[68px] font-normal leading-[1.03] tracking-[-0.015em] text-[var(--text-primary)]">
                {lot.title}
              </h1>
              <p className="text-base md:text-lg text-[var(--text-secondary)] mt-4 max-w-2xl font-light leading-relaxed">
                {lot.subtitle} — {lot.maker}
              </p>
            </div>
            <div className="lg:col-span-3 flex flex-wrap lg:justify-end gap-2">
              <button
                type="button"
                onClick={() => toggleCompare(lot)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border text-[10.5px] uppercase tracking-[0.14em] transition-colors ${
                  isComparing(lot.id)
                    ? "bg-[var(--accent-gold)] text-[#141416] border-[var(--accent-gold)] font-medium"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[var(--text-secondary)]"
                }`}
              >
                {isComparing(lot.id) ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {isComparing(lot.id) ? "Comparing" : "Compare"}
              </button>
              <button
                type="button"
                onClick={handleToggleWatch}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-[10.5px] uppercase tracking-[0.14em] transition-colors ${
                  lot.is_watched
                    ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)]"
                    : "border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[var(--text-secondary)]"
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${lot.is_watched ? "fill-[#DFC89B] text-[#DFC89B]" : ""}`} />
                {lot.is_watched ? "Saved in Watchlist" : "Watch Lot"}
              </button>
            </div>
          </div>

          {/* Hairline Editorial Metadata Row */}
          <div className="border-y border-[var(--border-subtle)] grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
            <div className="py-4 pr-4">
              <div className="editorial-label text-[var(--text-muted)]">Lot #</div>
              <div className="font-mono text-sm mt-1 text-[var(--text-primary)]">{lot.lot_number}</div>
            </div>
            <div className="py-4 px-0 sm:px-5">
              <div className="editorial-label text-[var(--text-muted)] inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[var(--accent-gold)]" /> Vault &amp; Wing
              </div>
              <div className="text-sm mt-1 text-[var(--text-primary)] font-medium leading-snug">
                {lot.vault_location}
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] uppercase mt-0.5">
                {lot.salon_wing} · {lot.vault_region}
              </div>
            </div>
            <div className="py-4 px-0 sm:px-5">
              <div className="editorial-label text-[var(--text-muted)]">Reserve Status</div>
              <div className="mt-1.5">
                <ReserveBadge status={lot.reserve_status} />
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-0.5">
                Est. {formatEstimateRange(lot.estimate_low_cents, lot.estimate_high_cents)}
              </div>
            </div>
            <div className="py-4 px-0 sm:px-5">
              <div className="editorial-label text-[var(--text-muted)]">
                {lot.status === "closed" || lot.status === "sold"
                  ? "Hammer Price"
                  : lot.status === "passed"
                  ? "High Salon Bid"
                  : lot.bid_count > 0
                  ? "Live Bid"
                  : "Opening Bid"}
              </div>
              <div className="font-mono text-xl font-medium tabular-nums mt-0.5 text-[var(--text-primary)]">
                {formatUsd(displayPrice)}
              </div>
              <div className="text-[10.5px] font-mono text-[var(--text-muted)]">
                {lot.bid_count} {lot.bid_count === 1 ? "bid" : "bids"}
              </div>
            </div>
            <div className="py-4 pl-0 sm:pl-5 col-span-2 sm:col-span-1">
              <div className="editorial-label text-[var(--text-muted)] inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-[var(--accent-gold)]" /> Closing Timer
              </div>
              <div
                className={`font-mono text-xl tabular-nums mt-0.5 ${
                  isFinal30s ? "text-[var(--accent-bordeaux)] font-semibold animate-pulse" : "text-[var(--text-primary)]"
                }`}
              >
                {lot.status === "closed" || lot.status === "passed" || lot.status === "sold"
                  ? lot.status.toUpperCase()
                  : formatCountdown(remainingMs)}
              </div>
              {lot.extension_count > 0 && (
                <div className="text-[10px] font-mono uppercase text-[var(--accent-gold-ink)]">
                  Soft-Close +{lot.extension_count}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* FULL-WIDTH FRAMED 3D GLASS VITRINE PAIRED WITH LIVE WEBSOCKET BIDDING & PROXY MAX PANEL */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* 3D Glass Vitrine Frame (Lazy-Loaded + WebGL ErrorBoundary) */}
          <div className="lg:col-span-8 relative rounded-sm border border-[var(--border-subtle)] overflow-hidden min-h-[460px] lg:min-h-[600px] bg-[var(--bg-elevated)]">
            <VitrineErrorBoundary fallbackImageUrl={lot.primary_image_url} title={lot.title}>
              <Suspense
                fallback={
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 studio-backdrop animate-pulse">
                    <div className="font-serif text-3xl text-[var(--accent-gold-ink)]">Loading 3D Glass Vitrine…</div>
                    <div className="editorial-label text-[var(--text-muted)]">Initializing WebGL shader stage</div>
                  </div>
                }
              >
                <GlassVitrineCanvas
                  lotKey={lot.id}
                  category={lot.category}
                  variant={lot.model_variant}
                  palette={lot.model_palette}
                  modelUrl={lot.model_url}
                  annotations={lot.annotations}
                  theme={theme}
                  xray={xray}
                  explode={explode}
                  labels={labels}
                  autoRotate={autoRotate && !authorMode}
                  resetSignal={resetSignal}
                  authorMode={authorMode}
                  draftPin={draftPin}
                  onSurfacePick={(pos) => {
                    audioEngine.click();
                    setDraftPin(pos);
                  }}
                />
              </Suspense>
            </VitrineErrorBoundary>
            <div className="absolute top-4 left-4 z-20 pointer-events-none">
              <span className="px-3 py-1 rounded-full glass-hud text-[9.5px] font-mono uppercase tracking-[0.16em] text-[var(--accent-gold-ink)]">
                {authorMode
                  ? "Author Mode · Click 3D Surface to Place Pin"
                  : lot.model_url
                  ? "Custom glTF 2.0 Showcase · Drag to Orbit"
                  : "Interactive 3D Glass Vitrine · Drag to Orbit"}
              </span>
            </div>

            {authorMode && (user?.role === "admin" || lot.is_own_lot) && (
              <div className="absolute top-4 right-4 z-30 w-80 max-w-[90vw] glass-hud-strong rounded-sm border border-[var(--border-gold)] p-4 space-y-3 shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="editorial-label text-[var(--accent-gold-ink)]">
                    Spatial Pin Authoring ({lot.annotations.length}/12)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthorMode(false);
                      setDraftPin(null);
                      setEditingPinId(null);
                    }}
                    className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {draftPin ? (
                  <div className="space-y-2 p-2.5 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                    <div className="font-mono text-[10px] text-[var(--accent-gold-ink)]">
                      Hit Coords: [{draftPin.join(", ")}]
                    </div>
                    <input
                      type="text"
                      placeholder="Callout title (e.g., Enamel Bezel)"
                      value={pinLabel}
                      onChange={(e) => setPinLabel(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-sm editorial-input text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Specialist observation…"
                      value={pinDetail}
                      onChange={(e) => setPinDetail(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-sm editorial-input text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!pinLabel.trim()) return;
                        const next = createSpatialPin(pinLabel, pinDetail, draftPin);
                        const res = appendSpatialPin(lot.annotations, next);
                        if (res.limitReached) {
                          pushToast({ tone: "danger", title: "Max 12 pins allowed" });
                          return;
                        }
                        setLot({ ...lot, annotations: res.pins });
                        setLabels(true);
                        setDraftPin(null);
                        setPinLabel("");
                        setPinDetail("");
                      }}
                      className="w-full py-1.5 rounded-sm bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] font-mono uppercase tracking-wider"
                    >
                      Drop Pin on Surface
                    </button>
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--text-muted)] italic">
                    Click anywhere on the 3D artifact surface to capture local coordinates.
                  </div>
                )}

                {lot.annotations.length > 0 && (
                  <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {lot.annotations.map((ann: SpatialAnnotation, idx: number) =>
                      editingPinId === ann.id ? (
                        <div
                          key={ann.id}
                          className="p-2 rounded bg-[var(--bg-subtle)] border border-[var(--border-gold)] space-y-1.5"
                        >
                          <input
                            type="text"
                            value={editPinLabel}
                            onChange={(e) => setEditPinLabel(e.target.value)}
                            placeholder="Pin title"
                            className="w-full px-2 py-1 rounded-sm editorial-input text-[11px]"
                          />
                          <input
                            type="text"
                            value={editPinDetail}
                            onChange={(e) => setEditPinDetail(e.target.value)}
                            placeholder="Observation…"
                            className="w-full px-2 py-1 rounded-sm editorial-input text-[11px]"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (!editPinLabel.trim()) return;
                                setLot({
                                  ...lot,
                                  annotations: lot.annotations.map((p) =>
                                    p.id === ann.id
                                      ? { ...p, label: editPinLabel.trim(), detail: editPinDetail.trim() }
                                      : p,
                                  ),
                                });
                                setEditingPinId(null);
                              }}
                              className="flex-1 py-1 rounded-sm bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10px] font-mono uppercase"
                            >
                              Update
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPinId(null)}
                              className="px-2 py-1 rounded-sm border border-[var(--border-subtle)] text-[10px] font-mono uppercase text-[var(--text-muted)]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          key={ann.id}
                          className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)]"
                        >
                          <span className="truncate">
                            <span className="font-mono text-[var(--accent-gold-ink)] mr-1">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            {ann.label}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPinId(ann.id);
                                setEditPinLabel(ann.label);
                                setEditPinDetail(ann.detail);
                              }}
                              className="text-[var(--accent-gold-ink)] hover:opacity-75"
                              title="Edit pin"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingPinId === ann.id) setEditingPinId(null);
                                setLot({
                                  ...lot,
                                  annotations: lot.annotations.filter((p) => p.id !== ann.id),
                                });
                              }}
                              className="text-[var(--danger-text)] hover:opacity-75"
                              title="Delete pin"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    disabled={savingPins}
                    onClick={async () => {
                      setSavingPins(true);
                      try {
                        const res = await apiRequest<{ annotations: SpatialAnnotation[] }>(
                          `/api/v1/lots/${lot.id}/annotations`,
                          {
                            method: "PUT",
                            body: JSON.stringify({ annotations: lot.annotations }),
                          },
                        );
                        setLot({ ...lot, annotations: res.annotations });
                        audioEngine.bidChime(true);
                        pushToast({ tone: "gold", title: "Spatial Pins Persisted" });
                      } catch (err) {
                        pushToast({
                          tone: "danger",
                          title: "Save Failed",
                          message: err instanceof ApiError ? err.message : undefined,
                        });
                      } finally {
                        setSavingPins(false);
                      }
                    }}
                    className="flex-1 py-1.5 rounded-sm bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)] text-[10px] font-mono uppercase tracking-wider disabled:opacity-50"
                  >
                    {savingPins ? "Saving…" : "Save Pins"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setModelModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-[var(--border-gold)] text-[var(--accent-gold-ink)] text-[10px] font-mono uppercase"
                  >
                    <Box className="w-3 h-3" /> .GLB
                  </button>
                </div>
              </div>
            )}

            <div className="absolute bottom-4 left-4 right-4 z-20 flex justify-center pointer-events-none">
              <div className="pointer-events-auto">
                <VitrineHud
                  xray={xray}
                  explode={explode}
                  labels={labels}
                  autoRotate={autoRotate}
                  canAuthor={Boolean(user && (user.role === "admin" || lot.is_own_lot))}
                  authorMode={authorMode}
                  onToggleXray={() => setXray((v) => !v)}
                  onToggleExplode={() => setExplode((v) => !v)}
                  onToggleLabels={() => setLabels((v) => !v)}
                  onToggleAutoRotate={() => setAutoRotate((v) => !v)}
                  onResetCamera={() => setResetSignal((n) => n + 1)}
                  onToggleAuthor={() => {
                    setAuthorMode((v) => !v);
                    setLabels(true);
                    setDraftPin(null);
                    setEditingPinId(null);
                  }}
                />
              </div>
            </div>
          </div>

          {/* Side-by-Side Live WebSocket Bidding & Proxy Max Panel */}
          <aside className="lg:col-span-4 flex flex-col gap-5">
            <div
              className={`rounded-sm border bg-[var(--bg-elevated)] p-6 space-y-5 flex-1 flex flex-col justify-between ${
                softCloseFlash ? "border-[var(--accent-gold)] animate-soft-close" : "border-[var(--border-subtle)]"
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-[var(--border-subtle)]">
                  <div>
                    <div className="editorial-label text-[var(--text-muted)]">
                      {lot.status === "closed" || lot.status === "sold"
                        ? "Hammer Result"
                        : lot.status === "passed"
                        ? "Private Treaty Eligible"
                        : lot.bid_count > 0
                        ? "Current High Bid"
                        : "Opening Bid"}
                    </div>
                    <div className="font-mono text-3xl font-medium tabular-nums mt-1 text-[var(--text-primary)]">
                      {formatMoney(displayPrice)}
                    </div>
                    {currency !== "USD" && (
                      <div className="text-[9.5px] font-mono text-[var(--text-muted)]">
                        ≈ {formatUsd(displayPrice)} · Settled in USD
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="editorial-label text-[var(--text-muted)]">
                      {lot.status === "closed" || lot.status === "sold" ? "Winner" : "Leading"}
                    </div>
                    <div className="font-mono text-xs mt-1.5 inline-flex items-center gap-1 text-[var(--text-primary)]">
                      {(lot.you_are_leading || lot.you_won) && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                      )}
                      {lot.status === "closed" || lot.status === "sold"
                        ? lot.winner_handle || "Unsold"
                        : lot.status === "passed"
                        ? "Passed (Open)"
                        : lot.high_bidder_handle || "—"}
                    </div>
                  </div>
                </div>

                {lot.my_proxy_max_cents && lot.status === "live" && (
                  <div className="flex items-center justify-between text-xs px-3.5 py-2.5 rounded-sm bg-[var(--accent-bordeaux)]/10 border border-[var(--border-gold)]">
                    <span className="inline-flex items-center gap-1.5 text-[var(--accent-gold-ink)]">
                      <Sparkles className="w-3.5 h-3.5" /> Active Proxy Max
                    </span>
                    <span className="font-mono font-medium text-[var(--accent-bordeaux)]">
                      {formatUsd(lot.my_proxy_max_cents)}
                    </span>
                  </div>
                )}

                {lot.status === "live" ? (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 p-1 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.click();
                          setBidMode("direct");
                        }}
                        className={`py-2 rounded-sm text-[10.5px] uppercase tracking-[0.14em] transition-colors ${
                          bidMode === "direct"
                            ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] font-medium"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        Direct Bid
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          audioEngine.click();
                          setBidMode("proxy");
                        }}
                        className={`py-2 rounded-sm text-[10.5px] uppercase tracking-[0.14em] transition-colors ${
                          bidMode === "proxy"
                            ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] font-medium"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        Proxy Max
                      </button>
                    </div>

                    {bidMode === "direct" && (
                      <div className="grid grid-cols-2 gap-2">
                        {quickAmounts.map((amt, idx) => (
                          <button
                            key={amt}
                            type="button"
                            disabled={submitting || lot.is_own_lot}
                            onClick={() => submitBidAmount(amt, false)}
                            className="py-2.5 rounded-sm border border-[var(--border-subtle)] hover:border-[var(--border-gold)] hover:bg-[var(--bg-subtle)] font-mono text-xs tabular-nums transition-colors disabled:opacity-45"
                          >
                            {formatUsd(amt)}
                            {idx === 0 && (
                              <span className="block text-[9px] font-sans uppercase text-[var(--accent-gold-ink)] mt-0.5">
                                Min Increment
                              </span>
                            )}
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
                      className="space-y-3"
                    >
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-[var(--accent-gold-ink)]">
                          $
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={customAmount}
                          onChange={(e) => setCustomAmount(e.target.value)}
                          placeholder={String(lot.min_next_bid_cents / 100)}
                          className="w-full pl-8 pr-4 py-3 rounded-sm editorial-input font-mono text-sm tabular-nums"
                        />
                      </div>

                      {bidErrorCode === "mfa_step_up_required" && (
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="Enter 6-digit MFA code"
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-sm editorial-input font-mono text-xs tracking-[0.2em]"
                        />
                      )}
                      {bidError && (
                        <div className="text-[11px] rounded-sm px-3 py-2 bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-border)] space-y-1.5">
                          <div>{bidError}</div>
                          {bidErrorCode === "insufficient_buying_power" && (
                            <Link
                              to="/dashboard?tab=wallet"
                              className="inline-block underline font-medium text-[var(--accent-bordeaux)]"
                            >
                              Request Credit Increase in Wallet →
                            </Link>
                          )}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitting || lot.is_own_lot}
                        className="w-full py-3.5 rounded-sm bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-xs font-medium uppercase tracking-[0.16em] border border-[var(--accent-gold)]/55 transition-colors disabled:opacity-45"
                      >
                        {lot.is_own_lot
                          ? "Your Consigned Lot"
                          : !user
                            ? "Sign In to Bid"
                            : submitting
                              ? "Confirming Bid…"
                              : bidMode === "proxy"
                                ? "Set Proxy Maximum"
                                : "Place Live Bid"}
                      </button>
                    </form>
                  </div>
                ) : lot.status === "passed" ? (
                  <PrivateTreatyDesk
                    lotId={lot.id}
                    lotStatus={lot.status}
                    allowSubmit
                    defaultOfferCents={Math.round(lot.estimate_low_cents * 0.9)}
                    onSettled={loadLot}
                  />
                ) : (
                  <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-4 text-sm text-[var(--text-secondary)] leading-relaxed space-y-3">
                    <p>
                      {lot.status === "upcoming"
                        ? "Preview mode — inspect this piece inside the 3D Glass Vitrine before bidding opens. Add it to your watchlist for live opening alerts."
                        : lot.status === "sold"
                        ? `Settled via Private Treaty${lot.winner_handle ? ` to ${lot.winner_handle}` : ""} at ${formatMoney(lot.current_price_cents)}.`
                        : lot.winner_handle
                          ? `Auction closed — hammered sold to ${lot.winner_handle} at ${formatUsd(lot.current_price_cents)}.`
                          : "Auction closed — lot did not meet confidential reserve."}
                    </p>
                    {lot.cert_hash && (
                      <Link
                        to={`/verify/${lot.cert_hash}`}
                        onClick={() => audioEngine.click()}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-sm bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] font-mono uppercase tracking-[0.12em] border border-[var(--accent-gold)]/55"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#DFC89B]" />
                        Verify SHA-256 Certificate &amp; PDF
                      </Link>
                    )}
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-1.5 text-[11px] font-mono text-[var(--text-muted)]">
                <div className="flex justify-between">
                  <span>Tiered Buyer&apos;s Premium (25/20/15%)</span>
                  <span>+{formatMoney(estimatedPremium)}</span>
                </div>
                <div className="flex justify-between text-[var(--text-primary)] font-medium">
                  <span>All-in Est. incl. Buyer&apos;s Premium</span>
                  <span>{formatMoney(allInEstimateCents)}</span>
                </div>
                {lot.status === "live" && (
                  <div className="flex justify-between">
                    <span>10% Refundable Bid Hold</span>
                    <span className="text-[var(--accent-gold-ink)]">{formatMoney(activeHoldCents)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Estimate Range</span>
                  <span className="text-[var(--text-secondary)]">{formatRange(lot.estimate_low_cents, lot.estimate_high_cents)}</span>
                </div>
                <div className="flex justify-between text-[9.5px] opacity-80 pt-1">
                  <span>Settlement Currency</span>
                  <span>Settled in USD</span>
                </div>
              </div>
            </div>
          </aside>
        </section>

        {/* EDITORIAL DOSSIER / VALUATION COMPS & LIVE BID LEDGER */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-6 border-t border-[var(--border-subtle)]">
          {/* Left: Essay + Provenance OR Explainable Valuation & Comps */}
          <div className="lg:col-span-7 space-y-8">
            <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
              <button
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setDossierTab("dossier");
                }}
                className={`px-4 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-[0.14em] border transition-colors ${
                  dossierTab === "dossier"
                    ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)]"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)]"
                }`}
              >
                Catalogue &amp; Provenance
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setDossierTab("valuation");
                }}
                className={`px-4 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-[0.14em] border transition-colors ${
                  dossierTab === "valuation"
                    ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] border-[var(--accent-gold)]"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)]"
                }`}
              >
                Valuation &amp; Comps
              </button>
            </div>

            {dossierTab === "valuation" ? (
              <ValuationCompsPanel
                lotId={lot.id}
                currentPriceCents={lot.current_price_cents}
                estimateLowCents={lot.estimate_low_cents}
                estimateHighCents={lot.estimate_high_cents}
              />
            ) : (
              <div className="space-y-12">
                <div>
                  <div className="editorial-label text-[var(--accent-gold-ink)] mb-3">Catalogue Note</div>
                  <p className="font-serif text-2xl md:text-[26px] leading-relaxed text-[var(--text-primary)] font-normal">
                    {lot.description}
                  </p>
                </div>

                <div className="space-y-5">
                  <div className="editorial-label text-[var(--accent-gold-ink)]">Provenance Timeline</div>
                  <div className="border-l border-[var(--border-gold)] pl-6 space-y-6">
                    {lot.provenance_events.map((ev) => (
                      <div key={ev.id} className="relative">
                        <span className="absolute -left-[29px] top-1.5 w-2.5 h-2.5 rounded-full bg-[var(--accent-bordeaux)] border border-[var(--accent-gold)]" />
                        <div className="font-mono text-xs text-[var(--accent-gold-ink)]">{ev.year_label}</div>
                        <div className="font-serif text-2xl text-[var(--text-primary)] mt-0.5">{ev.title}</div>
                        <div className="text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] mt-0.5">
                          {ev.location}
                        </div>
                        <p className="text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">{ev.details}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[var(--accent-gold)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-medium uppercase tracking-[0.14em] text-[var(--accent-gold-ink)]">
                        {lot.condition_grade}
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-secondary)] mt-0.5">
                        Certificate: {lot.authenticity_cert || "Archive Verification Pending"} · {lot.inspector_name}
                      </div>
                    </div>
                  </div>
                  <p className="text-sm text-[var(--text-secondary)] leading-relaxed pt-2 border-t border-[var(--border-subtle)]">
                    {lot.condition_notes}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Right: Live Bid Ledger */}
          <div className="lg:col-span-5">
            <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-hidden sticky top-[120px]">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <span className="editorial-label text-[var(--accent-gold-ink)]">Live Bid Ledger</span>
                <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                  {bids.length} recorded
                </span>
              </div>
              <BidTrajectoryChart
                bids={bids}
                startingPriceCents={lot.starting_price_cents}
                estimateLowCents={lot.estimate_low_cents}
                estimateHighCents={lot.estimate_high_cents}
                status={lot.status}
              />
              <div className="max-h-[420px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
                {bids.length === 0 ? (
                  <div className="p-10 text-center text-sm text-[var(--text-muted)]">
                    No bids placed yet. Opening bid begins at{" "}
                    <span className="font-mono text-[var(--text-primary)]">
                      {formatUsd(lot.starting_price_cents)}
                    </span>
                    .
                  </div>
                ) : (
                  bids.map((b) => (
                    <div
                      key={b.id}
                      className={`px-5 py-3 flex items-center justify-between gap-2 text-xs ${
                        b.status === "pending"
                          ? "opacity-55"
                          : b.is_mine
                            ? "bg-[var(--accent-gold)]/10"
                            : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[var(--text-primary)]">
                          <span>{b.bidder_handle}</span>
                          {b.is_auto && (
                            <span className="text-[8.5px] px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--accent-gold-ink)] uppercase">
                              Proxy
                            </span>
                          )}
                          {b.triggered_soft_close && (
                            <span className="text-[8.5px] px-1.5 py-0.5 rounded bg-[var(--accent-bordeaux)] text-[#DFC89B] uppercase">
                              +2m
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)] mt-0.5">
                          {b.status === "pending"
                            ? "Confirming…"
                            : b.status === "outbid_by_proxy"
                              ? "Outbid by proxy"
                              : formatRelativeTime(b.created_at)}
                        </div>
                      </div>
                      <div
                        className={`font-mono text-sm tabular-nums ${
                          b.status === "outbid_by_proxy"
                            ? "line-through text-[var(--text-muted)]"
                            : "text-[var(--text-primary)] font-medium"
                        }`}
                      >
                        {formatUsd(b.amount_cents)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>

        {/* STUDIO PHOTOGRAPHY GALLERY */}
        {lot.images.length > 0 && (
          <section className="space-y-5 pt-6 border-t border-[var(--border-subtle)]">
            <div className="editorial-label text-[var(--accent-gold-ink)]">Studio Photography</div>
            <div
              className={`grid gap-6 ${
                lot.images.length === 1 ? "grid-cols-1 max-w-4xl" : "grid-cols-1 md:grid-cols-2"
              }`}
            >
              {lot.images.map((img) => (
                <figure key={img.id} className="space-y-2.5">
                  <MacroLoupe
                    src={img.url}
                    alt={img.alt_text || lot.title}
                    className="w-full h-auto max-h-[560px] object-cover"
                  />
                  {img.alt_text && (
                    <figcaption className="text-xs font-mono text-[var(--text-muted)]">
                      Fig. — {img.alt_text}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* BOTTOM "NEXT LOT →" EDITORIAL FOOTER TRANSITION */}
        {nextLot && (
          <footer className="pt-12 border-t border-[var(--border-subtle)]">
            <Link
              to={`/lots/${nextLot.id}`}
              onClick={() => audioEngine.lotSwitch()}
              className="group flex flex-col md:flex-row md:items-end justify-between gap-6 py-8 px-6 md:px-10 rounded-sm border border-[var(--border-subtle)] hover:border-[var(--border-gold)] bg-[var(--bg-elevated)] transition-all"
            >
              <div className="space-y-2">
                <div className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-2">
                  <span>Next Lot</span>
                  <span>·</span>
                  <span className="font-mono">{nextLot.lot_number}</span>
                  <span>·</span>
                  <span>{nextLot.salon_wing}</span>
                </div>
                <div className="font-serif text-3xl md:text-5xl text-[var(--text-primary)] group-hover:text-[var(--accent-bordeaux)] transition-colors">
                  {nextLot.title}
                </div>
                <div className="text-xs font-mono text-[var(--text-muted)]">
                  {nextLot.vault_location} · {formatUsd(nextLot.bid_count > 0 ? nextLot.current_price_cents : nextLot.starting_price_cents)}
                </div>
              </div>
              <span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-[var(--accent-gold-ink)] shrink-0">
                <span>Next Lot</span>
                <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1.5" />
              </span>
            </Link>
          </footer>
        )}
      </article>

      <Modal
        open={modelModalOpen}
        onClose={() => setModelModalOpen(false)}
        title={`3D Showcase Asset · ${lot.lot_number}`}
        subtitle={lot.title}
      >
        <ModelUploadPanel
          lotId={lot.id}
          lotNumber={lot.lot_number}
          modelUrl={lot.model_url}
          onUpdated={(nextUrl) => {
            setLot({ ...lot, model_url: nextUrl });
            setModelModalOpen(false);
          }}
        />
      </Modal>
    </div>
  );
}
