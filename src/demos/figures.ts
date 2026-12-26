import * as THREE from 'three/webgpu';
import type { PersonId } from './people';

// The people, as shapes against the light. Red is where the sun catches an edge,
// green is how light the cloth is, blue is a lamp of their own. They are stand-ins
// until there are real drawings, so they say who someone is and nothing more.

export const CELL = { w: 384, h: 768 } as const;
export const ORDER: readonly PersonId[] = ['ines', 'brask', 'seven', 'odile', 'hollis'];
type Dot = readonly [x: number, y: number];

/** A smooth closed shape through these points. */
function blob(points: readonly Dot[]): Path2D {
  const p = new Path2D(), n = points.length, at = (i: number): Dot => points[(i + n) % n]!;
  p.moveTo(...at(0));
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    p.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
  }
  p.closePath();
  return p;
}
/** A limb: a line that gets thicker and thinner. */
function limb(line: readonly (readonly [x: number, y: number, r: number])[]): Path2D {
  const left: Dot[] = [], right: Dot[] = [];
  line.forEach(([x, y, r], i) => {
    const a = line[Math.max(0, i - 1)]!, b = line[Math.min(line.length - 1, i + 1)]!, l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
    left.push([x + nx * r, y + ny * r]);
    right.unshift([x - nx * r, y - ny * r]);
  });
  return blob([...left, ...right]);
}
const poly = (points: readonly Dot[]): Path2D => {
  const p = new Path2D();
  points.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  p.closePath();
  return p;
};
const oval = (x: number, y: number, rx: number, ry: number, turn = 0): Path2D => {
  const p = new Path2D();
  p.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  return p;
};

type Layer = (shape: Path2D, tone: number, rim?: number) => void;
interface Kit { put: Layer; lamp: (x: number, y: number, r: number) => void; seam: (points: readonly Dot[], wide?: number, dark?: number) => void }

