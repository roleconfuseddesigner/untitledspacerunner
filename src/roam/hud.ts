import { TapGuard } from '../ui/levelup';
import type * as THREE from 'three/webgpu';
import { Vector3 } from 'three/webgpu';
import { RING, short, TOWER } from './planet';
import { IDS, LEARN, MAX_COPIES, PARTS, type Build, type PartId } from './parts';
import { DRIVE_SECONDS, HULL, type Roam } from './roam';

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
  flint: 'M4 20 14 10l5 5-5 5zM14 10V6M18 8l2.5-2.5M19 12h3M10 8 8 5',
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

/** Marks for the ring home and the best treasure ahead. */
const MARKS = 3;
const spot = new Vector3();

/** Everything flat on the glass: numbers, warnings, cards and screens. */
export class RoamHud {
  readonly pause = $('pause');
  readonly mute = $('mute');
  readonly steering = $('steering');
  private readonly guard = new TapGuard();
  private readonly marks: HTMLElement[] = [];
  private said = new Map<HTMLElement, string>();
  private noteLeft = 0;
  private cardsFor = '';
  private lastHull = HULL;
  private lastMultiplier = 1;
  private cores: number[] | null = null;

  constructor(private readonly onPick: (index: number) => void) {
    $('marks').innerHTML = '<i class="place"><b></b><span></span></i>'.repeat(MARKS);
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
    $('levelup-title').textContent = g.worth > 1 ? 'Core claimed: double upgrade' : 'Level up';
    $('cards').innerHTML = g.offers.map((id, i) => {
      const have = g.build[id];
      return `<button type="button" class="card" data-index="${i}" ${paint(id)}>${icon(id)}<strong>${PARTS[id].name}</strong>${pips(Math.min(MAX_COPIES, have + g.worth))}<span class="effect">${have ? PARTS[id].again : PARTS[id].does}</span></button>`;
    }).join('');
  }

  update(g: Roam, camera: THREE.PerspectiveCamera, dt: number, fps: string): void {
    this.html($('hull'), Array.from({ length: HULL }, (_, i) => `<b class="gem${i < g.hull ? '' : ' gone'}"></b>`).join(''));
    if (g.hull < this.lastHull) $('hull').animate([{ transform: 'scale(1.5)' }, { transform: 'none' }], 300);
    this.lastHull = g.hull;
    ($('xp').firstElementChild as HTMLElement).style.transform = `scaleX(${Math.min(1, g.shards / g.needed)})`;
    this.html($('loot').lastElementChild as HTMLElement, String(g.loot));
    this.html($('fitted'), chips(g.build));
    this.html($('fps'), fps);
    const boss = g.enemies.find((e) => e.kind === 'warden');
    $('boss').hidden = !boss || boss.d > 260;
    if (boss) ($('boss').querySelector('i') as HTMLElement).style.transform = `scaleX(${Math.max(0, boss.hp / boss.max)})`;
    // Risk: the number says what every shard is worth right now.
    const heat = $('heat');
    heat.classList.toggle('drive', g.drive > 0);
    this.html(heat.firstElementChild as HTMLElement, g.drive > 0 ? 'Overdrive' : `x${g.multiplier}`);
    // Four stones, one for each step of the multiplier.
    [...heat.querySelectorAll<HTMLElement>('i')].forEach((e, i) => e.style.setProperty('--full', `${Math.round(Math.min(1, Math.max(0, (g.drive > 0 ? (g.drive / DRIVE_SECONDS) * 100 : g.heat) / 25 - i)) * 100)}%`));
    if (g.multiplier > this.lastMultiplier) heat.animate([{ transform: 'translateX(-50%) scale(1.45)' }, { transform: 'translateX(-50%)' }], 260);
    this.lastMultiplier = g.multiplier;
    this.html($('hint'), this.hint(g));

    const note = g.notes.shift();
    if (note) {
      const [, strong, span] = [...$('note').children];
      strong!.textContent = note.title;
      span!.textContent = note.detail;
      this.noteLeft = 2.8;
    }
    this.noteLeft -= dt;
    $('note').classList.toggle('on', this.noteLeft > 0);
    this.point(g, camera);
  }

