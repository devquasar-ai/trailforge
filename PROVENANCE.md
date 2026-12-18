# Autonomous build provenance

**TRAILFORGE was autonomously made by `DeepSeek-V4.1-Flash-1214` on 4× DGX Spark, ring-connected using the TP4 ring recipe:**

> https://github.com/devquasar-ai/spark-vllm-recipes/blob/main/recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml

| Field | Value |
| --- | --- |
| Model | DeepSeek-V4.1-Flash-1214 |
| Hardware / topology | 4× DGX Spark, ring-connected (TP4 ring) |
| Serving recipe | [`deepseek-v4.1-flash-1214-tp4-ring.yaml`](https://github.com/devquasar-ai/spark-vllm-recipes/blob/main/recipes/4x-spark-cluster/deepseek-v4.1-flash-1214-tp4-ring.yaml) |
| Autonomy | Fully autonomous build from one human prompt; no human edits during implementation |
| Autonomous work time | **2:55:12** (hh:mm:ss) |
| Agent turns | **229** assistant turns during the autonomous build |
| Tool calls | **228** (160 shell commands + 68 file reads) |
| Human prompts | 1 initial build prompt, followed by a 2nd prompt requesting publication |
| Build date | 2026-12-17 (UTC session log: 04:19:25 – 07:14:52) |
| Repository | https://github.com/devquasar-ai/trailforge |

## Initial prompt

The single prompt that started the autonomous build, verbatim (including original spelling):

```text
build the best possible 3d offroad simulator game. Have high qulity graphics,  adjustable settings , at lkeast 4 cars and 5 generated terrains. Add some goals to it's fun to play. Think about extensions. Choose any technology you can do this with that is free opensource and safe. Make sure you not break my mac. If you need anything to get installed let me know now than you'll be on your own
```

## How the numbers were measured

- **Turns (229):** unique assistant API response IDs in this session's transcript during the autonomous build (before the publication request), counted from the local agent session transcript.
- **Tool calls (228):** tool-use blocks in those same records — 160 shell (`Bash`) calls and 68 file `Read` calls.
- **Autonomous work time (2:55:12 hh:mm:ss):** wall-clock duration of the autonomous build, as recorded by the session operator. The raw transcript timestamps span 2:55:27 from first prompt to final build report.
- **Session messages:** 2 human text prompts total (the initial prompt above and the subsequent request to publish).

## What was built autonomously

All source code, procedural 3D models, shaders, terrain generators, physics tuning, UI, sounds, tests, screenshots and the gameplay trailer in this repository were created during that autonomous session. The only human actions were the initial prompt, the follow-up publication request (with the attribution text and the 2:55:12 duration), and approval to push to GitHub.

**Post-release note (v1.1):** after the initial public release, the owner requested local-only improvement passes: solid tree/rock collisions, a natural map boundary, vehicle damage/integrity, brighter liveries, clearly distinct rig behaviour (the 6×6 must be slow but the strongest climber — not the fastest rig), making Apex Predator selectable, a distinct engine sound per rig, and levels where the slow trucks thrive (a steep hillclimb, Titan's Stair, and a mud pit, Blackwater Slough — bringing the game to 7 biomes and 21 ★). Those follow-up edits are recorded in [`CHANGELOG.md`](CHANGELOG.md) and are separate from the autonomous build statistics above. The untouched v1.0.0 single-prompt build is preserved on the **`original`** branch (identical to `main`, commit `9a9849b`); the v1.1 update lives on the **`v1.1-rigs-sounds-territory`** branch, the v1.2 visual pass on the **`v1.2-visuals`** branch, and the v1.3 detailed vehicle models on the **`v1.3-car-models`** branch.

See [`README.md`](README.md) for the game itself and [`media/trailforge-gameplay.mp4`](media/trailforge-gameplay.mp4) for the recorded gameplay trailer with live in-game sound.
