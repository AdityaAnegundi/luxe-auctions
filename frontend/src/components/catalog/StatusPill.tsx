import type { LotStatus, ReserveStatus } from "../../lib/types";

export function StatusPill({ status }: { status: LotStatus }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#A82424] text-[#F8F5EE]">
        <span className="w-1.5 h-1.5 rounded-full bg-[#F8F5EE] animate-live-dot" />
        Live
      </span>
    );
  }
  if (status === "upcoming") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#F8F5EE] text-[#9C7B4F] border border-[#D8D0C3]">
        Upcoming
      </span>
    );
  }
  if (status === "sold") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#9C7B4F]/15 text-[#7D6038] border border-[#9C7B4F]/50">
        Sold · Settled
      </span>
    );
  }
  if (status === "passed") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#F4F0E8] text-[#9C7B4F] border border-[#9C7B4F]">
        Private Treaty
      </span>
    );
  }
  if (status === "closed") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#F4F0E8] text-[#6B655C] border border-[#D8D0C3]">
        Closed
      </span>
    );
  }
  if (status === "pending_review") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#9C7B4F]/12 text-[#7D6038] border border-[#9C7B4F]/45">
        Pending Review
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] bg-[#A82424]/10 text-[#A82424] border border-[#A82424]/35">
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 text-[9.5px] font-mono font-medium uppercase tracking-[0.16em] border border-[#D8D0C3] text-[#6B655C]">
      {status}
    </span>
  );
}

export function ReserveBadge({ status }: { status: ReserveStatus }) {
  if (status === "met") {
    return <span className="text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#7D6038] font-medium">Reserve Met</span>;
  }
  if (status === "no_reserve") {
    return <span className="text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#7D6038] font-medium">No Reserve</span>;
  }
  return <span className="text-[9.5px] font-mono uppercase tracking-[0.16em] text-[#6B655C]">Reserve Not Met</span>;
}
