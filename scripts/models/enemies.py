"""Models the enemies in Blender from the art team's sheet, seen from the front.

The outline gives the shape, the painting its surface. One round machine is
turned on a lathe. Usage and needs: see ships.py. Reads 09-Enemies.png.
"""
import math, sys
from pathlib import Path
import bpy, cv2, numpy as np
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import Pack, cut, dome, relief, ridge, round_, solid

art = Path(sys.argv[1]); root = Path(__file__).resolve().parents[2]
sheet = np.asarray(Image.open(art / '09-Enemies.png').convert('RGB')).astype(np.float32)
# Box on the sheet, half its width in metres, and the row that sits on its middle.
SHAPES = {
    'mite': ((92, 96, 412, 416), 1.9, 235), 'gunner': ((490, 118, 1048, 380), 4.6, 264), 'ram': ((1066, 46, 1504, 444), 3.7, 240),
    'kite': ((508, 494, 1030, 960), 2.7, 740), 'moon': ((1070, 512, 1504, 964), 3.6, 800),
}
CELL = 256

def build(name, mask):
    """Corners in cell pixels, and depth in metres."""
    if name == 'mite':
        rows = [r for r in range(mask.shape[0]) if mask[r].any()]; w = np.array([mask[r].sum() / 2 if mask[r].any() else 0 for r in range(mask.shape[0])]); v, f, uv = [], [], []
        stops = [rows[0], 40, 46, 55, 78, 86, 118, 150, 172, 200, 216, 246, 268, rows[-1]]; k = 1.9 / 160; N = 12
        for r in stops:
            for i in range(N):
                a = 2 * math.pi * i / N; q = max(1.0, w[min(r, len(w) - 1)] - 1)
                v.append((161 + math.cos(a) * q, float(r), math.sin(a) * q * k)); uv.append((161 + math.cos(a) * q * 0.985, float(r)))
        for j in range(len(stops) - 1):
            for i in range(N): p, q = (i + 1) % N, N * j; f += [(q + i, q + p, q + N + p), (q + i, q + N + p, q + N + i)]
        for q in (0, N * (len(stops) - 1)): f += [(q, q + i, q + i + 1) for i in range(1, N - 1)]
        return v, f, uv
    if name == 'gunner':
        mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7), np.uint8)) > 0
        n, lab, st, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=4); mask = lab == 1 + st[1:, 4].argmax()
        sweep = lambda x: -1.5 * (abs(x - 279) / 279) ** 1.6
        v, f = relief(mask, lambda d, x, y: 0.12 + 0.5 * round_(d, 30) + 1.15 * dome(x, y, 279, 146, 48) + 0.3 * ridge(x, y, 279, 10, 279, 250, 34) + sweep(x), lambda d, x, y: 0.1 + 0.5 * round_(d, 40) + 0.9 * dome(x, y, 279, 146, 70) - sweep(x), 19, 2.2)
    elif name == 'ram':
        v, f = relief(mask, lambda d, x, y: 0.15 + 0.5 * round_(d, 36) + 1.7 * ridge(x, y, 220, 60, 220, 330, 88) + 0.5 * round_(d, 90) - 0.9 * max(0, abs(x - 220) - 120) / 100, lambda d, x, y: 0.12 + 1.1 * round_(d, 80) + 0.9 * max(0, abs(x - 220) - 120) / 100, 21, 2.4)
    elif name == 'kite':
        v, f = relief(mask, lambda d, x, y: 0.05 + 0.75 * ridge(x, y, 261, 190, 261, 430, 52) + 0.12 * round_(d, 30) - 0.8 * (abs(x - 261) / 261) ** 1.4, lambda d, x, y: 0.05 + 0.6 * ridge(x, y, 261, 190, 261, 380, 70) + 0.8 * (abs(x - 261) / 261) ** 1.4, 27, 3)
    else:
        v, f = relief(mask, lambda d, x, y: 0.14 + 0.62 * round_(d, 30) + 0.95 * dome(x, y, 217, 298, 52) + 0.25 * round_(d, 60), lambda d, x, y: 0.12 + 0.75 * round_(d, 44), 19, 2.4)
    return v, f, [(x, y) for x, y, _ in v]

bpy.ops.wm.read_factory_settings(use_empty=True)
atlas = np.zeros((CELL, CELL * len(SHAPES), 3), np.float32); pack = Pack()
for col, (name, (box, half, middle)) in enumerate(SHAPES.items()):
    p, mask = cut(sheet, box); w, h = box[2] - box[0], box[3] - box[1]; k = half / (w / 2)
    atlas[:, col * CELL:(col + 1) * CELL] = cv2.resize(p, (CELL, CELL), interpolation=cv2.INTER_AREA)
    v, f, uv = build(name, mask)
    ob = solid(name, [((x - w / 2) * k, -(y + box[1] - middle) * k, z) for x, y, z in v], f, uv, dict(mite=230, gunner=460, ram=460, kite=260, moon=480)[name])
    pack.add(name, ob, lambda x, y: ((col + min(w - 2, max(2, x)) / w) / len(SHAPES), min(h - 2, max(2, y)) / h))
Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)).save(root / 'src/render/art/enemies.webp', quality=88, method=6)
pack.write(root / 'src/render/enemies-data.ts', 'enemies.py', 'ENEMIES', 'ENEMY_DATA')
