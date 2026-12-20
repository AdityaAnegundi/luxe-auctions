import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Heart,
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
  formatRelativeTime,
  formatUsd,
  getIncrementCents,
  parseDollarsToCents,
} from "../lib/format";
import { appendSpatialPin, createSpatialPin } from "../lib/vitrineHelpers";
import { ResilientSocket, type WsStatus } from "../lib/ws";
import type {
  BidEntry,
  CatalogListResponse,
  LotDetail,
  LotSummary,
  PlaceBidResponse,
  SpatialAnnotation,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useCompare } from "../context/CompareContext";
import { useCurrency } from "../context/CurrencyContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../context/ToastContext";
import { useCountdown } from "../hooks/useCountdown";
import { VitrineErrorBoundary } from "../components/vitrine/VitrineErrorBoundary";
import { VitrineHud } from "../components/vitrine/VitrineHud";
import { MuseumStudioStage } from "../components/vitrine/MuseumStudioStage";
import { ModelUploadPanel } from "../components/vitrine/ModelUploadModal";
import { MacroLoupe } from "../components/ui/MacroLoupe";
import { Modal } from "../components/ui/Modal";
import { ReserveBadge, StatusPill } from "../components/catalog/StatusPill";
import { BidTrajectoryChart } from "../components/analytics/BidTrajectoryChart";
import { ValuationCompsPanel } from "../components/analytics/ValuationCompsPanel";
import { PrivateTreatyDesk } from "../components/treaty/PrivateTreatyDesk";

const GlassVitrineCanvas = lazy(() =>
  import("../components/vitrine/GlassVitrineCanvas").then((m) => ({ default: m.GlassVitrineCanvas })),
);

type BelowTab = "gallery" | "valuation" | "history" | "treaty" | "certificate";

