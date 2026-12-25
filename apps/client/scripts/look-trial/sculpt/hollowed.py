"""The Hollowed (#326): a camper whose inside has gone, leaving the shell.

  python hollowed.py <out folder> [standing|sitting]

Everything is sculpted in the base's own pose, then posed, and the clothes fall on it."""
import subprocess
import sys
from collections import Counter

from scipy.spatial import cKDTree

from figure import *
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


def smooth_rim(q, faces, where, steps=7):
    """Takes the steps out of a cut edge by relaxing it along itself."""
    e = rim_edges(faces)
    e = e[where[e].all(1)]
    r = relax(q, e, steps, 0.5)
    q = q.copy()
    on = np.unique(e)
    q[on] = r[on]
    return q


class Hollowed:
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
        p = brush(p, (0.05, 1.38, 0.03), (0.05, 0.07, 0.09), move=(-0.0145, 0, 0), scale=(0.85, 1, 1))
        d = p - np.array([0, 1.50, 0.02])
        a = 0.17 * jaw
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
        for s in SIDES:  # long fingers: longer and thinner towards the tips
            for f in range(2, 6):
                for k in range(1, 4):
                    pass
        return p

    def weights(self, q):
        d, i = self.near.query(q, k=4)
        k = 1 / (d + 0.002) ** 2
        k /= k.sum(1)[:, None]
        return np.einsum("nk,nkb->nb", k, self.w[self.used][i])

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
        for f in g["body"]:
            c = p0[f].mean(0)
            foot = c[0] < 0 and c[1] < 0.40 or c[0] > 0 and 0.38 < c[1] < 0.56
            if c[1] > 0.99 and arm[f].mean() < 0.05 or arm[f].mean() > 0.45 or foot:
                faces.append(f)
        o = make("skin", p, faces)
        used = np.unique(np.concatenate([np.asarray(f) for f in faces]))
        paint(o, p0[used], "orig")
        subdivide(o, 2)
        q, og = points(o), painted(o, "orig")
        ox, oy, oz = og.T
        # planes, as if carved
        head = oy > 1.40
        seeds = q[head][rng.choice(head.sum(), 380, replace=False)] * np.array([1, 0.55, 1])
        _, ci = cKDTree(seeds).query(q * np.array([1, 0.55, 1]))
        flat = q.copy()
        for k in range(len(seeds)):
            m = (ci == k) & head
            if m.sum() < 12:
                continue
            c0 = q[m].mean(0)
            _, s, vt = np.linalg.svd(q[m] - c0, full_matrices=False)
            if s[2] / s[1] < 0.33:
                flat[m] -= 0.5 * ((q[m] - c0) @ vt[2])[:, None] * vt[2]
        q = relax(flat, edges(o), 2)
        x, y, z = q.T
        ns = fbm(q * np.array([70, 34, 70]), 4, 3) - 0.5
        n2 = noise(q * np.array([170, 60, 170]), 9) - 0.5
        face = np.hypot((ox - (-0.052 + 0.10 * (oy - 1.53))) / 0.043, (oy - 1.522) / 0.078) + 0.42 * ns + 0.30 * n2 - 0.86
        face = np.where((oz > 0.012) & (oy > 1.40), face, 9)
        chest = np.hypot((ox - HOLE[0] - 0.12 * (oy - HOLE[1])) / 0.088, (oy - HOLE[1]) / 0.128) + 0.5 * (fbm(og * np.array([40, 18, 40]), 6, 3) - 0.5) + 0.22 * n2 - 0.86
        chest = np.where((oz > 0.02) & (oy < 1.40) & (np.abs(ox) < 0.17), chest, 9)
        cr = np.minimum(face, chest)
        F = [tuple(f.vertices) for f in o.data.polygons]
        keep = [f for f in F if cr[list(f)].min() >= 0]
        n = normals(o)
        q = q + n * (0.0055 * gauss(np.maximum(cr, 0), 0.12) * (0.4 + noise(q * 60, 2)))[:, None]
        bpy.data.objects.remove(o)
        q = smooth_rim(q, keep, cr < 0.3)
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
        inner = q - nn * (0.0034 + 0.004 * smooth(0.1, 0.7, cr))[:, None]
        co = np.array([og[list(f)].mean(0) for f in F])
        hide = np.linalg.norm((co - EYE)[:, :2], axis=1) < 0.026
        hide |= (np.abs(co[:, 0]) < 0.034) & (np.abs(co[:, 1] - 1.483) < 0.034) & (co[:, 2] > 0.03)
        hide |= (np.abs(co[:, 0]) > 0.2) | (co[:, 1] < 0.6)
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
        dark = blend(np.tile(rgb("#2a1c13"), (N, 1)), rgb("#0c0806"), smooth(0.02, 0.4, cr))
        paint(o, np.concatenate([c, dark])[ids])
        self.add(o, self.weights(points(o)), "skin")

    def paint_skin(self, o, og, cr):
        q, n = points(o), normals(o)
        ox, oy, oz = og.T
        ax = np.abs(ox)
        cav = cavity(o, 8)
        c = np.tile(rgb("#a9a291"), (len(q), 1))
        c = blend(c, rgb("#d0c9b5"), 0.6 * smooth(0.1, 0.9, n[:, 1]))
        c = blend(c, rgb("#716c5e"), 0.65 * smooth(0.4, 0.75, fbm(q * 45, 1)))
        c = blend(c, rgb("#5b4a45"), np.clip(cav * 320, 0, 0.88))
        c = blend(c, rgb("#e2d8bd"), np.clip(-cav * 280, 0, 0.55))
        gr = noise(q * np.array([420, 26, 420]), 12)
        c = blend(c, rgb("#453a30"), 0.55 * smooth(0.62, 0.85, gr) * np.clip(0.25 + gauss(cr, 0.45), 0, 1))
        c = blend(c, rgb("#2a1d15"), 0.92 * gauss(np.maximum(cr, 0), 0.06))
        v = np.abs(fbm(q * np.array([60, 40, 60]), 21, 3) - 0.5)
        c = blend(c, rgb("#1c1512"), 0.9 * smooth(0.014, 0.004, v) * smooth(0.75, 0.1, cr))
        c = blend(c, rgb("#33262a"), 0.82 * gauss(np.hypot((ox - EYE[0]) / 1.25, oy - EYE[1] + 0.002), 0.0165) * (oz > 0.08))
        u = ax / 0.027
        lip = smooth(0.003, -0.002, np.where(oy > MOUTH_Y, oy - MOUTH_Y - 0.009 * np.sqrt(np.clip(1 - u**1.8, 0, 1)), MOUTH_Y - oy - 0.011 * np.sqrt(np.clip(1 - u**2, 0, 1)))) * (oz > 0.13)
        c = blend(c, rgb("#57443d"), 0.72 * lip)
        c = blend(c, rgb("#0d0807"), smooth(0.003, 0.0, oz - (0.1455 - 9 * ox**2)) * (ax < 0.026) * (np.abs(oy - MOUTH_Y) < 0.012) * (oz > 0.04))
        # earth worked into the hands and feet
        c = blend(c, rgb("#2f241c"), 0.85 * smooth(1.06, 0.95, oy) * (ax > 0.3) * (0.55 + 0.6 * noise(q * 60, 5)))
        c = blend(c, rgb("#2f241c"), 0.8 * smooth(0.12, 0.0, oy) * (0.4 + 0.8 * noise(q * 40, 6)))
        a = np.degrees(np.arctan2(ax, oz - 0.02))
        hl = np.interp(a, [0, 25, 42, 55, 66, 75, 88, 100, 115, 140, 180], [1.615, 1.612, 1.615, 1.60, 1.572, 1.545, 1.535, 1.55, 1.52, 1.468, 1.455])
        return blend(c, rgb("#28221e"), 0.55 * smooth(-0.002, 0.03, oy - hl + 0.05 * (noise(q * 60, 31) - 0.5)) * (0.5 + noise(q * 300, 32)))

    def insides(self):
        """A cage of roots where the ribs were, a root for a spine, and dead leaves in the bottom."""
        rng, T, leaves = self.rng, [], []
        tt = np.linspace(0, 1, 9)
        for i in range(9):  # up through the neck into the head
            a, s = rng.uniform(-0.03, 0.012), rng.uniform(0, 6)
            ys = np.linspace(1.10, rng.uniform(1.52, 1.60), 9)
            neck = 0.35 + 0.65 * np.abs(np.linspace(-1, 1, 9)) ** 1.5
            T.append(rope(np.stack([a * neck * 2.2 - 0.012 * tt + 0.008 * np.sin(7 * tt + s), ys, 0.0 + 0.045 * tt + rng.uniform(-0.01, 0.03) * neck], 1), 0.0042 * (1 - 0.8 * tt) * rng.uniform(0.7, 1.5) + 0.0008, 3))
        spine = np.stack([0.006 * np.sin(9 * tt), np.linspace(0.98, 1.44, 9), -0.052 + 0.012 * np.cos(6 * tt)], 1)
        T.append(rope(spine, 0.019 - 0.007 * tt, 6))
        for i in range(6):
            for s in (1, -1):
                y = 1.325 - 0.044 * i + rng.uniform(-0.007, 0.007)
                stop = rng.uniform(0.6, 0.98)
                k = np.linspace(0, stop, 9)
                th = np.pi - k * np.pi * 0.93
                w, dz = 0.098 + 0.012 * np.sin(i * 0.6), 0.082
                path = np.stack([s * w * np.sin(th), y - 0.05 * np.sin(np.pi * k * 0.7) + 0.004 * np.sin(11 * k + i), 0.02 + dz * np.cos(th)], 1)
                T.append(rope(path, 0.0105 * (1 - 0.72 * (k / stop) ** 2) * rng.uniform(0.8, 1.15), 5, 0.75))
        for i in range(16):  # leaves that blew in and stayed
            at = np.array([rng.normal(0.0, 0.045), 1.085 + rng.uniform(0, 0.02), rng.uniform(-0.01, 0.085)])
            d = rng.normal(size=3) * np.array([1, 0.35, 1])
            d /= np.linalg.norm(d)
            path = at + np.linspace(-0.026, 0.026, 5)[:, None] * d + np.array([0, 1, 0]) * (np.linspace(-1, 1, 5) ** 2)[:, None] * 0.008
            pr = np.array([0.15, 0.85, 1, 0.7, 0.05])
            leaves.append(len(T))
            T.append(lite(path, np.tile([0, 1.0, 0.2], (5, 1)), 0.014 * pr, 0.0015 * pr))
        skin = tree(make("hull", self.p, self.g["body"]))
        for i, (P, Q, uv) in enumerate(T):
            P = np.array(P)
            for j, v in enumerate(P):
                loc, n, _, _ = skin.find_nearest(Vector(v))
                d = (v - np.array(loc)) @ np.array(n)
                if d > -0.011:
                    P[j] = np.array(loc) - np.array(n) * 0.011
            T[i] = (P, Q, uv)
        bpy.data.objects.remove(bpy.data.objects["hull"])
        o = strip_object("roots-low", T, lambda i: ROW["leaf"] if i in leaves else ROW["bark"] + i % 2, len(ROWS))
        self.add(o, self.weights(points(o)), "roots")

    def hair(self):
        skin = self.parts[0][0]
        sc, rng, locks = Scalp(skin), self.rng, []

        def fall(q, n, t):
            f = q - np.array([0.004, 1.70, 0.0])
            return f / np.linalg.norm(f) * (1 - t) + np.array([0, -0.6 - 1.4 * t, 0])

        for th0, num, lo, L in ((0.08, 12, 0, 0.2), (0.28, 20, 0, 0.2), (0.5, 24, 14, 0.19), (0.8, 28, 32, 0.17), (1.2, 26, 58, 0.13)):
            for i in range(num):
                ph = math.radians(lo + (360 - 2 * lo) * (i + rng.uniform(-0.3, 0.3)) / (num - 1))
                th = th0 + rng.normal(0, 0.07)
                d = np.array([math.sin(ph) * math.sin(th), math.cos(th), math.cos(ph) * math.sin(th)])
                r0 = sc.t.ray_cast(Vector(np.array([0, 1.565, 0.02]) + d * 0.4), Vector(-d))[0]
                r0 = np.array(r0)
                if r0[2] > 0.072 and -0.03 < r0[0] < 0.05 and rng.random() < 0.8:
                    continue
                if r0[0] < -0.03 and r0[2] > 0.0 and rng.random() < 0.75:
                    continue
                locks.append(comb(sc, r0, fall, L * rng.uniform(0.6, 1.3), lambda t, a=rng.uniform(0.0, 0.004): a * t, 0.0105 * rng.uniform(0.6, 1.3), 0.0022, steps=6, curl=rng.normal(0, 0.12), tip=0.05, droop=0.35, shape=lite))
        h = strip_object("hair-low", locks, lambda i: ROW["hair"] + i % 3, len(ROWS))
        self.add(h, self.only("head", len(points(h))), "hair")

    def eye(self):
        c, r = eye_fit(self.p, self.g, "l")
        b = eyeball("eye", c - np.array([0, 0, 0.001]), r * 0.985, gaze=GAZE, iris="#93a58f", white="#b9b39c", iris_size=0.42)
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
            r = np.hypot((x - HOLE[0] - 0.12 * (y - HOLE[1])) / 0.100, (y - HOLE[1] + 0.01) / 0.150) + 0.75 * ns(q, 26, 8)
            up = (np.abs(x - 0.012) < 0.062 + 0.25 * ns(q, 30, 8)) & (y > HOLE[1])
            hole = (z > 0.02) & ((r < 0.92) | up) & (y < 1.40)
            neck = y > 1.392 - 0.30 * np.maximum(0, z - 0.02)
            under = (z < 0.012) | (np.abs(x) > 0.135)  # the jacket has it covered
            return ~hole & ~neck & ~under & (y > 0.86 + rag(q, 3)) & (along(q) == 0)

        tail = 0.735 if tag == "standing" else 0.905  # sat on, it rides up

        def jacket(q):
            x, y, z = q.T
            gap = 0.050 + 0.16 * np.maximum(0, 1.30 - y) + 0.5 * rag(q, 5)
            front = (z > 0.03) & (np.abs(x - 0.01) < gap) & (y < 1.47)
            neck = y > 1.405 + 0.035 * smooth(0.04, -0.04, z)
            end = np.where(x > 0, 1.72, 1.35) + 5 * rag(q, 6)
            tear = (np.hypot((x + 0.13) / 0.05, (y - 0.84) / 0.10) + 1.5 * ns(q, 24, 14) < 0.55) & (z > 0)
            return ~front & ~neck & (y > tail + 1.6 * rag(q, 7)) & (along(q) < end) & ~tear

        def trousers(q):
            x, y, z = q.T
            end = np.where(x > 0, 0.13, 0.27 + 1.8 * rag(q, 9))
            knee = (np.hypot((x - 0.15) / 0.05, (y - 0.47) / 0.055) + 1.3 * ns(q, 30, 12) < 0.62) & (z > 0.0)
            return (y < 0.985) & (y > end) & ~knee & (np.abs(x) < 0.30)

        garments = {
            "trousers": (trousers, 0.013, (), 0.011, 3, -0.10, 0.004),
            "shirt": (shirt, 0.010, (), 0.010, 0.8, -0.10, 0.0045),
            "jacket": (jacket, 0.024, (((0, 0.86, 0.01), (0.185, 0.24, 0.135)),), 0.011, 6, -0.07, 0.013),
        }

        def fall(name):
            keep, off, extra, vox, stiff, shrink, gap = garments[name]
            o = self.cut(name, keep, const(off), vox, extra)
            rest = points(o)
            F = [tuple(f.vertices) for f in o.data.polygons]
            set_points(o, skin(smooth_rim(rest, F, np.ones(len(rest), bool), 3), self.weights(rest), M))
            pin = None
            if name == "trousers":
                pin = smooth(0.95, 0.975, rest[:, 1])
            if name == "jacket":
                pin = 0.6 * smooth(1.37, 1.41, rest[:, 1])
            if name == "shirt":  # held by the jacket over it
                pin = np.maximum(smooth(0.105, 0.125, np.abs(rest[:, 0])), smooth(1.34, 1.37, rest[:, 1]))
            drape(o, body, 32, pin, gap, stiff, 0.3, shrink, selfhit=name == "jacket")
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
            paint(o, d["rest"], "orig")
            self.finish(o, name)
            self.parts.append([o, None, name])
        self.collar("jacket", lambda q: skin(q, self.weights(q), M), "collar", torn=0.022, size=1.12)
        # one boot; the other foot is bare
        b = self.cut("boot", lambda q: (q[:, 0] > 0.05) & (q[:, 1] < 0.20 + 0.02 * ns(q, 30, 2)), lambda q: 0.010 + 0.004 * smooth(0.09, 0.03, q[:, 1]) + 0.007 * smooth(0.024, 0.018, q[:, 1]), 0.006)
        q = points(b)
        paint(b, q, "orig")
        w = self.weights(q)
        q[:, 1] = np.maximum(q[:, 1], -0.012)
        set_points(b, q)
        front = Scalp(b)
        T = []
        for i in range(6):  # laces, crossed and half undone
            for s in (1, -1):
                t = i / 5
                a = front.on([0.218 - s * 0.024, 0.085 + 0.095 * t, 0.10 - 0.055 * t])[0]
                e = front.on([0.218 + s * 0.024, 0.098 + 0.095 * t, 0.095 - 0.055 * t])[0]
                P = [front.outside(np.array([mix_(a[k], e[k], u) for k in range(3)]) + np.array([0, 0, 0.012 * u * (1 - u) * 4]), 0.0022) for u in np.linspace(0, 1, 6)]
                T.append(rope(P[::2] + [P[-1]] if len(P) % 2 == 0 else P[::2], 0.0032, 3))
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
        return M

    def collar(self, on, dress, kind, torn=0.0, size=1.0):
        """A stand round the neck, folded over and spread at the front."""
        U, V = 97, 15
        shirt = next(o for o, _, k in self.parts if k == on)
        P = []
        for i in range(U):
            a = np.linspace(-1, 1, U)[i]
            th = a * np.radians(152)  # 0 is the back of the neck
            d = np.array([np.sin(th), 0, -np.cos(th)])
            front = smooth(0.55, 1.0, abs(a))
            r = 0.058 * size + 0.010 * abs(np.sin(th)) + 0.006 * front
            y = 1.392 + 0.026 * smooth(0.0, 0.9, 1 - abs(a)) - 0.022 * front
            c = np.array([0, 0, 0.012 + 0.010 * front])
            fall = 0.036 + 0.026 * front**2 - torn * (0.5 + 0.5 * noise(np.array([[a * 9, 0, 0]]), 5)[0])
            for j in range(V):
                v = j / (V - 1)
                if v < 0.4:
                    k = v / 0.4
                    off, h = r + 0.004 * k, y - 0.006 + 0.031 * k
                else:
                    k = (v - 0.4) / 0.6
                    off, h = r + 0.004 + 0.008 * np.sin(min(1, k * 2.5) * np.pi / 2) + 0.030 * k**1.3, y + 0.025 + 0.004 * np.sin(np.pi * min(1, k * 2)) - fall * k**1.25
                P.append(c + d * off + np.array([0, h + 0.002 * np.sin(7 * a + 2), 0]))
        F = [(i * V + j, (i + 1) * V + j, (i + 1) * V + j + 1, i * V + j + 1) for i in range(U - 1) for j in range(V - 1)]
        o = make(kind, np.array(P), F)
        q = points(o)
        paint(o, q, "orig")
        q = dress(q)
        under = Scalp(shirt)
        lead = np.tile(np.arange(V) > V * 0.55, U)
        q = np.array([under.outside(v, 0.004) if f else v for v, f in zip(q, lead)])
        set_points(o, relax(q, edges(o), 2))
        self.finish(o, kind)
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
        set_points(o, q)
        cav, wide = cavity(o, 5), cavity(o, 24)
        base, light, deep, dirt = {
            "jacket": ("#66808f", "#a3b5b6", "#27323b", "#40332a"),
            "shirt": ("#b3a688", "#d8ccab", "#665741", "#4b3a2a"),
            "trousers": ("#6a5a48", "#9c8a70", "#2a211a", "#3a2d22"),
            "boot": ("#3f2d21", "#6b4c33", "#17100c", "#2b2018"),
        }["jacket" if kind == "collar" else kind]
        c = np.tile(rgb(base), (len(q), 1))
        c = blend(c, rgb(light), 0.22 * smooth(0.35, 0.8, fbm(og * 13, 50)))
        weave = noise(og * np.array([620, 620, 620]), 51)
        c = c * (0.88 + 0.24 * weave)[:, None]
        if kind == "shirt":  # a faint stripe, so it was once somebody's
            c = blend(c, rgb("#7d4a3c"), 0.45 * smooth(0.6, 0.85, np.cos(ox * 2 * np.pi / 0.021)))
        c = blend(c, rgb(deep), np.clip(cav * 520 + wide * 95, 0, 0.88))
        c = blend(c, rgb(light), np.clip(-cav * 420 - wide * 50, 0, 0.6))
        c = blend(c, rgb(light), 0.55 * gauss(d - 0.003, 0.004))  # frayed pale edges
        c = blend(c, rgb(deep), 0.55 * gauss(d - 0.011, 0.004))
        for line in self.seams(kind, og):
            c = blend(c, rgb(deep), 0.75 * gauss(line, 0.0017))
            c = blend(c, rgb(light), 0.6 * gauss(np.abs(line) - 0.0052, 0.0013) * (np.sin((oy + ox * 0.7) * 900) > -0.3))
        lowest = {"collar": 0.72, "jacket": 0.72, "shirt": 0.85, "trousers": 0.13, "boot": 0.0}[kind]
        up = smooth(lowest + 0.42, lowest, oy)
        c = blend(c, rgb(dirt), np.clip(0.95 * up * (0.25 + 1.1 * fbm(og * 14, 52)) + 0.55 * smooth(0.5, 0.72, fbm(og * 9, 53)) + (0.45 * smooth(0.45, 0.65, fbm(og * np.array([30, 9, 30]), 57)) if kind == "trousers" else 0), 0, 0.92))
        if kind in ("shirt", "jacket"):  # the damp that came out of the hole
            r = np.hypot((ox - HOLE[0]) / 0.13, (oy - HOLE[1] + 0.05) / 0.21) + 0.35 * (fbm(og * 25, 54) - 0.5)
            c = blend(c, rgb("#251a14"), (0.85 if kind == "shirt" else 0.5) * smooth(1.15, 0.6, r) * (oz > 0))
        if kind == "boot":
            c = blend(c, rgb("#120d0a"), smooth(0.026, 0.022, oy))
            c = blend(c, rgb("#a07a52"), 0.7 * gauss(oy - 0.029, 0.0016))
            c = blend(c, rgb("#8d6644"), 0.6 * smooth(0.06, 0.03, oy) * smooth(0.12, 0.17, oz))
        thick = {"collar": 0.003, "jacket": 0.0042, "shirt": 0.0022, "trousers": 0.003, "boot": 0.004}[kind]
        N = len(q)
        inner = q - normals(o) * thick
        reach = 0.12 if kind in ("jacket", "collar") else 0.05
        FF = F + [tuple(N + i for i in reversed(f)) for f in F if d[list(f)].min() < reach]
        have = {(f[i], f[(i + 1) % len(f)]) for f in F for i in range(len(f))}
        for a, b in rim:
            if (a, b) not in have:
                a, b = b, a
            FF.append((b, a, a + N, b + N))
        P = np.concatenate([q, inner])
        used = np.unique(np.concatenate([np.asarray(f) for f in FF]))
        back = np.full(len(P), -1)
        back[used] = np.arange(len(used))
        FF = [tuple(int(back[i]) for i in f) for f in FF]
        P, both = P[used], np.concatenate([c, c * 0.3])[used]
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
    "neck": dict(turn=turn(x=34, z=-4), stretch=1.2),
    "head": dict(turn=turn(x=-54, y=2, z=-24)),
    "clav.l": dict(turn=turn(z=-12, y=-16)),
    "clav.r": dict(turn=turn(z=-5, y=18)),
    "arm.l": dict(aim=(0.20, -1, 0.10), stretch=1.08),
    "fore.l": dict(aim=(-0.03, -1, 0.24), stretch=1.25, twist=35),
    "hand.l": dict(aim=(-0.03, -1, 0.10), size=1.3, stretch=1.2),
    "arm.r": dict(aim=(-0.32, -1, -0.08), stretch=1.08),
    "fore.r": dict(aim=(0.12, -0.9, 0.55), stretch=1.25, twist=-45),
    "hand.r": dict(aim=(0.12, -1, 0.16), size=1.3, stretch=1.2),
    "thigh.l": dict(aim=(0.06, -1, 0.10)),
    "shin.l": dict(aim=(0.02, -1, -0.12)),
    "foot.l": dict(aim=(-0.06, -0.45, 1)),
    "thigh.r": dict(aim=(-0.09, -1, 0.26)),
    "shin.r": dict(aim=(-0.04, -1, -0.24)),
    "foot.r": dict(aim=(0.30, -0.45, 1)),
}
for _s, _k in (("l", 1), ("r", -1)):
    for _f in range(2, 6):
        STANDING[f"f{_f}1.{_s}"] = dict(turn=turn(x=-6 + 5 * _f if _s == "l" else 30 - 7 * _f), stretch=1.4)
        STANDING[f"f{_f}2.{_s}"] = dict(turn=turn(x=-14 if _s == "l" else -4 * _f), stretch=1.45)
        STANDING[f"f{_f}3.{_s}"] = dict(turn=turn(x=-16), stretch=1.4)

