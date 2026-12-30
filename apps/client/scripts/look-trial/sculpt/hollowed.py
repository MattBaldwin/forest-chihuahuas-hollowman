"""The Hollowed (#326): a camper whose inside has gone, leaving the shell.

  python hollowed.py <out folder> [standing|sitting]

Everything is sculpted in the base's own pose, then posed, and the clothes fall on it."""
import subprocess
import sys
from collections import Counter

from scipy.spatial import cKDTree

import collar
from figure import *
from hands import detail_hands, shape_hands
from strips import lite, rope, strands, strip_object

HOLE = np.array([0.008, 1.205])  # the middle of the chest that isn't there


def tube(path, r, seg=6, flat=1.0):
    path = np.array(path)
    r = np.broadcast_to(r, len(path))
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None] + 1e-9
    a = np.cross(t, [0.31, 0.2, 0.93])
    a /= np.linalg.norm(a, axis=1)[:, None] + 1e-9
    b = np.cross(t, a)
    k = np.arange(seg) * 2 * np.pi / seg
    P = (path[:, None] + r[:, None, None] * (np.cos(k)[None, :, None] * a[:, None] + flat * np.sin(k)[None, :, None] * b[:, None])).reshape(-1, 3)
    n = len(path)
    Q = [(i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j) for i in range(n - 1) for j in range(seg)]
    Q += [tuple(reversed(range(seg))), tuple((n - 1) * seg + j for j in range(seg))]
    uv = np.stack([np.tile(k / 6.28, n), np.repeat(np.linspace(0, 1, n), seg)], 1)
    return P, Q, uv


mix_ = lambda a, b, t: a + (b - a) * t


def rim_edges(faces):
    cnt = Counter(tuple(sorted((f[i], f[(i + 1) % len(f)]))) for f in faces for i in range(len(f)))
    return np.array([e for e, n in cnt.items() if n == 1])


def big_pieces(faces, least):
    """Drops the crumbs: pieces of fewer than `least` faces."""
    parent = {}

    def root(a):
        while parent.setdefault(a, a) != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for f in faces:
        for v in f[1:]:
            parent[root(v)] = root(f[0])
    size = Counter(root(f[0]) for f in faces)
    return [f for f in faces if size[root(f[0])] >= least]


def hairline(a):
    """How high the hair starts, by the angle from straight ahead (degrees)."""
    return np.interp(a, [0, 25, 42, 55, 66, 75, 88, 100, 115, 140, 180], [1.640, 1.636, 1.622, 1.60, 1.572, 1.545, 1.535, 1.55, 1.52, 1.468, 1.455])


def smooth_rim(q, faces, where, steps=7):
    """Takes the steps out of a cut edge by relaxing it along itself."""
    e = rim_edges(faces)
    e = e[where[e].all(1)]
    r = relax(q, e, steps, 0.5)
    q = q.copy()
    on = np.unique(e)
    q[on] = r[on]
    return q


def relax_row(v, times):
    v = np.array(v, float)
    for _ in range(times):
        v[1:-1] = v[1:-1] / 2 + (v[:-2] + v[2:]) / 4
    return v


