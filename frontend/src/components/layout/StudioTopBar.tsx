import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  ChevronDown,
  Database,
  LogOut,
  Menu,
  Search,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiRequest } from "../../lib/api";
import type { DemoAccount } from "../../lib/types";
import { useAuth } from "../../context/AuthContext";
import { CURRENCY_LIST, useCurrency, type DisplayCurrency } from "../../context/CurrencyContext";
import { useAudio } from "../../context/AudioContext";
import { useToast } from "../../context/ToastContext";
import { audioEngine } from "../../lib/audioEngine";

export function StudioTopBar() {
  const { user, unreadNotifications, login, logout } = useAuth();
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

  const navLinkCls = (active: boolean) =>
    `px-2.5 py-1 text-[10.5px] uppercase tracking-[0.2em] transition-colors whitespace-nowrap relative ${
      active
        ? "text-[#161513] font-semibold after:content-[''] after:absolute after:left-2.5 after:right-2.5 after:-bottom-[13px] after:h-[1.5px] after:bg-[#9C7B4F]"
        : "text-[#6B655C] hover:text-[#161513]"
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
    <header className="fixed top-0 left-0 right-0 z-50 bg-[#F4F0E8]/95 backdrop-blur-md border-b border-[#D8D0C3] text-[#161513]">
      <div className="max-w-[1600px] mx-auto px-4 md:px-8 h-14 flex items-center justify-between gap-4">
        {/* LEFT: EDITORIAL SERIF WORDMARK */}
        <Link
          to="/"
          onClick={() => audioEngine.click()}
          className="font-serif text-[21px] md:text-[23px] font-medium tracking-[0.22em] uppercase text-[#161513] leading-none shrink-0"
        >
          LUXEAUCTIONS
        </Link>

        {/* CENTER: SPACED UPPERCASE ARCHITECTURAL NAVIGATION */}
        <nav className="hidden lg:flex items-center gap-5">
          <Link to="/salon" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/salon")}>
            Salon
          </Link>
          <Link
            to="/catalog"
            onClick={() => audioEngine.click()}
            className={navLinkCls(location.pathname === "/" || location.pathname === "/catalog")}
          >
            Catalogue
          </Link>
          <Link
            to="/evening-sale"
            onClick={() => audioEngine.click()}
            className={navLinkCls(location.pathname === "/evening-sale")}
          >
            Evening Sale
          </Link>
          <Link to="/consignor" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/consignor")}>
            Consign
          </Link>
          <Link to="/dashboard" onClick={() => audioEngine.click()} className={navLinkCls(location.pathname === "/dashboard")}>
            Vault
          </Link>
        </nav>

        {/* RIGHT: COMPACT LIVE DOT · CURRENCY · CTRL+K · ACCOUNT */}
        <div className="flex items-center gap-2 md:gap-2.5 min-w-0">
          <Link
            to={eveningLive ? "/evening-sale" : "/catalog?status=live"}
            onClick={() => audioEngine.click()}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#F8F5EE] border border-[#D8D0C3] hover:border-[#9C7B4F] text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#161513] transition-colors"
            title={eveningLive ? "Evening Sale Live Now" : "Browse Live Auctions"}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#A82424] animate-live-dot" />
            <span>LIVE</span>
          </Link>

          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as DisplayCurrency)}
            aria-label="Display currency"
            title="Display currency (all settlements in USD)"
            className="hidden sm:block bg-[#F8F5EE] border border-[#D8D0C3] hover:border-[#9C7B4F] px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-[#161513] outline-none cursor-pointer"
          >
            {CURRENCY_LIST.map((c) => (
              <option key={c} value={c} className="bg-[#F8F5EE] text-[#161513]">
                {c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("luxe:open-command-palette"))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#F8F5EE] border border-[#D8D0C3] hover:border-[#9C7B4F] text-[10px] font-mono text-[#161513] transition-colors"
            title="Search & Command Palette (Ctrl + K)"
          >
            <Search className="w-3 h-3 text-[#9C7B4F]" />
            <span className="hidden md:inline text-[#6B655C]">Ctrl+K</span>
          </button>

          {user && (
            <Link
              to="/dashboard?tab=alerts"
              onClick={() => audioEngine.click()}
              className="relative w-8 h-8 flex items-center justify-center bg-[#F8F5EE] border border-[#D8D0C3] hover:border-[#9C7B4F] text-[#161513] transition-colors"
              title="Alerts"
            >
              <Bell className="w-3.5 h-3.5" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-3.5 px-1 bg-[#A82424] text-[8.5px] font-mono text-[#F8F5EE] flex items-center justify-center">
                  {unreadNotifications}
                </span>
              )}
            </Link>
          )}

          {/* Account / Role Switcher / Admin */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                audioEngine.click();
                setSwitcherOpen((v) => !v);
                setAudioOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 border border-[#9C7B4F] bg-[#F8F5EE] hover:bg-[#9C7B4F] text-[#161513] hover:text-[#F8F5EE] text-[10px] font-mono uppercase tracking-[0.12em] transition-colors"
              title="Account, Demo Roles & Admin Console"
            >
              <UserCheck className="w-3 h-3" />
              <span className="hidden sm:inline">
                {user ? user.paddle_handle : "Account"}
              </span>
              <ChevronDown className="w-3 h-3 opacity-75" />
            </button>

            {switcherOpen && (
              <div className="absolute right-0 mt-2 w-72 bg-[#F8F5EE] border border-[#D8D0C3] p-2.5 z-50 space-y-1 text-[#161513]">
                {user && (
                  <div className="px-2.5 py-2 border-b border-[#D8D0C3] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#161513] truncate">{user.full_name}</div>
                      <div className="text-[10px] font-mono text-[#7D6038] uppercase">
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
                      className="p-1.5 hover:bg-[#EAE3D6] text-[#6B655C] hover:text-[#161513]"
                      title="Sign out"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {user?.role === "admin" && (
                  <Link
                    to="/admin"
                    onClick={() => setSwitcherOpen(false)}
                    className="flex items-center justify-between px-2.5 py-2 border border-[#D8D0C3] bg-[#F4F0E8] hover:border-[#9C7B4F] text-[10.5px] font-mono uppercase tracking-[0.14em] text-[#161513]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Database className="w-3.5 h-3.5 text-[#9C7B4F]" />
                      House Admin Console
                    </span>
                    <span className="text-[#9C7B4F]">→</span>
                  </Link>
                )}

                {demoAccounts.length > 0 && (
                  <>
                    <div className="editorial-label text-[#6B655C] px-2.5 pt-1.5">
                      Collector Role Switcher
                    </div>
                    {demoAccounts.map((acct) => (
                      <button
                        key={acct.email}
                        type="button"
                        onClick={() => handleQuickSwitch(acct)}
                        className={`w-full text-left px-2.5 py-2 text-xs transition-colors flex items-center justify-between gap-2 border ${
                          user?.email === acct.email
                            ? "bg-[#F4F0E8] border-[#9C7B4F]"
                            : "border-transparent hover:bg-[#EAE3D6]/60"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#161513]">{acct.label}</div>
                          <div className="text-[10px] text-[#6B655C] truncate">{acct.full_name}</div>
                        </div>
                        <span className="font-mono text-[9.5px] text-[#7D6038] uppercase shrink-0">
                          {acct.role}
                        </span>
                      </button>
                    ))}
                  </>
                )}

                <div className="pt-1 border-t border-[#D8D0C3] flex items-center justify-between gap-2">
                  <Link
                    to="/login"
                    onClick={() => setSwitcherOpen(false)}
                    className="flex-1 text-center py-1.5 bg-[#F4F0E8] border border-[#D8D0C3] hover:border-[#9C7B4F] text-[10px] font-mono uppercase tracking-wider text-[#161513]"
                  >
                    Sign In / Register
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      audioEngine.unlock();
                      setAudioOpen((v) => !v);
                    }}
                    className="px-2.5 py-1.5 bg-[#F4F0E8] border border-[#D8D0C3] hover:border-[#9C7B4F] text-[#6B655C] hover:text-[#161513]"
                    title={muted ? "Unmute saleroom audio" : "Mute saleroom audio"}
                  >
                    {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {audioOpen && (
                  <div className="px-2.5 py-2 border-t border-[#D8D0C3] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="editorial-label text-[#6B655C]">Saleroom Audio</span>
                      <button
                        type="button"
                        onClick={toggleMute}
                        className="text-[10px] font-mono uppercase text-[#9C7B4F] hover:underline"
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
                      className="w-full accent-[#9C7B4F] cursor-pointer"
                    />
                  </div>
                )}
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
            className="lg:hidden w-8 h-8 flex items-center justify-center bg-[#F8F5EE] border border-[#D8D0C3] text-[#161513]"
            aria-label="Toggle navigation menu"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileNavOpen && (
        <nav className="lg:hidden bg-[#F8F5EE] border-t border-[#D8D0C3] px-4 py-2 flex flex-col divide-y divide-[#D8D0C3]">
          {[
            { to: "/", label: "Catalogue" },
            { to: "/salon", label: "Salon Map" },
            { to: "/evening-sale", label: eveningLive ? "Evening Sale · LIVE" : "Evening Sale" },
            { to: "/consignor", label: "Consign" },
            { to: "/dashboard", label: "Vault & Ledger" },
            ...(user?.role === "admin" ? [{ to: "/admin", label: "Admin Console" }] : []),
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              onClick={() => audioEngine.click()}
              className="py-3 text-[11px] font-mono uppercase tracking-[0.18em] text-[#161513]"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
