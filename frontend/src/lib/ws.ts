import { buildWsUrl } from "./api";
import type { WsEnvelope } from "./types";

export { buildWsUrl };

export type WsStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

interface ResilientSocketOptions {
  path: string;
  onMessage: (envelope: WsEnvelope) => void;
  onStatus?: (status: WsStatus) => void;
}

/**
 * WebSocket wrapper with exponential backoff, jitter, heartbeat pings,
 * split-origin VITE_WS_BASE_URL / VITE_API_BASE_URL routing (wss:// in production
 * with automatic same-origin dev fallback), and clean disposal on unmount.
 */
export class ResilientSocket {
  private path: string;
  private onMessage: (envelope: WsEnvelope) => void;
  private onStatus?: (status: WsStatus) => void;
  private ws: WebSocket | null = null;
  private closedManually = false;
  private retryAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;

  constructor(options: ResilientSocketOptions) {
    this.path = options.path;
    this.onMessage = options.onMessage;
    this.onStatus = options.onStatus;
    this.connect();
  }

  private emitStatus(status: WsStatus): void {
    if (this.onStatus) this.onStatus(status);
  }

  private connect(): void {
    if (this.closedManually) return;
    this.emitStatus(this.retryAttempt === 0 ? "connecting" : "reconnecting");
    const socket = new WebSocket(buildWsUrl(this.path));
    this.ws = socket;

    socket.onopen = () => {
      this.retryAttempt = 0;
      this.emitStatus("connected");
      this.startHeartbeat();
    };

    socket.onmessage = (event) => {
      try {
        const envelope: WsEnvelope = JSON.parse(event.data);
        this.onMessage(envelope);
      } catch {
        // Ignore malformed frames
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect scheduling
    };

    socket.onclose = (evt) => {
      this.stopHeartbeat();
      if (this.closedManually || evt.code === 4401 || evt.code === 4404) {
        this.emitStatus("disconnected");
        return;
      }
      this.scheduleReconnect();
    };
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: "ping" }));
      }
    }, 25000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.closedManually) return;
    const base = Math.min(10000, 500 * Math.pow(2, this.retryAttempt));
    const jitter = Math.random() * 350;
    this.retryAttempt += 1;
    this.emitStatus("reconnecting");
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, base + jitter);
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public close(): void {
    this.closedManually = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