class Hollowed:
    tag = "standing"

    def __init__(self):
        self.rng = np.random.default_rng(3)
        self.p0, self.g = load_base()
        self.bones = skeleton(self.p0, self.g)
        self.names = list(self.bones)
        self.w = weigh(self.p0, self.g["body"], self.bones)
        y, z = self.p0[:, 1], self.p0[:, 2]
        k = smooth(1.44, 1.50, y + 0.35 * np.maximum(0, z - 0.03))[:, None] * (np.abs(self.p0[:, :1]) < 0.13)
        only = np.zeros(len(self.names))
        only[self.names.index("head")] = 1
        self.w = self.w * (1 - k) + only * k
        self.used = np.unique(np.concatenate([np.array(f) for f in self.g["body"]]))
        self.p = self.shape(self.p0)
        self.near = cKDTree(self.p[self.used])
        self.parts = []  # (object, rough part name)
        self.lights = {}  # light meshes made from a part's own grid, instead of collapsed at random
        self.ribs = self.cage()

    def cage(self):
        """Ribs as (path, thickness), each following the chest just under its skin. On the left the upper
        four still reach what is left of the breastbone and the next curves up to them; the right ones are snapped."""
        hull = tree(make("hull", self.p, self.g["body"]))
        out = []
        for i in range(6):
            for s, stop in ((1, (0.985, 0.985, 0.985, 0.98, 0.955, 0.86)[i]), (-1, (0.93, 0.90, 0.945, 0.90, 0, 0)[i])):
                if s == -1 and i > 3:  # snapped so near the root that only a tip showed, a loose shard
                    continue
                k = np.linspace(0, 1, 40)
                on = 0.30 + (stop - 0.30) * k  # what lies behind the spine side is never seen
                th = np.pi * (1 - on)
                y = 1.392 - 0.043 * i - 0.070 * smooth(0.0, 0.62, on) + 0.012 * smooth(0.66, 0.95, on) + (0.036 * smooth(0.80, 0.955, on) if i == 4 and s == 1 else 0)
                path = []
                for a, h in zip(th, y):
                    d = np.array([s * np.sin(a), 0, np.cos(a)])
                    c = np.array([0, h, 0.010])
                    hit = hull.ray_cast(Vector(c), Vector(d))[0]
                    far = 0.125 if hit is None else min(0.125, np.linalg.norm(np.array(hit) - c))
                    path.append(c + d * (far - 0.0115))
                path = np.array(path)
                for _ in range(6):
                    path[1:-1] = 0.5 * path[1:-1] + 0.25 * (path[:-2] + path[2:])
                r = 0.0094 * (1 - 0.20 * k) * (0.90 + 0.22 * noise(np.stack([k * 7, 0 * k + i, 0 * k + s], 1), 15))
                out.append((path, r * np.sqrt(np.clip((1.004 - k) / 0.09, 0.02, 1))))
        y = np.linspace(1.375, 1.188, 26)
        bone = []
        for h in y:
            c = np.array([0.005 + 0.06 * (1.30 - h), h, 0.010])
            hit = hull.ray_cast(Vector(c), Vector((0, 0, 1)))[0]
            bone.append(np.array(hit) - np.array([0, 0, 0.0125]))
        u = np.linspace(0, 1, 26)
        out.append((np.array(bone), 0.0120 * (0.85 + 0.12 * np.cos(u * 4.5 * 2 * np.pi)) * np.sqrt(np.clip((1.004 - u) / 0.12, 0.02, 1))))
        bpy.data.objects.remove(bpy.data.objects["hull"])
        return out

    # --- the body ---------------------------------------------------------------------------------
    def shape(self, p0):
        p = p0.copy()
        x, y, z = p0.T
        lips = smooth(MOUTH_Y + 0.0002, MOUTH_Y - 0.0002, y)
        wide = smooth(MOUTH_Y + 0.022, MOUTH_Y - 0.022, y) * smooth(0.0, 0.07, z)
        k = smooth(0.030, 0.022, np.abs(x)) * smooth(0.085, 0.11, z)
        jaw = np.clip((lips * k + wide * (1 - k)) * smooth(1.385, 1.43, y), 0, 1) * (np.abs(x) < 0.12)
        p = brush(p, tuple(EYE), 0.036, scale=1.16)
        p = brush(p, (0.055, 1.488, 0.09), (0.03, 0.04, 0.05), move=(-0.0165, 0, -0.012))
        p = brush(p, (0.068, 1.575, 0.075), (0.022, 0.032, 0.04), move=(-0.008, 0, -0.004))
        p = brush(p, (0.05, 1.522, 0.105), (0.026, 0.014, 0.04), move=(0.004, 0.002, 0.009))
        p = brush(p, (0.031, 1.569, 0.135), (0.036, 0.016, 0.03), move=(0, -0.004, 0.011))
        p = brush(p, (0.031, 1.530, 0.13), (0.026, 0.013, 0.03), move=(0, 0, -0.005))
        p = brush(p, (0, 1.53, 0.155), (0.013, 0.036, 0.03), move=(0, 0, 0.005), scale=(0.8, 1, 1))
        p = brush(p, (0, 1.505, 0.165), (0.024, 0.018, 0.03), move=(0, -0.005, -0.002), scale=(0.82, 1, 1))
        p = brush(p, (0.031, 1.5455, 0.128), (0.024, 0.017, 0.03), move=(0, 0.001, -0.0045))  # the eye has sunk
        p = brush(p, (0.031, 1.5545, 0.134), (0.022, 0.0085, 0.025), move=(0, -0.0062, 0.0015))  # under a heavy lid
        p = brush(p, (0.031, 1.5370, 0.130), (0.022, 0.0070, 0.022), move=(0, 0.0014, 0.0006))
        p = brush(p, (0, MOUTH_Y + 0.0045, 0.150), (0.034, 0.0085, 0.022), move=(0, 0.0012, -0.0040), scale=(1.12, 0.55, 0.8))  # lips dried to a line
        p = brush(p, (0, MOUTH_Y - 0.0055, 0.148), (0.034, 0.0095, 0.022), move=(0, -0.0008, -0.0048), scale=(1.12, 0.5, 0.8))
        p = brush(p, (0.05, 1.38, 0.03), (0.05, 0.07, 0.09), move=(-0.0145, 0, 0), scale=(0.85, 1, 1))
        p = brush(p, (0.075, 0.87, -0.10), (0.10, 0.13, 0.09), move=(-0.006, 0, 0.034))  # nothing left to sit on
        p = brush(p, (0.17, 0.92, 0.0), (0.06, 0.14, 0.12), move=(-0.016, 0, 0))
        d = p - np.array([0, 1.50, 0.02])
        a = 0.145 * jaw
        p = np.stack([p[:, 0] + 0.009 * jaw, 1.50 + d[:, 1] * np.cos(a) - d[:, 2] * np.sin(a), 0.02 + d[:, 1] * np.sin(a) + d[:, 2] * np.cos(a)], 1)
        p[:, 1] -= 0.017 * smooth(1.555, 1.43, p[:, 1]) * smooth(0.0, 0.06, p[:, 2]) * (y > 1.38)
        # starved: flat chest, sunk belly, thin limbs
        p = brush(p, (0.08, 1.20, 0.13), (0.085, 0.085, 0.09), move=(0, 0, -0.035))
        p = brush(p, (0, 1.02, 0.12), (0.13, 0.11, 0.1), move=(0, 0, -0.03))
        for n, (h, t, _) in self.bones.items():
            thin = {"arm": 0.76, "for": 0.8, "thi": 0.8, "shi": 0.84}.get(n[:3])
            if not thin:
                continue
            q = self.w[:, self.names.index(n)]
            ax = (t - h) / np.linalg.norm(t - h)
            foot = h + ((p - h) @ ax)[:, None] * ax
            p += (q * (thin - 1))[:, None] * (p - foot)
        # the bare heel: drawn in on both sides of the cord above it, and round below
        fx = p0[:, 0] + 0.221
        behind = smooth(0.01, -0.03, p0[:, 2]) * (p0[:, 0] < 0)
        waist = gauss(p0[:, 1] - 0.095, 0.030) * behind
        p[:, 0] -= 0.42 * waist * smooth(0.004, 0.016, np.abs(fx)) * (p[:, 0] + 0.221)
        p[:, 2] += 0.007 * waist - 0.005 * behind * gauss(p0[:, 1] - 0.028, 0.018)
        # the neck: two tendons from behind the ears to the breastbone, and the slack skin between them
        x, y, z = p0.T
        out = np.stack([x, 0 * x, z + 0.005], 1)
        out /= np.linalg.norm(out, axis=1)[:, None] + 1e-9
        t = np.clip((1.475 - y) / 0.125, 0, 1)
        here = smooth(1.335, 1.355, y) * smooth(1.480, 1.450, y) * (np.abs(x) < 0.09)
        tendon = gauss(np.abs(x) - (0.056 - 0.042 * t), 0.0075) * (z > 0.045 * t - 0.03)
        fold = np.sin(2 * np.pi * ((y - 1.36) / 0.026 + 0.8 * np.arctan2(x, z + 0.005) / np.pi)) - 0.4
        p += (here * (0.0105 * tendon + 0.0022 * fold * (1 - tendon)))[:, None] * out
        return shape_hands(p, self.w, self.names, self.bones, finger=0.72, knob=0.42, palm=0.72, flat=0.82)

    def weights(self, q):
        d, i = self.near.query(q, k=4)
        k = 1 / (d + 0.002) ** 2
        k /= k.sum(1)[:, None]
        return np.einsum("nk,nkb->nb", k, self.w[self.used][i])

    def coat(self, q):
        """Weights for what hangs from the shoulders: a head that turns doesn't wring the collar."""
        w = self.weights(q)
        chest, neck, head = (self.names.index(n) for n in ("chest", "neck", "head"))
        w[:, chest] += w[:, neck] + w[:, head]
        w[:, neck] = w[:, head] = 0
        return w

    def only(self, bone, n):
        w = np.zeros((n, len(self.names)))
        w[:, self.names.index(bone)] = 1
        return w

    def add(self, o, w, kind):
        self.parts.append([o, w, kind])

    def body(self):
        """Skin, broken open at the face and the chest, with an inner wall."""
        p, p0, g, rng = self.p, self.p0, self.g, self.rng
        lower = [i for i, n in enumerate(self.names) if n[:2] in ("fo", "ha", "f1", "f2", "f3", "f4", "f5") and n[:4] != "foot"]
        arm = self.w[:, lower].sum(1)
        faces = []
        whole = tree(make("whole", p0, g["body"]))
        for f in g["body"]:
            c = p0[f].mean(0)
            # not the bag behind the lips: from the broken side it would show as a pale pouch
            if abs(c[0]) < 0.036 and abs(c[1] - 1.48) < 0.040 and 0.03 < c[2] < 0.106 and all(whole.ray_cast(Vector(c + 0.0015 * np.array(v)), Vector(v), 0.07)[0] is not None for v in ((0, 0, 1), (0, 1, 0), (0, -1, 0), (1, 0, 0), (-1, 0, 0))):
                continue
            foot = c[0] < 0 and c[1] < 0.40 or c[0] > 0 and 0.30 < c[1] < 0.68
            if c[1] > 0.80 and arm[f].mean() < 0.05 or foot:
                faces.append(f)
        bpy.data.objects.remove(bpy.data.objects["whole"])
        o = make("skin", p, faces)
        used = np.unique(np.concatenate([np.asarray(f) for f in faces]))
        paint(o, p0[used], "orig")
        subdivide(o, 2)
        q, og = points(o), painted(o, "orig")
        ox, oy, oz = og.T
        self.carve(o, 380, 0.16)  # a hint of planes: more, and up close the skull is a cut stone
        q = points(o)
        x, y, z = q.T
        ns = fbm(q * np.array([70, 34, 70]), 4, 3) - 0.5
        def splinters(cx, cy, k, seed):
            """A few broad points into the break, uneven all the way round."""
            a = np.arctan2(oy - cy, ox - cx)
            at = np.stack([np.cos(a), np.sin(a), 0 * a], 1)
            saw = np.abs(((a / (2 * np.pi)) * k + 0.8 * noise(at * 3, seed)) % 1 * 2 - 1)
            return (saw**1.6 - 0.35) * (0.25 + 0.75 * noise(at * 2.2, seed + 1))

        face = np.hypot((ox - (-0.052 + 0.10 * (oy - 1.53))) / 0.043, (oy - 1.522) / 0.078) + 0.26 * ns + 0.10 * splinters(-0.052, 1.522, 9, 91) * smooth(1.60, 1.55, oy) - 0.95
        behind = 0.040 if self.tag == "sitting" else -0.010  # seen from behind, his skull is whole
        face = np.where(oy > 1.40, np.maximum(face, (behind - oz) / 0.03), 9)  # round behind the ear, which has gone too
        chest = np.hypot((ox - HOLE[0] - 0.12 * (oy - HOLE[1])) / 0.088, (oy - HOLE[1]) / 0.128) + 0.12 * (fbm(og * np.array([40, 18, 40]), 6, 3) - 0.5) + 0.16 * splinters(HOLE[0], HOLE[1], 11, 95) - 0.95
        chest = np.where((oz > 0.02) & (oy < 1.40) & (np.abs(ox) < 0.17), chest, 9)
        cr = np.minimum(face, chest)
        F = [tuple(f.vertices) for f in o.data.polygons]
        keep = [f for f in F if cr[list(f)].min() >= 0]
        n = normals(o)
        q = q - n * (0.010 * smooth(0.97, 0.92, oy) * (oy > 0.70))[:, None]  # inside the trousers, to close the gap at the belt
        q = q + n * (0.0055 * gauss(np.maximum(cr, 0), 0.12) * (0.4 + noise(q * 60, 2)) * (oy < 1.40))[:, None]
        near, _ = cKDTree(np.concatenate([a for a, _ in self.ribs])).query(q)  # the skin has dried on to the ribs
        q = q + n * ((0.0065 * smooth(0.017, 0.006, near) - 0.0045 * smooth(0.012, 0.024, near)) * smooth(1.1, 0.25, cr) * (oy < 1.40) * (oy > 1.02))[:, None]
        ear = (oy > 1.46) & (oy < 1.60) & (oz > -0.05)  # nor any of the ear on that side
        q[ear, 0] = np.maximum(q[ear, 0], -0.067)
        fold = (np.hypot(oy - 1.525, oz - 0.012) < 0.036) & (ox < -0.05)
        q[fold, 0] = np.clip(q[fold, 0], -0.067, -0.062)
        self.hollow(o, F, q, face, og)
        bpy.data.objects.remove(o)
        keep = big_pieces(keep, 300)
        q = smooth_rim(q, keep, cr < 0.3, 8)
        o = make("skin", q, keep)
        ids = np.unique(np.concatenate([np.asarray(f) for f in keep]))
        og, cr = og[ids], cr[ids]
        c = self.paint_skin(o, og, cr)
        # the inner wall, joined to the edge round each break
        q, n = points(o), normals(o)
        F = [tuple(f.vertices) for f in o.data.polygons]
        N = len(q)
        nn = relax(n, edges(o), 6)
        nn /= np.linalg.norm(nn, axis=1)[:, None] + 1e-9
        inner = q - nn * (0.0052 + 0.004 * smooth(0.1, 0.7, cr))[:, None]
        co = np.array([og[list(f)].mean(0) for f in F])
        ball, size = eye_fit(p, g, "l")  # behind the eye the wall passes behind the whole ball
        near = smooth(0.036, 0.024, np.hypot(q[:, 0] - ball[0], q[:, 1] - ball[1])) * (og[:, 2] > 0.06)
        inner[:, 2] += near * (np.minimum(inner[:, 2], ball[2] - 1.15 * size) - inner[:, 2])
        hide = (np.abs(co[:, 0]) < 0.034) & (np.abs(co[:, 1] - 1.483) < 0.034) & (co[:, 2] > 0.03)
        hide |= (np.abs(co[:, 0]) > 0.2) | (co[:, 1] < 0.6)
        hide |= (co[:, 1] > 1.47) & np.array([cr[list(f)].min() > 1.2 for f in F])  # `hollow` closes the head
        cnt = Counter(tuple(sorted((f[i], f[(i + 1) % len(f)]))) for f in F for i in range(len(f)))
        FF = list(F) + [tuple(N + i for i in reversed(f)) for f, h in zip(F, hide) if not h]
        for f in F:
            for i in range(len(f)):
                a, b = f[i], f[(i + 1) % len(f)]
                if cnt[tuple(sorted((a, b)))] == 1 and max(cr[a], cr[b]) < 0.3:
                    FF.append((b, a, a + N, b + N))
        bpy.data.objects.remove(o)
        o = make("skin", np.concatenate([q, inner]), FF)
        ids = np.unique(np.concatenate([np.asarray(f) for f in FF]))
        # Dark, in a flashlight's beam as well (the owner's decision): only its edge is dry skin.
        dry = fbm(og * np.array([90, 14, 90]), 97, 3)
        dark = blend(np.tile(rgb("#4a4238"), (N, 1)), rgb("#0b0807"), smooth(0.03, 0.22, cr))
        dark = blend(dark, rgb("#050403"), 0.6 * smooth(0.50, 0.62, dry))
        dark = blend(dark, rgb("#c9b796"), 0.9 * smooth(0.10, 0.02, cr))
        # The back wall, just short of black, with the ribs' own rows on it: so that the dark has a depth.
        wall = smooth(0.03, -0.04, og[:, 2]) * smooth(1.00, 1.08, og[:, 1]) * smooth(1.42, 1.34, og[:, 1])
        rows = 0.5 + 0.5 * np.cos((og[:, 1] + 0.35 * np.abs(og[:, 0])) * 2 * np.pi / 0.040)
        dark = blend(dark, blend(np.tile(rgb("#1c1410"), (N, 1)), rgb("#5a4634"), rows**2 * smooth(0.012, 0.030, np.abs(og[:, 0]))), 0.8 * wall)
        paint(o, np.concatenate([c, dark])[ids])
        keep_ = np.maximum(smooth(0.5, 0.1, cr), smooth(0.03, 0.09, og[:, 2]) * (og[:, 1] > 1.42))
        keep_ = np.maximum(keep_, smooth(0.16, 0.10, og[:, 1]))  # and the bare foot, which stands in the light
        head = smooth(1.40, 1.44, og[:, 1])
        keep_ = np.maximum(keep_ * np.where(og[:, 1] > 0.75, np.maximum(head, 0.6), 1), 0.86 * head)  # its outline is all round
        keep_ = np.maximum(keep_, 1.25 * head * smooth(0.040, 0.024, np.hypot(og[:, 0] - EYE[0], og[:, 1] - EYE[1])) * (og[:, 2] > 0.06))
        keep_ = np.maximum(keep_, 1.3 * smooth(0.16, 0.06, cr))  # the rims of the breaks are drawn against the dark
        covered = smooth(1.30, 1.24, og[:, 1]) * smooth(0.02, -0.02, og[:, 2]) * (og[:, 1] > 0.75)
        keep_ = np.clip(keep_ * (1 - covered), 0, 1.3)
        self.spare = np.clip(1 - 0.72 * np.concatenate([keep_, 0.12 * keep_])[ids], 0.05, 1)
        self.outer = N
        self.scalp, self.broken = og, cr
        self.add(o, self.weights(points(o)), "skin")

    def hollow(self, o, F, q, face, og):
        """The inside of the head: what was the side of the face, dished in from the rim; and three sinews across it."""
        F = [f for f in F if face[list(f)].min() < (0.50 if og[list(f), 1].min() > 1.46 else 0.22) and og[list(f), 1].min() > 1.40]  # well past the rim, under the skin
        b = make("bowl", q, F)
        ids = np.unique(np.concatenate([np.asarray(f) for f in F]))
        at, deep = og[ids], np.sqrt(np.clip((0.10 - face[ids]) / 0.95, 0, 1))
        flat = relax(points(b), edges(b), 40)  # nothing left of the ear
        P = points(b)
        P = P + (flat - P) * smooth(0.02, 0.15, deep)[:, None]
        P = P + (np.array([0.012, 1.525, 0.012]) - P) * (0.075 + 0.595 * smooth(0.05, 0.95, deep))[:, None]
        P = P + (0.0030 * (fbm(at * np.array([60, 30, 60]), 77, 3) - 0.5) * 2 * deep)[:, None] * np.array([-1, 0, 0])
        set_points(b, P)
        c = blend(np.tile(rgb("#4c3b2b"), (len(P), 1)), rgb("#0d0908"), smooth(0.12, 0.50, deep))
        c = blend(c, rgb("#070504"), 0.8 * smooth(0.52, 0.66, fbm(at * np.array([30, 95, 30]), 78, 3)) * smooth(0.2, 0.6, deep))
        c = blend(c, rgb("#6a5842"), 0.35 * smooth(0.60, 0.74, noise(at * np.array([260, 30, 260]), 79)))
        paint(b, c)
        self.add(b, self.only("head", len(P)), "bowl")
        T, rng_ = [], np.random.default_rng(12)
        for (y0, z0), (y1, z1), w in (((1.590, 0.050), (1.462, 0.044), 0.0070), ((1.584, 0.096), (1.470, 0.074), 0.0052), ((1.592, 0.074), (1.500, 0.112), 0.0044)):
            end = [P[np.argmin(np.hypot(at[:, 1] - y, at[:, 2] - z) + 0.06 * np.abs(deep - 0.42))] for y, z in ((y0, z0), (y1, z1))]
            u = np.linspace(0, 1, 6)
            sag = np.array([0.016, -0.004, rng_.uniform(-0.014, 0.014)]) * np.sin(np.pi * u)[:, None]
            path = end[0] * (1 - u[:, None]) + end[1] * u[:, None] + sag
            T.append(rope(path, 1.35 * w * (1 - 0.68 * np.sin(np.pi * u) ** 0.6), 5, 0.55))
        s = strip_object("sinew-low", T, lambda i: ROW["sinew"], len(ROWS))
        self.add(s, self.only("head", len(points(s))), "sinew")

    def carve(self, o, planes, much):
        """Flattens the head into planes, as if cut with a knife."""
        q, head = points(o), painted(o, "orig")[:, 1] > 1.40
        tall = np.array([1, 0.55, 1])
        seeds = q[head][self.rng.choice(head.sum(), planes, replace=False)] * tall
        _, ci = cKDTree(seeds).query(q * tall)
        flat = q.copy()
        for k in range(planes):
            m = (ci == k) & head
            if m.sum() < 12:
                continue
            c0 = q[m].mean(0)
            _, s, vt = np.linalg.svd(q[m] - c0, full_matrices=False)
            if s[2] / s[1] < 0.33:
                flat[m] -= much * ((q[m] - c0) @ vt[2])[:, None] * vt[2]
        set_points(o, relax(flat, edges(o), 2))

    HANDS = 1500

    def hands(self):
        """Bare forearms and hands: bone and cord under thin skin, black nails, earth in every line."""
        lower = [i for i, n in enumerate(self.names) if n[:4] in ("fore", "hand") or n[0] == "f" and n[1].isdigit()]
        arm = self.w[:, lower].sum(1)
        o = make("hands", self.p, [f for f in self.g["body"] if arm[f].mean() > 0.45])
        paint(o, self.p0[np.unique(np.concatenate([np.asarray(f) for f in self.g["body"] if arm[f].mean() > 0.45]))], "orig")
        subdivide(o, 2)
        on = detail_hands(o, self.bones, 0.0021, 0.0011, 0.0011)
        q, n, og, cav = points(o), normals(o), painted(o, "orig"), cavity(o, 8)
        c = np.tile(rgb("#a29a88"), (len(q), 1))
        c = blend(c, rgb("#6f6759"), 0.6 * smooth(0.42, 0.72, fbm(q * 55, 1)))
        c = blend(c, rgb("#574640"), np.clip(cav * 700, 0, 0.8))
        c = blend(c, rgb("#d9cfb6"), np.clip(0.75 * on["cord"] + 0.8 * on["knuckle"] - 0.1, 0, 0.85))
        c = blend(c, rgb("#5e4238"), 0.45 * on["finger"] * gauss(np.abs(on["run"] - 1.5) - 0.5, 0.16))
        c = blend(c, rgb("#2b1f19"), 0.5 * np.maximum(on["crease"], on["wrinkle"]))
        c = blend(c, rgb("#33261d"), 0.8 * on["finger"] * smooth(1.6, 3.0, on["run"]) * (0.6 + 0.6 * noise(q * 70, 5)))
        c = blend(c, rgb("#8a7a58"), 0.85 * on["nail"])
        c = blend(c, rgb("#15100c"), 0.9 * np.maximum(on["rim"], on["nail"] * smooth(2.98, 3.12, on["run"])))
        paint(o, c)
        self.add(o, self.weights(og), "hands")

    def paint_skin(self, o, og, cr):
        q, n = points(o), normals(o)
        ns_ = lambda v: fbm(v * 90, 34, 2) - 0.5
        ox, oy, oz = og.T
        ax = np.abs(ox)
        cav = cavity(o, 8)
        c = np.tile(rgb("#a39a86"), (len(q), 1))
        c = blend(c, rgb("#cdc5b0"), 0.6 * smooth(0.1, 0.9, n[:, 1]))
        c = blend(c, rgb("#645a4c"), 0.8 * smooth(0.4, 0.75, fbm(q * 45, 1)))
        c = blend(c, rgb("#5b4a45"), np.clip(cav * 320, 0, 0.88))
        c = blend(c, rgb("#e2d8bd"), np.clip(-cav * 280, 0, 0.55))
        gr = noise(q * np.array([420, 26, 420]), 12)
        c = blend(c, rgb("#453a30"), 0.55 * smooth(0.62, 0.85, gr) * np.clip(0.25 + gauss(cr, 0.45), 0, 1))
        c = blend(c, rgb("#4a352b"), 0.85 * smooth(0.42, 0.10, cr + 0.25 * (noise(q * 130, 13) - 0.5)))  # bruised round the break
        c = blend(c, rgb("#e9dfc4"), np.where(oy > 1.40, 0.95, 0.35) * smooth(0.085, 0.045, cr))  # and pale where it snapped
        v = np.abs(fbm(q * np.array([60, 40, 60]), 21, 3) - 0.5)
        c = blend(c, rgb("#1c1512"), 0.95 * smooth(0.013, 0.006, v) * smooth(1.0, 0.3, cr))
        socket = np.hypot((ox - EYE[0]) / 1.3, (oy - EYE[1] + 0.0025) / 1.0)
        c = blend(c, rgb("#5d4a48"), 0.85 * smooth(0.026, 0.017, socket + 0.004 * ns_(q)) * (oz > 0.08))
        c = blend(c, rgb("#241a1b"), 0.9 * smooth(0.0150, 0.0095, socket) * (oz > 0.08))
        u = ax / 0.027
        lip = smooth(0.0012, -0.0008, np.where(oy > MOUTH_Y, oy - MOUTH_Y - 0.0045 * np.sqrt(np.clip(1 - u**1.8, 0, 1)), MOUTH_Y - oy - 0.0050 * np.sqrt(np.clip(1 - u**2, 0, 1)))) * (oz > 0.13)
        c = blend(c, rgb("#4a3530"), 0.85 * lip)
        c = blend(c, rgb("#33251f"), 0.7 * smooth(0.55, 0.62, noise(np.stack([ox * 420, oy * 60, oz * 0], 1), 33)) * smooth(0.012, 0.004, np.abs(oy - MOUTH_Y)) * (oz > 0.13) * (u < 1.1))  # cracked
        c = blend(c, rgb("#0d0807"), smooth(0.003, 0.0, oz - (0.1455 - 9 * ox**2)) * (ax < 0.026) * (np.abs(oy - MOUTH_Y) < 0.012) * (oz > 0.04))
        # what the clothes cover stays dark, so a gap in them is never a white fleck
        c = blend(c, rgb("#2c231c"), 0.94 * np.maximum(smooth(1.06, 1.03, oy), smooth(0.128, 0.142, ax) * (oy < 1.40)) * (oy > 0.75))
        if self.tag == "sitting":  # the bare knee: skin over bone, hollow at the sides, grazed and dirty
            k = np.hypot((ox - 0.15) / 0.9, oy - 0.478) * (oz > 0) + (oz <= 0) + (ox < 0)
            c = blend(c, rgb("#7d6f5e"), 0.75 * smooth(0.075, 0.055, k))
            c = blend(c, rgb("#cfc3a6"), 0.75 * smooth(0.024, 0.010, k + 0.008 * ns_(q)))
            c = blend(c, rgb("#41332a"), 0.7 * gauss(k - 0.036, 0.009))
            c = blend(c, rgb("#5e2f28"), 0.55 * smooth(0.56, 0.66, noise(np.stack([ox * 330, oy * 90, 0 * ox], 1), 71)) * smooth(0.026, 0.012, k))
        if self.tag == "standing":  # the bare foot from behind: a cord down to the heel, hollows beside it, the knobs of the ankle
            fx, back = ox + 0.221, smooth(0.0, -0.025, oz) * (ox < 0) * smooth(0.26, 0.20, oy)
            cord = gauss(fx, 0.0055) * smooth(0.030, 0.055, oy)
            c = blend(c, rgb("#cfc4aa"), 0.45 * back * cord)
            c = blend(c, rgb("#4d3f38"), 0.70 * back * gauss(np.abs(fx) - 0.017, 0.0075) * smooth(0.045, 0.065, oy))
            knob = np.hypot(oy - 0.078 + 0.12 * fx, oz - 0.002) + 9 * ((ox > 0) | (np.abs(fx) < 0.018))
            c = blend(c, rgb("#c9bea4"), 0.40 * smooth(0.013, 0.005, knob))
            c = blend(c, rgb("#54453c"), 0.6 * gauss(knob - 0.020, 0.005))
            pad = smooth(-0.015, -0.035, oz) * (ox < 0) * smooth(0.050, 0.036, oy)
            c = blend(c, rgb("#8a6f58"), 0.6 * pad)
            split = noise(np.stack([fx * 190, oy * 26, 0 * ox], 1), 88)
            c = blend(c, rgb("#241813"), 0.85 * pad * smooth(0.63, 0.70, split) * smooth(0.042, 0.030, oy))
            c = blend(c, rgb("#33261d"), 0.8 * (ox < 0) * smooth(0.030, 0.008, oy + 0.012 * (noise(q * 60, 89) - 0.5)))
        # earth worked into the feet
        c = blend(c, rgb("#2f241c"), 0.8 * smooth(0.12, 0.0, oy) * (0.4 + 0.8 * noise(q * 40, 6)))
        a = np.degrees(np.arctan2(ax, oz - 0.02))
        hl = hairline(a)
        # the scalp shows between what hair is left: stubble, and strands stuck flat
        v = og - np.array([0.0, 1.60, -0.02])
        strand = noise(np.stack([np.arctan2(v[:, 0], v[:, 2]) * 26, og[:, 1] * 22, 0 * ox], 1), 84)
        cover = 0.42 + 0.50 * smooth(0.46, 0.58, strand)
        stubble = rgb("#3a3028")
        if self.tag == "sitting":  # seen from behind: pale scalp beside black hair read as a shiny ball
            behind = smooth(0.05, -0.02, oz)
            cover, stubble = cover + (0.9 - cover) * behind, blend(np.tile(stubble, (len(q), 1)), rgb("#86745c"), behind)
        return blend(c, stubble, smooth(-0.004, 0.022, oy - hl + 0.03 * (noise(q * 60, 31) - 0.5)) * cover)

    def insides(self):
        """Ribs and a spine in the dark, and what is left of the mouth. A few solid shapes, nothing loose."""
        T = []
        v = np.linspace(0, 1, 73)  # one swelling for each bone of the back
        T.append((np.stack([0.004 * np.sin(5 * v), np.linspace(1.00, 1.45, 73), -0.050 + 0.008 * np.cos(5 * v)], 1), 0.0140 + 0.0034 * np.cos(v * 9 * 2 * np.pi)))
        T += self.ribs
        P, F, C, at = [], [], [], 0
        for i, (path, r) in enumerate(T):
            p, f, _ = tube(path, r, 14, 1.0)
            bone = blend(np.tile(rgb("#54483a"), (len(p), 1)), rgb("#cdb98d"), smooth(-0.03, 0.060, p[:, 2]))  # paler towards the light
            bone = blend(bone, rgb("#4a3b2c"), 0.6 * smooth(0.55, 0.8, fbm(p * np.array([90, 200, 90]), 71, 3)))
            below = (np.repeat(path[:, 1], 14) - p[:, 1]) / np.repeat(np.broadcast_to(r, len(path)), 14)
            bone = blend(bone, rgb("#2c2119"), 0.75 * smooth(0.0, 0.9, below))  # round: dark underneath
            if i == 0:  # the back's lower end is lost in the dark: lit, it was one more loose chip
                bone = blend(bone, rgb("#070504"), smooth(1.34, 1.22, p[:, 1]))
            P.append(p)
            F += [tuple(a + at for a in q) for q in f]
            C.append(bone)
            at += len(p)
        P = np.concatenate(P)
        skin = tree(make("hull", self.p, self.g["body"]))
        for j, v in enumerate(P):
            loc, n, _, _ = skin.find_nearest(Vector(v))
            d = (v - np.array(loc)) @ np.array(n)
            if d > -0.0035:
                P[j] = np.array(loc) - np.array(n) * 0.0035
        bpy.data.objects.remove(bpy.data.objects["hull"])
        o = make("roots", P, F)
        paint(o, np.concatenate(C))
        # Its light mesh is the same tubes with fewer rings and sides: collapsed at random, bones turn to chips.
        L, G, at = [], [], 0
        for path, r in T:
            n = len(path)
            back = len(L) == 0
            # (A rib's rings go where it shows: what lies behind the spine side has two.)
            keep = np.linspace(0, n - 1, 8) if back else (n - 1) * np.concatenate([[0, 0.28], np.linspace(0.45, 1, 7) ** 0.9])
            keep = np.unique(np.round(keep).astype(int))
            r = np.broadcast_to(r, n)
            p, f, _ = tube(path[keep], r[keep], 5, 1.0)
            L.append(p)
            G += [tuple(a + at for a in q) for q in f]
            at += len(p)
        low = make("roots-low", np.concatenate(L), G)
        hull, near = tree(make("hull", self.p, self.g["body"])), points(low)
        for j, v in enumerate(near):
            loc, n, _, _ = hull.find_nearest(Vector(v))
            if (v - np.array(loc)) @ np.array(n) > -0.008:  # (deeper than the fine ones: its few sides cut corners)
                near[j] = np.array(loc) - np.array(n) * 0.008
        bpy.data.objects.remove(bpy.data.objects["hull"])
        set_points(low, near)
        self.lights["roots"] = low
        self.lows = [(low, self.weights(near))]
        self.add(o, self.weights(P), "roots")

    def mouth(self):
        """The dark behind the lips, or the parting shows the trees behind the head; and worn teeth in it."""
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1)
        o = bpy.context.object
        o.name = "maw"
        set_points(o, points(o) * np.array([0.033, 0.032, 0.022]) + np.array([0.004, 1.454, 0.112]))
        paint(o, np.tile(rgb("#120c0a"), (len(points(o)), 1)))
        self.add(o, self.only("head", len(points(o))), "maw")
        # and the dark in the neck, or from the broken side the trees show between the jaw and the throat
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1)
        o = bpy.context.object
        o.name = "throat"
        skin = tree(make("hull", self.p, self.g["body"]))
        q = points(o) * np.array([0.040, 0.020, 0.058]) + np.array([-0.004, 1.436, 0.036])
        for i, v in enumerate(q):
            at, n, _, _ = skin.find_nearest(Vector(v))
            d = (v - np.array(at)) @ np.array(n)
            if d > -0.0075:
                q[i] = np.array(at) - np.array(n) * 0.0075
        bpy.data.objects.remove(bpy.data.objects["hull"])
        set_points(o, q)
        paint(o, blend(np.tile(rgb("#120c0a"), (len(q), 1)), rgb("#3a2a22"), 0.7 * smooth(0.5, 0.75, fbm(q * np.array([60, 160, 60]), 78, 3))[:]))
        self.add(o, self.weights(q), "throat")
        for name, x0, gum, edge, z0, wide in (("upper", 0.0, 1.4750, 1.4595, 0.1435, 0.0080), ("lower", 0.0085, 1.4320, 1.4455, 0.1350, 0.0068)):
            U, V = 145, 9
            u = np.linspace(-0.027, 0.027, U)
            tooth = np.abs(np.sin(np.pi * u / wide))
            worn = noise(np.stack([np.round(u / wide - 0.5) * 7.1, 0 * u, 0 * u], 1), 61)
            tip = edge + (gum - edge) * (0.30 * worn + 0.42 * (1 - tooth) ** 3)
            P, C = [], []
            for v in np.linspace(0, 1, V):
                z = z0 - 26 * u**2 + 0.0016 * tooth**0.5 * np.sin(np.pi * min(1, 0.2 + v))
                P.append(np.stack([x0 + u, gum + (tip - gum) * v, z], 1))
                c = blend(np.tile(rgb("#b9a67e"), (U, 1)), rgb("#5b4630"), 0.75 * smooth(0.45, 0.05, v) + 0.35 * worn)
                C.append(blend(c, rgb("#1a100d"), smooth(0.42, 0.12, tooth)))
            F = [(i * U + j, i * U + j + 1, (i + 1) * U + j + 1, (i + 1) * U + j) for i in range(V - 1) for j in range(U - 1)]
            if name == "lower":
                F = [tuple(reversed(f)) for f in F]
            o = make(name, np.concatenate(P), [tuple(reversed(f)) for f in F])
            paint(o, np.concatenate(C))
            self.add(o, self.only("head", U * V), name)

    def hair(self):
        skin = next(o for o, _, k in self.parts if k == "skin")
        sc, rng, locks = Scalp(skin), self.rng, []

        def fall(q, n, t):
            f = q - np.array([0.004, 1.70, 0.0])
            return f / np.linalg.norm(f) * (1 - t) + np.array([0, -0.6 - 1.4 * t, 0])

        # One matted cap, cut from the scalp itself and thick at its edge, with a few heavy locks over it.
        q, og = points(skin)[: self.outer], self.scalp
        a = np.degrees(np.arctan2(np.abs(og[:, 0]), og[:, 2] - 0.02))
        up = og[:, 1] - hairline(a) + 0.016 * (noise(og * np.array([38, 14, 38]), 81) - 0.5)
        bald = 0.75 * fbm(og * np.array([26, 15, 26]), 88, 2) + 0.25 * smooth(1.60, 1.70, og[:, 1])  # it has come out in handfuls, most from the crown
        if self.tag == "sitting":  # above the chair's back only his crown and nape show: there it is whole
            behind = smooth(0.02, -0.03, og[:, 2])
            up, bald = up + 0.030 * behind, bald - 0.30 * behind
        F = [f for f in (tuple(p.vertices) for p in skin.data.polygons) if max(f) < self.outer and up[list(f)].min() > 0.004 and self.broken[list(f)].min() > 0.05 and bald[list(f)].max() < 0.53]
        cap = make("cap", q, F)
        ids = np.unique(np.concatenate([np.asarray(f) for f in F]))
        bpy.data.objects.remove(cap)
        F = big_pieces(F, 160)
        cap = make("cap", q, F)
        F = [tuple(f.vertices) for f in cap.data.polygons]
        set_points(cap, smooth_rim(points(cap), F, np.ones(len(points(cap)), bool), 14))
        q, n = points(cap), normals(cap)
        rim = cKDTree(q[np.unique(rim_edges(F))]).query(q)[0]
        v = q - np.array([0.0, 1.60, -0.02])  # hair runs down and back from the crown
        round_ = np.arctan2(v[:, 0], v[:, 2])
        comb_ = noise(np.stack([round_ * 5.5, q[:, 1] * 9, 0 * round_], 1), 82)
        fine = noise(np.stack([round_ * 24, q[:, 1] * 16, 0 * round_], 1), 83)
        set_points(cap, relax(q + n * (-0.0012 + smooth(0, 0.010, rim) * (0.0016 + 0.0036 * comb_ + 0.0016 * fine))[:, None], edges(cap), 1))
        q = points(cap)
        c = blend(np.tile(rgb("#2c231c"), (len(q), 1)), rgb("#6d5d4a"), 0.75 * smooth(0.45, 0.8, 0.6 * comb_ + 0.4 * fine))
        c = blend(c, rgb("#0e0a08"), 0.85 * smooth(0.46, 0.26, 0.5 * comb_ + 0.5 * fine))
        if self.tag == "sitting":  # dusty and dry, with its strands to be told apart from the trail
            c = blend(np.tile(rgb("#463a2e"), (len(q), 1)), rgb("#7d6c56"), 0.8 * smooth(0.42, 0.75, 0.4 * comb_ + 0.6 * fine))
            c = blend(c, rgb("#2a2119"), 0.8 * smooth(0.46, 0.28, 0.4 * comb_ + 0.6 * fine))
        paint(cap, c)
        self.add(cap, self.only("head", len(q)), "cap")
        sc = Scalp(cap)
        for ph, th, L in ((66, 0.80, 0.15), (84, 1.02, 0.10), (104, 0.95, 0.15), (128, 1.10, 0.11), (150, 0.90, 0.17), (176, 1.10, 0.12), (200, 1.0, 0.15), (40, 0.55, 0.12), (138, 0.98, 0.15), (164, 1.02, 0.13), (188, 0.92, 0.11)):
            ph = math.radians(ph)
            d = np.array([math.sin(ph) * math.sin(th), math.cos(th), math.cos(ph) * math.sin(th)])
            hit = sc.t.ray_cast(Vector(np.array([0, 1.565, 0.02]) + d * 0.4), Vector(-d))[0]
            if hit is not None:
                locks.append(comb(sc, np.array(hit), fall, L, lambda t: 0.0018 - 0.0060 * (1 - t) ** 4, 0.0084 * rng.uniform(0.7, 1.25), 0.0034, steps=7, curl=rng.normal(0, 0.16), tip=0.05, shape=lite, cling=1.0))
        # And short ones over the cap's edge: a clean rim all round reads as a shell set on the skull.
        rim = np.unique(rim_edges([tuple(f.vertices) for f in cap.data.polygons]))
        q, n, left = points(cap), normals(cap), []
        for i in rng.permutation(rim):
            if q[i][1] > 1.50 and all(np.linalg.norm(q[i] - q[k]) > 0.021 for k in left):
                left.append(i)
        middle = q.mean(0)
        for i in left[:24]:
            away = q[i] - middle
            away = away / np.linalg.norm(away) + np.array([0, -0.8, 0])
            start = q[i] - 0.010 * away / np.linalg.norm(away)
            locks.append(comb(sc, start, lambda v, m, t, way=away: way + np.array([0, -1.2 * t, 0]), 0.036 * rng.uniform(0.7, 1.6), lambda t: 0.0016 - 0.0030 * (1 - t) ** 4, 0.0075 * rng.uniform(0.7, 1.2), 0.0026, steps=5, curl=rng.normal(0, 0.12), tip=0.05, shape=lite, cling=1.0))
        h = strip_object("hair-low", locks, lambda i: ROW["hair"] + i % 3, len(ROWS))
        self.add(h, self.only("head", len(points(h))), "hair")

    def eye(self):
        c, r = eye_fit(self.p, self.g, "l")
        b = eyeball("eye", c - np.array([0, 0, 0.001]), r * 0.985, gaze=GAZE, iris="#93a58f", white="#b9b39c", iris_size=0.42)
        q, col = points(b), painted(b)  # only its front: the back would show through the break
        F = [tuple(f.vertices) for f in b.data.polygons if q[list(f.vertices), 2].mean() > c[2] + 0.25 * r]
        bpy.data.objects.remove(b)
        b = make("eye", q, F)
        paint(b, col[np.unique(np.concatenate([np.asarray(f) for f in F]))])
        self.add(b, self.only("head", len(points(b))), "eye")
        self.glint = int(np.argmax(points(b) @ np.array(GAZE)))

    # --- clothes -----------------------------------------------------------------------------------
    def cut(self, name, keep, offset, voxel=0.010, extra=()):
        """A garment: the body swollen by `offset`, remeshed evenly, then cut where `keep` is false."""
        o = make(name, self.p, self.g["body"])
        set_points(o, points(o) + normals(o) * offset(points(o))[:, None])
        objs = [o]
        for at, size in extra:
            bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1)
            e = bpy.context.object
            set_points(e, points(e) * np.array(size) + np.array(at))
            objs.append(e)
        if len(objs) > 1:
            o = join(objs, name)
        o.data.remesh_voxel_size = voxel
        o = apply(o, "REMESH", mode="VOXEL", voxel_size=voxel)
        q = points(o)
        q = relax(q, edges(o), 6)
        set_points(o, q)
        good = keep(q)
        F = [tuple(f.vertices) for f in o.data.polygons]
        F = [f for f in F if good[list(f)].all()]
        bpy.data.objects.remove(o)
        o = make(name, q, F)
        keep_biggest(o)
        return o

    def clothes(self, moves, root, folder, tag, only=None):
        """Cuts every garment in the base's pose, poses it, and lets it fall on the posed body."""
        ns = lambda q, f, k: fbm(q * f, k, 3) - 0.5
        low = [i for i, n in enumerate(self.names) if n[:4] == "fore"]
        M, _ = pose(self.bones, moves, root)
        body = make("hit", skin(self.p, self.w, M), self.g["body"])
        subdivide(body, 1)

        def along(q):  # how far down the arm: 0 shoulder, 1 elbow, 2 wrist
            h, e, w = (np.array(self.bones[b][0]) for b in ("arm.l", "fore.l", "hand.l"))
            a = np.abs(q[:, 0])
            m = np.stack([a, q[:, 1], q[:, 2]], 1)
            t1 = (m - h) @ (e - h) / ((e - h) @ (e - h))
            t2 = (m - e) @ (w - e) / ((w - e) @ (w - e))
            far = np.minimum(np.linalg.norm(m - h - np.clip(t1, 0, 1)[:, None] * (e - h), axis=1), np.linalg.norm(m - e - np.clip(t2, 0, 1.6)[:, None] * (w - e), axis=1))
            return np.where((a < 0.17) | (far > 0.095), 0, np.where(t1 < 1, np.clip(t1, 0, 1), 1 + np.clip(t2, 0, 2)))

        const = lambda v: lambda q: np.full(len(q), v)
        rag = lambda q, k: 0.05 * ns(q, 28, k) + 0.03 * (noise(q * 75, k + 1) - 0.5)

        def shirt(q):
            x, y, z = q.T
            r = np.hypot((x - HOLE[0] - 0.12 * (y - HOLE[1])) / 0.118, (y - HOLE[1] + 0.01) / 0.165) + 0.55 * ns(q, 26, 8)
            up = (np.abs(x - 0.012) < 0.062 + 0.25 * ns(q, 30, 8)) & (y > HOLE[1])
            hole = (z > 0.02) & ((r < 0.92) | up) & (y < 1.40) & (y > 1.105 + 0.30 * ns(q, 22, 17) + 0.25 * (x - 0.01))
            neck = y > 1.392 - 0.30 * np.maximum(0, z - 0.02)
            under = (z < 0.012) | (np.abs(x) > np.where((tag == "sitting") & (y < 1.12), 0.165, 0.135))  # the jacket has it covered
            return ~hole & ~neck & ~under & (y > (0.945 if tag == "standing" else 0.974)) & (along(q) == 0)

        tail = 0.850 if tag == "standing" else 0.935  # clear of the crotch; sat on, it rides up

        def jacket(q):
            x, y, z = q.T
            gap = 0.072 + 0.10 * np.maximum(0, 1.30 - y) + 0.3 * rag(q, 5)
            front = (z > 0.03) & (np.abs(x - 0.01) < gap) & (y < 1.47)
            neck = y > 1.405 + 0.035 * smooth(0.04, -0.04, z)
            end = np.where(x > 0, 1.72, 1.35) + 2.4 * rag(q, 6)
            up = (0.045 * smooth(0.0, 0.05, z) + 0.075 * smooth(0.02, -0.04, z)) * (tag != "standing")  # (sat on, its tail hung through under the back of the chair)
            return ~front & ~neck & (y > tail + up + 0.5 * rag(q, 7)) & (along(q) < end)

        def trousers(q):
            x, y, z = q.T
            end = np.where(x > 0, 0.145 + 0.8 * rag(q, 9) if tag == "standing" else 0.205 + 0.3 * rag(q, 9), 0.25 + (1.5 if tag == "standing" else 0.9) * rag(q, 9))
            return (y < 0.985) & (y > end) & (np.abs(x) < 0.30)

        garments = {
            "trousers": (trousers, lambda q: 0.013 + 0.005 * smooth(0.93, 0.96, q[:, 1]) + (tag == "sitting") * 0.012 * smooth(0.36, 0.22, q[:, 1]) * (q[:, 0] > 0), (), 0.011, 3, -0.10, 0.004),
            "shirt": (shirt, lambda q: 0.010 - 0.007 * smooth(1.0, 0.965, q[:, 1]), (), 0.010, 0.8, -0.10, 0.0045),
            "jacket": (jacket, 0.024, (((0, 0.86, 0.01), (0.158, 0.24, 0.112)),), 0.011, 6, -0.07, 0.013),
        }

        def fall(name):
            keep, off, extra, vox, stiff, shrink, gap = garments[name]
            o = self.cut(name, keep, off if callable(off) else const(off), vox, extra)
            rest = points(o)
            F = [tuple(f.vertices) for f in o.data.polygons]
            set_points(o, skin(smooth_rim(rest, F, np.ones(len(rest), bool), 3), (self.coat if name == "jacket" and tag == "sitting" else self.weights)(rest), M))
            pin = None
            if name == "trousers":
                pin = smooth(0.95, 0.975, rest[:, 1])
            if name == "jacket":
                pin = 0.6 * smooth(1.37, 1.41, rest[:, 1])
            if name == "shirt":  # held by the jacket over it
                pin = np.maximum(smooth(0.105, 0.125, np.abs(rest[:, 0])), smooth(1.34, 1.37, rest[:, 1]))
                pin = np.maximum(pin, 0.8 * smooth(1.06, 1.10, rest[:, 1]))  # its torn edge has dried where it is
                pin = np.maximum(pin, smooth(0.985, 0.970, rest[:, 1]))  # tucked in
            drape(o, body, 32, pin, gap, stiff, 0.3, shrink, selfhit=name == "jacket")
            if name == "jacket" and tag == "sitting":  # what the bent elbows crushed
                sleeve = smooth(0.0, 0.2, along(rest))[:, None]
                set_points(o, points(o) + sleeve * (relax(points(o), edges(o), 5) - points(o)))
                arm, q, t = Scalp(body), points(o), along(rest)  # and the cuffs lie on the wrists, instead of gaping
                shut = smooth(0.0, 0.25, t - np.where(rest[:, 0] > 0, 1.42, 1.05))
                for i in np.flatnonzero(shut > 0.01):
                    a, n = arm.on(q[i])
                    far = np.linalg.norm(q[i] - a)
                    q[i] = a + (q[i] - a) * (1 - shut[i] * max(0, 1 - 0.013 / max(far, 1e-6)))
                set_points(o, q)
            if name == "trousers" and tag == "sitting":  # over the boot, all the way round
                leg, q = Scalp(body), points(o)
                for i in np.flatnonzero((rest[:, 1] < 0.32) & (rest[:, 0] > 0)):
                    q[i] = leg.outside(q[i], 0.012 + 0.015 * float(smooth(0.31, 0.26, rest[i, 1])))
                set_points(o, q * 0.4 + relax(q, edges(o), 2) * 0.6)
            return o, rest, F

        if only:  # a child process: one garment, saved for the parent
            o, rest, F = fall(only)
            np.savez(os.path.join(folder, f"{tag}-{only}.npz"), q=points(o), rest=rest, F=np.array([list(f) + [-1] * (4 - len(f)) for f in F]))
            return M
        me = os.path.abspath(__file__)
        done = lambda n: os.environ.get("REUSE") and os.path.exists(os.path.join(folder, f"{tag}-{n}.npz"))
        jobs = [subprocess.Popen([sys.executable, me, folder, tag, n], stdout=subprocess.DEVNULL) for n in garments if not done(n)]
        assert all(j.wait() == 0 for j in jobs), "a garment failed"
        for name in garments:
            d = np.load(os.path.join(folder, f"{tag}-{name}.npz"))
            o = make(name, d["q"], [[i for i in f if i >= 0] for f in d["F"].tolist()])
            if name == "jacket":
                self.cut_edge = points(o), d["rest"], [tuple(f.vertices) for f in o.data.polygons]
            paint(o, d["rest"], "orig")
            self.finish(o, name)
            self.parts.append([o, None, name])
        self.collar("jacket", lambda q: skin(q, (self.coat if tag == "sitting" else self.weights)(q), M), "collar", torn=0.016)
        # one boot; the other foot is bare
        b = self.cut("boot", lambda q: (q[:, 0] > 0.05) & (q[:, 1] < (0.20 if tag == "standing" else 0.25) + 0.02 * ns(q, 30, 2)), lambda q: 0.010 + 0.004 * smooth(0.09, 0.03, q[:, 1]) + 0.007 * smooth(0.024, 0.018, q[:, 1]), 0.006)
        q = points(b)
        paint(b, q, "orig")
        w = self.weights(q)
        q[:, 1] = np.maximum(q[:, 1], -0.012)
        set_points(b, q)
        front = Scalp(b)
        T = []
        if tag == "standing":
            for i in range(5):  # laces, straight across from hook to hook: crossed ones read as letters
                t = i / 4
                a, e = (front.on([0.218 + s * (0.021 if tag == "standing" else 0.029), 0.092 + 0.092 * t + 0.003 * s * (-1) ** i, 0.097 - 0.055 * t])[0] for s in (1, -1))
                T.append(rope([front.outside(a + (e - a) * u + np.array([0, 0, 0.012 * u * (1 - u) * 4]), 0.0020 if tag == "standing" else 0.0034) for u in ((0, 0.5, 1) if tag == "standing" else (0, 0.3, 0.7, 1))], 0.0030, 3))
        else:  # laced crosswise and close, up to a knot: far apart, the crosses read as letters
            hook = lambda i, s: np.array([0.218 + s * 0.024, 0.086 + 0.0185 * i, 0.099 - 0.0110 * i])
            on = lambda q, lift: (lambda at, n: at + n * lift)(*front.on(q))
            wind = lambda a, b, lift: rope([on(a + (b - a) * u, lift) for u in (0, 0.5, 1)], 0.0028, 3)
            for i in range(6):
                T += [wind(hook(i, -1), hook(i + 1, 1), 0.0018), wind(hook(i, 1), hook(i + 1, -1), 0.0036)]
            T += [wind(hook(0, -1), hook(0, 1), 0.0010), wind(hook(6, -1), hook(6, 1), 0.0028)]
        if tag == "standing":  # a loose end; sitting, it hung straight and split the boot in two
            T.append(tube([np.array([0.232, 0.17, 0.078]) + np.array([0.012 * u, -0.12 * u, 0.05 * np.sin(2.2 * u)]) for u in np.linspace(0, 1, 6)], 0.0026, 3))
        l = strip_object("laces-low", T, lambda i: ROW["lace"], len(ROWS))
        set_points(l, skin(points(l), self.weights(points(l)), M))
        self.parts.append([l, None, "laces"])
        set_points(b, skin(relax(q, edges(b), 2), w, M))
        self.finish(b, "boot")
        self.parts.append([b, None, "boot"])
        bpy.data.objects.remove(body)
        for part in self.parts:
            o, w, _ = part
            if w is not None and not isinstance(w, str):
                set_points(o, skin(points(o), w, M))
        for o, w in self.lows:
            set_points(o, skin(points(o), w, M))
        return M

    def collar(self, on, dress, kind, torn=0.0):
        """The jacket's collar: it stands round the neck and lies folded on the jacket, torn along its edge."""
        U, V = 97, 17
        shirt = next(o for o, _, k in self.parts if k == on)
        a = np.linspace(-1, 1, U)
        q, rest, F = self.cut_edge
        ids = collar.neck_edge(rest, F, 0.225)
        base, rest = collar.drawn(q[ids], rest[ids], U)
        up = (dress(rest + np.array([0, 0.03, 0])) - dress(rest)).mean(0)
        wide = 0.042 + 0.024 * smooth(0.55, 1.0, np.abs(a)) - torn * relax_row(0.5 + 0.5 * noise(np.stack([a * 9, 0 * a, 0 * a], 1), 5), 2)
        P, _, out = collar.folded(base, 0.026 - 0.012 * smooth(0.5, 1.0, np.abs(a)), wide, Scalp(shirt), gap=0.007, ahead=0.8, across=V, UP=up / np.linalg.norm(up))
        P = P.reshape(-1, 3)
        F = collar.quads(U, V)
        o = make(kind, P, F)
        turned = (normals(o).reshape(U, V, 3)[:, -3] * out).sum() < 0
        if turned:
            bpy.data.objects.remove(o)
            F = [f[::-1] for f in F]
            o = make(kind, P, F)
        paint(o, np.repeat(rest, V, 0) + P - np.repeat(base, V, 0), "orig")
        self.finish(o, kind)
        self.lights[kind], _ = collar.light(o, P.reshape(U, V, 3), np.arange(0, U, 6), np.array([0, 4, 7, 9, 12, V - 1]), turned)
        self.parts.append([o, "done", kind])

    def finish(self, o, kind):
        """Refines a garment, wears it, paints it, and gives it an inside."""
        subdivide(o, 1)
        q, og, n = points(o), painted(o, "orig"), normals(o)
        ox, oy, oz = og.T
        F = [tuple(f.vertices) for f in o.data.polygons]
        rim = rim_edges(F)
        d = np.zeros(len(q))
        if len(rim):
            d = cKDTree(q[np.unique(rim)]).query(q)[0]
        # small creases the simulation is too coarse for, along the folds it did find
        cav = cavity(o, 14)
        q = q - n * np.clip(cav, -0.004, 0.004)[:, None] * 0.35
        q = q + n * (0.0011 * (fbm(og * np.array([55, 90, 55]), 40, 3) - 0.5) * 2)[:, None]
        if kind == "trousers" and self.tag == "sitting":  # cloth that has bent at the knee and slid down the shin
            ax, turn_ = np.abs(ox), np.arctan2(oz, np.abs(ox) - 0.14)
            ridge = lambda ph: (1 - np.abs(np.sin(ph))) ** 1.6
            wob = 2.2 * (fbm(og * 11, 61) - 0.5) * 2
            shin = ridge(oy * np.pi / 0.052 + 0.9 * np.sin(turn_ + 0.8 * np.sign(ox)) + wob) * smooth(0.20, 0.25, oy) * smooth(0.46, 0.38, oy)
            knee = ridge(4.5 * np.arctan2(ax - 0.14, oy - 0.50) + wob) * gauss(np.hypot(ax - 0.14, oy - 0.50) - 0.085, 0.035) * (oz > 0)
            lap = ridge((oy * 0.75 + ax * 1.5) * np.pi / 0.062 + wob) * smooth(0.90, 0.84, oy) * smooth(0.58, 0.66, oy) * smooth(-0.1, 0.3, n[:, 1])
            q = q + n * (0.0085 * shin + 0.0050 * knee + 0.0055 * lap)[:, None]
        bent = np.zeros(len(q))
        if kind == "trousers" and self.tag == "standing":  # the simulation hung them in straight pipes
            loose = smooth(0.93, 0.86, oy)[:, None] * smooth(0.0, 0.03, d)[:, None]
            q = q + 0.55 * loose * (relax(q, edges(o), 22) - q)
            ax, side = np.abs(ox), np.sign(ox)
            ridge = lambda ph: (0.5 + 0.5 * np.cos(2 * ph)) ** 1.4
            wob = 2.6 * (fbm(og * 10, 61) - 0.5) * 2
            # from the crotch, across the front of each thigh and under the seat
            far = np.hypot(ax * 0.9, 0.875 - oy)
            fan = ridge(3.6 * np.arctan2(ax, 0.90 - oy) + wob) * smooth(0.03, 0.07, far) * smooth(0.27, 0.12, far) * smooth(0.0, 0.03, np.abs(oz - 0.01))
            # down the outside, from the hip round to the inner side of the knee
            pull = ridge((oy * 0.62 + 0.95 * oz * np.where(side > 0, 1, -0.8)) * np.pi / 0.084 + wob) * smooth(0.88, 0.78, oy) * smooth(0.50, 0.60, oy) * smooth(0.06, 0.11, ax)
            # packed together behind the knee, and hanging in a bag below it in front
            pit = ridge((oy + 0.35 * (ax - 0.16) * side) * np.pi / 0.043 + 0.6 * wob) * gauss(oy - 0.455, 0.062) * smooth(0.035, -0.02, oz)
            bag = gauss(oy - 0.415 + 0.5 * (ax - 0.158) ** 2 / 0.04, 0.020) * smooth(0.0, 0.05, oz)
            over = ridge(4.0 * np.arctan2(ax - 0.158, oy - 0.47) + wob) * gauss(np.hypot(ax - 0.158, oy - 0.47) - 0.075, 0.030) * (oz > 0.01)
            # and slid down on themselves above the hem
            low = np.where(ox > 0, 0.15, 0.25)
            slid = ridge((oy + 0.030 * np.sin(np.arctan2(oz, ax - 0.19) + 0.8 * side)) * np.pi / 0.056 + 0.8 * wob) * smooth(low + 0.015, low + 0.05, oy) * smooth(low + 0.20, low + 0.11, oy)
            # No fold goes all the way round, and no two are alike: evenly spaced, they were a tiger's stripes.
            some = lambda seed: smooth(0.40, 0.60, fbm(og * np.array([13, 9, 13]), seed, 2))
            bent = np.clip(0.9 * fan * (0.3 + 0.7 * some(62)) + 0.95 * pull * some(63) + pit * (0.35 + 0.65 * some(64)) + 0.9 * over * some(65) + 1.15 * slid * (0.2 + 0.8 * some(66)), 0, 1.2)
            q = q + n * ((0.0100 * bent + 0.0095 * bag - 0.0030) * loose[:, 0])[:, None]
        set_points(o, q)
        cav, wide = cavity(o, 5), cavity(o, 24)
        base, light, deep, dirt = {
            "jacket": ("#5b7f8c", "#a9c0ba", "#22333d", "#4a3a2c"),
            "shirt": ("#bfb294", "#ded3b4", "#6d5d46", "#5d4a36"),
            "trousers": ("#6a5a48", "#9c8a70", "#2a211a", "#3a2d22"),
            # (In the shade under a chair the darker leather was a black tube.)
            "boot": ("#5f4431", "#916a48", "#281b13", "#43301f") if self.tag == "sitting" else ("#3f2d21", "#6b4c33", "#17100c", "#2b2018"),
        }["jacket" if kind == "collar" else kind]
        c = np.tile(rgb(base), (len(q), 1))
        c = blend(c, rgb(light), 0.22 * smooth(0.35, 0.8, fbm(og * 13, 50)))
        weave = noise(og * np.array([620, 620, 620]), 51)
        c = c * (0.94 + 0.12 * weave)[:, None]
        if kind == "shirt":  # a faint stripe, so it was once somebody's
            c = blend(c, rgb("#7d4a3c"), 0.45 * smooth(0.6, 0.85, np.cos(ox * 2 * np.pi / 0.021)))
        knee = ((0.150, 0.475, 0.034, 0.042, "#7d6a4a"),) if kind == "trousers" and self.tag == "standing" else ()
        for x, y, w, h, tone in PATCHES.get(kind, ()) + knee:  # mended, more than once
            u, v = np.abs(ox - x) / w, np.abs(oy - y) / h
            m = np.maximum(u, v) * (oz < 0 if kind == "jacket" else oz > 0) + 9 * (oz >= 0 if kind == "jacket" else oz <= 0)
            c = blend(c, rgb(tone), smooth(1.02, 0.98, m))
            c = blend(c, rgb(deep), 0.8 * gauss(m - 1.0, 0.035))
            c = blend(c, rgb("#d8cba6"), 0.9 * gauss(m - 0.88, 0.022) * (np.sin((ox + oy) * 1100) > 0))
        # folds in three clear tones, like the leaves round them
        fold = relax(wide, edges(o), 6) * 190
        c = blend(c, rgb(deep), 0.34 * smooth(0.22, 0.34, fold) + 0.34 * smooth(0.60, 0.72, fold) + 0.35 * np.clip(cav * 500, 0, 1))
        c = blend(c, rgb(light), 0.22 * smooth(0.25, 0.36, -fold) + 0.30 * smooth(0.65, 0.78, -fold) + 0.3 * np.clip(-cav * 420, 0, 1))
        torn = kind == "trousers" and self.tag == "standing"
        c = blend(c, rgb(deep), 0.55 * gauss(d - 0.011, 0.004) * (0 if torn else 1))
        if torn:  # the folds as painted: a lit back and a dark foot to each
            c = blend(c, rgb(light), 0.13 * smooth(0.35, 0.95, bent))
            c = blend(c, rgb(deep), 0.30 * smooth(0.0, 0.16, relax(bent, edges(o), 14) - bent))
        for line in self.seams(kind, og):
            c = blend(c, rgb(deep), 0.75 * gauss(line, 0.0017))
            pit = (np.abs(np.abs(ox) - 0.172) < 0.02) & (oy < 1.36) & (kind == "jacket")  # crushed under the arm, its thread is no more than specks
            c = blend(c, rgb(light), 0.6 * gauss(np.abs(line) - 0.0052, 0.0013) * (np.sin((oy + ox * 0.7) * 900) > -0.3) * ~pit)
        lowest = {"collar": 0.72, "jacket": 0.72, "shirt": 0.85, "trousers": 0.13, "boot": 0.0}[kind]
        up = smooth(lowest + 0.42, lowest, oy)
        mud = 0.95 * up * (0.25 + 1.1 * fbm(og * 14, 52)) + 0.55 * smooth(0.5, 0.72, fbm(og * 9, 53))
        c = blend(c, rgb(dirt), 0.40 * smooth(0.28, 0.34, mud) + 0.42 * smooth(0.55, 0.60, mud))
        if kind in ("shirt", "jacket"):  # the damp that came out of the hole
            r = np.hypot((ox - HOLE[0]) / 0.13, (oy - HOLE[1] + 0.05) / 0.21) + 0.35 * (fbm(og * 25, 54) - 0.5)
            c = blend(c, rgb("#4a3527"), (0.35 if kind == "shirt" else 0.5) * smooth(0.80, 0.62, r) * (oz > 0))
        if kind == "trousers":  # a belt, so where they begin is plain
            belt = np.abs(oy - 0.966)
            c = blend(c, rgb("#2a1a11"), 0.96 * smooth(0.0175, 0.0160, belt))
            c = blend(c, rgb("#7a5232"), 0.75 * gauss(belt - 0.0125, 0.0012) * (oz > -9))
            tongue = np.maximum(np.abs(ox - 0.004) / 0.019, belt / 0.0185)
            c = blend(c, rgb("#b08d4e"), 0.95 * smooth(1.04, 0.98, tongue) * smooth(0.62, 0.70, tongue) * (oz > 0))
        if kind == "boot":
            c = blend(c, rgb("#120d0a"), smooth(0.026, 0.022, oy))
            c = blend(c, rgb("#a07a52"), 0.7 * gauss(oy - 0.029, 0.0016))
            c = blend(c, rgb("#8d6644"), 0.6 * smooth(0.06, 0.03, oy) * smooth(0.12, 0.17, oz))
        if kind == "trousers" and self.tag == "sitting":  # frayed: bare threads along the hem, not a black line
            c = blend(c, rgb(light), 0.75 * smooth(0.016, 0.004, d) * (oy < 0.6))
        if torn:  # no hem left: split up from below, and bare threads
            grain = noise(np.stack([np.arctan2(oz, np.abs(ox) - 0.19) * 9 + 4 * np.sign(ox), oy * 7, 0 * ox], 1), 87)
            up_ = d * (oy < 0.6) + (oy >= 0.6)
            c = blend(c, rgb(light), 0.8 * smooth(0.020, 0.004, up_) * smooth(0.35, 0.55, grain))
            c = blend(c, rgb(deep), 0.9 * smooth(0.060 * grain, 0.060 * grain - 0.012, up_) * smooth(0.60, 0.72, grain))
            # an edge that is cut keeps its triangles, and so do the bends
            keep_ = np.maximum(smooth(0.03, 0.0, up_), 0.75 * gauss(oy - 0.45, 0.09))
            self.cloth = np.clip(1 - 0.8 * keep_, 0.05, 1)
        thick = {"collar": 0.002, "jacket": 0.007, "shirt": 0.005, "trousers": 0.007, "boot": 0.004}[kind]
        N = len(q)
        # The lining is smoother and well inside, or it shows through once both are made light.
        # (Not a collar's: smoothed, the inside of its narrow fold comes out through the outside.)
        inner = relax(q, edges(o), 0 if kind == "collar" else 4) - normals(o) * thick
        reach = 0.09 if kind == "collar" else 0.05
        FF = F + [tuple(N + i for i in reversed(f)) for f in F if d[list(f)].min() < reach]
        have = {(f[i], f[(i + 1) % len(f)]) for f in F for i in range(len(f))}
        for a, b in rim:
            if (a, b) not in have:
                a, b = b, a
            FF.append((b, a, a + N, b + N))
        P = np.concatenate([q, inner])
        if torn:
            self.cloth = np.concatenate([self.cloth, 0.6 + 0.4 * self.cloth])[np.unique(np.concatenate([np.asarray(f) for f in FF]))]
        used = np.unique(np.concatenate([np.asarray(f) for f in FF]))
        back = np.full(len(P), -1)
        back[used] = np.arange(len(used))
        FF = [tuple(int(back[i]) for i in f) for f in FF]
        # Dark inside; but at a loose trouser hem the light mesh shows some of the lining, and there it read as burnt.
        lining = np.where((kind == "trousers") & (self.tag == "sitting") & (oy < 0.6), 0.6, 0.9 if kind == "collar" else 0.14)[:, None]
        P, both = P[used], np.concatenate([c, c * lining])[used]
        old = o.data
        m = bpy.data.meshes.new(kind)
        m.from_pydata(P.tolist(), [], FF)
        o.data = m
        o.modifiers.clear()
        bpy.data.meshes.remove(old)
        m.shade_smooth()
        paint(o, both)

    def seams(self, kind, og):
        x, y, z = og.T
        ax = np.abs(x)
        if kind == "collar":
            return
        if kind == "jacket":
            yield np.where((z < 0.02) & (ax < 0.17), y - 1.27, 1)  # yoke
            yield np.where((z > 0.02) & (ax < 0.17), y - 1.25, 1)
            yield np.where(y < 1.27, ax - 0.095 - 0.03 * (y - 1), 1)
            yield np.where(y > 1.12, ax - 0.172, 1)
            pocket = np.maximum(np.abs(ax - 0.118) - 0.036, np.abs(y - 1.185) - 0.042)
            yield np.where(z > 0.03, pocket, 1)
        elif kind == "trousers":
            yield np.where(y < 0.9, z - 0.01, 1)
            yield np.where(z > 0, y - 0.945, 1)
            yield np.where((z < 0) & (y > 0.72), np.maximum(np.abs(ax - 0.09) - 0.045, np.abs(y - 0.82) - 0.055), 1)
        elif kind == "shirt":
            yield np.where(z > 0, ax - 0.012, 1)
        else:
            yield np.where(z > 0.08, y - 0.055, 1)
            yield y - 0.02


