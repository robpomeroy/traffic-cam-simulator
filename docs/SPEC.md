# Traffic Cam Simulator — Product & Technical Specification (v1.0)

## 1. Vision & Purpose

An **open-source, free, 100% static Astro website** simulating a high-definition live traffic camera. Designed first for **James** (22, with a severe learning disability) who loves watching cars and spotting UK, Irish, and visiting foreign number plates on an **iPad or TV**, and built openly so the wider community can enjoy it and contribute new scenes, vehicles, and country plate packs.

### Core Principles
1. **Maximum Visual Realism & Plate Clarity:** Looks like a crisp, high-definition traffic webcam (e.g., Abbey Road—with razor-sharp, readable registration plates).
2. **Authentic, Real-World Plate Variety:** Covers the full range of UK and ROI plates genuinely seen on UK roads—plus occasional visiting foreign plates—while strictly **never generating impossible or future-dated plates**.
3. **Simple, Accessible Controls:** Prominent, easy-to-press controls for James on iPad and TV, full-screen watch mode, and a separate settings menu for deeper configuration.
4. **Zero Server Load & Broad Device Compatibility:** 100% static hosting (GitHub Pages / Cloudflare Pages / Netlify / Vercel) with a selectable **Quality Slider** so it runs smoothly from older tablets up to 4K TVs.
5. **Open-Source & Modular:** Data-driven JSON manifests for scenes, vehicles, and country plate rules so the library can grow cleanly over time.

---

## 2. Target Devices & UI / Accessibility

### 2.1 Primary Viewing Devices
- **iPad (iPadOS Safari / PWA):** Touch-first, supports "Add to Home Screen" for full-screen viewing without browser chrome. Engineered within iPadOS WebGL/Canvas texture memory limits.
- **TV (16:9 Living Room Display):** Via AirPlay/casting, HDMI, or smart TV browser. High-contrast UI legible from across the room; plates crisp at 1080p/4K.
- **Desktop & Mobile:** Responsive layout adapting gracefully across viewports.

### 2.2 Main On-Screen Quick Bar (Accessible Controls)
Large, high-contrast, clearly labelled buttons (minimum `52×52 px` touch targets, clear icons + plain text, keyboard/remote-navigable):
- **Scene / Camera:** Switch between available scenes and camera angles.
- **Pace / Busyness:** Cycle or adjust how frequently new cars arrive (*Quiet*, *Normal*, *Busy*).
- **Randomise:** Instantly shuffles scene/camera and traffic settings for variety.
- **Reset:** Returns cleanly to the default calm UK setup.
- **Full-Screen Watch Mode:** Hides all UI chrome for an unobstructed traffic-cam view (tapping a discreet corner toggle or pressing `Esc` restores the bar; no carer lock needed).
- **Settings:** Opens a separate, structured drawer/modal for all additional options.

### 2.3 Separate Settings Menu
- **Country / Region Preset:** UK (default), expanding to Germany, France, Netherlands, Ireland, Spain, USA, Australia, Japan, etc.
- **Plate Mix Controls:** Toggle or weight UK modern, NI, prefix/suffix, dateless/classic, ROI, and visiting foreign plates.
- **Driving Side:** Drive on the Left / Drive on the Right (defaults to selected country; independently toggleable).
- **Quality Slider:** *Low / Medium / High / Ultra* (controls backdrop/sprite resolution tier, FPS target, and anti-aliasing).
- **Simulation Speed & Pause:** e.g., `0.5×` (Slow), `1×` (Real-time), Pause.
- **Traffic Audio *(Phase 2+)*:** Off by default; lightweight vehicle-synchronised sound toggle + volume.

### 2.4 Plate Display & Tap-to-Inspect
- **On-Car Only by Default:** Number plates appear *only* on the vehicles themselves—no permanent HUD or ANPR ticker bar.
- **Tap-to-Inspect Popup:** Tapping/clicking any vehicle displays a clean popup **prominently showcasing that car's registration plate** in large, crisp high-contrast form.
  - Secondary, subtle metadata (e.g., vehicle make/model and plate region/country of origin) appears quietly underneath for curious viewers without competing with the plate.
  - The popup **remains visible while the car stays in view**, closing automatically when the car fades out or exits the frame—or immediately when the user taps the popup or elsewhere on the camera view. Pressing **Pause** keeps the popup open so viewers can freeze a vehicle to read its plate.

---

## 3. Number Plate Engine (UK/ROI First, Globally Extensible)

