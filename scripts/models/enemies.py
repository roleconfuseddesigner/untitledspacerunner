"""Models the enemies in Blender from the art team's sheet, seen from the front.

The outline gives the shape, the painting its surface. One round machine is
turned on a lathe. Usage and needs: see ships.py. Reads 09-Enemies.png.
"""
import base64, math, sys
from pathlib import Path
import bpy, cv2, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import Delaunay

art = Path(sys.argv[1]); root = Path(__file__).resolve().parents[2]
sheet = np.asarray(Image.open(art / '09-Enemies.png').convert('RGB')).astype(np.float32)
# Box on the sheet, half its width in metres, and the row that sits on its middle.
SHAPES = {
    'mite': ((92, 96, 412, 416), 1.9, 235), 'gunner': ((490, 118, 1048, 380), 4.6, 264), 'ram': ((1066, 46, 1504, 444), 3.7, 240),
    'kite': ((508, 494, 1030, 960), 2.7, 740), 'moon': ((1070, 512, 1504, 964), 3.6, 800),
}
CELL = 256

def cut(box):
    x0, y0, x1, y1 = box; p = sheet[y0:y1, x0:x1].copy()
    green = p[..., 1] - np.maximum(p[..., 0], p[..., 2]); solid = (green < 9).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(solid, connectivity=4)
    keep = lab == 1 + st[1:, 4].argmax()
    _, (iy, ix) = distance_transform_edt(~(distance_transform_edt(keep) > 1.6), return_indices=True)
    return p[iy, ix], keep