const FIGURES: Record<PersonId, (k: Kit) => void> = {
  // Work clothes, sleeves rolled, hair tied up out of the way. One arm is metal, and looks it.
  ines: ({ put, seam }) => {
    put(limb([[176, 430, 34], [168, 540, 27], [160, 640, 21], [158, 716, 18]]), 0.3);
    put(poly([[142, 704], [177, 704], [178, 744], [122, 744], [124, 734], [142, 724]]), 0.1);
    put(limb([[216, 430, 35], [228, 540, 28], [236, 640, 22], [238, 716, 19]]), 0.38);
    put(poly([[219, 704], [256, 704], [257, 724], [277, 734], [278, 744], [219, 744]]), 0.12);
    // The living arm rests on the hip.
    put(limb([[238, 214, 22], [282, 288, 18], [274, 330, 16], [230, 378, 14]]), 0.42);
    put(blob([[150, 196], [196, 180], [244, 196], [252, 250], [238, 330], [246, 400], [240, 450], [152, 450], [146, 400], [156, 330], [142, 250]]), 0.36);
    put(poly([[146, 392], [246, 390], [248, 414], [146, 418]]), 0.1);
    put(poly([[222, 402], [256, 402], [260, 462], [226, 466]]), 0.18);
    seam([[196, 206], [198, 390]], 3);
    seam([[160, 262], [190, 270]], 3);
    // The metal one hangs straight: a shoulder cap, two struts, and a hand like a tool.
    put(oval(142, 214, 29, 27), 0.62, 1.3);
    put(poly([[126, 236], [150, 234], [146, 312], [130, 312]]), 0.56, 1.4);
    put(oval(138, 320, 15, 15), 0.7, 1.4);
    put(poly([[126, 330], [149, 330], [144, 408], [130, 408]]), 0.56, 1.4);
    put(poly([[122, 408], [150, 408], [153, 432], [145, 456], [138, 436], [130, 458], [122, 434]]), 0.64, 1.4);
    seam([[137, 240], [138, 306]], 4, 0.8);
    seam([[137, 336], [137, 404]], 4, 0.8);
    put(limb([[196, 196, 17], [197, 160, 15]]), 0.24);
    put(blob([[162, 112], [178, 76], [212, 72], [230, 100], [226, 142], [204, 166], [180, 160], [166, 140]]), 0.32);
    put(blob([[156, 118], [164, 78], [196, 56], [230, 74], [236, 106], [222, 96], [196, 92], [178, 104], [170, 132]]), 0.08);
    put(oval(172, 54, 23, 20, -0.4), 0.08);
    put(blob([[166, 156], [198, 176], [232, 158], [242, 188], [198, 204], [156, 188]]), 0.5);
  },
  // Broad, hooded, and leaning a little on a mason's staff.
  brask: ({ put, seam }) => {
    put(poly([[300, 92], [309, 92], [306, 744], [297, 744]]), 0.34, 1.2);
    put(poly([[284, 104], [326, 104], [326, 118], [284, 118]]), 0.4, 1.2);
    seam([[305, 118], [305, 180]], 2, 0.4);
    put(limb([[164, 540, 34], [158, 640, 28], [154, 718, 25]]), 0.16);
    put(limb([[232, 540, 35], [238, 640, 29], [242, 718, 26]]), 0.2);
    put(poly([[128, 700], [180, 700], [180, 744], [108, 744], [111, 730], [128, 720]]), 0.08);
    put(poly([[215, 700], [268, 700], [269, 720], [288, 731], [290, 744], [215, 744]]), 0.1);
    put(blob([[128, 230], [196, 196], [262, 226], [292, 330], [298, 470], [278, 590], [232, 576], [196, 600], [152, 580], [104, 596], [92, 470], [104, 330]]), 0.3);
    seam([[196, 250], [186, 580]], 3);
    seam([[140, 300], [128, 580]], 3);
    seam([[248, 300], [252, 566]], 3);
    put(limb([[256, 268, 26], [290, 330, 22], [302, 372, 16]]), 0.36);
    put(oval(302, 380, 17, 19), 0.22);
    put(blob([[120, 268], [128, 214], [168, 184], [196, 196], [230, 184], [268, 216], [274, 264], [196, 306]]), 0.44);
    put(blob([[142, 196], [146, 120], [178, 76], [216, 76], [248, 118], [254, 194], [222, 226], [174, 226]]), 0.3);
    put(blob([[166, 178], [168, 130], [196, 106], [226, 130], [230, 178], [198, 212]]), 0.02, 0);
    put(blob([[176, 184], [198, 192], [220, 184], [216, 226], [198, 250], [180, 226]]), 0.24, 0.4);
  },
  // An old house robot: thin, upright, patient. It has a broom.
  seven: ({ put, lamp, seam }) => {
    put(poly([[288, 150], [296, 150], [282, 690], [274, 690]]), 0.4, 1.2);
    put(blob([[252, 676], [306, 680], [322, 746], [240, 744]]), 0.22);
    for (const y of [700, 716, 730]) seam([[250, y], [312, y + 3]], 2);
    for (const [x, t] of [[172, 0.34], [218, 0.44]] as const) {
      put(poly([[x - 9, 470], [x + 9, 470], [x + 8, 590], [x - 8, 590]]), t, 1.2);
      put(oval(x, 594, 13, 13), t + 0.12, 1.2);
      put(poly([[x - 8, 604], [x + 8, 604], [x + 10, 718], [x - 10, 718]]), t, 1.2);
      put(poly([[x - 14, 716], [x + 14, 716], [x + 24, 744], [x - 22, 744]]), t - 0.12);
    }
    put(limb([[134, 262, 10], [112, 350, 9], [140, 430, 8]]), 0.4, 1.2);
    put(oval(112, 352, 13, 13), 0.5, 1.2);
    put(blob([[142, 236], [195, 222], [250, 236], [262, 330], [248, 452], [195, 470], [142, 452], [128, 330]]), 0.5, 1.15);
    seam([[134, 320], [258, 320]], 3);
    seam([[138, 420], [252, 420]], 3);
    // A cloth apron, tied and tied again.
    put(blob([[146, 352], [195, 346], [246, 352], [254, 470], [240, 560], [196, 572], [150, 556], [138, 470]]), 0.66);
    seam([[180, 370], [172, 552]], 2, 0.3);
    seam([[214, 370], [222, 556]], 2, 0.3);
    put(oval(140, 254, 21, 21), 0.58, 1.2);
    put(oval(252, 254, 21, 21), 0.62, 1.2);
    put(limb([[256, 262, 10], [296, 318, 9], [290, 372, 9]]), 0.48, 1.2);
    put(oval(289, 380, 13, 16), 0.42);
    put(poly([[186, 186], [206, 186], [208, 230], [184, 230]]), 0.24);
    put(blob([[152, 178], [152, 122], [172, 92], [220, 92], [240, 122], [240, 178], [196, 194]]), 0.58, 1.2);
    put(blob([[164, 128], [196, 120], [230, 128], [230, 158], [196, 166], [164, 158]]), 0.03, 0);
    lamp(196, 143, 11);
    put(poly([[194, 66], [198, 66], [198, 94], [194, 94]]), 0.5);
    put(oval(196, 62, 7, 7), 0.6, 1.2);
  },
  // Long robes, a covered face, and a lantern held low.
  odile: ({ put, lamp, seam }) => {
    put(blob([[150, 226], [196, 204], [242, 226], [262, 360], [282, 540], [306, 744], [84, 744], [108, 540], [130, 360]]), 0.24);
    for (const [a, b] of [[172, 136], [196, 190], [222, 250]] as const) seam([[a, 330], [(a + b) / 2, 540], [b, 740]], 3);
    put(blob([[196, 250], [232, 250], [252, 400], [270, 560], [282, 660], [236, 700], [214, 560], [204, 400]]), 0.38);
    put(limb([[148, 248, 24], [118, 330, 26], [126, 400, 30], [152, 424, 18]]), 0.36);
    seam([[156, 420], [156, 470]], 3, 0.6);
    put(poly([[140, 470], [172, 470], [178, 484], [174, 528], [138, 528], [134, 484]]), 0.16, 1);
    lamp(156, 502, 17);
    put(blob([[134, 252], [150, 222], [196, 206], [244, 222], [260, 254], [232, 300], [196, 316], [160, 300]]), 0.46);
    // The headdress is a flat bar, and the veil hangs from it.
    put(blob([[152, 128], [160, 96], [196, 82], [234, 96], [242, 128], [248, 196], [262, 290], [228, 262], [196, 272], [164, 262], [130, 290], [144, 196]]), 0.52);
    seam([[176, 140], [168, 256]], 2, 0.3);
    seam([[196, 142], [196, 266]], 2, 0.3);
    seam([[217, 140], [226, 256]], 2, 0.3);
    put(blob([[128, 118], [138, 104], [196, 96], [256, 104], [266, 118], [256, 132], [196, 138], [138, 132]]), 0.3, 1.2);
    for (const x of [150, 173, 196, 219, 242]) lamp(x, 118, 2.4);
  },
  // A long flying coat, a scarf the wind is still in, and a cane.
  hollis: ({ put, seam }) => {
    put(limb([[176, 500, 26], [172, 620, 21], [168, 716, 19]]), 0.2);
    put(limb([[220, 500, 27], [228, 620, 22], [232, 716, 20]]), 0.24);
    put(poly([[147, 690], [189, 690], [189, 744], [124, 744], [127, 732], [147, 722]]), 0.08);
    put(poly([[211, 690], [253, 690], [254, 722], [274, 733], [276, 744], [211, 744]]), 0.1);
    put(blob([[142, 228], [196, 200], [250, 226], [260, 330], [252, 410], [272, 540], [288, 646], [246, 636], [214, 648], [200, 600], [184, 652], [146, 636], [102, 650], [120, 540], [144, 410], [134, 330]]), 0.32);
    seam([[196, 236], [197, 420], [202, 610]], 4);
    seam([[158, 430], [142, 620]], 3, 0.6);
    seam([[238, 430], [254, 620]], 3, 0.6);
    put(poly([[142, 398], [252, 396], [253, 414], [142, 418]]), 0.12);
    put(limb([[146, 250, 23], [122, 330, 20], [122, 400, 18], [138, 446, 15]]), 0.38);
    put(oval(142, 456, 13, 16), 0.2);
    put(limb([[250, 250, 25], [286, 336, 21], [298, 414, 17]]), 0.42);
    put(oval(300, 428, 16, 18), 0.24);
    put(poly([[284, 428], [322, 428], [322, 440], [308, 442], [312, 744], [304, 744], [300, 442], [284, 440]]), 0.42, 1.1);
    put(limb([[196, 206, 18], [198, 172, 16]]), 0.2);
    // The cap has flaps, and the goggles are pushed up.
    put(blob([[160, 118], [174, 80], [214, 76], [234, 104], [230, 152], [208, 176], [182, 172], [166, 150]]), 0.3);
    put(blob([[154, 160], [154, 104], [178, 66], [218, 64], [242, 100], [240, 156], [226, 176], [222, 124], [200, 108], [176, 118], [172, 176]]), 0.16);
    put(poly([[160, 92], [238, 86], [240, 104], [162, 112]]), 0.5, 1.3);
    put(blob([[150, 196], [198, 182], [246, 194], [254, 224], [198, 246], [144, 226]]), 0.6);
    put(blob([[156, 208], [120, 226], [82, 216], [40, 240], [52, 262], [92, 246], [124, 260], [160, 236]]), 0.56);
  },
};

