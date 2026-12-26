// Runs in a browser page. Paints every card picture and every piece of paper with code.
import { Ship } from '/src/render/ship.ts';
import { MACHINES } from '/src/demos/view.ts';
import { town } from '/scripts/cards/people.js';

// ---- Tools ----
let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const R = (a, b) => a + (b - a) * rnd(), pick = (a) => a[Math.floor(rnd() * a.length)];
const hash = (s) => [...s].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
const TAU = Math.PI * 2, W = 680, H = 660;
const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const mixc = (a, b, k) => { const p = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)), [x, y] = [p(a), p(b)]; return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`; };

/** A dry brush: many hairs, each starting and stopping where it likes. */
function brush(c, x0, y0, x1, y1, w, col, { dry = 0.5, bend = 0, taper = 0.6, alpha = 1 } = {}) {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, n = Math.max(4, Math.round(w / 3.2));
  c.strokeStyle = col; c.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const o = ((i + 0.5) / n - 0.5) * w, a = R(0, dry * 0.4), b = 1 - R(0, dry * 0.55);
    c.globalAlpha = alpha * R(0.65, 1); c.lineWidth = (w / n) * R(1.1, 2.3); c.beginPath();
    for (let k = 0; k <= 14; k++) {
      const t = a + ((b - a) * k) / 14, s = o * (1 - taper + taper * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) ** 0.6) + bend * Math.sin(Math.PI * t);
      c.lineTo(x0 + dx * t + nx * s, y0 + dy * t + ny * s);
    }
    c.stroke();
  }
  c.globalAlpha = 1;
}
/** One clean cut, thick in the middle and sharp at both ends. */
function slash(c, x0, y0, x1, y1, w, col, bend = 0, fat = 0.5) {
  const mx = x0 + (x1 - x0) * fat, my = y0 + (y1 - y0) * fat, l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
  c.fillStyle = col; c.beginPath(); c.moveTo(x0, y0);
  c.quadraticCurveTo(mx + nx * (bend + w), my + ny * (bend + w), x1, y1);
  c.quadraticCurveTo(mx + nx * (bend - w), my + ny * (bend - w), x0, y0); c.fill();
}
function poly(c, pts, col) { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y]) => c.lineTo(x, y)); c.closePath(); c.fill(); }
function glow(c, x, y, r, col, a = 1) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, `${col}00`); c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2); c.globalAlpha = 1; }
/** A flat, painted flare with uneven points. */
function star(c, x, y, r, col, n = 9, deep = 0.35, turn = 0) { const p = []; for (let i = 0; i < n * 2; i++) { const a = turn + (i / (n * 2)) * TAU, k = i % 2 ? r * deep * R(0.8, 1.2) : r * R(0.7, 1.15); p.push([x + Math.cos(a) * k, y + Math.sin(a) * k]); } poly(c, p, col); }
function sparkle(c, x, y, r, col) { poly(c, [[0, -1], [0.14, -0.14], [1, 0], [0.14, 0.14], [0, 1], [-0.14, 0.14], [-1, 0], [-0.14, -0.14]].map(([a, b]) => [x + a * r, y + b * r]), col); }
function cloud(c, x, y, w, col, shade) {
  for (const [k, tone] of [[0, shade], [1, col]]) { c.fillStyle = tone; for (let i = 0; i < 9; i++) { const t = i / 8 - 0.5; c.beginPath(); c.arc(x + t * w + R(-9, 9), y - Math.cos(t * Math.PI) * w * 0.13 + (k ? -w * 0.035 : w * 0.03) + R(-5, 5), w * R(0.09, 0.15) * (1 - Math.abs(t) * 0.7), 0, TAU); c.fill(); } }
}

// ---- Solid things: flat faces, three tones, an ink line and a sunlit edge ----
const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const turned = ([x, y, z], [yaw, pitch, roll]) => { let a = Math.cos(yaw), b = Math.sin(yaw); [x, z] = [x * a + z * b, z * a - x * b]; a = Math.cos(pitch); b = Math.sin(pitch); [y, z] = [y * a - z * b, z * a + y * b]; a = Math.cos(roll); b = Math.sin(roll); return [x * a - y * b, y * a + x * b, z]; };
/** Turns a profile round the z axis. */
const lathe = (rings, sides, mat = 0, off = [0, 0, 0]) => { const f = [], at = ([z, r], i) => [off[0] + Math.cos((i / sides) * TAU) * r, off[1] + Math.sin((i / sides) * TAU) * r, off[2] + z]; for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < sides; i++) f.push({ p: [at(rings[k], i), at(rings[k], i + 1), at(rings[k + 1], i + 1), at(rings[k + 1], i)], mat: rings[k + 1][2] ?? mat, out: [off[0], off[1], off[2] + (rings[k][0] + rings[k + 1][0]) / 2] }); return f; };
const box = (x, y, z, w, h, d, mat = 0) => { const v = (a, b, e) => [x + (a * w) / 2, y + (b * h) / 2, z + (e * d) / 2], o = [x, y, z]; return [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]].map((q) => ({ p: q.map((n) => v(...n)), mat, out: o })); };
const shipFaces = (() => {
  const out = [], mesh = new Ship().group.children[0], g = mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('tint'), ix = g.index;
  const count = ix ? ix.count : p.count, id = (i) => (ix ? ix.getX(i) : i);
  for (let i = 0; i < count; i += 3) { const a = [0, 1, 2].map((k) => id(i + k)); out.push({ p: a.map((k) => [p.getX(k), p.getY(k), p.getZ(k)]), n: [n.getX(a[0]), n.getY(a[0]), n.getZ(a[0])], mat: t.itemSize > 3 && t.getW(a[0]) > 0.5 ? 1 : (t.getX(a[0]) + t.getY(a[0]) + t.getZ(a[0])) / 3 > 0.16 ? 2 : 0 }); }
  return out;
})();
const INK = '#1d1428';
/** `mats`: for each material, its dark, middle and light tone. */
function solid(c, faces, x, y, size, turn, mats, { light = [-0.5, 0.75, 0.45], rim = '#fff3dc', line = 5, ink = INK, far = 9 } = {}) {
  const L = unit(light), all = faces.map((f) => {
    const v = f.p.map((q) => turned(q, turn)), raw = f.n ? turned(f.n, turn) : unit(cross(sub(v[1], v[0]), sub(v[2], v[0])));
    let n = raw; if (f.out) { const o = turned(f.out, turn); if (dot(sub(v[0], o), n) < 0) n = n.map((q) => -q); }
    const pr = v.map(([a, b, z]) => { const k = far / (far - z / 1.6); return [x + a * size * k, y - b * size * k]; });
    return { pr, z: v.reduce((s, q) => s + q[2], 0) / v.length, n, mat: f.mat };
  }).filter((f) => f.n[2] > -0.12).sort((a, b) => a.z - b.z);
  const path = (f, dx = 0, dy = 0) => { c.beginPath(); f.pr.forEach(([a, b]) => c.lineTo(a + dx, b + dy)); c.closePath(); };
  c.lineJoin = 'round';
  if (rim) { c.strokeStyle = c.fillStyle = rim; c.lineWidth = line * 2.1; for (const f of all) { path(f, L[0] * line * 0.9, -L[1] * line * 0.9); c.stroke(); } }
  c.strokeStyle = ink; c.lineWidth = line * 1.5; for (const f of all) { path(f); c.stroke(); }
  for (const f of all) { const s = dot(f.n, L), m = mats[f.mat] ?? mats[0]; c.fillStyle = c.strokeStyle = s > 0.55 ? m[2] : s > 0.05 ? m[1] : m[0]; c.lineWidth = 1.2; path(f); c.fill(); c.stroke(); }
}
const HULL = (dark, mid, light, red = ['#8f1f33', '#d8364a', '#ff7a6e']) => [[dark, mid, light], red, [mid, mixc(mid, light, 0.5), mixc(light, '#ffffff', 0.35)]];
const NIGHT = HULL('#1f1830', '#3a2c4e', '#8a7ba6');
const jet = (c, x, y, x1, y1, w, col, hot = '#fff6e6') => { brush(c, x, y, x1, y1, w * 2.1, col, { dry: 0.9, taper: 0.2, alpha: 0.6 }); slash(c, x, y, x1, y1, w * 0.75, col, 0, 0.12); slash(c, x, y, x + (x1 - x) * 0.7, y + (y1 - y) * 0.7, w * 0.34, hot, 0, 0.12); };

/** Five tones from shade to light. */
const TONES = {
  red: ['#35101f', '#8a2030', '#cf3d3f', '#f4836a', '#ffe0c4'], orange: ['#3a1622', '#9c3a2a', '#e06a34', '#ffb060', '#fff0cf'], green: ['#122a34', '#1f6a62', '#3fae86', '#96e6b0', '#f2ffe0'],
  pink: ['#331238', '#8a2a72', '#dc4f9e', '#ff9ec8', '#fff0ee'], yellow: ['#2c1e40', '#6a4a7c', '#e0a43a', '#ffe07a', '#fffbe0'], ice: ['#13244a', '#28609e', '#4fa6d8', '#a8e4f6', '#f6ffff'],
  violet: ['#231744', '#533a96', '#8f6fd8', '#cdb4fa', '#fbf2ff'], gold: ['#4a2418', '#a8601e', '#e8a834', '#ffdf7e', '#fffbe2'], teal: ['#10303a', '#256f74', '#4db5a6', '#a6ead0', '#f6ffee'], dusk: ['#2a1a40', '#6a3a6a', '#c0607a', '#f4a68a', '#ffecd0'], steel: ['#232544', '#4b5686', '#8494be', '#c6d0e6', '#fbf8f0'],
};
/** Paint pulled one way, light in the middle of the movement. */
function rushing(c, t, ax, ay, bx, by, { heavy = 1, bend = 0 } = {}) {
  c.fillStyle = t[1]; c.fillRect(0, 0, W, H);
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
  for (const [n, far, tone, w] of [[16, 520, 0, 90], [16, 330, 1, 80], [16, 230, 2, 64], [12, 120, 3, 40], [6, 50, 4, 20]]) for (let i = 0; i < n * heavy; i++) {
    const o = R(-1, 1) * far, s = R(-0.35, 0.3), e = s + R(0.5, 1.05);
    if (tone === 0 && Math.abs(o) < 210) continue;
    brush(c, ax + dx * s + nx * o, ay + dy * s + ny * o, ax + dx * e + nx * o * 1.1, ay + dy * e + ny * o * 1.1, w * R(0.5, 1.2), t[tone], { dry: 0.8, bend: bend * R(0.6, 1.2), alpha: 0.92 });
  }
}
/** Paint bursting out from one place. */
function bursting(c, t, x, y, { inner = 60, count = 1 } = {}) {
  c.fillStyle = t[1]; c.fillRect(0, 0, W, H);
  for (const [n, from, to, tone, w] of [[34, 330, 720, 0, 80], [34, 200, 560, 1, 70], [34, 110, 430, 2, 52], [26, inner, 300, 3, 34], [16, inner * 0.7, 190, 4, 18]]) for (let i = 0; i < n * count; i++) {
    const a = (i / (n * count)) * TAU + R(-0.12, 0.12), f = from * R(0.7, 1.2), e = to * R(0.7, 1.2);
    brush(c, x + Math.cos(a) * f, y + Math.sin(a) * f, x + Math.cos(a) * e, y + Math.sin(a) * e, w * R(0.6, 1.3), t[tone], { dry: 0.8, taper: 0.2, alpha: 0.9 });
  }
}
/** A calm painted sky with cloud below. */
function sky(c, t, { moon = null, low = 1 } = {}) {
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, t[0]); g.addColorStop(0.45, t[2]); g.addColorStop(0.8, t[3]); g.addColorStop(1, t[4]); c.fillStyle = g; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 22; i++) { const y = R(0, H), k = y / H; brush(c, R(-100, 300), y, R(350, 780), y + R(-50, 20), R(14, 60), t[Math.min(4, Math.max(0, Math.round(k * 4 + R(-0.7, 0.7))))], { dry: 1, alpha: 0.42 }); }
  if (moon) { c.fillStyle = mixc(t[3], '#ffffff', 0.45); c.beginPath(); c.arc(...moon, 0, TAU); c.fill(); c.save(); c.clip(); for (let i = 0; i < 9; i++) brush(c, moon[0] - moon[2], moon[1] + R(-1, 1) * moon[2], moon[0] + moon[2], moon[1] + R(-1, 1) * moon[2], R(10, 34), t[3], { dry: 1, alpha: 0.5 }); c.restore(); }
  for (let i = 0; i < 7 * low; i++) cloud(c, R(0, W), R(H * 0.82, H * 1.02), R(220, 420), t[4], t[3]);
}
const motes = (c, col, n = 16, big = 7) => { for (let i = 0; i < n; i++) { const x = R(20, W - 20), y = R(20, H - 20), r = R(2, big), a = R(0, TAU); poly(c, [[x + Math.cos(a) * r * 2, y + Math.sin(a) * r * 2], [x + Math.cos(a + 1.7) * r, y + Math.sin(a + 1.7) * r], [x - Math.cos(a) * r * 2, y - Math.sin(a) * r * 2], [x - Math.cos(a + 1.7) * r, y - Math.sin(a + 1.7) * r]], col); } };

// ---- The pictures ----
const rocketFaces = () => [...lathe([[-1.5, 0.36], [-1.3, 0.46], [0.9, 0.46], [1.05, 0.44, 1], [1.7, 0.24, 1], [2.1, 0, 1]], 9), ...[0, 1, 2, 3].flatMap((k) => { const a = k * 1.571 + 0.4, u = [Math.cos(a), Math.sin(a)], w = [-u[1] * 0.05, u[0] * 0.05]; const q = [[u[0] * 0.4, u[1] * 0.4, -0.3], [u[0] * 1.15, u[1] * 1.15, -1.7], [u[0] * 1.05, u[1] * 1.05, -2], [u[0] * 0.4, u[1] * 0.4, -1.4]]; return [1, -1].map((s) => ({ p: q.map(([x, y, z]) => [x + w[0] * s, y + w[1] * s, z]), mat: 1, out: [u[0] * 0.7 - w[0] * s * 9, u[1] * 0.7 - w[1] * s * 9, -1.2] })); })];
function rocket(c, x, y, s, a, t) { const dx = Math.cos(a), dy = Math.sin(a); jet(c, x - dx * s * 1.4, y - dy * s * 1.4, x - dx * s * 6.4, y - dy * s * 6.4, s * 0.52, t[3]); solid(c, rocketFaces(), x, y, s, [Math.PI / 2 - 0.35, 0, -a], [['#6a5a78', '#c9bccb', '#fff8ec'], ['#7e1b30', '#d8363f', '#ff8a66']], { line: s * 0.06 }); }
const crystal = (h, r, n = 6) => lathe([[-h, 0], [-h * 0.25, r], [h * 0.35, r * 0.86], [h, 0]], n);
const upright = [0.5, -Math.PI / 2 + 0.28, 0];
const ART = {
  rockets(c, t) { rushing(c, t, 40, 640, 660, 40); cloud(c, 90, 620, 330, t[3], t[2]); rocket(c, 250, 170, 46, -0.78, t); rocket(c, 520, 420, 52, -0.72, t); rocket(c, 390, 270, 82, -0.8, t); motes(c, t[4], 14); },
  drones(c, t) { rushing(c, t, 60, 660, 620, 60, { bend: 40 }); for (const [x, y, s] of [[180, 210, 44], [520, 150, 34], [350, 390, 84]]) { jet(c, x - s * 0.95, y + s * 0.95, x - s * 4.3, y + s * 4.6, s * 0.34, t[3]); jet(c, x - s * 0.35, y + s * 1.25, x - s * 3.7, y + s * 5, s * 0.34, t[3]); solid(c, shipFaces, x, y, s, [-0.62, 0.85, 0.32], HULL('#1a3a40', '#2f6a66', '#c8f4d4', ['#1f9a6a', '#4fe0a0', '#d0ffd8']), { line: s * 0.055 }); } motes(c, t[4], 14); },
  laser(c, t) { rushing(c, t, 340, 760, 340, -80); for (const [w, col] of [[190, t[2]], [130, t[3]], [74, t[4]], [40, '#ffffff']]) { brush(c, 340, 440, 340, -40, w, col, { dry: 0.12, taper: 0.05 }); } for (const k of [-1, 1]) for (let i = 0; i < 5; i++) slash(c, 340 + k * 40, 400 - i * 60, 340 + k * R(190, 330), R(40, 520) - i * 30, 7, t[4], k * 20, 0.15); star(c, 340, 432, 118, t[4], 11, 0.42); star(c, 340, 432, 66, '#ffffff', 9, 0.5); for (const k of [-1, 1]) jet(c, 340 + k * 56, 588, 340 + k * 74, 760, 24, t[3]); solid(c, shipFaces, 340, 540, 88, [0, 0.5, 0], NIGHT, { line: 5, rim: t[4] }); motes(c, t[4], 12); },
  lightning(c, t) { const n = [t[0], t[1], mixc(t[1], '#b89ad8', 0.35), t[3], t[4]]; sky(c, [n[0], n[0], n[1], n[2], n[1]], { low: 0 }); for (let i = 0; i < 8; i++) cloud(c, R(0, W), R(10, 150), R(260, 460), n[2], n[1]); const bolt = (x, y, x1, y1, w, d) => { const p = []; const N = 7; for (let i = 0; i <= N; i++) p.push([x + ((x1 - x) * i) / N + (i && i < N ? R(-1, 1) * d : 0), y + ((y1 - y) * i) / N]); for (const [k, col] of [[2.6, t[2]], [1.5, t[3]], [0.7, '#ffffff']]) poly(c, [...p.map(([a, b], i) => [a - w * k * (1 - i / (N + 0.4)), b]), ...p.reverse().map(([a, b], i) => [a + w * k * (i / (N + 0.4)), b + 4])].map((q) => q), col), p.reverse(); return p; }; glow(c, 350, 420, 330, t[2], 0.8); const main = bolt(300, 60, 400, 560, 15, 70); bolt(...main[3], 120, 480, 8, 44); bolt(...main[4], 600, 470, 9, 40); bolt(...main[2], 560, 260, 6, 30); star(c, 400, 560, 120, t[3], 11, 0.35); star(c, 400, 560, 62, '#ffffff', 9, 0.4); for (const [x, y, s] of [[120, 492, 22], [600, 480, 26]]) { star(c, x, y, s * 2, t[4], 8, 0.4); } motes(c, t[4], 18, 5); },
  blades(c, t) { bursting(c, t, 340, 330, { inner: 90 }); for (let k = 0; k < 4; k++) { const a = (k / 4) * TAU + 0.35; c.save(); c.translate(340, 330); c.rotate(a); for (const [g, col] of [[14, t[0]], [5, t[4]], [0, t[3]]]) { c.fillStyle = col; c.beginPath(); c.moveTo(26 - g, -8 - g); c.bezierCurveTo(80, -170 - g, 210, -210 - g, 300 + g * 1.4, -120 - g); c.bezierCurveTo(210, -140 + g, 120, -90 + g, 60 + g, 26 + g); c.closePath(); c.fill(); } slash(c, 60, -30, 278, -128, 10, '#ffffff', 58, 0.45); c.restore(); } c.fillStyle = t[0]; c.beginPath(); c.arc(340, 330, 48, 0, TAU); c.fill(); c.fillStyle = t[4]; c.beginPath(); c.arc(340, 330, 34, 0, TAU); c.fill(); c.fillStyle = t[2]; c.beginPath(); c.arc(340, 330, 18, 0, TAU); c.fill(); for (let i = 0; i < 6; i++) { c.strokeStyle = t[4]; c.lineWidth = R(3, 9); c.beginPath(); const a = R(0, TAU); c.arc(340, 330, R(240, 330), a, a + R(0.4, 1)); c.stroke(); } },
  wave(c, t) { sky(c, t, { low: 0.6 }); for (let i = 5; i >= 0; i--) { const r = 70 + i * 66, y = 430 - i * 46; for (const [w, col] of [[34, t[1]], [20, t[3]], [8, '#ffffff']]) { c.strokeStyle = col; c.lineWidth = w * (0.5 + i * 0.13); c.globalAlpha = 1 - i * 0.09; c.beginPath(); c.ellipse(340, y, r, r * 0.52, 0, 0, TAU); c.stroke(); } } c.globalAlpha = 1; for (const k of [-1, 1]) jet(c, 340 + k * 50, 540, 340 + k * 66, 740, 20, t[3]); solid(c, shipFaces, 340, 490, 78, [0, 0.62, 0], NIGHT, { line: 5, rim: t[4] }); motes(c, t[4], 16); },
  powder(c, t) { bursting(c, t, 360, 360, { inner: 110 }); star(c, 350, 350, 270, t[3], 13, 0.55); star(c, 350, 350, 210, t[4], 12, 0.6); solid(c, lathe([[-1, 0], [-0.8, 0.6], [-0.35, 0.94], [0.35, 0.94], [0.8, 0.6], [0.92, 0.36], [1.2, 0.36, 1], [1.2, 0, 1]], 12), 340, 380, 150, [0.35, -1.25, 0.3], [['#241a34', '#473556', '#a58cb0'], ['#6a3a20', '#b0703a', '#ffd08a']], { line: 8 }); c.strokeStyle = INK; c.lineWidth = 17; c.beginPath(); c.moveTo(290, 214); c.quadraticCurveTo(300, 110, 410, 128); c.stroke(); c.strokeStyle = '#e8c89a'; c.lineWidth = 9; c.stroke(); star(c, 420, 126, 74, t[2], 9, 0.4); star(c, 420, 126, 46, '#ffffff', 8, 0.4); motes(c, t[4], 20); },
  seeker(c, t) { bursting(c, t, 340, 320, { inner: 130 }); for (const [r, w, col] of [[214, 32, INK], [214, 20, t[3]], [214, 7, '#ffffff'], [128, 20, INK], [128, 11, t[4]]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(340, 320, r, 0, TAU); c.stroke(); } for (let i = 0; i < 4; i++) { c.save(); c.translate(340, 320); c.rotate(i * 1.571); poly(c, [[-22, -290], [22, -290], [9, -150], [-9, -150]], INK); poly(c, [[-13, -280], [13, -280], [4, -160], [-4, -160]], t[4]); c.restore(); } solid(c, crystal(1, 0.62, 6), 340, 320, 74, [0.5, -1.2, 0.2], [['#8a1f33', '#e0404a', '#ffb09a']], { line: 6 }); for (const [x, y, x1, y1, b] of [[20, 640, 296, 372, 90], [660, 600, 392, 368, -90], [40, 30, 288, 276, -80]]) slash(c, x, y, x1, y1, 12, '#ffffff', b, 0.8); },
  lens(c, t) { rushing(c, t, -40, 330, 720, 330); brush(c, -30, 330, 330, 330, 60, t[4], { dry: 0.1, taper: 0 }); for (const [y, col] of [[90, '#ff8a7a'], [210, '#ffd27a'], [330, '#ffffff'], [450, '#9ae8c8'], [570, '#a8b4ff']]) { slash(c, 340, 330, 740, y, 34, col, 0, 0.9); } const l = [[340, 60], [440, 200], [452, 330], [440, 460], [340, 610], [240, 460], [228, 330], [240, 200]]; poly(c, l.map(([x, y]) => [340 + (x - 340) * 1.12, 330 + (y - 330) * 1.05]), INK); poly(c, l, t[3]); poly(c, [[340, 60], [440, 200], [452, 330], [340, 330]], t[4]); poly(c, [[340, 610], [240, 460], [228, 330], [340, 330]], t[2]); slash(c, 290, 150, 268, 440, 13, '#ffffff', 26); motes(c, t[4], 12); },
  battery(c, t) { bursting(c, t, 340, 340, { inner: 150 }); for (let i = 0; i < 6; i++) { const a = R(0, TAU); let [x, y] = [340 + Math.cos(a) * 150, 340 + Math.sin(a) * 170]; c.strokeStyle = t[4]; c.lineWidth = 8; c.lineJoin = 'miter'; c.beginPath(); c.moveTo(x, y); for (let k = 0; k < 4; k++) c.lineTo((x += Math.cos(a) * 46 + R(-28, 28)), (y += Math.sin(a) * 46 + R(-28, 28))); c.stroke(); } solid(c, lathe([[-1.7, 0], [-1.7, 0.9, 1], [-1.35, 0.9, 1], [-1.35, 0.78], [1.2, 0.78], [1.2, 0.9, 1], [1.5, 0.9, 1], [1.5, 0.4, 1], [1.8, 0.4, 1], [1.8, 0, 1]], 10), 340, 350, 132, [0.4, -1.22, 0.22], [[t[2], t[3], '#fffce0'], ['#3a2c4e', '#6c5a86', '#d8c8e0']], { line: 8 }); c.save(); c.translate(346, 356); c.rotate(-0.2); const b = [[28, -112], [-52, 14], [-4, 14], [-30, 112], [54, -22], [6, -22]]; poly(c, b.map(([x, y]) => [x * 1.2, y * 1.16]), INK); poly(c, b, '#ffffff'); c.restore(); },
  magnet(c, t) { rushing(c, t, 340, -40, 340, 700, { heavy: 0.9 }); for (const k of [-1, 1]) for (let i = 0; i < 4; i++) { c.strokeStyle = i % 2 ? t[3] : t[4]; c.lineWidth = 12 - i * 2; c.beginPath(); c.arc(340 + k * 14, 160, 150 + i * 46, k > 0 ? -1.3 : Math.PI + 1.3 - 0.9, k > 0 ? -1.3 + 0.9 : Math.PI + 1.3); c.stroke(); } const u = (w, col, a, b) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'butt'; c.beginPath(); c.moveTo(206, a); c.lineTo(206, 380); c.arc(340, 380, 134, Math.PI, 0, true); c.lineTo(474, b); c.stroke(); }; u(118, INK, 196, 196); u(98, '#b82a40', 206, 206); c.save(); c.beginPath(); c.rect(0, 0, 240, H); c.clip(); c.restore(); c.strokeStyle = '#ff7a6a'; c.lineWidth = 26; c.beginPath(); c.moveTo(178, 206); c.lineTo(178, 380); c.arc(340, 380, 162, Math.PI, 1.9, true); c.stroke(); for (const x of [206, 474]) { poly(c, [[x - 49, 206], [x + 49, 206], [x + 49, 290], [x - 49, 290]], '#cfc6da'); poly(c, [[x - 49, 206], [x - 10, 206], [x - 10, 290], [x - 49, 290]], '#fff8ee'); poly(c, [[x - 59, 286], [x + 59, 286], [x + 59, 297], [x - 59, 297]], INK); } for (const [x, y, s] of [[340, 110, 48], [250, 60, 22], [440, 70, 26]]) solid(c, crystal(1, 0.6), x, y, s, upright, [['#c07a1a', '#ffc23a', '#fff2b0']], { line: 5 }); motes(c, '#ffffff', 12); },
  plating(c, t) { bursting(c, t, 340, 340, { inner: 120 }); const hex = (x, y, r, a, b, d) => { const p = (k) => Array.from({ length: 6 }, (_, i) => [x + Math.cos((i / 6) * TAU) * k, y + Math.sin((i / 6) * TAU) * k]); poly(c, p(r + 9), INK); poly(c, p(r), a); const q = p(r); poly(c, [q[3], q[4], q[5], [x, y]], b); poly(c, p(r * 0.62), d); }; for (const [x, y] of [[340, 160], [340, 500], [193, 245], [193, 415], [487, 245], [487, 415], [340, 330]]) hex(x, y, 92, t[2], t[4], t[3]); star(c, 487, 415, 74, '#ffffff', 9, 0.4); slash(c, 120, 560, 600, 110, 12, '#ffffff', -40, 0.4); motes(c, t[4], 16); },
  ram(c, t) { bursting(c, t, 340, 280, { inner: 90 }); for (let i = 0; i < 3; i++) { c.strokeStyle = [t[2], t[3], '#ffffff'][i]; c.lineWidth = [70, 36, 13][i]; c.beginPath(); c.moveTo(60 + i * 8, 620); c.quadraticCurveTo(340, -190 + i * 12, 620 - i * 8, 620); c.stroke(); } for (let i = 0; i < 13; i++) { const a = R(-2.9, -0.24), r = R(260, 330); solid(c, crystal(1, 0.9, 5), 340 + Math.cos(a) * r, 330 + Math.sin(a) * r, R(14, 38), [R(0, 6), R(0, 6), R(0, 6)], [['#3a1c2c', '#7a3a44', '#d08a78']], { line: 4 }); } for (const k of [-1, 1]) jet(c, 340 + k * 78, 480, 340 + k * 120, 720, 34, t[3]); solid(c, shipFaces, 340, 390, 128, [0, 0.55, 0], NIGHT, { line: 6, rim: t[4] }); },
  nova(c, t) { bursting(c, t, 340, 330, { inner: 120, count: 1.2 }); star(c, 340, 330, 290, t[3], 16, 0.5); star(c, 340, 330, 220, t[4], 14, 0.55, 0.2); star(c, 340, 330, 140, '#ffffff', 12, 0.6); for (const [w, col] of [[30, t[1]], [17, t[4]], [6, '#ffffff']]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.ellipse(340, 330, 300, 96, -0.42, 0, TAU); c.stroke(); } solid(c, shipFaces, 340, 345, 62, [0, 0.7, 0], NIGHT, { line: 5, rim: null }); motes(c, t[4], 18); },
  rush(c, t) { rushing(c, t, -60, 560, 740, 120, { heavy: 1.2 }); for (const [x, y, s, a] of [[130, 500, 76, 0.4], [230, 430, 90, 0.65]]) { c.globalAlpha = a; solid(c, shipFaces, x, y, s, [-1.05, 0.5, 0.35], [[t[1], t[2], t[3]], [t[2], t[3], t[4]], [t[2], t[3], t[4]]], { rim: null, ink: t[1], line: 3 }); c.globalAlpha = 1; } jet(c, 330, 400, 20, 610, 30, t[4]); jet(c, 350, 330, 20, 480, 26, t[4]); solid(c, shipFaces, 420, 300, 118, [-1.05, 0.5, 0.35], NIGHT, { line: 6, rim: t[4] }); for (let i = 0; i < 9; i++) { const y = R(60, 600); slash(c, R(260, 460), y, R(560, 720), y - R(50, 130), 7, '#ffffff', 0, 0.3); } },
  slow(c, t) { sky(c, t, { moon: [470, 220, 190], low: 0.7 }); const glass = lathe([[-1.7, 0], [-1.7, 0.95, 1], [-1.45, 0.95, 1], [-1.45, 0.72], [-0.7, 0.66], [-0.05, 0.12], [0.05, 0.12], [0.7, 0.66], [1.45, 0.72], [1.45, 0.95, 1], [1.7, 0.95, 1], [1.7, 0, 1]], 10); for (const [w, col] of [[26, INK], [15, t[4]]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.ellipse(330, 350, 290, 84, -0.25, Math.PI * 1.05, Math.PI * 1.97); c.stroke(); } solid(c, glass, 330, 350, 138, [0.3, -1.32, 0.16], [[t[2], t[3], '#f8fff2'], ['#5a3a30', '#a8744a', '#ffd9a0']], { line: 8 }); poly(c, [[284, 498], [388, 514], [340, 432]], '#ffcf6a'); slash(c, 336, 350, 342, 440, 5, '#ffcf6a'); for (const [w, col] of [[26, INK], [15, t[4]]]) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.ellipse(330, 350, 290, 84, -0.25, -0.1, Math.PI * 1.05); c.stroke(); } motes(c, '#ffb9c0', 16, 9); },
  guns(c, t) { rushing(c, t, 80, 660, 600, 40); for (const [x, y, s] of [[250, 370, 1], [410, 410, 1.12]]) { const ax = x + 150 * s, ay = y - 250 * s; star(c, ax, ay, 104 * s, t[3], 10, 0.4); star(c, ax, ay, 62 * s, '#ffffff', 9, 0.42); solid(c, lathe([[-1.5, 0], [-1.5, 0.52, 1], [-0.5, 0.52, 1], [-0.4, 0.3], [1.3, 0.3], [1.3, 0.42, 1], [1.7, 0.42, 1], [1.7, 0.2, 1], [1.6, 0, 1]], 9), x, y, 118 * s, [Math.PI / 2 - 0.5, 0, 1.03], [['#3a2c4e', '#7a6a94', '#e4d8ec'], ['#7e1b30', '#d8363f', '#ff9a72']], { line: 7 }); } motes(c, t[4], 16); },
  shield(c, t) { bursting(c, t, 340, 330, { inner: 150 }); const p = [[340, 60], [540, 130], [530, 340], [340, 600], [150, 340], [140, 130]]; poly(c, p.map(([x, y]) => [340 + (x - 340) * 1.09, 325 + (y - 325) * 1.07]), INK); poly(c, p, t[2]); poly(c, [p[0], p[1], p[2], [340, 330]], t[3]); poly(c, [p[0], p[5], p[4], [340, 330]], t[4]); poly(c, [[300, 210], [380, 210], [380, 290], [460, 290], [460, 370], [380, 370], [380, 450], [300, 450], [300, 370], [220, 370], [220, 290], [300, 290]].map(([x, y]) => [340 + (x - 340) * 0.86, 325 + (y - 330) * 0.86]), '#ffffff'); slash(c, 180, 160, 210, 380, 11, '#ffffff', 14); motes(c, t[4], 16); },
};
/** Buildings: a few blocks of stone each, a lit window or two, and their own thing on top. */
const STONE = [['#3b2b4a', '#6d5474', '#c9a59c'], ['#4a1f34', '#93384a', '#e2836a'], ['#c9791f', '#ffc85a', '#fff3b8']];
const block = (x, y, w, h, d, m = 0) => box(x, y + h / 2, 0, w, h, d, m);
const PLACES = {
  storm: { t: 'violet', size: 88, f: [...block(0, 0, 1.7, 1.2, 1.7), ...block(0, 1.2, 1.1, 2.2, 1.1), ...block(0, 3.4, 1.4, 0.35, 1.4, 1)], top(c, x, y) { slash(c, x, y - 4, x, y - 150, 6, INK); for (const [a, b, w] of [[-120, -90, 9], [120, -130, 9], [-50, -190, 7]]) { slash(c, x, y - 110, x + a * 0.6, y - 110 + b * 0.35, w, '#fff6b0', 22); slash(c, x + a * 0.55, y - 110 + b * 0.35, x + a, y - 110 + b * 0.9, w * 0.7, '#ffe14d', -18); } star(c, x, y - 120, 46, '#ffffff', 9, 0.4); } },
  lookout: { t: 'teal', f: [...block(0, 0, 0.9, 3, 0.9), ...block(0, 3, 2.2, 0.3, 2.2, 1), ...block(0, 3.3, 1.5, 0.8, 1.5), ...block(0, 4.1, 2, 0.25, 2, 1)], top(c, x, y) { slash(c, x, y, x, y - 120, 5, INK); poly(c, [[x, y - 118], [x + 96, y - 96], [x + 62, y - 78], [x + 90, y - 54], [x, y - 62]], '#d8364a'); slash(c, x + 40, y + 62, 720, y - 60, 30, '#fff3b8', 0, 0.95); } },
  bell: { t: 'dusk', f: [...block(0, 0, 1.9, 1.7, 1.9), ...block(-0.62, 1.7, 0.4, 1.9, 1.4), ...block(0.62, 1.7, 0.4, 1.9, 1.4), ...block(0, 3.6, 2.1, 0.35, 1.9, 1), ...block(0, 3.95, 1.1, 0.6, 1.1, 1)], top(c, x, y, s) { solid(c, lathe([[-0.6, 0.72], [-0.4, 0.6], [0.3, 0.4], [0.6, 0]], 10), x, y + s * 1.95, s * 0.78, [0, -1.45, 0.14], [STONE[2]], { line: 5 }); for (const r of [120, 170, 220]) { c.strokeStyle = '#fff3c8'; c.lineWidth = 7; c.globalAlpha = 0.8; for (const k of [0, Math.PI]) { c.beginPath(); c.arc(x, y + s * 1.95, r, k - 0.42, k + 0.42); c.stroke(); } c.globalAlpha = 1; } } },
  smith: { t: 'orange', f: [...block(0, 0, 3.2, 1.6, 1.9), ...block(0, 1.6, 3.6, 0.3, 2.2, 1), ...block(0.95, 1.9, 0.8, 1.7, 0.8), ...block(-0.8, 1.9, 1.2, 0.6, 1.2, 1)], top(c, x, y, s) { for (let i = 0; i < 6; i++) cloud(c, x + s * 1.0 + i * 24, y - 20 - i * 34, 96 + i * 26, '#ffd9b0', '#d88a70'); glow(c, x - s * 0.4, y + s * 2.9, 130, '#ffb040'); poly(c, [[-0.95, 3.62], [-0.95, 2.75], [-0.55, 2.4], [-0.1, 2.75], [-0.1, 3.62]].map(([a, b]) => [x + a * s, y + b * s]), '#fff3b8'); for (let i = 0; i < 14; i++) { const a = R(-2.6, -0.5), r = R(50, 190); slash(c, x - s * 0.5 + Math.cos(a) * r * 0.5, y + s * 3 + Math.sin(a) * r * 0.5, x - s * 0.5 + Math.cos(a) * r, y + s * 3 + Math.sin(a) * r, 4, '#ffe9a0'); } } },
  observatory: { t: 'ice', f: [...block(0, 0, 2.9, 1.5, 2.2), ...block(0, 1.5, 2.3, 0.3, 2, 1)], top(c, x, y, s) { c.save(); c.beginPath(); c.arc(x, y + 6, s * 1.08 + 8, Math.PI, 0); c.fillStyle = INK; c.fill(); c.beginPath(); c.arc(x, y, s * 1.08, Math.PI, 0); c.fillStyle = '#c9d6ee'; c.fill(); c.clip(); c.fillStyle = '#8290bc'; c.fillRect(x + s * 0.2, y - s * 1.2, s, s * 1.2); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x - s * 0.36, y - s * 0.3, s * 0.5, 0, TAU); c.fill(); c.restore(); solid(c, lathe([[-0.5, 0.3], [1.4, 0.3], [1.4, 0.4, 1], [1.7, 0.4, 1], [1.7, 0, 1]], 9), x + s * 0.1, y - s * 0.62, s * 0.85, [Math.PI / 2 - 0.4, 0, 0.8], [STONE[0], STONE[2]], { line: 5 }); for (const [a, b, r] of [[150, 90, 26], [560, 70, 20], [90, 240, 14], [600, 210, 16], [430, 40, 12]]) sparkle(c, a, b, r, '#ffffff'); } },
  wall: { t: 'red', f: [-2, -1, 0, 1, 2].flatMap((k) => [...block(k * 1.02, 0, 0.98, 2.3 + (k % 2 ? 0 : 0.7), 1.1, 0), ...block(k * 1.02, 2.3 + (k % 2 ? 0 : 0.7), 1.1, 0.28, 1.25, 1)]), size: 108, top(c, x, y) { const q = [[0, -96], [78, -66], [72, 24], [0, 104], [-72, 24], [-78, -66]].map(([a, b]) => [x + a, y + 196 + b]); poly(c, q.map(([a, b]) => [x + (a - x) * 1.14, y + 196 + (b - y - 196) * 1.12]), INK); poly(c, q, '#ff9a72'); poly(c, [q[0], q[5], q[4], q[3]], '#fff0cf'); } },
  dock: { t: 'gold', f: [...block(0, 0, 3.9, 0.5, 2), ...block(-1.55, 0.5, 0.5, 2.9, 0.9), ...block(-0.35, 3.1, 3.1, 0.4, 0.8, 1), ...block(1.5, 0.5, 0.7, 0.9, 1)], size: 118, top(c, x, y, s) { const X = x + s * 0.55, Y = y + s * 1.55; slash(c, X, y + s * 0.2, X, Y, 4, INK); for (const k of [-1, 1]) jet(c, X + k * 34, Y + 34, X + k * 48, Y + 150, 13, '#ff7a6e'); solid(c, shipFaces, X, Y, 56, [0, 0.62, 0], NIGHT, { line: 5 }); } },
};
for (const [id, b] of Object.entries(PLACES)) ART[id] = (c, t) => { sky(c, t, { moon: id === 'smith' ? null : [500, 190, 130], low: 0.6 }); const s = b.size ?? 112, x = 320, base = 590; for (let i = 0; i < 6; i++) { const w = R(30, 70), h = R(120, 330), X = i < 3 ? R(-20, 170) : R(480, 660); poly(c, [[X, base + 60], [X + 6, base - h], [X + w / 2, base - h - R(10, 50)], [X + w - 6, base - h], [X + w, base + 60]], mixc(t[2], t[3], 0.5)); } solid(c, b.f, x, base, s, [0.42, 0.2, 0], STONE, { line: 5.5, far: 26 }); const tall = Math.max(...b.f.flatMap((f) => f.p.map((p) => p[1]))); c.save(); b.top(c, x, base - tall * s * 0.98, s); c.restore(); for (let i = 0; i < 5; i++) cloud(c, R(0, W), H - R(-10, 40), R(240, 400), t[4], t[3]); motes(c, '#ff9aa6', 9, 8); };

// ---- The titan, made of the very pieces you shoot off it ----
/** A carved part as faces, keeping its own colours. The warm outline copies are left out. */
const carved = (g) => {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), k = g.getAttribute('look'), out = [], seen = new Map(), mats = [];
  for (let i = 0; i < p.count; i += 3) {
    if (k.getW(i) === 1) continue;
    const s = [k.getX(i), k.getY(i), k.getZ(i)].map((v) => Math.round((12.92 * v < 0.04 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) * 255)), hex = `#${s.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
    if (!seen.has(hex)) { seen.set(hex, mats.length); mats.push([mixc(hex, '#12081c', 0.45), mixc(hex, '#5a2a4a', 0.12), mixc(hex, '#ffd2a8', 0.42)]); }
    out.push({ p: [0, 1, 2].map((q) => [p.getX(i + q), p.getY(i + q), p.getZ(i + q)]), n: [n.getX(i), n.getY(i), n.getZ(i)], mat: seen.get(hex) });
  }
  return { out, mats };
};
const beast = (c, x, y, s, turn, line = 5, only = ['titan', 'clawl', 'clawr', 'crown']) => {
  const faces = [], mats = [];
  for (const id of only) { const { out, mats: m } = carved(MACHINES[id]().geometry()); faces.push(...out.map((f) => ({ ...f, p: f.p.map((v) => v.map((q) => q / 10)), mat: f.mat + mats.length }))); mats.push(...m); }
  solid(c, faces, x, y, s, turn, mats, { line, far: 11 });
};
const ringed = (c, x, y, r, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
Object.assign(ART, {
  titan(c, t) { bursting(c, t, 340, 320, { inner: 150 }); beast(c, 340, 330, 178, [0.1, 0.06, 0.05], 6); glow(c, 345, 345, 150, '#ff2a48', 0.9); star(c, 345, 345, 66, '#ff4a5e', 12, 0.6); star(c, 345, 345, 38, '#fff0e6', 10, 0.6); motes(c, t[4], 14); },
  magpie(c, t) { sky(c, t, { moon: [440, 250, 190], low: 0.7 }); const body = [[150, 380], [250, 270], [360, 220], [430, 190], [520, 220], [600, 236], [520, 260], [470, 330], [380, 410], [260, 440], [90, 560], [60, 520]]; poly(c, body.map(([x, y]) => [340 + (x - 340) * 1.05, 340 + (y - 340) * 1.06]), INK); poly(c, body, '#2c3560'); poly(c, [[330, 330], [450, 280], [470, 330], [380, 410], [300, 420]], '#fdf6ea'); poly(c, [[250, 270], [360, 220], [390, 300], [300, 60], [170, 30]], INK); poly(c, [[262, 266], [356, 232], [300, 76], [184, 46]], '#4a62a8'); for (let i = 0; i < 4; i++) slash(c, 200 + i * 28, 66 + i * 12, 290 + i * 22, 250, 6, '#a8c8ff'); star(c, 478, 224, 12, '#fff', 8, 0.6); solid(c, crystal(1, 0.62), 616, 262, 46, upright, [['#c07a1a', '#ffc23a', '#fff2b0']], { line: 5 }); star(c, 616, 262, 20, '#fff', 4, 0.2); motes(c, t[4], 14); },
  comet(c, t) { rushing(c, t, 40, 640, 660, 60, { heavy: 1.2, bend: 60 }); for (const [w, col] of [[230, t[2]], [150, t[3]], [80, t[4]]]) slash(c, 470, 220, -40, 720, w, col, 60, 0.12); star(c, 470, 220, 190, t[3], 13, 0.6); star(c, 470, 220, 130, t[4], 12, 0.65); solid(c, crystal(1, 0.95, 7), 470, 220, 88, [0.6, 0.5, 0.3], [['#5a2034', '#a8483c', '#ffc890']], { line: 7 }); motes(c, t[4], 20); },
  twins(c, t) { bursting(c, t, 340, 330, { inner: 120 }); for (const [x, y, s, a] of [[238, 360, 158, 0.18], [444, 300, 158, -0.12]]) solid(c, crystal(1.25, 0.62, 6), x, y, s, [0.5, -1.3, a], [['#b0641a', '#ffb52e', '#fff0a8']], { line: 8 }); for (const [x, y, r] of [[180, 220, 40], [520, 170, 52], [340, 520, 30]]) sparkle(c, x, y, r, '#fff'); motes(c, t[4], 14); },
  spite(c, t) { bursting(c, t, 340, 330, { inner: 100, count: 1.3 }); star(c, 340, 330, 280, INK, 15, 0.56); star(c, 340, 330, 262, t[3], 15, 0.56); star(c, 340, 330, 190, t[4], 13, 0.6); const p = [[340, 130], [480, 180], [472, 340], [340, 520], [208, 340], [200, 180]], crack = [[340, 130], [366, 220], [322, 300], [372, 380], [340, 520]]; for (const [side, dx] of [[[p[1], p[2]], 26], [[p[5], p[4]], -26]]) { const q = [crack[0], ...side, ...crack.slice(1).reverse()].map(([x, y]) => [x + dx, y]); poly(c, q.map(([x, y]) => [x + (x - 340 - dx) * 0.09, y + (y - 325) * 0.05]), INK); poly(c, q, dx > 0 ? '#b8283e' : '#ff8a7a'); } motes(c, t[4], 20); },
  daredevil(c, t) { rushing(c, t, 340, 760, 340, -80, { heavy: 1.2 }); for (const k of [-1, 1]) { const w = [[340 + k * 118, -20], [340 + k * 150, 200], [340 + k * 104, 330], [340 + k * 160, 480], [340 + k * 120, 700], [340 + k * 400, 700], [340 + k * 400, -20]]; poly(c, w.map(([x, y]) => [x - k * 12, y]), INK); poly(c, w, '#5a2c4a'); poly(c, w.map(([x, y], i) => [i > 4 ? x : x + k * 34, y]), '#38183a'); for (let i = 0; i < 9; i++) { const y = R(120, 560); slash(c, 340 + k * R(96, 118), y, 340 + k * R(60, 160), y + R(90, 180), 6, '#fff2c0'); } } jet(c, 326, 420, 300, 640, 24, t[3]); jet(c, 354, 420, 380, 640, 24, t[3]); solid(c, shipFaces, 340, 340, 92, [0, 0.5, 1.25], NIGHT, { line: 6, rim: t[4] }); motes(c, t[4], 16); },
  stand(c, t) { bursting(c, t, 340, 420, { inner: 90 }); for (const [w, h, col] of [[210, 420, t[2]], [150, 330, t[3]], [90, 230, t[4]]]) for (let i = -2; i <= 2; i++) slash(c, 340 + i * w * 0.42, 560, 340 + i * w * 0.62 + R(-14, 14), 560 - h * (1 - Math.abs(i) * 0.2), w * 0.36, col, R(-20, 20), 0.25); for (const k of [-1, 1]) jet(c, 340 + k * 64, 480, 340 + k * 90, 720, 28, t[4]); solid(c, shipFaces, 340, 400, 112, [0, 0.55, 0.12], NIGHT, { line: 6, rim: t[4] }); motes(c, t[4], 22); },
  wings(c, t) { bursting(c, t, 340, 340, { inner: 120 }); beast(c, 340, 330, 180, [0, 0.1, 0], 6, ['clawl', 'clawr']); solid(c, shipFaces, 340, 330, 70, [0, 0.6, 0], NIGHT, { line: 5, rim: t[4] }); motes(c, t[4], 14); },
  prow(c, t) { rushing(c, t, 340, 740, 340, -60); beast(c, 340, 640, 250, [0, 0.15, 0], 6, ['crown']); motes(c, t[4], 14); },
  plate(c, t) { bursting(c, t, 340, 330, { inner: 140 }); for (const [r, col] of [[214, INK], [200, '#5c1226'], [170, '#a8203a']]) { const q = Array.from({ length: 8 }, (_, i) => [340 + Math.cos(i * 0.785 + 0.39) * r, 330 + Math.sin(i * 0.785 + 0.39) * r]); poly(c, q, col); } glow(c, 340, 330, 170, '#ff5a5e', 1); solid(c, crystal(1.05, 0.8, 7), 340, 330, 112, [0.4, -1.2, 0.2], [['#8a1230', '#ff3a52', '#ffd0b8']], { line: 7 }); for (let i = 0; i < 8; i++) { const a = i * 0.785; ringed(c, 340 + Math.cos(a) * 184, 330 + Math.sin(a) * 184, 7, 8, '#ffcf9a'); } sparkle(c, 300, 270, 34, '#fff'); motes(c, t[4], 12); },
});
const FOLK = town({ R, TAU, INK, brush, slash, poly, glow, star, sparkle, cloud, solid, lathe, box, crystal, mixc, PLACES, STONE, shipFaces, jet, NIGHT });
/** Painted on nothing: the island, its buildings, and who lives there. Sizes are the canvas, then the file. */
export const CUTOUTS = { isle: [860, 740, 860], molt: [500, 540, 380], liar: [470, 490, 380], hero: [600, 660, 420], ...Object.fromEntries(Object.keys(PLACES).map((id) => [`place-${id}`, [400, 460, 230]])) };
export function cutout(name) { const [w, h] = CUTOUTS[name], raw = make(w, h), c = raw.getContext('2d'); seed = hash(name); FOLK[name](c); const out = make(w, h), o = out.getContext('2d'); o.filter = 'url(#hand)'; o.drawImage(raw, 0, 0); o.filter = 'none'; o.globalCompositeOperation = 'source-atop'; grain(o, w, h, 900); return out; }

export const LIST = {
  titan: ['titan', 'red'], magpie: ['magpie', 'ice'], comet: ['comet', 'orange'], twins: ['twins', 'gold'], spite: ['spite', 'red'], daredevil: ['daredevil', 'teal'], stand: ['stand', 'orange'], wings: ['wings', 'dusk'], prow: ['prow', 'violet'], plate: ['plate', 'steel'],
  rockets: ['rockets', 'orange'], drones: ['drones', 'green'], laser: ['laser', 'pink'], lightning: ['lightning', 'yellow'], blades: ['blades', 'ice'], wave: ['wave', 'violet'],
  ...Object.fromEntries(['rockets', 'drones', 'laser', 'lightning', 'blades', 'wave'].map((k) => [`${k}-gold`, [k, 'gold']])),
  powder: ['powder', 'red'], seeker: ['seeker', 'green'], lens: ['lens', 'pink'], battery: ['battery', 'yellow'], magnet: ['magnet', 'ice'], plating: ['plating', 'violet'],
  ram: ['ram', 'red'], nova: ['nova', 'ice'], rush: ['rush', 'orange'], slow: ['slow', 'teal'], guns: ['guns', 'orange'], shield: ['shield', 'steel'],
  ...Object.fromEntries(Object.entries(PLACES).map(([k, b]) => [`town-${k}`, [k, b.t]])),
};
/** Torn, never quite straight. */
const torn = (x, y, w, h, rough, step = 7) => { const p = [], side = (x0, y0, x1, y1) => { const l = Math.hypot(x1 - x0, y1 - y0), n = Math.round(l / step), nx = -(y1 - y0) / l, ny = (x1 - x0) / l; let v = 0, big = R(-1, 1), next = R(-1, 1); for (let i = 0; i < n; i++) { if (i % 9 === 0) { big = next; next = R(-1, 1); } const k = (i % 9) / 9; v = v * 0.5 + R(-0.5, 0.5); const o = (big * (1 - k) + next * k) * rough + v * rough * 0.9; p.push([x0 + ((x1 - x0) * i) / n + nx * o, y0 + ((y1 - y0) * i) / n + ny * o]); } }; side(x, y, x + w, y); side(x + w, y, x + w, y + h); side(x + w, y + h, x, y + h); side(x, y + h, x, y); return p; };
const trace = (c, p) => { c.beginPath(); p.forEach(([x, y]) => c.lineTo(x, y)); c.closePath(); };
const grain = (c, w, h, n) => { for (let i = 0; i < n; i++) { const x = R(0, w), y = R(0, h), a = R(0, TAU), l = R(3, 16); c.globalAlpha = R(0.03, 0.13); c.strokeStyle = rnd() < 0.55 ? '#7a5638' : '#fffdf2'; c.lineWidth = R(0.6, 1.8); c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + R(-6, 6), y + R(-6, 6), x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); } c.globalAlpha = 1; };