def keep_biggest(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    seen, best = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        stack, isle = [v], []
        seen.add(v)
        while stack:
            a = stack.pop()
            isle.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen:
                    seen.add(b)
                    stack.append(b)
        if len(isle) > len(best):
            best = isle
    b = set(best)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in b], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()


STANDING = {
    "hips": dict(turn=turn(x=3, y=-7, z=-4)),
    "belly": dict(turn=turn(x=7, z=6)),
    "chest": dict(turn=turn(x=13, y=9, z=8)),
    "neck": dict(turn=turn(x=34, z=-4), stretch=1.0),
    "head": dict(turn=turn(x=-54, y=2, z=-24)),
    "clav.l": dict(turn=turn(z=-22, y=-20), stretch=0.80),
    "clav.r": dict(turn=turn(z=11, y=22), stretch=0.80),
    "arm.l": dict(aim=(0.20, -1, 0.10), stretch=1.08),
    "fore.l": dict(aim=(-0.03, -1, 0.24), stretch=1.25, twist=35),
    "hand.l": dict(aim=(-0.03, -1, 0.10), size=1.1, stretch=1.05),
    "arm.r": dict(aim=(-0.32, -1, -0.08), stretch=1.08),
    "fore.r": dict(aim=(0.12, -0.9, 0.55), stretch=1.25, twist=-45),
    "hand.r": dict(aim=(0.12, -1, 0.16), size=1.1, stretch=1.05),
    "thigh.l": dict(aim=(0.06, -1, 0.10)),
    "shin.l": dict(aim=(0.02, -1, -0.12)),
    "foot.l": dict(aim=(-0.06, -0.45, 1)),
    "thigh.r": dict(aim=(-0.09, -1, 0.26)),
    "shin.r": dict(aim=(-0.04, -1, -0.24)),
    "foot.r": dict(aim=(0.30, -0.45, 1)),
}
for _s, _k in (("l", 1), ("r", -1)):
    for _f in range(2, 6):
        STANDING[f"f{_f}1.{_s}"] = dict(turn=turn(x=-6 + 5 * _f if _s == "l" else 30 - 7 * _f), size=1.08, stretch=1.62)
        STANDING[f"f{_f}2.{_s}"] = dict(turn=turn(x=-14 if _s == "l" else -4 * _f), size=1.06, stretch=1.65)
        STANDING[f"f{_f}3.{_s}"] = dict(turn=turn(x=-16), size=1.04, stretch=1.5)

