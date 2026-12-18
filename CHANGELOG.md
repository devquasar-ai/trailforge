# Changelog

## v1.3.0 — detailed vehicle models & axles (branch `v1.3-car-models`)

Model-only pass on top of v1.2: no physics, balance or terrain changes.

### Added
- **Live animated suspension & driveline** (`buildSuspension` in `VehicleModel.js`, updated every frame from the physics wheels inside `syncVehicleModel`):
  - solid axle beams (tube, hub flanges, link brackets) with bolted differential pumpkins, pinion snouts and spinning pinion yokes — axle groups translate and roll with left/right wheel travel;
  - independent front ends: upper/lower wishbones, tie rods, CV half-shafts, centre differential housing, telescoping coilovers with helical springs;
  - leaf-spring packs + shocks (Scout rear, Bog Titan front/mid/rear), trailing arms + upper links + coilovers (Raptor & Apex rear), 4-links + coilovers (Kraken), and drive shafts (incl. 6×6 through-drive shaft between middle and rear diffs);
  - removed the old static placeholder springs/arms from the Raptor and Kraken builders.
- **Wheel detail**: split spokes with cross braces, outer rim lip ring, 12 beadlock bolts per side, 6 lug nuts per hub, brake discs and red brake calipers.
- **Body detail**: door seams, fuel fillers, wipers, hood pins, grille badges, bed tie-downs, tailgate handles/hinges, wheel-arch liners, rock lights, seat harnesses, louvers/vents, rear ladders, traction boards, canopy windows & straps, hull hatches, mud flaps, tow hooks, chase/rear LED bars, and underbody fuel tanks, gearboxes and transfer cases on the five rigs.
- **Canvas-rendered number plates** (TF-04, DUNE-7, BOG-6X, KRAKN, APEX-1) on every rig; Bog Titan spare wheel moved off-centre to show the rear diff.

### Changed
- README/CHANGELOG/PROVENANCE and the screenshot gallery refreshed for the new models.

## v1.2.0 — visual pass (branch `v1.2-visuals`)

Polish pass on top of v1.1, focused purely on visuals (no gameplay/physics changes; sim balance untouched).

### Added
- **Showcase depth-of-field** via three's `BokehPass`: enabled only in camp/garage when post-processing is on, auto-focused on the rig; automatically off while driving.
- **Mist / haze layer** (`src/world/Mist.js`): one instanced draw call of drifting, camera-facing soft billboards per biome (thick bog mist in Mirefen, dusk haze in Slough, dawn wisps in Pine, spindrift on Stair, dust haze in Canyon & Dune, volcanic haze in Cinder). Configurable per biome via `def.mist`.
- **Wildflowers & pebbles**: second ground-cover scatter (`def.decor.ground2`, new `flower` and `pebble` geometries) — wildflowers on Pine/Stair/Mire/Slough, pebbles on Canyon/Dune/Cinder.
- **Rain ripple rings** on water/mud surfaces in rainy biomes (new `uRain` uniform in the fluid shader).
- **Contact shadow** under the rig: procedural soft AO blob aligned to the terrain normal/yaw, fades with air height, sits on the water surface in pools.
- **Per-biome colour grade** (`def.sky.grade`: saturation, contrast, tint, lift) applied in the grade pass.
- **E2E checks** for the visual pass (mist count, DOF on in camp / off in gameplay, wildflowers, contact shadow, grade) — now 43 browser checks.

### Changed
- **Pine trees**: eight staggered bough tiers with ragged jammed skirt vertices (replacing six clean cones).
- **Cypress trees**: fuller six-lobe jittered canopy plus extra moss strands.
- **Sky shader**: high cirrus layer, horizon haze band, faint crepuscular rays around the sun.
- **Terrain material**: macro brightness/hue variation breaks up detail-map tiling.
- README/CHANGELOG/docs and the screenshot gallery refreshed for the new look.

## v1.1.0 — update branch `v1.1-rigs-sounds-territory`

Follow-up improvements requested by the owner (with feedback from a friend): more colourful rigs whose handling you can actually feel; solid trees/rocks and a natural map boundary; vehicle damage the player must preserve; the 6×6 must be slow but the strongest climber; everyone selectable (Apex Predator too); a distinct engine sound per rig; and levels where the slow trucks thrive — a steep hillclimb and a mud pit.

