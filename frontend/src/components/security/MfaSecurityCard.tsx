import { useState } from "react";
import QRCode from "qrcode";
import { KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { audioEngine } from "../../lib/audioEngine";

/**
 * RFC-6238 TOTP 2FA setup & management card with inline standards-compliant SVG QR code.
 */
export function MfaSecurityCard() {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();

  const [secret, setSecret] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  if (!user) return null;

  const handleSetup = async () => {
    audioEngine.click();
    setBusy(true);
    try {
      const res = await apiRequest<{ secret: string; otpauth_uri: string }>("/api/v1/auth/mfa/setup", {
        method: "POST",
      });
      setSecret(res.secret);
      const svg = await QRCode.toString(res.otpauth_uri, {
        type: "svg",
        margin: 1,
        width: 168,
        color: { dark: "#18181B", light: "#FDFBF7" },
      });
      setQrSvg(svg);
    } catch (err) {
      pushToast({ tone: "danger", title: "MFA setup failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.click();
    setBusy(true);
    try {
      await apiRequest("/api/v1/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify({ code: code.trim() }),
      });
      audioEngine.bidChime(true);
      pushToast({
        tone: "gold",
        title: "2FA Enabled",
        message: "Step-up verification is now active for bids ≥ $1M and admin force-closes.",
      });
      setSecret(null);
      setQrSvg(null);
      setCode("");
      await refreshUser();
    } catch (err) {
      pushToast({ tone: "danger", title: "Invalid code", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.click();
    setBusy(true);
    try {
      await apiRequest("/api/v1/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify({ code: code.trim() }),
      });
      pushToast({ tone: "neutral", title: "2FA Disabled" });
      setCode("");
      await refreshUser();
    } catch (err) {
      pushToast({ tone: "danger", title: "Could not disable MFA", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const enabled = Boolean((user as unknown as { totp_enabled?: boolean }).totp_enabled);

  return (
    <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> RFC-6238 TOTP Two-Factor Authentication
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Protect high-value bids (≥ $1,000,000) and Admin force-close actions with a 6-digit authenticator step-up check.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-mono uppercase border ${
            enabled
              ? "border-[var(--border-gold)] bg-[var(--accent-gold)]/15 text-[var(--accent-gold-ink)]"
              : "border-[var(--border-subtle)] text-[var(--text-muted)]"
          }`}
        >
          {enabled ? <ShieldCheck className="w-3 h-3" /> : <ShieldOff className="w-3 h-3" />}
          {enabled ? "MFA Active" : "Not Enabled"}
        </span>
      </div>

      {!enabled && !secret && (
        <button
          type="button"
          disabled={busy}
          onClick={handleSetup}
          className="px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55 disabled:opacity-50"
        >
          {busy ? "Generating…" : "Enable TOTP Authenticator"}
        </button>
      )}

      {!enabled && secret && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-center pt-2 border-t border-[var(--border-subtle)]">
          {qrSvg && (
            <div
              className="md:col-span-4 w-44 h-44 rounded-sm border border-[var(--border-gold)] bg-[#FDFBF7] p-2 mx-auto md:mx-0"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
          )}
          <form onSubmit={handleVerify} className="md:col-span-8 space-y-3">
            <div className="text-xs text-[var(--text-secondary)]">
              Scan this QR code with Google Authenticator, 1Password, or Authy — or enter the secret manually:
            </div>
            <div className="font-mono text-xs px-3 py-2 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-subtle)] break-all text-[var(--accent-gold-ink)]">
              {secret}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                required
                maxLength={8}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-36 px-3.5 py-2 rounded-sm editorial-input font-mono text-sm tracking-[0.2em]"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55"
              >
                Verify &amp; Activate
              </button>
            </div>
          </form>
        </div>
      )}

      {enabled && (
        <form onSubmit={handleDisable} className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <input
            type="text"
            inputMode="numeric"
            required
            maxLength={8}
            placeholder="6-digit code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-36 px-3.5 py-2 rounded-sm editorial-input font-mono text-xs tracking-[0.16em]"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10.5px] uppercase tracking-[0.14em]"
          >
            Disable MFA
          </button>
        </form>
      )}
    </div>
  );
}