# Slumped into a camp chair, in the chair's own measures: the back round, the chin on the chest and
# the head fallen to one side, as somebody sleeps, or doesn't.
SITTING = {
    "root": (0.0, -0.397, -0.140),
    "hips": dict(turn=turn(x=-30, z=2)),
    "belly": dict(turn=turn(x=12, z=3)),
    "chest": dict(turn=turn(x=17, y=-3, z=4)),
    "neck": dict(turn=turn(x=26, y=-4, z=9), stretch=1.1),
    "head": dict(turn=turn(x=16, y=-6, z=11)),
    "clav.l": dict(turn=turn(z=-16), stretch=0.86),
    "clav.r": dict(turn=turn(z=12, y=10), stretch=0.92),
}
# limb: (upper bone, lower bone, end bone, where the joint and the end go, where the end points, twist)
SEATED = (
    ("arm.l", "fore.l", "hand.l", (0.292, 0.700, -0.105), (0.286, 0.700, 0.172), (0.02, -0.20, 1), 80),
    ("arm.r", "fore.r", "hand.r", (-0.335, 0.725, -0.115), (-0.395, 0.480, 0.020), (-0.02, -1, 0.16), -30),
    ("thigh.l", "shin.l", "foot.l", (0.165, 0.450, 0.335), (0.185, 0.085, 0.375), 8, 0),
    ("thigh.r", "shin.r", "foot.r", (-0.150, 0.450, 0.340), (-0.165, 0.080, 0.315), -16, 0),
)
for _s in SIDES:
    for _f in range(2, 6):
        for _k, _t in ((1, 1.62), (2, 1.65), (3, 1.5)):  # one hand over the end of the wood, the other hanging
            SITTING[f"f{_f}{_k}.{_s}"] = dict(turn=turn(x=((25, 27, 9) if _s == "l" else (14, 18, 14))[_k - 1] + 2 * _f, y=(9 * (3.5 - _f) * (1 if _s == "l" else -1) if _k == 1 else 0)), stretch=_t)
