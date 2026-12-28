"""Hair, roots and laces: thin things that share painted strips instead of each having texture (#326).

A strip is a row in a band along the bottom of the texture: along a lock runs along the row."""
from kit import *

BAND = 0.125  # of the texture's height


def lite(path, up, width, thick):
    """A lock for the light model: two edges and a crest."""
    path = np.asarray(path)
    n = len(path)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1)[:, None] + 1e-9
    up = np.asarray(up, float)
    up = up - (up * tan).sum(1)[:, None] * tan
    up /= np.linalg.norm(up, axis=1)[:, None] + 1e-9
    side = np.cross(tan, up)
    P, uv = [], []
    for i in range(n):
        for u, h in ((-1, -0.25), (0.1, 1), (1, -0.25)):
            P.append(path[i] + side[i] * width[i] * u + up[i] * thick[i] * h)
            uv.append(((u + 1) / 2, i / (n - 1)))
    Q = []
    for i in range(n - 1):
        for j in range(2):
            a = i * 3 + j
            Q.append((a, a + 1, a + 4, a + 3))
    return np.array(P), Q, np.array(uv)


def rope(path, r, seg=5, flat=1.0):
    """A tube whose painted strip is mirrored round it, so it has no seam."""
    path = np.array(path, float)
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
    uv = np.stack([np.tile(np.abs(2 * np.arange(seg) / seg - 1), n), np.repeat(np.linspace(0, 1, n), seg)], 1)
    return P, Q, uv


def strip_object(name, things, row, rows, tail=1.0):
    """One light mesh of many locks; `row(i)` says which strip each wears."""
    P, F, U, at = [], [], [], 0
    for i, (p, q, uv) in enumerate(things):
        P.append(p)
        F += [tuple(a + at for a in f) for f in q]
        U.append(np.stack([0.004 + 0.992 * np.clip(uv[:, 1], 0, 1) * tail, BAND * (row(i) + 0.1 + 0.8 * uv[:, 0]) / rows], 1))
        at += len(p)
    m = bpy.data.meshes.new(name)
    m.from_pydata(np.concatenate(P).tolist(), [], F)
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    m.shade_smooth()
    U = np.concatenate(U)
    vi = np.empty(len(m.loops), np.int32)
    m.loops.foreach_get("vertex_index", vi)
    m.uv_layers.new(name="uv").data.foreach_set("uv", U[vi].astype(np.float32).ravel())
    o["strip"] = True
    return o


def strands(deep, mid, light, seed, root=0.35, sheen=0.5, coarse=1.0, edge=0.55):
    """Paint for one strip of hair or bark: (colour, height) for a `h` x `w` image."""

    def draw(h, w):
        v, u = np.meshgrid(np.linspace(0, 1, w), np.linspace(0, 1, h))
        q = np.stack([u * 9 * coarse, v * 1.6 + 0.1 * u, np.full_like(u, seed * 7.7)], -1).reshape(-1, 3)
        a = noise(q, seed).reshape(h, w)
        b = noise(q * np.array([2.6, 1.9, 1]), seed + 1).reshape(h, w)
        s = 0.6 * a + 0.4 * b
        flat = lambda c: np.broadcast_to(rgb(c), (h, w, 3)).reshape(-1, 3)
        c = blend(flat(deep), flat(mid), smooth(0.3, 0.62, s).ravel())
        c = blend(c, flat(light), (sheen * smooth(0.5, 0.75, s) * (0.35 + 0.65 * gauss(v - 0.45, 0.3))).ravel())
        c = c.reshape(h, w, 3) * (root + (1 - root) * smooth(0.0, 0.35, v))[..., None]
        c = c * (edge + (1 - edge) * smooth(0.0, 0.16, np.minimum(u, 1 - u)))[..., None]
        return c, s

    return draw


def band(rows, size):
    """Paints the band: (colour, tangent-space normal) for the bottom of the texture."""
    H = int(size * BAND)
    col, nor = np.zeros((H, size, 3)), np.tile([0.5, 0.5, 1.0], (H, size, 1))
    for k, draw in enumerate(rows):
        a, b = H * k // len(rows), H * (k + 1) // len(rows)
        c, h = draw(b - a, size)
        col[a:b] = c
        g = np.gradient(h, axis=0) * 2.2
        n = np.stack([np.zeros_like(g), -g, np.ones_like(g)], -1)
        nor[a:b] = 0.5 + 0.5 * n / np.linalg.norm(n, axis=-1, keepdims=True)
    return col, nor
