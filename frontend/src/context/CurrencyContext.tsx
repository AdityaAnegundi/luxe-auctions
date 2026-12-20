import React, { createContext, useContext, useEffect, useState } from "react";
import { audioEngine } from "../lib/audioEngine";

export type DisplayCurrency = "USD" | "EUR" | "GBP" | "CHF" | "JPY";

export const FX_RATES: Record<DisplayCurrency, { rate: number; symbol: string; label: string; decimals: number }> = {
  USD: { rate: 1.0, symbol: "$", label: "USD", decimals: 0 },
  EUR: { rate: 0.92, symbol: "€", label: "EUR", decimals: 0 },
  GBP: { rate: 0.79, symbol: "£", label: "GBP", decimals: 0 },
  CHF: { rate: 0.88, symbol: "CHF ", label: "CHF", decimals: 0 },
  JPY: { rate: 152.0, symbol: "¥", label: "JPY", decimals: 0 },
};

export const CURRENCY_LIST: DisplayCurrency[] = ["USD", "EUR", "GBP", "CHF", "JPY"];
const STORAGE_KEY = "luxe_display_currency";

export function convertUsdCentsToDisplay(
  usdCents: number,
  currency: DisplayCurrency,
  includeCents = false,
): string {
  const cfg = FX_RATES[currency] || FX_RATES.USD;
  const neg = usdCents < 0;
  const converted = (Math.abs(usdCents) / 100) * cfg.rate;
  const fracDigits = currency === "JPY" ? 0 : includeCents && usdCents % 100 !== 0 ? 2 : cfg.decimals;
  const numStr = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: fracDigits,
    maximumFractionDigits: fracDigits,
  }).format(fracDigits === 0 ? Math.round(converted) : converted);
  return `${neg ? "-" : ""}${cfg.symbol}${numStr}`;
}

interface CurrencyContextValue {
  currency: DisplayCurrency;
  setCurrency: (c: DisplayCurrency) => void;
  formatMoney: (usdCents: number, includeCents?: boolean) => string;
  formatRange: (lowCents: number, highCents: number) => string;
  fxRate: number;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [currency, setCurrencyState] = useState<DisplayCurrency>(() => {
    const saved = localStorage.getItem(STORAGE_KEY) as DisplayCurrency | null;
    return saved && saved in FX_RATES ? saved : "USD";
  });

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, currency);
  }, [currency]);

  const setCurrency = (next: DisplayCurrency) => {
    audioEngine.unlock();
    audioEngine.click();
    setCurrencyState(next);
  };

  const formatMoney = (usdCents: number, includeCents = false) =>
    convertUsdCentsToDisplay(usdCents, currency, includeCents);

  const formatRange = (lowCents: number, highCents: number) =>
    `${formatMoney(lowCents)} – ${formatMoney(highCents)}`;

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        setCurrency,
        formatMoney,
        formatRange,
        fxRate: FX_RATES[currency].rate,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error("useCurrency must be used inside CurrencyProvider");
  return ctx;
}
