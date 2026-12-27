# Traffic Cam Simulator

An open-source, **100% static Astro website** simulating a high-definition live traffic camera with crisp, authentic, date-validated UK, Irish, and visiting European registration plates.

Designed for **James** (who loves watching cars and reading UK number plates on an iPad or TV) and built openly for anyone who enjoys traffic-cam watching, vehicle spotting, or calm ambient scenes.

## Features

- **Authentic Date-Validated Number Plates:**
  - **GB Current (`2001+`):** Valid DVLA regional memory tags, real-time date bounds (never generates future-dated age codes), optional UK/GB/SCO/CYM/legacy-EU side bands, and **green EV flashes** on electric vehicles.
  - **Northern Ireland (NI):** Authentic county codes (`BAZ 4821`, `IG 1234`, `XI 842`).
  - **GB Prefix (`1983–2001`), Suffix (`1963–1983`), & Dateless/Cherished:** Including historic black-and-silver plates.
  - **Republic of Ireland (ROI):** White front & rear plates with EU `IRL` band, Irish county names, and date-validated `YY1`/`YY2` codes.
  - **Visiting Foreign Plates:** Low-frequency French, German, Dutch, Polish, Spanish, and Belgian plates.
- **Four Realistic Scenes:**
  - **Abbey Road Crossing:** Elevated London high-street view with two-way traffic slowing and stopping at a zebra crossing.
  - **Supermarket Car Park:** Elevated CCTV view over a retail car park aisle.
  - **UK Motorway:** 6-lane dual carriageway with lane-specific speeds and HGV/van/bus weighting.
  - **Country Lane:** Quiet rural UK hedgerow road for calm, intermittent spotting.
- **Dual Vehicle Renderers & Readability Controls:**
  - Switch in Settings between **Photorealistic (2.5D)** sprites and real-time **3D Models** (Three.js).
  - **Plate Readability Boost:** Toggle between `Enhanced (1.35×)` and `Realistic (1×)` bumper plate sizing.
  - **Quality Slider:** Scales resolution and frame rate from `Low` (battery-friendly tablets) up to `Ultra` (4K TVs).
  - **Driving Side Toggle:** Switch between driving on the left (UK) and driving on the right.
  - **Optional Traffic Audio:** Off by default; lightweight procedural Web Audio API sound driven by the nearest 3 visible vehicles (silent when paused or empty).
- **iPad & TV Friendly UI:**
  - Large `52×52 px` Quick Bar controls (**Scene**, **Pace**, **Randomise**, **Reset**, **Watch Mode**, **Settings**).
  - **Tap-to-Inspect:** Tap any vehicle to show a large, crisp plate popup that stays open while the vehicle remains in view.
  - **Sprite Quality Gate (`/review`, dev only):** Local review page in `npm run dev` for inspecting and approving new vehicle sprites (excluded from production builds).

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:4321` in your browser (or `http://localhost:4321/review` during `npm run dev` for the Sprite Quality Gate; `/review` is excluded from production builds and `npm run preview`). See [docs/QUICKSTART.md](docs/QUICKSTART.md) for testing, production builds, and static deployment instructions.

## Documentation

- [Quick Start & Deployment](docs/QUICKSTART.md)
- [Architecture Overview](docs/ARCHITECTURE.md)
- [Blender 5.3 Sprite Baker Guide](docs/SPRITE_BAKER.md)
- [Product & Technical Specification](docs/SPEC.md)
- [Contributing Guide](CONTRIBUTING.md)

## License

Licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).
