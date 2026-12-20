import { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Send, Trash2, Webhook } from "lucide-react";
import { apiRequest, ApiError } from "../../lib/api";
import { useToast } from "../../context/ToastContext";
import { audioEngine } from "../../lib/audioEngine";

interface WebhookEndpoint {
  id: string;
  name: string;
  url: string;
  secret_preview: string;
  events: string[];
  is_active: boolean;
  created_at: string;
}

interface WebhookDelivery {
  id: string;
  endpoint_id: string;
  event_type: string;
  signature: string;
  status_code: number | null;
  attempt_count: number;
  status: string;
  error_message: string | null;
  created_at: string;
}

const AVAILABLE_EVENTS = ["bid.placed", "lot.extended", "lot.closed", "risk.flagged"];

export function WebhooksPanel() {
  const { pushToast } = useToast();
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([...AVAILABLE_EVENTS]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [eps, dels] = await Promise.all([
        apiRequest<WebhookEndpoint[]>("/api/admin/webhooks"),
        apiRequest<WebhookDelivery[]>("/api/admin/webhooks/deliveries?limit=40"),
      ]);
      setEndpoints(eps);
      setDeliveries(dels);
    } catch {
      pushToast({ tone: "danger", title: "Failed to load webhooks" });
    }
  }, [pushToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    audioEngine.click();
    setBusy(true);
    try {
      const created = await apiRequest<WebhookEndpoint & { secret: string }>("/api/admin/webhooks", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), url: url.trim(), events: selectedEvents }),
      });
      setRevealedSecret(created.secret);
      setName("");
      setUrl("");
      audioEngine.bidChime(true);
      pushToast({ tone: "gold", title: "Webhook Registered", message: "Copy the signing secret shown below." });
      await load();
    } catch (err) {
      pushToast({ tone: "danger", title: "Registration failed", message: err instanceof ApiError ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async (id: string) => {
    audioEngine.click();
    try {
      const res = await apiRequest<WebhookDelivery>(`/api/admin/webhooks/${id}/test`, { method: "POST" });
      pushToast({
        tone: res.status === "delivered" ? "gold" : "danger",
        title: res.status === "delivered" ? "Test Ping Delivered" : `Test Ping Failed (${res.error_message || res.status_code})`,
      });
      await load();
    } catch {
      pushToast({ tone: "danger", title: "Test ping error" });
    }
  };

  const handleDelete = async (id: string) => {
    audioEngine.click();
    try {
      await apiRequest(`/api/admin/webhooks/${id}`, { method: "DELETE" });
      await load();
    } catch {
      pushToast({ tone: "danger", title: "Delete failed" });
    }
  };

  const toggleEvent = (ev: string) => {
    setSelectedEvents((prev) => (prev.includes(ev) ? prev.filter((x) => x !== ev) : [...prev, ev]));
  };

  return (
    <div className="space-y-6">
      {/* Registration Form */}
      <form onSubmit={handleCreate} className="rounded-sm border border-[var(--border-gold)] bg-[var(--bg-elevated)] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="editorial-label text-[var(--accent-gold-ink)] flex items-center gap-1.5">
            <Webhook className="w-3.5 h-3.5" /> Register Signed Outbound Webhook
          </div>
          <span className="font-mono text-[10px] text-[var(--text-muted)]">HMAC-SHA256 · X-Luxe-Signature</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            required
            placeholder="Endpoint Name (e.g., Vault Compliance Sink)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="px-3.5 py-2 rounded-sm editorial-input text-xs"
          />
          <input
            required
            placeholder="https://example.com/webhooks/luxe"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="px-3.5 py-2 rounded-sm editorial-input text-xs font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {AVAILABLE_EVENTS.map((ev) => {
              const active = selectedEvents.includes(ev);
              return (
                <button
                  key={ev}
                  type="button"
                  onClick={() => toggleEvent(ev)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-mono border transition-colors ${
                    active
                      ? "bg-[var(--accent-bordeaux)] border-[var(--accent-gold)]/60 text-[#F6F2EB]"
                      : "border-[var(--border-subtle)] text-[var(--text-muted)]"
                  }`}
                >
                  {ev}
                </button>
              );
            })}
          </div>
          <button
            type="submit"
            disabled={busy || selectedEvents.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--accent-bordeaux)] text-[#F6F2EB] text-[10.5px] uppercase tracking-[0.14em] border border-[var(--accent-gold)]/55 disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" /> Add Endpoint
          </button>
        </div>

        {revealedSecret && (
          <div className="rounded-sm bg-[var(--bg-subtle)] border border-[var(--border-gold)] p-3 text-xs font-mono space-y-1">
            <div className="text-[var(--accent-gold-ink)]">Signing secret (shown once):</div>
            <div className="break-all text-[var(--text-primary)]">{revealedSecret}</div>
          </div>
        )}
      </form>

      {/* Endpoints Table */}
      <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <span className="editorial-label text-[var(--accent-gold-ink)]">
            Registered Endpoints ({endpoints.length})
          </span>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1 text-[10px] font-mono uppercase text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
        {endpoints.length === 0 ? (
          <div className="p-6 text-xs text-[var(--text-muted)]">No outbound webhook endpoints registered yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {endpoints.map((ep) => (
                <tr key={ep.id}>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[var(--text-primary)]">{ep.name}</div>
                    <div className="font-mono text-[10.5px] text-[var(--text-muted)]">{ep.url}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[10px] text-[var(--accent-gold-ink)]">
                    {ep.events.join(", ")}
                  </td>
                  <td className="py-3 px-4 font-mono text-[10px] text-[var(--text-muted)]">
                    {ep.secret_preview}
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleTest(ep.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-[var(--border-gold)] text-[var(--accent-gold-ink)] hover:bg-[var(--bg-subtle)] text-[10px] uppercase"
                    >
                      <Send className="w-3 h-3" /> Send Test Ping
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(ep.id)}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--danger-border)] text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                      title="Delete endpoint"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Delivery Log Inspector */}
      <div className="rounded-sm border border-[var(--border-subtle)] bg-[var(--bg-elevated)] overflow-x-auto max-h-[380px]">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] editorial-label text-[var(--accent-gold-ink)]">
          Delivery Log Inspector ({deliveries.length})
        </div>
        {deliveries.length === 0 ? (
          <div className="p-6 text-xs text-[var(--text-muted)]">No delivery attempts recorded yet.</div>
        ) : (
          <table className="w-full text-left text-[11px] font-mono">
            <thead className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
              <tr>
                <th className="py-2 px-4">Event</th>
                <th className="py-2 px-4">Status</th>
                <th className="py-2 px-4">Attempts</th>
                <th className="py-2 px-4">Signature</th>
                <th className="py-2 px-4">Error</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="py-2 px-4 text-[var(--accent-gold-ink)]">{d.event_type}</td>
                  <td className={`py-2 px-4 ${d.status === "delivered" ? "text-[var(--accent-gold-ink)]" : "text-[var(--danger-text)]"}`}>
                    {d.status} {d.status_code ? `(${d.status_code})` : ""}
                  </td>
                  <td className="py-2 px-4">{d.attempt_count}</td>
                  <td className="py-2 px-4 text-[var(--text-muted)]">{d.signature.slice(0, 22)}…</td>
                  <td className="py-2 px-4 text-[var(--danger-text)] max-w-xs truncate">{d.error_message || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
