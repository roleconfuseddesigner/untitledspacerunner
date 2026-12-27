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

## Free flight prototype, second version (`/roam/`)
The first version looked down from high up, with the ship stuck to the ground.
The owner: "The immersion is completely lost... now it's just walking on the
ground." It was replaced.

- **Always forward, flat out, low camera close behind** (owner). No turning round.
  Threats only ever come from ahead: they charge, shoot, or clamp on.
- **One lap of the planet is 12 km,** a little over two minutes. Up, down, left
  and right are open. Mountains and the sky are soft limits.
- **Everything you dodge belongs to the place:** canyon bridges, ribs, falling
  towers, leaping worms. All solid things are round beams, so what you see is
  exactly what you hit.
- **The ground and canyon walls never cost hull** unless you hit a cliff head on.
  Walls scrape you back in. Beams of rock and bone do cost hull.
- **Risk is power** (owner: "Play safe, stay weak"). Skimming rock and near misses
  raise a multiplier, up to x5, on every shard. Shards buy upgrades. The best
  prizes, cores, give two copies and sit in the tightest places.
- **A full meter is Overdrive:** 5.5 seconds faster, untouchable, breaking rock.
- **Staying high is not safe.** At first a timid test pilot got home 8 times out
  of 8 and grew nearly as strong as a bold one. Now the sky fires on anyone who
  stays up, and kills alone pay little. Over one lap the bold pilot reaches about
  level 8 with 29 loot, the timid one about level 4 with 5.
- **The way home is a ring at the end of each lap.** Through it keeps everything.
  Past it starts a harder lap with the treasure back.
