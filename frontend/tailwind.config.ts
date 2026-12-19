import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        bordeaux: {
          DEFAULT: "#5C1426",
          studio: "#4A0E1C",
          rich: "#6B1629",
          bright: "#8A1E36",
          soft: "rgba(92, 20, 38, 0.12)",
        },
        obsidian: {
          DEFAULT: "#121214",
          elevated: "#1A1A1E",
          panel: "#202026",
          border: "#2D2D34",
        },
        alabaster: {
          DEFAULT: "#F6F2EB",
          elevated: "#FDFBF7",
          border: "#E0D9CD",
          ink: "#18181B",
          muted: "#6E6962",
        },
        champagne: {
          DEFAULT: "#B8965A",
          light: "#DFC89B",
          dark: "#967641",
          studio: "#C6A76E",
        },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', "Georgia", "serif"],
        sans: ['"Inter"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        glass: "0 20px 60px -15px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08)",
        gallery: "0 12px 36px -12px rgba(28, 25, 23, 0.12)",
      },
    },
  },
  plugins: [],
} satisfies Config;
