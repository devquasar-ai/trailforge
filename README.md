# TRAILFORGE — Offroad Expeditions

A complete, dependency-light **3D off-road expedition simulator** that runs in the browser. Seven procedurally generated biomes, five hand-tuned procedural rigs with five distinct engine voices, a custom 120 Hz rigid-body vehicle simulation, a full progression system and a premium field-journal interface — all built from free, open-source, local-only technology.

Everything you see is generated in code: terrain, sky, clouds, vegetation, vehicles, audio and UI icons. No external assets, CDNs, trackers or telemetry.

> **Autonomously made by DeepSeek-V4.1-Flash-1214 on 4× DGX Spark** — ring-connected using the [4× Spark cluster TP4 ring recipe](https://github.com/devquasar-ai/spark-vllm-recipes/blob/main/recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml). Built in **2:55:12** across **229 agent turns** from a single human prompt. Details, verbatim prompt and stats: [`PROVENANCE.md`](PROVENANCE.md).

## Branches — the original single-prompt build is preserved

| Branch | What it is |
| --- | --- |
| **`original`** | **A preserved snapshot of the original single-prompt autonomous build (v1.0.0, commit `9a9849b`)** — the 5-biome, 5-rig game created in one autonomous run from the prompt in [`PROVENANCE.md`](PROVENANCE.md), untouched. This branch is the proof of what the model produced from a single prompt; it is kept permanently. It is identical to `main`. |
| **`main`** | The published v1.0.0 release — same commit as `original`, not modified by later work. |
| **`v1.1-rigs-sounds-territory`** | The v1.1 update: brighter liveries, clearly differentiated rigs (slow 6×6/climbers vs fast rigs), five distinct engine sounds, solid tree/rock collisions & natural map boundary, vehicle integrity/damage, Apex Predator selectable from the start, and two new truck-favouring biomes — **Titan's Stair** (steep hillclimb) and **Blackwater Slough** (mud pit) — for 7 biomes and 21 ★. See [`CHANGELOG.md`](CHANGELOG.md). |
| **`v1.2-visuals`** | The v1.2 visual pass built on top of v1.1: showcase depth-of-field, drifting mist layers for every biome, richer ragged pine & cypress foliage, wildflowers and pebbles, rain ripple rings on water/mud, a soft contact shadow under the rig, macro terrain colour variation, an upgraded sky (cirrus layer, horizon haze, sun rays) and per-biome colour grading. |
| **`v1.3-car-models`** | The v1.3 vehicle-model pass built on top of v1.2 (this branch): live animated axles, differentials, drive shafts, half-shafts, 4-links, leaf springs and coilovers that follow the simulated suspension, plus much more detailed wheels (split spokes, rim lips, beadlock bolts, lug nuts, brake calipers) and bodies (door seams, fuel fillers, wipers, hood pins, harnesses, ladders, traction boards, underbody mechanicals and number plates). |

To play the untouched original build: `git checkout original`. For v1.1: `git checkout v1.1-rigs-sounds-territory`. For the v1.2 visual pass: `git checkout v1.2-visuals`. For the latest (visual pass + detailed car models): `git checkout v1.3-car-models`.

## Watch the gameplay trailer

[![Play the TRAILFORGE gameplay trailer with sound](media/trailer-poster.jpg)](media/trailforge-gameplay.mp4)

▶ **[Play / download the 37-second trailer — MP4, 720p, live in-game audio](media/trailforge-gameplay.mp4)**

The trailer was recorded in real time from the built game and includes its live procedural audio: engine, gravel, music, ambience and UI/gameplay SFX. It shows the camp menu, the full garage, action on four of the original biomes and a three-star results sheet.

![Gameplay preview — Cinder Peak and Dune Sea](media/trailforge-gameplay.gif)

### What's new in v1.3 — detailed vehicle models (branch `v1.3-car-models`)

- **Animated axles & drivetrain.** Every rig now has live mechanicals that follow the simulated suspension in real time:
  - **Solid-axle rigs** (Bog Titan's three axles, Rock Kraken's twin crawler axles, Dune Raptor & Apex rear axles, Trail Scout rear) get a tube axle beam with hub flanges and link brackets, a bolted differential pumpkin with pinion snout and a **spinning pinion yoke** driven by wheel spin — the beam rolls and rides with left/right wheel travel.
  - **Independent front ends** (Trail Scout, Dune Raptor, Apex Predator) get upper/lower wishbones, steering tie rods, CV half-shafts, a centre differential housing and telescoping coilovers.
  - **Links & springs that actually move:** leaf-spring packs and shocks on the Scout/Bog Titan, trailing arms + upper links + coilovers on the Raptor/Apex, long-arm 4-links + coilovers on the Kraken; drive shafts run from the gearbox/transfer case to each differential (including the 6×6's through-drive shaft between middle and rear axles).
  - Static placeholder springs/arms from v1.0 were removed — the suspension you see is the suspension the physics moves.
- **Much more detailed wheels.** Split-spoke faces with cross braces, deep outer rim lips, 12 beadlock bolts per side, six lug nuts per hub, brake discs and red brake calipers.
- **More detailed bodies.** Trail Scout: door seams, twin fuel fillers, wipers, hood pins, grille badge, bed tie-downs, tailgate handle/hinges, wheel-arch liners, rock lights, underbody tank/gearbox/transfer case/exhaust run. Dune Raptor: seat harnesses with buckles, engine-deck louvers, rear mud flaps, tow eye, tail lamps, skid bolts, side markers. Bog Titan: canopy side windows, cargo straps, rear ladder to the roof rack, traction boards, hull side hatches, front mud flaps, marker + rock lights, underbody mechanicals, spare wheel moved off-centre. Rock Kraken: hood louvres, rock lights, harnesses, spare half-shaft strapped to the cage, chase light bar, tail lamps, front tow hooks, mud flaps. Apex Predator: bonnet pins, fender vents, fuel fillers, harnesses, roll-bar padding, rear LED strip, rock lights, grille badge, tow hooks, tailgate, underbody.
- **Number plates** — canvas-rendered plates (TF-04, DUNE-7, BOG-6X, KRAKN, APEX-1) from each rig's spec.
- Still ~60 fps at 1440×900 High; no gameplay/physics changes (all sim checks unchanged).

### What's new in v1.2 — visual pass (branch `v1.2-visuals`)

- **Showcase depth-of-field.** Camp and garage hero shots now use a real bokeh pass focused on the rig — the rig stays razor sharp while the forest, bog and mountains melt into soft background blur. Depth of field switches off automatically while driving or in Low/Medium presets without post-processing.
- **Drifting mist & atmosphere for every biome.** A single instanced billboard layer adds low-lying mist and haze: thick bog mist in Mirefen, wet dusk haze in Blackwater Slough, dawn wisps in Pine Ridge, spindrift on Titan's Stair, warm dust haze in Copper Canyon and Dune Sea, and volcanic smoke haze in Cinder Peak (with the lava glow shining through).
- **Richer foliage.** Pines are now eight staggered, wind-bitten bough tiers with ragged jammed skirts instead of clean cones; cypresses have a fuller six-lobe canopy with jittered leaves and extra hanging moss.
- **Wildflowers & pebbles.** A second ground-cover scatter adds alpine wildflowers to Pine Ridge, Titan's Stair and Mirefen/Slough banks (white, yellow, violet, pink — swaying in the wind) and scattered pebbles to Copper Canyon, Dune Sea and Cinder Peak.
- **Rain ripples.** On rainy biomes (Mirefen, Blackwater Slough) the water/mud shader now draws expanding raindrop ripple rings and glints across pools.
- **Contact shadow.** A soft procedural ambient-occlusion blob sits under every rig, following the terrain normal and yaw and fading with air height — it grounds the vehicle in overcast light and in showcase shots.
- **Terrain & sky polish.** Macro noise breaks up detail-map tiling and gently drifts warmth/lushness between patches across the biome; the sky gains a high cirrus layer, horizon haze, faint crepuscular rays around the sun; each biome gets its own subtle colour grade (warm golden canyon, crisp cool stair, damp muted mire, hot cinder, etc.).
- Still 59–60 fps at 1440×900 on High (mist is one extra draw call; DOF only runs in menu/garage).

### What's new in v1.1 (local, not yet published)

- **More colourful rigs & liveries.** Each rig has a bolder factory colour scheme (sunset-orange Scout, marigold/teal Dune Raptor, forest-green/gold Bog Titan, turquoise/lemon Rock Kraken, crimson/white Apex Predator), tinted garage strips, paint swatches, stat bars and a trait badge. Six liveries now exist: Factory, **Sunset** (2 ★), **Sunburst** (4 ★), **Lagoon** (7 ★), **Midnight** (9 ★) and **Signal** (13 ★). **All five rigs — including the Apex Predator — are selectable from a fresh save.**
- **Rigs that actually feel different** (measured by the automated sim suite):
  - **Trail Scout X4** — balanced 4×4 all-rounder, ~142 km/h, 0–100 in 5.2 s. Can crawl medium climbs in low range, but bogs on steep technical risers.
  - **Dune Raptor** — light RWD buggy: ~178 km/h, 0–100 in 4.3 s, loose tail for drifts — but it spins out on steep climbs (fails a 31° slope from rest) and is hopeless in deep mud.
  - **Bog Titan 6×6** — heavy torque monster capped at **~56 km/h**: slow everywhere on a normal trail, yet it is the **strongest hill-climber** (clears 35° granite risers in low range while quick rigs stall or creep) and the **best wader** (≈20 km/h through 0.8 m mud vs ~14 for the Scout and ~11 for the Apex).
  - **Rock Kraken** — crawler capped at **~51 km/h** with huge low-end torque, 52 cm travel and 1.8× the low-speed turning response of the 6×6 — second-best climber and the fastest rig in thick mud.
  - **Apex Predator** — fastest rig (~185 km/h, 0–100 in 3.5 s) with plush long-travel landings and a lively rear at pace. Tall race gearing means it needs a run-up on steep climbs (bogs above ~29°) and deep mud swallows it.
  - **Fast rigs bog on steep grades; trucks don't.** A slope/mud-load "bog zone" cuts drive on the Scout, Raptor and Apex when the going gets steep or deep, while the Bog Titan and Kraken keep pulling in crawler range. On standard trails the truck lap times are 25–45% slower than the quick rigs; on the two new truck-turf levels they win by 20–50%.
- **Five distinct engine sounds.** The procedural Web Audio engine now re-voices itself per rig: a smooth petrol six (Scout), a shrill high-revving buggy with intake whine and overrun pops (Raptor), a slow chugging turbo-diesel six with deep sub-bass, lumpy tremolo, rumble and turbo whistle (Bog Titan), a loping thumper with gear whine (Kraken) and a deep burbling V8 with heavy overrun crackle (Apex).
- **Two new truck-favouring levels (7 biomes total, 21 ★):**
  - **Titan's Stair — Granite Escarpment** (Hard, #06): a giant up-and-down granite staircase with 31–39° risers and snow-capped benches; routes are 65%+ steep, checkpoints sit on the ledges. Low range is essential — Bog Titan and Rock Kraken win, Scout and Raptor lose 50%+ time.
  - **Blackwater Slough — Sunken Bottoms** (Expert, #07): overcast dusk, drizzle, cypress and reeds around pools of black gumbo ~1 m deep. 40%+ of every route fords the mud; drag is per-wheel (not mass-scaled), so torquey trucks plough through while quick rigs bog. Starts, supply caches and checkpoints stay on dry ground (checkpoints at most ankle-deep).
- **Solid world collisions & vehicle integrity** (as before): trees, cacti, boulders, landmark rocks/trunks and the boundary ring block the car; hitting them or landing heavily costs integrity; below 48% power drops and smoke appears; at 0% the rig is wrecked and patched to 55% at the last checkpoint with +5 s; caches repair +18%.
- **Natural map boundary.** A ring of 236 biome-coloured boulders guards the foot of the mountain rim with a hidden backstop behind it.

![TRAILFORGE camp menu — Pine Ridge](screenshots/camp-pine.jpg)

| Copper Canyon | Dune Sea | Mirefen |
| --- | --- | --- |
| ![Copper Canyon camp](screenshots/camp-canyon.jpg) | ![Dune Sea camp](screenshots/camp-dune.jpg) | ![Mirefen camp](screenshots/camp-mire.jpg) |

| Cinder Peak | Titan's Stair | Blackwater Slough |
| --- | --- | --- |
| ![Cinder Peak camp](screenshots/camp-cinder.jpg) | ![Titan's Stair camp](screenshots/camp-stair.jpg) | ![Blackwater Slough camp](screenshots/camp-slough.jpg) |

| Action — Titan's Stair | Action — Blackwater Slough | Garage & Results |
| --- | --- | --- |
| ![Bog Titan climbing Titan's Stair](screenshots/action-stair.jpg) | ![Rock Kraken wading Blackwater Slough](screenshots/action-slough.jpg) | ![Garage — Bog Titan 6×6](screenshots/garage-bogtitan.jpg) · ![Expedition results](screenshots/results.jpg) |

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

- **Integrity:** your rig has 100% integrity. Hitting trees, cacti, boulders or landmarks hard — or landing heavily from a big jump — costs integrity. Below 48% the engine loses power and starts smoking. At 0% you are **wrecked**: patched to 55% at your last checkpoint with **+5 s** on the clock. Supply caches repair **+18%** each (long-travel rigs absorb hard landings better).
- **Natural boundary:** each biome is enclosed by a visible ring of tumbled boulders at the foot of the mountains, backed by a physics guard — you can never drive off the map.
- **Style points** are a separate bragging-rights score for air time, slides and finishing with your rig in one piece — they never affect stars.
- **Recoveries (`R` or auto-recover)** put you back at your last checkpoint, but the clock keeps running. Deep water, lava and getting stuck cost time, not the run. Manual recovery does not repair damage.
- **Free Roam** removes the clock and gates. Roam, collect the three caches (they still repair your rig), try any rig and camera. Nothing is recorded against your stars.

### Progression

Stars and best times are saved in this browser's `localStorage` (`trailforge.save.v2`). **All five rigs are available from the start**; liveries unlock as you earn stars across all seven biomes (21 ★ total):

| Stars | Unlock |
| --- | --- |
| 2 ★ | **Sunset** livery (coral & navy) |
| 4 ★ | **Sunburst** livery (yellow & black) |
| 7 ★ | **Lagoon** livery (turquoise & cream) |
| 9 ★ | **Midnight** livery (navy & amber) |
| 13 ★ | **Signal** livery (white & red) |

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

## The world: seven generated biomes

Every world is computed from a seed with layered gradient noise + hand-crafted biome shaping, then validated for drivability. Terrain height is an analytic function shared by physics, rendering, water depth textures, minimaps and tests.

| # | Biome | Character | Hazards & notes | Route* | Silver / Gold* |
| --- | --- | --- | --- | --- | --- |
| 01 | **Pine Ridge** — Alpine Passage | Rolling loam hills, forest trail, glacier tarn, snowy peaks, clear dawn | Deep lake: recover if swamped. Friendly starter biome. | 523 m | 01:05 / 00:52 |
| 02 | **Copper Canyon** — Red Rock Badlands | Layered terraced mesas, stepped ledges, dry riverbed, cacti, golden hour | Steep terrace steps; momentum and low range help. | 499 m | 01:05 / 00:52 |
| 03 | **Dune Sea** — Erg Namira | Asymmetric transverse dunes with sharp crests and slip faces, sand ripples, hard blue sky | Loose sand drag; big air off crests. | 491 m | 01:09 / 00:58 |
| 04 | **Mirefen** — Drowned Peatlands | Flooded peat bog, cypress groves, reeds, drizzle & mist | Brown water and wet mud cut grip and drag hard — low range advised. | 516 m | 01:06 / 00:55 |
| 05 | **Cinder Peak** — Ashfall Caldera | Basalt caldera, charred trees, embers, lava lake, dramatic dusk sky | Lava is instant recovery. Headlights on. Expert. | 532 m | 01:06 / 00:55 |
| 06 | **Titan's Stair** — Granite Escarpment | Giant granite staircase: steep risers (31–39°) between snowy benches, alpine pines, cairn, cold clear sky | 65%+ of the route is steep (≥ 0.42 slope). Low range essential; Bog Titan & Rock Kraken thrive, quick rigs bog down. | 509 m | 00:59 / 00:48 |
| 07 | **Blackwater Slough** — Sunken Bottoms | Flooded mud pit: broad ~1 m pools of black gumbo, cypress grove, reeds, drizzle at amber dusk | 40%+ of the route fords deep mud (wading is not a hazard). Per-wheel mud drag: trucks plough through, quick rigs bog. | 531 m | 01:33 / 01:17 |

\* Variant 0 numbers; every "New Route" variant regenerates both landform seed and course, with targets derived from route length and biome speed factors.

### Visual & audio feature list

- **Terrain:** analytic heightfield with 128–288² meshes, biome vertex-colour stratigraphy (snow line, slope-rock, shoreline, heat-tinted rock), seamlessly tiling procedural albedo + normal detail maps, baked dirt trail with ruts.
- **Sky & atmosphere:** custom GLSL sky dome (Rayleigh-style gradient, sun disc + glow, animated five-octave clouds, stars), biome-matched PMREM environment reflections, exponential fog, hemisphere + directional sun with stabilised 1K–4K cascaded-follow shadows.
- **Fluid:** one shader for alpine water, murky bog water and molten lava — reads a GPU heightfield texture of the terrain to clip to basins, fade by depth, draw animated shoreline foam, ripples, Fresnel sky reflection, sun glints and drifting lava crust. Lava adds flickering point lights and HDR bloom.
- **Scenery:** instanced eight-tier ragged pines, fuller cypresses with jittered canopy and hanging moss, saguaros, dry bushes, charred trees, layered sandstone, basalt column outcrops, grass/reed/dry tufts plus wildflowers and pebbles with GPU wind sway, natural sandstone arches, cairns, ancient cypress grove, volcanic column crown, a 360° ring of 236 tumbled boundary boulders, and a full distant mountain/volcano backdrop.
- **Course furniture:** checkpoint and finish arches with generated banners, flags, ground stripes, additive light pillars, pulsing ground rings, floating beacons and numbered badges; collectible gold supply crates with beams, rings and pickup bursts.
- **Vehicles:** fully procedural PBR models — extruded body profiles, bevels, clearcoat paint, merged detail geometry (bull bars, winches, snorkels, roof racks, LED pods, ladders, jerry cans, spare wheels, working brake/tail lamps, harnesses, number plates), chunky lugged tyres on split-spoke beadlock rims with lug nuts, brake discs and red calipers, and **live animated running gear**: solid axle beams with bolted differentials and spinning pinion yokes, independent wishbones with CV half-shafts, leaf springs, 4-links, trailing arms, telescoping coilovers and drive shafts that all follow the simulated suspension every frame. Tube frames, canvas canopies and canvas-text decals.
- **Effects:** pooled particle system for dust, mud, splash, exhaust, sparks, leaves/wood chips, rock debris, damage smoke, embers and confetti; ring-buffer tyre tracks that follow the terrain; biome ambience (rain lines, blowing sand, floating motes, embers); bloom, filmic ACES tone mapping, SMAA, subtle vignette/grade/grain.
- **Atmosphere & polish:** instanced drifting mist/haze billboards per biome, depth-of-field bokeh in camp/garage, per-biome colour grading (saturation/contrast/tint/lift), macro terrain colour variation, rain ripples on water/mud, soft contact shadow under the rig, extending sky shader (cirrus deck, horizon haze, crepuscular rays).
- **Audio (100% Web Audio, no files):** per-rig engine voicing — four oscillators, soft-clipper drive curve, throttle filter, lumpiness tremolo LFO, turbo/gear whine, sub-rumble bed and overrun pops (Scout smooth petrol six, Raptor shrill buggy with intake whine + pops, Bog Titan slow chugging turbo-diesel, Kraken loping crawler with gear whine, Apex deep burbling V8) — plus gravel/tyre slip noise, wind, biome ambience (bird phrases, desert wind, dunes gusts, swamp frogs/rain/drips, summit wind, slough frogs/bubbles/rain, volcanic rumble/crackle), evolving ambient music pads, checkpoint/cache/finish/landing/crash/horn/UI SFX, five independent volume sliders.
- **Interface:** live 3D camp showcase with orbit control, biome strip, rig carousel with driving-trait badge, objective-based goal panel, colour-coded garage drawer with paint swatches, traits & six liveries, field guide, tabbed settings, SVG speedometer with an integrity gauge (flashes on damage), live minimap with hillshade + route + beacons + player heading, gate progress pips, target arrow (on-screen + screen-edge mode), air-time & drift callouts, toasts, pause menu, animated results sheet with a condition tile, unlock banners and responsive layouts.

---

## The rigs

All rigs are sidegrades — each has a clearly different character on the road and in the garage. The numbers below are measured by the automated handling tests (`npm run test:sim`).

| Rig | Class | Drivetrain | Factory colours | Power / Speed / Grip / Suspension | Top speed | Character |
| --- | --- | --- | --- | --- | --- | --- |
| **Trail Scout X4** | Overland Pickup | 4×4 | Sunset orange / cream | 68 / 62 / 78 / 72 | ≈142 km/h | **Balanced all-rounder.** 0–100 in 5.2 s, plush and stable; climbs medium hills in low range but bogs on steep risers. Smooth petrol-six engine note. |
| **Dune Raptor** | Rear-Drive Buggy | RWD | Marigold yellow / teal | 82 / 94 / 56 / 88 | ≈178 km/h | **Drift & dune specialist.** 0–100 in 4.3 s, loose rear, long travel — spins out on climbs steeper than ~28° and is the slowest rig in mud. Shrill, raspy buggy wail with intake whine and overrun pops. |
| **Bog Titan 6×6** | Expedition Crawler | 6×6 | Forest green / gold | 94 / 30 / 92 / 78 | ≈56 km/h | **Climber & wader.** Slowest rig on any trail, yet clears 35° granite risers from rest in low range and wades 0.8 m mud at ~20 km/h (Scout ≈14, Apex ≈11, Raptor ≈8). Slow, lumpy turbo-diesel chug. |
| **Rock Kraken** | Tube-Frame Crawler | 4×4 | Turquoise / lemon | 84 / 22 / 98 / 98 | ≈51 km/h | **Rock crawler.** Very slow on straights; huge torque, 52 cm travel, 1.8× the yaw agility of the 6×6 and the fastest rig in thick mud (~21 km/h at 0.8 m). Loping thumper with gear whine. |
| **Apex Predator** | Trophy Truck | 4×4 | Crimson / white / gold rims | 98 / 98 / 84 / 94 | ≈185 km/h | **High-speed trophy truck.** Quickest rig (0–100 in 3.5 s, 185 km/h), plush 52 cm landing gear, loose tail at pace — needs a run-up on steep climbs (bogs above ~29°) and hates deep mud. Burbling V8 with overrun crackle. |

Under the paint, each rig differs in mass, centre-of-mass height, anti-roll stiffness, per-axle suspension travel/damping, torque band (`lowEnd` / `curvePower` / `crawl` bog zone / `launch` assist), throttle response, rev-limited top speed, low-range gearing, steering lock and rate, front/rear grip distribution, drivetrain shares, brake bias, wheel radii/widths, air control and engine voicing. The sim suite asserts the speed ladder, launch ladder, hill-climb ability at 31°/35° (Bog Titan and Kraken crawl up; Scout and Apex bog), mud-wading speeds, turning agility and lap-pace ladders (slow trucks never beat the quick rigs on standard trails, but win on Titan's Stair and Blackwater Slough), so the differences cannot silently regress.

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
│   ├── terrains.js  pure data + height/colour functions for the 7 biomes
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
- Per-rig torque band (`lowEnd`, `curvePower`), throttle response time constant and electronic rev limiter, so the 6×6/crawler pull hard from idle while the buggy and trophy truck trade low-end grunt for top speed;
- Tall-gearing "bog zone" (`crawl`): on steep grades — or when deep mud loads the drivetrain — the Scout, Raptor and Apex lose drive down to a floor until they get rolling again (`recoverV`), while Bog Titan and Kraken keep pulling. A short linear `launch` assist gives quick rigs their clutch-dump starts without propping them up on long climbs;
- RWD / 4×4 / 6×6 torque splits, loose or planted rear grip (`rearGrip`), low-range transfer case (Bog Titan ×2.3 torque, Kraken ×2.12, Scout ×1.15, Raptor/Apex none), deliberate hold-to-reverse logic;
- Static collision world: trees, cacti, boulders, landmark rocks/trunks and 236 boundary boulders are real cylinder colliders resolved against three or four chassis circles (positional correction + normal/tangential impulse + yaw torque); a radial backstop sits just behind the visible boulder ring so nothing can leave the map;
- Damage model: impact speed, obstacle hardness and suspension travel determine integrity loss; integrity below 48% reduces drive force; supply caches repair +18%; a wrecked rig receives a +5 s penalty and is patched to 55% at the last checkpoint;
- Surface grip/drag, depth-based fluid drag (water & mud) applied **per submerged wheel** and not scaled by vehicle mass — so torquey trucks with big tyres plough through thick mud while light, fast rigs bog — plus lava hazard, chassis scrape contacts, aerodynamic drag, gentle mid-air attitude control and optional self-righting stability assist;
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
npm test           # production build + Node simulation suite + 43-check browser E2E
npm run test:sim   # pure Node: settling, speed/launch/climb/turn differentiation, mud & hillclimb specialists,
                   # collisions, damage & wreck, boundary backstop, collider clearance, 7×4 route variants and
                   # 7×5 bot route runs with pace-ladder & truck-turf assertions
npm run test:e2e   # browser suite against dist/ using installed Chrome (set CHROME_PATH if needed)
npm run shots      # regenerate the screenshot gallery in screenshots/ (after npm run build)
npm run trailer    # re-record the gameplay trailer with live audio; needs system ffmpeg and,
                   # once, Playwright's 1.4 MB local helper: npx playwright install ffmpeg
```

What is covered:

- **Simulation (`tests/sim.mjs`)** — every rig settles on its tyres; flat-plane acceleration, braking, full-lock tilt and rollover checks; speed ladder (Kraken 51 < Bog 56 ≪ Scout 142 < Raptor 178 < Apex 185 km/h) and launch ladder (Apex 3.5 s < Raptor 4.3 s < Scout 5.2 s ≪ Bog/Kraken to 50); 36° hill-climb check (Bog Titan and Kraken climb, Dune Raptor fails) and turning-agility assertions; **terrain specialists**: 0.8 m mud wading speeds (Bog 20, Kraken 21, Scout 14, Apex 11, Raptor 8 km/h) and 31°/35° climbs (Bog 49 m / 44 m, Kraken 43 / 37 m vs Scout 7 m / 2 m and Apex 6 m / −3 m in 7 s from rest); tree and rock collisions stop the rig and cost integrity; damage → cache repair → wreck → patch-up flow; damaged-engine power loss; map-boundary backstop; collider-placement audit across all 28 terrain variants (trails and caches stay clear); 7 biomes × 4 variants pass geometric/hazard/wading/loop validation (steep routes must be ≥ 45% steep, mud routes ≥ 25% wading, starts/caches dry); a deterministic route-following bot (with low range, mud rocking and hill-charge techniques) completes every biome with every rig at fast and cautious skill settings, and the suite asserts the **pace ladder** (Bog Titan & Kraken are clearly slower than every quick rig on the five standard trails) and **truck turf** (both slow trucks beat every quick rig on Titan's Stair and Blackwater Slough).
- **End-to-end (`tests/e2e.mjs`)** — 43 checks: boot, keyboard camp navigation, 7 terrain tiles, New Route regeneration, **Titan's Stair & Blackwater Slough load checks** (steep route profile, mud fluid, dry start, gates/caches above water), **direct mud-wading physics check (no hazard reset)**, garage selection & livery locks (5 rigs, 6 liveries, 5 trait badges), **Apex Predator selectable from a fresh save**, **five distinct engine voicings + live re-voicing of the running audio graph**, all quality presets (mesh segments, shadows, bloom, SMAA, flora, particle counts), paused live world rebuild, start + audio unlock, keyboard driving, camera cycling, low range, pause/resume, recovery, rollover auto-recovery, **solid-tree collision + integrity loss, wreck patch-up (+5 s / 55%)**, 3-star finish/caches/results (unlocks Sunset livery), Next Expedition, quit-to-camp, reload persistence, 6-star Sunburst unlock, **visual pass active (showcase DOF, mist layer, wildflowers, contact shadow, biome grade) and DOF off while driving**, and zero console errors/warnings.
- Verified locally on an Apple M5 Max (macOS, Chrome headless/Metal): 59–60 fps at 1440×900 in High (35 rig × biome combinations covered by the sim; browser runs the full E2E loop) with roughly 500–720 active colliders per biome; world rebuilds in roughly 70–140 ms.

### Tuning the handling

1. Edit specs in `src/vehicles/vehicleData.js` (mass, `mountY`, suspension travel/damping/ARB, engine forces, tyre grip, axle shares).
2. Run `npm run test:sim` to compare flat metrics and bot lap times.
3. Check `npm run test:e2e` before shipping UI-facing changes.

---

## Extending TRAILFORGE

The code is organised as data-driven registries so new content slots in without touching the game loop.

### Add a vehicle

1. Add an entry to `VEHICLES` in `src/vehicles/vehicleData.js` with physics fields (`crawl` bog zone / `launch` assist optional), `axles` (each expands to left/right wheels), stats, unlock threshold, visual palette, `lights` and `hoodCam`.
   Add an engine voicing for it in `ENGINE_PROFILES` (`src/core/AudioEngine.js`) — oscillator types/multiples/gains, drive curve, filter, lumpiness LFO, whine, rumble and overrun-pop chance — otherwise it falls back to the Scout's voice.
2. Either reuse an existing body builder (`pickup`, `buggy`, `truck6`, `crawler`, `trophy`) or add a new builder in `src/vehicles/VehicleModel.js` using the `Builder` kit (boxes, rounded boxes, cylinders, tubes, helical springs, profile extrusion, tunnel geometry, decals, lamp helper) and register it in `BUILDERS`.
3. Add a livery if desired in `LIVERIES`. The garage, menu carousel, physics, HUD, results and tests pick it up automatically.

### Add a biome

1. Add an entry to `src/game/terrains.js`: pure `height(x,z,ctx)` and `col(h,slope,x,z,ctx,out)` functions, palette, sky/lighting preset, fluid config (`type: 'mud'` + `surface.waterGrip/waterDragLinear/waterDragQuad/waterDragScale` for wading terrain), decor lists, route parameters, dust/weather, soundscape. Optional route overrides: `hardSlope`/`softSlope`/`cpMaxSlope`, `preferSteep` + `steepBonus` (rewards steep routes — hillclimbs), `wade` + `wadeBonus` (lets the trail ford pools; checkpoints may sit in ankle-deep mud, start and caches stay dry).
2. Pick or add a ground detail style in `src/world/detailTextures.js` and tuning in `src/world/terrainMesh.js`; add backdrop colours, boundary-rock config and landmark kind in `src/world/decor.js` (`BACKDROP_STYLE`, `createBoundary`, `createLandmarks`); add an ambience preset in `AudioEngine.setBiome`/`_scheduleAmbience`; add a terrain glyph in `src/ui/UI.js` (`terrainGlyph`).
3. Run `npm run test:sim` — route validity across all four variants (geometry, hazards, wading limits, steep/mud route requirements) is verified automatically for every terrain in `TERRAINS`.

### Add a game mode or goal type

- Extend `Session` (`src/game/Session.js`) or add a sibling class with its own rules; pass `mode` from `Game.startRun` and add a segment button in the UI. Scoring callbacks (`onCheckpoint`, `onCache`, `onStyle`, `onFinish`) already drive HUD toasts, particles and results.
- New collectible types can reuse `RouteVisuals` caches + minimap markers.

### Roadmap ideas

- Ghost replays and asynchronous leaderboards (seed + time + rig).
- Daily/weekly seeded expeditions and biome mutators (night, storm, fog, heavy mud).
- Photo mode with free camera, depth-of-field and HUD hiding; replay export.
- Tyre pressure, gearbox/clutch simulation and deeper mud (ruts that fill with water).
- More biome archetypes (coastal dunes, autumn forest, salt flats), more rigs (with their own engine profiles) and a livery editor.
- Controller remapping, full touch-only UI flow, localization, PWA install/offline packaging.
- Optional Tauri/Electron desktop build for native fullscreen distribution.

### Known limitations

- This is a game-feel-first simulator: traction/stability assists are on by default and on-foot/character physics is out of scope. Trees, cacti, boulders, landmarks and the boundary ring collide with the car; small pebbles, grass/reed tufts, gate posts and the sandstone arch crown remain non-colliding scenery.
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
