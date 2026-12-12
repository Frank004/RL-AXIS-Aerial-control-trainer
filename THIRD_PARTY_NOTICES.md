# Third-party notices

## RocketSim

The air-rotation model in `src/core/physics.ts` is a TypeScript port of the air-control
part of `Car::_UpdateAirTorque` and its constants from RocketSim. The boost meter in
`src/core/boost.ts` (amount, drain, minimum burn, recharge) is a port of `Car::_UpdateBoost`
and its constants. What the boost does to the car here (a rotation gain) is not from RocketSim,
where boost is a forward force only.

- Source: https://github.com/ZealanL/RocketSim
- Commit: `c2baacb8f4b441dd8505e63c2aeb5a1679b60b02`
- Files: `src/Sim/Car/Car.cpp` (`_UpdateAirTorque`, `_UpdateBoost`), `src/RLConst.h`

```
MIT License

Copyright (c) 2022 ZealanL

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## NetickRocketCars

No code was copied. `src/core/roundsim.ts` records state every tick and replays from the
stored states, interpolating only for display. That is the pattern the project plan points
to in `GoalReplay.cs`, `GoalReplayable.cs`, `GoalReplayableTransform.cs` and
`CarCameraController.cs`; the implementation here was written from that description.

- Source: https://github.com/NetickNetworking/NetickRocketCars
- Commit reviewed: `907ec50519d61920eefbbd34897aecf2e81e5dc1` (MIT License)

## TKO's Freeplay Directional Analog Training

Exercise concept only: suspended car, incoming ghost, orientation scored at contact.
No code or assets were used. https://bakkesplugins.com/plugin/924

## Libraries and fonts

- Three.js, MIT License
- Saira Condensed, IBM Plex Sans, IBM Plex Mono, SIL Open Font License 1.1 (via Fontsource)

## Flags

The ball skins print a flag on every hexagon. The images in `public/flags/` come from
Wikimedia Commons and are in the public domain.

- Puerto Rico: https://commons.wikimedia.org/wiki/File:Flag_of_Puerto_Rico.svg
- United States: https://commons.wikimedia.org/wiki/File:Flag_of_the_United_States.svg