export function LotDetailPage() {
  const { lotId } = useParams<{ lotId: string }>();
  const { user } = useAuth();
  const { isComparing, toggleCompare } = useCompare();
  const { formatMoney, formatRange, currency } = useCurrency();
  const { theme } = useTheme();
  const { pushToast } = useToast();

  const [lot, setLot] = useState<LotDetail | null>(null);
  const [catalogLots, setCatalogLots] = useState<LotSummary[]>([]);
  const [bids, setBids] = useState<BidEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");

  // 3D Monolith controls
  const [xray, setXray] = useState(false);
  const [explode, setExplode] = useState(false);
  const [labels, setLabels] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [resetSignal, setResetSignal] = useState(0);
  const [bidPulseSignal, setBidPulseSignal] = useState(0);
  const [heroLoupe, setHeroLoupe] = useState(false);

  // Bidding & Proxy Max Desk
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

  // Below-the-fold editorial tabs
  const [activeTab, setActiveTab] = useState<BelowTab>("gallery");
  const belowFoldRef = useRef<HTMLElement>(null);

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
    setAuthorMode(false);
    setDraftPin(null);
    setHeroLoupe(false);
    setAutoRotate(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
    try {
      const [detail, catalog] = await Promise.all([
        apiRequest<LotDetail>(`/api/v1/lots/${lotId}`),
        apiRequest<CatalogListResponse>("/api/v1/lots?page_size=48&sort=ending_soonest"),
      ]);
      setLot(detail);
      setBids(detail.recent_bids);
      setCatalogLots(catalog.items);
      setServerOffsetMs(Date.parse(detail.server_now) - Date.now());
      setCustomAmount(String(detail.min_next_bid_cents / 100));
      setLabels(detail.annotations.length > 0);
      if (detail.status === "passed") {
        setActiveTab("treaty");
      } else {
        setActiveTab("gallery");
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
          setBidPulseSignal((n) => n + 1);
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

  const jumpToBelowTab = (tab: BelowTab) => {
    audioEngine.click();
    setActiveTab(tab);
    window.setTimeout(() => {
      belowFoldRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 40);
  };

  const handleToggleWatch = async () => {
    if (!lot) return;
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in to watch lots", message: "Use Account switcher at top-right." });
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
      pushToast({ tone: "gold", title: "Sign in to bid", message: "Select a demo collector account in the top bar." });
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
      setBidPulseSignal((n) => n + 1);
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
      <div className="min-h-screen flex items-center justify-center bg-[#F4F0E8]">
        <div className="text-center space-y-2">
          <div className="font-serif uppercase tracking-[0.08em] text-3xl text-[#161513] animate-pulse">
            Entering Tadao Ando Gallery…
          </div>
          <div className="editorial-label text-[#6B655C]">Mounting Monolith 3D Stage &amp; Live Socket</div>
        </div>
      </div>
    );
  }

  if (error || !lot) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center bg-[#F4F0E8]">
        <h1 className="font-serif uppercase text-4xl text-[#161513]">{error || "Lot unavailable"}</h1>
        <Link
          to="/catalog"
          className="inline-flex items-center gap-2 px-5 py-2.5 border border-[#D8D0C3] bg-[#F8F5EE] hover:border-[#9C7B4F] text-[#161513] text-[10.5px] font-mono uppercase tracking-[0.16em]"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#9C7B4F]" /> Return to Catalogue
        </Link>
      </div>
    );
  }

  const currentIdx = catalogLots.findIndex((i) => i.id === lot.id);
  const totalLots = catalogLots.length || 1;
  const lotPosition = currentIdx >= 0 ? currentIdx + 1 : 1;
  const prevLot =
    catalogLots.length > 1
      ? catalogLots[(currentIdx - 1 + catalogLots.length) % catalogLots.length]
      : null;
  const nextLot =
    catalogLots.length > 1 ? catalogLots[(currentIdx + 1) % catalogLots.length] : null;

  const displayPrice = lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents;
  const inc = getIncrementCents(displayPrice);
  const quickAmounts = [lot.min_next_bid_cents, lot.min_next_bid_cents + inc];
  const bpCalc = computeTieredBuyersPremium(displayPrice);
  const estimatedPremium = bpCalc.totalCents;
  const allInEstimateCents = displayPrice + estimatedPremium;
  const activeHoldCents = computeBidHoldCents(lot.status === "live" ? lot.min_next_bid_cents : displayPrice);
  const canAuthor = Boolean(user && (user.role === "admin" || lot.is_own_lot));

  return (
    <div className="min-h-screen bg-[#F4F0E8] text-[#161513] pt-14 animate-editorial-in">
      {/* FULL-BLEED TADAO ANDO MONOLITH 3D STAGE */}
      <section className="relative w-full h-[calc(100vh-112px)] min-h-[620px] bg-[#ECE6DB] overflow-hidden">
        {lot.model_url && !heroLoupe ? (
          <VitrineErrorBoundary key={`${lot.id}:${lot.model_url}`}>
            <Suspense
              fallback={
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-[#ECE6DB]">
                  <div className="font-serif uppercase tracking-[0.06em] text-3xl text-[#161513]">
                    Illuminating Monolith Stage…
                  </div>
                  <div className="editorial-label text-[#6B655C]">Preparing Procedural Concrete &amp; Travertine</div>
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
                bidPulseSignal={bidPulseSignal}
                authorMode={authorMode}
                draftPin={draftPin}
                onSurfacePick={(pos) => {
                  audioEngine.click();
                  setDraftPin(pos);
                }}
              />
            </Suspense>
          </VitrineErrorBoundary>
        ) : (
          <MuseumStudioStage
            title={lot.title}
            subtitle={lot.subtitle || lot.maker}
            category={lot.category}
            imageUrl={lot.primary_image_url || lot.images[0]?.url || null}
            annotations={lot.annotations}
            loupeActive={heroLoupe}
            onToggleLoupe={() => setHeroLoupe((v) => !v)}
            bidPulseSignal={bidPulseSignal}
          />
        )}

        {/* TOP BAR OVERLAY INSIDE STAGE: BREADCRUMB + SIMULATOR + WS */}
        <div className="absolute top-4 left-4 right-4 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-2">
            <Link
              to="/catalog"
              onClick={() => audioEngine.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] hover:border-[#9C7B4F] text-[10px] font-mono uppercase tracking-[0.16em] text-[#161513] transition-colors"
            >
              <ArrowLeft className="w-3 h-3 text-[#9C7B4F]" />
              <span>Catalogue</span>
            </Link>
            <Link
              to="/"
              onClick={() => audioEngine.mapSwitch()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] hover:border-[#9C7B4F] text-[10px] font-mono uppercase tracking-[0.16em] text-[#6B655C] hover:text-[#161513] transition-colors"
            >
              Salon Map
            </Link>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {lot.status === "live" && (
              <div className="inline-flex items-center gap-1 bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] p-0.5">
                <select
                  value={simIntensity}
                  onChange={(e) => setSimIntensity(e.target.value as "calm" | "competitive" | "fierce")}
                  disabled={simRunning}
                  aria-label="Simulation intensity"
                  className="bg-transparent text-[9.5px] font-mono uppercase px-2 py-1 text-[#6B655C] outline-none cursor-pointer disabled:opacity-60"
                >
                  <option value="calm">Calm</option>
                  <option value="competitive">Competitive</option>
                  <option value="fierce">Fierce</option>
                </select>
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={toggleSimulator}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[9.5px] font-mono uppercase tracking-[0.14em] transition-colors ${
                    simRunning
                      ? "bg-[#A82424] text-[#F8F5EE]"
                      : "bg-[#F4F0E8] text-[#161513] hover:bg-[#9C7B4F] hover:text-[#F8F5EE]"
                  }`}
                >
                  {simRunning ? (
                    <>
                      <Square className="w-2.5 h-2.5 fill-current" /> Stop Sim
                    </>
                  ) : (
                    <>
                      <Play className="w-2.5 h-2.5 fill-current text-[#9C7B4F]" /> Simulate Saleroom
                    </>
                  )}
                </button>
              </div>
            )}
            <div className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] text-[9.5px] font-mono uppercase tracking-[0.14em] text-[#6B655C]">
              {wsStatus === "connected" ? (
                <Wifi className="w-3 h-3 text-[#9C7B4F]" />
              ) : (
                <WifiOff className="w-3 h-3 text-[#A82424]" />
              )}
              <span>{wsStatus === "connected" ? "Live Sync" : wsStatus}</span>
            </div>
          </div>
        </div>

        {/* FLOATING LEFT EDITORIAL CARD */}
        <aside className="hidden lg:flex flex-col justify-between absolute left-6 top-16 bottom-20 z-20 w-[336px] xl:w-[360px] bg-[#F8F5EE]/92 backdrop-blur-md border border-[#D8D0C3] p-6 pointer-events-auto overflow-y-auto">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#D8D0C3]">
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#6B655C]">
                LOT {String(lotPosition).padStart(2, "0")} OF {String(totalLots).padStart(2, "0")} ·{" "}
                {categoryLabel(lot.category)}
              </span>
              <StatusPill status={lot.status} />
            </div>

            <div>
              <h1 className="font-serif uppercase tracking-[0.03em] text-[28px] xl:text-[32px] leading-[1.08] font-normal text-[#161513]">
                {lot.title}
              </h1>
              <p className="text-xs text-[#6B655C] mt-2 leading-relaxed">
                {lot.subtitle || lot.maker} — {lot.year_label}
              </p>
              <p className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#7D6038] mt-2">
                {lot.vault_location} · {lot.salon_wing}
              </p>
            </div>

            <p className="text-xs text-[#3F3B35] leading-relaxed line-clamp-3 border-t border-[#D8D0C3] pt-3">
              {lot.description}
            </p>
          </div>

          <div className="space-y-3 pt-4 border-t border-[#D8D0C3]">
            <div className="flex items-center justify-between text-[10.5px] font-mono">
              <span className="uppercase tracking-[0.16em] text-[#6B655C]">Estimate</span>
              <span className="tabular-nums text-[#161513]">
                {formatRange(lot.estimate_low_cents, lot.estimate_high_cents)}
              </span>
            </div>

            <div className="py-3 border-y border-[#D8D0C3]">
              <div className="flex items-center justify-between">
                <span className="editorial-label text-[#6B655C]">
                  {lot.status === "closed" || lot.status === "sold"
                    ? "Hammer Price"
                    : lot.bid_count > 0
                      ? "Current Bid"
                      : "Opening Bid"}
                </span>
                <span className="text-[10px] font-mono text-[#6B655C]">
                  {lot.bid_count} {lot.bid_count === 1 ? "bid" : "bids"}
                </span>
              </div>
              <div className="font-serif text-4xl xl:text-[42px] font-medium tabular-nums text-[#161513] leading-none mt-1.5">
                {formatMoney(displayPrice)}
              </div>
              {currency !== "USD" && (
                <div className="text-[9.5px] font-mono text-[#6B655C] mt-1">
                  ≈ {formatUsd(displayPrice)} · Settled in USD
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              {lot.status === "passed" ? (
                <span className="text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#9C7B4F] font-medium">
                  Private Treaty Eligible
                </span>
              ) : (
                <ReserveBadge status={lot.reserve_status} />
              )}
              <span className="inline-flex items-center gap-1 text-[9.5px] font-mono uppercase tracking-[0.14em] text-[#7D6038]">
                <CheckCircle2 className="w-3 h-3 text-[#9C7B4F]" />
                Ledger Verified ✓
              </span>
            </div>
          </div>
        </aside>

        {/* FLOATING RIGHT BID CONSOLE */}
        <aside
          className={`hidden lg:flex flex-col justify-between absolute right-6 top-16 bottom-20 z-20 w-[336px] xl:w-[360px] bg-[#F8F5EE]/92 backdrop-blur-md border p-6 pointer-events-auto overflow-y-auto ${
            softCloseFlash ? "animate-soft-close" : "border-[#D8D0C3]"
          }`}
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#D8D0C3]">
              <div>
                <div className="editorial-label text-[#6B655C]">
                  {lot.status === "live" ? "Next Bid" : "Lot Standing"}
                </div>
                <div className="font-mono text-xl font-medium tabular-nums text-[#161513] mt-0.5">
                  {lot.status === "live"
                    ? formatMoney(lot.min_next_bid_cents)
                    : formatMoney(displayPrice)}
                </div>
              </div>
              <div className="text-right">
                <div className="editorial-label text-[#6B655C] inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#9C7B4F]" /> Clock
                </div>
                <div
                  className={`font-mono text-sm tabular-nums mt-0.5 ${
                    isFinal30s ? "text-[#A82424] font-semibold animate-pulse" : "text-[#161513]"
                  }`}
                >
                  {lot.status === "closed" || lot.status === "passed" || lot.status === "sold"
                    ? lot.status.toUpperCase()
                    : formatCountdown(remainingMs)}
                </div>
                {lot.extension_count > 0 && (
                  <div className="text-[9px] font-mono uppercase text-[#A82424]">
                    Soft-Close +{lot.extension_count}
                  </div>
                )}
              </div>
            </div>

            {lot.my_proxy_max_cents && lot.status === "live" && (
              <div className="flex items-center justify-between text-[11px] px-3 py-2 bg-[#F4F0E8] border border-[#9C7B4F]">
                <span className="inline-flex items-center gap-1.5 font-mono uppercase text-[#7D6038]">
                  <Sparkles className="w-3 h-3 text-[#9C7B4F]" /> Proxy Max
                </span>
                <span className="font-mono font-medium text-[#161513]">
                  {formatUsd(lot.my_proxy_max_cents)}
                </span>
              </div>
            )}

            {lot.status === "live" ? (
              <div className="space-y-3">
                {/* Quick Increment Buttons (2 clean 1px bordered options) */}
                <div className="grid grid-cols-2 gap-2">
                  {quickAmounts.map((amt, idx) => (
                    <button
                      key={amt}
                      type="button"
                      disabled={submitting || lot.is_own_lot}
                      onClick={() => submitBidAmount(amt, false)}
                      className="py-2 px-2 border border-[#D8D0C3] bg-[#F4F0E8] hover:border-[#9C7B4F] hover:bg-[#EAE3D6]/60 font-mono text-xs tabular-nums text-[#161513] transition-colors disabled:opacity-45"
                    >
                      {formatUsd(amt)}
                      <span className="block text-[8.5px] uppercase tracking-[0.14em] text-[#6B655C] mt-0.5">
                        {idx === 0 ? "Min Next" : "+1 Step"}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Direct / Proxy Toggle */}
                <div className="grid grid-cols-2 border border-[#D8D0C3] bg-[#F4F0E8]">
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.click();
                      setBidMode("direct");
                    }}
                    className={`py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] transition-colors ${
                      bidMode === "direct"
                        ? "bg-[#9C7B4F] text-[#F8F5EE]"
                        : "text-[#6B655C] hover:text-[#161513]"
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
                    className={`py-1.5 text-[10px] font-mono uppercase tracking-[0.16em] transition-colors ${
                      bidMode === "proxy"
                        ? "bg-[#9C7B4F] text-[#F8F5EE]"
                        : "text-[#6B655C] hover:text-[#161513]"
                    }`}
                  >
                    Proxy Bid
                  </button>
                </div>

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
                  className="space-y-2.5"
                >
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[#9C7B4F]">
                      USD $
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={customAmount}
                      onChange={(e) => setCustomAmount(e.target.value)}
                      placeholder={String(lot.min_next_bid_cents / 100)}
                      className="w-full pl-14 pr-3 py-2.5 editorial-input font-mono text-sm tabular-nums"
                    />
                  </div>

                  {bidErrorCode === "mfa_step_up_required" && (
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="Enter 6-digit MFA code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      className="w-full px-3 py-2 editorial-input font-mono text-xs tracking-[0.2em]"
                    />
                  )}

                  {bidError && (
                    <div className="text-[11px] px-3 py-2 bg-[#A82424]/10 text-[#A82424] border border-[#A82424]/35 space-y-1">
                      <div>{bidError}</div>
                      {bidErrorCode === "insufficient_buying_power" && (
                        <Link
                          to="/dashboard?tab=wallet"
                          className="inline-block underline font-medium text-[#161513]"
                        >
                          Request Credit Increase in Vault →
                        </Link>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || lot.is_own_lot}
                    className="w-full py-3 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-[11px] font-mono font-medium uppercase tracking-[0.2em] transition-colors disabled:opacity-45"
                  >
                    {lot.is_own_lot
                      ? "Your Consigned Lot"
                      : !user
                        ? "Sign In to Place Bid"
                        : submitting
                          ? "Confirming Bid…"
                          : bidMode === "proxy"
                            ? "Set Proxy Ceiling"
                            : "Place Bid"}
                  </button>
                </form>
              </div>
            ) : lot.status === "passed" ? (
              <div className="space-y-3 border border-[#D8D0C3] bg-[#F4F0E8] p-4">
                <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9C7B4F]">
                  Passed Below Reserve · Private Treaty Open
                </div>
                <p className="text-xs text-[#3F3B35] leading-relaxed">
                  Acquire this piece privately via an escrow-backed offer to the consignor.
                </p>
                <button
                  type="button"
                  onClick={() => jumpToBelowTab("treaty")}
                  className="w-full py-2.5 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-[10.5px] font-mono uppercase tracking-[0.18em] transition-colors"
                >
                  Open Private Treaty Desk
                </button>
              </div>
            ) : (
              <div className="border border-[#D8D0C3] bg-[#F4F0E8] p-4 space-y-3 text-xs text-[#3F3B35] leading-relaxed">
                <p>
                  {lot.status === "upcoming"
                    ? "Exhibition preview — inspect this work on the monolith prior to opening gavel."
                    : lot.status === "sold"
                      ? `Settled via Private Treaty${lot.winner_handle ? ` to ${lot.winner_handle}` : ""} at ${formatMoney(lot.current_price_cents)}.`
                      : lot.winner_handle
                        ? `Auction closed — hammered sold to ${lot.winner_handle} at ${formatUsd(lot.current_price_cents)}.`
                        : "Auction closed — reserve not met."}
                </p>
                {lot.cert_hash && (
                  <Link
                    to={`/verify/${lot.cert_hash}`}
                    onClick={() => audioEngine.click()}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-[10px] font-mono uppercase tracking-[0.16em] transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Verify SHA-256 Certificate
                  </Link>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3 pt-4 border-t border-[#D8D0C3]">
            <div className="space-y-1.5 text-[10.5px] font-mono text-[#6B655C]">
              <div className="flex justify-between">
                <span>Buyer&apos;s Premium (25/20/15%)</span>
                <span className="text-[#161513]">+{formatMoney(estimatedPremium)}</span>
              </div>
              <div className="flex justify-between font-medium text-[#161513]">
                <span>All-In Estimate</span>
                <span>{formatMoney(allInEstimateCents)}</span>
              </div>
              {lot.status === "live" && (
                <div className="flex justify-between">
                  <span>10% Escrow Bid Hold</span>
                  <span className="text-[#7D6038]">{formatMoney(activeHoldCents)}</span>
                </div>
              )}
            </div>

            <div className="pt-2.5 border-t border-[#D8D0C3] flex flex-wrap items-center justify-between gap-2 text-[9.5px] font-mono uppercase tracking-[0.14em]">
              {lot.cert_hash ? (
                <Link
                  to={`/verify/${lot.cert_hash}`}
                  className="text-[#7D6038] hover:text-[#161513] underline"
                >
                  Audit Trail · Verify Hash
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => jumpToBelowTab("certificate")}
                  className="text-[#7D6038] hover:text-[#161513] underline"
                >
                  Audit Trail · Verify Hash
                </button>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleCompare(lot)}
                  className={`inline-flex items-center gap-1 px-2 py-1 border transition-colors ${
                    isComparing(lot.id)
                      ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                      : "border-[#D8D0C3] text-[#161513] hover:border-[#9C7B4F]"
                  }`}
                >
                  {isComparing(lot.id) ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                  <span>Compare</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToBelowTab("gallery")}
                  className="text-[#161513] hover:text-[#9C7B4F] underline"
                >
                  3× Loupe Gallery
                </button>
              </div>
            </div>
          </div>
        </aside>

        {/* AUTHOR PINS INLINE POPOVER (Admin / Owning Consignor) */}
        {authorMode && canAuthor && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 w-80 max-w-[92vw] bg-[#F8F5EE]/96 backdrop-blur-md border border-[#9C7B4F] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="editorial-label text-[#7D6038]">
                Spatial Pin Authoring ({lot.annotations.length}/12)
              </span>
              <button
                type="button"
                onClick={() => {
                  setAuthorMode(false);
                  setDraftPin(null);
                  setEditingPinId(null);
                }}
                className="p-1 text-[#6B655C] hover:text-[#161513]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {draftPin ? (
              <div className="space-y-2 p-2.5 bg-[#F4F0E8] border border-[#D8D0C3]">
                <div className="font-mono text-[10px] text-[#7D6038]">
                  Hit Coords: [{draftPin.join(", ")}]
                </div>
                <input
                  type="text"
                  placeholder="Callout title (e.g., Enamel Bezel)"
                  value={pinLabel}
                  onChange={(e) => setPinLabel(e.target.value)}
                  className="w-full px-2.5 py-1.5 editorial-input text-xs"
                />
                <input
                  type="text"
                  placeholder="Specialist observation…"
                  value={pinDetail}
                  onChange={(e) => setPinDetail(e.target.value)}
                  className="w-full px-2.5 py-1.5 editorial-input text-xs"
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
                  className="w-full py-1.5 bg-[#9C7B4F] text-[#F8F5EE] text-[10px] font-mono uppercase tracking-wider"
                >
                  Drop Pin on Surface
                </button>
              </div>
            ) : (
              <div className="text-[11px] text-[#6B655C] italic">
                Click anywhere on the 3D artifact surface to capture local coordinates.
              </div>
            )}

            {lot.annotations.length > 0 && (
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {lot.annotations.map((ann: SpatialAnnotation, idx: number) =>
                  editingPinId === ann.id ? (
                    <div key={ann.id} className="p-2 bg-[#F4F0E8] border border-[#9C7B4F] space-y-1.5">
                      <input
                        type="text"
                        value={editPinLabel}
                        onChange={(e) => setEditPinLabel(e.target.value)}
                        placeholder="Pin title"
                        className="w-full px-2 py-1 editorial-input text-[11px]"
                      />
                      <input
                        type="text"
                        value={editPinDetail}
                        onChange={(e) => setEditPinDetail(e.target.value)}
                        placeholder="Observation…"
                        className="w-full px-2 py-1 editorial-input text-[11px]"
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
                          className="flex-1 py-1 bg-[#9C7B4F] text-[#F8F5EE] text-[10px] font-mono uppercase"
                        >
                          Update
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPinId(null)}
                          className="px-2 py-1 border border-[#D8D0C3] text-[10px] font-mono uppercase text-[#6B655C]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      key={ann.id}
                      className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 bg-[#F4F0E8] border border-[#D8D0C3]"
                    >
                      <span className="truncate">
                        <span className="font-mono text-[#7D6038] mr-1">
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
                          className="text-[#7D6038] hover:text-[#161513]"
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
                          className="text-[#A82424]"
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

            <div className="flex items-center gap-2 pt-2 border-t border-[#D8D0C3]">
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
                className="flex-1 py-1.5 bg-[#9C7B4F] text-[#F8F5EE] text-[10px] font-mono uppercase tracking-wider disabled:opacity-50"
              >
                {savingPins ? "Saving…" : "Save Pins"}
              </button>
              <button
                type="button"
                onClick={() => setModelModalOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D8D0C3] hover:border-[#9C7B4F] text-[#161513] text-[10px] font-mono uppercase"
              >
                <Box className="w-3 h-3 text-[#9C7B4F]" /> .GLB
              </button>
            </div>
          </div>
        )}

        {/* BOTTOM CENTERED FLOATING 3D CONTROLS PILL */}
        <div className="absolute bottom-4 left-4 right-4 z-20 flex justify-center pointer-events-none">
          <div className="pointer-events-auto">
            <VitrineHud
              hasGlb={Boolean(lot.model_url)}
              xray={xray}
              explode={explode}
              autoRotate={autoRotate}
              loupeActive={heroLoupe}
              canAuthor={canAuthor}
              authorMode={authorMode}
              onToggleOrbit={() => {
                if (heroLoupe) {
                  setHeroLoupe(false);
                  setAutoRotate(true);
                  setResetSignal((n) => n + 1);
                } else {
                  setAutoRotate((v) => !v);
                }
              }}
              onToggleExplode={() => {
                setHeroLoupe(false);
                setExplode((v) => !v);
              }}
              onToggleXray={() => {
                setHeroLoupe(false);
                setXray((v) => !v);
              }}
              onOpenLoupe={() => {
                setHeroLoupe((v) => {
                  const next = !v;
                  if (next) setAuthorMode(false);
                  return next;
                });
              }}
              onToggleAuthor={() => {
                if (!lot.model_url) return;
                setAuthorMode((v) => !v);
                setLabels(true);
                setDraftPin(null);
                setEditingPinId(null);
              }}
              onOpenModelModal={() => setModelModalOpen(true)}
            />
          </div>
        </div>
      </section>

      {/* MOBILE / TABLET COMPACT SUMMARY & BID CONSOLE (below 3D stage on < lg screens) */}
      <section className="lg:hidden border-t border-[#D8D0C3] bg-[#F8F5EE] p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#6B655C]">
              LOT {String(lotPosition).padStart(2, "0")} OF {String(totalLots).padStart(2, "0")} · {lot.lot_number}
            </div>
            <h1 className="font-serif uppercase text-3xl text-[#161513] mt-1">{lot.title}</h1>
          </div>
          <StatusPill status={lot.status} />
        </div>
        <div className="grid grid-cols-2 gap-3 border-y border-[#D8D0C3] py-3">
          <div>
            <div className="editorial-label text-[#6B655C]">Current Bid</div>
            <div className="font-serif text-3xl tabular-nums text-[#161513]">
              {formatMoney(displayPrice)}
            </div>
          </div>
          <div className="text-right">
            <div className="editorial-label text-[#6B655C]">Closing</div>
            <div className="font-mono text-lg tabular-nums text-[#161513]">
              {lot.status === "live" ? formatCountdown(remainingMs) : lot.status.toUpperCase()}
            </div>
          </div>
        </div>
        {lot.status === "live" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || lot.is_own_lot}
              onClick={() => submitBidAmount(lot.min_next_bid_cents, false)}
              className="flex-1 py-3 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-xs font-mono uppercase tracking-[0.18em]"
            >
              Place Bid · {formatMoney(lot.min_next_bid_cents)}
            </button>
            <button
              type="button"
              onClick={() => toggleCompare(lot)}
              className="px-3 py-3 border border-[#D8D0C3] text-xs font-mono uppercase"
            >
              {isComparing(lot.id) ? "Comparing ✓" : "+ Compare"}
            </button>
            <button
              type="button"
              onClick={handleToggleWatch}
              className="px-3 py-3 border border-[#D8D0C3]"
              title="Watch lot"
            >
              <Heart className={`w-4 h-4 ${lot.is_watched ? "fill-[#9C7B4F] text-[#9C7B4F]" : ""}`} />
            </button>
          </div>
        )}
      </section>

      {/* BOTTOM EXHIBITION RAIL */}
      <nav
        aria-label="Exhibition lot rail"
        className="border-y border-[#D8D0C3] bg-[#F8F5EE]"
      >
        <div className="max-w-[1600px] mx-auto px-4 md:px-8 h-14 flex items-center justify-between gap-4 text-[10px] font-mono uppercase tracking-[0.16em]">
          <div className="min-w-0 flex-1">
            {prevLot ? (
              <Link
                to={`/lots/${prevLot.id}`}
                onClick={() => audioEngine.lotSwitch()}
                className="inline-flex items-center gap-2 text-[#6B655C] hover:text-[#161513] transition-colors truncate"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#9C7B4F] shrink-0" />
                <span className="truncate">PREVIOUS: {prevLot.lot_number}</span>
              </Link>
            ) : (
              <span className="text-[#6B655C]/50">EXHIBITION START</span>
            )}
          </div>

          {/* Clickable Exhibition Dot Progress Rail */}
          <div className="hidden md:flex flex-col items-center gap-1 shrink-0">
            <div className="flex items-center gap-1.5">
              {catalogLots.slice(0, 16).map((item) => {
                const active = item.id === lot.id;
                return (
                  <Link
                    key={item.id}
                    to={`/lots/${item.id}`}
                    onClick={() => audioEngine.lotSwitch()}
                    title={`${item.lot_number} — ${item.title}`}
                    className={`transition-all rounded-full ${
                      active
                        ? "w-4 h-1.5 bg-[#9C7B4F]"
                        : "w-1.5 h-1.5 bg-[#D8D0C3] hover:bg-[#6B655C]"
                    }`}
                  />
                );
              })}
            </div>
            <span className="text-[9px] text-[#6B655C] max-w-[340px] truncate">
              LOT {String(lotPosition).padStart(2, "0")} / {String(totalLots).padStart(2, "0")} · {lot.title}
            </span>
          </div>

          <div className="min-w-0 flex-1 text-right">
            {nextLot ? (
              <Link
                to={`/lots/${nextLot.id}`}
                onClick={() => audioEngine.lotSwitch()}
                className="inline-flex items-center gap-2 text-[#161513] hover:text-[#9C7B4F] transition-colors truncate"
              >
                <span className="truncate hidden sm:inline text-[#6B655C]">
                  {formatMoney(displayPrice)} · {lot.status.toUpperCase()} ·
                </span>
                <span className="truncate">NEXT: {nextLot.lot_number}</span>
                <ArrowRight className="w-3.5 h-3.5 text-[#9C7B4F] shrink-0" />
              </Link>
            ) : (
              <span className="text-[#6B655C]/50">END OF CATALOGUE</span>
            )}
          </div>
        </div>
      </nav>

      {/* BELOW-THE-FOLD EDITORIAL SECTIONS (Clean 1px Hairline Tabs) */}
      <section ref={belowFoldRef} className="max-w-[1440px] mx-auto px-4 md:px-10 py-14 space-y-10">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#D8D0C3] pb-3">
          <div className="flex items-center gap-6 overflow-x-auto">
            {(
              [
                { id: "gallery", label: "Studio Gallery & 3× Loupe" },
                { id: "valuation", label: "Valuation & Comps" },
                { id: "history", label: "Bid History & Provenance" },
                { id: "treaty", label: "Private Treaty Desk" },
                { id: "certificate", label: "Certificate & Audit" },
              ] as { id: BelowTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setActiveTab(t.id);
                }}
                className={`text-[10.5px] font-mono uppercase tracking-[0.18em] py-1.5 border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === t.id
                    ? "border-[#9C7B4F] text-[#161513] font-semibold"
                    : "border-transparent text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleWatch}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-[10px] font-mono uppercase tracking-[0.14em] transition-colors ${
                lot.is_watched
                  ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                  : "border-[#D8D0C3] bg-[#F8F5EE] text-[#161513] hover:border-[#9C7B4F]"
              }`}
            >
              <Heart className={`w-3 h-3 ${lot.is_watched ? "fill-current" : ""}`} />
              <span>{lot.is_watched ? "Saved in Watchlist" : "Watch Lot"}</span>
            </button>
            <button
              type="button"
              onClick={() => toggleCompare(lot)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 border text-[10px] font-mono uppercase tracking-[0.14em] transition-colors ${
                isComparing(lot.id)
                  ? "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                  : "border-[#D8D0C3] bg-[#F8F5EE] text-[#161513] hover:border-[#9C7B4F]"
              }`}
            >
              {isComparing(lot.id) ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              <span>{isComparing(lot.id) ? "Comparing" : "Compare"}</span>
            </button>
          </div>
        </div>

        {/* TAB 1: STUDIO GALLERY & 3x MACRO LOUPE */}
        {activeTab === "gallery" && (
          <div id="loupe-gallery" className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="editorial-label text-[#7D6038]">
                High-Resolution Studio Plates · Hover or Touch with 3× Optical Loupe
              </div>
              <span className="text-[10px] font-mono text-[#6B655C]">
                {lot.images.length} archival {lot.images.length === 1 ? "plate" : "plates"}
              </span>
            </div>

            {lot.images.length > 0 ? (
              <div
                className={`grid gap-6 ${
                  lot.images.length === 1 ? "grid-cols-1 max-w-4xl" : "grid-cols-1 md:grid-cols-2"
                }`}
              >
                {lot.images.map((img) => (
                  <figure key={img.id} className="space-y-2">
                    <MacroLoupe
                      src={img.url}
                      alt={img.alt_text || lot.title}
                      className="w-full h-auto max-h-[560px] object-cover"
                    />
                    {img.alt_text && (
                      <figcaption className="text-xs font-mono text-[#6B655C]">
                        Fig. — {img.alt_text}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            ) : (
              <div className="p-10 border border-[#D8D0C3] bg-[#F8F5EE] text-center text-xs font-mono text-[#6B655C]">
                No studio plates uploaded for this lot yet. Inspect the 3D Monolith stage above.
              </div>
            )}
          </div>
        )}

        {/* TAB 2: VALUATION & HISTORICAL COMPS */}
        {activeTab === "valuation" && (
          <ValuationCompsPanel
            lotId={lot.id}
            currentPriceCents={lot.current_price_cents}
            estimateLowCents={lot.estimate_low_cents}
            estimateHighCents={lot.estimate_high_cents}
          />
        )}

        {/* TAB 3: LIVE BID HISTORY, TRAJECTORY & PROVENANCE */}
        {activeTab === "history" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-7 space-y-10">
              <div>
                <div className="editorial-label text-[#7D6038] mb-3">Curatorial Note</div>
                <p className="font-serif text-2xl leading-relaxed text-[#161513] font-normal">
                  {lot.description}
                </p>
              </div>

              <div className="space-y-5">
                <div className="editorial-label text-[#7D6038]">Provenance Timeline</div>
                <div className="border-l border-[#9C7B4F] pl-6 space-y-6">
                  {lot.provenance_events.map((ev) => (
                    <div key={ev.id} className="relative">
                      <span className="absolute -left-[29px] top-1.5 w-2.5 h-2.5 rounded-full bg-[#9C7B4F] border border-[#F8F5EE]" />
                      <div className="font-mono text-xs text-[#7D6038]">{ev.year_label}</div>
                      <div className="font-serif text-2xl text-[#161513] mt-0.5">{ev.title}</div>
                      <div className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#6B655C] mt-0.5">
                        {ev.location}
                      </div>
                      <p className="text-sm text-[#3F3B35] mt-1.5 leading-relaxed">{ev.details}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="border border-[#D8D0C3] bg-[#F8F5EE] overflow-hidden">
                <div className="px-5 py-4 border-b border-[#D8D0C3] flex items-center justify-between">
                  <span className="editorial-label text-[#7D6038]">Live Bid Ledger</span>
                  <span className="font-mono text-[10.5px] text-[#6B655C]">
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
                <div className="max-h-[420px] overflow-y-auto divide-y divide-[#D8D0C3]">
                  {bids.length === 0 ? (
                    <div className="p-10 text-center text-sm text-[#6B655C]">
                      No bids placed yet. Opening bid begins at{" "}
                      <span className="font-mono text-[#161513]">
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
                              ? "bg-[#9C7B4F]/10"
                              : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-mono text-[11.5px] text-[#161513]">
                            <span>{b.bidder_handle}</span>
                            {b.is_auto && (
                              <span className="text-[8.5px] px-1.5 py-0.5 bg-[#F4F0E8] border border-[#D8D0C3] text-[#7D6038] uppercase">
                                Proxy
                              </span>
                            )}
                            {b.triggered_soft_close && (
                              <span className="text-[8.5px] px-1.5 py-0.5 bg-[#A82424] text-[#F8F5EE] uppercase">
                                +2m
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#6B655C] mt-0.5">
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
                              ? "line-through text-[#6B655C]"
                              : "text-[#161513] font-medium"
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
          </div>
        )}

        {/* TAB 4: PRIVATE TREATY DESK */}
        {activeTab === "treaty" && (
          <div className="max-w-3xl space-y-4">
            <PrivateTreatyDesk
              lotId={lot.id}
              lotStatus={lot.status}
              allowSubmit={lot.status === "passed"}
              defaultOfferCents={Math.round(lot.estimate_low_cents * 0.9)}
              onSettled={loadLot}
            />
          </div>
        )}

        {/* TAB 5: CERTIFICATE & CONDITION VERIFICATION */}
        {activeTab === "certificate" && (
          <div id="audit-verify" className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="border border-[#D8D0C3] bg-[#F8F5EE] p-6 space-y-3">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#9C7B4F] shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-mono uppercase tracking-[0.16em] text-[#7D6038]">
                    {lot.condition_grade}
                  </div>
                  <div className="font-mono text-[11px] text-[#3F3B35] mt-0.5">
                    Archive Cert: {lot.authenticity_cert || "Archive Verification Pending"} · {lot.inspector_name}
                  </div>
                </div>
              </div>
              <p className="text-sm text-[#3F3B35] leading-relaxed pt-3 border-t border-[#D8D0C3]">
                {lot.condition_notes}
              </p>
            </div>

            <div className="border border-[#D8D0C3] bg-[#F8F5EE] p-6 space-y-4 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="editorial-label text-[#7D6038]">SHA-256 Registry &amp; Hash-Chained Audit</div>
                <p className="text-xs text-[#3F3B35] leading-relaxed">
                  Every bid, escrow hold, and settlement on {lot.lot_number} is written to the tamper-evident SHA-256 hash-chained audit ledger.
                </p>
                {lot.cert_hash ? (
                  <div className="p-3 bg-[#F4F0E8] border border-[#D8D0C3] font-mono text-[10.5px] break-all text-[#161513]">
                    {lot.cert_hash}
                  </div>
                ) : (
                  <div className="p-3 bg-[#F4F0E8] border border-[#D8D0C3] font-mono text-[10.5px] text-[#6B655C]">
                    Certificate hash seals automatically upon hammer settlement.
                  </div>
                )}
              </div>
              {lot.cert_hash && (
                <Link
                  to={`/verify/${lot.cert_hash}`}
                  className="inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#9C7B4F] hover:bg-[#85663E] text-[#F8F5EE] text-[10.5px] font-mono uppercase tracking-[0.16em]"
                >
                  <FileText className="w-3.5 h-3.5" /> Open Public Verifier &amp; PDF
                </Link>
              )}
            </div>
          </div>
        )}
      </section>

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
            setHeroLoupe(false);
            setAuthorMode(false);
            setXray(false);
            setExplode(false);
            setModelModalOpen(false);
          }}
        />
      </Modal>
    </div>
  );
}
