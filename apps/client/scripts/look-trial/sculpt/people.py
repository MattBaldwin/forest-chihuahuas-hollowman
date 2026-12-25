"""Faces and hair shared by the player and the Hollowed (#326)."""
from kit import *

EYE = np.array([0.03078, 1.5455, 0.1245])
MOUTH_Y = 1.4773  # where the lips meet
CROWN = np.array([0.0, 1.648, -0.028])


def brush(p, at, radius, move=(0, 0, 0), scale=1.0, sides=(1, -1)):
    """A soft sculpting brush, on both sides of the face unless told otherwise."""
    p = p.copy()
    for s in sides:
        c = np.array([at[0] * s, at[1], at[2]])
        d = p - c
        r = np.linalg.norm(d / np.broadcast_to(radius, 3), axis=1)
        f = np.where(r < 1, (1 - np.minimum(r, 1) ** 2) ** 2, 0)[:, None]
        p += f * (d * (np.broadcast_to(scale, 3) - 1) + np.array([move[0] * s, move[1], move[2]]))
        if at[0] == 0:
            break
    return p


def eye_fit(p, g, side):
    q = p[np.unique(np.concatenate(g[f"helper-{side}-eye"]))]
    c = (q.max(0) + q.min(0)) / 2
    return c, float(np.linalg.norm(q - c, axis=1).mean())


def eyeball(name, c, r, gaze=(0, 0, 1), iris="#7a4a22", white="#e9e0d2", iris_size=0.5, rim="#b98a78", shine=True, pupil=0.48):
    """A ball with its iris painted on, turned to `gaze`."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=72, radius=r)
    o = bpy.context.object
    o.name = name
    p = points(o)
    f = np.array(gaze, float)
    f /= np.linalg.norm(f)
    n = p / np.linalg.norm(p, axis=1)[:, None]
    a = np.arccos(np.clip(n @ f, -1, 1))
    col = np.tile(rgb(white), (len(p), 1))
    col = blend(col, rgb(rim), 0.5 * smooth(0.75, 1.3, a))
    ir = rgb(iris)
    up = n[:, 1]
    c2 = blend(np.tile(ir, (len(p), 1)), ir * 2.1, smooth(0.1, -0.25, up) * smooth(0.18, 0.3, a))
    c2 = blend(c2, ir * 0.12, smooth(iris_size - 0.09, iris_size, a))
    c2 = blend(c2, rgb("#070504"), smooth(iris_size * (pupil + 0.04), iris_size * (pupil - 0.04), a))
    col = blend(col, c2, smooth(iris_size + 0.03, iris_size, a))
    # The lid's shade on the ball.
    col = blend(col, col * 0.5, smooth(0.25, 0.65, up))
    if shine:  # the sky, caught in the wet of the eye
        g = f + np.array([-0.22, 0.24, 0])
        g /= np.linalg.norm(g)
        col = blend(col, rgb("#f4f1e6"), smooth(0.115, 0.075, np.arccos(np.clip(n @ g, -1, 1))))
    set_points(o, p + c)
    paint(o, col)
    o.data.shade_smooth()
    return o


class Scalp:
    """The head's surface, to comb hair along."""

    def __init__(self, o):
        self.t = tree(o)

    def on(self, q):
        loc, n, _, d = self.t.find_nearest(Vector(q))
        return np.array(loc), np.array(n)

    def outside(self, q, gap):
        loc, n = self.on(q)
        d = float((q - loc) @ n)
        return q if d > gap else loc + n * gap


def ribbon(path, up, width, thick, belly=0.35):
    """A tapering lock: crest, two edges and an underside. Returns points, quads and (u, v)."""
    path = np.asarray(path)
    n = len(path)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1)[:, None] + 1e-9
    up = np.asarray(up, float)
    up = up - (up * tan).sum(1)[:, None] * tan
    up /= np.linalg.norm(up, axis=1)[:, None] + 1e-9
    side = np.cross(tan, up)
    pts, uv = [], []
    for i in range(n):
        w, t = width[i], thick[i]
        for u, h in ((-1, 0), (-0.5, 0.8), (0.12, 1), (0.6, 0.72), (1, 0), (0, -belly)):
            pts.append(path[i] + side[i] * w * u + up[i] * t * h)
            uv.append(((u + 1) / 2, i / (n - 1)))
    k = 6
    q = []
    for i in range(n - 1):
        for j in range(k):
            a, b = i * k + j, i * k + (j + 1) % k
            q.append((a, a + k, b + k, b))
    q.append(tuple(range(k)))
    q.append(tuple(reversed(range((n - 1) * k, n * k))))
    return np.array(pts), q, np.array(uv)


def comb(scalp, root, flow, length, lift, width, thick, steps=9, gap=0.002, droop=0.0, curl=0.0, tip=0.12, shape=ribbon, cling=0.0):
    """Grows one lock from `root` along `flow(point, normal, t)`, riding `lift(t)` off the scalp."""
    q, n = scalp.on(np.asarray(root, float))
    q = q + n * gap
    path, ups = [q - n * 0.004], [n]
    ds = length / steps
    d = None
    for i in range(1, steps + 1):
        t = i / steps
        loc, nn = scalp.on(q)
        f = np.asarray(flow(q, nn, t), float)
        f = f - (f @ nn) * nn * (1 - 0.6 * t)
        f /= np.linalg.norm(f) + 1e-9
        d = f if d is None else d * 0.45 + f * 0.55
        d = d + np.array([0, -droop * t, 0]) + np.cross(nn, d) * curl * t
        d /= np.linalg.norm(d)
        q = q + d * ds
        q = scalp.outside(q, gap + lift(t))
        if cling:  # short hair follows the head round
            near, m = scalp.on(q)
            q = q - m * max(0, (q - near) @ m - gap - lift(t)) * cling
        path.append(q)
        ups.append(nn)
    t = np.linspace(0, 1, steps + 1)
    taper = np.minimum(1, 0.55 + 2.2 * t) * (1 - smooth(0.45, 1.0, t) * (1 - tip))
    return shape(path, ups, width * taper, thick * taper)


def hair_object(name, locks, colour):
    """Joins locks; `colour(i, uv, points)` paints each."""
    P, F, C, L = [], [], [], []
    at = 0
    for i, (p, q, uv) in enumerate(locks):
        P.append(p)
        F += [tuple(a + at for a in f) for f in q]
        C.append(colour(i, uv, p))
        L.append(np.full(len(p), i))
        at += len(p)
    m = bpy.data.meshes.new(name)
    P = np.concatenate(P)
    m.from_pydata(P.tolist(), [], F)
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    m.shade_smooth()
    paint(o, np.concatenate(C))
    return o


def face_faces(p, g, below):
    """The body's faces above a height, without the mouth bag, sockets and nose cavity."""
    keep = []
    for f in g["body"]:
        c = p[f].mean(0)
        if c[1] > below:
            keep.append(f)
    return keep
