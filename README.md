# AXIS — Aerial control trainer

Version 0.4.5.

A browser exercise for aerial car control. Your car floats at a fixed point, a ghost car
flies in showing the orientation to match, and a stick guide shows which way to push and
which roll button to hold from your current pose and spin. The main exercise is rotation only:
the car never moves. The boost button behaves as in the game: it never changes the rotation.

Besides the ten-round match there are an endless run, ball touches (meet an incoming ball with
the named part of the car), free practice with a pose library and a review of each attempt, and
Rings, the one mode with driving, jump and flight: seven maps of 20 levels each (six worlds of rings, and Retro, an obstacle course with ramps, walls to ride, barred rings, hammers and rotors), level by level or joined into one Endless run where a pad is a checkpoint once every ring before it is passed.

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
output `dist` (already set in `vercel.json`). A Vercel build sets `VERCEL=1`, and `npm run build`
copies that into the client so `@vercel/analytics` records the page view. The trainer is one
URL, so a visit counts once; moving between screens does not.

`vercel.json` also declares the response headers: a Content-Security-Policy limited to the site's
own origin, no framing, `nosniff`, no referrer and a Permissions-Policy that only keeps the
gamepad. They have been checked against a local server that applies the same file, not yet on a
real Vercel deployment; the steps for that check are in `docs/SECURITY_HEADERS.md`.

`.vercelignore` lists what the build does not need, so that it is left out of an upload: tests,
docs, scripts and the local research folder `data/`, which is never committed. Its effect has
not been checked on a real deployment. Either way the build output only contains `index.html`,
the bundled assets and the contents of `public/`.

## Controls

Defaults. These eleven actions can be reassigned in Settings › Controls, on the controller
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
| Powerslide / Drift (Rings) | LB | L1 | Shift |
| Hint (Brief help mode) | Y | △ | H |
| Pause | Menu | Options | Esc |
| Reset the try (Rings) | View | Share / Create | R |

Not reassignable:

| Input | Xbox | PS4 / PS5 | Keyboard |
|---|---|---|---|
| Pitch / yaw | Left stick (the right stick can be chosen in Settings) | same | Arrows or WASD |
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
- Powerslide shares the Air Roll button and key, as in Rocket League: on the ground it slides the
  car, in the air it rolls it. Settings does not count that pair as a clash.
- With Air Roll bound to the left Shift, the right Shift works too.
- Reset in Rings takes two presses of its button or key, so one touched by mistake does not throw
  the try away: the first asks, a second within 2.5 s resets. The Reset button on the screen resets at once.
- Y / △ is Hint during a round, next option in a menu and the camera switch in Rings. A / ✕ and
  B / ○ confirm and go back in menus whatever is bound to them for play.
- In Settings and in the Rings setup, up and down jump a whole row and land on the option already
  chosen there. Left and right stay on that row, so a grid of maps or levels is crossed a row at a time.
  Where the Rings setup has two columns (maps on one side, options on the other), up and down stay
  in the column and left or right past the end of a row goes to the control beside it. Where the
  rows are stacked in one column, up from the bar with Play takes the row next to it, so none is passed over. The bindings
  in Settings are a table: down from a keyboard slot stays in the keyboard column. A slider and the
  number box beside it are one setting; the D-pad stops on the slider and changes it there. A row
  whose options took two lines on a phone is crossed line by line. Left and right on a row with a single
  checkbox or button do nothing. In Settings › Controls the stick does not move the menu while its
  calibrator is on screen, so it can be pushed and watched there: the D-pad moves.
  Where the bar of Settings is one line (a phone held sideways), Back and the tabs are one row: right
  of Back is the first tab, and down from Back goes into the page.
  The other menus are crossed by where their buttons are on the screen: on a phone held sideways the
  main menu has two columns, and down keeps the column. Up and down go round at the ends; left of the
  first control and right of the last there is nothing, and focus stays.
- While Settings waits for a button or a key to bind, Esc or a tap anywhere gives it up.
- On a phone or a tablet the layout follows how it is held. The Rings setup is a page of its own that
  fills the screen; in play the buttons of the HUD (camera, reset, pause) show a drawing instead of a
  word; and the explanations a control already gives are left out where every line counts.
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
menu lists its options in two columns and the review keeps both views side by side with its
controls under them, all in sight. Long menus scroll with the title and Back pinned; sideways,
Settings pins one line, Back and its tabs. Touch targets are at least 40 px, the menu
hints are hidden until a controller is found, and the Hint button of Brief help mode stays in the guide. Play needs
a controller paired over Bluetooth or the on-screen controls, and the menu says which is in use.

### On-screen controls

