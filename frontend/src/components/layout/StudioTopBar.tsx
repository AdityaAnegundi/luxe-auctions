import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  Database,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api";
import type { DemoAccount } from "../../lib/types";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { CURRENCY_LIST, useCurrency, type DisplayCurrency } from "../../context/CurrencyContext";
import { useAudio } from "../../context/AudioContext";
import { useToast } from "../../context/ToastContext";
import { audioEngine } from "../../lib/audioEngine";

export function StudioTopBar() {
  const { user, unreadNotifications, login, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { currency, setCurrency } = useCurrency();
  const { muted, volume, toggleMute, setVolume } = useAudio();
  const { pushToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [audioOpen, setAudioOpen] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const [eveningLive, setEveningLive] = useState(false);

  useEffect(() => {
    apiRequest<DemoAccount[]>("/api/v1/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => setDemoAccounts([]));

    const refreshEveningStatus = () => {
      apiRequest<{ session: { status: string } | null }>("/api/v1/evening-sale/state")
        .then((res) => setEveningLive(res.session?.status === "live"))
        .catch(() => setEveningLive(false));
    };
    refreshEveningStatus();
    const handler = () => refreshEveningStatus();
    window.addEventListener("luxe:evening-sale-updated", handler);
    return () => window.removeEventListener("luxe:evening-sale-updated", handler);
  }, []);

  useEffect(() => {
    setMobileNavOpen(false);
    setAudioOpen(false);
    setSwitcherOpen(false);
  }, [location.pathname]);

  const isMap = location.pathname === "/";

  const navLinkCls = (active: boolean) =>
    `px-2.5 py-1 text-[10.5px] uppercase tracking-[0.14em] transition-colors whitespace-nowrap relative ${
      active
        ? "text-[var(--accent-bordeaux)] font-medium after:content-[''] after:absolute after:left-2.5 after:right-2.5 after:-bottom-[2px] after:h-px after:bg-[var(--accent-gold)]"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    }`;

  const handleQuickSwitch = async (acct: DemoAccount) => {
    audioEngine.unlock();
    audioEngine.click();
    setSwitcherOpen(false);
    try {
      await login(acct.email, acct.password);
      audioEngine.bidChime(true);
      pushToast({
        tone: "gold",
        title: `Switched to ${acct.label}`,
        message: `${acct.full_name} · ${acct.paddle_handle}`,
      });
    } catch {
      pushToast({ tone: "danger", title: "Switch failed" });
    }
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 pointer-events-none px-4 md:px-6 pt-3">
      <div className="pointer-events-auto flex items-center justify-between gap-3 h-12 px-4 glass-hud rounded-full">
        {/* TOP-LEFT BRAND WORDMARK */}
        <Link
          to="/"
          onClick={() => audioEngine.click()}
          className="flex items-center gap-2.5 shrink-0"
        >
          <span className="w-6 h-6 rounded-full border border-[var(--accent-gold)]/70 flex items-center justify-center bg-[var(--accent-bordeaux)] text-[#DFC89B] font-serif text-sm font-semibold leading-none">
            L
          </span>
          <span className="font-serif text-[19px] tracking-[0.14em] uppercase text-[var(--text-primary)] leading-none">
            LuxeAuctions
          </span>
        </Link>

        {/* TOP-RIGHT CLEAN LINKS + CONTROLS */}
        <div className="flex items-center gap-1 md:gap-2 min-w-0">
          <nav className="hidden lg:flex items-center gap-1 pr-2 border-r border-[var(--border-subtle)]">
            <Link to="/" onClick={() => audioEngine.click()} className={navLinkCls(isMap)}>
              Lot Map
            </Link>
            <Link
              to="/evening-sale"
              onClick={() => audioEngine.click()}
              className={`${navLinkCls(location.pathname === "/evening-sale")} inline-flex items-center gap-1.5`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  eveningLive
                    ? "bg-[var(--accent-bordeaux)] animate-live-dot"
                    : "bg-[var(--accent-gold)]/65"
                }`}
              />
              Evening Sale
            </Link>
            <Link to="/catalog" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/catalog")}>
              Catalog
            </Link>
            <Link to="/dashboard" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/dashboard")}>
              Dashboard
            </Link>
            <Link to="/consignor" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/consignor")}>
              Consignor
            </Link>
            <Link
              to="/admin?tab=db"
              onClick={() => audioEngine.click()}
              className={`${navLinkCls(location.pathname === "/admin")} inline-flex items-center gap-1`}
            >
              <Database className="w-3 h-3 text-[var(--accent-gold)]" />
              Admin / DB
            </Link>
          </nav>

          {/* Command Palette Trigger (Ctrl+K) */}
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("luxe:open-command-palette"))}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10px] font-mono text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
            title="Open Command Palette (Ctrl + K)"
          >
            <Search className="w-3 h-3 text-[var(--accent-gold)]" />
            <span>⌘K</span>
          </button>

          {/* Demo Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                audioEngine.click();
                setSwitcherOpen((v) => !v);
                setAudioOpen(false);
              }}
              className="inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1 rounded-full border border-[var(--border-gold)] bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10px] tracking-[0.08em] hover:bg-[var(--accent-bordeaux-hover)] transition-colors"
              title="Switch Demo Account or Sign In"
            >
              <UserCheck className="w-3 h-3 text-[#DFC89B]" />
              <span className="font-mono hidden sm:inline">
                {user ? user.paddle_handle : "Demo / Sign In"}
              </span>
              <ChevronDown className="w-3 h-3 text-[#DFC89B]/80" />
            </button>

            {switcherOpen && (
              <div className="absolute right-0 mt-3 w-72 glass-hud-strong rounded-sm p-2.5 border border-[var(--border-gold)] z-50 space-y-1">
                {user && (
                  <div className="px-2.5 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] truncate">{user.full_name}</div>
                      <div className="text-[10px] font-mono text-[var(--accent-gold-ink)] uppercase">
                        {user.role} · {user.paddle_handle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setSwitcherOpen(false);
                        await logout();
                        navigate("/");
                      }}
                      className="p-1.5 rounded-full hover:bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                      title="Sign out"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {demoAccounts.length > 0 && (
                  <>
                    <div className="editorial-label text-[var(--text-muted)] px-2.5 pt-1.5">
                      Quick Demo Switcher
                    </div>
                    {demoAccounts.map((acct) => (
                      <button
                        key={acct.email}
                        type="button"
                        onClick={() => handleQuickSwitch(acct)}
                        className={`w-full text-left px-2.5 py-2 rounded-sm text-xs transition-colors flex items-center justify-between gap-2 ${
                          user?.email === acct.email
                            ? "bg-[var(--accent-bordeaux)]/15 border border-[var(--border-gold)]"
                            : "hover:bg-[var(--bg-subtle)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--text-primary)]">{acct.label}</div>
                          <div className="text-[10px] text-[var(--text-muted)] truncate">{acct.full_name}</div>
                        </div>
                        <span className="font-mono text-[9.5px] text-[var(--accent-gold-ink)] uppercase shrink-0">
                          {acct.role}
                        </span>
                      </button>
                    ))}
                  </>
                )}

                <Link
                  to="/login"
                  onClick={() => setSwitcherOpen(false)}
                  className="block text-center mt-1 py-1.5 rounded-sm border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10px] uppercase tracking-wider text-[var(--accent-gold-ink)]"
                >
                  Full Sign In / Register
                </Link>
              </div>
            )}
          </div>

          {user && (
            <Link
              to="/dashboard?tab=alerts"
              onClick={() => audioEngine.click()}
              className="relative w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] transition-colors"
              title="Alerts"
            >
              <Bell className="w-3.5 h-3.5" />
              {unreadNotifications > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[14px] h-3.5 px-1 rounded-full bg-[var(--accent-bordeaux)] border border-[var(--accent-gold)]/70 text-[8.5px] font-mono text-[#F6F2EB] flex items-center justify-center">
                  {unreadNotifications}
                </span>
              )}
            </Link>
          )}

          {/* Multi-Currency Selector */}
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
            aria-label="Display currency"
            title="Display currency (all settlements in USD)"
            className="hidden sm:block bg-transparent border border-[var(--border-subtle)] hover:border-[var(--border-gold)] rounded-full px-2 py-1 text-[10px] font-mono text-[var(--text-secondary)] outline-none cursor-pointer"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c} value={c} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                {c}
              </option>
            ))}
          </select>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] transition-colors"
            title={theme === "dark" ? "Switch to Warm Alabaster Editorial" : "Switch to Obsidian & Deep Bordeaux Studio"}
          >
            {theme === "dark" ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          {/* Audio Toggle & Volume Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                setAudioOpen((v) => !v);
                setSwitcherOpen(false);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] transition-colors"
              title="Saleroom audio controls"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            {audioOpen && (
              <div className="absolute right-0 mt-3 w-52 glass-hud-strong rounded-sm p-3.5 border border-[var(--border-gold)] z-50">
                <div className="flex items-center justify-between mb-2">
                  <span className="editorial-label text-[var(--text-secondary)]">Audio FX</span>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="text-[10px] uppercase tracking-wider text-[var(--accent-gold-ink)] hover:underline"
                  >
                    {muted ? "Unmute" : "Mute"}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-full accent-[#B8965A] cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setMobileNavOpen((v) => !v);
            }}
            className="lg:hidden w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            aria-label="Toggle navigation menu"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Dropdown */}
      {mobileNavOpen && (
        <nav className="pointer-events-auto lg:hidden mt-2 glass-hud-strong rounded-sm p-2 border border-[var(--border-gold)] flex flex-col gap-0.5">
          {[
            { to: "/", label: "Lot Map" },
            { to: "/evening-sale", label: eveningLive ? "Evening Sale · LIVE" : "Evening Sale" },
            { to: "/catalog", label: "Catalog" },
            { to: "/dashboard", label: "Dashboard" },
            { to: "/consignor", label: "Consignor" },
            { to: "/admin?tab=db", label: "Admin / DB" },
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => audioEngine.click()}
              className="px-3.5 py-2.5 text-xs uppercase tracking-[0.14em] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-sm"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
