// The town and who lives in it, painted on nothing so they can stand anywhere.
export function town({ R, TAU, INK, brush, slash, poly, glow, star, sparkle, cloud, solid, lathe, box, crystal, mixc, PLACES, STONE, shipFaces, jet, NIGHT }) {
  /** A smooth closed shape through points, with an ink line and anything painted inside it. */
  const blob = (c, pts, fill, { line = 7, inside = null, open = false } = {}) => {
    const path = () => { c.beginPath(); const n = pts.length, mid = (i) => [(pts[i % n][0] + pts[(i + 1) % n][0]) / 2, (pts[i % n][1] + pts[(i + 1) % n][1]) / 2]; c.moveTo(...mid(n - 1)); for (let i = 0; i < n; i++) c.quadraticCurveTo(...pts[i], ...mid(i)); c.closePath(); };
    c.lineJoin = 'round'; if (!open) { c.strokeStyle = INK; c.lineWidth = line * 2; path(); c.stroke(); }
    c.fillStyle = fill; path(); c.fill(); if (inside) { c.save(); path(); c.clip(); inside(); c.restore(); }
  };
  const oval = (c, x, y, rx, ry, fill, line = 6, turn = 0) => { c.beginPath(); c.ellipse(x, y, rx, ry, turn, 0, TAU); if (line) { c.strokeStyle = INK; c.lineWidth = line * 2; c.stroke(); } c.fillStyle = fill; c.fill(); };
  const limb = (c, pts, w, fill) => { c.lineCap = c.lineJoin = 'round'; for (const [k, col] of [[14, INK], [0, fill]]) { c.strokeStyle = col; c.lineWidth = w + k; c.beginPath(); pts.forEach((p) => c.lineTo(...p)); c.stroke(); } };
  const STEEL = [['#2b2140', '#5d5380', '#b9b2d2'], ['#6e1a2c', '#c5323f', '#ff8d6c'], ['#7a4a1a', '#d08a32', '#ffe09a']];
  return {
    /** Molt, a hermit crab who lives in a crashed engine. */
    molt(c) {
      const O = '#e8653a', D = '#a8352f', L = '#ffa565';
      c.translate(34, 70);
      for (let i = 0; i < 4; i++) cloud(c, 396 + i * 6, 70 - i * 18, 60 + i * 12, '#fff0dc', '#d8b0a8');
      solid(c, lathe([[-1.75, 0.3], [-1.75, 0.6, 1], [-1.3, 0.7, 1], [-1.3, 0.82], [-0.2, 1.1], [0.7, 1.12], [0.7, 1.22, 2], [1, 1.22, 2], [1, 0.98], [1.02, 0]], 12), 312, 232, 104, [-0.62, 0.42, 0.1], STEEL, { line: 7 });
      solid(c, lathe([[-0.7, 0.16], [0.7, 0.16], [0.7, 0.24, 1], [0.95, 0.24, 1], [0.95, 0, 1]], 8), 388, 122, 46, [0.1, -1.35, 0.2], STEEL, { line: 6 });
      // Legs, then the big claw behind the face.
      for (const [a, b] of [[[250, 372], [330, 398]], [[286, 356], [380, 372]]]) limb(c, [[210, 340], a, [b[0], b[1] + 46]], 20, D);
      for (const a of [[[110, 372], [58, 398], [40, 440]], [[140, 390], [112, 424], [104, 452]]]) limb(c, a, 20, D);
      blob(c, [[92, 268], [120, 218], [190, 206], [246, 244], [256, 312], [216, 372], [140, 378], [94, 334]], O, { inside: () => { brush(c, 90, 370, 250, 330, 60, D, { dry: 0.5 }); brush(c, 110, 236, 210, 224, 30, L, { dry: 0.7 }); } });
      for (const [x, y, r] of [[118, 146, 40], [208, 134, 44]]) { limb(c, [[x + (160 - x) * 0.55, 226], [x, y + 20]], 18, O); oval(c, x, y, r, r, '#c98a3a'); oval(c, x, y, r * 0.76, r * 0.76, '#7fe6e0', 3); c.save(); c.beginPath(); c.arc(x, y, r * 0.74, 0, TAU); c.clip(); poly(c, [[x - r, y + r * 0.2], [x + r, y - r * 0.3], [x + r, y + r], [x - r, y + r]], '#3aa6b4'); c.restore(); oval(c, x + 3, y + 4, r * 0.3, r * 0.36, INK, 0); oval(c, x - 5, y - 8, r * 0.14, r * 0.14, '#fff', 0); }
      limb(c, [[156, 142], [166, 140]], 8, '#c98a3a');
      c.strokeStyle = INK; c.lineWidth = 9; c.lineCap = 'round'; c.beginPath(); c.moveTo(128, 288); c.quadraticCurveTo(172, 330, 222, 280); c.stroke(); poly(c, [[142, 303], [162, 311], [160, 326], [146, 318]], '#fff6e2');
      for (const x of [112, 232]) oval(c, x, 276, 12, 7, '#ff9a86', 0);
      // The claw, and the spanner it never puts down.
      c.save(); c.translate(62, 236); c.rotate(-0.42); poly(c, [[-11, -190], [11, -190], [13, 30], [-13, 30]].map(([a, b]) => [a * 1.6, b]), INK); poly(c, [[-10, -186], [10, -186], [10, 30], [-10, 30]], '#cfc8e4'); poly(c, [[-10, -186], [-2, -186], [-2, 30], [-10, 30]], '#fffaf0'); c.fillStyle = INK; c.beginPath(); c.arc(0, -206, 46, 0, TAU); c.fill(); c.fillStyle = '#cfc8e4'; c.beginPath(); c.arc(0, -206, 37, 0, TAU); c.fill(); poly(c, [[-14, -262], [14, -262], [14, -206], [-14, -206]], INK); c.restore();
      limb(c, [[108, 320], [58, 300], [44, 262]], 26, O);
      blob(c, [[10, 262], [-4, 196], [28, 150], [58, 168], [50, 206], [78, 176], [110, 192], [104, 246], [64, 286]], O, { inside: () => { brush(c, 8, 270, 100, 262, 34, D, { dry: 0.4 }); brush(c, 14, 176, 34, 162, 26, L, { dry: 0.6 }); } });
      blob(c, [[216, 336], [250, 300], [300, 306], [306, 336], [268, 338], [300, 356], [284, 382], [238, 376]], O, { inside: () => brush(c, 220, 380, 300, 372, 26, D, { dry: 0.4 }) });
    },
    /** The Liar, a sky pufferfish in a captain's hat. Every fib puffs it up a little more. */
    liar(c) {
      const O = '#ffb347', D = '#e07a3a', L = '#ffdc8a', CREAM = '#fff3d8';
      // Tail and side fins, like little sails.
      blob(c, [[352, 300], [430, 226], [462, 262], [440, 306], [464, 352], [430, 384]], '#ff7a5a', { inside: () => { for (const y of [262, 306, 348]) brush(c, 366, 302, 456, y, 9, '#ffc08a', { dry: 0.4 }); } });
      blob(c, [[84, 300], [22, 262], [8, 304], [30, 344], [88, 346]], '#ff7a5a', { inside: () => { for (const y of [284, 312, 334]) brush(c, 84, 322, 12, y, 9, '#ffc08a', { dry: 0.4 }); } });
      // Soft little points all the way round.
      for (let i = 0; i < 22; i++) { const a = i / 22 * TAU + 0.1, x = 226 + Math.cos(a) * 150, y = 296 + Math.sin(a) * 142, q = (r, b) => [x + Math.cos(a + b) * r, y + Math.sin(a + b) * r]; poly(c, [q(36, 0), q(24, 1.6), q(24, -1.6)], INK); poly(c, [q(23, 0), q(15, 1.6), q(15, -1.6)], L); }
      oval(c, 226, 296, 158, 150, O, 7);
      c.save(); c.beginPath(); c.ellipse(226, 296, 158, 150, 0, 0, TAU); c.clip();
      brush(c, 330, 170, 390, 400, 80, D, { dry: 0.4 }); brush(c, 100, 214, 220, 158, 34, L, { dry: 0.6 });
      oval(c, 216, 420, 150, 112, CREAM, 0); brush(c, 250, 430, 350, 380, 40, '#f0d0a4', { dry: 0.4 });
      for (const [x, y, r] of [[118, 214, 13], [342, 246, 16], [356, 296, 10], [320, 204, 9], [94, 252, 8]]) oval(c, x, y, r, r * 0.8, D, 0);
      c.restore();
      // Eyes looking anywhere but at you.
      for (const [x, r] of [[158, 45], [284, 45]]) { oval(c, x, 256, r, r * 1.06, '#fffaf0', 6); oval(c, x + 17, 250, r * 0.55, r * 0.62, '#2a6a8c', 0); oval(c, x + 19, 250, r * 0.36, r * 0.42, INK, 0); oval(c, x + 8, 236, 9, 10, '#fff', 0); oval(c, x + 26, 262, 5, 5, '#fff', 0); }
      limb(c, [[120, 196], [178, 184]], 9, D); limb(c, [[262, 170], [318, 190]], 9, D);
      for (const x of [116, 332]) oval(c, x, 316, 24, 14, '#ff8f7a', 0);
      // A very innocent whistle.
      oval(c, 224, 326, 20, 17, '#ff8f7a', 6); oval(c, 224, 326, 8, 7, INK, 0);
      for (const [x, y, s] of [[52, 200, 1], [22, 150, 0.8]]) { c.lineCap = 'round'; for (const [w, col] of [[15, INK], [6, '#fff3d8']]) { c.strokeStyle = c.fillStyle = col; c.lineWidth = w * s; c.beginPath(); c.moveTo(x + 10 * s, y); c.lineTo(x + 10 * s, y - 42 * s); c.quadraticCurveTo(x + 24 * s, y - 36 * s, x + 30 * s, y - 22 * s); c.stroke(); c.beginPath(); c.ellipse(x, y, (6 + w) * s, (3 + w * 0.8) * s, -0.4, 0, TAU); c.fill(); } }
      // Scarf, and medals for things that never happened.
      blob(c, [[92, 372], [160, 398], [226, 404], [300, 396], [360, 366], [352, 402], [226, 436], [104, 408]], '#d8364a', { line: 6, inside: () => brush(c, 100, 412, 350, 404, 16, '#8f1f33', { dry: 0.4 }) });
      for (const [x, y, col] of [[168, 412, '#ffcf5a'], [226, 420, '#9ae0ff'], [284, 410, '#c8f0a0']]) { poly(c, [[x - 9, y - 10], [x + 9, y - 10], [x + 6, y + 14], [x - 6, y + 14]], INK); poly(c, [[x - 6, y - 8], [x + 6, y - 8], [x + 4, y + 12], [x - 4, y + 12]], '#6a4a9a'); oval(c, x, y + 22, 15, 15, col, 4); star(c, x, y + 22, 9, '#fffaf0', 5, 0.45, -1.571); }
      // Hat, two sizes too grand.
      c.save(); c.translate(228, 118); c.rotate(-0.1); blob(c, [[-118, 26], [-96, -40], [0, -84], [96, -46], [122, 22], [0, 40]], '#2c2348', { inside: () => brush(c, -100, -10, 60, -56, 34, '#5f4f8c', { dry: 0.7 }) }); poly(c, [[-112, 8], [116, 8], [116, 34], [-112, 34]], INK); poly(c, [[-108, 11], [112, 11], [112, 30], [-108, 30]], '#ffcf5a'); star(c, 4, -20, 32, INK, 5, 0.45, -1.571); star(c, 4, -20, 23, '#ffcf5a', 5, 0.45, -1.571); c.restore();
    },
    /** The rock it all stands on. */
    isle(c) {
      const top = 300, edge = [[20, top + 24], [90, top - 6], [240, top - 20], [430, top - 26], [640, top - 18], [780, top], [846, top + 30]];
      const low = [[800, top + 90], [720, top + 160], [650, top + 190], [590, top + 280], [500, top + 330], [440, top + 420], [380, top + 320], [290, top + 270], [230, top + 180], [120, top + 140], [50, top + 80]];
      poly(c, [...edge, ...low].map(([x, y]) => [430 + (x - 430) * 1.014, 470 + (y - 470) * 1.03]), INK); poly(c, [...edge, ...low], '#6b3047');
      c.save(); c.beginPath(); [...edge, ...low].forEach((p) => c.lineTo(...p)); c.closePath(); c.clip();
      for (let i = 0; i < 26; i++) { const x = R(20, 840), y = R(top + 20, top + 230), w = R(40, 120), t = x < 380 ? pickTone(R(0, 1), ['#a8505a', '#8c3f50', '#d07a68']) : pickTone(R(0, 1), ['#4a2038', '#5a2840', '#37162e']); poly(c, [[x, y], [x + w * 0.6, y - R(10, 40)], [x + w, y + R(10, 50)], [x + w * 0.5, y + R(70, 170)]], t); }
      for (let i = 0; i < 12; i++) brush(c, R(60, 380), R(top + 40, top + 220), R(80, 420), R(top + 80, top + 260), 14, '#e09a7a', { dry: 1, alpha: 0.5 });
      poly(c, [[0, top - 60], [860, top - 60], [860, top + 40], [700, top + 30], [430, top + 22], [160, top + 34], [0, top + 50]], '#c98a62'); for (let i = 0; i < 40; i++) { const x = R(0, 860), y = R(top - 24, top + 30); brush(c, x, y, x + R(40, 150), y + R(-3, 3), R(5, 12), pickTone(R(0, 1), ['#e8b482', '#a8654e', '#f6d0a0']), { dry: 1, alpha: 0.7 }); }
      c.restore();
      // Red leaves spill over the edge, and lanterns hang from them.
      for (let i = 0; i < 40; i++) { const x = R(24, 838), y = top + 30 + 14 * Math.sin(x / 60) + R(-8, 12); for (const [r, col] of [[R(16, 28), '#7d1830'], [R(10, 18), '#c62c3a'], [R(4, 9), '#ff7a5a']]) { c.fillStyle = col; c.beginPath(); c.ellipse(x + R(-5, 5), y - r * 0.2 + R(-5, 3), r * 1.25, r * 0.72, R(-0.4, 0.4), 0, TAU); c.fill(); } }
      for (let i = 0; i < 15; i++) { const x = R(60, 800); slash(c, x, top + 30, x + R(-16, 16), top + R(90, 190), 4, '#8a1c30', R(-8, 8)); }
    },
    ...Object.fromEntries(Object.entries(PLACES).map(([id, b]) => [`place-${id}`, (c) => { const s = 74 * (b.size ? b.size / 112 : 1), tall = Math.max(...b.f.flatMap((f) => f.p.map((p) => p[1]))); solid(c, b.f, 200, 440, s, [0.42, 0.2, 0], STONE, { line: 5, far: 26 }); c.save(); c.translate(200, 440 - tall * s * 0.98); c.scale(0.66, 0.66); b.top(c, 0, 0, s / 0.66); c.restore(); }])),
    /** Your ship, for the front of the box. */
    hero(c) { for (const k of [-1, 1]) { jet(c, 300 + k * 70, 330, 300 + k * 190, 640, 46, '#ff5a3a'); jet(c, 300 + k * 70, 330, 300 + k * 160, 560, 24, '#ffc06a'); } solid(c, shipFaces, 300, 230, 112, [0, 0.62, -0.1], NIGHT, { line: 7, rim: '#ffd9b0' }); },
  };
}
const pickTone = (k, a) => a[Math.min(a.length - 1, Math.floor(k * a.length))];
