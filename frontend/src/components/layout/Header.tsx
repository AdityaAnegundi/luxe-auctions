import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  Bell,
  LogOut,
  Menu,
  Moon,
  Shield,
  Sparkles,
  Sun,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useAudio } from "../../context/AudioContext";
import { audioEngine } from "../../lib/audioEngine";

export function Header() {
  const { user, unreadNotifications, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { muted, volume, toggleMute, setVolume } = useAudio();
  const [menuOpen, setMenuOpen] = useState(false);
  const [audioOpen, setAudioOpen] = useState(false);
  const navigate = useNavigate();

  const navLinkCls = ({ isActive }: { isActive: boolean }) =>
    `text-[11px] uppercase tracking-[0.16em] transition-colors ${
      isActive
        ? "text-champagne font-medium"
        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
    }`;

  const handleLogout = async () => {
    audioEngine.click();
    await logout();
    navigate("/");
  };

  return (
    <header className="sticky top-0 z-50 glass-hud-strong border-x-0 border-t-0 border-b border-[var(--border-subtle)]">
      <div className="max-w-[1440px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4">
        {/* Wordmark */}
        <Link
          to="/"
          onClick={() => audioEngine.click()}
          className="flex items-center gap-2.5 group shrink-0"
        >
          <span className="w-7 h-7 rounded-sm border border-champagne/60 flex items-center justify-center bg-bordeaux/70 text-champagne font-serif text-lg font-semibold leading-none group-hover:bg-bordeaux-rich transition-colors">
            L
          </span>
          <div className="flex flex-col leading-none">
            <span className="font-serif text-xl tracking-[0.12em] uppercase text-[var(--text-primary)]">
              LuxeAuctions
            </span>
            <span className="text-[8.5px] uppercase tracking-[0.28em] text-champagne/90 mt-0.5">
              Geneva · London · Digital
            </span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-7">
          <NavLink to="/catalog" className={navLinkCls}>
            Auctions
          </NavLink>
          <NavLink to="/catalog?status=live" className={navLinkCls}>
            Live Now
          </NavLink>
          <NavLink to="/catalog?status=upcoming" className={navLinkCls}>
            Upcoming
          </NavLink>
          {user && (
            <NavLink to="/dashboard" className={navLinkCls}>
              My Dashboard
            </NavLink>
          )}
          {user && (user.role === "consignor" || user.role === "admin") && (
            <NavLink to="/consignor" className={navLinkCls}>
              Consignor Studio
            </NavLink>
          )}
          {user && user.role === "admin" && (
            <NavLink to="/admin" className={navLinkCls}>
              <span className="inline-flex items-center gap-1">
                <Shield className="w-3 h-3 text-champagne" />
                Admin
              </span>
            </NavLink>
          )}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {/* Audio Volume Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                audioEngine.unlock();
                setAudioOpen((v) => !v);
              }}
              className="w-9 h-9 rounded-full flex items-center justify-center border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-champagne hover:border-champagne/40 transition-colors"
              title="Saleroom audio controls"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            {audioOpen && (
              <div className="absolute right-0 mt-2 w-52 glass-hud-strong rounded-xl p-3.5 border border-[var(--border-gold)] z-50">
                <div className="flex items-center justify-between mb-2">
                  <span className="editorial-label text-[var(--text-secondary)]">Saleroom Audio</span>
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="text-[10px] uppercase tracking-wider text-champagne hover:underline"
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
                  className="w-full accent-[#C6A76E] cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-[var(--text-muted)] mt-1">
                  <span>0%</span>
                  <span>{muted ? "MUTED" : `${Math.round(volume * 100)}%`}</span>
                  <span>100%</span>
                </div>
              </div>
            )}
          </div>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-full flex items-center justify-center border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-champagne hover:border-champagne/40 transition-colors"
            title={theme === "dark" ? "Switch to Warm Daylight Gallery" : "Switch to Obsidian Dark Studio"}
          >
            {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user ? (
            <>
              <Link
                to="/dashboard?tab=alerts"
                onClick={() => audioEngine.click()}
                className="relative w-9 h-9 rounded-full flex items-center justify-center border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-champagne hover:border-champagne/40 transition-colors"
                title="Alerts & Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-bordeaux-rich border border-champagne/50 text-[9px] font-mono text-alabaster flex items-center justify-center">
                    {unreadNotifications}
                  </span>
                )}
              </Link>

              <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[var(--border-subtle)]">
                <div className="text-right leading-tight">
                  <div className="text-[11px] font-medium text-[var(--text-primary)]">{user.full_name}</div>
                  <div className="text-[9.5px] font-mono text-champagne">{user.paddle_handle}</div>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-white/10 transition-colors"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <Link
              to="/login"
              onClick={() => audioEngine.click()}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-[11px] uppercase tracking-[0.14em] border border-champagne/40 transition-colors"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </Link>
          )}

          {/* Mobile Drawer Trigger */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="lg:hidden w-9 h-9 rounded-full flex items-center justify-center border border-[var(--border-subtle)] text-[var(--text-primary)]"
          >
            {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {menuOpen && (
        <div className="lg:hidden border-t border-[var(--border-subtle)] px-5 py-4 space-y-3 bg-[var(--bg-elevated)]">
          <div className="flex flex-col gap-3">
            <Link to="/catalog" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em]">
              Auctions
            </Link>
            <Link to="/catalog?status=live" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em]">
              Live Now
            </Link>
            <Link to="/catalog?status=upcoming" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em]">
              Upcoming
            </Link>
            {user ? (
              <>
                <Link to="/dashboard" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em]">
                  My Dashboard
                </Link>
                {(user.role === "consignor" || user.role === "admin") && (
                  <Link to="/consignor" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em]">
                    Consignor Studio
                  </Link>
                )}
                {user.role === "admin" && (
                  <Link to="/admin" onClick={() => setMenuOpen(false)} className="text-xs uppercase tracking-[0.16em] text-champagne">
                    Admin Console
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    handleLogout();
                  }}
                  className="text-left text-xs uppercase tracking-[0.16em] text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]"
                >
                  Sign Out ({user.paddle_handle})
                </button>
              </>
            ) : (
              <Link
                to="/login"
                onClick={() => setMenuOpen(false)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-bordeaux-rich text-alabaster text-xs uppercase tracking-[0.14em]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Sign In / Demo Access
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