for _p in (STANDING, SITTING):
    for _s in SIDES:
        for _k in (1, 2, 3):
            _p[f"f1{_k}.{_s}"] = dict(stretch=1.3)


def seated(bones):
    """The seated pose with its limbs solved: elbows and wrists on the wood, feet flat on the ground."""
    moves = dict(SITTING)
    for upper, lower, end, joint, tip, to, twist in SEATED:
        for bone, goal in ((upper, joint), (lower, tip)):
            head, tail, _ = bones[bone]
            way = np.array(goal) - pose(bones, moves, moves["root"])[1][bone][0]
            moves[bone] = dict(aim=way, stretch=np.linalg.norm(way) / np.linalg.norm(tail - head), twist=twist if bone == lower else 0)
            print(bone, "stretch", round(moves[bone]["stretch"], 2))
        if end[0] == "h":
            moves[end] = dict(aim=to, size=1.1, stretch=1.05)
        else:
            head, tail, _ = bones[end]
            moves[end] = dict(aim=turn(y=to) @ (tail - head))
    return moves


POSES = {"standing": STANDING, "sitting": SITTING}


def on_canvas(o):
    """Nothing of him sags through the seat (`chair` in set.ts, with someone in it)."""
    q = points(o)
    x, y, z = q.T
    edge = np.interp(z, (-0.22, -0.08, 0.1, 0.232), (0.38, 0.39, 0.42, 0.442))
    seat = edge - 0.068 * (1 - np.clip(np.abs(x) / 0.262, 0, 1) ** 7) * np.minimum(1, 0.3 + 0.7 * (z + 0.22) / 0.08)
    much = (np.abs(x) < 0.255) * smooth(-0.25, -0.22, z) * smooth(0.37, 0.31, z) * smooth(0.075, 0.045, seat - y)
    lift = np.maximum(0, seat + 0.012 - y) * much
    q[:, 1] += lift
    set_points(o, q)
    return round(float(lift.max()), 3)


