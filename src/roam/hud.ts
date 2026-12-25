import { TapGuard } from '../ui/levelup';
import { HOME, LAIR, nearestCopy, type Spot } from './planet';
import { IDS, LEARN, MAX_COPIES, PARTS, type Build, type PartId } from './parts';
import { HULL, type Roam } from './roam';

/** One small line drawing each, on a 24 by 24 grid. */
const DRAWINGS: Record<PartId, string> = {
  ember: 'M12 2.5c1 4 5.5 6 5.5 11.5a5.5 5.5 0 0 1-11 0c0-3 1.7-4 2.2-6.5 1.6.8 2.3 2 2.3 3.5 1.6-2 1.6-5 1-8.5z',
  undertow: 'M12 12a2 2 0 1 1 2-2c0 3-2 5-5 5s-5-3-5-6 3-6.5 8-6.5 9 4 9 9-4 9-9 9',
  keg: 'M7 6h10l1.5 6L17 18H7l-1.5-6zM6 9.5h12M6 14.5h12M12 6V3l3-1',
  moons: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M4 8.5a2 2 0 1 0 0 4 2 2 0 1 0 0-4M20 11.5a2 2 0 1 0 0 4 2 2 0 1 0 0-4M5 7c2-3 5-4 8-4M19 17c-2 3-5 4-8 4',
  ricochet: 'M3 20 9 6l5 11 6-13M20 9V4l-4.5 2',
  thief: 'M8 21v-6L4 10V6M12 21v-6V4M16 21v-6l4-5V6M8 15h8',
  bowling: 'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M2 9h3M1 12h4M2 15h3M19 5l3-2M20 12h3M19 19l3 2',
  meteor: 'M9 12a5 5 0 1 0 0 10 5 5 0 1 0 0-10M13 13l8-11M10 11l5-7M15 16l5-6',
  arc: 'M13.5 2 6 13h5l-1.5 9L18 10h-5.5z',
  hearts: 'M12 20 4 11.5C1.5 8 5 4 8.5 5.5L12 8l3.5-2.5C19 4 22.5 8 20 11.5z',
  star: 'M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 1.5V5M12 19v3.5M1.5 12H5M19 12h3.5M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
  turncoat: 'M6 22V3h11l-3 4 3 4H6M3 22h6',
  frost: 'M12 2v20M3.5 7l17 10M20.5 7l-17 10M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5',
  echo: 'm12 4 4 9-4-2-4 2zM12 11l4 9-4-2-4 2z',
};
const paint = (id: PartId): string => `style="--path:#${PARTS[id].colour.toString(16).padStart(6, '0')}"`;
const icon = (id: PartId): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${DRAWINGS[id]}"/></svg>`;
const pips = (n: number): string => `<span class="pips">${Array.from({ length: MAX_COPIES }, (_, i) => `<b class="gem${i < n ? '' : ' gone'}"></b>`).join('')}</span>`;
const chips = (b: Build): string => IDS.filter((id) => b[id] > 0).map((id) => `<div class="chip" ${paint(id)} role="img" aria-label="${PARTS[id].name}, ${b[id]}">${icon(id)}${pips(b[id])}</div>`).join('');

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const THREATS = 7;

/** Everything flat on the glass: numbers, warnings, cards and screens. */
export class RoamHud {
  readonly pause = $('pause');
  readonly goHome = $('gohome');
  readonly mute = $('mute');
  private readonly guard = new TapGuard();
  private readonly marks: HTMLElement[] = [];
  private said = new Map<HTMLElement, string>();
  private noteLeft = 0;
  private cardsFor = '';
  private lastHull = HULL;

  constructor(private readonly onPick: (index: number) => void) {
    $('marks').innerHTML = `${'<i class="threat"></i>'.repeat(THREATS)}${'<i class="place"><b></b><span></span></i>'.repeat(4)}`;
    this.marks.push(...($('marks').children as unknown as HTMLElement[]));
    const root = $('levelup');
    const indexOf = (e: Element | null): number => Number(e?.closest<HTMLElement>('[data-index]')?.dataset.index ?? -1);
    root.addEventListener('pointerdown', (e) => {
      const i = indexOf(e.target as Element);
      if (i >= 0) this.guard.down(e.pointerId, i, e.clientX, e.clientY, e.timeStamp);
    });
    root.addEventListener('pointerup', (e) => {
      const i = this.guard.up(e.pointerId, indexOf(document.elementFromPoint(e.clientX, e.clientY)), e.clientX, e.clientY);
      if (i !== null) this.onPick(i);
    });
    root.addEventListener('pointercancel', () => this.guard.cancel());
    root.addEventListener('click', (e) => {
      const i = indexOf(e.target as Element);
      if (e.detail === 0 && i >= 0) this.onPick(i);
    });
  }