export async function picture(name) {
  const [what, tone] = LIST[name], raw = make(W, H), c = raw.getContext('2d'); seed = hash(name.replace('-gold', '')); ART[what](c, TONES[tone]);
  if (name.endsWith('-gold')) for (let i = 0; i < 8; i++) sparkle(c, R(40, W - 40), R(40, H - 40), R(16, 44), '#fffdf0');
  // A hand never draws a perfect line. Then a little paper shows through the paint.
  const out = make(W, H), o = out.getContext('2d'); o.filter = 'url(#hand)'; o.drawImage(raw, 0, 0); o.filter = 'none'; o.globalCompositeOperation = 'source-atop'; grain(o, W, H, 1500);
  const edge = o.createLinearGradient(0, 0, 0, H); edge.addColorStop(0, 'rgba(30,14,34,.22)'); edge.addColorStop(0.2, 'rgba(30,14,34,0)'); edge.addColorStop(0.85, 'rgba(30,14,34,0)'); edge.addColorStop(1, 'rgba(30,14,34,.25)'); o.fillStyle = edge; o.fillRect(0, 0, W, H);
  const mask = make(W, H), m = mask.getContext('2d'); m.fillStyle = '#000'; trace(m, torn(13, 13, W - 26, H - 26, 5)); m.fill(); for (let i = 0; i < 16; i++) { const v = i % 2, x = R(60, W - 60), y = R(60, H - 60), l = R(60, 170); if (v) brush(m, x, i % 4 === 1 ? 9 : H - 9, x + l, (i % 4 === 1 ? 9 : H - 9) + R(-4, 4), 14, '#000', { dry: 1 }); else brush(m, i % 4 ? 9 : W - 9, y, (i % 4 ? 9 : W - 9) + R(-4, 4), y + l, 14, '#000', { dry: 1 }); }
  o.globalCompositeOperation = 'destination-in'; o.drawImage(mask, 0, 0); return out;
}
/** A sheet of old paper, with its own shadow. */
export function paper(name, w, h, { edge = 22, gold = false, frame = true, rough = 5, folds = 2 } = {}) {
  seed = hash(name); const cv = make(w, h), c = cv.getContext('2d'), p = torn(edge, edge, w - edge * 2, h - edge * 2 - 6, rough);
  c.shadowColor = 'rgba(24,10,30,.62)'; c.shadowBlur = 15; c.shadowOffsetY = 9; c.fillStyle = '#c9a981'; trace(c, p); c.fill(); c.shadowColor = 'transparent';
  c.save(); trace(c, p); c.clip(); const g = c.createLinearGradient(0, 0, w * 0.6, h); for (const [k, col] of gold ? [[0, '#fff0b8'], [0.45, '#f2cf7a'], [0.62, '#ffeeb0'], [1, '#d9a54a']] : [[0, '#f8ecd5'], [0.55, '#efdec1'], [1, '#e0c7a2']]) g.addColorStop(k, col); c.fillStyle = g; c.fillRect(0, 0, w, h);
  for (let i = 0; i < 16; i++) glow(c, R(0, w), R(0, h), R(40, 150), rnd() < 0.5 ? '#c79d6c' : '#fff8e6', 0.16); grain(c, w, h, (w * h) / 110);
  for (let i = 0; i < folds; i++) { const x = R(0, w), y = R(0, h), a = R(0, TAU), l = R(80, 260); for (const [d, col, al] of [[0, '#8a6442', 0.34], [2, '#fffdf4', 0.6]]) { c.globalAlpha = al; c.strokeStyle = col; c.lineWidth = 1.7; c.beginPath(); c.moveTo(x + d, y + d); c.lineTo(x + Math.cos(a) * l + d, y + Math.sin(a) * l + d); c.stroke(); } c.globalAlpha = 1; }
  // Worn, darker edges, then the pale core of the paper where it tore.
  for (const [lw, col, al] of [[46, '#b0855a', 0.17], [26, '#9a6c44', 0.2], [11, '#7a5032', 0.34]]) { c.globalAlpha = al; c.strokeStyle = col; c.lineWidth = lw; trace(c, p); c.stroke(); } c.globalAlpha = 0.95; c.strokeStyle = gold ? '#fffbe0' : '#fff7e8'; c.lineWidth = 4.5; trace(c, p); c.stroke(); c.globalAlpha = 1;
  if (frame) { const k = edge + 13; c.strokeStyle = gold ? '#a8701e' : '#8a6446'; c.lineWidth = gold ? 4 : 2.2; c.globalAlpha = gold ? 0.95 : 0.6; const n = 26, r = [k, k, w - k, h - k - 6]; c.beginPath(); c.moveTo(r[0] + n, r[1]); c.lineTo(r[2] - n, r[1]); c.lineTo(r[2], r[1] + n); c.lineTo(r[2], r[3] - n); c.lineTo(r[2] - n, r[3]); c.lineTo(r[0] + n, r[3]); c.lineTo(r[0], r[3] - n); c.lineTo(r[0], r[1] + n); c.closePath(); c.stroke(); c.globalAlpha = 1; }
  c.restore(); c.strokeStyle = 'rgba(70,40,40,.75)'; c.lineWidth = 1.6; trace(c, p); c.stroke(); return cv;
}
export const webp = (cv, w, q = 0.84) => { const o = make(w, Math.round((cv.height * w) / cv.width)), c = o.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(cv, 0, 0, o.width, o.height); return o.toDataURL('image/webp', q); };