### Added
- **Two new truck-favouring biomes (7 total, 21 ★):**
  - **Titan's Stair — Granite Escarpment** (#06, Hard): an up-and-down granite staircase terrain with 31–39° risers between benches, snow-capped tops, alpine pines and cairn. New route options (`hardSlope`/`softSlope`/`preferSteep`/`steepBonus`) generate 65%+ steep routes (p90 ≈ 0.65 slope). Bog Titan and Rock Kraken win; Scout and Raptor lose 50%+ time.
  - **Blackwater Slough — Sunken Bottoms** (#07, Expert): a flooded mud pit with broad ~1 m deep pools of black gumbo, cypress grove, reeds and amber-dusk drizzle. New wading route options (`wade`/`wadeBonus`) let 40%+ of each route ford mud while starts, caches and checkpoints stay on dry/ankle-deep ground. Fast rigs bog, trucks plough through.
- **Mud physics rework:** fluid drag is now applied per submerged wheel (`waterDragScale`) instead of scaling with vehicle mass, so heavy torquey rigs with big tyres are no longer penalised for their weight. Mirefen keeps its previous drag behaviour.
- **Tall-gearing "bog zone" (`crawl`) and `launch` assist:** Scout, Raptor and Apex lose drive on steep grades (and, for Apex, in deep mud) down to a floor until they get rolling again, while Bog Titan and Kraken keep pulling. A short linear launch bonus keeps the quick rigs' standing starts snappy without propping them up on climbs.
- **Five distinct procedural engine voices** (`ENGINE_PROFILES` in `AudioEngine.js`, `setVehicle(id)`): four-oscillator stacks with per-rig drive curves, throttle filters, lumpiness LFO, turbo/gear whine, sub-rumble bed and overrun pops — Scout smooth petrol six, Raptor shrill buggy with pops, Bog Titan slow chugging turbo-diesel, Kraken loping crawler with gear whine, Apex deep burbling V8. Live re-voicing when switching rigs; new `summit` and `slough` ambience beds (wind, frogs, drips, mud bubbles, rain).
- **Real static collisions** for tree trunks, cacti, sizeable boulders, landmark rocks/cypress trunks and the boundary boulders (chassis-circle colliders with positional correction, impulse, friction and yaw response).
- **Natural arena boundary**: 236 instanced biome-coloured boulders ringing the foot of the mountain rim, backed by a radial physics guard so the rig cannot leave the map.
- **Vehicle integrity (0–100%)**: impacts and hard landings cause damage; below 48% power drops and engine smoke appears; at 0% the rig is wrecked, patched to 55% at the last checkpoint with a +5 s penalty. Supply caches repair +18%.
- **Integrity HUD** above the speedometer (flashes on damage, amber below 55%, red below 25%, pulses when wrecked), damage/leaf/rock debris particles, crash audio and camera shake, condition tile on the results sheet, integrity style bonus.
- **Three new liveries** and a reworked livery ladder: Sunset (2 ★), Sunburst (4 ★), Lagoon (7 ★), Midnight (9 ★), Signal (13 ★).
- **Rig trait badges**, factory paint swatches, coloured garage strips and tinted stat bars; bright new factory palettes for all five rigs; 7-tile terrain strip with new stair and slough glyphs.
- **New tests**: speed/launch ladders, 36° hill-climb check, 31°/35° steep-climb specialists, 0.8 m mud-wading speeds, turning agility, tree/rock collisions, damage → repair → wreck flow, damaged-engine power loss, boundary backstop, collider clearance audit, wading/steep route validation, bot runs with low-range, mud-rocking and hill-charge techniques, **pace-ladder** and **truck-turf** lap-time assertions; E2E now has 41 checks including stair/slough loading, direct mud-wading physics, five engine voicings and live re-voicing.

### Changed
- **Apex Predator is selectable from a fresh save** (`unlockStars: 0`); all five rigs are free, stars unlock liveries only.
- **Bog Titan 6×6**: capped at **~56 km/h** (was 86), faster torque response in low range (`lowTorque 2.3`, `lowVmax 0.72`), 0–50 km/h in 3.0 s and 0–100 is impossible; climbs 35° from rest in ~44 m/7 s while Scout manages ~2 m and Apex rolls back; wades 0.8 m mud at ~20 km/h. Now clearly the slowest rig in lap pace on standard trails yet the strongest climber.
- **Rock Kraken**: capped at **~51 km/h** (was 72), re-geared (`lowTorque 2.12`, `lowVmax 0.78`) so it no longer wheelies over on extreme slopes; second-best climber and fastest rig in thick mud (~21 km/h at 0.8 m).
- **Dune Raptor**: ~178 km/h, 0–100 in 4.3 s; RWD keeps it the drift/dune specialist, weak on climbs above ~28° and in mud (~8 km/h at 0.8 m). No real low range.
- **Trail Scout X4**: ~142 km/h, 0–100 in 5.2 s; mild low range (`lowTorque 1.15`, `lowVmax 0.72`); climbs medium hills but bogs on steep risers and in mud (~14 km/h at 0.8 m).
- **Apex Predator**: ~185 km/h, 0–100 in 3.5 s, quickest rig; tall race gearing means it bogs above ~29° slopes without a run-up, and deep mud drops it to ~11 km/h.
- Collider placement margins were increased (trail lines and supply caches stay ≥ 1.6 m / ≥ 4.3 m clear) and slough/summit terrain added to decor, backdrop, detail textures, terrain mesh tuning and audio.
- Field guide, menu copy, README, screenshot gallery and package metadata updated.

## v1.0.0 — initial public release

- First autonomous build: 5 biomes, 5 rigs, 3-star expeditions, free roam, procedural visuals/audio, settings, guide, tests, screenshots and gameplay trailer with live audio.
