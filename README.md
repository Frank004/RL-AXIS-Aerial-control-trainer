# AXIS — Aerial control trainer

A browser exercise for aerial car control. Your car floats at a fixed point, a ghost car
flies in showing the orientation to match, and a stick guide shows which way to push and
which roll button to hold from your current pose and spin. Rotation only: no
driving or jump. An optional, experimental boost turns the car faster (see below).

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

### Boost (experimental)

Settings › Gameplay › Boost, off by default. In Rocket League, and in RocketSim, boost is a
forward push only: `Car::_UpdateBoost` applies a force along the nose and the air-control
torque never reads it, so boosting does not change how fast the car turns. This trainer
never moves the car, so its boost is our own experiment: while the boost fires, the air
torque and the 5.5 rad/s cap are both scaled by `BOOST_ROTATION_GAIN` (1.25) in
`src/core/physics.ts`. The meter itself is the RocketSim one: 100 units, 100/3 per second,
0.1 s minimum burn, full at the start of every pose; free practice recharges it
(10 per second after 0.25 s). The guide plans with the boost the player is holding; the
review shows the boosted attempt as recorded, while its correction branch is planned without
boost. A run played with boost on is logged but never sets a record or enters a top-score
board. When the boost ends, the cap drops back to 5.5 rad/s on the next tick, so a spin
faster than that is clipped at once: a feel choice to revisit. With the option off every result is bit-identical to before.
- A round passes from a 90% match, on every difficulty: 18° of total orientation error,
  the safe zone. Shown percentages round down, so a miss never reads 90%. The see-through box around your car shows
  it; the box is a visual aid and the angle is the rule.
- Easy rounds use 40° to 70° on one axis (the plan said 15° to 45°), so holding still
  never lands inside the safe zone.
- The safe zone box is hidden by default and can be switched on in Settings. The car gets a green outline live in every guide
  mode as soon as the car is inside the tolerance.
- Endless run: poses keep coming with no stop between them. Each one is judged at contact
  (green or red) and the next starts from wherever the car is, spin included. The run
  starts at the chosen difficulty, steps up every 12 poses until hard, and ends on the
  third miss with a summary and a top-10 score board (one board per guide mode, kept in
  the browser). Runs with no points are not listed.
- Ball touches: an endless run where a ball comes down with every ghost. The ghost shows
  the pose that meets the ball with the nose (easy), the nose or roof (medium), or any of
  six touches (hard): nose, roof, back, reset (all four wheels, as in a flip reset), front
  wheels, back wheels. The tyres a wheel touch uses light up, and the HUD and
  a label above the ball name the part (amber, green once the touch is good).
  Touches are judged on Rocket League's Octane hitbox, to scale with the ball and with the
  car turning about the same point as in the game (sizes from RocketSim). Both cars share
  it, and Settings can draw it around yours (off by default): the ball may meet the part
  anywhere on its face of the box, and the level's tolerance comes on top. With the ghost
  on, the rest of the orientation counts too, except for wheel touches, which count with
  the car crooked.
  On a hit the ball is knocked away along the contact line; on a miss it drops away in
  red. It has its own top-10 board per guide mode.
- Settings is split into three tabs, as in Rocket League: Gameplay (difficulty, timer
  with seconds per pose from 2 to 6 or each difficulty's own time, tries, guide mode,
  round pacing), Controls (controller, air rolls, bindings, diagnostics) and Interface
  (language, guide position, overlays, reduced motion). Difficulty and timer are set
  there once, for every mode.
- Ball touches opens on a setup screen with one choice, ghost car on or off, and shows
  the difficulty and timer in use. With the ghost off only the
  ball comes in, with the contact zone painted on it (amber, green once the part is lined up),
  and the pass rule is the angle between that part and the ball, so any roll
  about the contact line counts. Those runs go on a separate board.
- Difficulty is shared by every mode: endless and ball-touch runs start at the chosen
  level and step up from there every 12 poses, and free practice uses that level's safe
  zone.
- The arrival ring is hidden; it appears only at contact on a hit, as a green burst (a
  plain green flash with reduced motion).
- The ghost's nose arrow is always red so the front of the car is never in doubt.
- Settings has "Air rolls you use" (Air Roll Left, Air Roll Right, Air Roll with the
  stick, any combination). Hints only suggest those, and arcade rounds are checked as
  reachable with only those.

## Status

See `docs/CALIBRATION.md` for what has and has not been verified. Treat the response as
approximate until it is calibrated against the game with a real controller.

## Credits

See `THIRD_PARTY_NOTICES.md`. Independent training tool, not affiliated with or endorsed
by any game publisher.