  /** Only touches the page when something changed. */
  private html(el: HTMLElement, text: string): void {
    if (this.said.get(el) === text) return;
    this.said.set(el, text);
    el.innerHTML = text;
  }

  cards(g: Roam, now: number): void {
    const key = g.phase === 'choosing' ? `${g.level}:${g.offers.join()}:${IDS.map((i) => g.build[i]).join('')}` : '';
    if (key === this.cardsFor) return;
    this.cardsFor = key;
    $('levelup').hidden = !key;
    if (!key) return;
    this.guard.open(now);
    $('cards').innerHTML = g.offers.map((id, i) => {
      const have = g.build[id];
      return `<button type="button" class="card" data-index="${i}" ${paint(id)}>${icon(id)}<strong>${PARTS[id].name}</strong>${pips(have + 1)}<span class="effect">${have ? PARTS[id].again : PARTS[id].does}</span></button>`;
    }).join('');
  }

  update(g: Roam, yaw: number, dt: number, fps: string): void {
    this.html($('hull'), Array.from({ length: HULL }, (_, i) => `<b class="gem${i < g.hull ? '' : ' gone'}"></b>`).join(''));
    if (g.hull < this.lastHull) $('hull').animate([{ transform: 'scale(1.5)' }, { transform: 'none' }], 300);
    this.lastHull = g.hull;
    ($('xp').firstElementChild as HTMLElement).style.transform = `scaleX(${Math.min(1, g.shards / g.needed)})`;
    this.html($('loot').lastElementChild as HTMLElement, String(g.loot));
    this.html($('fitted'), chips(g.build));
    this.html($('fps'), fps);
    const boss = g.enemies.find((e) => e.kind === 'warden');
    const near = !!boss && Math.hypot(boss.x - g.x, boss.z - g.z) < 210;
    $('boss').hidden = !near;
    if (near) ($('boss').querySelector('i') as HTMLElement).style.transform = `scaleX(${Math.max(0, boss.hp / boss.max)})`;
    $('count').hidden = g.homing <= 0;
    this.html($('count'), g.homing > 0 ? `${Math.ceil(g.homing)}` : '');
    $('gohome').classList.toggle('busy', g.homing > 0);
    this.html($('hint'), g.phase !== 'running' || g.career.bank > 0 || g.time > 9 ? '' : g.time < 5 ? 'Slide your thumb to fly' : 'Flick to dodge');

    const note = g.notes.shift();
    if (note) {
      const [, strong, span] = [...$('note').children];
      strong!.textContent = note.title;
      span!.textContent = note.detail;
      this.noteLeft = 2.8;
    }
    this.noteLeft -= dt;
    $('note').classList.toggle('on', this.noteLeft > 0);
    this.point(g, yaw);
  }

