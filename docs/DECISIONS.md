# Decision log

Newest last. Each entry says what was chosen and why.

## Set by the owner in the Stage 1 brief
- **Stack:** Three.js, TypeScript and Vite. The engine choice is reviewed in
  Stage 3.
- **Graphics:** WebGPU, falling back to WebGL2, with a URL option to force
  WebGL2.
- **Controls:** build both Flick and Drag, then compare them by playing.
- **Structure:** game rules stay separate from graphics, with a fixed timestep
  and seeded randomness.
- **Hosting:** GitHub Pages.

## Step 0
- **Reference images are stored in `reference/`** with descriptive names and
  are not used by the game. They guide Stage 4.

## Stage 1, set by the owner
- **Name:** "Untitled Flight" in the game. The repo name is separate.
- **Repo stays public**, so it must never hold keys, passwords or tokens.
- **Publishing:** tested Stage 1 builds go straight to `main`.
- **Boosts are automatic:** on dives and just after the fork. A third gesture
  would muddy the Flick and Drag comparison.
- **Fork:** signposted at least 2 seconds ahead. Side columns choose their
  side. In the middle, the last left or right flick decides, then the clearer
  route.
- **Fairness:** an automated player with a 300 ms reaction delay must always
  have a reachable gap, including at top speed.
- **Home area:** touches that start there are ignored. Flicks work everywhere
  else, even on the pause button.

## Stage 1, chosen while building
- **Every obstacle has a gap within two moves of every position.** This is a
  property of the shapes themselves, so no unlucky sequence can trap a player.
- **Obstacles are spaced in seconds, not metres.** Changing speed in the tuning
  panel therefore can't make the course unfair.
- **Speed depends on distance.** The same seed always gives the same course.
  Speed settings apply from the next run.
- **One flick per touch.** Sliding a thumb back can't trigger a wrong move.
- **In Drag, a dash is letting go while still moving fast.** This separates it
  from quick steering.
- **"Last flick" resets each run**, and an up or down flick doesn't count.
- **Best distance is kept separately for Flick and Drag**, for a fair
  comparison.
- **Two small white bars ahead of the ship** show the line it is on. They can
  be switched off in the tuning panel.
- **The camera has a leash.** It lags, but never so far that the ship leaves
  the screen.
- **If WebGPU fails just after starting, the game switches to WebGL2.** If
  graphics are lost later, it asks for a tap to reload.
- **Updates download in the background** and apply at the next launch, so
  opening the game never waits for a signal.

## Combo controls, after the owner's first play
- **Owner's feedback:** a mix of Flick and Drag feels right. A flick lands
  cleanly on a track. A slide moves freely, even between tracks.
- **Combo is now the default.** Flick and Drag stay for comparison.
- **What counts as a flick:** any short touch that moves, or letting go at
  speed after a slide. The timing is adjustable in the tuning panel.
- **One flick is one track**, however long the stroke, so it stays predictable.
- **No dash or invulnerability in Combo.** The flick now means "snap", and
  making it invulnerable would let the player ignore obstacles.

## New repo
- **Moved to `untitledspacerunner`** with a clean history. The game's address
  changed with it, so Home Screen icons made before the move need replacing.
