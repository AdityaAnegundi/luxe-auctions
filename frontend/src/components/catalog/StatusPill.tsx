import type { LotStatus, ReserveStatus } from "../../lib/types";

export function StatusPill({ status }: { status: LotStatus }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)]/55">
        <span className="w-1.5 h-1.5 rounded-full bg-[#DFC89B] animate-live-dot" />
        Live
      </span>
    );
  }
  if (status === "upcoming") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--bg-elevated)] text-[var(--accent-gold-ink)] border border-[var(--accent-gold)]/55">
        Upcoming
      </span>
    );
  }
  if (status === "sold") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--accent-gold)]/18 text-[var(--accent-gold-ink)] border border-[var(--accent-gold)]/55">
        Sold · Settled
      </span>
    );
  }
  if (status === "passed") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--bg-subtle)] text-[var(--accent-bordeaux)] border border-[var(--accent-bordeaux)]/35">
        Passed · Treaty
      </span>
    );
  }
  if (status === "closed") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--bg-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
        Sold / Closed
      </span>
    );
  }
  if (status === "pending_review") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--accent-gold)]/15 text-[var(--accent-gold-ink)] border border-[var(--accent-gold)]/45">
        Pending Review
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-border)]">
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-[0.14em] border border-[var(--border-subtle)] text-[var(--text-muted)]">
      {status}
    </span>
  );
}

export function ReserveBadge({ status }: { status: ReserveStatus }) {
  if (status === "met") {
    return <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--accent-gold-ink)] font-medium">Reserve Met</span>;
  }
  if (status === "no_reserve") {
    return <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--accent-gold-ink)] font-medium">No Reserve</span>;
  }
  return <span className="text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]">Reserve Not Met</span>;
}
