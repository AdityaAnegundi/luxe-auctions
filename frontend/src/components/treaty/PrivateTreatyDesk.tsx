import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Handshake, RefreshCw, XCircle } from "lucide-react";
import { ApiError, apiRequest } from "../../lib/api";
import { formatUsd, parseDollarsToCents } from "../../lib/format";
import { audioEngine } from "../../lib/audioEngine";
import { useAuth } from "../../context/AuthContext";
import { useCurrency } from "../../context/CurrencyContext";
import { useToast } from "../../context/ToastContext";
import type { PrivateOffer } from "../../lib/types";

interface PrivateTreatyDeskProps {
  lotId?: string;
  lotStatus?: string;
  allowSubmit?: boolean;
  defaultOfferCents?: number;
  onSettled?: () => void;
}

export function PrivateTreatyDesk({
  lotId,
  lotStatus,
  allowSubmit = false,
  defaultOfferCents = 6000000,
  onSettled,
}: PrivateTreatyDeskProps) {
  const { user } = useAuth();
  const { currency, formatMoney } = useCurrency();
  const { pushToast } = useToast();

  const [offers, setOffers] = useState<PrivateOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [offerInput, setOfferInput] = useState(() => String(Math.round(defaultOfferCents / 100)));
  const [offerNote, setOfferNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [counterTargetId, setCounterTargetId] = useState<string | null>(null);
  const [counterAmount, setCounterAmount] = useState("");
  const [counterNote, setCounterNote] = useState("");

  const loadOffers = useCallback(async () => {
    if (!user) {
      setOffers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const url = lotId
        ? `/api/v1/private-offers?lot_id=${encodeURIComponent(lotId)}`
        : "/api/v1/private-offers";
      const rows = await apiRequest<PrivateOffer[]>(url);
      setOffers(rows);
    } catch {
      setOffers([]);
    } finally {
      setLoading(false);
    }
  }, [user, lotId]);

  useEffect(() => {
    loadOffers();
  }, [loadOffers]);

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lotId || !user) return;
    const cents = parseDollarsToCents(offerInput);
    if (!cents) {
      pushToast({ tone: "danger", title: "Enter a valid offer amount in USD" });
      return;
    }
    audioEngine.unlock();
    setSubmitting(true);
    try {
      await apiRequest<PrivateOffer>(`/api/v1/lots/${lotId}/private-offers`, {
        method: "POST",
        body: JSON.stringify({ offer_cents: cents, note: offerNote.trim() }),
      });
      audioEngine.bidChime(true);
      setOfferNote("");
      pushToast({
        tone: "gold",
        title: "Private Treaty Offer Placed",
        message: "10% refundable escrow hold reserved against buying power.",
      });
      await loadOffers();
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Offer Declined",
        message: err instanceof ApiError ? err.message : "Could not submit offer",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (
    offer: PrivateOffer,
    action: "accept" | "reject" | "withdraw",
  ) => {
    if (!user) return;
    audioEngine.unlock();
    try {
      await apiRequest<PrivateOffer>(`/api/v1/private-offers/${offer.id}/respond`, {
        method: "POST",
        body: JSON.stringify({ action }),
      });
      if (action === "accept") {
        audioEngine.gavelClose(true);
        pushToast({
          tone: "gold",
          title: "Private Treaty Settled",
          message: `Lot ${offer.lot_number} sold with Escrow Invoice & SHA-256 Certificate issued.`,
        });
        onSettled?.();
      } else {
        audioEngine.click();
        pushToast({ tone: "neutral", title: `Offer ${action}ed` });
      }
      await loadOffers();
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Action Failed",
        message: err instanceof ApiError ? err.message : "Could not update private offer",
      });
    }
  };

  const handleCounter = async (offer: PrivateOffer) => {
    if (!user) return;
    const cents = parseDollarsToCents(counterAmount);
    if (!cents) {
      pushToast({ tone: "danger", title: "Enter a valid counter amount in USD" });
      return;
    }
    audioEngine.unlock();
    try {
      await apiRequest<PrivateOffer>(`/api/v1/private-offers/${offer.id}/counter`, {
        method: "POST",
        body: JSON.stringify({ counter_cents: cents, note: counterNote.trim() }),
      });
      audioEngine.bidChime(false);
      setCounterTargetId(null);
      setCounterAmount("");
      setCounterNote("");
      pushToast({
        tone: "gold",
        title: "Counter-Offer Dispatched",
        message: `Proposed ${formatMoney(cents)} to ${offer.buyer_handle}.`,
      });
      await loadOffers();
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Counter Failed",
        message: err instanceof ApiError ? err.message : "Could not send counter",
      });
    }
  };

  return (
    <div className="space-y-4">
      {allowSubmit && lotId && lotStatus === "passed" && (
        <form
          onSubmit={handleSubmitOffer}
          className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-subtle)] p-4 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-[0.14em] text-[var(--accent-gold-ink)]">
            <Handshake className="w-4 h-4" /> Submit Private Treaty Offer
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            This passed lot is eligible for private acquisition. Placing an offer reserves a{" "}
            <span className="font-mono text-[var(--text-primary)]">10% refundable escrow hold</span>{" "}
            from verified buying power.
          </p>
          {!user ? (
            <Link
              to="/login"
              className="inline-block px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] font-mono uppercase tracking-wider"
            >
              Sign In to Submit Offer
            </Link>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-[var(--accent-gold-ink)]">
                    USD $
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={offerInput}
                    onChange={(e) => setOfferInput(e.target.value)}
                    placeholder="60000"
                    className="w-full pl-14 pr-3 py-2 rounded-sm editorial-input font-mono text-sm"
                  />
                </div>
                <input
                  type="text"
                  value={offerNote}
                  onChange={(e) => setOfferNote(e.target.value)}
                  placeholder="Optional collector terms / inspection note…"
                  className="w-full px-3 py-2 rounded-sm editorial-input text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-sm bg-[var(--accent-bordeaux)] hover:bg-[var(--accent-bordeaux-hover)] text-[#F6F2EB] border border-[var(--accent-gold)]/60 text-xs font-mono uppercase tracking-[0.14em] disabled:opacity-50"
              >
                {submitting ? "Reserving 10% Hold…" : "Submit Private Treaty Offer"}
              </button>
            </>
          )}
        </form>
      )}

      {/* OFFERS LIST */}
      {loading ? (
        <div className="py-6 text-center text-xs font-mono text-[var(--text-muted)]">
          Loading private treaty desk…
        </div>
      ) : offers.length === 0 ? (
        <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-6 text-center text-xs text-[var(--text-muted)]">
          No private treaty offers recorded{lotId ? " for this lot yet" : " yet"}.
        </div>
      ) : (
        <div className="space-y-3">
          {offers.map((offer) => {
            const isBuyer = user?.id === offer.buyer_id;
            const isSellerSide =
              user?.role === "admin" || (user?.id === offer.consignor_id && user?.id !== offer.buyer_id);

            return (
              <div
                key={offer.id}
                className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <Link
                      to={`/lots/${offer.lot_id}`}
                      className="font-mono text-[10.5px] text-[var(--accent-gold-ink)] hover:underline"
                    >
                      {offer.lot_number}
                    </Link>
                    <h4 className="font-serif text-xl text-[var(--text-primary)]">
                      {offer.lot_title}
                    </h4>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                      Buyer: {offer.buyer_handle} ({offer.buyer_name})
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono uppercase tracking-[0.14em] border ${
                      offer.status === "accepted"
                        ? "bg-[var(--accent-gold)]/20 text-[var(--accent-gold-ink)] border-[var(--accent-gold)]"
                        : offer.status === "countered"
                        ? "bg-[var(--accent-bordeaux)]/15 text-[var(--accent-bordeaux)] border-[var(--accent-bordeaux)]/40"
                        : offer.status === "pending"
                        ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] border-[var(--border-gold)]"
                        : "bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-subtle)]"
                    }`}
                  >
                    {offer.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 py-2 border-y border-[var(--border-subtle)] text-xs font-mono">
                  <div>
                    <div className="text-[9.5px] uppercase text-[var(--text-muted)]">Buyer Offer</div>
                    <div className="text-sm text-[var(--text-primary)] font-semibold">
                      {formatMoney(offer.offer_cents)}
                    </div>
                    {currency !== "USD" && (
                      <div className="text-[9.5px] text-[var(--text-muted)]">
                        {formatUsd(offer.offer_cents)} USD
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase text-[var(--text-muted)]">Counter Price</div>
                    <div className="text-sm text-[var(--accent-gold-ink)] font-semibold">
                      {offer.counter_cents ? formatMoney(offer.counter_cents) : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] uppercase text-[var(--text-muted)]">Est. Range</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {formatMoney(offer.lot_estimate_low_cents)} –{" "}
                      {formatMoney(offer.lot_estimate_high_cents)}
                    </div>
                  </div>
                </div>

                {offer.note && (
                  <div className="text-xs text-[var(--text-secondary)] italic">“{offer.note}”</div>
                )}

                {/* COUNTER INPUT BOX */}
                {counterTargetId === offer.id && (
                  <div className="p-3 rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-gold)] space-y-2">
                    <div className="text-[10px] font-mono uppercase text-[var(--accent-gold-ink)]">
                      Send Counter-Offer (USD)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={counterAmount}
                        onChange={(e) => setCounterAmount(e.target.value)}
                        placeholder={String(Math.round(offer.offer_cents / 100) + 3000)}
                        className="px-3 py-1.5 rounded-sm editorial-input font-mono text-xs"
                      />
                      <input
                        type="text"
                        value={counterNote}
                        onChange={(e) => setCounterNote(e.target.value)}
                        placeholder="Note to collector…"
                        className="px-3 py-1.5 rounded-sm editorial-input text-xs"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setCounterTargetId(null)}
                        className="px-3 py-1 text-[10px] font-mono uppercase border border-[var(--border-subtle)] rounded-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCounter(offer)}
                        className="px-3.5 py-1 text-[10px] font-mono uppercase bg-[var(--accent-bordeaux)] text-[#F6F2EB] rounded-sm"
                      >
                        Dispatch Counter
                      </button>
                    </div>
                  </div>
                )}

                {/* ACTION BUTTONS */}
                {(offer.status === "pending" || offer.status === "countered") && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isSellerSide && offer.status === "pending" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRespond(offer, "accept")}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)] text-[10px] font-mono uppercase tracking-wider"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Accept &amp; Settle
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCounterTargetId(offer.id);
                            setCounterAmount(String(Math.round((offer.offer_cents + 300000) / 100)));
                          }}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] text-[10px] font-mono uppercase tracking-wider"
                        >
                          <RefreshCw className="w-3 h-3" /> Counter
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespond(offer, "reject")}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10px] font-mono uppercase tracking-wider"
                        >
                          <XCircle className="w-3 h-3" /> Decline
                        </button>
                      </>
                    )}

                    {isBuyer && offer.status === "countered" && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleRespond(offer, "accept")}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] border border-[var(--accent-gold)] text-[10px] font-mono uppercase tracking-wider"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Accept Counter ({formatMoney(offer.counter_cents || offer.offer_cents)})
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRespond(offer, "reject")}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] text-[10px] font-mono uppercase tracking-wider"
                        >
                          <XCircle className="w-3 h-3" /> Reject
                        </button>
                      </>
                    )}

                    {(isBuyer || user?.role === "admin") && (
                      <button
                        type="button"
                        onClick={() => handleRespond(offer, "withdraw")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-subtle)] text-[var(--text-muted)] text-[10px] font-mono uppercase tracking-wider"
                      >
                        Withdraw
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
