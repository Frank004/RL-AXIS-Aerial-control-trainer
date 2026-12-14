# AXIS — Aerial control trainer

Version 0.4.0.

A browser exercise for aerial car control. Your car floats at a fixed point, a ghost car
flies in showing the orientation to match, and a stick guide shows which way to push and
which roll button to hold from your current pose and spin. The main exercise is rotation only:
the car never moves. The boost button behaves as in the game: it never changes the rotation.

Besides the ten-round match there are an endless run, ball touches (meet an incoming ball with
the named part of the car), free practice with a pose library and a review of each attempt, and
Rings, the one mode with driving, jump and flight: six worlds of 20 levels each, level by level or joined into one Endless run with a checkpoint on every pad.

Made by **XL Studio**. English by default; switch to Spanish in Settings.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check, then static site in dist/
npm run preview    # serve the build
npm run cars       # re-bake public/models/*.glb from src/app/cars.ts
```

## Requirements

- **Node 22, from 22.18 up** (`engines.node` is `^22.18.0`; other major versions are outside the
  range). `.nvmrc` pins 22.23.5, the version CI uses. The scripts run TypeScript directly with
  `node`, which needs no flags from 22.18.
- **A browser with WebGL 2.** The Gamepad API is needed to play with a controller, and
  `localStorage` to keep settings and records; without storage the game still runs and says once
  that nothing will be saved.
- The automated browser suite runs on Playwright's Chromium, Firefox and WebKit builds on a
  desktop viewport. Safari itself, Windows, phones and physical controllers have only been
  checked by hand or not at all; see [Known limits](#known-limits).

## Verify

```bash
npm run typecheck          # tsc on src + tests, and on scripts, config files and tests/e2e
npm run lint               # oxlint, warnings fail
npm test                   # Vitest: simulation and logic in Node, tests/dom in happy-dom
npm run build              # tsc --noEmit, then vite build
npm run audit              # npm audit; fails on high or critical, and on a network error
npx playwright install     # once, before the three commands below
npm run test:e2e           # Playwright on Chromium, Firefox and WebKit against the built site
npm run test:e2e:headers   # the same build served with the headers of vercel.json
npm run perf               # load, frame and map-cycling measurements (Chromium, about six minutes)
```

`test:e2e`, `test:e2e:headers` and `perf` each rebuild the site, so run them one at a time. What
each check covers, and what CI does with it, is in `docs/CI.md`; `CONTRIBUTING.md` says which
ones a change must pass.

## Deploy

Static site. On Vercel: import the repo, framework preset **Vite**, build `npm run build`,
output `dist` (already set in `vercel.json`).

`vercel.json` also declares the response headers: a Content-Security-Policy limited to the site's
own origin, no framing, `nosniff`, no referrer and a Permissions-Policy that only keeps the
gamepad. They have been checked against a local server that applies the same file, not yet on a
real Vercel deployment; the steps for that check are in `docs/SECURITY_HEADERS.md`.

`.vercelignore` lists what the build does not need, so that it is left out of an upload: tests,
docs, scripts and the local research folder `data/`, which is never committed. Its effect has
not been checked on a real deployment. Either way the build output only contains `index.html`,
the bundled assets and the contents of `public/`.

## Controls

Defaults. These nine actions can be reassigned in Settings › Controls, on the controller
(buttons, triggers or any axis that is not the steering stick) and on the keyboard.

| Action | Xbox | PS4 / PS5 | Keyboard |
|---|---|---|---|
| Air Roll Left | X | □ | Q |
| Air Roll Right | B | ○ | E |
| Air Roll (stick X becomes roll) | LB | L1 | Shift |
| Boost | RB | R1 | F |
| Gas / Throttle (Rings) | RT | R2 | W |
| Brake / Reverse (Rings) | LT | L2 | S |
| Jump / Flip (Rings) | A | ✕ | Space |
| Hint (Brief help mode) | Y | △ | H |
| Pause | Menu | Options | Esc |

Not reassignable:

| Input | Xbox | PS4 / PS5 | Keyboard |
|---|---|---|---|
| Pitch / yaw | Left stick (the right stick can be chosen in Settings) | same | Arrows or WASD |
| Rings: reset the level | View | Share / Create | R |
| Rings: switch camera | Y | △ | C |
| Rings: boost | — | — | Left click on the 3D view |
| Menus: move | D-pad or stick | D-pad or stick | Arrows |
| Menus: next option | Y | △ | T |
| Menus: confirm | A | ✕ | X |
| Menus: back | B | ○ | the Pause key (Esc) |

Things to know about the defaults:

- W and S are both the default Gas and Brake keys and, always, pitch. On the keyboard in Rings,
  holding W accelerates and pushes the stick up at once; steer with the arrows, or give Gas and
  Brake other keys.
- With Air Roll bound to the left Shift, the right Shift works too.
- Y / △ is Hint during a round, next option in a menu and the camera switch in Rings. A / ✕ and
  B / ○ confirm and go back in menus whatever is bound to them for play.
- In Settings and in the Rings setup, up and down jump a whole row and land on the option already
  chosen there. Left and right stay on that row, so a grid of maps or levels is crossed a row at a time.
- Controllers are recognised through the Gamepad API by their id; unknown pads work with generic
  button names (`Button 5`). The game uses one controller at a time, the first one that reports.
- Losing focus, hiding the tab or unplugging the controller pauses the game and drops every held
  input. After Continue nothing acts, and a round's clock waits, until the stick and buttons are
  released.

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
src/core/     deterministic, no DOM or rendering imports
  physics.ts    air rotation step (ported from RocketSim), 120 Hz
  input.ts      deadzone, sensitivity, inversion, roll precedence
  guide.ts      beam search over controller actions, uses the same step function
  rounds.ts     seeded round generation, validated against the simulator
  roundsim.ts   clocked round and per-tick recording
  scoring.ts    match %, thresholds, points, streak bonus
  endless.ts, touch.ts, boost.ts   endless runs, ball touches, boost timing
  rings/        the Rings course, flight, collisions and run rules
src/app/      everything that touches the browser
  game.ts       starts and stops the app (init / dispose); the parts below do the work
  state.ts, lifecycle.ts, frame.ts, actions.ts   run state, listener and timer ownership, frame loop, what each button does
  controller.ts keyboard, mouse and Gamepad input, binding capture
  store.ts, store-decode.ts   localStorage, validated on read
  dom.ts        the only place that turns text into markup
  ui/, ui-views.ts, nav/, modes/   views, screens and menu navigation, the game modes
  scene.ts, rings/   Three.js scene and the Rings worlds
  i18n.ts       English and Spanish
tests/        *.test.ts: core and storage in Node · dom/: views, input and lifecycle in happy-dom
              e2e/: Playwright flows and header checks · helpers/: fake gamepad, console guard
scripts/      car bake, dependency audit gate, local server with the deploy headers, perf harness
docs/         assets, calibration, storage, security headers, HTML sinks, CI, performance, audit plan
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

Always available; there is no setting for it. It is the Rocket League boost as far as rotation
goes: in the game, and in RocketSim, `Car::_UpdateBoost` applies a forward force along the nose
and the air-control torque never reads it, so boosting does not change how fast the car turns.
Outside Rings the car never moves, so holding boost changes nothing in the simulation; the
button is there so you train the same hands as in a real aerial. In Rings it pushes the car. Boost is infinite (the
unlimited-boost mutator), with RocketSim's 0.1 s minimum burn once started. A flame shows it on
the car, the HUD marks it, the recording keeps it for the review, and since the physics is the
same, records and top scores count as always.

## Known limits

- **Not calibrated.** The rotation model is a port checked by reading the source and by analytic
  tests, not against the game or a reference trace. Treat the response as approximate; see
  `docs/CALIBRATION.md` for what has and has not been verified.
- **No physical controller in the automated checks.** Detection, labels, bindings, disconnects and
  held buttons are tested with a simulated Gamepad. Real pads, and switching windows for real
  rather than through synthetic blur and visibility events, are manual checks.
- **Play needs a keyboard or a controller.** There are no on-screen touch controls.
- **Everything stays in this browser.** Settings, the controller profile, records, the last 30
  sessions and the top 10 of each board live in `localStorage`; there is no account or sync, and
  clearing site data erases them. Stored values that are corrupt or out of range go back to their
  defaults on load. `docs/STORAGE.md` has the details.
- **A calibration recording stops taking samples after two minutes.**
- **Latin text only in the bundled fonts.** Anything else (a controller name in another script,
  the arrow and button glyphs) is drawn with system fonts.
- **One JavaScript file of about 870 kB (240 kB gzip)**, most of it Three.js; Vite warns about its
  size on every build. Measurements and what has been tried are in `docs/PERFORMANCE.md`.
- **The deployed site refuses to be embedded in a frame**, by design (`vercel.json`).

`docs/AUDITORIA_Y_PLAN_DE_MEJORAS.md` (in Spanish) keeps the audit findings and the state of each.

## Credits

See `THIRD_PARTY_NOTICES.md`. Independent training tool, not affiliated with or endorsed
by any game publisher.
