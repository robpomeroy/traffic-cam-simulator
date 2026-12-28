# Phase 2c Plan — Multi-Yaw Heavy Vehicles & Blender Baker Polish (Dedicated Asset PR)

> **Purpose:** Dedicated asset and baker-pipeline PR to eliminate straight-on "crabbing" on Motorway outer lanes for heavy vehicles (HGV, delivery van, double-decker bus), automate brake-overlay / paint-mask generation inside Blender 5.3, and expand UK fleet colour variety — guided by **accessibility** (small WebP payloads, crisp plates, engaging variety) and **correctness** (true multi-yaw perspective, clean attributions, visual QA).
>
> **Version Target:** `v0.3.2` (on a fresh `feat-phase-2c` branch off `main`)

---

## 1. Extend Blender 5.3 Baker (`tools/sprite-baker/`)

Before baking new models, upgrade the baker so every baked vehicle automatically gets consistent brake overlays and optional metallic paint masks:

- **Automatic brake-light overlay extraction (`tools/sprite-baker/bake.mjs`):**
  - Prefer rendering an emissive taillight / material-ID pass directly inside Blender so red-painted vehicles and red rear decals never pollute brake glows (replacing the `yawDeg > 0` full-band fallback in `scripts/lib/imageProcessing.mjs`).
  - Fall back to `extractBrakeOverlay()` from `scripts/lib/imageProcessing.mjs` only when a Blender emissive pass is unavailable, using detected rear `plateQuad` bounds to exclude the boot centre dynamically across all yaw angles.
  - Attach `brakeOverlaySrc` in `candidates.json` only when visible red taillight pixels (`>= 10`) are detected (avoiding empty WebPs).
- **Optional paint-mask pass (`tools/sprite-baker/bake_vehicles.py` + `bake.mjs`):**
  - Add an optional Blender material-ID / Cryptomatte or body-paint silhouette pass (or `extractPaintMask()` post-process for neutral silver/white bakes) so recolourable cars can spawn in curated UK paint palettes (`#cbd5e1`, `#1e293b`, `#2563eb`, `#dc2626`, `#f8fafc`, `#475569`) without dulling headlights, glass, or badges.
- **Orientation pre-flight check:**
  - Log a quick front/rear facing check (or support a per-model `"flip180": true` override in `tools/sprite-baker/config.json`) so backwards-authored `.glb` models never produce swapped `front-*` / `rear-*` filenames.
- **Verify `bake.mjs` preserves `isClassic` and omits `anchorX`** (already aligned in Phase 2 / 2b).

---

## 2. Source Open-Licensed Heavy Vehicle 3D Models

Source clean, realistic, open-licensed (**CC0** or **CC-BY 4.0**) `.glb` models into untracked `tools/sprite-baker/models/` (never commit raw `.glb` files):

| Target Vehicle | Category | Real Width | Notes / Licensing |
| :--- | :--- | :---: | :--- |
| **UK Articulated HGV Lorry** (e.g. Scania / Volvo / DAF tractor + curtain-sider/box trailer) | `hgv` | `2.55 m` | Must have clear rear doors & front grille for crisp UK plate placement |
| **UK Delivery Van** (e.g. Ford Transit / Mercedes Sprinter / Vauxhall Vivaro) | `van` | `1.98–2.08 m` | High-roof panel van; neutral white/silver ideal for optional recolouring |
| **UK Double-Decker Bus** (e.g. Alexander Dennis Enviro400 / New Routemaster) | `bus` | `2.52 m` | Distinct red livery (`allowRecolor: false`) |
| *(Optional)* **UK Black Cab / Police / Ambulance** | `taxi` / `saloon` / `van` | `1.83–2.15 m` | Nice-to-have if clean CC0/CC-BY models are available |

**Quality gate before baking:**
- Verify license terms (CC0 or CC-BY 4.0 — no NC/ND or proprietary rips).
- Inspect each `.glb` in Blender to discard broken rigs, race-cage interiors, twin-car meshes, or heavily weathered/rusty models.
- Record exact author, title, source URL, and license for every CC-BY model.

