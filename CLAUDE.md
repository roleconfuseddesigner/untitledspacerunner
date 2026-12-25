# Untitled Flight

"untitledspacerunner" is the repo name only. The game is called
"Untitled Flight" everywhere a player can see.

**Read `docs/GAME_BRIEF.md` first.** Then `docs/DECISIONS.md`.
Mood images are in `reference/`. Match them.

## Current stage
The impact pass: glow, darker land, explosions, clearer warnings, louder sound.
Status: in progress on branch `impact`.

Waiting for the owner's answer: replace the upgrade cards with "the chain", five
slots where order matters and a full ship must sell to buy. The owner says the
current upgrades are too predictable and not exclusive enough, and that merging
alone is too simple. Do not build it without a yes.
Later: rule-breakers after each boss, computer rivals, the village (cargo can
hold blueprints for it), iPhone stress test, engine choice, more biomes, and a
Capacitor app on TestFlight via a cloud Mac.

## Stack
Three.js, TypeScript, Vite. WebGPU with a WebGL2 fallback, plus a URL option
to force WebGL2. Hosted on GitHub Pages.

## Commands
- `npm install`: set up
- `npm run dev`: play locally
- `npm test`: rules, controls, fairness, combat, balance, framing and saving
- `npm run build`: type check and production build, into `dist/`
- `npm run check:browser`: play the build in headless Chrome (WebGPU, WebGL2
  and offline). Build first. Screenshots go to `artifacts/`. Playwright isn't a
  project dependency; if it's installed globally, prefix with
  `NODE_PATH=$(npm root -g)`.
- `npm run icons`: redraw the Home Screen icons

- `node scripts/look.mjs [port] [moment ...]`: quick pictures of key moments, for
  judging the art

URL options: `?webgl2`, `?seed=7`, `?debug` (test hooks).

## Where things are
- `src/sim/`: the rules. No graphics or browser code. Runs at 120 steps a second.
  Combat is `combat.ts`. Paths, upgrades and fusions are `upgrades.ts`.
- `src/render/`: draws the rules' state and never changes it. `look.ts` holds the
  palette, light and haze that everything shares. `post.ts` makes the glow: colours above
  1 shine, lit surfaces stay below 1. Sky, land, ship, walls and
  battle each have their own file.
- `src/sim/threat.ts`: what is about to hit you. Every warning uses it.
- `src/ui/`, `src/platform/`: screens, tuning panel, saving, offline.
- `tests/bot.ts`: the automated player for obstacles, with human reactions.
- `tests/fighter.ts`: the automated player for the full game. Use it to compare
  beginners, average and good players after any balance change.

In the UI, two upgrades that join up are a "Fusion". "Combo" is the controls.

Headless Chrome shows WebGPU as a blank screenshot. Use the `-drawn.png`
pictures from the browser check instead.

## Working rules
- The owner is a senior product designer, not a game developer. Use plain
  British English and short, easy-to-scan updates. No em dashes.
- Show a short plan and wait for approval before starting a stage.
- Keep game rules separate from graphics. Fixed timestep, seeded randomness.
- Unit test collisions, scoring, restart and input.
- Check in headless Chrome at 430 x 932: take screenshots, look at them, fix
  problems. Test loading with the network off.
- Bundle everything. No analytics, remote fonts or runtime network calls.
- The repo is public. Never commit API keys, passwords, tokens or personal
  details, in code, docs, tests, screenshots or commit authors. The owner wants
  to stay anonymous: use only their GitHub username and no-reply address.
- The owner agreed that new-look builds go to `main` once they pass every check:
  tests, production build and browser check. `main` publishes to GitHub Pages.
- Never claim a frame rate for the iPhone. The owner measures it.
- The owner's MacBook Pro is a 2016/2017 Intel model. Don't rely on it for
  iOS builds.
- Not yet: town, permanent upgrades and paid services.
- Colours mean things: yellow hurts, green is worth collecting, pale blue is
  yours, crimson is your ship. Pale blocks are solid, peach blocks break.
- Nothing on the track should need reading. Reading happens on level-up cards,
  where the game waits.
- Phone budget: under 65 draw calls and 150,000 triangles (`tests/cost.test.ts`).
- Commit and push after each working step. Log choices in
  `docs/DECISIONS.md`.
