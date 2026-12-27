# Untitled Flight

"untitledspacerunner" is the repo name only. The game is called
"Untitled Flight" everywhere a player can see.

**Read `docs/GAME_BRIEF.md` first.** Then `docs/DECISIONS.md`.
Mood images are in `reference/`. Match them.

## Current stage
Major change of direction. Read `docs/DIRECTION.md`: it overrides older docs.
The free flight game (open map, real turning, first finished biome "the Rift") is built, in `src/roam/`, and lives at `/roam/`.
The game itself is at `/demos/`: the core (`src/demos/core.ts`) and the city you start from.
The older rough demos are under "More" in the city.
Built and waiting for the owner's feedback: a painted city that wakes up by itself, people to free,
rumours to follow, three worlds with their own rule, enemies and boss, and ships, enemies and two bosses modelled
from the art team's drawings. The owner approved the drawn look ("looks better") on 26 December.
`?look=painted` goes back to the older look.
Next, only after feedback: more to find after run 20, the walkers and the Bellwether modelled the same way,
new worlds, the app.

**Now being tested instead: the harbour**, at `/harbour/` (`src/harbour/`). On 27 December the owner called the
game "kinda mid" and chose a plain-box test of a new idea: fly a route once, then a pilot repeats your best trip
every time you fly. Read the last section of `docs/DECISIONS.md`. Until the owner has played it over a few days,
don't add to it, and don't build more of the older game.

## Stack
Three.js, TypeScript, Vite. WebGPU with a WebGL2 fallback, plus a URL option
to force WebGL2. Hosted on GitHub Pages.

## Commands
- `npm install`: set up
- `npm run dev`: play locally
- `npm test`: rules, controls, fairness, combat, balance, framing and saving
- `npm run playtest`: send automated players through the new core. Prints run length,
  pacing, fairness and which weapons win. They can't judge fun
- `npm run build`: type check and production build, into `dist/`
- `npm run check:roam`: play free flight in headless Chrome, all versions
- `npm run check:demos`: play the game, the city and the four rough demos. To run one part, add
  `core-webgl2`, `core-webgpu`, `city-webgl2`, `city-webgpu`, `saves-webgl2`, `saves-webgpu`, `old-webgl2`, `old-webgpu` or `offline`
- `node scripts/harbour-check.mjs`: play the harbour test. Add `webgl2-1` to `webgl2-3`, `webgpu-1` to `webgpu-3` or `offline` for one part
- `node scripts/careers.mjs 6 30 casual`: plays whole careers and prints what was new in each run
- `python scripts/models/ships.py`, `enemies.py` and `bosses.py` (`kit.py` is what they share): rebuild the models. Needs Python 3.13 with `bpy`,
  and the art team's sheets, which are not in the repo
- `node scripts/look-cost.mjs`: what each look costs to draw, side by side
- `node scripts/look-city.mjs <folder> <steps>`: quick pictures of the city, for judging the art
- `npm run check:browser`: play the build in headless Chrome (WebGPU, WebGL2
  and offline). Build first. Screenshots go to `artifacts/`. Playwright isn't a
  project dependency; if it's installed globally, prefix with
  `NODE_PATH=$(npm root -g)`.
- `npm run cards <names>`: paint pictures by code, into `src/demos/art/`. Never use it
  on a picture the owner drew.
- `python3 scripts/cut-cards.py <sheet.png>`: cut the owner's picture sheet into the game
- `npm run backdrop`: retake the menu's background from the build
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
- `src/demos/`: the current game. Rules: `core.ts` (a run), `home.ts` (what you keep), `folk.ts` (people),
  `frames.ts` (ship sets), `realm.ts` with `march.ts`, `drowned.ts`, `storm.ts` (one per world), `voyage.ts`
  (take-off, fall and landing). Pictures: `view.ts`, `canyon.ts`, `home-view.ts` (the city), and one `-view.ts`
  per world. Screens: `main.ts`, `panels.ts`, `paper.css`.
- `src/sim/threat.ts`: what is about to hit you. Every warning uses it.
- `src/ui/`, `src/platform/`: screens, tuning panel, saving, offline.
- `tests/bot.ts`: the automated player for obstacles, with human reactions.
- `tests/fighter.ts`: the automated player for the full game. Use it to compare
  beginners, average and good players after any balance change.

In the UI, two upgrades that join up are a "Fusion". "Combo" is the controls.

Headless Chrome shows WebGPU as a blank screenshot. Use the `-drawn.png`
pictures from the browser check instead.

## Working rules
- Nothing disgusting, ever: no insects, slime, gore or gross-out jokes, in art,
  names or writing. Characters are charming first.
- Never reward coming back by the calendar: no login streaks, daily or weekly quests,
  timers or passive income. It is a game to pick up when there is time to kill.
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
