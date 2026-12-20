import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Compass, Globe2, LayoutGrid, Search, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { apiRequest } from "../lib/api";
import { ResilientSocket, type WsStatus } from "../lib/ws";
import type { CatalogListResponse, LotSummary } from "../lib/types";
import { LotCard } from "../components/catalog/LotCard";
import { LotMapPage } from "./LotMapPage";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { audioEngine } from "../lib/audioEngine";

const CAT_TABS = [
  { key: "all", label: "All Lots" },
  { key: "watches", label: "Fine Watches" },
  { key: "cars", label: "Collector Cars" },
  { key: "art", label: "Rare Art" },
  { key: "jewelry", label: "Heritage Jewelry" },
];

const STATUS_TABS = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "upcoming", label: "Upcoming" },
  { key: "passed", label: "Private Treaty" },
  { key: "sold", label: "Sold" },
  { key: "closed", label: "Closed" },
];

export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const [viewMode, setViewMode] = useState<"grid" | "floorplan" | "global">("grid");
  const [items, setItems] = useState<LotSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [wsStatus, setWsStatus] = useState<WsStatus>("connecting");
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

  useEffect(() => {
    const sock = new ResilientSocket({
      path: "/ws/catalog",
      onStatus: setWsStatus,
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
            if (env.type === "lot_closed") return { ...lot, status: "closed" };
            if (env.type === "lot_started") return { ...lot, status: "live" };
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

  const liveCount = items.filter((l) => l.status === "live").length;

  return (
    <div className="min-h-screen bg-[#F4F0E8] text-[#161513] flex flex-col justify-between">
      <div>
        {/* Architectural Masthead */}
        <div className="max-w-[1600px] mx-auto px-4 md:px-8 pt-10 pb-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <div className="editorial-label text-[#9C7B4F] mb-2">
              Geneva · London · New York · Tokyo — Permanent Collection &amp; Sales
            </div>
            <h1 className="font-serif uppercase tracking-[0.04em] text-4xl sm:text-5xl md:text-6xl font-normal text-[#161513] leading-[1.03]">
              Museum Exhibition Catalogue
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* View Toggle: Architectural Grid (Default) | Salon Floorplan | Global Vaults */}
            <div className="inline-flex border border-[#D8D0C3] bg-[#F8F5EE] p-0.5">
              <button
                type="button"
                onClick={() => {
                  audioEngine.click();
                  setViewMode("grid");
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-[10px] font-mono uppercase tracking-[0.16em] transition-colors ${
                  viewMode === "grid"
                    ? "bg-[#9C7B4F] text-[#F8F5EE]"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>Architectural Grid</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.mapSwitch();
                  setViewMode("floorplan");
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 border-l border-[#D8D0C3] text-[10px] font-mono uppercase tracking-[0.16em] transition-colors ${
                  viewMode === "floorplan"
                    ? "bg-[#9C7B4F] text-[#F8F5EE]"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Salon Floorplan</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  audioEngine.mapSwitch();
                  setViewMode("global");
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 border-l border-[#D8D0C3] text-[10px] font-mono uppercase tracking-[0.16em] transition-colors ${
                  viewMode === "global"
                    ? "bg-[#9C7B4F] text-[#F8F5EE]"
                    : "text-[#6B655C] hover:text-[#161513]"
                }`}
              >
                <Globe2 className="w-3.5 h-3.5" />
                <span>Global Vaults</span>
              </button>
            </div>
          </div>
        </div>

        {/* Hairline Filter & Department Strip */}
        <div className="border-y border-[#D8D0C3] bg-[#F8F5EE]">
          <div className="max-w-[1600px] mx-auto px-4 md:px-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4 py-3.5">
            {/* Category Hairline Tabs */}
            <div className="flex items-center gap-6 overflow-x-auto pb-1 lg:pb-0">
              {CAT_TABS.map((tab) => {
                const active = category === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => updateParam("category", tab.key)}
                    className={`text-[10.5px] font-mono uppercase tracking-[0.18em] py-1.5 border-b-2 transition-colors whitespace-nowrap ${
                      active
                        ? "border-[#9C7B4F] text-[#161513] font-semibold"
                        : "border-transparent text-[#6B655C] hover:text-[#161513]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Status Filter Strip */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {STATUS_TABS.map((st) => {
                const active = status === st.key;
                return (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => updateParam("status", st.key)}
                    className={`px-3 py-1 text-[10px] font-mono uppercase tracking-[0.15em] border transition-colors ${
                      active
                        ? st.key === "live"
                          ? "bg-[#A82424] border-[#A82424] text-[#F8F5EE]"
                          : "bg-[#9C7B4F] border-[#9C7B4F] text-[#F8F5EE]"
                        : "border-[#D8D0C3] bg-[#F4F0E8] text-[#6B655C] hover:border-[#9C7B4F] hover:text-[#161513]"
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Search, Price Range & Sort */}
          <div className="border-t border-[#D8D0C3]">
            <div className="max-w-[1600px] mx-auto px-4 md:px-8 py-3 flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  updateParam("q", searchInput.trim());
                }}
                className="relative flex-1 max-w-md"
              >
                <Search className="w-3.5 h-3.5 text-[#9C7B4F] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search maker, reference, title, or lot #…"
                  className="w-full pl-9 pr-3 py-2 bg-[#F4F0E8] border border-[#D8D0C3] focus:border-[#9C7B4F] outline-none text-xs text-[#161513] placeholder:text-[#6B655C]"
                />
              </form>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="inline-flex items-center gap-2 text-xs text-[#6B655C]">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#9C7B4F]" />
                  <input
                    type="number"
                    min={0}
                    placeholder="Min $"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="w-24 px-2.5 py-1.5 bg-[#F4F0E8] border border-[#D8D0C3] text-xs font-mono outline-none focus:border-[#9C7B4F]"
                  />
                  <span>—</span>
                  <input
                    type="number"
                    min={0}
                    placeholder="Max $"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="w-24 px-2.5 py-1.5 bg-[#F4F0E8] border border-[#D8D0C3] text-xs font-mono outline-none focus:border-[#9C7B4F]"
                  />
                </div>

                <select
                  value={sort}
                  onChange={(e) => updateParam("sort", e.target.value)}
                  className="px-3 py-1.5 bg-[#F4F0E8] border border-[#D8D0C3] text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#161513] outline-none focus:border-[#9C7B4F] cursor-pointer"
                >
                  <option value="ending_soonest">Ending Soonest</option>
                  <option value="highest_bid">Highest Bid</option>
                  <option value="lowest_bid">Lowest Bid</option>
                  <option value="most_bids">Most Active</option>
                  <option value="newest">Newest Listed</option>
                </select>

                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#6B655C] pl-2 border-l border-[#D8D0C3]">
                  {total} {total === 1 ? "Lot" : "Lots"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Architectural Grid OR Daylight Architectural Blueprint Views */}
        <div className="max-w-[1600px] mx-auto px-4 md:px-8 py-8">
          {viewMode !== "grid" ? (
            <LotMapPage
              embedded
              forcedMode={viewMode}
              onSelectGrid={() => setViewMode("grid")}
            />
          ) : loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-l border-t border-[#D8D0C3]">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="aspect-[4/4.4] border-r border-b border-[#D8D0C3] bg-[#F8F5EE] animate-pulse"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="py-24 text-center border border-[#D8D0C3] bg-[#F8F5EE]">
              <div className="font-serif uppercase text-3xl text-[#161513]">No Matching Exhibition Lots</div>
              <p className="text-xs font-mono text-[#6B655C] mt-2">
                Adjust your department, status, or price filters.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  setMinPrice("");
                  setMaxPrice("");
                  setParams({});
                }}
                className="mt-5 px-5 py-2 border border-[#9C7B4F] text-[#161513] hover:bg-[#9C7B4F] hover:text-[#F8F5EE] text-[10.5px] font-mono uppercase tracking-[0.16em] transition-colors"
              >
                Reset Catalogue Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-l border-t border-[#D8D0C3]">
              {items.map((lot) => (
                <LotCard
                  key={lot.id}
                  lot={lot}
                  serverOffsetMs={serverOffsetMs}
                  onToggleWatch={handleToggleWatch}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Hairline Escrow Ledger Status Strip */}
      <footer className="border-t border-[#D8D0C3] bg-[#F8F5EE]">
        <div className="max-w-[1600px] mx-auto px-4 md:px-8 py-4 flex flex-wrap items-center justify-between gap-4 text-[10px] font-mono uppercase tracking-[0.18em] text-[#6B655C]">
          <div className="flex items-center gap-2.5 text-[#161513]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#9C7B4F]" />
            <span>Escrow Ledger Verified · Double-Entry 10% Hold Conservation · SHA-256 Audit Chain</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsStatus === "connected" ? "bg-[#A82424] animate-live-dot" : "bg-[#6B655C]"
                }`}
              />
              <span>{liveCount} Live Lots Synced</span>
            </span>
            <span>All Settlements in USD</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