---

## 3. Bake & Calibrate Multi-Yaw Sprites (`0° / 10° / 20°`)

- Run `npm run bake` (Blender 5.3 Cycles GPU) to render `front-0`, `front-10`, `front-20`, `rear-0`, `rear-10`, `rear-20` plus rear brake overlays for each new model.
- Open `http://localhost:4321/review` (`npm run dev`) to inspect:
  - Yaw orientation (`0°`, `10°`, `20°`) and left-lane mirroring (`Mirror left`).
  - Front & rear `plateQuad` placement and skew across all 3 angles (nudge any misaligned recess quads before promoting).
  - Brake-light overlay alignment (`Show brake lights` toggle).
  - File size budget: keep each WebP sprite under ~60 KB (HGVs/buses under ~85 KB) so Motorway preloads stay fast on tablets.
- Promote approved entries into `public/assets/vehicles/fleet.json` (keeping `ukWeight` balanced for Motorway, Abbey Road, Car Park, and Country Lane).
- Bump `ASSET_VERSION` in `src/engine/assets.ts`.

---

## 4. Optional: Colour Variety Pass on Existing 9 CC-BY Cars

- Test whether the Blender paint-mask pass produces crisp recolouring on a subset of the 9 existing CC-BY cars (e.g. neutral silver/grey models like `toyota-yaris`, `kia-sportage`, `volvo-xc60`).
- Only enable `allowRecolor: true` on vehicles that pass visual inspection in `/review` with zero bleed onto glass, grilles, or headlights.

---

## 5. Deferred Batch Pipeline & Quality-Gate Hardening
*Carried over from Phase 2b reviews (`findings/20261228-1829.md`, `findings/20261228-1906.md`, `findings/20261228-1927.md`):*

- **Separate build-cache state from production `fleet.json`:** Move internal pipeline markers (`producer`, `sha256`, `cropWidth`, `brakeChecked`) into a dedicated build-time state file (e.g. `scripts/.batch-state.json`) outside `public/` so `fleet.json` matches the runtime `VehicleDefinition` TypeScript contract.
- **Unit tests for `scripts/process-batch.mjs` & `scripts/process-assets.mjs`:** Export testable pipeline helpers (with injectable paths) covering incremental rebuild, `brakeChecked` backfill, interrupted recovery, `widthScale` validation, and guarded stale-overlay deletion, and include `scripts/**/*.mjs` in Vitest coverage.
- **Per-file coverage thresholds:** Add targeted tests for uncovered branches in `src/client/app.ts`, `src/client/compositorManager.ts`, `src/client/controlsController.ts`, `src/engine/render/threeCompositor.ts`, and `src/engine/traffic/simulation.ts`, then enable per-file coverage floors in `vitest.config.ts`.

---

## 6. Attribution, Verification & Visual Sign-Off

- Update `docs/CREDITS.md` and the collapsible **3D Vehicle Model Credits** section in `src/pages/index.astro` (`#about-dialog`) with all newly added CC-BY 4.0 model attributions.
- Run the full verification suite:
  - `npm run check` (0 errors/warnings/hints)
  - `npm run test:coverage` (all tests pass, `>= 85%` across statements, branches, functions, lines)
  - `npm run build` (clean static build, 0 warnings)
- Visually verify in the live browser across **Motorway** (confirming HGVs, vans, and buses track cleanly in outer lanes without crabbing, and brake lights illuminate smoothly) and **Abbey Road** (confirming lazy preloading skips `10°`/`20°` assets and zebra-crossing braking looks crisp).

---

## 7. Final Cleanup — Delete This Plan File

- Bump `package.json` version to `0.3.2`.
- Once all Phase 2c items above are completed, verified, and visually signed off:
  - Delete `docs/PHASE_2C_PLAN.md`.
  - Commit the deletion before merging the Phase 2c pull request.