def relief(mask, front, back, step, fine, least=60):
    """A solid from an outline, holes and all. `front` and `back` give its depth in metres."""
    big = mask.astype(np.uint8); dist = cv2.distanceTransform(cv2.copyMakeBorder(big, 1, 1, 1, 1, cv2.BORDER_CONSTANT), cv2.DIST_L2, 5)[1:-1, 1:-1]
    cs, _ = cv2.findContours(big, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    rims, pts = [], []
    for c in cs:
        if cv2.contourArea(c) < least: continue
        c = cv2.approxPolyDP(c, fine, True)[:, 0].astype(float); a = len(pts)
        for i in range(len(c)):
            p, q = c[i], c[(i + 1) % len(c)]; n = max(1, round(np.hypot(*(q - p)) / (step * 1.7))); pts += [p + (q - p) * t / n for t in range(n)]
        rims.append((a, len(pts)))
    rim = len(pts); ys, xs = np.mgrid[0:big.shape[0]:step, 0:big.shape[1]:step]; xs = xs + (ys // step % 2) * step / 2
    pts += [np.array([x, float(y)]) for x, y in zip(xs.ravel(), ys.ravel()) if x < big.shape[1] and dist[int(y), int(x)] > step * 0.45]
    pts = np.array(pts); at = lambda p: (min(int(p[1]), big.shape[0] - 1), min(int(p[0]), big.shape[1] - 1))
    keep = [t for t in Delaunay(pts).simplices if big[at(pts[t].mean(0))]]
    v = [(x, y, front(0 if i < rim else dist[at((x, y))], x, y)) for i, (x, y) in enumerate(pts)] + [(x, y, -back(0 if i < rim else dist[at((x, y))], x, y)) for i, (x, y) in enumerate(pts)]
    m = len(pts); f = [tuple(t) for t in keep] + [tuple(m + i for i in reversed(t)) for t in keep]
    # Close the edge wherever a triangle side has only one owner.
    side = {}
    for t in keep:
        for i in range(3): e = tuple(sorted((t[i], t[(i + 1) % 3]))); side[e] = side.get(e, 0) + 1
    for (a, b), n in side.items():
        if n == 1: f += [(a, b, m + b), (a, m + b, m + a)]
    return v, f

round_ = lambda d, r: math.sqrt(max(0, 1 - (1 - min(1, d / r)) ** 2))
dome = lambda x, y, cx, cy, r: math.sqrt(max(0, 1 - ((x - cx) ** 2 + (y - cy) ** 2) / r ** 2))
def ridge(x, y, x0, y0, x1, y1, wide):
    t = max(0, min(1, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2)))
    return max(0, 1 - math.hypot(x - x0 - t * (x1 - x0), y - y0 - t * (y1 - y0)) / wide)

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

rng = np.random.default_rng(3); rays = rng.normal(size=(60, 3)); rays /= np.linalg.norm(rays, axis=1)[:, None]
bpy.ops.wm.read_factory_settings(use_empty=True)
atlas = np.zeros((CELL, CELL * len(SHAPES), 3), np.float32); parts, blobs, start = [], [], 0
for col, (name, (box, half, middle)) in enumerate(SHAPES.items()):
    p, mask = cut(box); w, h = box[2] - box[0], box[3] - box[1]; k = half / (w / 2)
    atlas[:, col * CELL:(col + 1) * CELL] = cv2.resize(p, (CELL, CELL), interpolation=cv2.INTER_AREA)
    v, f, uv = build(name, mask)
    me = bpy.data.meshes.new(name); me.from_pydata([((x - w / 2) * k, -z, -(y + box[1] - middle) * k) for x, y, z in v], [], [tuple(map(int, t)) for t in f])
    lay = me.uv_layers.new(name='uv')
    for l in me.loops: lay.data[l.index].uv = uv[l.vertex_index]
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.001); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    want = dict(mite=230, gunner=460, ram=460, kite=260, moon=480)[name]; me.calc_loop_triangles()
    if len(me.loop_triangles) > want: d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = want / len(me.loop_triangles); bpy.ops.object.modifier_apply(modifier='d')
    ob.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(36))
    me = ob.data; tree = BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get()); lay = me.uv_layers[0].data; seen, verts, idx = {}, [], []
    for l in me.loops:
        q, n = me.vertices[l.vertex_index].co, me.corner_normals[l.index].vector; key = (l.vertex_index, *(round(c * 30) for c in n))
        if key not in seen:
            seen[key] = len(verts); hit = 0
            for r in rays:
                d = Vector(r) if n.dot(Vector(r)) > 0 else -Vector(r); t = tree.ray_cast(q + n * 0.03, d, 1.6)
                if t[0] is not None: hit += n.dot(d) * (1 - t[3] / 1.6) * 2
            verts.append((q.copy(), n.copy(), lay[l.index].uv.copy(), max(0, 1 - hit / len(rays) * 1.2)))
        idx.append(seen[key])
    rec = np.zeros(len(verts), dtype=[('p', '<i2', 3), ('n', 'i1', 3), ('a', 'u1'), ('t', '<u2', 2)])
    for i, (q, n, t, a) in enumerate(verts):
        u, s = min(w - 2, max(2, t[0])) / w, min(h - 2, max(2, t[1])) / h
        rec[i] = ([round(c * 6000) for c in (q.x, q.z, -q.y)], [round(c * 127) for c in (n.x, n.z, -n.y)], round(a * 255), [round((col + u) / len(SHAPES) * 65535), round(s * 65535)])
    b = rec.tobytes() + np.array(idx, '<u2').tobytes(); b += b'\0' * (-len(b) % 4); parts.append(f"  {name}: [{start}, {len(verts)}, {len(idx)}],"); blobs.append(b); start += len(b)
    print(name, len(verts), 'corners', len(idx) // 3, 'triangles')
Image.fromarray(np.clip(atlas, 0, 255).astype(np.uint8)).save(root / 'src/render/art/enemies.webp', quality=88, method=6)
(root / 'src/render/enemies-data.ts').write_text("// Written by scripts/models/enemies.py. Don't edit it by hand.\nimport type { Run } from './model';\nexport const ENEMIES = {\n" + '\n'.join(parts) + "\n} as const satisfies Record<string, Run>;\nexport const ENEMY_DATA = '" + base64.b64encode(b''.join(blobs)).decode() + "';\n")
