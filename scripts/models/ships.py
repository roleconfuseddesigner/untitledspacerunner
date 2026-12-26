"""Models the ships in Blender from the art team's sheet, seen from above.

Each part is cut out along its painted outline, given thickness, bevelled and
shaded where parts meet. The painting becomes its surface.

Usage: python ships.py <folder with 10-Ship-Sets.png> <folder for previews>
Needs Python 3.13 with bpy, numpy, scipy, pillow and opencv-python-headless.
The sheet itself is never committed.
"""
import base64, math, sys
from pathlib import Path
import bpy, cv2, numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import Delaunay

art, out = Path(sys.argv[1]), Path(sys.argv[2])
root = Path(__file__).resolve().parents[2]
sheet = np.asarray(Image.open(art / '10-Ship-Sets.png').convert('RGB')).astype(np.float32)
TOP, HIGH, HALF = 452, 440, 184
MIDDLE = dict(courier=208.5, bastion=579, halberd=957, reliquary=1337.5)
SETS = ['courier', 'kestrel', 'bastion', 'halberd', 'reliquary']
FEET = 821  # Where the engines end on the sheet.
LONG = 0.0122
WIDE, BODY, SPREAD = 0.0135, 46, 1.36
ENGINE = (0.43, -0.02, 1.25)

def cell(name):
    """The right half of a ship and its outline, on a clean ground."""
    c = MIDDLE['courier' if name == 'kestrel' else name]
    xs = c + np.arange(HALF)
    a, k = np.floor(xs).astype(int), (xs % 1)[None, :, None]
    p = sheet[TOP:TOP + HIGH, a] * (1 - k) + sheet[TOP:TOP + HIGH, a + 1] * k
    green = p[..., 1] - np.maximum(p[..., 0], p[..., 2])
    solid = green < 9
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid.astype(np.uint8), connectivity=4)
    keep = np.isin(lab, [i for i in range(1, n) if st[i, 4] > 60])
    # Paint a little past the edge, so no green ever shows.
    inner = distance_transform_edt(keep) > 1.5
    _, (iy, ix) = distance_transform_edt(~inner, return_indices=True)
    p = p[iy, ix]
    if name == 'kestrel':
        red = np.clip((p[..., 0] - np.maximum(p[..., 1], p[..., 2]) * 1.35) / 40, 0, 1)[..., None]
        v = p.max(-1, keepdims=True)
        p = p * (1 - red) + v * np.array([0.36, 0.66, 0.74]) * red
    return p, keep

def across(px):
    a = abs(px)
    return math.copysign((min(a, BODY) * SPREAD + max(0, a - BODY)) * WIDE, px)
def along(py): return ENGINE[2] - (FEET - (py + TOP)) * LONG

def region(mask, poly=None, box=None):
    m = np.zeros_like(mask)
    if box: x0, x1, y0, y1 = box; m[max(0, y0 - TOP):y1 - TOP, x0:x1] = True
    if poly is not None:
        t = np.zeros(mask.shape, np.uint8)
        cv2.fillPoly(t, [np.array([(x, y - TOP) for x, y in poly], np.int32)], 1)
        m = t > 0
    m &= mask
    n, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=4)
    return lab == 1 + st[1:, 4].argmax() if n > 1 else m

