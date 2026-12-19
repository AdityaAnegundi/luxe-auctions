import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Box, ShieldCheck, Timer, Volume2 } from "lucide-react";
import { apiRequest } from "../lib/api";
import type { CatalogListResponse, LotSummary } from "../lib/types";
import { LotCard } from "../components/catalog/LotCard";
import { formatCountdown, formatUsd } from "../lib/format";
import { useCountdown } from "../hooks/useCountdown";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { audioEngine } from "../lib/audioEngine";

const CATEGORIES = [
  { key: "watches", title: "Fine Watches", note: "Grand complications & independents", img: "/static/images/lot-02-royaloak.jpg" },
  { key: "cars", title: "Collector Cars", note: "Concours-grade Italian & German icons", img: "/static/images/lot-04-ferrari.jpg" },
  { key: "art", title: "Rare Art", note: "Post-war abstraction & bronze editions", img: "/static/images/lot-07-art.jpg" },
  { key: "jewelry", title: "Heritage Jewelry", note: "Signed Art Deco & unheated gemstones", img: "/static/images/lot-11-ruby.jpg" },
];

export function HomePage() {
  const [lots, setLots] = useState<LotSummary[]>([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const { user } = useAuth();
  const { pushToast } = useToast();

  useEffect(() => {
    apiRequest<CatalogListResponse>("/api/v1/lots?status=live&sort=ending_soonest&page_size=6")
      .then((res) => {
        setLots(res.items);
        setServerOffsetMs(Date.parse(res.server_now) - Date.now());
      })
      .catch(() => {});
  }, []);

  const heroLot = lots.find((l) => l.is_featured) || lots[0] || null;
  const heroRemaining = useCountdown(heroLot?.ends_at || null, serverOffsetMs, 1000);

  const handleToggleWatch = async (lotId: string) => {
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in to save lots", message: "Use the demo switcher for instant bidder access." });
      return;
    }
    try {
      const res = await apiRequest<{ is_watched: boolean }>(`/api/v1/lots/${lotId}/watchlist`, { method: "POST" });
      setLots((prev) => prev.map((l) => (l.id === lotId ? { ...l, is_watched: res.is_watched } : l)));
    } catch {
      pushToast({ tone: "danger", title: "Could not update watchlist" });
    }
  };

  return (
    <div>
      {/* Full-Bleed Editorial Hero */}
      <section className="relative min-h-[78vh] flex items-end overflow-hidden border-b border-[var(--border-subtle)] bg-obsidian">
        {heroLot?.primary_image_url && (
          <img
            src={heroLot.primary_image_url}
            alt={heroLot.title}
            className="absolute inset-0 w-full h-full object-cover object-center opacity-70 scale-[1.02]"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(95deg, rgba(12,12,14,0.95) 0%, rgba(18,14,16,0.78) 45%, rgba(74,14,28,0.28) 100%)",
          }}
        />

        <div className="relative z-10 max-w-[1440px] w-full mx-auto px-5 md:px-8 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-end">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full border border-champagne/40 bg-black/45 backdrop-blur-md">
              <span className="w-1.5 h-1.5 rounded-full bg-champagne animate-live-dot" />
              <span className="editorial-label text-champagne">Evening Digital Saleroom · Live</span>
            </div>

            <h1 className="font-serif text-5xl sm:text-6xl lg:text-7xl leading-[1.02] text-alabaster font-normal">
              Rare Craftsmanship,
              <br />
              <em className="text-champagne-light font-normal">Collected Under Glass.</em>
            </h1>

            <p className="text-sm sm:text-base text-alabaster/80 max-w-xl leading-relaxed font-light">
              Inspect museum-grade horology, collector motorcars, fine art, and signed high jewelry
              inside our interactive 3D WebGL Glass Vitrine — backed by atomic real-time bidding,
              proxy protection, and soft-close anti-sniping.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <Link
                to={heroLot ? `/lots/${heroLot.id}` : "/catalog"}
                onClick={() => audioEngine.click()}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-xs uppercase tracking-[0.16em] border border-champagne/50 transition-colors"
              >
                <Box className="w-4 h-4 text-champagne" />
                <span>Enter 3D Vitrine</span>
              </Link>
              <Link
                to="/catalog"
                onClick={() => audioEngine.click()}
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full bg-white/10 hover:bg-white/15 backdrop-blur-md text-alabaster text-xs uppercase tracking-[0.16em] border border-white/20 transition-colors"
              >
                <span>Browse All Lots</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>

          {heroLot && (
            <div className="lg:col-span-5 flex lg:justify-end">
              <div className="glass-hud-strong rounded-xl p-6 w-full max-w-md border border-champagne/30 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] text-champagne tracking-wider">{heroLot.lot_number}</span>
                  <span className="editorial-label text-alabaster/70">Featured Highlight</span>
                </div>
                <div>
                  <h2 className="font-serif text-3xl text-alabaster leading-tight">{heroLot.title}</h2>
                  <p className="text-xs text-alabaster/65 mt-1">{heroLot.subtitle}</p>
                </div>
                <div className="grid grid-cols-2 gap-4 pt-3 border-t border-white/10">
                  <div>
                    <div className="editorial-label text-alabaster/55">Current Bid</div>
                    <div className="font-mono text-2xl tabular-nums text-champagne-light mt-0.5">
                      {formatUsd(heroLot.bid_count > 0 ? heroLot.current_price_cents : heroLot.starting_price_cents)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="editorial-label text-alabaster/55">Closes In</div>
                    <div className="font-mono text-2xl tabular-nums text-alabaster mt-0.5">
                      {formatCountdown(heroRemaining)}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* House Pillars */}
      <section className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-7 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex items-start gap-3.5">
            <ShieldCheck className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.14em]">Atomic Bid Integrity</div>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Row-locked transactions and unique winning amounts eliminate race-condition collisions.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3.5">
            <Timer className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.14em]">Anti-Sniping Soft Close</div>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Bids inside the final 30 seconds automatically extend the saleroom clock by 2 minutes.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3.5">
            <Volume2 className="w-5 h-5 text-champagne shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-medium uppercase tracking-[0.14em]">3D Vitrine &amp; Live Acoustics</div>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Inspect X-Ray movements, exploded assemblies, and spatial provenance pins with subtle audio cues.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Live Highlights */}
      <section className="max-w-[1440px] mx-auto px-5 md:px-8 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <div className="editorial-label text-champagne mb-2">Now Hammering</div>
            <h2 className="font-serif text-4xl text-[var(--text-primary)]">Live Auction Highlights</h2>
          </div>
          <Link
            to="/catalog?status=live"
            onClick={() => audioEngine.click()}
            className="inline-flex items-center gap-1.5 text-xs uppercase tracking-[0.16em] text-champagne hover:underline"
          >
            <span>View Full Live Sale</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {lots.map((lot) => (
            <LotCard key={lot.id} lot={lot} serverOffsetMs={serverOffsetMs} onToggleWatch={handleToggleWatch} />
          ))}
        </div>
      </section>

      {/* 4 Departments */}
      <section className="max-w-[1440px] mx-auto px-5 md:px-8 pb-10">
        <div className="mb-10">
          <div className="editorial-label text-champagne mb-2">Departments</div>
          <h2 className="font-serif text-4xl text-[var(--text-primary)]">Explore Our Salerooms</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {CATEGORIES.map((cat) => (
            <Link
              key={cat.key}
              to={`/catalog?category=${cat.key}`}
              onClick={() => audioEngine.click()}
              className="group relative aspect-[3/4] overflow-hidden rounded-sm border border-[var(--border-subtle)] hover:border-champagne/50 transition-colors bg-obsidian"
            >
              <img
                src={cat.img}
                alt={cat.title}
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105 opacity-80"
              />
              <div
                className="absolute inset-0"
                style={{
                  background: "linear-gradient(180deg, transparent 38%, rgba(12,12,14,0.94) 100%)",
                }}
              />
              <div className="absolute bottom-5 left-5 right-5">
                <h3 className="font-serif text-3xl text-alabaster group-hover:text-champagne-light transition-colors">
                  {cat.title}
                </h3>
                <p className="text-xs text-alabaster/70 mt-1">{cat.note}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
