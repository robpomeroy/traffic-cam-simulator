# Phase 2b Plan — Cleanup, Asset Polish & Maintenance

> **Purpose:** Tracks deferred items from Phase 2 (`v0.3.0`) code reviews (`findings/20261226-1620.md`) and minor post-upgrade polish so they are tackled cleanly in a dedicated follow-up branch after PR #4 merges.
>
> **Version Target:** `v0.3.1` (or `v0.3.2`)

---

## 1. Brake Overlays & Paint Masks for the 9 Blender Vehicles
*Source: Local review #7*

- Extend `tools/sprite-baker/bake.mjs` (and/or `bake_vehicles.py`) to extract `*-rear-brakes.webp` taillight glow overlays and `*-mask.png` body-paint masks across `0°`, `10°`, and `20°` views.
- Re-bake the 9 CC-BY 4.0 UK vehicles (`audi-a3`, `bmw-320i`, `ford-fiesta`, `ford-focus`, `hyundai-tucson`, `kia-sportage`, `renault-clio`, `toyota-yaris`, `volvo-xc60`).
- Enable `allowRecolor: true` with curated UK paint palettes where appropriate, update `public/assets/vehicles/fleet.json`, and bump `ASSET_VERSION` in `src/engine/assets.ts`.
- Visually verify braking at the Abbey Road zebra crossing and colour variety on the Motorway.

## 2. Multi-Yaw Sprites for Heavy Vehicles (HGV, Van, Bus)
*Source: Local review #8*

- Source open-licensed (CC0 / CC-BY 4.0) 3D models for a UK articulated HGV, delivery van, and double-decker bus, and bake `0° / 10° / 20°` front/rear multi-yaw sprites in Blender 5.3.
- Promote them via `/review` into `public/assets/vehicles/fleet.json` so Motorway middle and outer lanes render heavy vehicles without straight-on crabbing.
- Add model attributions to `docs/CREDITS.md` and `#about-dialog` in `src/pages/index.astro`.
- If any 2-sprite vehicles remain in `fleet.json`, consider renaming `TrafficLane.requireMultiYaw` to `preferMultiYawWithinCategory` for clarity.

## 3. Per-Scene Lazy Sprite Preloading
*Source: Local review #10*

- Update `SceneCompositor.preloadSceneAndFleet()` in `src/engine/render/compositor.ts` to compute the yaw buckets actually reachable for the active `scene.lanes` (via `computeLaneReferenceDepth()` and `selectSpriteView()`).
- Preload only the reachable yaw views (plus `0°` base fallbacks) for the current scene instead of downloading all 90+ vehicle sprites (3.2+ MB) on cold load for narrow 2-lane scenes (`abbey-road`, `car-park`, `country-lane`).
- Add unit tests confirming narrow scenes skip `10°`/`20°` preloads while `motorway` preloads all needed yaw angles cleanly on scene switch.

## 4. Test Coverage & Quality Gate Hardening
*Source: Local review #11 & #18*

- Raise overall branch coverage from `~82.4%` to `>= 85%` by adding targeted unit tests for:
  - `src/client/controlsController.ts` (scene switch error handling, Reset audio sync, Watch Mode, keyboard shortcuts)
  - `src/client/compositorManager.ts` (WebGL fallback & 2.5D ↔ 3D toggles)
  - `src/client/app.ts` (boot error recovery & lifecycle callbacks)
  - `scripts/process-batch.mjs` (`processYawList()` incremental, skip, and interrupted `widthScale` paths)
- Raise `coverage.thresholds.branches` in `vitest.config.ts` from `80` → `85`.

## 5. Vite 8 / Rolldown Chunking Cleanup
*Source: Astro 7.5.2 / Vite 8 upgrade build output*

- Migrate `vite.build.rollupOptions.output.manualChunks` in `astro.config.mjs` to Vite 8 / Rolldown's native `rolldownOptions.output.codeSplitting`.
- Verify `three-vendor` stays cleanly split from the main client bundle and eliminate the `> 600 kB` Vite build warning.

## 6. Decision on Optional 3D glTF Models (`GltfVehicleLoader`)
*Source: Local review #4*

- Decide between:
  - **Option A:** Compress a small set of `.glb` vehicle models (Draco/meshopt, keeping total size lightweight) under `public/assets/models/` and wire `model3d` metadata in `fleet.json`.
  - **Option B:** Keep 3D mode procedural-only and remove `GltfVehicleLoader` / `GLTFLoader` to shrink the 3D bundle.

## 7. Final Cleanup — Delete This Plan File
- Once all Phase 2b items above are implemented, verified (`npm run check`, `npm run test:coverage`, `npm run build`), and visually signed off:
  - Delete `docs/PHASE_2B_PLAN.md`.
  - Commit the deletion before merging the Phase 2b pull request.