# Slumped in a camp chair that faces the dark, with its head turned right round to see who is coming.
SITTING = {
    "root": (0.0, -0.335, -0.135),
    "hips": dict(turn=turn(x=-16)),
    "belly": dict(turn=turn(x=14, z=3)),
    "chest": dict(turn=turn(x=20, y=-14, z=4)),
    "neck": dict(turn=turn(x=-4, y=-50, z=3), stretch=1.55),
    "head": dict(turn=turn(x=-14, y=-72, z=16)),
    "clav.l": dict(turn=turn(z=-12)),
    "clav.r": dict(turn=turn(z=17)),
    "arm.l": dict(aim=(0.75, -1, 0.0), stretch=1.08),
    "fore.l": dict(aim=(0.12, -1, 0.10), stretch=1.25, twist=20),
    "hand.l": dict(aim=(0.0, -1, 0.05), size=1.3, stretch=1.2),
    "arm.r": dict(aim=(-0.42, -1, 0.10), stretch=1.08),
    "fore.r": dict(aim=(0.22, -0.32, 1), stretch=1.25, twist=-60),
    "hand.r": dict(aim=(0.12, -0.30, 1), size=1.3, stretch=1.2),
    "thigh.l": dict(aim=(0.16, -0.12, 1)),
    "shin.l": dict(aim=(0.02, -1, 0.06)),
    "foot.l": dict(aim=(0.10, -0.40, 1)),
    "thigh.r": dict(aim=(-0.10, -0.10, 1)),
    "shin.r": dict(aim=(-0.03, -1, 0.22)),
    "foot.r": dict(aim=(-0.24, -0.40, 1)),
}
for _s in SIDES:
    for _f in range(2, 6):
        for _k, _t in ((1, 1.4), (2, 1.45), (3, 1.4)):
            SITTING[f"f{_f}{_k}.{_s}"] = dict(turn=turn(x=(10 if _s == "r" else -6) + 3 * (_f - 3)), stretch=_t)
