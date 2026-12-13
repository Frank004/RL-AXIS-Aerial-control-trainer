# Reverse-Engineering Study: `LethIceRings.udk`

> Note (2026-12-13): `data/` is a local research folder. It is git-ignored, excluded from deployments by `.vercelignore` and not present in a fresh clone, so the paths below only resolve on the machine where the study was done. Section 4 describes the first Rings implementation (one glacier course); the mode has since grown to four worlds (`RINGS_MAPS` in `src/core/rings/constants.ts`).

Analysis of Lethamyr's **Ice Rings** workshop map (`data/LethIceRings.udk`) performed to extract its level architecture, trigger geometry, and Kismet state-machine logic for AXIS's browser Rings mode.

## 1. Tooling & Methodology

- **REA (`open_binary`) check**: Calling REA `open_binary` on `data/LethIceRings.udk` returned `file_format_rejected` (`unsupported binary format`), because REA natively targets executables/archives (ELF, PE, Mach-O, ZIP/APK/IPA, ASAR, JS, SQLite, WASM, etc.) rather than Unreal Engine 3 UPK/UDK serialized object packages.
- **Deterministic UDK Binary Parsing**: Inspected the file header and full object tables directly using a UE3 v868 package reader:
  - Magic: `0x9E2A83C1` (UE3 package signature)
  - FileVersion: `868`, LicenseeVersion: `0`, EngineVersion: `12791`, CookerVersion: `0`
  - PackageFlags: `0x00020001`, CompressionFlags: `0x00000000` (uncompressed — every Name, Import, Export, Actor property, Model bound, and Kismet Sequence object is readable directly)
  - Tables: **480 Names**, **111 Imports**, **16,968 Exports** (header size `1,579,763` bytes).

## 2. World Inventory (Observed)

| Export Class | Count | Role in Map |
|---|---:|---|
| `StaticMeshActor` / `StaticMeshComponent` | 4,675 | Rings, icebergs, launch pads, ocean tiles, snowmen, mode signs |
| `TriggerVolume` / `SeqEvent_Touch` | 775 | 712 death triggers + 20 level gates + 30 snowmen + 4 mode/finish + 6 secret combo + 3 misc |
| `Sequence` | 25 | `Main_Sequence`, `LevelReset`, `SpawnLevel_1..20`, `Resets`, `Timer`, `Triggers` |
| `PathNode` | 22 | Launch/checkpoint spawn transforms (`PathNode_0..25`) + victory/secret destination |
| `PlayerStart_TA` | 1 | Initial lobby spawn `(1095.9, 1590.2, 515.5)` |
| `SeqAct_AddGameBall_TA` | 82 | Destroys & respawns the Rocket League ball at the *next* level's platform as a Ball-Cam beacon |
| `SeqAct_DrawText` | 68 | HUD notifications: level names, timer (`Time: MM:SS`), mode descriptions, completion banner |

### Static Meshes & Ring Dimensions

- **`ringobjnew`** (1,190 actors) & **`ringr`** (259 actors, ring + downward support pillar):
  - Base mesh bounding extent: `Radius = 740.3 UU`, thickness `136.6 UU` (pivot offset `+1929.9 UU` along local Z).
  - Scaled into 5 distinct difficulty tiers via `DrawScale3D`:
    - `1.00×` → `740 UU` (~6.1× Octane length)
    - `0.70×` → `518 UU` (~4.3× Octane length)
    - `0.52×` → `385 UU` (~3.2× Octane length — most common, 868 actors)
    - `0.39×` → `289 UU` (~2.4× Octane length)
    - `0.31×` → `230 UU` (~1.9× Octane length — *Tight Squeeze* / *Are The Rings Getting Smaller?*)
- **`BattleArena_Plane` (+ `_001..003`)**: 22 launch/checkpoint platforms (Lobby + 20 levels + Finish).
- **`mesh_Plane_onesided`**: 1,054 ocean surface tiles at `Z = 180 UU`.
- **`Iceberg_1..5` & `FragmentIce_ice_frag_*`**: Environmental obstacles & alpine horizon.
- **`Normal`, `hardmode`, `impossiblemode`**: 3D lobby mode selector pads.
- **`snwmnnn_*`**: 30 snowmen statues (29 collectible triggers `s1..s29` tracked via `SnowCount`).

## 3. Core Gameplay Logic (Extracted from Kismet)

