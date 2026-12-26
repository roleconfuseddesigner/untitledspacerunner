// Pictures of the four demos. Usage: node scripts/look-demos.mjs <folder> demo:metres ...
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';
const { chromium } = createRequire(import.meta.url)('playwright');
const [out, ...shots] = process.argv.slice(2), port = Number(process.env.PORT ?? 4190);
mkdirSync(out, { recursive: true });
setTimeout(() => { console.log('Gave up after 85 s'); process.exit(1); }, 85_000).unref();
const server = await preview({ preview: { port, strictPort: true } });
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
const page = await (await browser.newContext({ viewport: { width: Number(process.env.WIDE ?? 430), height: Number(process.env.TALL ?? 932) }, hasTouch: true, isMobile: true, deviceScaleFactor: Number(process.env.SHARP ?? 1), serviceWorkers: 'block' })).newPage();
page.setDefaultTimeout(30_000);
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/ReadPixels|registration blocked/.test(m.text()) && console.log(m.text()));
page.on('pageerror', (e) => console.log(String(e)));
let open = '';
for (const shot of shots) {
  const [demo, metres, extra = ''] = shot.split(':'), look = process.env.LOOK ?? '';
  if (demo !== open) {
    await page.goto(`http://localhost:${port}/untitledspacerunner/demos/?debug&webgl2&seed=7${look}${demo === 'menu' ? '' : `&demo=${demo}`}`);
    await page.waitForFunction((d) => document.body.dataset.ready && (d === 'menu' || window.__game), demo);
    if (demo === 'core') await page.evaluate(() => window.__away());
    open = demo;
  }
  if (demo !== 'menu') await page.evaluate(([to, extra]) => {
    to = Number(to);
    const g = window.__game;

    if (extra === 'home') { g.time = 600; g.step(); for (let i = 0; i < 40; i++) g.step(); g.effects.length = 0; return; }
    if (extra.startsWith('late')) { g.time = Number(extra.slice(6) || 300); g.stage = 4; g.deep = 3; g.turns = 2; g.land = Number(extra[4] ?? 0); g.firepower = 20000; g.carried = 340; for (const id of ['rockets', 'laser', 'drones', 'blades']) for (let i = 0; i < 4; i++) g.gain({ sort: 'weapon', id }); g.gain({ sort: 'merge', id: 'rockets', with: 'blades' }); g.gain({ sort: 'gold', id: 'laser' }); g.gain({ sort: 'power', id: 'nova' }); g.gain({ sort: 'bonus', id: 'lens' }); g.gain({ sort: 'bonus', id: 'battery' }); g.leg = 9; g.phase = 'running'; g.choice = null; }
    // `thing-geyser-90` stops 90 m short of the first geyser past that point.
    if (extra.startsWith('thing-')) { const [, kind, away] = extra.split('-'); to = g.blocks.find((b) => b.kind === kind && b.s0 > to + 100 && g.inCave(b.s0) === 0).s0 - Number(away ?? 90) - 12; }
    if (extra === 'fork') { g.opened = [0, 4, 5]; for (let i = 0; i < 260; i++) { g.safe = 1; g.step(); if (g.phase === 'choosing') g.choose(0); } g.carried = 140; g.part(true); if (g.phase === 'choosing') g.choose(0); for (let i = 0; i < 420 && g.parting && g.parting.s - g.s > (Number(to) || 130); i++) g.step(); g.effects.length = 0; for (let i = 0; i < 9; i++) window.__view.draw(g, 0.016, true); g.pause(); document.getElementById('end').style.display = 'none'; return; }
    if (extra === 'end') { g.safe = 0; for (let i = 0; i < 9 && g.phase !== 'lost'; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 0; g.hurt('Rock', { x: g.x, y: g.y, d: 0 }); } return; }
    // Hands of cards: `cards-first`, `cards-power`, `cards-late` with a merge and a gold one.
    if (extra.startsWith('cards')) {
      g.freed = ['ines','seven','odile','brask','mirele','juno','ondra','pell','cass','teo','wren','marlow','dov','aune','ysolde','kit'].filter((f) => f !== 'cass' || extra === 'cards-four');
      if (extra !== 'cards-first') g.gain({ sort: 'weapon', id: 'rockets' });
      if (extra === 'cards-power') g.level = 1;
      if (extra === 'cards-late') { for (const [sort, id, n] of [['weapon', 'laser', 3], ['weapon', 'rockets', 2], ['bonus', 'powder', 3], ['bonus', 'magnet', 1], ['power', 'slow', 1]]) for (let i = 0; i < n; i++) g.gain({ sort, id }); g.level = 7; }
      if (extra === 'cards-four') { for (const id of ['blades', 'drones']) g.gain({ sort: 'weapon', id }); g.gain({ sort: 'bonus', id: 'battery' }); g.level = 4; }
      g.effects.length = 0; g.words.length = 0; g.levelUp(); return;
    }
    if (extra === 'pause') { for (const id of ['rockets', 'laser', 'drones']) for (let i = 0; i < 3; i++) g.gain({ sort: 'weapon', id }); g.gain({ sort: 'merge', id: 'rockets', with: 'laser' }); g.gain({ sort: 'bonus', id: 'lens' }); g.gain({ sort: 'power', id: 'ram' }); for (let i = 0; i < 90; i++) g.step(); document.getElementById('pause').click(); return; }
    if (extra === 'armour') { g.worn = { hull: 'halberd', wings: 'reliquary', engine: 'bastion' }; window.__view.wear(g.worn); for (const id of ['rockets', 'laser']) for (let i = 0; i < 3; i++) g.gain({ sort: 'weapon', id }); while (g.s < to) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.hull = 3; g.x = 0; g.y = 20; g.step(); } g.safe = 0; g.foes = []; g.bullets = []; g.effects.length = 0; return; }
    // `world4`: turned off into that land, then flown to the metres you ask for. `boss4-2.5`: that land's own boss, that long after the drums start.
    // `leap4-3` and `plunge4-3`: that many steps after you break the surface, on the way up or down.
    const [, cross, after] = extra.match(/^(leap|plunge)\d+-(\d+)/) ?? []; if (cross) extra = extra.replace('leap', 'deep').replace('plunge', 'high').split('-')[0];
    // `deep4` and `high4`: the same, held under or over the water. `boss4-9-low` watches it from below.
    const low = extra.startsWith('deep') || extra.endsWith('-low'), high = extra.startsWith('high'); extra = extra.replace(/^(deep|high)/, 'world').replace('-low', '');
    if (/^(world|boss)\d/.test(extra)) {
      const land = Number(extra.match(/\d+/)[0]), step = () => { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.hull = 3; g.x = 0; g.y = low ? 2 : 20; g.vx = g.vy = 0; g.step(); g.effects.length = 0; };
      g.time = Math.max(g.time, 90); g.still = []; g.hunt = extra.startsWith('boss') ? land : null; g.onto(land ? { x: 0, y: 0, land } : null);
      if (extra.startsWith('boss')) {
        const wait = Number(extra.split('-')[1] ?? 4); g.s = g.length * 0.615 + 5;
        for (let i = 0; i < 1200 && !(g.coming > 0); i++) step();
        for (let t = g.time; g.time < t + (extra.split('-')[2] ? 0 : wait);) { step(); if (Math.round(g.time * 60) % 12 === 0) window.__view.draw(g, 0.2, true); }
        // `boss0-1.2-inside`: that long into one part of the fight.
        const part = extra.split('-')[2];
        if (part) { for (let i = 0; i < 9000 && g.realm.boss.stage !== part; i++) { step(); const e = g.boss; if (e && !e.shut) e.hp -= e.max * 0.002; } for (let t = g.time; g.time < t + wait;) { step(); if (Math.round(g.time * 60) % 6 === 0) window.__view.draw(g, 0.1, true); } }
        g.safe = 0; return;
      }
      window.__view.reset(g);
    }
    // `dive` and `climb`: halfway through a hard pull down or up, to see what the flame hides.
    if (extra === 'dive' || extra === 'climb') { const way = extra === 'dive' ? -1 : 1; for (let i = 0; i < 9000 && g.s < to; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.hull = 3; g.x = 0; g.y = 20; g.step(); g.effects.length = 0; } g.y = 22 - way * 14; for (let i = 0; i < 22; i++) { g.drag(0, way * 1.3); g.step(); window.__view.draw(g, 1 / 60, true); } return; }
    // `coming-1.4`: that long after the titan is first seen. `last`: one shield left.
    if (extra.startsWith('coming-') || extra === 'last') {
      const go = (stop) => { for (let i = 0; i < 60 * 200 && !stop(); i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 0.2; g.hull = 3; g.x = 0; g.y = 20; g.vx = g.vy = 0; g.step(); if (i % 30 === 0) window.__view.draw(g, 0.02, false); g.effects.length = 0; } };
      if (extra === 'last') { go(() => g.s > to); g.hull = 1; g.safe = 0; return; }
      const [, wait] = extra.split('-'); go(() => g.coming > 0); go(() => g.coming === 0 || g.coming > Number(wait)); if (g.coming === 0) { const t = g.time; go(() => g.time > t + Number(wait) - 2.85); } g.safe = 9; return;
    }
    // `seam-0.6`: that long after you start shooting one. `surge`: a streak of kills has lit your guns.
    if (extra.startsWith('set-')) { const set = extra.slice(4); g.worn = { hull: set, wings: set, engine: set }; window.__view.wear(g.worn); for (const id of ['rockets', 'laser', 'blades']) for (let i = 0; i < 3; i++) g.gain({ sort: 'weapon', id }); g.gain({ sort: 'gold', id: 'laser' }); extra = 'still'; }
    if (extra === 'relic') { for (let i = 0; i < 9e3 && g.s < to; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.x = 0; g.y = 20; g.step(); g.effects.length = 0; } g.foes = []; const e = g.add('titan', 6, 26); e.d = 74; g.strike(e, e.max * 2, { x: e.x, y: e.y, d: e.d }); for (let i = 0; i < 18; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 0; g.hull = 3; g.step(); window.__view.sparks.hear(g); g.effects.length = 0; } return; }
    if (extra.startsWith('seam') || extra === 'surge') {
      const go = (stop, aim) => { for (let i = 0; i < 60 * 90 && !stop(); i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 1; const m = aim && g.seams.find((o) => o.left > 0 && o.s > g.s + 8 && o.s < g.s + 150); g.x = m ? m.x * 0.94 : 0; g.y = m ? m.y : 18; g.vx = g.vy = 0; g.step(); window.__view.sparks.hear(g); if (i % 20 === 0) window.__view.draw(g, 0.02, false); g.effects.length = 0; } };
      go(() => g.s > to);
      if (extra === 'surge') { g.streak = 0.999; g.surgeRest = 0; g.flock('mite', 5); go(() => g.surge > 0); const t = g.time; go(() => g.time > t + 0.5); return; }
      go(() => g.drops.length > 0, true); const t = g.time; go(() => g.time > t + Number(extra.split('-')[1] ?? 0.3), true); return;
    }
    // A simple autopilot: head for the roomiest nearby spot.
    for (let t = 0; t < 9000 && (g.s < to || extra === 'stone') && !['won', 'lost'].includes(g.phase); t++) {
      if (g.phase === 'paused') g.resume();
      if (g.phase === 'choosing') { if (extra === 'ask') break; g.choose(Math.min(1, g.choice.options.length - 1)); }
      if (t % 10 === 0) {
        let best = -1, aim = [g.x, g.y];
        for (let x = -24; x <= 24; x += 4) for (let y = 6; y <= 32; y += 4) {
          let room = 9;
          for (const d of [12, 30, 48, 66]) room = Math.min(room, g.room(x, y, g.s + d).gap, g.half(g.s + d) - Math.abs(x));
          const c = room - Math.hypot(x - g.x, y - g.y) * 0.12 - Math.abs(y - 18) * 0.04;
          if (c > best) { best = c; aim = [x, y]; }
        }
        const r = g.runes?.find((o) => !o.lit && o.s > g.s && o.s < g.s + 110);
        const p = g.pickups?.find((o) => !o.gone && o.s > g.s && o.s < g.s + 170);
        g.aim_ = r ? [r.x, r.y] : p ? [p.x, p.y] : aim;
      }
      g.hull = g.pickups ? 3 : 4; g.safe = Math.max(g.safe, 0.02);
      if (low) g.aim_[1] = Math.min(g.aim_[1], 0);
      if (high) g.aim_[1] = Math.max(g.aim_[1], 24);
      g.drag((g.aim_[0] - g.x) * 0.06, (g.aim_[1] - g.y) * 0.06);
      if (extra === 'cash' && g.s > to - 14) { g.double(); extra = ''; }
      if (extra === 'ring' && g.s > to - 22) { g.flick(0, 1); extra = ''; }
      if (extra === 'hurt' && g.s > to - 8) { g.safe = 0; g.hurt('A charger', { x: g.x + 2, y: g.y + 1, d: 0 }); extra = 'x'; }
      if (extra === 'flip' && g.s > to - 14) { g.flick(0, 1); extra = 'still'; }
      if (extra === 'whip' && g.s > to - 22) g.drag(1.5, 0.5);
      if (extra === 'stone' && g.s > to) { const b = g.blocks.find((o) => o.s0 > g.s + 40 && o.s0 < g.s + 110); if (b) { g.x = (Math.max(b.x0, -20) + Math.min(b.x1, 20)) / 2; g.y = Math.min(24, (b.y0 + Math.min(b.y1, 40)) / 2); g.vx = g.vy = 0; g.step(); g.effects.length = 0; g.pause(); g.phase = 'paused'; window.__view.draw(g, 0.016, true); document.getElementById('end').style.display = 'none'; break; } }
      g.step();
      if (t % 4 === 0) window.__view.sparks.hear(g);
      g.effects.length = 0;
    }
    if (cross) {
      for (let i = 0, n = 0; i < 200 && n <= Number(after); i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; const was = g.y < 15; g.drag(0, cross === 'leap' ? 1.1 : -1.1); g.step(); if (n || was !== g.y < 15) n++; window.__view.draw(g, 1 / 60, true); g.effects.length = 0; }
      extra = 'still';
    }
    // Hold still on the way in, to look at one thing.
    // `crowd0`, `crowd4`, `crowd5`: one of each enemy, close up, in that world.
    if (extra.startsWith('crowd')) {
      if (g.phase === 'choosing') g.choose(0);
      const land = Number(extra.slice(5)); if (land !== g.land) g.onto({ x: 0, y: 0, land });
      for (let i = 0; i < 60; i++) { if (g.phase === 'choosing') g.choose(0); g.safe = 9; g.x = 0; g.y = 24; g.step(); g.effects.length = 0; }
      g.foes = []; g.bullets = []; g.shots = []; g.pickups = [];
      for (const [k, x, y, d] of [['mite', -6, 32, 22], ['mite', 1, 36, 26], ['mite', 9, 41, 40], ['gunner', 7, 30, 24], ['gunner', -10, 42, 44], ['ram', -4, 24, 20]]) Object.assign(g.add(k, x, y), { x, y, d, vx: 0 });
      for (let i = 0; i < 6; i++) window.__view.draw(g, 0.016, true); g.pause(); document.head.insertAdjacentHTML('beforeend', '<style>#end { display: none !important } #app::after, .choosing::after, .choosing::before { display: none !important }</style>');
    }
    if (extra.startsWith('thing-') || extra === 'still') { if (g.phase === 'choosing') g.choose(0); g.foes = []; g.bullets = []; g.blame = null; for (let i = 0; i < (cross ? 0 : 20); i++) window.__view.draw(g, 0.016, true); g.pause(); document.getElementById('end').style.display = 'none'; } else document.getElementById('end').style.display = '';
  }, [Number(metres), extra]);
  if (/^(set|relic|seam|surge|armour|coming|last|pause|end|thing-|fork|still|cards|flip|late)/.test(extra)) open = '';
  // A few real frames, so sparks and the camera settle.
  await page.waitForTimeout(demo === 'menu' ? 300 : 700);
  if (process.env.COST) console.log(shot, await page.evaluate(() => { const { drawCalls, triangles } = window.__view.renderer.info.render; return `${drawCalls} calls, ${triangles} triangles`; }));
  await page.screenshot({ path: `${out}/${shot.replace(/:/g, '-')}.png` });
}
writeFileSync(`${out}/done.txt`, 'ok');
await browser.close();
await server.close();
process.exit(0);
