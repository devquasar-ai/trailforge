# TRAILFORGE — Offroad Expeditions

A complete, dependency-light **3D off-road expedition simulator** that runs in the browser. Five procedurally generated biomes, five hand-tuned procedural rigs, a custom 120 Hz rigid-body vehicle simulation, a full progression system and a premium field-journal interface — all built from free, open-source, local-only technology.

Everything you see is generated in code: terrain, sky, clouds, vegetation, vehicles, audio and UI icons. No external assets, CDNs, trackers or telemetry.

> **Autonomously made by DeepSeek-V4.1-Flash-1214 on 4× DGX Spark** — ring-connected using the [4× Spark cluster TP4 ring recipe](https://github.com/devquasar-ai/spark-vllm-recipes/blob/main/recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml). Built in **2:55:12** across **229 agent turns** from a single human prompt. Details, verbatim prompt and stats: [`PROVENANCE.md`](PROVENANCE.md).

## Watch the gameplay trailer

[![Play the TRAILFORGE gameplay trailer with sound](media/trailer-poster.jpg)](media/trailforge-gameplay.mp4)

▶ **[Play / download the 37-second trailer — MP4, 720p, live in-game audio](media/trailforge-gameplay.mp4)**

The trailer was recorded in real time from the built game and includes its live procedural audio: engine, gravel, music, ambience and UI/gameplay SFX. It shows the camp menu, the full garage, action on four biomes and a three-star results sheet.

![Gameplay preview — Cinder Peak and Dune Sea](media/trailforge-gameplay.gif)

![TRAILFORGE camp menu — Pine Ridge](screenshots/camp-pine.jpg)

| Copper Canyon | Dune Sea | Mirefen |
| --- | --- | --- |
| ![Copper Canyon camp](screenshots/camp-canyon.jpg) | ![Dune Sea camp](screenshots/camp-dune.jpg) | ![Mirefen camp](screenshots/camp-mire.jpg) |

| Cinder Peak | Garage | Results |
| --- | --- | --- |
| ![Cinder Peak camp](screenshots/camp-cinder.jpg) | ![Garage — Bog Titan 6×6](screenshots/garage-bogtitan.jpg) | ![Expedition results](screenshots/results.jpg) |

---

## Quick start

Requirements: **Node.js 20+** and npm. Nothing is installed globally and no system settings are touched.

### One-command runner (recommended)

```bash
./run.sh
```

`run.sh` checks Node, installs the local npm packages on first run, builds the production bundle, picks the first free port from `4173` upward, serves the game on `127.0.0.1` and opens it in your default browser. Press `Ctrl+C` to stop.

| Option | What it does |
| --- | --- |
| `./run.sh` | Build + serve production game + open browser (`http://127.0.0.1:4173`) |
| `./run.sh --dev` | Hot-reloading Vite dev server (default port `5173`) |
| `./run.sh --no-build` | Serve the existing `dist/` without rebuilding |
| `./run.sh --no-open` | Don't launch a browser (e.g. on a headless/remote machine) |
| `./run.sh --port 8080` | Preferred starting port (automatically increments if busy) |
| `./run.sh --help` | Show usage |

### Manual npm commands

```bash
npm install        # local packages only (node_modules/)
npm start          # build + serve + open (same as ./run.sh)
npm run dev        # http://127.0.0.1:5173 — hot-reloading dev server
npm run build      # production bundle in dist/
npm run preview    # serves dist/ at http://127.0.0.1:4173
```

Open the printed local URL in a modern browser with WebGL 2 (Chrome, Edge, Firefox or Safari). The game works offline after the local server is running — no network requests are made.

**Note on installs:** nothing needs to be installed at the OS level. `npm install` fetched only project-local packages: `three` (MIT), `@fontsource/*` (SIL OFL fonts), and dev-only `vite` (MIT) + `playwright-core` (Apache-2.0, used by the optional browser tests to drive the Chrome already installed on this Mac — it does **not** download a browser).

---

## How to play

You arrive at **Camp**. Pick a biome and a rig, choose **Expedition** or **Free Roam**, then hit **Start**.

### Expedition

Each biome contains a generated, checkpoint-marked loop:

- **Amber beacon / banner = your next gate.** Teal gates are waiting later; finished gates fade out.
- **Gold beacons = supply caches.** Three are hidden a short detour off the trail near checkpoints 3, 5 and 7 (gold diamonds on the minimap).
- The clock starts when you first press throttle or brake.
- The **HUD arrow** points to your next gate; in Free Roam it points to the nearest uncollected cache.
- Finish through the **Start / Finish** arch to bank your stars.

### Stars

| Stars | Requirement |
| --- | --- |
| ★ | Complete the expedition (all 7 checkpoints + finish arch) |
| ★★ | Finish under the **silver** time |
| ★★★ | Finish under the **gold** time **and** collect all 3 supply caches |

Times adapt to each generated route and are shown in the camp goal panel, at the top of the HUD and in the field guide. The minimap, progress pips and live stars show exactly where you stand.

- **Style points** are a separate bragging-rights score for air time and slides — they never affect stars.
- **Recoveries (`R` or auto-recover)** put you back at your last checkpoint, but the clock keeps running. Deep water, lava and getting stuck cost time, not the run.
- **Free Roam** removes the clock and gates. Roam, collect the three caches, try any rig and camera. Nothing is recorded against your stars.

### Progression

Stars and best times are saved in this browser's `localStorage` (`trailforge.save.v2`). Everything else is unlocked by earning stars across all five biomes (15 ★ total):

| Stars | Unlock |
| --- | --- |
| 4 ★ | **Sunburst** livery |
| 6 ★ | **Apex Predator** trophy truck (fifth rig) |
| 9 ★ | **Midnight** livery |
| 13 ★ | **Signal** livery |

Each biome has **4 route/terrain variants** ("New Route" in camp). A variant picks a new deterministic seed, so both the landform and the checkpoint/cache layout are freshly generated while remaining fair and validated.

### Controls

| Action | Keyboard | Gamepad | Touch |
| --- | --- | --- | --- |
| Throttle | `W` / `↑` | RT (or stick up) | GO |
| Brake / reverse (hold) | `S` / `↓` | LT (or stick down) | BRK |
| Steer | `A` `D` / `←` `→` | Left stick | ◀ ▶ |
| Handbrake / drift | `Space` | A / Cross | HB |
| Low range (torque, lower top speed) | `Shift` | LB / Y | LOW |
| Recover vehicle | `R` | X / Square | REC |
| Camera: chase / close / hood | `C` | RB / Back | — |
| Horn | `H` | — | — |
| Pause | `Esc` / `P` | B / Start | Pause button |

**Camp shortcuts:** `←` `→` switch biome, `Q` `E` cycle rigs, `Enter` starts, drag the scene to orbit and scroll to zoom. Touch controls appear automatically on coarse-pointer devices; a gamepad is detected as soon as you move the stick.

---

## The world: five generated biomes

Every world is computed from a seed with layered gradient noise + hand-crafted biome shaping, then validated for drivability. Terrain height is an analytic function shared by physics, rendering, water depth textures, minimaps and tests.

| # | Biome | Character | Hazards & notes | Route* | Silver / Gold* |
| --- | --- | --- | --- | --- | --- |
| 01 | **Pine Ridge** — Alpine Passage | Rolling loam hills, forest trail, glacier tarn, snowy peaks, clear dawn | Deep lake: recover if swamped. Friendly starter biome. | 523 m | 01:05 / 00:52 |
| 02 | **Copper Canyon** — Red Rock Badlands | Layered terraced mesas, stepped ledges, dry riverbed, cacti, golden hour | Steep terrace steps; momentum and low range help. | 499 m | 01:05 / 00:52 |
| 03 | **Dune Sea** — Erg Namira | Asymmetric transverse dunes with sharp crests and slip faces, sand ripples, hard blue sky | Loose sand drag; big air off crests. | 491 m | 01:09 / 00:58 |
| 04 | **Mirefen** — Drowned Peatlands | Flooded peat bog, cypress groves, reeds, drizzle & mist | Brown water and wet mud cut grip and drag hard — low range advised. | 516 m | 01:06 / 00:55 |
| 05 | **Cinder Peak** — Ashfall Caldera | Basalt caldera, charred trees, embers, lava lake, dramatic dusk sky | Lava is instant recovery. Headlights on. Expert. | 532 m | 01:06 / 00:55 |

\* Variant 0 numbers; every "New Route" variant regenerates both landform seed and course, with targets derived from route length and biome speed factors.

### Visual & audio feature list

- **Terrain:** analytic heightfield with 128–288² meshes, biome vertex-colour stratigraphy (snow line, slope-rock, shoreline, heat-tinted rock), seamlessly tiling procedural albedo + normal detail maps, baked dirt trail with ruts.
- **Sky & atmosphere:** custom GLSL sky dome (Rayleigh-style gradient, sun disc + glow, animated five-octave clouds, stars), biome-matched PMREM environment reflections, exponential fog, hemisphere + directional sun with stabilised 1K–4K cascaded-follow shadows.
- **Fluid:** one shader for alpine water, murky bog water and molten lava — reads a GPU heightfield texture of the terrain to clip to basins, fade by depth, draw animated shoreline foam, ripples, Fresnel sky reflection, sun glints and drifting lava crust. Lava adds flickering point lights and HDR bloom.
- **Scenery:** instanced pines, cypresses with hanging moss, saguaros, dry bushes, charred trees, layered sandstone, basalt column outcrops, grass/reed/dry tufts with GPU wind sway, natural sandstone arches, cairns, ancient cypress grove, volcanic column crown, and a full 360° distant mountain/volcano backdrop.
- **Course furniture:** checkpoint and finish arches with generated banners, flags, ground stripes, additive light pillars, pulsing ground rings, floating beacons and numbered badges; collectible gold supply crates with beams, rings and pickup bursts.
- **Vehicles:** fully procedural PBR models — extruded body profiles, bevels, clearcoat paint, merged detail geometry (bull bars, winches, snorkels, roof racks, LED pods, ladders, jerry cans, spare wheels, working brake/tail lamps), chunky lugged tyres with beadlock rims, tube frames, helical coilover springs, canvas canopies and canvas-text decals.
- **Effects:** pooled particle system for dust, mud, splash, exhaust, sparks, embers, confetti; ring-buffer tyre tracks that follow the terrain; biome ambience (rain lines, blowing sand, floating motes, embers); bloom, filmic ACES tone mapping, SMAA, subtle vignette/grade/grain.
- **Audio (100% Web Audio, no files):** RPM-driven three-oscillator engine with soft clipping and throttle filter, gravel/tyre slip noise, wind, biome ambience (bird phrases, desert wind, dunes gusts, swamp frogs/rain/drips, volcanic rumble/crackle), evolving ambient music pads, checkpoint/cache/finish/landing/crash/horn/UI SFX, five independent volume sliders.
- **Interface:** live 3D camp showcase with orbit control, biome strip, rig carousel, objective-based goal panel, garage drawer with stats & liveries, field guide, tabbed settings, SVG speedometer, live minimap with hillshade + route + beacons + player heading, gate progress pips, target arrow (on-screen + screen-edge mode), air-time & drift callouts, toasts, pause menu, animated results sheet, unlock banners and responsive layouts.

---

## The rigs

All rigs are sidegrades — each is the best choice for a different driver.

| Rig | Class | Drivetrain | Power / Speed / Grip / Suspension | Personality |
| --- | --- | --- | --- | --- |
| **Trail Scout X4** | Overland Pickup | 4×4 | 68 / 66 / 78 / 72 | Balanced, plush, predictable — the reference rig. |
| **Dune Raptor** | Rear-Drive Buggy | RWD | 82 / 88 / 62 / 86 | Featherweight, huge rear tyres, long travel, loves to slide. |
| **Bog Titan 6×6** | Expedition Crawler | 6×6 | 74 / 46 / 86 / 76 | 2.65 t, six driven tyres, unstoppable wading torque, slow. |
| **Rock Kraken** | Tube-Frame Crawler | 4×4 | 86 / 34 / 94 / 96 | Monstrous tyres, 50 cm travel, crawler gears, tight turning. |
| **Apex Predator** | Trophy Truck | 4×4 | 96 / 94 / 84 / 92 | Unlocks at 6 ★. 500 hp-class flagship with 52 cm landing gear. |

Each rig differs in mass, centre-of-mass height, anti-roll stiffness, suspension travel/damping, torque, top speed, steering lock/speed, grip, drivetrain shares, brake bias, wheel radii/widths and air control — not just paint.

![Garage — Apex Predator](screenshots/garage-apex.jpg)

---

## Adjustable settings

Open **Settings** from camp or pause. Everything saves automatically and most options apply instantly.

- **Graphics** — quality presets (Low / Medium / High / Ultra / Custom), resolution scale 50–150%, shadows (Off/Low/High/Ultra), terrain mesh detail, vegetation density 20–150%, particle budget, post-processing, bloom, anti-aliasing (SMAA), view distance 60–140%, field of view 55–90°, camera shake.
- **Audio** — master, engine & tyres, ambience, music, interface & SFX (0–100%) plus auditions.
- **Driving** — steering sensitivity, default camera (Chase/Close/Hood), km/h or mph, stability assist (self-righting on landings & two-wheel balancing; off = raw physics), auto-recover rollovers, minimap toggle, control hints.
- **System** — FPS counter, control hints, save summary, reset progress (two-step confirm), restore default settings.

Quality presets also rebuild the world at the new mesh/flora/particle density. Changing graphics while paused rebuilds the scenery in place and preserves your run.

---

## Under the hood

```
src/
├── core/            util, seeded noise, settings, SaveStore, Input, AudioEngine
├── game/
│   ├── terrains.js  pure data + height/colour functions for the 5 biomes
│   ├── route.js     deterministic, validated 8-gate route + cache generator
│   ├── Session.js   scoring, checkpoints, caches, style, stars, reset pose
│   ├── CameraRig.js orbit showcase + chase/close/bonnet cameras
│   └── Game.js      renderer, post-processing, world/vehicle lifecycle, effects, debug API
├── vehicles/
│   ├── vehicleData.js   physics specs, axles, visuals, liveries, unlocks
│   ├── VehiclePhysics.js  custom rigid-body raycast vehicle simulation
│   └── VehicleModel.js    procedural 3D model kit + per-rig builders
├── world/
│   ├── TerrainField.js  analytic sampler shared by physics/render/tests
│   ├── terrainMesh.js, detailTextures.js
│   ├── sky.js           sky dome shader + PMREM environment probe
│   ├── Fluid.js         water/mud/lava shader + height texture
│   ├── decor.js         instanced flora/rocks, landmarks, backdrop
│   ├── RouteVisuals.js  gates, banners, beacons, caches
│   ├── Particles.js, TireTracks.js
│   └── World.js         per-biome scene orchestration
├── ui/              UI.js, icons.js
├── main.js, styles.css
run.sh               one-command runner (build + serve + open)
media/               gameplay trailer (MP4 with live audio, GIF preview, poster)
screenshots/         camp, garage, action, settings, guide, pause & results captures
tests/               sim.mjs (Node physics/route suite), e2e.mjs (browser suite),
                     gallery.mjs (screenshot gallery), trailer.mjs (trailer recorder)
PROVENANCE.md        autonomous build provenance, verbatim initial prompt, stats
```

### Simulation notes

`VehiclePhysics` is a dependency-free rigid body stepped at a fixed 120 Hz:

- Chassis with quaternion orientation, diagonal inertia tensor, weight transfer and anti-roll bars;
- Per-wheel raycast spring/damper suspension along the body up-axis, with per-axle travel;
- Slip-angle lateral tyre model with a friction circle, longitudinal drive/brake sharing, handbrake grip loss on the rear axle, speed-sensitive steering;
- RWD / 4×4 / 6×6 torque splits, low-range transfer case, deliberate hold-to-reverse logic;
- Surface grip/drag, depth-based fluid drag (water & mud), lava hazard, chassis scrape contacts, aerodynamic drag, gentle mid-air attitude control and optional self-righting stability assist;
- Terrain/puddle depth read from the same analytic height function used for rendering.

Because the simulation, terrain, routing and game rules are pure JS modules, the entire gameplay loop runs under Node for automated tuning and regression testing.

### Rendering notes

- **Three.js r187**, `EffectComposer`: RenderPass → UnrealBloomPass → OutputPass (ACES + sRGB) → grade/vignette/grain → SMAAPass. Post-processing can be switched off for a direct-render fast path.
- Renderer uses `PCFShadowMap`, physically based materials, PMREM environment probes cached per biome, sRGB textures, and resolution scaling on top of device pixel ratio.
- Per-biome caches (environment probe, detail textures) are intentionally retained; meshes, materials, render targets and shadow maps are disposed on every world/vehicle swap (texture counts stay flat across repeated rebuilds in testing).

### Privacy, safety & footprint

- No network requests, analytics, accounts or external assets at runtime.
- Save data stays in this browser's `localStorage`; **Reset Progress** clears it.
- npm packages are local to the project folder; no global npm installs, Homebrew packages, daemons or macOS settings are modified.
- Browser tests launch the installed Chrome/Chromium in headless mode with a temporary profile and close it afterwards.
- The one-time `npx playwright install ffmpeg` helper used only for re-recording the trailer is a 1.4 MB binary stored under `~/Library/Caches/ms-playwright`; it is not needed to play the game or run the test suites.

---

## Testing & verification

```bash
npm test           # production build + Node simulation suite + 33-check browser E2E
npm run test:sim   # pure Node: settling, handling metrics, 5×5 bot route runs, 5×4 route variants
npm run test:e2e   # browser suite against dist/ using installed Chrome (set CHROME_PATH if needed)
npm run shots      # regenerate the screenshot gallery in screenshots/ (after npm run build)
npm run trailer    # re-record the gameplay trailer with live audio; needs system ffmpeg and,
                   # once, Playwright's 1.4 MB local helper: npx playwright install ffmpeg
```

What is covered:

- **Simulation (`tests/sim.mjs`)** — every rig settles on its tyres; flat-plane acceleration, braking, full-lock tilt and rollover checks; 5 biomes × 4 variants pass geometric/hazard/loop validation; a deterministic route-following bot completes every biome with every rig at fast and cautious skill settings.
- **End-to-end (`tests/e2e.mjs`)** — boot, keyboard camp navigation, New Route regeneration, garage locks/selection/livery locks, all quality presets (mesh segments, shadows, bloom, SMAA, flora, particle counts), paused live world rebuild, start + audio unlock, keyboard driving, camera cycling, low range, pause/resume, recovery, rollover auto-recovery, 3-star finish/caches/results, Next Expedition, quit-to-camp, reload persistence, 6-star Apex + livery unlock, and zero console errors/warnings.
- Verified locally on an Apple M5 Max (macOS, Chrome headless/Metal): 59–60 fps at 1440×900 in High across all 25 rig × biome combinations; world rebuilds in roughly 70–140 ms.

### Tuning the handling

1. Edit specs in `src/vehicles/vehicleData.js` (mass, `mountY`, suspension travel/damping/ARB, engine forces, tyre grip, axle shares).
2. Run `npm run test:sim` to compare flat metrics and bot lap times.
3. Check `npm run test:e2e` before shipping UI-facing changes.

---

## Extending TRAILFORGE

The code is organised as data-driven registries so new content slots in without touching the game loop.

### Add a vehicle

1. Add an entry to `VEHICLES` in `src/vehicles/vehicleData.js` with physics fields, `axles` (each expands to left/right wheels), stats, unlock threshold, visual palette, `lights` and `hoodCam`.
2. Either reuse an existing body builder (`pickup`, `buggy`, `truck6`, `crawler`, `trophy`) or add a new builder in `src/vehicles/VehicleModel.js` using the `Builder` kit (boxes, rounded boxes, cylinders, tubes, helical springs, profile extrusion, tunnel geometry, decals, lamp helper) and register it in `BUILDERS`.
3. Add a livery if desired in `LIVERIES`. The garage, menu carousel, physics, HUD, results and tests pick it up automatically.

### Add a biome

1. Add an entry to `src/game/terrains.js`: pure `height(x,z,ctx)` and `col(h,slope,x,z,ctx,out)` functions, palette, sky/lighting preset, fluid config, decor lists, route parameters, dust/weather, soundscape.
2. Pick or add a ground detail style in `src/world/detailTextures.js` and tuning in `src/world/terrainMesh.js`; add backdrop colours and landmark kind in `src/world/decor.js` (`BACKDROP_STYLE`, `createLandmarks`).
3. Run `npm run test:sim` — route validity across all four variants is verified automatically for every terrain in `TERRAINS`.

### Add a game mode or goal type

- Extend `Session` (`src/game/Session.js`) or add a sibling class with its own rules; pass `mode` from `Game.startRun` and add a segment button in the UI. Scoring callbacks (`onCheckpoint`, `onCache`, `onStyle`, `onFinish`) already drive HUD toasts, particles and results.
- New collectible types can reuse `RouteVisuals` caches + minimap markers.

### Roadmap ideas

- Ghost replays and asynchronous leaderboards (seed + time + rig).
- Daily/weekly seeded expeditions and biome mutators (night, storm, fog, heavy mud).
- Photo mode with free camera, depth-of-field and HUD hiding; replay export.
- Collidable props (rocks, trunks) and damage/wear model; tyre pressure & gearbox/clutch simulation.
- Additional biomes (coastal dunes, autumn forest, salt flats), more rigs and livery editor.
- Controller remapping, full touch-only UI flow, localization, PWA install/offline packaging.
- Optional Tauri/Electron desktop build for native fullscreen distribution.

### Known limitations

- This is a game-feel-first simulator: traction/stability assists are on by default, on-foot/character physics and static-object collision are intentionally out of scope.
- Touch and gamepad support are functional but secondary to keyboard + mouse.
- "New Route" offers four curated deterministic variants per biome rather than infinite online seeds.
- Audio requires one click/key press (browser autoplay policy) and is procedural rather than sample-based.

---

## Autonomous build provenance

TRAILFORGE was **autonomously made by DeepSeek-V4.1-Flash-1214 on 4× DGX Spark**, ring-connected using the TP4 ring recipe: [`recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml`](https://github.com/devquasar-ai/spark-vllm-recipes/blob/main/recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml).

- **Autonomous work time:** `2:55:12` (hh:mm:ss)
- **Turns:** 229 assistant turns (unique API responses in the session transcript) during the autonomous build
- **Tool calls:** 228 (160 shell commands, 68 file reads)
- **Human prompts:** 1 initial prompt to build the game, then a 2nd prompt asking to publish it
- **Machine-readable provenance:** [`provenance.json`](provenance.json)

### Initial prompt (verbatim)

> build the best possible 3d offroad simulator game. Have high qulity graphics,  adjustable settings , at lkeast 4 cars and 5 generated terrains. Add some goals to it's fun to play. Think about extensions. Choose any technology you can do this with that is free opensource and safe. Make sure you not break my mac. If you need anything to get installed let me know now than you'll be on your own

Full details and how the stats were measured are in [`PROVENANCE.md`](PROVENANCE.md).

## Credits & licenses

- [Three.js](https://threejs.org/) — MIT
- [Vite](https://vite.dev/) — MIT
- [Barlow Condensed, Inter, JetBrains Mono](https://fontsource.org/) via Fontsource — SIL Open Font License 1.1
- [playwright-core](https://playwright.dev/) (tests & trailer only) — Apache-2.0

Game design, code, procedural art & audio: autonomously built by **DeepSeek-V4.1-Flash-1214** on 4× DGX Spark. Released under the [MIT License](LICENSE). Have fun getting muddy.