Settings › Controls › **On-screen controls** (off by default) draws a stick and buttons over the
game for a phone or tablet. The stick appears where the left thumb lands, and goes through the same
dead zone and sensitivity as a controller stick. In the matches, endless runs, ball touches and free
practice there is one button, Air Roll. In Rings there are five: Gas, Jump, Boost, Powerslide
and Air Roll. The Air Roll button rolls left; the pill under the setting, Air Roll L or Air Roll R, changes
its side. Brake has no button on screen. These options are together under **Digital controller**.
**Edit layout** opens the controls over the game: drag one to move it, or pick it and change its size
(70 to 150 %). Upright and sideways, and Rings and the aerial modes, keep an arrangement each; sizes are
shared. **Left-handed** mirrors everything, moved controls included. The keyboard and a controller work as always alongside
them.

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
- The Rings car drives, jumps and flips by RocketSim's rules (`src/core/rings/flight.ts`).
  Throttle fades out along the drive curve to 1410 UU/s, in reverse too; gas against the motion
  is a full brake (3500 UU/s²) until the car has stopped; coasting brakes at 15 % and stops the
  car under 25 UU/s; boost adds its 991.67 UU/s² on the ground up to 2300. Steering follows the
  speed curve about the Octane's wheelbase, so a stopped car does not turn and a reversing one
  turns the other way. The handbrake (Powerslide) is analog, 0.2 s to come on and 0.5 s to let
  go; it widens the steering and leaves most of the sideways slide in. A flip goes toward
  `(-pitch, yaw + roll)`: a held Air Roll gives a side flip, a directional roll adds to it; the
  impulse is 500 UU/s, more sideways and backwards the faster the car goes; the torque reaches
  the 5.5 rad/s cap and lasts 0.65 s, with pitch locked 0.3 s more and the fall damped from
  0.15 s; pitching against the flip cancels that much of it. There is no wall or ceiling: the
  decks are flat, so wheel contact is all or nothing.
- In Rings a landing counts on the tick the car reaches a deck, in whatever pose it arrives,
  and the flight model puts it flat on its wheels there and then (`src/core/rings/flight.ts`).
  What is drawn settles over the next frames instead (`src/core/rings/landing.ts`): the wheels
  that reach the deck first hold the car up, the body tips down onto the others and sinks into
  its springs, with the spring rate, the two damping ratios and the 12 UU of travel taken from
  RocketSim's suspension setup. A car that lands on its roof stays on it: it slides on with the
  speed it had, losing it to the game's body friction (0.3 of gravity, 195 UU/s every second)
  unless the boost makes up for it, and only the player turns it back, with air roll held all
  the way. On its side it still comes down onto its wheels. A flip it still had is kept until a
  jump spends it. Here the game's auto-flip (a jump on the roof turns the car over) is left out on
  purpose. A pad counts, as the end of a level or as a checkpoint, on the first touch of its deck
  with any part of the car.

### Boost

Always available; there is no setting for it. It is the Rocket League boost as far as rotation
goes: in the game, and in RocketSim, `Car::_UpdateBoost` applies a forward force along the nose
and the air-control torque never reads it, so boosting does not change how fast the car turns.
Outside Rings the car never moves, so holding boost changes nothing in the simulation; the
button is there so you train the same hands as in a real aerial. In Rings it pushes the car. Boost is infinite (the
unlimited-boost mutator), with RocketSim's 0.1 s minimum burn once started. A flame shows it on
the car, the HUD marks it, the recording keeps it for the review, and since the physics is the
same, records and top scores count as always.

The Rings setup has one switch, **Boost tank**, off by default. On, the boost is spent as in a
match (`Car::_UpdateBoost`: 100 boost, a third of it a second, so a full tank is 3 s of flame;
an empty tank puts the flame out at once, minimum burn or not) and every ring flown through
refills it to full, as a big pad would. The car spawns with a full tank, and on Endless each pad
landed on fills it too. A translucent amber wall with a bolt stands in each ring that still holds
its charge and goes down once the ring is passed; the HUD bar shows what is left. A run with the
tank shares the map's best times: it can only be slower than the same run with infinite boost.

## Known limits

- **Not calibrated.** The rotation model is a port checked by reading the source and by analytic
  tests, not against the game or a reference trace. Treat the response as approximate; see
  `docs/CALIBRATION.md` for what has and has not been verified.
- **No physical controller in the automated checks.** Detection, labels, bindings, disconnects and
  held buttons are tested with a simulated Gamepad. Real pads, and switching windows for real
  rather than through synthetic blur and visibility events, are manual checks.
- **The on-screen controls have no Brake button:** braking in Rings needs a keyboard or a
  controller. They have only been checked in emulated browsers, not on a phone.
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