### 3.1 Strict Real-World Validity ("No Future Plates")
- Generators evaluate the **current real-world system date** and enforce strict upper bounds:
  - **GB Current (2001+):** Never produces an age identifier past the current 6-month DVLA window (March–August = `YY`; September–February = `YY + 50`; e.g., `27` cannot appear before 1 March 2027).
  - **ROI (2013+):** Never produces a `YY1`/`YY2` identifier past the current half-year (Jan–Jun = `YY1`, Jul–Dec = `YY2`).
  - **Vehicle-Age Coherence:** Historic black-and-silver plates appear only on classic vehicles; dateless/NI private plates can appear on modern vehicles.

### 3.2 UK Road Plate Mix (Phase 1 Default)

| Format | Example | Front / Rear | Authenticity Rules |
| :--- | :--- | :--- | :--- |
| **GB Current (2001–present)** | `BD24 XKL` | White / Yellow | Valid DVLA memory tags (excl. `I, Q, Z`), valid past/present age codes only, excl. `I, Q` in suffix. Optional UK/GB/Union/Scotland/Wales/legacy-EU side band; **green EV flash** on electric vehicles. |
| **Northern Ireland (NI)** | `BAZ 4821` | White / Yellow | Authentic NI codes (`AZ`, `BZ`, `CZ`, `IA`, `IG`, `UI`, `XI`, etc.) + 1–4 digits. Common across GB on visitors and private transfers. |
| **GB Prefix (1983–2001)** | `R412 JKP` | White / Yellow | Letters `A`–`Y` (excl. `I, O, Q, U, Z`), 1–3 digits, 3 letters. |
| **GB Suffix (1963–1983)** | `ABC 123V` | White / Yellow (or Black/Silver on pre-1980 classics) | Letters `A`–`Y` (excl. `I, O, Q, U, Z`). |
| **GB Dateless / Cherished** | `482 AB`, `K123` | White / Yellow | Short/dateless formats frequently spotted as cherished transfers. |
| **Republic of Ireland (ROI)** | `241-D-18492` | **White / White** | Blue EU `IRL` band, valid county codes (`D`, `C`, `G`, `L`, `WW`, `KE`, etc.), Irish county name above digits; both `YY1`/`YY2` (2013+) and `YY` (pre-2013). |
| **Visiting Foreign Plates** *(low frequency, ~2–5%)* | `AB-123-CD` (FR), `B AB 1234` (DE), `H-123-BC` (NL), `WA 48219` (PL), `1234 BCD` (ES), `1-ABC-234` (BE) | Country-accurate | Realistic European visitor plates for novelty spotting on UK roads. |
| **Rare UK Specials** *(very low frequency)* | `101 D 234` (Diplomatic), `AB 12 CD` (Military) | Authentic | Optional rare sightings. |

---

## 4. Scenes & Environments

### Phase 1 Scenes (Included in Initial Release)
1. **Abbey Road-Style Zebra Crossing (London High Street):**
   - Elevated fixed webcam perspective overlooking a UK zebra crossing with Belisha beacons, zig-zag road markings, shops/trees, and two-way traffic.
   - Vehicles naturally decelerate and stop at the crossing (giving several crisp seconds to read front white plates) before pulling away (showing yellow rear plates), mixed with everyday UK cars, vans, black cabs, and London buses.
2. **Supermarket / Retail Car Park:**
   - Elevated CCTV perspective over a busy retail car park with marked bays, directional arrows, pedestrian walkway, trolley bay, and lampposts.
   - Slow speeds (5–15 mph), cars cruising aisles, turning into and reversing out of bays, and pausing for crossing traffic—giving clear, prolonged views of both front and rear plates.

### Phase 2+ Scenes
3. **Motorway / Freeway / Autobahn:** Multi-lane dual carriageway with cars, vans, and HGVs.
4. **Country Lane:** Narrow rural UK road with hedgerows, stone walls, passing places, and calm, intermittent traffic.

---

## 5. Key Architectural Decisions

### Decision 1: Pre-Rendered 2.5D Photorealistic Compositor (WebGL2 / Canvas)
To achieve **maximum photographic realism** and **razor-sharp number plates** while running effortlessly on iPads, TVs, and lower-powered devices, the engine uses a **Pre-Rendered 2.5D Sprite/Impostor Pipeline**:

- **Scene Backdrops & Occlusion:** High-resolution realistic static backdrops (tiered for the Quality Slider: e.g., `720p`, `1080p`, `4K`) paired with alpha **foreground occlusion layers** (so vehicles pass naturally *behind* Belisha beacons, lampposts, parked cars, or kerbs) and calibrated camera projection curves.
- **Vehicle Sprites & Runtime Recolouring:** Realistic real-world car shapes/badges rendered or generated into consistent angle sets (front-3/4, rear-3/4, plus turning frames for the car park), paired with:
  - A **paint-colour mask** allowing one vehicle asset to spawn in 10+ realistic factory paint finishes at runtime.
  - Light overlays (headlights, brake lights, amber indicators, hazard lights).
  - Calibrated **4-corner plate anchor coordinates** (front & rear) per viewing angle.
