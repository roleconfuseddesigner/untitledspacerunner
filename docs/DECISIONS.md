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

## Fun test, set by the owner
- **Feedback on Stage 1:** Combo controls feel good. The game is boring, too
  slow, too much about obstacles, and has no auto-battler side.
- **Combat now comes before the iPhone stress test.** Proving it is fun matters
  more than proving it is fast. The later order is in `CLAUDE.md`.
- **Baseline:** the owner measured a stable 60 fps on their iPhone with the
  Stage 1 build. Compare against that with fights on screen.

## Fun test, chosen while building
- **Your position is your aim.** Guns fire forwards by themselves. Flick to
  hammer one track, slide to sweep fire across a group.
- **Your shots knock out enemy shots** further than 14 metres away. Automated
  players showed that dodging alone did as well as fighting, so facing an
  enemy now protects you too.
- **Filling the shard bar repairs one shield** and earns an upgrade, so
  fighting well keeps you alive.
- **Upgrades are gates in the course.** Fly through the left, middle or right
  third. No menus, and the flow never stops.
- **Six upgrades, three fusions:** Storm (Spread + Rapid), Hunters (Seeker +
  Drone) and Battering ram (Ram + Boost). A fusion one step away is always
  offered from the third gate on.
- **The fork is now a choice of build:** guns on the left, hull on the right.
- **Peach blocks break, pale blocks don't.** Obstacles are about a third of the
  course. Every row still has a reachable gap without shooting anything.
- **Three shields,** then the run ends.
- **The boss comes at about two and a half minutes.** Every beam warns for over
  a second and leaves a safe spot within two moves.
- **One colour per meaning:** yellow is danger, green is pickups, pale blue is
  yours.
- **Best distances and speed settings were reset,** as the old ones no longer
  compare. Camera and control settings are kept.
- **Flick and Drag moved to the tuning panel.** Combo is the way to play.

## Level-ups and builds, after the owner played the fun test
- **Owner's feedback:** "Reeeeally fun", and still 60 fps on their iPhone.
  Choosing between three gates mid-flight was stressful, and nobody explained
  the green shards.
- **Level-ups now stop the game.** Shards fill the bar, then you pick one of
  three cards in your own time. The game eases back in with a safe second.
- **On the track there is nothing to read.** One power-up at a time, known by its
  shape and colour.
- **Four paths:** Firepower, Agility, Tank and Salvage (the money build). Each one
  adds damage in its own way, so none gets stuck at the boss. Automated players
  check this for every path.
- **16 upgrades and 14 fusions.** Six fusions join two different paths, so mixed
  builds pay off.
- **Tuned with automated players, 24 runs each.** A skilled pilot beats the boss
  with every path, in about 23 to 38 seconds. Flying without aiming is clearly
  worse. Tank's bonus also adds damage, or its boss fights dragged on.
- **Path bonuses at 3, 6 and 9 levels.** Borrowed from auto battlers: you are
  always one card away from something.
- **Gold:** kills pay it. Spend it on new cards at a rising price, or save it,
  as Hoard turns saved gold into damage.
- **Multiplier gates (owner's idea):** shoot the gate to raise its number from x2
  to x5, then fly through for that many missiles or bolts.
- **Cargo (owner's idea):** a capsule that leaves after 9 seconds. Only shots you
  aim yourself can break it, so it competes with enemies. It gives an upgrade
  for the whole run. Later it can hold blueprints for the village.
- **The fork no longer asks a question.** It is simply left or right.

## The look
- **Drawn entirely in code.** No image files, so it stays small and works offline.
- **One shared light.** Everything solid uses the same painted shading, and
  everything distant melts into the same sky colour.
- **The land changes character** every 600 to 1,000 metres: canyon, islands, ruined
  city, viaducts. A test proves nothing solid reaches the flight path.
- **The sky follows about half of each turn,** so the moon and sun stay in view.
- **Sharpness drops slightly if the phone struggles,** and goes back up if that
  didn't help.
- **Sound is made in code too.** Music is off by default and sound is set to mix
  with other audio. Still to be heard and checked on the iPhone.

## The impact pass, after the owner played the first real look
- **Owner's feedback:** too flat, 4 out of 10. Effects lack oomph, sounds are too
  mellow, shards look flat, pillars make no sense in the world, and the demo was
  almost clearer. Wants it like the boss picture in `reference/`, at 60 fps.
- **What was wrong:** the middle tones were about 40% brighter than the picture,
  and nothing glowed. Now the scene is drawn brighter than a screen can show and
  `post.ts` turns the excess into glow, with deep contrast and dark corners.
- **It replaces a copy Three.js made anyway,** so the extra cost is only the glow,
  which works on pictures a quarter of the size or smaller. Still to be measured
  on the iPhone.
- **Haze never burns out.** Enemies appear in front of the sun, so only the sky
  carries the hot light.
- **Warnings ask the rules.** `threat.ts` says what will hit you if you hold this
  line. The sight, the walls, the beams and the sound all use it, so a warning
  is never a guess.
- **The sight turns red, closes in and points at open lanes.** That is where the
  eyes already are.
- **Every power-up can be shot up to x5,** not only gates. The number means
  something for each: Magnet's is what each shard is worth, Nova's is how many
  blasts, Repair's is shields.
- **Hit-stop:** big hits freeze the rules for 45 to 120 thousandths of a second,
  never more than about twice a second.
- **Obstacles belong to the world** and grow out of the side they block, running
  off the edge, so it is plain there is no way round there.
- **Upgrades feel predictable, and merging alone would not fix that** (owner's
  view, agreed). A design with limited slots where order matters is proposed.
  Not agreed yet.

## Free flight prototype (`/roam/`)
It answers three questions: is roaming fun, do wild combinations feel great, and
is "one more minute or go home?" tense?

- **Its own page,** so the first game stays as it was. Both work offline.
- **Height is automatic** (agreed with the owner). The thumb only steers, and a
  flick, or a sharp jerk while steering, is a dodge roll.
- **The camera follows turns, except when you fly back at it.** Then it stays
  put, so you can see what you are running from. Red marks at the edge of the
  screen point at danger you can't see.
- **One small planet that never changes,** about 4 km round. The boss, the secret
  and the landmarks are always in the same place. Treasure moves each run.
- **Rocks block but never hurt.** They open up when they hide the ship.
- **14 parts, each one odd thing.** Cards never mention other parts. Combinations
  come from shared rules: fire, ice, wells and shots affect everything alike.
- **Five different parts per ship, three copies each.** Without the limit, long
  runs ended with everything, so every build was the same.
- **A ship that gets home keeps its parts** (owner's idea). Each trip it survives
  also makes the planet angrier, or a good ship could never lose.
- **Two ways home:** fly there, or open the way and survive seven seconds of a
  rush. At five seconds the test pilot escaped 38 times out of 39, which was no
  gamble.
- **Dying keeps a third of the loot.** Loot brought home reveals new parts.
- **Danger grows with time and distance,** then steeply after about four minutes,
  so even a full ship has to know when to leave.
- **Balanced with a test pilot,** which is not a person. The owner's runs decide.
