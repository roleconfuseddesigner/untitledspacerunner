"""Models the Low Choir and the Thunderhead from the art team's front views.

Usage and needs: see ships.py. Reads 07-Drowned-Boss.png and 08-Storm-Boss.png.
"""
import math, sys
from pathlib import Path
import bpy, cv2, numpy as np
from mathutils.bvhtree import BVHTree
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import Pack, cut, dome, relief, ridge, round_, solid
art = Path(sys.argv[1]); root = Path(__file__).resolve().parents[2]
load = lambda n: np.asarray(Image.open(art / n).convert('RGB')).astype(np.float32)
bpy.ops.wm.read_factory_settings(use_empty=True)
CHOIR, STORM = (22, 22, 752, 368), (76, 10, 816, 502); W = 740; H1, H2 = 346, 492; H = H1 + H2
pack = Pack(900); atlas = np.zeros((H, W, 3), np.float32)
oval = lambda x, y, cx, cy, a, b: math.sqrt(max(0, 1 - ((x - cx) / a) ** 2 - ((y - cy) / b) ** 2))

# The Low Choir. Its heart is on the sheet at 404, 290, and in the game at 0, -4.4.
p, mask = cut(load('07-Drowned-Boss.png'), CHOIR); cx, cy, k = 405 - 22, 290 - 22, 0.0836
X, Y = lambda x: (x - cx) * k, lambda y: (cy - y) * k - 4.4
jaw = np.zeros(mask.shape, np.uint8)
half = [(38, 236), (62, 240), (100, 262), (72, 312), (22, 342), (24, 300), (42, 278), (42, 256)]
for s in (1, -1): cv2.fillPoly(jaw, [np.array([(cx + s * x, y) for x, y in half], np.int32)], 1)
paint = p.copy()
# Behind the jaws it is dark.
ys, xs = np.mgrid[0:mask.shape[0], 0:mask.shape[1]]; inside = cv2.dilate(jaw, np.ones((5, 5), np.uint8)) > 0
hole = np.clip(1 - np.hypot((xs - cx) / 62, (ys - cy) / 58), 0, 1)[..., None]; dark = np.array([58, 44, 56]) * (1 - hole * 0.7)
under = np.where(inside[..., None] | (np.hypot(xs - cx, ys - cy) < 44)[..., None], dark, p)
atlas[:H1, :mask.shape[1]] = under
# The jaws keep their own paint, in a spare corner of the picture below the wings.
JX, JY, jw, jh = 0, 236, 108, 110
jx0 = cx - 106; atlas[JY:JY + jh, JX:JX + jw] = p[JY:JY + jh, jx0:jx0 + jw]; right = cx; RX = W - 110
atlas[JY:JY + jh, RX:RX + 108] = p[JY:JY + jh, right:right + 108]
u = lambda x, y: (min(W - 2, max(1, x)) / W, min(H1 - 2, max(1, y)) / H)
made = {}
m = mask & (np.abs(xs - cx) < 116)
def front(d, x, y):
    low = oval(x, y, cx, 236, 118, 122); pipes = 1.5 * round_(d, 7)
    return 1 + 9.5 * low + pipes + 2.2 * oval(x, y, cx, 185, 66, 60) - 6 * dome(x, y, cx, cy, 44)
v, f = relief(m, front, lambda d, x, y: 1 + 7 * round_(d, 60), 9, 1.4)
made['choirBody'] = (solid('choirBody', [(X(x), Y(y), z) for x, y, z in v], f, [(x, y) for x, y, _ in v], 3200, 40), u)
for s, name in ((-1, 'choirLeft'), (1, 'choirRight')):
    m = mask & ((xs - cx) * s > 92) & (jaw == 0)
    def deep(x): t = min(1, max(0, (abs(x - cx) - 60) / 300)); return 5 - 15 * t ** 1.7
    v, f = relief(m, lambda d, x, y: 0.35 + 1.5 * round_(d, 26) + deep(x), lambda d, x, y: 0.35 + 1.1 * round_(d, 30) - deep(x), 11, 1.6)
    made[name] = (solid(name, [(X(x) - s * 5, Y(y), z) for x, y, z in v], f, [(x, y) for x, y, _ in v], 1100, 40), u)
    m = mask & (jaw > 0) & ((xs - cx) * s > 0)
    v, f = relief(m, lambda d, x, y: 9.5 + 2.6 * round_(d, 34) + 1.6 * (1 - min(1, abs(x - cx) / 100)), lambda d, x, y: -7.5 - 1.2 * (1 - min(1, abs(x - cx) / 100)) - 0.8 * round_(d, 30), 7, 1.2)
    move = (lambda x, y: (max(1, x - jx0 + JX) / W, y / H)) if s < 0 else (lambda x, y: ((x - right + RX) / W, y / H))
    made['jaw' + name[5:]] = (solid('jaw' + name[5:], [(X(x) - s * 3.4, Y(y) + 1.6, z - 9) for x, y, z in v], f, [(x, y) for x, y, _ in v], 420, 40), move)
for n, (ob, spot) in made.items(): pack.add(n, ob, spot, 7)

# The Thunderhead. The jewel in its brow is on the sheet at 446, 200, and in the game at 0, 5.
p, mask = cut(load('08-Storm-Boss.png'), STORM); atlas[H1:, :] = p; cx, cy, k = 446 - 76, 200 - 10, 0.078
def face(d, x, y):
    f_ = oval(x, y, cx, 224, 70, 102); arm = 1.4 * round_(d, 26); wing = ridge(x, y, cx, 200, 100, 200, 34) + ridge(x, y, cx, 200, 640, 200, 34)
    return 0.5 + arm + 8.5 * f_ ** 0.8 + 2.2 * min(1, wing) + 1.6 * dome(x, y, cx, cy, 27)
v, f = relief(mask, face, lambda d, x, y: 0.5 + 1.4 * round_(d, 24) + 5 * oval(x, y, cx, 230, 170, 120), 8, 1.3, 24)
ob = solid('thunderhead', [((x - cx) * k, (cy - y) * k + 5, z) for x, y, z in v], f, [(x, y) for x, y, _ in v], 6200, 40)
pack.add('thunderhead', ob, lambda x, y: (min(W - 2, max(1, x)) / W, (H1 + min(H2 - 2, max(1, y))) / H), 6)
Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)).save(root / 'src/render/art/bosses.webp', quality=90, method=6)
pack.write(root / 'src/render/bosses-data.ts', 'bosses.py', 'BOSSES', 'BOSS_DATA')
print('jewel at', cx / W, (H1 + cy) / H)
