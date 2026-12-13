# Calibration and verification report

## Physics source

`src/core/physics.ts` ports the air-control part of RocketSim's `Car::_UpdateAirTorque`
at commit `c2baacb8f4b441dd8505e63c2aeb5a1679b60b02`.

| Constant | RocketSim | Here |
|---|---|---|
| `CAR_AIR_CONTROL_TORQUE` (pitch, yaw, roll) | 130, 95, 400 | same |
| `CAR_AIR_CONTROL_DAMPING` (pitch, yaw, roll) | 30, 20, 50 | same |
| `CAR_TORQUE_SCALE` | 2π / 65536 × 1000 | same |
| `CAR_MAX_ANG_SPEED` | 5.5 rad/s on the whole vector | same |
| Tick | 1/120 s | same |

Resulting angular acceleration: pitch 12.46, yaw 9.11, roll 38.35 rad/s². Pitch and yaw
damping fade with that axis' input; roll damping is always on. Integration is
semi-implicit Euler with an exponential-map quaternion update, normalised every tick.

Axis mapping: RocketSim labels forward +X, right +Y, up +Z and applies torque about
−right, +up, −forward. This project uses nose +Z, roof +Y in a right-handed frame, where
the same motion is about +right (body −X), −up (body −Y) and +forward (body +Z).

## Verified automatically (`npm test`)

The list below is the simulation part of the suite, `tests/core.test.ts` (41 tests on 2026-12-13;
the whole `npm test` run is 330 tests in 15 files and also covers storage, Rings, ball touches
and the interface).

- Axis directions from four starting orientations; directional roll with both stick axes.
- Speed cap on the full vector, damping on release, pitch reaching the cap in about 0.44 s.
- Input: deadzone, sensitivity saturation, inversion, analog triggers, roll precedence.
- Scoring: 0° / 90° / 180° fixtures, q and −q equal, pass exactly at the threshold and
  fail just below it for all three levels, points and multipliers, 50-point bonus every
  third consecutive hit, miss resets the streak, a round's result applied once.
- Same seed and level give the same session; no near-repeat targets; neutral input never passes.
- Same replay gives identical state and score at 30, 60, 120 and 144 FPS.
- Recording restores the state at any tick and matches the scored result.
- Guide: single axis, diagonal, tilted, inverted and mirrored cases, with and without
  Invert pitch, all converge below 4° and beat neutral input; braking; re-planning after
  a wrong turn; every generated round is solvable within its time.
- Controller id strings for Xbox, DualShock 4 and DualSense as reported by Chrome,
  Firefox and Safari.

## Verified by driving the app (headless Chrome, macOS)

Load, menu, credits, car select, settings and language switch, a full ten-round match
with keyboard, result, review, pause, summary, free practice and demo, with no console
errors. Simulated Xbox, PS4 and PS5 pads: detection, button labels, stick and roll input,
menu confirm, pause.

Guide cost: 0.75 ms per calculation on the development machine (Node, 200 calls, a
three-axis pose with all roll actions bound), against the plan's 3 ms budget. It runs on
the main thread about ten times per second; the live figure is in Settings, Input
diagnostics. Generating a ten-round session takes about 40 to 50 ms. Across 50 seeds per
level, no round fell back to the simple single-axis pose.

## Not verified

- **Parity with the C++ simulator.** No reference traces were generated from RocketSim.
  The port was checked by reading the source and by the analytic tests above.
- **In-game calibration.** Time to 90° and 180°, release behaviour, diagonals and triggers
  have not been compared against the game. Sensitivity, deadzone shape and inversion are
  initial assumptions.
- **Real hardware.** No physical Xbox, DualShock 4 or DualSense was used, only simulated pads.
- **Safari and Windows.** This report was written from runs on Chrome on macOS. Since then the
  end-to-end suite (`npm run test:e2e`) drives Playwright's Chromium, Firefox and WebKit builds,
  also on macOS. Safari itself and any browser on Windows have still not been run.
- **The reference video and the plugin DLL** were not available to inspect in this build.
- **Thresholds, timings and score values** are the plan's starting numbers, not yet tuned with players.

## How to calibrate

1. Free practice, Record calibration. Hold one input (for example full stick right) for
   two seconds, release, wait one second. Repeat for each axis, both directions, each
   roll button, and diagonals.
2. Stop and export. The JSON has, per 1/120 s tick: time, raw stick, effective stick, roll
   inputs, processed controls, angular velocity, orientation and error, plus the profile.
3. Record the same inputs in the game with the same controller and settings, and compare
   time to 90° and 180° and the coast after release.
4. Adjust acceleration, cap and damping first, then sensitivity and deadzone. Note the
   method, settings and the margin observed here.
