# Blender 5.3 Sprite Baker Guide

The **Sprite Baker** (`tools/sprite-baker/`) turns 3D `.glb` / `.gltf` car models into consistent, photorealistic 2.5D sprites for Traffic Cam Simulator using **Blender 5.3 Cycles** in headless mode.

> **Note:** Blender is **optional**—you only need it if you want to bake new vehicle sprites from 3D models. Normal website development (`npm run dev`, `npm test`, `npm run build`) runs with Node.js alone.

---

## Why Bake 3D Models into 2.5D Sprites?

- **Exact Camera Angles:** Every vehicle is rendered from the exact same `15°` downward elevation and `6°` yaw, so cars never "crab" sideways on Abbey Road or in the Car Park.
- **Zero Cropping or Magenta Keys:** Blender renders directly onto a transparent background (`film_transparent = True`), avoiding green/magenta edge halos.
- **Mathematically Projected Number Plates:** The baker projects a standard UK `0.52m × 0.111m` bumper plane through the Blender camera to output exact 4-corner `plateQuad` coordinates—so plates never skew.
- **Consistent UK Daylight:** Every model is lit by the same overcast UK sky dome and soft directional sun, matching the scene backdrops.

---

## 1. Setup (Blender 5.3)

1. **Install Blender 5.3** from [blender.org](https://www.blender.org/download/).
   - On Windows, the default install path `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe` is **auto-detected** by `npm run bake`.
   - On macOS/Linux, ensure `blender` is on your `PATH`, or set the `BLENDER_BIN` environment variable to your Blender executable.
2. **No GUI settings are required**—the script runs headless via `--background`.
3. **Optional GPU Speedup:** If your PC has a supported GPU (NVIDIA CUDA/OptiX, AMD HIP, or Intel oneAPI), open Blender once and enable your device under **Edit → Preferences → System → Cycles Render Devices**. The baker will automatically use GPU if enabled, or fall back to **CPU + OpenImageDenoise**.

---

## 2. Sourcing `.glb` / `.gltf` Models

Good sources for open-license (CC0 / CC-BY) real-world vehicle models include **Sketchfab** (filter by *Downloadable* + *CC0/CC-BY*), **Poly Pizza**, **Quaternius**, and **Kenney**.

Tips for choosing a model:
- Pick a **single, complete vehicle** (no ground plane, pedestals, or extra props).
- Neutral silver/white paint works best if you plan to enable runtime recolouring (`allowRecolor: true`).
- Save the file using a clean kebab-case ID, e.g. `tools/sprite-baker/models/ford-focus-mk4.glb`.

---

## 3. Four-Step Workflow (Drop → Bake → Review → Publish)

1. **Drop** one or more `.glb` / `.gltf` files into `tools/sprite-baker/models/`.
2. **Bake** all models in the folder:
   ```bash
   npm run bake
   ```
   Under the hood, [bake.mjs](../tools/sprite-baker/bake.mjs) + [bake_vehicles.py](../tools/sprite-baker/bake_vehicles.py):
   - Normalise each model's width (`1.85m` default), centre it, and place tyres at `Z = 0`.
   - Render `front` and `rear` transparent PNGs into `tools/sprite-baker/out/`.
   - Auto-trim transparent borders, resize to `640px` wide `.webp` sprites in `public/assets/vehicles/`.
   - Project the front and rear `plateQuad` corners and write entries to `public/assets/vehicles/candidates.json`.
3. **Review** your baked vehicles in the browser at **`http://localhost:4321/review`** (start the dev server with `npm run dev` — `/review` is dev-only and excluded from `npm run build` / `npm run preview`):
   - Inspect both **Front** and **Rear** sprites placed onto Abbey Road lanes.
   - Check that the yaw angle, ground contact shadow, and live UK number plate (`BD24 XKL`) look natural.
4. **Publish** approved vehicles:
   - Copy the approved vehicle objects from `public/assets/vehicles/candidates.json` into `public/assets/vehicles/fleet.json` (setting `makeModel`, `category`, `widthMetres`, and `ukWeight`).
   - If you **replaced** an existing sprite filename, bump `ASSET_VERSION` in [src/engine/assets.ts](../src/engine/assets.ts) so live browsers fetch the updated image instead of serving a cached copy.

---

## 4. Configuration Reference (`tools/sprite-baker/config.json`)

| Key | Default | What It Controls |
| :--- | :--- | :--- |
| `resolution` | `[800, 600]` | Raw Blender Cycles render resolution before trimming. |
| `cameraDistanceM` | `9.5` | Distance in metres from the vehicle centre to the virtual camera. |
| `cameraElevationDeg` | `15` | Downward camera pitch angle matching our street webcam scenes. |
| `focalLengthMm` | `85` | Telephoto lens focal length (reduces perspective distortion). |
| `views.front.yawDeg` | `6` | Horizontal yaw for the front view (`6°` shows a subtle glimpse of the UK driver's side). |
| `views.rear.yawDeg` | `186` | Horizontal yaw for the rear view (`180° + 6°`). |
| `cyclesSamples` | `48` | Cycles ray-tracing samples per pixel (lower to `16`–`24` for fast drafts). |
| `denoise` | `true` | Enables OpenImageDenoise for clean, noise-free surfaces. |

---

## 5. Troubleshooting

- **"Could not run Blender at ...":** Install Blender 5.3+ or set `BLENDER_BIN="C:\Path\To\blender.exe"` before running `npm run bake`.
- **Car faces sideways in the output:** `bake_vehicles.py` expects length along `Y` and width along `X` (and auto-rotates 90° if `size.x > size.y`). If a `.glb` is rotated 180° (front/rear swapped), swap `views.front.yawDeg` and `views.rear.yawDeg` or rotate the model in Blender before exporting.
- **Number plate sits too high or low on an SUV/van:** Adjust `z_center` in `project_plate_quad()` inside [bake_vehicles.py](../tools/sprite-baker/bake_vehicles.py) or fine-tune the normalised `plateQuad` `[tl, tr, br, bl]` coordinates in `fleet.json`.
- **Renders take too long on CPU:** Temporarily lower `cyclesSamples` in `config.json` to `16` or `24` while testing, then raise back to `48` for final sprites.
