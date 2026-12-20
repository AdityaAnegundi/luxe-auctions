import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { audioEngine } from "../lib/audioEngine";
import { ResilientSocket } from "../lib/ws";
import { useAuth } from "./AuthContext";

export interface ToastItem {
  id: string;
  tone: "gold" | "bordeaux" | "neutral" | "danger";
  title: string;
  message?: string;
}

interface ToastContextValue {
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, "id">) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const { accessToken, user, setUnreadNotifications } = useAuth();

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  // Live private user notification WebSocket (outbid / won / lot approved)
  useEffect(() => {
    if (!user || !accessToken) return;
    const sock = new ResilientSocket({
      path: `/ws/user?token=${encodeURIComponent(accessToken)}`,
      onMessage: (env) => {
        if (env.type === "outbid") {
          audioEngine.outbidAlert();
          setUnreadNotifications((c) => c + 1);
          pushToast({
            tone: "danger",
            title: String(env.payload.title || "You were outbid"),
            message: String(env.payload.body || ""),
          });
        } else if (env.type === "won") {
          audioEngine.gavelClose(true);
          setUnreadNotifications((c) => c + 1);
          pushToast({
            tone: "gold",
            title: String(env.payload.title || "Auction won"),
            message: String(env.payload.body || ""),
          });
        } else if (env.type === "lot_approved") {
          audioEngine.bidChime(true);
          setUnreadNotifications((c) => c + 1);
          pushToast({
            tone: "gold",
            title: String(env.payload.title || "Lot approved"),
            message: String(env.payload.body || ""),
          });
        }
      },
    });
    return () => sock.close();
  }, [accessToken, user, pushToast, setUnreadNotifications]);

  return (
    <ToastContext.Provider value={{ toasts, pushToast, dismissToast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[90] flex flex-col gap-2.5 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className="pointer-events-auto bg-[#F8F5EE]/95 backdrop-blur-md border border-[#D8D0C3] px-4 py-3 cursor-pointer transition-all border-l-2"
            style={{
              borderLeftColor:
                t.tone === "gold"
                  ? "#9C7B4F"
                  : t.tone === "danger"
                    ? "#A82424"
                    : t.tone === "bordeaux"
                      ? "#9C7B4F"
                      : "#6B655C",
            }}
          >
            <div className="text-xs font-semibold tracking-wide text-[var(--text-primary)]">{t.title}</div>
            {t.message && (
              <div className="text-[11px] leading-relaxed text-[var(--text-secondary)] mt-0.5">{t.message}</div>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}
