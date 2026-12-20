import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { LotSummary } from "../lib/types";
import { toggleCompareQueue } from "../lib/compareHelpers";
import { useToast } from "./ToastContext";
import { audioEngine } from "../lib/audioEngine";

const STORAGE_KEY = "luxe_compare_lots";

interface CompareContextValue {
  items: LotSummary[];
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  toggleCompare: (lot: LotSummary) => void;
  removeCompare: (lotId: string) => void;
  clearCompare: () => void;
  isComparing: (lotId: string) => boolean;
}

const CompareContext = createContext<CompareContextValue | null>(null);

export function CompareProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [items, setItems] = useState<LotSummary[]>(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  const toggleCompare = useCallback(
    (lot: LotSummary) => {
      audioEngine.unlock();
      audioEngine.click();
      setItems((prev) => {
        const res = toggleCompareQueue(prev, lot);
        if (res.action === "limit_reached") {
          pushToast({
            tone: "gold",
            title: "Comparison Tray Full (3/3)",
            message: "Remove a lot inside the comparison drawer before adding another.",
          });
          setDrawerOpen(true);
        } else if (res.action === "added") {
          pushToast({
            tone: "neutral",
            title: `Queued for Comparison (${res.items.length}/3)`,
            message: `${lot.lot_number} — ${lot.title}`,
          });
        }
        return res.items;
      });
    },
    [pushToast],
  );

  const removeCompare = useCallback((lotId: string) => {
    audioEngine.click();
    setItems((prev) => prev.filter((item) => item.id !== lotId));
  }, []);

  const clearCompare = useCallback(() => {
    audioEngine.click();
    setItems([]);
    setDrawerOpen(false);
  }, []);

  const isComparing = useCallback(
    (lotId: string) => items.some((item) => item.id === lotId),
    [items],
  );

  return (
    <CompareContext.Provider
      value={{
        items,
        drawerOpen,
        setDrawerOpen,
        toggleCompare,
        removeCompare,
        clearCompare,
        isComparing,
      }}
    >
      {children}
    </CompareContext.Provider>
  );
}

export function useCompare(): CompareContextValue {
  const ctx = useContext(CompareContext);
  if (!ctx) throw new Error("useCompare must be used inside CompareProvider");
  return ctx;
}