### A. How Ring Pass vs. Miss Detection Actually Works (`Triggers` Sub-Sequence)
Rather than scoring individual ring passes, `LethIceRings.udk` uses an **inverse hollow-wall kill architecture**:
- The `Triggers` sequence connects **712 `TriggerVolume` touch events** directly to `SeqAct_FinishSequence_1`:
  1. **1 Giant Ocean Floor Kill Volume** (`ModelBounds R ≈ 83,000 UU`) spanning the entire water surface (`Z ≈ 180`).
  2. **711 Hollow Ring-Wall Volumes** (`R = 3,300..10,600 UU`, scaled proportionally to each ring's `DrawScale3D`), placed at each ring's center. Each volume is a large invisible wall with a **ring-sized hole** cut out of its center.
- **Result**: Flying *through* a ring passes cleanly through the cutout hole without touching the volume. Flying *around*, *over*, *under*, or clipping the rim touches the wall volume and immediately triggers a reset!

### B. Death & Difficulty State Machine (`Resets` + `Main_Sequence`)
When `Triggers` fires while `Timing == true`:
1. Runs `Resets`:
   - **`NormalMode`** (default): Keeps `Level` unchanged. Respawns on the current level's platform.
   - **`hardmode`**: If `Level > 1`, decrements `Level = Level - 1` (penalizes 1 level per death).
   - **`impossiblemode`**: Sets `Level = 1` (resets the entire run on any death).
2. Checks `ResetDelay` debounce boolean:
   - If `false`: sets `ResetDelay = true`, increments `Deaths += 1`, starts a `SeqAct_Delay` cooldown to clear `ResetDelay = false`, and triggers `LevelReset`.

### C. Respawn & Ball-Cam Beacon Trick (`LevelReset` + `SpawnLevel_1..20`)
`LevelReset` switches on `Level` (`1..20`) and invokes `SpawnLevel_k(PlayerSpawn, BallSpawn)`:
1. Destroys any existing ball (`SeqAct_AddGameBall_TA` DestroyAll + `SeqAct_Destroy`).
2. Teleports the player car to `PlayerSpawn` (`PathNode` of Level `k`).
3. Spawns a fresh game ball at `BallSpawn` (`PathNode` of Level `k + 1`!) so players using **Ball Cam** have an automatic directional pointer toward the end of the level.

### D. Progression & Timer (`Main_Sequence` + `Timer`)
- **Ring 1 (`TriggerVolume_591`)**: Starts `Timing = true`, activates the `Timer` loop (`1.0 s` delay → `Seconds++`, rolls over at `60` to `Minutes++`, renders `Time: M:SS`), sets `Level = 1`, displays `"Humble Beginnings"`, and spawns the Level 2 beacon ball.
- **Checkpoints 2..20**: Each level end-gate verifies `Timing == true && Level == k - 1` before setting `Level = k`, displaying the level title, and relocating the beacon ball.
- **Finish (`TriggerVolume_1` at `PathNode_1`)**: Stops timing and draws `"Congratulations! You finished [Normal/Hard/Impossible] Mode in: MM:SS"`.

### E. All 20 Levels (Observed Order & Span)

| # | Level Title | Straight Span (UU) | Elevation ΔZ (UU) |
|---:|---|---:|---:|
| 1 | Humble Beginnings | 17,288 | +663 |
| 2 | Rising Up | 16,462 | +3,221 |
| 3 | Through the Hoop | 18,077 | -1,573 |
| 4 | Spiral | 11,441 | 0 |
| 5 | Bigger Hoop | 21,276 | -400 |
| 6 | Zig Zag | 21,953 | +3,171 |
| 7 | Climbing Mount Kronovi | 19,075 | +6,143 |
| 8 | Deep Dive | 29,400 | -4,900 |
| 9 | Rocky Road | 23,326 | -1,832 |
| 10 | Ice Horns | 28,869 | -2,104 |
| 11 | Slow and Steady | 21,653 | +3,454 |
| 12 | Fairy's Peak | 22,345 | +196 |
| 13 | Risky Maneuvers | 20,640 | -3,708 |
| 14 | Tight Squeeze | 21,625 | 0 |
| 15 | Spike Rush | 31,665 | 0 |
| 16 | Are The Rings Getting Smaller? | 39,498 | +4,260 |
| 17 | Lethamyr's Ledge | 19,601 | -809 |
| 18 | You're Almost There! | 34,447 | -2,099 |
| 19 | The Final Stretch | 29,448 | 0 |
| 20 | The Big Climb | 27,921 | +10,970 |

## 4. Translation to AXIS Browser Architecture

To keep the browser version lightweight, deterministic, legally clean (100% original geometry/courses inspired by the extracted mechanics), and decoupled from the parallel `feat/boost` branch:

- **`src/core/rings/constants.ts`**: Scales Rocket League units into AXIS world units (`RL_SCALE = 4.26 / 120.507`), using RocketSim's gravity (`650 UU/s²`), boost acceleration (`991.666 UU/s²`), max speed (`2300 UU/s`), and Lethamyr's 5 ring scale tiers (`1.0×` down to `0.31×`).
- **`src/core/rings/flight.ts`**: Injectable `FlightModel` interface (`RocketFlightModel` default) reusing `stepRotation` from `src/core/physics.ts` plus RocketSim ground driving on platforms (`gas`, `brake`, steering, lateral grip), 1st Jump (`291.667 UU/s` + `0.20s` hold boost), 2nd Jump / Double Jump (`1.25s` window), Directional Flip / Dodge (`500 UU/s` impulse + vertical fall cancel + 360° flip + ledge unlimited flip reset), and aerial boost/gravity. When `feat/boost` merges, its boost service can be injected directly without touching Rings gameplay logic.
- **`src/app/store.ts` & `src/app/controller.ts`**: Full controller + keyboard remapping for `gas`, `brake`, `jump`, `boost`, plus `dodgeDeadzone` inside **Settings › Controls**.
- **`src/core/rings/collision.ts`**: Implements exact plane-crossing hollow-wall detection (`r <= innerRadius` passes; `innerRadius < r <= missWallRadius` resets), ocean kill-floor (`y <= 0`), and ice-spire obstacle checks.
- **`src/core/rings/course.ts`**: Original 20-level procedural glacier course mirroring the 20-stage progression, elevation arcs, ring shrink curve, and launch-to-beacon layout.
- **`src/core/rings/sim.ts`**: Deterministic 120 Hz state machine implementing `Normal` / `Hard` / `Impossible` reset rules, `ResetDelay` debounce, timer, deaths counter, level jumping, and event emission.
- **`src/app/rings/rings-scene.ts`**: Three.js glacier renderer with instanced icebergs, frosted glowing rings, next-ring flight guide arc, goal beacon orb (Chase Cam + Beacon/Ball Cam), and boost flame trail.
