# AXIS — Aerial control trainer

A browser exercise for aerial car control. Your car floats at a fixed point, a ghost car
flies in showing the orientation to match, and a stick guide shows which way to push and
which roll button to hold from your current pose and spin. Rotation only: no
driving or jump. An optional boost button behaves as in the game: it never changes the rotation.

Made by **XL Studio**. English by default; switch to Spanish in Settings.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # deterministic core tests
npm run build      # static site in dist/
npm run preview    # serve the build
npm run cars       # re-bake public/models/*.glb from src/app/cars.ts
```

Needs Node 22.18 or newer (the car bake script runs TypeScript directly).

## Deploy

Static site. On Vercel: import the repo, framework preset **Vite**, build `npm run build`,
output `dist` (already set in `vercel.json`).

## Controls

| Input | Xbox | PS4 / PS5 | Keyboard |
|---|---|---|---|
| Pitch / yaw | Left stick | Left stick | Arrows or WASD |
| Air Roll Left | X | □ | Q |
| Air Roll Right | B | ○ | E |
| Air Roll (stick X becomes roll) | LB | L1 | Shift |
| Boost (only with the Boost option on) | RT | R2 | Space |
| Hint (Brief help mode) | Y | △ | H |
| Pause | Menu | Options | Esc |

Everything can be reassigned in Settings, including triggers and the
right stick. Controllers are recognised through the Gamepad API by their id; unknown pads
work with generic button names. Menus can be driven with the D-pad or stick, A / ✕ and B / ○.

## On a phone

The layout follows the orientation. Held upright, the menu and the practice options stack at
the top, the stick guide is a low bar along the bottom and the result comes up as a sheet from
the bottom, with the car in between. Held sideways, the guide is a column on one side (the
side chosen in Settings; "Bottom" counts as right), the result is a column on the other, the
menu lists its options in two columns and the review keeps both views side by side. Long
menus scroll with the title and Back pinned. Touch targets are at least 40 px, the menu
hints are hidden until a controller is found, and the Hint button of Brief help mode stays in the guide. Play still needs
a controller: pair one over Bluetooth, and the menu says so until one is found.

## How it is built

```
src/core/     deterministic, no rendering imports
  physics.ts    air rotation step (ported from RocketSim), 120 Hz
  input.ts      deadzone, sensitivity, inversion, roll precedence
  guide.ts      beam search over controller actions, uses the same step function
  rounds.ts     seeded round generation, validated against the simulator
  roundsim.ts   clocked round and per-tick recording
  scoring.ts    match %, thresholds, points, streak bonus
src/app/      Three.js scene, UI, controller, storage, i18n
tests/        vitest suite for the core
docs/         asset inventory, calibration report
```

- The player car, the guide, the demo and the review correction all call one function,
  `stepRotation`.
- Contact is decided by the tick count, so the same inputs score the same at any frame rate.
- A session is reproducible from seed, level and generator version. All three are stored
  with each result.

### Simulator decisions to know about

- Deadzone is per axis with the live range rescaled. Sensitivity multiplies and clamps.
- Pushing the stick up tips the nose down unless Invert pitch is on.
- Both directional rolls held cancel out. A directional roll owns roll and leaves yaw on
  the stick, even if the Air Roll modifier is also held.

### Boost

Settings › Gameplay › Boost, off by default. It is the Rocket League boost as far as rotation
goes: in the game, and in RocketSim, `Car::_UpdateBoost` applies a forward force along the nose
and the air-control torque never reads it, so boosting does not change how fast the car turns.
This trainer never moves the car, so holding boost changes nothing in the simulation; the
button is there so you train the same hands as in a real aerial. Boost is infinite (the
unlimited-boost mutator), with RocketSim's 0.1 s minimum burn once started. A flame shows it on
the car, the HUD marks it, the recording keeps it for the review, and since the physics is the
same, records and top scores count as always.

## Status

See `docs/CALIBRATION.md` for what has and has not been verified. Treat the response as
approximate until it is calibrated against the game with a real controller.

## Credits

See `THIRD_PARTY_NOTICES.md`. Independent training tool, not affiliated with or endorsed
by any game publisher.