  /** Marks at the edge of the glass: red for danger, words for places. */
  private point(g: Roam, yaw: number): void {
    const app = $('app');
    const w = app.clientWidth, h = app.clientHeight;
    const cx = w / 2, cy = h * 0.61;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    const show = g.phase === 'running';
    const edge = (x: number, z: number, inset: number): { x: number; y: number; turn: number } => {
      // Turned to match the camera: right is right, ahead is up.
      const a = x * c + z * s, b = -x * s + z * c;
      // Leaves room for the home button in the corner.
      const foot = a > 60 && inset > 20 ? 118 : 46;
      const k = Math.min((cx - inset) / Math.max(0.001, Math.abs(a)), (b < 0 ? cy - 130 : h - cy - foot) / Math.max(0.001, Math.abs(b)));
      return { x: cx + a * k, y: cy + b * k, turn: Math.atan2(a, -b) };
    };
    const move = (el: HTMLElement, p: { x: number; y: number; turn: number }): void => {
      el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.turn}rad)`;
    };
    // The closest danger you can't see, once for each direction.
    const taken = new Map<number, { d: number; x: number; z: number }>();
    if (show) {
      for (const e of [...g.enemies, ...g.bullets]) {
        if ('friend' in e && e.friend > 0) continue;
        const x = e.x - g.x, z = e.z - g.z, d = Math.hypot(x, z);
        const a = x * c + z * s, b = -x * s + z * c;
        const seen = b < 0 ? Math.abs(a) < 24 - b * 0.42 : Math.abs(a) < 23 - b * 0.3 && b < 24;
        if (d > 78 || seen) continue;
        const slot = Math.round((Math.atan2(a, -b) / 6.283) * 12);
        const was = taken.get(slot);
        if (!was || d < was.d) taken.set(slot, { d, x, z });
      }
    }
    const near = [...taken.values()].sort((p, q) => p.d - q.d);
    for (let i = 0; i < THREATS; i++) {
      const el = this.marks[i]!, t = near[i];
      el.style.opacity = t ? String(Math.min(1, 1.25 - t.d / 78)) : '0';
      if (t) move(el, edge(t.x, t.z, 12));
    }
    const places: { name: string; at: Spot; kind: string }[] = [];
    if (show) {
      if (g.fromHome > 60) places.push({ name: 'Home', at: nearestCopy(HOME, g), kind: 'home' });
      const lair = nearestCopy(LAIR, g);
      const far = (p: Spot): number => Math.hypot(p.x - g.x, p.z - g.z);
      if (!g.wardenDown && far(lair) > 200) places.push({ name: '?', at: lair, kind: 'lair' });
      // Treasure only calls once you are near enough to have found it.
      const chests = [...g.chests].sort((p, q) => far(nearestCopy(p, g)) - far(nearestCopy(q, g)));
      for (const chest of chests) {
        if (places.length > 2) break;
        const at = nearestCopy(chest, g);
        if (!chest.open && far(at) < (chest.hollow ? 300 : 520) && far(at) > 45) places.push({ name: chest.hollow ? 'Signal' : 'Treasure', at, kind: chest.hollow ? 'odd' : 'gold' });
      }
    }
    const used: { x: number; y: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const el = this.marks[THREATS + i]!, p = places[i];
      el.style.opacity = p ? '1' : '0';
      if (!p) continue;
      el.dataset.kind = p.kind;
      const d = Math.hypot(p.at.x - g.x, p.at.z - g.z);
      const label = el.lastElementChild as HTMLElement;
      this.html(label, `${p.name}<small>${d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`}</small>`);
      const at = edge(p.at.x - g.x, p.at.z - g.z, 36);
      // Two places the same way: stack their words instead of overlapping.
      const way = at.y > cy ? -42 : 42;
      for (let n = 0; n < 3 && used.some((u) => Math.abs(u.x - at.x) < 74 && Math.abs(u.y - at.y) < 42); n++) at.y += way;
      used.push(at);
      move(el, at);
      // Words stay upright, whichever way the mark points.
      label.style.transform = `translate(-50%, -50%) rotate(${-at.turn}rad)`;
    }
  }

  screen(g: Roam, sound: boolean): void {
    const { phase, career } = g;
    const over = phase === 'home' || phase === 'dead';
    const screen = $('screen');
    screen.dataset.phase = phase === 'dead' ? 'crashed' : phase === 'home' ? 'safe' : phase;
    screen.classList.toggle('off', phase === 'running' || phase === 'choosing');
    $('hud').classList.toggle('away', over || phase === 'ready');
    this.html($('why'), '');
    this.html($('result'), phase === 'home' ? 'Home safe' : phase === 'dead' ? 'Ship lost' : phase === 'paused' ? 'Paused' : '');
    const next = LEARN.find((l) => l.at > career.bank);
    this.html($('stats'), over
      ? `<div><strong>${g.kept}</strong>${phase === 'home' ? 'loot brought home' : `of ${g.loot} loot saved`}</div><div><strong>${clock(g.time)}</strong>out there</div><div><strong>${g.kills}</strong>destroyed</div>`
      : '');
    const fitted = chips(career.ship);
    const ship = phase === 'dead' ? '<p>This ship and its parts are gone.</p>'
      : fitted && phase !== 'paused' ? `<p>${phase === 'home' ? 'Your ship keeps its parts' : 'Your ship'}</p><div class="row">${fitted}</div>` : '';
    const found = phase === 'home' ? LEARN.filter((l) => l.at <= career.bank && l.at > career.bank - g.kept) : [];
    const news = found.map((l) => `<p class="found">Discovered: ${PARTS[l.id].name}</p>`).join('');
    this.html($('kept'), ship + news + (phase === 'paused' ? '' : over || career.bank > 0 ? (next ? `<p>${next.at - career.bank} more loot to discover a new part</p>` : '') : ''));
    this.html($('how'), phase === 'ready' && career.bank === 0 && career.trips === 0 ? 'Explore. Grow strange. Get home alive.' : '');
    this.html($('prompt'), phase === 'ready' ? 'Tap to fly' : phase === 'paused' ? 'Tap to carry on' : phase === 'home' ? 'Tap to go again' : 'Tap for a new ship');
    this.mute.hidden = phase !== 'paused' && phase !== 'ready';
    this.html(this.mute, sound ? 'Sound on' : 'Sound off');
  }

  fail(title: string, prompt: string): void {
    const screen = $('screen');
    screen.dataset.phase = 'failed';
    screen.classList.remove('off');
    this.html($('result'), title);
    this.html($('prompt'), prompt);
  }
}
