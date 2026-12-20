import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ command }) => ({
  plugins: [react()],
  // Build Three from its source modules so Rollup can split the renderer and shaders.
  resolve: command === "build" ? {
    alias: [{ find: /^three$/, replacement: fileURLToPath(new URL("./node_modules/three/src/Three.js", import.meta.url)) }],
  } : undefined,
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/static": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/healthz": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/metrics": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://127.0.0.1:8000",
        ws: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const path = id.split("\\").join("/");
          if (path.includes("/three/src/math/") || path.endsWith("/three/src/constants.js")) return "three-math";
          if (path.includes("/three/src/renderers/shaders/")) return "three-shaders";
          if (
            path.includes("/three/src/renderers/") ||
            path.endsWith("/three/src/Three.js") ||
            path.endsWith("/three/src/Three.Legacy.js") ||
            path.endsWith("/three/src/extras/PMREMGenerator.js")
          ) {
            return "three-renderer";
          }
          if (path.includes("/three/src/")) return "three-core";
          if (/\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(path)) return "react-vendor";
          if (/\/node_modules\/(@react-three\/|three-stdlib\/|@use-gesture\/)/.test(path)) return "r3f-vendor";
          if (/\/node_modules\/(lucide-react|qrcode)\//.test(path)) return "ui-vendor";
        },
      },
    },
  },
}));