class Part:
    def __init__(self): self.v, self.f, self.uv = [], [], []
    def add(self, v, f, uv):
        n = len(self.v); self.v += v; self.uv += uv; self.f += [tuple(i + n for i in t) for t in f]
    def slab(self, mask, top, under, step=7, fine=0.9, centre=False, flip=False, lift=lambda x, z: 0):
        """A solid from an outline: `top` and `under` give its height, from the distance to the edge."""
        big = cv2.copyMakeBorder(mask.astype(np.uint8), 2, 2, 0 if centre else 2, 2, cv2.BORDER_CONSTANT)
        if centre: big = np.concatenate([big[:, :0:-1], big], 1)
        c = max(cv2.findContours(big, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=cv2.contourArea)
        c = cv2.approxPolyDP(c, fine, True)[:, 0].astype(float)
        rim = []
        for i in range(len(c)):
            a, b = c[i], c[(i + 1) % len(c)]
            n = max(1, round(np.hypot(*(b - a)) / (step * 1.5)))
            rim += [a + (b - a) * t / n for t in range(n)]
        dist = cv2.distanceTransform(big, cv2.DIST_L2, 5)
        inner = []
        for ring in (2.2, 5.5):
            m = (dist > ring).astype(np.uint8)
            for k in cv2.findContours(m, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
                if len(k) > 8: inner += list(k[::max(2, step - 1), 0].astype(float))
        ys, xs = np.mgrid[0:big.shape[0]:step, 0:big.shape[1]:step]
        xs = xs + (ys // step % 2) * step / 2
        for x, y in zip(xs.ravel(), ys.ravel()):
            if x < big.shape[1] and dist[int(y), int(x)] > 8.5: inner.append(np.array([x, float(y)]))
        pts = np.array(rim + inner); n = len(rim)
        tri = Delaunay(pts).simplices
        poly = np.array(rim, np.float32)
        keep = [t for t in tri if cv2.pointPolygonTest(poly, tuple(map(float, pts[t].mean(0))), False) > 0]
        off = mask.shape[1] - 1 + (2 if not centre else 0) if centre else 2
        px = pts[:, 0] - (big.shape[1] // 2 if centre else 2); py = pts[:, 1] - 2
        smooth = lambda i: dist[min(int(pts[i, 1]), big.shape[0] - 1), min(int(pts[i, 0]), big.shape[1] - 1)]
        v, uv = [], []
        for s, height in ((1, top), (-1, under)):
            for i in range(len(pts)):
                x, d = px[i], 0 if i < n else smooth(i)
                X, Z = across(x), along(self.turn(py[i]) if flip else py[i])
                v.append((X, height(d, x, py[i] + TOP) * s + lift(X, Z), Z)); uv.append((abs(x), py[i]))
        m = len(pts); f = []
        for a, b, c_ in keep:
            up = np.cross(np.subtract(v[b], v[a]), np.subtract(v[c_], v[a]))[1] > 0
            t = (a, b, c_) if up else (a, c_, b)
            f += [t, tuple(m + i for i in reversed(t))]
        for i in range(n):
            j = (i + 1) % n; f.append((i, j, m + j)); f.append((i, m + j, m + i))
        self.add(v, f, uv)
    @staticmethod
    def turn(py): return 2 * (742 - TOP) - py - 40
    def lathe(self, x, y, rings, sides=16, lit=None, squash=1.0):
        """A round thing pointing forwards. Each ring is [row on the sheet, radius, column it is painted from]."""
        v, uv, f = [], [], []
        for row, r, col, *own in rings:
            for i in range(sides):
                a = 2 * math.pi * i / sides
                v.append((x + math.cos(a) * r, y + math.sin(a) * r * squash, along(row - TOP)))
                c, w = col
                uv.append((c + math.cos(a) * w, (own[0] if own else row) - TOP))
        for k in range(len(rings) - 1):
            for i in range(sides):
                j = (i + 1) % sides; a, b = k * sides, (k + 1) * sides
                f += [(a + i, a + j, b + j), (a + i, b + j, b + i)]
        self.add(v, f, uv)

def pads(s):
    d = lambda k: lambda q: min(1, q / k)
    return d(s)
bevel = lambda q, r: math.sqrt(max(0, 1 - (1 - min(1, q / r)) ** 2))
bump = lambda x, y, cx, cy, a, b: math.sqrt(max(0, 1 - ((x - cx) / a) ** 2 - ((y - cy) / b) ** 2))

def hull(name, p, mask):
    o = Part()
    ends = dict(courier=742, kestrel=742, bastion=742, halberd=742, reliquary=700)[name]
    m = region(mask, box=(0, 54, 450, ends))
    if name in ('bastion', 'halberd'): m = region(m, box=(0, 53, 450, ends))
    m[:, 0] |= m[:, 1]
    rows = np.array([m[r].nonzero()[0].max() if m[r].any() else 0 for r in range(HIGH)], float)
    wide = gaussian_filter(rows, 5)
    cy, ca, cb = dict(courier=(596, 13.5, 45), kestrel=(596, 13.5, 45), bastion=(577, 13, 34), halberd=(584, 13, 36), reliquary=(583, 13, 34))[name]
    def top(d, x, y):
        w = max(3, wide[min(HIGH - 1, max(0, int(y - TOP)))])
        k = min(1, abs(x) / (w + 1))
        body = min(0.42, 0.1 + w * 0.0092) * (1 - k ** 2.4) ** 0.5
        rise = np.clip((y - 640) / 30, 0, 1)
        return body + 0.17 * bump(x, y, 0, cy, ca, cb) + 0.05 * rise * (abs(x) < 9) + 0.04 * (d > 5)
    under = lambda d, x, y: min(0.2, 0.03 + wide[min(HIGH - 1, max(0, int(y - TOP)))] * 0.0052) * bevel(d, 26)
    o.slab(m, top, under, step=5, centre=True, lift=lambda x, z: 0.02)
    return o

def wings(name, p, mask):
    o = Part()
    if name in ('courier', 'kestrel'):
        m = region(mask, poly=[(46, 640), (184, 640), (184, 840), (60, 790), (50, 772), (45, 735)])
        up = -0.13 if name == 'courier' else 0.16
        o.slab(m, lambda d, x, y: 0.035 + 0.12 * bevel(d, 24) * np.clip((190 - x) / 120, 0.25, 1), lambda d, x, y: 0.03 + 0.05 * bevel(d, 20),
               flip=name == 'kestrel', lift=lambda x, z: 0.06 + up * max(0, abs(x) - 0.8))
        # A small fin leans out over each engine.
    elif name == 'bastion':
        m = region(mask, box=(55, 184, 590, 870))
        plate = gaussian_filter((p.min(-1) > 125).astype(np.float32), 1.2)
        def top(d, x, y):
            r = min(1, max(0, plate[min(HIGH - 1, int(y - TOP)), min(HALF - 1, int(x))] * 1.6 - 0.3)) if x > 50 and not (85 < x < 140 and 670 < y < 780) else 0
            return 0.14 + 0.07 * bevel(d, 5) + 0.07 * r * (d > 1.5)
        o.slab(m, top, lambda d, x, y: 0.1 + 0.07 * bevel(d, 12), step=6, lift=lambda x, z: 0.14 - 0.16 * max(0, abs(x) - 0.9) ** 1.7)
    elif name == 'halberd':
        body = region(mask, box=(54, 184, 648, 890))
        rail = region(mask, box=(54, 122, 612, 652))
        lift = lambda x, z: 0.08 - 0.05 * max(0, abs(x) - 0.9)
        def top(d, x, y):
            gun = 0.2 * (64 < x < 122 and 652 < y < 690) + 0.13 * (66 < x < 122 and 690 <= y < 750)
            return 0.1 + 0.05 * bevel(d, 5) + gun
        o.slab(body, top, lambda d, x, y: 0.08 + 0.06 * bevel(d, 10), step=6, lift=lift)
        o.slab(rail, lambda d, x, y: 0.09 + 0.03 * bevel(d, 4), lambda d, x, y: 0.09, step=8, lift=lift)
        for x, y0 in ((74, 566), (90.5, 566), (103, 583)):
            X = across(x); r = 0.062
            o.lathe(X, 0.27, [(y0, r * 0.6, (x, 2)), (y0, r * 1.25, (x, 4)), (y0 + 9, r * 1.25, (x, 4)), (y0 + 10, r * 0.9, (x, 3)), (y0 + 34, r, (x, 3)), (y0 + 36, r * 1.7, (x, 5)), (655, r * 1.8, (x, 5))], 10)
    else:
        m = region(mask, poly=[(48, 540), (184, 540), (184, 890), (95, 890), (72, 800), (84, 745), (52, 742), (46, 722), (64, 712), (72, 690), (88, 660), (80, 620), (64, 575)])
        o.slab(m, lambda d, x, y: 0.045 + 0.13 * bevel(d, 20), lambda d, x, y: 0.04 + 0.07 * bevel(d, 16), step=7, lift=lambda x, z: 0.02 + 0.15 * max(0, abs(x) - 1) ** 1.5)
        X = (across(46), across(78)); y = 0.05
        s = Part(); s.lathe(0, 0, [(0, 0.075, (56, 6), 735), (0, 0.075, (56, 6), 735)], 8)
        v = [(X[0] if i < 8 else X[1], y + a[1], along(735 - TOP) + a[0]) for i, a in enumerate(s.v)]
        o.add(v, s.f, s.uv)
    # The clamp that holds it to the body.
    if name in ('courier', 'kestrel', 'bastion', 'halberd'):
        for row in ((752,) if name in ('courier', 'kestrel') else (672, 758)):
            c = dict(courier=49, kestrel=49, bastion=48, halberd=47)[name]; X, Z, w, l, h = across(c), along(row - TOP), 0.13, 0.17, 0.17
            box = [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]
            q = [(0, 1, 2, 3), (7, 6, 5, 4), (4, 5, 1, 0), (3, 2, 6, 7), (0, 3, 7, 4), (5, 6, 2, 1)]
            o.add([(X + a * w * (0.8 if b > 0 else 1), 0.05 + b * h, Z + e * l) for a, b, e in box], [t for a, b, c1, d in q for t in ((a, c1, b), (a, d, c1))], [(c + a * 5, row - TOP + e * 13) for a, b, e in box])
    both = Part()
    both.add(o.v, o.f, o.uv); both.add([(-x, y, z) for x, y, z in o.v], [(a, c, b) for a, b, c in o.f], list(o.uv))
    return both

def engine(name, p, mask):
    o = Part()
    if name == 'reliquary':
        k, y = 0.0135 * 0.98, 0.06
        r = lambda q: q * k
        o.lathe(0, y, [(668, r(20), (30, 24)), (690, r(44), (40, 14), 688), (708, r(54), (40, 18), 694), (716, r(60), (0, 58), 707), (742, r(62), (0, 60), 712), (806, r(60), (54, 4), 770), (823, r(56), (55, 3), 780),
                       (823, r(46), (0, 48), 775), (800, r(44), (20, 20), 740), (796, r(24), (12, 12), 757), (796, r(2), (2, 1), 775)], 28, squash=0.86)
        # Ribs over the turbine's face.
        return o
    c = 23.5 if name != 'bastion' else 24
    for s in (1, -1):
        q = Part()
        R = [(728, 0.12), (736, 0.285), (742, 0.325), (757, 0.325), (759, 0.345), (789, 0.35), (793, 0.32), (814, 0.292), (816, 0.305), (821, 0.3)]
        rings = [(row, r, (c, 19 * r / 0.35)) for row, r in R]
        q.lathe(ENGINE[0], ENGINE[1], rings + [(821, 0.225, (c, 8), 800), (806, 0.2, (c, 6), 800), (806, 0.01, (c, 2), 800)], 18, squash=0.94)
        if s < 0: q.v, q.f = [(-x, y, z) for x, y, z in q.v], [(a, d, b) for a, b, d in q.f]
        o.add(q.v, q.f, q.uv)
    # The dark spine that runs out between them.
    v = [(0.1, 0.1, 725), (0.13, 0.34, 725), (-0.13, 0.34, 725), (-0.1, 0.1, 725), (0.02, 0, 803), (0.03, 0.14, 803), (-0.03, 0.14, 803), (-0.02, 0, 803)]
    o.add([(x, y, along(r - TOP)) for x, y, r in v], [(0, 4, 5), (0, 5, 1), (1, 5, 6), (1, 6, 2), (2, 6, 7), (2, 7, 3), (3, 7, 4), (3, 4, 0), (4, 7, 6), (4, 6, 5), (0, 1, 2), (0, 2, 3)], [(abs(x) * 30, r - TOP) for x, y, r in v])
    return o

def solid(name, part):
    """Blender welds it, makes its faces look out and works out which edges are sharp."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([(x, -z, y) for x, y, z in part.v], [], part.f)
    lay = me.uv_layers.new(name='uv')
    for l in me.loops: lay.data[l.index].uv = part.uv[l.vertex_index]
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0008); bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Fewer triangles where it is flat.
    d = ob.modifiers.new('d', 'DECIMATE'); d.decimate_type = 'COLLAPSE'; d.ratio = 0.62
    bpy.ops.object.modifier_apply(modifier='d')
    t = ob.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(34))
    return ob

rng = np.random.default_rng(4)
rays = rng.normal(size=(70, 3)); rays /= np.linalg.norm(rays, axis=1)[:, None]
def shade(points, normals, trees):
    """How much open sky each corner sees, past every part of a whole ship."""
    res = []
    for p, n in zip(points, normals):
        o, hit = p + n * 0.02, 0.0
        for r in rays:
            d = Vector(r) if n.dot(Vector(r)) > 0 else -Vector(r)
            for t in trees:
                h = t.ray_cast(o, d, 0.9)
                if h[0] is not None: hit += n.dot(d) * (1 - h[3] / 0.9) * 2; break
        res.append(max(0, 1 - hit / len(rays) * 1.25))
    return res

bpy.ops.wm.read_factory_settings(use_empty=True)
atlas = np.zeros((HIGH, HALF * 5, 3), np.float32); parts, blobs, start = [], [], 0
for col, name in enumerate(SETS):
    p, mask = cell(name); atlas[:, col * HALF:(col + 1) * HALF] = p
    made = {k: solid(f'{name}-{k}', f(name, p, mask)) for k, f in (('hull', hull), ('wings', wings), ('engine', engine))}
    dg = bpy.context.evaluated_depsgraph_get(); trees = [BVHTree.FromObject(o, dg) for o in made.values()]
    for k, ob in made.items():
        me = ob.data; uv = me.uv_layers[0].data; seen, verts, idx = {}, [], []
        for l in me.loops:
            v, n = me.vertices[l.vertex_index].co, me.corner_normals[l.index].vector
            key = (l.vertex_index, *(round(c * 40) for c in n), *(round(c) for c in uv[l.index].uv))
            if key not in seen: seen[key] = len(verts); verts.append((v.copy(), n.copy(), uv[l.index].uv.copy()))
            idx.append(seen[key])
        ao = shade([v for v, _, _ in verts], [n for _, n, _ in verts], trees)
        rec = np.zeros(len(verts), dtype=[('p', '<i2', 3), ('n', 'i1', 3), ('a', 'u1'), ('t', '<u2', 2)])
        for i, (v, n, t) in enumerate(verts):
            rec[i] = ([round(c * 6000) for c in (v.x, v.z, -v.y)], [round(c * 127) for c in (n.x, n.z, -n.y)], round(ao[i] * 255), [round((col * HALF + min(HALF - 1.5, max(0.5, t[0]))) / (HALF * 5) * 65535), round(min(HIGH - 1, max(0.5, t[1])) / HIGH * 65535)])
        b = rec.tobytes() + np.array(idx, '<u2').tobytes(); b += b'\0' * (-len(b) % 4)
        parts.append(f"  '{name}-{k}': [{start}, {len(verts)}, {len(idx)}],"); blobs.append(b); start += len(b)
        print(name, k, len(verts), 'corners', len(idx) // 3, 'triangles')
Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)).save(root / 'src/render/art/ships.webp', quality=90, method=6)
(root / 'src/render/ships-data.ts').write_text("// Written by scripts/models/ships.py. Don't edit it by hand.\nimport type { SetId, Slot } from '../demos/frames';\n/** Where each piece starts, its corners and its indices. A corner is 14 bytes: place, normal, open sky, painting. */\nexport const PARTS: Record<`${SetId}-${Slot}`, readonly [at: number, corners: number, indices: number]> = {\n" + '\n'.join(parts) + "\n};\nexport const DATA = '" + base64.b64encode(b''.join(blobs)).decode() + "';\n")
print(start, 'bytes')