POSES = {"standing": STANDING, "sitting": SITTING}


def build(folder, tag, only=None):
    moves = POSES[tag]
    reset()
    H = Hollowed()
    if not only:
        H.body()
        H.insides()
        H.hair()
        H.eye()
    H.clothes(moves, moves.get("root", (0, 0, 0)), folder, tag, only)
    if only:
        return None
    low = min(points(o)[:, 1].min() for o, _, _ in H.parts)
    for o, _, _ in H.parts:  # stand on the ground
        set_points(o, points(o) - np.array([0, low, 0]))
    return H


GAZE = (-0.12, 0.05, 1)
ROWS = (
    strands("#0d0a08", "#2a221c", "#6a5c4b", 3, sheen=0.55),
    strands("#100c0a", "#352b23", "#7d6d58", 4, sheen=0.4),
    strands("#0b0807", "#221a16", "#51463a", 5, sheen=0.6),
    strands("#553a24", "#ab8558", "#e0bd88", 6, root=0.85, coarse=0.6),
    strands("#443020", "#8f6d4a", "#cda673", 7, root=0.85, coarse=0.6),
    strands("#4a2512", "#8f5322", "#bd8434", 8, root=0.9, coarse=0.5),
    strands("#5d4c33", "#a08a63", "#c9b48a", 9, root=0.9, coarse=0.5),
)
ROW = dict(hair=0, bark=3, leaf=5, lace=6)
TRIANGLES = dict(skin=3800, eye=140, trousers=1000, shirt=500, boot=520, jacket=2700, collar=600)
TEXELS = dict(skin=1.35, eye=1.6, trousers=0.7, shirt=0.8, boot=0.8, jacket=0.85, collar=0.9)

