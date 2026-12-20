import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, SlidersHorizontal } from "lucide-react";
import { apiRequest } from "../lib/api";
import { ResilientSocket } from "../lib/ws";
import type { CatalogListResponse, LotSummary } from "../lib/types";
import { LotCard } from "../components/catalog/LotCard";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { audioEngine } from "../lib/audioEngine";

const CAT_TABS = [
  { key: "all", label: "All Departments" },
  { key: "watches", label: "Fine Watches" },
  { key: "cars", label: "Collector Cars" },
  { key: "art", label: "Rare Art" },
  { key: "jewelry", label: "Heritage Jewelry" },
];

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "upcoming", label: "Upcoming" },
  { key: "passed", label: "Passed · Treaty" },
  { key: "sold", label: "Sold" },
  { key: "closed", label: "Closed" },
];

export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<LotSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [searchInput, setSearchInput] = useState(params.get("q") || "");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  const category = params.get("category") || "all";
  const status = params.get("status") || "all";
  const sort = params.get("sort") || "ending_soonest";
  const q = params.get("q") || "";

  const { user } = useAuth();
  const { pushToast } = useToast();

  const updateParam = (key: string, val: string) => {
    audioEngine.click();
    const next = new URLSearchParams(params);
    if (!val || val === "all") next.delete(key);
    else next.set(key, val);
    setParams(next);
  };

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (category !== "all") qs.set("category", category);
      if (status !== "all") qs.set("status", status);
      if (q) qs.set("q", q);
      if (sort) qs.set("sort", sort);
      if (minPrice) qs.set("min_price_cents", String(Math.round(Number(minPrice) * 100)));
      if (maxPrice) qs.set("max_price_cents", String(Math.round(Number(maxPrice) * 100)));
      qs.set("page_size", "24");

      const res = await apiRequest<CatalogListResponse>(`/api/v1/lots?${qs.toString()}`);
      setItems(res.items);
      setTotal(res.total);
      setServerOffsetMs(Date.parse(res.server_now) - Date.now());
    } catch {
      pushToast({ tone: "danger", title: "Failed to load catalog" });
    } finally {
      setLoading(false);
    }
  }, [category, status, q, sort, minPrice, maxPrice, pushToast]);

  useEffect(() => {
    fetchCatalog();
  }, [fetchCatalog]);

  // Live catalog feed updates prices, bid counts, extensions & closeouts in real time
  useEffect(() => {
    const sock = new ResilientSocket({
      path: "/ws/catalog",
      onMessage: (env) => {
        if (!env.lot_id) return;
        if (env.server_now) {
          setServerOffsetMs(Date.parse(env.server_now) - Date.now());
        }
        setItems((prev) =>
          prev.map((lot) => {
            if (lot.id !== env.lot_id) return lot;
            if (env.type === "bid_placed") {
              return {
                ...lot,
                current_price_cents: Number(env.payload.current_price_cents ?? lot.current_price_cents),
                min_next_bid_cents: Number(env.payload.min_next_bid_cents ?? lot.min_next_bid_cents),
                bid_count: Number(env.payload.bid_count ?? lot.bid_count),
                high_bidder_handle: (env.payload.high_bidder_handle as string) ?? lot.high_bidder_handle,
                reserve_status: (env.payload.reserve_status as LotSummary["reserve_status"]) ?? lot.reserve_status,
                ends_at: (env.payload.ends_at as string) ?? lot.ends_at,
                extension_count: Number(env.payload.extension_count ?? lot.extension_count),
              };
            }
            if (env.type === "lot_closed") {
              return { ...lot, status: "closed" };
            }
            if (env.type === "lot_started") {
              return { ...lot, status: "live" };
            }
            return lot;
          }),
        );
      },
    });
    return () => sock.close();
  }, []);

  const handleToggleWatch = async (lotId: string) => {
    if (!user) {
      pushToast({ tone: "gold", title: "Sign in required", message: "Please sign in to manage your watchlist." });
      return;
    }
    try {
      const res = await apiRequest<{ is_watched: boolean }>(`/api/v1/lots/${lotId}/watchlist`, { method: "POST" });
      setItems((prev) => prev.map((l) => (l.id === lotId ? { ...l, is_watched: res.is_watched } : l)));
    } catch {
      pushToast({ tone: "danger", title: "Could not update watchlist" });
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-5 md:px-8 py-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-8 border-b border-[var(--border-subtle)]">
        <div>
          <div className="editorial-label text-champagne mb-2">Digital Saleroom Catalog</div>
          <h1 className="font-serif text-5xl text-[var(--text-primary)]">Curated Auctions</h1>
        </div>
        <div className="text-xs font-mono text-[var(--text-muted)]">
          {total} {total === 1 ? "LOT" : "LOTS"} DISPLAYED
        </div>
      </div>

      {/* Category Underline Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 py-5 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-6 overflow-x-auto pb-1">
          {CAT_TABS.map((tab) => {
            const active = category === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => updateParam("category", tab.key)}
                className={`text-xs uppercase tracking-[0.15em] pb-2 border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? "border-champagne text-champagne font-medium"
                    : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Status Pills */}
        <div className="flex items-center gap-1.5">
          {STATUS_TABS.map((st) => {
            const active = status === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => updateParam("status", st.key)}
                className={`px-3.5 py-1.5 rounded-full text-[11px] uppercase tracking-[0.13em] border transition-colors ${
                  active
                    ? "bg-bordeaux-rich border-champagne/50 text-alabaster"
                    : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-champagne/40"
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Search, Price Range & Sort */}
      <div className="py-5 flex flex-col lg:flex-row lg:items-center gap-3.5 justify-between">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateParam("q", searchInput.trim());
          }}
          className="relative flex-1 max-w-md"
        >
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search maker, reference, title, or lot #…"
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:border-champagne/60 outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
        </form>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-champagne" />
            <input
              type="number"
              min={0}
              placeholder="Min $"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              className="w-28 px-3 py-2 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono outline-none focus:border-champagne/60"
            />
            <span>–</span>
            <input
              type="number"
              min={0}
              placeholder="Max $"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="w-28 px-3 py-2 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs font-mono outline-none focus:border-champagne/60"
            />
          </div>

          <select
            value={sort}
            onChange={(e) => updateParam("sort", e.target.value)}
            className="px-4 py-2 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-xs uppercase tracking-wider text-[var(--text-primary)] outline-none focus:border-champagne/60 cursor-pointer"
          >
            <option value="ending_soonest">Ending Soonest</option>
            <option value="highest_bid">Highest Bid</option>
            <option value="lowest_bid">Lowest Bid</option>
            <option value="most_bids">Most Active</option>
            <option value="newest">Newest Listed</option>
          </select>
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-[4/4.2] rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="py-24 text-center border border-[var(--border-subtle)] rounded-sm bg-[var(--bg-elevated)]">
          <div className="font-serif text-3xl text-[var(--text-primary)]">No matching lots</div>
          <p className="text-sm text-[var(--text-muted)] mt-2">Adjust your department, status, or price filters.</p>
          <button
            type="button"
            onClick={() => {
              setSearchInput("");
              setMinPrice("");
              setMaxPrice("");
              setParams({});
            }}
            className="mt-5 px-5 py-2 rounded-full border border-champagne/50 text-champagne text-xs uppercase tracking-widest hover:bg-champagne/10"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 pt-4">
          {items.map((lot) => (
            <LotCard key={lot.id} lot={lot} serverOffsetMs={serverOffsetMs} onToggleWatch={handleToggleWatch} />
          ))}
        </div>
      )}
    </div>
  );
}
