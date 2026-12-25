# SpaceJam

**Read `docs/GAME_BRIEF.md` first.** Then `docs/DECISIONS.md`.
Mood images are in `reference/` (for Stage 4, not before).

## Current stage
Stage 1: flight feel, with grey boxes.
Status: context saved, plan awaiting the owner's approval. No game code yet.

Stages: 1 flight feel, 2 iPhone stress test, 3 choose engine (Three.js or
Godot), 4 one finished biome, 5 combat, upgrades and one boss, 6 town,
7 Capacitor app on TestFlight via a cloud Mac.
Finish a stage, then stop and wait for feedback.

## Stack
Three.js, TypeScript, Vite. WebGPU with a WebGL2 fallback, plus a URL option
to force WebGL2. Hosted on GitHub Pages.

## Commands
None yet. Add install, dev, test and build commands when the project is set up.

## Working rules
- The owner is a senior product designer, not a game developer. Use plain
  British English and short, easy-to-scan updates. No em dashes.
- Show a short plan and wait for approval before starting a stage.
- Keep game rules separate from graphics. Fixed timestep, seeded randomness.
- Unit test collisions, scoring, restart and input.
- Check in headless Chrome at 430 x 932: take screenshots, look at them, fix
  problems. Test loading with the network off.
- Bundle everything. No analytics, remote fonts or runtime network calls.
- Never claim a frame rate for the iPhone. The owner measures it.
- The owner's MacBook Pro is a 2016/2017 Intel model. Don't rely on it for
  iOS builds.
- Stage 1 excludes combat, upgrades, town, detailed art, sound and paid
  services.
- Commit and push after each working step. Log choices in
  `docs/DECISIONS.md`.
