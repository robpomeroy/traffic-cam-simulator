# Contributing to Traffic Cam Simulator

Contributions are warmly welcomed—especially new UK/international vehicles, scenes, and country number plate packs!

## 1. Adding Vehicles

There are two ways to add vehicles to the **Photorealistic (2.5D)** fleet. **Path 1 (Blender 5.3)** is recommended because it guarantees exact, consistent camera angles and plate alignment.

### Path 1 — Blender 5.3 Sprite Baker (Recommended)
1. Drop open-license `.glb` / `.gltf` 3D vehicle models into `tools/sprite-baker/models/<vehicle-id>.glb`.
2. Run the headless Cycles baker:
   ```bash
   npm run bake
   ```
   This renders transparent `15°` elevated, `6°` yaw front & rear sprites, mathematically projects the 4-corner `plateQuad`, and writes `public/assets/vehicles/candidates.json`.
3. Inspect the baked vehicles at `http://localhost:4321/review` (with live plates, paint colour previews, and brake-light toggles).
4. Promote approved entries from `candidates.json` into `public/assets/vehicles/fleet.json`.

See the full step-by-step [Blender 5.3 Sprite Baker Guide](docs/SPRITE_BAKER.md) for setup, `config.json` options, and troubleshooting.

### Path 2 — 2D / AI Renders (`#FF00FF` Magenta Background)
If you are contributing 2D studio renders instead of 3D `.glb` models:
- **Camera Angle:** Elevated **~15° downward**, `6°` yaw showing a slight glimpse of the UK driver's (right-hand) side.
- **Background:** Solid flat pure magenta (`#FF00FF`) with **no ground shadow**.
- **Paint & Plates:** Neutral light silver/white if `allowRecolor: true`, with a blank **white** front plate and blank **yellow** rear plate.

1. Either map the raw files in `scripts/process-assets.mjs` and run:
   ```bash
   node scripts/process-assets.mjs
   node scripts/detect-plates.mjs
   ```
   Or add the vehicle metadata to `scripts/fleet-roster.json`, place `<id_with_underscores>_front.png` (or `.jpg`) and `<id_with_underscores>_rear.png` in `raw-assets/` (override with `ASSET_INPUT_DIR`; e.g. `my-car` → `my_car_front.png` and `my_car_rear.png`), and run:
   ```bash
   node scripts/process-batch.mjs
   ```
   Unchanged vehicles keep their existing `fleet.json` entries and calibrated `plateQuad` coordinates. Pass `--force` to regenerate existing outputs even if timestamps haven't changed.
2. Add the vehicle entry to `public/assets/vehicles/fleet.json` (or `src/engine/vehicles/catalog.ts`) and inspect it on `http://localhost:4321/review`.

---

## 2. Quality Gate & Cache-Busting

Before opening a pull request that adds or updates vehicle/scene images:
- **Inspect at `/review`:** Confirm front/rear yaw, ground contact shadow, paint mask (no tint bleed on windscreens or wheels), brake light alignment, and plate legibility.
- **Bump `ASSET_VERSION`:** If you **replaced** any existing `.webp` or `.png` filename under `public/assets/`, increment `ASSET_VERSION` in `src/engine/assets.ts` so deployed browsers fetch the new image immediately.

---

## 3. Adding a New Scene

1. Add a `1920×1080` WebP backdrop (empty of moving vehicles) to `public/assets/scenes/`.
2. Calibrate its vanishing point `(vpX, vpY)`, `cameraHeightM`, `focalX`, `focalY`, and lane `lateralXM` offsets in `src/engine/traffic/scenes.ts` (and optionally `camera3d` for 3D Models mode).

---

## 4. Adding a New Country Plate Pack

1. Add format rules and strict date-validation logic in `src/engine/plate/generator.ts` and rendering details in `src/engine/plate/renderer.ts`.
2. Add unit tests in `tests/plateGenerator.test.ts` verifying that no future-dated or invalid characters can be generated.

---

## Pull Request Checklist

- [ ] `npm test` passes (all unit tests green).
- [ ] `npm run check` passes with `0` errors and `0` warnings.
- [ ] `npm run build` succeeds cleanly (in restricted/CI environments, set `ASTRO_TELEMETRY_DISABLED=1`).
- [ ] Visually verified on `/` and `/review` (plates legible, tyres grounded on road, no console errors).
