import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Download, ShieldAlert, ShieldCheck } from "lucide-react";
import { apiRequest, buildApiUrl } from "../lib/api";
import { FULFILLMENT_STAGES, formatUsd } from "../lib/format";
import type { CertificateVerification } from "../lib/types";
import { audioEngine } from "../lib/audioEngine";

export function VerifyCertificatePage() {
  const { certHash } = useParams<{ certHash: string }>();
  const [data, setData] = useState<CertificateVerification | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!certHash) return;
    setLoading(true);
    setError(null);
    apiRequest<CertificateVerification>(`/api/certificates/${certHash}`)
      .then(setData)
      .catch(() => setError("Certificate hash not found in the LuxeAuctions cryptographic registry."))
      .finally(() => setLoading(false));
  }, [certHash]);

  if (loading) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <div className="font-serif text-3xl text-[var(--accent-gold-ink)] animate-pulse">
          Verifying SHA-256 Registry Seal…
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto py-24 px-5 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-[var(--danger-text)] mx-auto" />
        <h1 className="font-serif text-4xl">Verification Failed</h1>
        <p className="text-sm text-[var(--text-muted)]">{error}</p>
        <Link to="/" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] text-xs uppercase tracking-widest">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Lot Map
        </Link>
      </div>
    );
  }

  const stageIdx = Math.max(
    0,
    FULFILLMENT_STAGES.findIndex((s) => s.key === (data.fulfillment_stage || "escrow_pending")),
  );

  return (
    <div className="max-w-4xl mx-auto px-5 md:px-8 py-12 space-y-8 animate-editorial-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/"
          onClick={() => audioEngine.click()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[var(--border-subtle)] hover:border-[var(--border-gold)] text-[10.5px] uppercase tracking-[0.14em]"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[var(--accent-gold)]" /> Lot Map
        </Link>

        <a
          href={buildApiUrl(`/api/certificates/${data.cert_hash}/pdf`)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => audioEngine.click()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] text-[10.5px] uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55"
        >
          <Download className="w-3.5 h-3.5" /> Download Official PDF
        </a>
      </div>

      {/* Main Certificate Card */}
      <div className="rounded-sm border-2 border-[var(--border-gold)] bg-[var(--bg-elevated)] p-7 md:p-10 space-y-8 shadow-gallery">
        <div className="text-center space-y-2 pb-6 border-b border-[var(--border-subtle)]">
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[var(--accent-gold)]/15 border border-[var(--border-gold)] text-[10px] font-mono uppercase tracking-[0.15em] text-[var(--accent-gold-ink)]">
            <ShieldCheck className="w-3.5 h-3.5" />
            {data.verified ? "SHA-256 Cryptographically Verified Authentic" : "Integrity Mismatch"}
          </div>
          <h1 className="font-serif text-4xl md:text-5xl text-[var(--text-primary)] pt-2">
            {data.lot_title}
          </h1>
          <p className="text-xs font-mono text-[var(--text-muted)] uppercase tracking-[0.14em]">
            {data.lot_number} · {data.maker} · {data.payload.year_label}
          </p>
        </div>

        {/* Lot Photo + Key Settlement Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {data.image_url && (
            <div className="md:col-span-5 overflow-hidden rounded-sm border border-[var(--border-subtle)] bg-obsidian">
              <img src={data.image_url} alt={data.lot_title} className="w-full h-56 object-cover" />
            </div>
          )}
          <div className={`${data.image_url ? "md:col-span-7" : "md:col-span-12"} space-y-3 text-xs`}>
            {[
              ["Winning Paddle", data.winner_handle],
              ["Vault Origin", data.vault_location],
              ["Archive Certificate", data.authenticity_cert || "House Verified"],
              ["Condition Grade", data.payload.condition_grade || "Museum Grade"],
              ["Invoice Number", data.invoice_number || "Pending"],
              ["Hammer Price", formatUsd(data.hammer_price_cents)],
              ["Tiered Buyer's Premium", formatUsd(data.buyers_premium_cents)],
              ["Total Settlement", formatUsd(data.total_cents)],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 pb-2 border-b border-[var(--border-subtle)]">
                <span className="editorial-label text-[var(--text-muted)]">{k}</span>
                <span className="font-mono text-[var(--text-primary)] font-medium text-right">{v}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 4-Stage Post-Win Fulfillment Tracker */}
        <div className="space-y-3 pt-2">
          <div className="editorial-label text-[var(--accent-gold-ink)]">Post-Win Vault &amp; Armored Transit Status</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {FULFILLMENT_STAGES.map((st, idx) => {
              const done = idx <= stageIdx;
              return (
                <div
                  key={st.key}
                  className={`p-3 rounded-sm border text-[10.5px] flex items-center gap-2 ${
                    done
                      ? "border-[var(--border-gold)] bg-[var(--accent-bordeaux)]/10 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] text-[var(--text-muted)] opacity-65"
                  }`}
                >
                  <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${done ? "text-[var(--accent-gold)]" : "opacity-40"}`} />
                  <span className="leading-tight font-medium">{st.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Provenance */}
        {data.payload.provenance && data.payload.provenance.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="editorial-label text-[var(--accent-gold-ink)]">Sealed Provenance Ledger</div>
            <div className="space-y-2.5 border-l border-[var(--border-gold)] pl-4">
              {data.payload.provenance.map((ev, i) => (
                <div key={i} className="text-xs">
                  <span className="font-mono text-[var(--accent-gold-ink)] mr-2">{ev.year_label}</span>
                  <strong className="text-[var(--text-primary)]">{ev.title}</strong>
                  <span className="text-[var(--text-muted)]"> — {ev.location}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* SHA-256 Digest Comparison */}
        <div className="rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-subtle)] p-4 space-y-1.5 font-mono text-[10.5px]">
          <div className="text-[var(--accent-gold-ink)] uppercase tracking-wider">SHA-256 Fingerprint</div>
          <div className="break-all text-[var(--text-primary)]">{data.cert_hash}</div>
          <div className="text-[var(--text-muted)] pt-1">
            Recomputed live: <span className={data.verified ? "text-[var(--accent-gold-ink)]" : "text-[var(--danger-text)]"}>{data.verified ? "EXACT MATCH" : "MISMATCH"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
