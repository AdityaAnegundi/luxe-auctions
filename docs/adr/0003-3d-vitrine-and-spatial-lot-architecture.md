# ADR 0003: 3D Glass Vitrine, Spatial Lot Explorer, and Web Audio Architecture

- **Status:** Accepted
- **Date:** 2026-12-19

## Context
Digital auction catalogs typically feel like static e-commerce grids. We wanted an editorial, gallery-grade discovery flow (inspired by architectural property maps) paired with tactile 3D object inspection without requiring multi-megabyte licensed `.GLB` assets or external audio files.

## Decision
1. **Two-Tier Spatial Discovery (`/` → `/lots/:id`):**
   - `/` renders a zero-WebGL, lightweight **Interactive Lot Location Explorer** backed by normalized database coordinates (`floor_x`, `floor_y`, `map_x`, `map_y`, `vault_region`, `vault_location`, `salon_wing`). Both the Architectural Salon Floorplan and Equirectangular Global Vaults Map are pure inline SVG, giving instant load, crisp vector zoom, and deterministic hub pin fanning.
   - Clicking a lot pin persists map view state to `sessionStorage` and transitions smoothly into `/lots/:id`, mounting the R3F/Three.js **3D Glass Vitrine** only when inspecting a lot (avoiding idle GPU usage on the map/catalog views).
2. **Procedural Three.js Geometry + `.GLB` Extensibility:**
   - Each category (`watches`, `cars`, `art`, `jewelry`) ships a multi-part procedural React Three Fiber assembly driven by DB-stored `model_variant`, `model_palette_json`, and `annotations_json`. When a lot provides a `model_url`, `GlbModelLoader` seamlessly replaces the procedural mesh with the hosted `.GLB` while retaining `X-Ray`, `Explode`, and `Labels` inspection controls.
3. **Zero-Dependency Procedural Web Audio (`audioEngine.ts`):**
   - Tactile clicks, map hover/switch cues, bid chimes, final-10s escapement ticks, soft-close swells, and wooden gavel double-strikes are synthesized directly via the browser Web Audio API—zero MP3 network requests and instant mute/volume persistence.

## Consequences
- **Positive:** Fast initial `/` paint, full interactivity offline, consistent dual-theme support (**Warm Alabaster Editorial** & **Obsidian & Deep Bordeaux Studio**), and easy future drop-in of custom photogrammetry `.GLB` models.
- **Trade-off:** The Three.js runtime adds ~1 MB minified JS chunk on `/lots/:id` builds; acceptable for a desktop-rich 3D showroom and straightforward to code-split with `React.lazy` in future iterations.