  /** One short line at a time, and only while it is news. */
  private hint(g: Roam): string {
    if (g.phase !== 'running') return '';
    if (g.latched > 0) return 'Flick and let go to shake them off';
    if (g.career.bank > 0 || g.career.trips > 0) return '';
    if (g.time < 4) return 'Slide to move. Hold to one side to turn';
    if (g.time < 8) return 'Flick and let go to roll';
    if (g.time > 11 && g.time < 16) return 'Fly close to rock. Shards are worth more';
    return '';
  }

  /** Names the ring home, and the best treasure still ahead of you. */
  private point(g: Roam, camera: THREE.PerspectiveCamera): void {
    const app = $('app'), w = app.clientWidth, h = app.clientHeight;
    const list: { name: string; kind: string; x: number; y: number; z: number; d: number }[] = [];
    const add = (name: string, kind: string, p: { x: number; y: number; s: number }, most: number, up: number): void => {
      const x = short(p.x - g.x), z = -short(p.s - g.s), d = Math.hypot(x, z);
      if (d < most && d > 30) list.push({ name, kind, x, y: p.y + up, z, d });
    };
    if (g.phase === 'running') {
      add('Home', 'home', RING, g.flown > 900 ? Infinity : 0, RING.r + 8);
      if (g.asleep) add('Warden', 'foe', TOWER, 1700, 52);
      const { prizes } = g.planet;
      const cores = this.cores ??= prizes.flatMap((p, i) => (p.kind === 'core' || p.kind === 'echo' ? [i] : []));
      const far = (i: number): number => Math.hypot(short(prizes[i]!.x - g.x), short(prizes[i]!.s - g.s));
      const best = cores.filter((i) => !g.taken.has(i)).sort((a, b) => far(a) - far(b))[0];
      if (best !== undefined) add(prizes[best]!.kind === 'core' ? 'Core' : 'Signal', prizes[best]!.kind === 'core' ? 'gold' : 'odd', prizes[best]!, 1100, 7);
    }
    this.marks.forEach((el, i) => {
      const p = list[i];
      el.style.opacity = p ? '1' : '0';
      if (!p) return;
      // Behind you, it waits at the edge you should turn towards.
      const right = p.x * Math.cos(g.heading) + p.z * Math.sin(g.heading), ahead = p.x * Math.sin(g.heading) - p.z * Math.cos(g.heading);
      spot.set(p.x, p.y, p.z).project(camera);
      const behind = ahead < 20;
      const px = behind ? (right > 0 ? w * 2 : -w) : (spot.x * 0.5 + 0.5) * w, py = behind ? h * (0.3 + 0.07 * i) : (0.5 - spot.y * 0.5) * h;
      const at = { x: Math.min(w - 40, Math.max(40, px)), y: Math.min(h * 0.75, Math.max(170, py)) };
      el.dataset.kind = p.kind;
      this.html(el.lastElementChild as HTMLElement, `${p.name}<small>${Math.round(p.d / 10) * 10} m</small>`);
      el.style.transform = `translate(${at.x}px, ${at.y}px)`;
      // Points down at it, or sideways when it is off the glass.
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${px < 40 ? 90 : px > w - 40 ? -90 : 0}deg)`;
    });
  }

  screen(g: Roam, sound: boolean, steering: string): void {
    const { phase, career } = g;
    const over = phase === 'home' || phase === 'dead';
    const screen = $('screen');
    screen.dataset.phase = phase === 'dead' ? 'crashed' : phase === 'home' ? 'safe' : phase;
    screen.classList.toggle('off', phase === 'running' || phase === 'choosing');
    $('hud').classList.toggle('away', over || phase === 'ready');
    this.html($('why'), '');
    this.html($('result'), phase === 'home' ? (g.laps > 0 ? 'Home, Warden down' : 'Home safe') : phase === 'dead' ? 'Ship lost' : phase === 'paused' ? 'Paused' : '');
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
    this.html($('how'), phase === 'ready' && career.bank === 0 && career.trips === 0 ? 'Take risks. Get strong. Get home.' : '');
    this.html($('prompt'), phase === 'ready' ? 'Tap to fly' : phase === 'paused' ? 'Tap to carry on' : phase === 'home' ? 'Tap to go again' : 'Tap for a new ship');
    this.mute.hidden = phase !== 'paused' && phase !== 'ready';
    $('heat').hidden = phase === 'paused';
    this.steering.hidden = this.mute.hidden;
    this.html(this.steering, `Steering: ${steering}`);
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