def build(folder, tag, only=None):
    reset()
    H = Hollowed()
    H.tag = tag
    moves = seated(H.bones) if tag == "sitting" else POSES[tag]
    if not only:
        H.body()
        H.hands()
        H.insides()
        H.mouth()
        H.hair()
        H.eye()
    H.clothes(moves, moves.get("root", (0, 0, 0)), folder, tag, only)
    if only:
        return None
    low = min(points(o)[:, 1].min() for o, _, _ in H.parts)
    every = H.parts + [[o, None, None] for o in H.lights.values()]  # what moves, moves with its light mesh
    if tag == "standing":  # the bare foot takes weight too: its shin and cuff come down to meet the ground
        skin_ = next(points(o) for o, _, k in H.parts if k == "skin")
        bare = low - skin_[(skin_[:, 0] < 0) & (skin_[:, 1] < 0.3), 1].min()
        for o, _, _ in every:
            q = points(o)
            q[:, 1] += bare * smooth(0.62, 0.22, q[:, 1]) * smooth(0.02, -0.02, q[:, 0])
            set_points(o, q)
        print("bare foot down by", -bare)
    print("lowest", low)
    if tag == "sitting":  # each foot flat on the ground, which falls away in front of its chair
        ground = lambda q: 0.0015 - 0.143 * q[:, 2] + 0.020 * q[:, 0]  # measured where the scene sets it
        legs = lambda q: smooth(0.42, 0.12, q[:, 1]) * smooth(0.10, 0.20, q[:, 2])
        for o, _, _ in every:
            q = points(o)
            q[:, 2] += 0.0 * legs(q) * (q[:, 0] < 0)  # clear of the front bar
            set_points(o, q)
        for side, sole in ((1, "boot"), (-1, "skin")):
            for o, _, _ in every:
                q = points(o)
                on = legs(q) * (q[:, 0] * side > 0)
                q[:, 1] += (ground(q) - 0.003) * on
                set_points(o, q)
            q = next(points(o) for o, _, k in H.parts if k == sole)
            q = q[(q[:, 0] * side > 0) & (q[:, 1] < 0.2) & (q[:, 2] > 0.1)]
            left = np.sort(q[:, 1] - ground(q))[len(q) // 200]
            for o, _, _ in every:
                q = points(o)
                q[:, 1] -= (left + 0.002) * smooth(0.42, 0.12, q[:, 1]) * smooth(0.05, 0.16, q[:, 2]) * (q[:, 0] * side > 0)
                set_points(o, q)
        for o, _, _ in every:  # its weight is against the canvas, not through it (`chair` in set.ts)
            q = points(o)
            x, y, z = q.T
            col = np.clip(x / 0.55 + 0.5, 0, 1) * 6  # the canvas as the scene cuts it: 7 points across, 4 up
            a = np.minimum(col.astype(int), 5)
            sag = 0.08 * np.sin(np.pi * np.arange(7) / 6)
            sag = sag[a] + (sag[a + 1] - sag[a]) * (col - a)
            dip = sag * np.sin(np.pi * (np.arange(4)[:, None] + 0.5) / 4)
            up = np.array((0.40, 0.58, 0.78, 0.98))[:, None] - 0.8 * dip
            deep = np.array((-0.23, -0.285, -0.355, -0.42))[:, None] - 0.4 * dip
            k = np.clip((y > up).sum(0) - 1, 0, 2)
            n = np.arange(len(y))
            f = np.clip((y - up[k, n]) / (up[k + 1, n] - up[k, n]), -0.5, 1)
            back = deep[k, n] + f * (deep[k + 1, n] - deep[k, n])
            on = (np.abs(x) < 0.265) & (y > 0.33) & (y < 0.99)
            q[:, 2] = np.where(on, np.maximum(z, back + 0.02 + 0.15 * np.clip(z - back, -0.04, 0)), z)
            set_points(o, q)
        print("lifted off the canvas by", [on_canvas(o) for o, _, k in H.parts if k in ("trousers", "jacket", "shirt", "skin")])
        under = np.concatenate([points(o) for o, _, k in H.parts if k in ("trousers", "jacket", "skin")])
        for z in np.arange(-0.24, 0.32, 0.06):  # what the canvas has to clear
            row = [under[(np.abs(under[:, 2] - z) < 0.03) & (np.abs(under[:, 0] - x) < 0.03), 1].min(initial=9) for x in np.arange(-0.24, 0.27, 0.06)]
            print("under", round(z, 2), " ".join(f"{v:.3f}" for v in row))
    for o, _, _ in every if tag == "standing" else ():  # stand on the ground
        set_points(o, points(o) - np.array([0, low, 0]))
    return H


GAZE = (-0.12, 0.05, 1)
ROWS = (
    strands("#0d0a08", "#2a221c", "#6a5c4b", 3, sheen=0.55),
    strands("#100c0a", "#352b23", "#7d6d58", 4, sheen=0.4),
    strands("#0b0807", "#221a16", "#51463a", 5, sheen=0.6),
    strands("#553a24", "#ab8558", "#e0bd88", 6, root=0.85, coarse=0.6),
    strands("#443020", "#8f6d4a", "#cda673", 7, root=0.85, coarse=0.6),
    strands("#2e271e", "#5c5140", "#857757", 8, root=0.9, coarse=0.3),
    strands("#5d4c33", "#a08a63", "#c9b48a", 9, root=0.9, coarse=0.5),
    strands("#6b5e48", "#94866a", "#ac9d7d", 10, root=0.9, coarse=0.25),
    strands("#1f1613", "#3d2c23", "#6a5444", 11, root=0.9, coarse=0.5),
)
# The seated one is seen from behind, against a dark tent: his locks are dusty and hardly shine.
DUSTY = (
    strands("#2a2119", "#55483a", "#8d7b62", 3, sheen=0.12),
    strands("#30261d", "#5f5141", "#99866c", 4, sheen=0.12),
    strands("#261d16", "#4b3f32", "#7d6d58", 5, sheen=0.12),
)
ROW = dict(hair=0, bark=3, spine=5, lace=6, bone=7, sinew=8)
TRIANGLES = dict(hands=880, skin=2080, throat=60, eye=150, maw=40, upper=130, lower=90, trousers=540, bowl=130, cap=220, shirt=600, boot=225, jacket=820)
# Seated, the back of the shirt lies between the jacket and the canvas: the bent trousers need them more.
SEATED_TRIANGLES = dict(TRIANGLES, shirt=490)
# where, half size, colour
PATCHES = {
    "jacket": ((-0.075, 1.12, 0.034, 0.042, "#8a6a3c"), (0.085, 0.93, 0.040, 0.036, "#6f4a3a")),
    "trousers": ((-0.115, 0.52, 0.036, 0.045, "#6d7050"),),
}
TEXELS = dict(roots=0.9, throat=0.4, hands=1.4, skin=0.85, eye=1.6, maw=0.3, upper=1.6, lower=1.4, trousers=0.8, bowl=1.1, cap=1.1, shirt=0.8, boot=0.8, jacket=0.85, collar=0.9)

if __name__ == "__main__":
    folder, tag, *rest = sys.argv[1:]
    H = build(folder, tag, rest[0] if rest else None)
    if H:
        import bake

        eye = next(o for o, _, k in H.parts if k == "eye")
        glint = points(eye)[H.glint].tolist()
        strips = [o for o, _, _ in H.parts if o.get("strip")]
        # the face and the edges of the breaks keep their triangles; the back of the head gives them up
        spare = lambda kind: H.spare if kind == "skin" else H.cloth if kind == "trousers" and tag == "standing" else None
        pairs = [(o, H.lights.get(kind) or bake.lighten(o, (SEATED_TRIANGLES if tag == "sitting" else TRIANGLES)[kind], kind + "-low", spare(kind))) for o, _, kind in H.parts if o not in strips]
        if tag == "sitting":  # bent, a thigh made light cuts through cloth made light: under the trousers it goes in
            low, cloth = (next(o for pair in pairs for o in pair if o.name == n) for n in ("skin-low", "trousers"))
            p, n = points(low), normals(low)
            cloth, hidden = Scalp(cloth), smooth(0.30, 0.36, p[:, 1])
            for i in np.flatnonzero(hidden > 0):
                a, out = cloth.on(p[i])
                hidden[i] *= np.linalg.norm(p[i] - a) < 0.04 and (p[i] - a) @ out < 0.004
            set_points(low, p - n * (0.012 * hidden)[:, None])
            print(f"skin drawn in under the trousers: {(hidden > 0).sum()} points")
            print("light, lifted by", [on_canvas(l) for o, l in pairs if o.name in ("trousers", "jacket", "shirt", "skin")])
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, f"{tag}.blend"))
        lows = [l for _, l in pairs]
        scales = {k + "-low": v for k, v in TEXELS.items()}
        face = points(eye).mean(0) - np.array([0, 0.02, 0.06])
        if tag == "standing":  # the belt's edges; seated, the jacket falls over it
            scales["trousers-low"] = lambda c: 2.6 if abs(c[1] - 0.95) < 0.035 else TEXELS["trousers"]
        scales["skin-low"] = lambda c: 2.0 if np.linalg.norm(c - face) < 0.15 else TEXELS["skin"]
        bake.bake(pairs, folder, f"hollowed-{tag}", 1024, scales=scales, ao=0.62, clear=("roots-low",), extra=dict(eye=glint), strips=strips, rows=DUSTY + ROWS[3:] if tag == "sitting" else ROWS, airy=("collar-low",))
        lows += strips
        for o in list(bpy.context.scene.objects):
            o.hide_render = o not in lows
        bake.show(lows, folder, f"hollowed-{tag}")
        at, dist = ([0, 0.8, 0.05], 3.7) if tag == "standing" else ([0, 0.62, 0], 3.2)
        turnaround(os.path.join(folder, f"{tag}.png"), at, dist, yaws=(0, 40, -90, 180), size=(480, 700), samples=8)
        head = points(eye).mean(0)
        turn_ = 0 if tag == "standing" else -140
        turnaround(os.path.join(folder, f"{tag}-face.png"), head - np.array([0, 0.09, 0]), 0.95, yaws=(turn_, turn_ - 40, turn_ + 40), size=(600, 700), samples=12)