- **Perspective-Warped Number Plates:** Each spawned vehicle gets a high-res Canvas2D plate rendered on demand and composited onto its bumper quad with perspective homography—guaranteeing plates remain razor-sharp regardless of distance or screen resolution.
- **Quality Slider & Memory Discipline:** Selects backdrop/sprite resolution tier and target FPS (`30` vs `60`), with progressive lazy-loading of additional car models and strict object pooling so hours of continuous viewing never leak memory on iPadOS Safari.

### Decision 2: Open-Source & Modular Asset Library
- **Phase 1 Asset Creation:** Combine AI-generated photorealistic scene backdrops and real-world UK vehicle sprite sets with open-source fonts (Charles Wright-style UK plate font, DIN/FE-Schrift for EU) and open-licensed assets.
- **Contributor-Friendly Structure:** Every scene, vehicle, and country plate pack is defined by a clean JSON manifest + static image assets under `public/assets/`, allowing contributors to submit pull requests adding new cars, scenes, or countries without modifying engine code.

### Decision 3: Static Astro Application Structure
```text
traffic-cam-simulator/
├── astro.config.mjs          # Static output (output: 'static')
├── public/
│   ├── manifest.webmanifest  # PWA manifest for iPad full-screen home screen
│   ├── fonts/                # Open-license number plate fonts
│   └── assets/
│       ├── scenes/           # Backdrops, occlusion masks, spline/camera JSON
│       └── vehicles/         # Vehicle sprites, paint masks, plate anchor JSON
└── src/
    ├── pages/index.astro     # Static entry point
    ├── components/           # Accessible QuickBar, SettingsModal, PlatePopup
    └── engine/
        ├── plate/            # Date-aware UK/ROI/Foreign plate generator & renderer
        ├── traffic/          # 3D-space TrafficAI (Abbey Road crossing + Car Park bays)
        ├── render/           # WebGL2/Canvas compositor, homography plate warper, QualityGovernor
        └── audio/            # (Phase 2+) Lightweight vehicle-synced Web Audio
```

### Decision 4: Lightweight Vehicle-Synchronised Audio *(Phase 2+, Low Priority)*
- Strictly opt-in (off by default) and engineered for minimal CPU load: a small set of short open-source/AI-generated audio loops (petrol/diesel engine, EV hum, tyre-on-tarmac) modulated in **pitch and gain** via Web Audio API based on the nearest 2–3 active vehicles' speed and distance—silent when the road is empty, avoiding any cognitive dissonance.

---

## 6. Phased Implementation Roadmap

### Phase 1 — Core Engine + Two Flagship Scenes (MVP)
1. **Astro + TypeScript Project Setup:** Static build, PWA manifest, responsive full-viewport canvas, and accessible iPad/TV UI (`Scene`, `Pace`, `Randomise`, `Reset`, `Full-Screen`, `Settings`, `Quality Slider`).
2. **UK/ROI/Foreign Plate Engine:** Full date-validated generator (GB current + EV flash, NI, Prefix, Suffix, Dateless, ROI, visiting EU plates) + crisp Canvas2D plate renderer + unit tests verifying zero future-dated or invalid plates.
3. **2.5D Photorealistic Engine & Asset Pipeline:** Perspective-calibrated spline movement, foreground occlusion, runtime paint tinting, working brake/indicator lights, perspective-warped bumper plates, and **tap-to-inspect plate popup**.
4. **Two Launch Scenes:**
   - **Abbey Road-Style Zebra Crossing** (two-way traffic slowing/stopping at the crossing).
   - **Supermarket Car Park** (slow aisle traffic + cars pulling into and reversing out of bays).
5. **Initial UK Fleet:** ~10–14 recognisable everyday UK vehicles (hatchbacks, SUVs, saloons, vans, London bus, black cab, EVs) with multi-colour tinting.

### Phase 2 — Fleet Expansion, More Scenes & Optional Audio
- Expand vehicle library to 25–40+ real-world makes/models.
- Add **Motorway** and **Country Lane** scenes.
- Add **LHD / RHD** switching across scenes.
- Add lightweight optional **vehicle-synchronised Web Audio**.

### Phase 3 — International Packs & Community Polish
- Full country presets (Germany, France, Netherlands, Ireland, Spain, USA, Australia, Japan) with regional vehicle weightings and signage.
- Optional weather/time-of-day scene variants and community contribution guide (`CONTRIBUTING.md`).
