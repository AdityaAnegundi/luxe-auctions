import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class", '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        travertine: {
          DEFAULT: "#F4F0E8",
          surface: "#F8F5EE",
          stone: "#EAE3D6",
          rule: "#D8D0C3",
        },
        charcoal: {
          DEFAULT: "#161513",
          muted: "#6B655C",
        },
        bronze: {
          DEFAULT: "#9C7B4F",
          hover: "#85663E",
          soft: "rgba(156, 123, 79, 0.14)",
        },
        crimson: {
          DEFAULT: "#A82424",
          soft: "rgba(168, 36, 36, 0.08)",
        },
        bordeaux: {
          DEFAULT: "#9C7B4F",
          studio: "#85663E",
          rich: "#9C7B4F",
          bright: "#A82424",
          soft: "rgba(156, 123, 79, 0.14)",
        },
        obsidian: {
          DEFAULT: "#161513",
          elevated: "#1E1D1A",
          panel: "#252320",
          border: "#36332E",
        },
        alabaster: {
          DEFAULT: "#F4F0E8",
          elevated: "#F8F5EE",
          border: "#D8D0C3",
          ink: "#161513",
          muted: "#6B655C",
        },
        champagne: {
          DEFAULT: "#9C7B4F",
          light: "#CBB082",
          dark: "#85663E",
          studio: "#9C7B4F",
        },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', "Georgia", "serif"],
        sans: ['"Inter"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "monospace"],
      },
      boxShadow: {
        glass: "none",
        gallery: "none",
      },
    },
  },
  plugins: [],
} satisfies Config;
