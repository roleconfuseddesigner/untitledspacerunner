"""What every model script shares: cutting a drawing out, giving it depth, and packing it for the game."""
import base64, math
import bpy, cv2, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.ndimage import distance_transform_edt
from scipy.spatial import Delaunay

def cut(sheet, box, largest=True):
    """A drawing without its green ground, painted a little past its edge so no green ever shows."""
    x0, y0, x1, y1 = box; p = sheet[y0:y1, x0:x1].copy()
    green = p[..., 1] - np.maximum(p[..., 0], p[..., 2]); solid = (green < 9).astype(np.uint8)
    # Verdigris is green too, but never as pale as the ground.
    solid |= (p.min(-1) < 165).astype(np.uint8)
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


rng = np.random.default_rng(3); rays = rng.normal(size=(60, 3)); rays /= np.linalg.norm(rays, axis=1)[:, None]
def solid(name, v, f, uv, want, angle=36):
    """Blender welds it, thins it out to `want` triangles and finds the sharp edges. Corners are x, up, towards you."""
    me = bpy.data.meshes.new(name); me.from_pydata([(x, -z, y) for x, y, z in v], [], [tuple(map(int, t)) for t in f])
    lay = me.uv_layers.new(name='uv')
    for l in me.loops: lay.data[l.index].uv = uv[l.vertex_index]
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.001); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    me.calc_loop_triangles()
    if len(me.loop_triangles) > want: d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = want / len(me.loop_triangles); bpy.ops.object.modifier_apply(modifier='d')
    ob.modifiers.new('t', 'TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t'); bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return ob

class Pack:
    """All pieces as one run of bytes. `spot` turns a place on the drawing into 0 to 1 on the finished picture."""
    def __init__(self, unit=6000): self.parts, self.blobs, self.at, self.unit = [], [], 0, unit
    def add(self, name, ob, spot, reach=1.6, trees=()):
        me = ob.data; trees = trees or [BVHTree.FromObject(ob, bpy.context.evaluated_depsgraph_get())]; lay = me.uv_layers[0].data; seen, verts, idx = {}, [], []
        for l in me.loops:
            q, n = me.vertices[l.vertex_index].co, me.corner_normals[l.index].vector; key = (l.vertex_index, *(round(c * 30) for c in n))
            if key not in seen:
                seen[key] = len(verts); hit = 0
                for r in rays:
                    d = Vector(r) if n.dot(Vector(r)) > 0 else -Vector(r)
                    for tree in trees:
                        t = tree.ray_cast(q + n * reach * 0.02, d, reach)
                        if t[0] is not None: hit += n.dot(d) * (1 - t[3] / reach) * 2; break
                verts.append((q.copy(), n.copy(), lay[l.index].uv.copy(), max(0, 1 - hit / len(rays) * 1.2)))
            idx.append(seen[key])
        rec = np.zeros(len(verts), dtype=[('p', '<i2', 3), ('n', 'i1', 3), ('a', 'u1'), ('t', '<u2', 2)])
        for i, (q, n, t, a) in enumerate(verts):
            u, s = spot(*t); rec[i] = ([round(c * self.unit) for c in (q.x, q.z, -q.y)], [round(c * 127) for c in (n.x, n.z, -n.y)], round(a * 255), [round(u * 65535), round(s * 65535)])
        b = rec.tobytes() + np.array(idx, '<u2').tobytes(); b += b'\0' * (-len(b) % 4)
        self.parts.append(f"  {name}: [{self.at}, {len(verts)}, {len(idx)}],"); self.blobs.append(b); self.at += len(b)
        print(name, len(verts), 'corners', len(idx) // 3, 'triangles')
    def write(self, path, script, title, data):
        path.write_text(f"// Written by scripts/models/{script}. Don't edit it by hand.\nimport type {{ Run }} from './model';\nexport const {title} = {{\n" + '\n'.join(self.parts) + f"\n}} as const satisfies Record<string, Run>;\nexport const {data} = '" + base64.b64encode(b''.join(self.blobs)).decode() + "';\n")
