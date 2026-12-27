# Quick Start Guide

## Prerequisites

- **Node.js** `22.23.4+` (22.x), `24.x`, or `26+` (tested on `v26.15.1`)
- **npm** `10+`
- **Optional (for baking new vehicle sprites only):** [Blender 5.3+](SPRITE_BAKER.md)

## Run Locally

```bash
# 1. Install dependencies
npm install

# 2. Start the local Astro dev server
npm run dev
```

- Live simulator: `http://localhost:4321/`
- Sprite Quality Gate (dev only — inspect vehicles, plates, paint masks, & brake lights): `http://localhost:4321/review` (excluded from `npm run build` / `npm run preview`)

## Run Tests & Typechecks

```bash
# Run Vitest unit tests (plate date-validation, perspective camera, & 60s traffic flow tests)
npm test

# Run Astro & TypeScript diagnostics
npm run check
```

## Bake New Vehicle Sprites (Optional — Requires Blender 5.3)

```bash
# Drop .glb models into tools/sprite-baker/models/ and run:
npm run bake
```

See the [Blender 5.3 Sprite Baker Guide](SPRITE_BAKER.md) for full setup and usage.

## Build & Preview Static Output

Because Traffic Cam Simulator is a 100% static Astro site (`output: 'static'`), the production build emits plain HTML, CSS, JavaScript, and WebP assets into `dist/` (the dev-only `/review` page is intentionally omitted from `dist/` and `npm run preview`):

```bash
npm run build
npm run preview
```

> **Tip for live deployments:** If you replace existing image files under `public/assets/`, bump `ASSET_VERSION` in `src/engine/assets.ts` before running `npm run build` so browsers fetch the fresh assets instead of cached copies.

## Deploying (Free Static Hosting)

Upload or connect the repository to any static host:
- **GitHub Pages / Cloudflare Pages / Netlify / Vercel:**
  - Build command: `npm run build`
  - Publish / output directory: `dist`
  - **GitHub project Pages subpath** (e.g. `https://<user>.github.io/traffic-cam-simulator/`): set `base: '/traffic-cam-simulator/'` in `astro.config.mjs` before building. Keep the default `'/'` for root-domain deployments.

## Adding to iPad Home Screen (PWA)

1. Open the deployed URL in **Safari** on iPadOS.
2. Tap **Share → Add to Home Screen**.
3. Launch from the home screen icon for full-screen viewing without browser chrome.