- **A ship that gets home keeps its parts** (owner's idea). Five different parts,
  three copies each. Each trip it survives makes the planet a little angrier.
  Dying loses the ship and two thirds of the loot.
- **15 parts.** Cards never mention other parts. Flint is new: skimming rock
  sprays sparks at enemies.
- **Balanced with a test pilot,** which is not a person. The owner's runs decide.
- **The ship moves with the thumb** (owner: "a bit uncontrolled, not as immediate
  as I'd like"). A slide used to set a speed. Now it moves the ship directly, 0.16 m
  a pixel, and stops when the thumb stops. A 60 pixel slide moves 7.5 m in the first
  100 ms, up from 1.6 m. Holding far to one side glides, for long turns.
- **A roll only happens on letting go,** as in the first game, so a fast slide can't
  roll by accident. Steering has three strengths on the start and pause screens.
- **A proper world, not a floor under a sky** (owner: "a bit.. flat with the two
  layers"). The path now climbs, dives and winds. Only the drawing bends; the rules
  still measure from the path. Land is stepped into mesas, gorges and terraces, with
  giant trees, sea stacks, floating islands and waterfalls, and far mountain ranges.
- **The Hollow:** a new cavern between the canyon and the Boneyard, with a real roof,
  three ways through and glowing crystals. The roof presses you down, it never kills.
- **Steering:** normal is now 0.135 m a pixel, between the old calm and normal. Fast
  swipes throw the ship further. A held turn reaches about 60 m/s, up from 38,
  because the canyon's bends needed more than the ship could give.

## Free flight: the Rift (turning, and the first finished look)

- **The ship really turns** (owner: "I can't really turn left and right. Merely move
  to the right or left while flying straight"). The long strip is gone. The world is
  now an open map, 4 km each way, that joins up at every edge. The ship has a heading.
- **One thumb does both.** A slide still moves the ship at once, and points the nose a
  little. Holding the thumb to one side keeps turning, a full circle in about 5 s.
- **Still flat out, still no threats from behind.** Enemies that fly with you come
  round with most of your turn, so a fight stays in front.
- **The picture is the biome** (`reference/01-boss-fight-portrait.png`). Cut violet
  stone in broken layers, waterfalls, low pink cloud, burning wrecks, a huge moon,
  broken rings, and still water with true reflections. All of it is made by code.
- **What you see is what you hit.** Stones are drawn and tested from one outline.
- **Walls:** a glancing hit scrapes, costs heat and turns you along the stone. Head on
  costs one hull. Small hanging splinters smash.
- **The Warden is a landmark.** It sits on its tower and you can see it from far away.
  It wakes from level 4, or if you fly right up to it. Beating it refills the world
  and makes everything angrier. Left alone for 75 s, it goes back to its tower.
- **Home is a place.** The ring is always marked. Go when you choose, not at a lap end.
- **Following a trail of shards builds heat,** so a clean line can reach Overdrive.
- **Balance, by test pilot:** bold runs end near level 7.6 with 20 loot, safe ones near
  level 3.2 with 4, both after about two minutes.
- **Cost of a frame:** the same as the last build on the test machine, after painting
  the clouds once instead of every frame. The owner measures the phone.
- The canyon, the Hollow, the Boneyard and the city are out for now. They are in the
  history (`a375a1b`) and can come back as other biomes.

## Four rough demos

- **Why:** the owner felt free flight lost direction and purpose, and that "immersive
  and linear don't need to exclude each other". Four ideas were pitched. The owner
  asked to play all four before choosing. They live at `/demos/`, in `src/demos/`.
- **Shared by all four** (`flight.ts`): a wide route that winds towards a low sun, stone
  walls you scrape along but never die on, no invisible walls, no orbs, automatic guns,
  the slide from free flight, flick up or down to loop, about 90 seconds a run.
- **The Long Tail:** freed ships follow in a line. Each borrows the power of the one
  behind it, so order matters. Any hit breaks the last ship loose, with 5 s to catch it.
- **Kill It, Wear It:** weapons break off what you kill and bolt on where you catch them.
  Touching parts share powers. Stone knocks off exactly the part it touches.
- **Hot Streak:** points times tricks. Double tap cashes in. A bump loses it. Five
  sections, each with a score to beat, and a rule card between them.
- **Wake the World:** touch a rune and light runs ahead, waking cannons, towers, giants,
  a flood or a flock. One place you woke stays awake for the next run.
- **Plain shapes on purpose.** No art until one idea wins.
- **A way through, always:** a test walks every route and checks it at an easy slide.

## The new core

- **Why:** the owner liked Hot Streak's flying best, missed prizes that count up when
  shot, found the newer upgrades confusing, and then found the first game "so much
  closer to the fun", except for hard-to-read walls, dull upgrades, no long-term
  rewards, and a strong build that could sit still for ever. `src/demos/core.ts`.
- **Prizes are permanent for the run.** Shoot one and its number climbs, then fly into
  it. Firepower +N, firepower x2 (or x3) in a gap once a stretch, light, or a shield.
  The label is exactly what you get. No timed boosts.
- **Enemies follow the clock, never you.** The first version made the swarm tougher as
  your firepower grew. The owner found that discouraging, and they were right: a x2 only
  made you about 1.2 times stronger. Now x2 is exactly x2. Getting ahead feels strong,
  and falling behind gets you swamped. Prizes grow with the clock too, so nobody is
  locked out.
- **A run is one day.** The sun is the clock. It sinks as you fly, the last minute is the
  wildest, and after ten minutes you glide home over your town with all your light,
  doubled. This ends every run, so a great build is allowed to feel great.
- **Speed belongs to the clock too.** It starts about 25% faster than before and climbs
  all day. A turn never slows you down.
- **The ways part after each titan. Choosing is optional.** Straight on is the default:
  light is worth one more each time, and it gets harder. A turn saves your light at once
  and gives a short calm in another land. The clock keeps running, or turning for ever
  would be the safe way to play. Dying costs half of the light you had not saved.
- **The HUD rides round the ship.** Shields on the left, the next card on the right, boost
  and firepower below, and the titan wears its own health. Only pause is at the top.
- **Red stone is in your way.** Whatever you would hit turns red all over, with a cross
  where you would strike it. A hit names what did it.
- **The picture is rebuilt with the rules.** New stretches first kept the old stones on
  screen, which made real invisible walls. A browser check now compares the two.
- **Upgrades are weapons that count up** without a limit, in four slots, plus links:
  "Rocket hits fire a laser onward". One rule, and it changes with what you own.
- **The town is a real place.** You fly out over it and come home to it. Everything you
  build stands there, hangs its lanterns over the street and lights the walls of every
  land. A new building rises as you leave. The Lookout and the Observatory open lands.
  The cliffs stand back so you can never clip through a building.
- **The town and the ship** are what light is for. Each building changes what a run is.
  Better guns have no last level.
- **Balance, by test pilot, 48 runs:** a fresh, skilled pilot lasts about 2 to 10 minutes
  and only saw the sunset by always turning off (four in eight). A clumsy one lasts about 20 s to 2
  minutes. A full town with 20 gun levels lasts 8 minutes or more, and three in eight
  reach the sunset. Going for prizes gives about 4.6 times the firepower by 70 s, playing
  safe about 3.2 times.

## The red canyon: the painted look, tried on the real game

At `/demos/?canyon`. Same game as `/demos/`, with its own look and its own obstacles.

- **Obstacles belong to the world.** The owner found brick walls out of place. Now a bridge
  to duck, a void worm that leaps, geysers, waterfalls, giant trees, a fallen trunk,
  floating rocks, old gates and headlands. Each asks for a different move. `wild.ts`
  holds the rules and `cliffs.ts` grows the rock round them.
- **What you see is what you hit.** Rock covers its rule completely where you can fly, and
  never stands proud by more than 1.6 m. A unit test proves it. A browser check
  photographs each kind with and without it, so nothing can be invisible.
- **A worm moves with your distance to it, not with time,** so it is always fair.
- **The ways into other lands are portals** with a painted view of that land inside. It is
  one flat card with sliding layers, not a second picture of the world.
- **Depth is haze, not detail.** Dark rock up close, three paler layers behind, cloud
  instead of ground. Only things you can hit have sunlit edges.
- **Starts gentler.** Speed goes from 78 to about 206 over the day in a nearly straight
  line, so you feel it climb all the way. It used to start at 100 and flatten out.
- **Lanterns are a wink.** Each building shows its two lanterns once per stretch.
- **If the phone struggles** the game lowers sharpness, then drops the mist.
- **Balance, by test pilot, 48 runs:** skilled fresh pilots last about 3.5 to 10 minutes,
  clumsy ones 20 s to 1:45, and a full town 8 to 10 minutes. None reached the sunset,
  though several came within 30 s. Watch this with real players.
- **Kept Three.js.** Advice to move to Unity was weighed: the same methods (haze layers,
  instancing, cards for leaves, painted light) already run here, on the web.
- **Every prize can be had.** The owner found some that sat on an obstacle. One in four had
  something solid just before or behind it, as only the exact spot was checked. Now a prize
  needs a clear straight lane, 96 m in and 76 m out. If there is none, there is no prize.
  A test sweeps 28 routes to prove each one can be reached and survived.

## Paper cards, asked for by the owner

The owner's picture showed upgrades as collectible cards: painted anime pictures on old, torn paper.

- **Everything you read is on paper.** Cards, titles, buttons, land signs and your loadout. In-flight numbers stay plain, because they must be read at speed.
- **The pictures are painted by code** (`npm run cards`, in `scripts/cards/paint.js`), with the game's own ship in them. They are ordinary picture files, so an illustrator's version can replace any one of them by name in `src/demos/art/`.
- **Merges** show both weapons' pictures, cut together. **Gold** cards are on gold leaf.
- **Picking takes 0.2 seconds**: the card lifts, the rest fall. Long enough to feel, too short to wait for.
- **Fonts**: Alegreya for names, Alegreya Sans for small text because plain letters are easier with dyslexia. Both are bundled.
- **No calendar rewards**, ever: no login streaks, daily or weekly quests. The owner wants an old-school game to pick up whenever.

## Loud: the owner said the UI never reaches mecha anime

- **The owner's own pictures** replace the code-painted ones. `scripts/cut-cards.py` cuts their sheet into the game. `npm run cards <name>` only repaints what you name, so it can't overwrite them by accident.
- **Shouted words** are Dela Gothic One: heavy, slanted, inked, hard red shadow. Paper stays for things you hold; ink is for things that happen.
- **Cut-ins.** Gold, merges, forging and a titan's arrival get a slashed picture band. The world holds for the big ones (1 s). In flight it is thin, high up and 0.6 s, so it never covers your ship.
- **Hands** slam in over drawn focus lines, and the pictures fill the cards.

## Feel, asked for by the owner

- **Losing a shield** shakes hard, freezes 0.12 s and flashes to ink. The last shield adds a red heartbeat at the edges and smoke from one engine.
- **Titans are announced.** 2.85 s: small ones flee, drums speed up, the titan grows from the horizon. No cards can interrupt it.
- **Vibration** uses the browser's own call, or the iPhone's switch trick. iPhones offer no official way in a browser, and newer iOS versions may ignore it. Only the App Store version can promise it.
- **Reduced motion** switches off shake, flashes and card movement.

## The base, first slice

- **Titans break where you aim**: two claws and a crown. A broken part stops attacking and comes home with you, even if you lose.
- **Molt**, a hermit crab in a crashed engine, turns parts into three armour pieces. Each changes how you play and shows on the ship. All three together have a set bonus.
- **The Liar**, a sky pufferfish who puffs up with every fib, claims six feats. Do one for real in a run and it becomes a card in your deck for good.
- **Striking cards out** is earned with tales: 1, 2 then 3 a run. It only works on new cards, so it steers luck without removing it.
- **The town is a place.** Buildings stand on a floating island on the menu.
- **Nothing disgusting, ever.** The Liar was first a fly. The owner hated it, so: no insects, slime, gore or gross-out jokes.

## Cards, asked for by the owner
- **Your own gun shoots straight ahead.** Only the Seeker bonus bends it. A small cross
  shows where it points and turns gold when it would hit.
- **Four kinds of card.** Weapons (4 levels), bonuses (2 levels), one power for the double
  tap, and extras once there is nothing left to add.
- **Gold.** A weapon and its own bonus, both at the top, turn it gold: a new name and a new
  trick. Gold weapons can grow without end. Each card shows the pair as two small drawings.
- **Merges.** Two weapons at level 2 or more can merge. They share one slot and set each
  other off, both ways. Fifteen pairs, fifteen names. They come from titans and every fourth
  card. Replaces one-way links, which never freed a slot.
- **A full ship is only offered what fits.** Swapping a weapon out is gone.
- **Double tap is a power you pick** on your second card: Ram, Nova, Overdrive or Slow time.
- **A flick up is a quick flip on the spot**, 0.42 s, about half as long as before.
- **1.9 s of safety after a hit** (was 1.3). The playtesters found up to 14% of hits came
  straight after another.
- **Playtesters:** five kinds of automated player. They measure pacing, fairness and
  balance, not fun.

## The night shift: a calmer look, a city, and stone you can shoot

Replaces "Loud" and "The base, first slice" above, where they disagree.

**The look**
- **Restrained, but cool to look at.** Torn paper, Alegreya, thin lines. No slanted shouting, cut-in
  bands, focus lines or rainbow rings.
- **Fewer words in flight.** The ship flares when its power is back. Slow time tints the world. Prize
  numbers stay visible through explosions.

**The rules**
- **One rule for fusing**: both weapons must be at their top level or evolved. A fused weapon is final.
- **Secret recipes.** A card only names a pair once you have made it yourself.
- **Ore seams and titan cores** come loose in 3D and fly to your ship.
- **A titan's core arrives before any card appears** (2.1 s after the kill, was 1.2). At 1.2 the cards
  always cut the moment off.
- **A surge**: a long run of kills makes your guns break stone for 5 s and mends one shield.
- **Titans climb over the cliffs** and into your way. No banner.
- **Dropped: breaking titans into parts.** They die before you can aim at a part.
- **Not built: ruins that drop dangerous stone.** Your guns fire by themselves, so it would punish you
  for something you did not choose. Harmless rubble falls instead.

**The city**
- **No cuts.** You take off from the pad and land on it. A crash falls into cloud and comes out over home.
- **From ashes: Outpost, Nexus, Citadel.** Each building stands in the world you fly through.
- **People arrive as you build**, and each runs a service. Quiet silhouettes for now, drawn by code.
- **Ships are three pieces**: hull, wings, engine. Four sets, free to mix, with a bonus for a full set.
- **Old saves carry over.**
- **Gone: Molt and the Liar.** The tone is far-future collapse with nature taking over.

## The drawn look (trial)

The owner pointed at Sable and similar games, then sent a picture of the Long March, then said the
first try was "too child like". It is a trial: "Look" under More goes back to the painted one.

- **Sable gives the line and the haze. The owner's picture gives the weight.** Thin pen lines and clean
  steps of light, but dark and muted, near-black up close, with worn plates, dark water and amber edges.
- **Why the first try looked childish:** candy colours, big empty flat shapes, and one thick outline on
  everything. Fine wear and thin parts (railings, masts, chains) are what make things look huge.
- **Lines cost no second drawing.** Every solid surface leaves its angle and distance in the picture's
  spare fourth channel, and one pass draws the line where that jumps. Lines fade with distance.
- **Walking machines stand where the old arches were.** Scenery for now: they can't be hit and don't
  walk. The rules of the Long March come next.
- **The flame stays coral**, as in the owner's picture, but paler, so only danger is a true red.
- **What you dodge is bone-pale and turns red on your line**, as before.
- **Cost:** 40 to 42 draw calls and 55k to 69k triangles, fewer than the painted look, but about 20%
  more work per pixel on a software renderer. `node scripts/look-cost.mjs` compares the two.
- **Web link for now, TestFlight later.** An app around the same web view would not draw any faster.

## The city that wakes up, and three worlds
Set by the owner: no shop, people freed one by one, one rumour at a time, few
worlds at first, nothing that feels earned by grinding, and a drawn look that is
"not childish". Agreed before building.

**The loop**
- **No prices.** Light wakes the city by itself. A titan's core becomes one of two
  ship parts. Everything else comes from people, and each brings one toy.
- **Anyone you free is safe at once**, even if you crash a second later.
- **One rumour at a time**, of up to three. The odds rise from 50 to 75 to 100%, so a
  rumour you follow always comes true by the third run.
- **One world at the start.** The first titan opens the portals. A world's own boss
  sleeps until enough of its people are home.
- **Test saves** (under More) never touch your own city.
- **Checked with automated careers:** about 94% of the first 20 runs bring something
  new. New things nearly stop after run 18. That is the next gap to fill.

**Three worlds, each with its own rule** (`realm.ts` for rules, `realmview.ts` for looks)
- **The Long March:** machines walk on a beat, and a ring shows where a foot will land
  for the whole swing. The Bellwether kneels, and you fly in through its heart.
- **The Drowned City:** one surface, two halves. Quiet and rich below, loud above, and
  leaping out is the reward. Darkness and hunters limit a dive, not a breath bar.
  The Low Choir can lose only a third of its health each time it opens.
- **The Standing Storm:** fly close to copper to charge, and let go near enemies.
  The Thunderhead hides, and only lightning shows it.
- **A stretch grows to fit its boss**, so no boss runs out of road.
- **How strong an enemy may get still follows the clock**, never your power.

**Home**
- **Home is the art team's painting with depth**, not a 3D town. Two aligned paintings,
  asleep and restored, blend part by part. `scripts/cut-city.py` rebuilds them.
- **Scenes change only behind full cloud.** A test covers it.

**Models**
- **The Low Choir and the Thunderhead are modelled the same way**, in moving
  pieces: wings that lift, jaws that part. The heart stays red, never white, so
  "glowing red" keeps one meaning.
- **Ships and enemies are modelled in Blender from the art team's drawings.** The
  outline gives the shape and the painting is the surface, so what is drawn is what
  flies. `scripts/models/` holds the scripts. The original sheets are never committed.
- **Each world has its own enemy shape:** sails in the Drowned City, horned eyes in the
  Storm. They play the same, so nothing has to be learned twice.
- **Flames fade near the camera** and hardly rise when you dive, so they never hide
  the way ahead. The owner asked for this.

## The harbour test (27 December)

The owner found the whole game "kinda mid", and gave a longer list of games they love.
Nearly all are about owning a place that grows. An outside review (Astra) agreed, and
argued that our first plan, a harbour with no flying, would have become an idle game.

**The one question:** does a short flight become something you want to repeat, because
of what you mean to do with the money?

- **The flight is the existing one, cut to about a minute.** No cards, no boss. What you
  fly with was bought before you left.
- **Pilots repeat your best trip, but only while you fly.** So hiring never replaces
  flying: flying better raises what every pilot brings. Turn back early or crash, and
  they turn back too. This is our answer to "paying to stop playing the fun part".
- **Nothing is handed out.** The city behind the boxes wakes only by what you pay for.
- **Three things compete for money:** pilots, the ship, and new routes. The review's own
  paper version had only pilots and decoration, where buying pilots first is always right,
  so there would have been nothing to decide.
- **One route pays double each day**, so where to fly is a decision too.
- **No clocks.** Nothing happens while you are away.
- **Prices come from flying each route with automated pilots.** Five kinds of owner all
  finish in about 20 to 30 trips. That shows balance, not fun.
- **Notes stay on the phone** and leave only if the owner copies them: sittings, trips,
  crashes, and what was bought.

**It passes if** the owner reopens it unasked on another day, weighs up what to buy, and
flies routes a pilot already covers. **It fails if** they wish they could skip the flying
or stop caring once the pilots are hired. If it fails, don't add to it. Test the Crew idea.
