import React, { createContext, useContext, useEffect } from "react";
import { audioEngine } from "../lib/audioEngine";

export type StudioTheme = "dark" | "light";

interface ThemeContextValue {
  theme: StudioTheme;
  toggleTheme: () => void;
  setTheme: (theme: StudioTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = "luxe_studio_theme";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", "light");
    document.documentElement.style.backgroundColor = "#F4F0E8";
    document.documentElement.style.color = "#161513";
    try {
      localStorage.setItem(STORAGE_KEY, "light");
    } catch {
      // ignore storage errors
    }
  }, []);

  const setTheme = () => {
    audioEngine.unlock();
    audioEngine.click();
    document.documentElement.setAttribute("data-theme", "light");
  };

  const toggleTheme = () => setTheme();

  return (
    <ThemeContext.Provider value={{ theme: "light", toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
