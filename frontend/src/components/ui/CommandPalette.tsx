import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  Check,
  Compass,
  Database,
  Globe2,
  LayoutGrid,
  Moon,
  Play,
  Plus,
  Scale,
  Search,
  ShieldAlert,
  Sun,
  UserCheck,
  Volume2,
  VolumeX,
  Wallet,
} from "lucide-react";
import { apiRequest } from "../../lib/api";
import { audioEngine } from "../../lib/audioEngine";
import { loadMapState, saveMapState } from "../../lib/locations";
import { formatUsd } from "../../lib/format";
import type { CatalogListResponse, DemoAccount, LotSummary } from "../../lib/types";
import { useAuth } from "../../context/AuthContext";
import { useCompare } from "../../context/CompareContext";
import { useTheme } from "../../context/ThemeContext";
import { useAudio } from "../../context/AudioContext";
import { useToast } from "../../context/ToastContext";

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  lot?: LotSummary;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void | Promise<void>;
}

/**
 * Global Command Palette (Ctrl + K / Cmd + K) for instant navigation,
 * lot search, map switching, role switching, theme/audio toggles, and simulator launch.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [lots, setLots] = useState<LotSummary[]>([]);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const { items: compareItems, isComparing, toggleCompare, setDrawerOpen: setCompareDrawerOpen } = useCompare();
  const { theme, toggleTheme } = useTheme();
  const { muted, toggleMute } = useAudio();
  const { pushToast } = useToast();

  // Keyboard listener (Ctrl+K / Cmd+K & custom button event)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        audioEngine.unlock();
        audioEngine.click();
        setOpen((v) => !v);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    const onCustom = () => {
      audioEngine.unlock();
      audioEngine.click();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("luxe:open-command-palette", onCustom);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("luxe:open-command-palette", onCustom);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 20);
    apiRequest<CatalogListResponse>("/api/v1/lots?page_size=48")
      .then((res) => setLots(res.items))
      .catch(() => {});
    apiRequest<DemoAccount[]>("/api/v1/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => setDemoAccounts([]));
  }, [open]);

  const activeLotMatch = location.pathname.match(/^\/lots\/([^/]+)$/);
  const currentLotId = activeLotMatch ? activeLotMatch[1] : null;

  const items = useMemo<CommandItem[]>(() => {
    const actions: CommandItem[] = [
      {
        id: "nav-floorplan",
        group: "Views",
        label: "Salon Floorplan Map",
        hint: "Architectural 4-wing view",
        icon: Compass,
        onSelect: () => {
          saveMapState({ ...loadMapState(), mode: "floorplan" });
          navigate("/");
          window.dispatchEvent(new Event("luxe:map-state-changed"));
        },
      },
      {
        id: "nav-global",
        group: "Views",
        label: "Global Vaults Map",
        hint: "Europe · N. America · Middle East · APAC",
        icon: Globe2,
        onSelect: () => {
          saveMapState({ ...loadMapState(), mode: "global" });
          navigate("/");
          window.dispatchEvent(new Event("luxe:map-state-changed"));
        },
      },
      {
        id: "nav-evening-sale",
        group: "Views",
        label: "Live Evening Sale Stage",
        hint: "Auctioneer rostrum & live stage calls",
        icon: Compass,
        onSelect: () => navigate("/evening-sale"),
      },
      {
        id: "nav-catalog",
        group: "Views",
        label: "Curated Auction Catalog",
        icon: LayoutGrid,
        onSelect: () => navigate("/catalog"),
      },
      {
        id: "nav-wallet",
        group: "Views",
        label: "Collector Wallet & Double-Entry Ledger",
        icon: Wallet,
        onSelect: () => navigate("/dashboard?tab=wallet"),
      },
      {
        id: "nav-compare",
        group: "Views",
        label: `Side-by-Side Lot Comparison (${compareItems.length}/3)`,
        hint: "Compare queued bids, estimates & valuation confidence",
        icon: Scale,
        onSelect: () => setCompareDrawerOpen(true),
      },
      {
        id: "nav-admin-db",
        group: "Admin",
        label: "Admin → Database Explorer",
        icon: Database,
        onSelect: () => navigate("/admin?tab=db"),
      },
      {
        id: "nav-admin-risk",
        group: "Admin",
        label: "Admin → Compliance & Risk",
        icon: ShieldAlert,
        onSelect: () => navigate("/admin?tab=risk"),
      },
      {
        id: "nav-admin-tel",
        group: "Admin",
        label: "Admin → Live Telemetry",
        icon: Activity,
        onSelect: () => navigate("/admin?tab=telemetry"),
      },
      {
        id: "toggle-theme",
        group: "Controls",
        label: theme === "light" ? "Switch to Obsidian & Bordeaux Studio" : "Switch to Warm Alabaster Editorial",
        icon: theme === "light" ? Moon : Sun,
        onSelect: () => toggleTheme(),
      },
      {
        id: "toggle-audio",
        group: "Controls",
        label: muted ? "Unmute Saleroom Audio" : "Mute Saleroom Audio",
        icon: muted ? Volume2 : VolumeX,
        onSelect: () => toggleMute(),
      },
    ];

    if (currentLotId) {
      actions.unshift({
        id: "sim-start",
        group: "Saleroom",
        label: "Simulate Live Saleroom (Competitive)",
        hint: "Spawns virtual Geneva/Tokyo/London paddles",
        icon: Play,
        onSelect: async () => {
          try {
            await apiRequest(`/api/lots/${currentLotId}/simulate`, {
              method: "POST",
              body: JSON.stringify({ action: "start", intensity: "competitive" }),
            });
            pushToast({ tone: "gold", title: "Live Saleroom Simulation Started" });
          } catch {
            pushToast({ tone: "danger", title: "Could not start simulator" });
          }
        },
      });
    }

    demoAccounts.forEach((acct) => {
      actions.push({
        id: `demo-${acct.email}`,
        group: "Switch Role",
        label: `Sign in as ${acct.label} (${acct.paddle_handle})`,
        hint: acct.full_name,
        icon: UserCheck,
        onSelect: async () => {
          await login(acct.email, acct.password);
          pushToast({ tone: "gold", title: `Switched to ${acct.label}` });
        },
      });
    });

    lots.forEach((lot) => {
      actions.push({
        id: `lot-${lot.id}`,
        group: "Lots",
        label: `${lot.lot_number} — ${lot.title}`,
        hint: `${lot.vault_location} · ${formatUsd(lot.bid_count > 0 ? lot.current_price_cents : lot.starting_price_cents)}`,
        lot,
        icon: Compass,
        onSelect: () => {
          audioEngine.lotSwitch();
          navigate(`/lots/${lot.id}`);
        },
      });
    });

    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 18);
    return actions
      .filter(
        (i) =>
          i.label.toLowerCase().includes(q) ||
          i.group.toLowerCase().includes(q) ||
          (i.hint && i.hint.toLowerCase().includes(q)),
      )
      .slice(0, 20);
  }, [
    lots,
    demoAccounts,
    query,
    theme,
    muted,
    currentLotId,
    compareItems.length,
    setCompareDrawerOpen,
    navigate,
    login,
    toggleTheme,
    toggleMute,
    pushToast,
  ]);

  const runItem = (item: CommandItem) => {
    audioEngine.click();
    setOpen(false);
    Promise.resolve(item.onSelect()).catch(() => {});
  };

  if (!open) return null;

  return (
    <div
      onClick={() => setOpen(false)}
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-sm flex items-start justify-center pt-[12vh] px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl glass-hud-strong rounded-sm border border-[var(--border-gold)] overflow-hidden animate-editorial-in"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && items[activeIdx]) {
                e.preventDefault();
                runItem(items[activeIdx]);
              }
            }}
            placeholder="Jump to a lot, switch view, run simulator, or change role…"
            className="flex-1 bg-transparent outline-none text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
          />
          <kbd className="text-[9.5px] font-mono px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[54vh] overflow-y-auto py-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">No matching commands or lots.</div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIdx;
              const compared = item.lot ? isComparing(item.lot.id) : false;
              return (
                <div
                  key={item.id}
                  onMouseEnter={() => setActiveIdx(idx)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                    selected ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB]" : "text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => runItem(item)}
                    className="flex-1 flex items-center gap-3 min-w-0 text-left"
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${selected ? "text-[#DFC89B]" : "text-[var(--accent-gold)]"}`} />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{item.label}</div>
                      {item.hint && (
                        <div className={`text-[10px] truncate ${selected ? "text-[#F6F2EB]/75" : "text-[var(--text-muted)]"}`}>
                          {item.hint}
                        </div>
                      )}
                    </div>
                  </button>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.lot && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (item.lot) toggleCompare(item.lot);
                        }}
                        title={compared ? "Remove from side-by-side comparison" : "Add to side-by-side comparison"}
                        className={`w-6 h-6 rounded-full flex items-center justify-center border transition-colors ${
                          compared
                            ? "bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[#141416]"
                            : selected
                              ? "border-[#DFC89B]/50 text-[#F6F2EB] hover:border-[#DFC89B]"
                              : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-gold)]"
                        }`}
                      >
                        {compared ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      </button>
                    )}
                    <span
                      className={`font-mono text-[9px] uppercase tracking-wider ${
                        selected ? "text-[#DFC89B]" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {item.group}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
