# Architecture Overview

Traffic Cam Simulator is built as a **100% static Astro application** with zero backend dependencies. All traffic simulation, number plate generation, and rendering run client-side in TypeScript.

## System Flow

```mermaid
flowchart LR
    Baker["Offline Assets (Blender 5.3 Baker / 2D Processor)"] --> Review["/review Quality Gate"]
    Review --> Fleet["public/assets/vehicles/fleet.json"]
    Fleet --> Engine["TrafficSimulation + PlateEngine"]
    Engine -->|"Vehicle Style: 2.5D"| Comp2D["SceneCompositor (Canvas2D)"]
    Engine -->|"Vehicle Style: 3D"| Comp3D["ThreeSceneCompositor (WebGL)"]
```

## Directory Structure

```text
├── public/
│   ├── manifest.webmanifest       # PWA manifest for iPad full-screen mode
│   └── assets/
│       ├── scenes/                # 1920x1080 WebP scene backdrops
│       └── vehicles/              # Sprites, paint masks, brake overlays, fleet.json & candidates.json
├── scripts/
│   ├── fleet-roster.json          # 100-vehicle UK target roster
│   ├── process-assets.mjs         # Chroma-key, glass despill, & brake/mask extractor
│   ├── process-batch.mjs          # Batch processor that updates fleet.json
│   └── detect-plates.mjs          # Helper to locate blank plate quads in sprites
├── tools/
│   └── sprite-baker/              # Headless Blender 5.3 Cycles 3D-to-2.5D baker
│       ├── config.json            # Locked camera rig & Cycles settings
│       ├── bake_vehicles.py       # Blender Python render + plateQuad projector
│       └── bake.mjs               # Node CLI wrapper (`npm run bake`)
├── src/
│   ├── client/
│   │   ├── app.ts                 # Lifecycle, render loop, & UI orchestration
│   │   ├── dom.ts                 # requireEl() & Safari dialog light-dismiss helper
│   │   ├── settingsStore.ts       # localStorage/URL validation & plate presets
│   │   └── review.ts              # Dev-only /review sprite quality gate renderer
│   ├── dev/
│   │   └── review.astro           # Dev-only route (excluded from production dist/)
│   ├── engine/
│   │   ├── assets.ts              # ASSET_VERSION, withBase(), & versionedAssetUrl()
│   │   ├── audio/                 # Procedural Web Audio API synthesizer (TrafficAudioEngine)
│   │   ├── plate/                 # Date-validated generator, PlateCanvasPool & Canvas2D renderer
│   │   ├── render/                # SceneCompositor, ThreeSceneCompositor, ThreeAssetPool, tinting & homography
│   │   ├── traffic/               # DOM-free 3D-to-2D RoadCamera & TrafficSimulation physics
│   │   └── vehicles/              # Built-in UK catalog, validator & loadExtendedFleet()
│   ├── pages/
│   │   └── index.astro            # Main static traffic cam page & Settings/About modals
│   └── styles/global.css          # Accessible iPad/TV layout & safe-area styling
└── tests/                         # Vitest unit tests (plate, perspective, simulation)
```

## Key Subsystems

### 1. 3D-to-2D Calibrated Road Camera (`src/engine/traffic/perspective.ts`)
Vehicles are simulated in physical 3D world coordinates (`lateralXM` from the road centreline and `depthZM` from the camera in metres) rather than 2D pixel offsets. `projectRoadPoint()` projects each vehicle onto the backdrop's vanishing point `(vpX, vpY)` and scales its width proportionally to `1 / depthZM`.
- Vehicles spawn at `farZ` (`185 m` on Abbey Road; `70 m` on Supermarket Car Park) with smooth atmospheric fade-in and drive past `nearZ` until their entire height clears the bottom viewport edge.
- Headway spacing (`11.5 m`) and zebra-crossing stops are calculated in true metres.

### 2. Dual Renderers & Independent Cameras (`src/engine/render/`)
Users can switch between **Photorealistic (2.5D)** and **3D Models** in Settings:
- **Photorealistic (2.5D) (`SceneCompositor` + `homography.ts`):** Composites pre-rendered sprites with tight ground contact shadows, mask-based metallic paint recolouring, pixel-exact `*-rear-brakes.webp` taillight glows, and triangle-subdivided perspective plate warping (`drawPerspectiveQuad()`).
- **3D Models (`ThreeSceneCompositor` + `threeVehicles.ts`):** Renders sculpted bevelled Three.js vehicles with rotating wheels, emissive brake lights, and anisotropic `CanvasTexture` plates. Uses an optional `camera3d` override in `scenes.ts` so 3D sizing stays independent from 2.5D calibration. Includes an optional `GltfVehicleLoader` hook (`gltfVehicles.ts`) for future optimised `model3d` `.glb` assets; the CC-BY 4.0 fleet models currently ship as baked multi-yaw 2.5D sprites rather than raw `.glb` files.

### 3. Date-Validated Plate Engine (`src/engine/plate/`)
`generatePlate()` accepts a `now: Date` parameter and enforces strict real-world release windows:
- **GB 2001+:** `getValidGbAgeCodes(now)` unlocks `YY` on 1 March and `YY + 50` on 1 September, never generating future identifiers.
- **ROI 2013+:** `getValidRoiHalfYears(now)` unlocks `YY1` in Jan–Jun and `YY2` in Jul–Dec.
- `renderPlateToCanvas()` draws crisp `640×140 px` Canvas2D plates with authentic front/rear colours, side bands, and green EV stripes.

### 4. Dynamic Fleet & Static Asset Cache-Busting
- **Dynamic Fleet (`src/engine/vehicles/catalog.ts`):** Starts immediately with the built-in `UK_VEHICLE_CATALOG`, then calls `loadExtendedFleet()` to merge in any approved vehicles from `public/assets/vehicles/fleet.json`.
- **Cache-Busting (`src/engine/assets.ts`):** Because files in `public/` are not content-hashed by Vite, `versionedAssetUrl()` appends `?v=<ASSET_VERSION>` to all scene, sprite, mask, brake-overlay, and JSON manifest URLs. Always bump `ASSET_VERSION` when replacing existing asset files.
- **Settings Versioning (`src/client/app.ts`):** `STORAGE_KEY` (`traffic-cam-settings-v2`) persists user preferences in `localStorage` alongside URL query parameters.