/** Everyone in one row. */
export function figures(): THREE.Texture {
  const el = document.createElement('canvas'), w = CELL.w, h = CELL.h;
  el.width = w * ORDER.length;
  el.height = h;
  const c = el.getContext('2d')!, spare = (): CanvasRenderingContext2D => {
    const x = document.createElement('canvas');
    x.width = w;
    x.height = h;
    return x.getContext('2d')!;
  }, a = spare(), b = spare();
  ORDER.forEach((id, i) => {
    const show = (): void => c.drawImage(a.canvas, i * w, 0);
    /** Light along one side of a shape: the shape, less the same shape moved over. */
    const edge = (shape: Path2D, dx: number, dy: number, much: number, soft: number): void => {
      b.globalCompositeOperation = 'source-over';
      b.clearRect(0, 0, w, h);
      // The light comes from above, and dies away towards the ground.
      const down = b.createLinearGradient(0, 60, 0, h), red = (k: number): string => `rgb(${Math.round(255 * Math.min(1, much * k))},0,0)`;
      down.addColorStop(0, red(1));
      down.addColorStop(0.55, red(0.62));
      down.addColorStop(1, red(0.16));
      b.fillStyle = down;
      b.fill(shape);
      b.globalCompositeOperation = 'destination-out';
      b.filter = `blur(${soft}px)`;
      b.translate(dx, dy);
      b.fill(shape);
      b.setTransform(1, 0, 0, 1, 0, 0);
      b.filter = 'none';
      a.globalCompositeOperation = 'lighter';
      a.drawImage(b.canvas, 0, 0);
    };
    FIGURES[id]({
      put: (shape, tone, rim = 1) => {
        a.globalCompositeOperation = 'source-over';
        a.clearRect(0, 0, w, h);
        const fall = a.createLinearGradient(0, 40, 0, h), g = (k: number): string => `rgb(0,${Math.round(255 * Math.min(1, tone * k))},0)`;
        fall.addColorStop(0, g(1.1));
        fall.addColorStop(1, g(0.55));
        a.fillStyle = fall;
        a.fill(shape);
        if (rim) {
          edge(shape, 5.5, 4, 0.95 * rim, 1);
          edge(shape, -2.4, 2, 0.26 * rim, 0.8);
          edge(shape, 20, 14, 0.2 * rim, 7);
        }
        show();
      },
      seam: (points, wide = 3, dark = 1) => {
        c.save();
        c.translate(i * w, 0);
        c.globalCompositeOperation = 'source-atop';
        c.strokeStyle = `rgba(0,8,0,${0.55 * dark})`;
        c.lineWidth = wide;
        c.lineCap = 'round';
        c.beginPath();
        points.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
        c.restore();
      },
      lamp: (x, y, r) => {
        const glow = c.createRadialGradient(i * w + x, y, r * 0.3, i * w + x, y, r * 2.6);
        glow.addColorStop(0, 'rgba(120,60,255,1)');
        glow.addColorStop(0.35, 'rgba(60,20,220,0.8)');
        glow.addColorStop(1, 'rgba(0,0,120,0)');
        c.fillStyle = glow;
        c.beginPath();
        c.arc(i * w + x, y, r * 2.6, 0, Math.PI * 2);
        c.fill();
      },
    });
  });
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.NoColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  return t;
}
