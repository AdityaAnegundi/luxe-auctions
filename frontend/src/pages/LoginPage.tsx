import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Shield, Sparkles, UserCheck } from "lucide-react";
import { apiRequest, ApiError } from "../lib/api";
import type { DemoAccount } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { audioEngine } from "../lib/audioEngine";

export function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"bidder" | "consignor">("bidder");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  const { login, register } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    apiRequest<DemoAccount[]>("/api/v1/auth/demo-accounts")
      .then(setDemoAccounts)
      .catch(() => setDemoAccounts([]));
  }, []);

  const redirectForRole = (r: string) => {
    if (r === "admin") navigate("/admin");
    else if (r === "consignor") navigate("/consignor");
    else navigate("/dashboard");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.unlock();
    setError(null);
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register({ email, password, full_name: fullName, role });
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: `Welcome, ${user.full_name}`, message: `Assigned ${user.paddle_handle}` });
      redirectForRole(user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed.");
      audioEngine.outbidAlert();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async (acct: DemoAccount) => {
    audioEngine.unlock();
    audioEngine.click();
    setSubmitting(true);
    setError(null);
    try {
      const user = await login(acct.email, acct.password);
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: `Signed in as ${acct.label}`, message: `${acct.full_name} · ${acct.paddle_handle}` });
      redirectForRole(user.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Demo login failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[82vh] max-w-[1200px] mx-auto px-5 md:px-8 py-14 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
      {/* Left: Auth Form */}
      <div className="lg:col-span-6 glass-hud-strong rounded-xl p-7 md:p-9 border border-[var(--border-gold)]">
        <div className="editorial-label text-champagne mb-2">Saleroom Credentials</div>
        <h1 className="font-serif text-4xl text-[var(--text-primary)] mb-1">
          {mode === "login" ? "Sign In to Bid" : "Register Your Paddle"}
        </h1>
        <p className="text-xs text-[var(--text-muted)] mb-6">
          JWT rotation with Argon2id security and anonymized paddle handles on every lot.
        </p>

        <div className="grid grid-cols-2 p-0.5 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-subtle)] mb-6">
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setMode("login");
              setError(null);
            }}
            className={`py-2 rounded-sm text-xs uppercase tracking-[0.14em] transition-colors ${
              mode === "login" ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] font-medium" : "text-[var(--text-muted)]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              audioEngine.click();
              setMode("register");
              setError(null);
            }}
            className={`py-2 rounded-sm text-xs uppercase tracking-[0.14em] transition-colors ${
              mode === "register" ? "bg-[var(--accent-bordeaux)] text-[#F6F2EB] font-medium" : "text-[var(--text-muted)]"
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <>
              <div>
                <label className="editorial-label text-[var(--text-secondary)] block mb-1.5">Full Name</label>
                <input
                  required
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm"
                  placeholder="Elena Rostova"
                />
              </div>
              <div>
                <label className="editorial-label text-[var(--text-secondary)] block mb-1.5">Account Type</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as "bidder" | "consignor")}
                  className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm"
                >
                  <option value="bidder">Collector / Bidder</option>
                  <option value="consignor">Estate Consignor</option>
                </select>
              </div>
            </>
          )}

          <div>
            <label className="editorial-label text-[var(--text-secondary)] block mb-1.5">Email Address</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm"
              placeholder="collector@luxeauctions.com"
            />
          </div>

          <div>
            <label className="editorial-label text-[var(--text-secondary)] block mb-1.5">Password</label>
            <input
              required
              minLength={mode === "register" ? 8 : 1}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-4 py-2.5 rounded-sm editorial-input text-sm"
              placeholder="••••••••••••"
            />
          </div>

          {error && (
            <div className="text-xs rounded-sm px-3.5 py-2.5 bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-border)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-lg bg-bordeaux-rich hover:bg-bordeaux-bright text-alabaster text-xs uppercase tracking-[0.16em] font-medium border border-champagne/50 transition-colors disabled:opacity-50"
          >
            {submitting ? "Authenticating…" : mode === "login" ? "Enter Saleroom" : "Create Account"}
          </button>
        </form>
      </div>

      {/* Right: Clean Demo Access Switcher */}
      <div className="lg:col-span-6 space-y-5">
        <div className="glass-hud rounded-xl p-6 md:p-7 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="editorial-label text-champagne flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" /> Local Evaluation Switcher
              </div>
              <h2 className="font-serif text-3xl text-[var(--text-primary)] mt-1">Demo Accounts</h2>
            </div>
            <Shield className="w-5 h-5 text-champagne/60" />
          </div>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            One-click sign-in for seeded roles (disabled automatically when <code className="font-mono text-champagne">ENABLE_DEMO_LOGIN=false</code>).
            To test live two-session bidding, open an incognito window and pick <strong>Rival Bidder</strong>.
          </p>

          <div className="space-y-2.5 pt-2">
            {demoAccounts.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin(acct)}
                className="w-full text-left rounded-lg p-4 border border-[var(--border-subtle)] hover:border-champagne/60 hover:bg-white/5 transition-all flex items-center justify-between gap-4 group"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-champagne" />
                    <span className="text-sm font-medium text-[var(--text-primary)] group-hover:text-champagne transition-colors">
                      {acct.label}
                    </span>
                    <span className="text-[9.5px] font-mono uppercase px-2 py-0.5 rounded-full border border-champagne/30 text-champagne">
                      {acct.role}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-1">{acct.full_name} · {acct.description}</div>
                  <div className="text-[10.5px] font-mono text-[var(--text-muted)] mt-1">{acct.email}</div>
                </div>
                <div className="font-mono text-[11px] text-champagne shrink-0">{acct.paddle_handle}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