if __name__ == "__main__":
    folder, tag, *rest = sys.argv[1:]
    H = build(folder, tag, rest[0] if rest else None)
    if H:
        import bake

        eye = next(o for o, _, k in H.parts if k == "eye")
        glint = points(eye)[H.glint].tolist()
        strips = [o for o, _, _ in H.parts if o.get("strip")]
        pairs = [(o, bake.lighten(o, TRIANGLES[kind], kind + "-low")) for o, _, kind in H.parts if o not in strips]
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, f"{tag}.blend"))
        lows = [l for _, l in pairs]
        bake.bake(pairs, folder, f"hollowed-{tag}", 1024, scales={k + "-low": v for k, v in TEXELS.items()}, extra=dict(eye=glint), strips=strips, rows=ROWS)
        lows += strips
        for o in list(bpy.context.scene.objects):
            o.hide_render = o not in lows
        bake.show(lows, folder, f"hollowed-{tag}")
        at, dist = ([0, 0.8, 0.05], 3.7) if tag == "standing" else ([0, 0.62, 0], 3.2)
        turnaround(os.path.join(folder, f"{tag}.png"), at, dist, yaws=(0, 40, -90, 180), size=(480, 700), samples=8)
        head = points(eye).mean(0)
        turn_ = 0 if tag == "standing" else -140
        turnaround(os.path.join(folder, f"{tag}-face.png"), head - np.array([0, 0.09, 0]), 0.95, yaws=(turn_, turn_ - 40, turn_ + 40), size=(600, 700), samples=12)
