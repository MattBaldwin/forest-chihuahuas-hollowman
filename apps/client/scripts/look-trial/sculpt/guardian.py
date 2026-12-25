"""A Forest Chihuahua (#326): an old, fierce guardian, 23 cm at the shoulder. Not a pet.

  python guardian.py <out folder>   (needs scikit-image)"""
import sys

from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

from people import *
from strips import lite, rope, strands, strip_object

EYE_AT, EYE_R = np.array([0.0238, 0.2915, 0.1640]), 0.0118
V = lambda *a: np.array(a, float)
MOUTH = (0.1625, 0.2648)  # its corner

TAIL = [(0, 0.200, -0.128), (0.006, 0.232, -0.158), (0.018, 0.262, -0.166), (0.034, 0.286, -0.152), (0.046, 0.294, -0.128)]


def mouth_line(z):
    """The edge of the upper lip: up at the corner, down over the fang, up again under the nose."""
    return MOUTH[1] - 0.0022 * smooth(0.163, 0.180, z) + 0.0010 * gauss(z - 0.180, 0.006) - 0.0010 * gauss(z - 0.198, 0.005)


def ball(at, r):
    r = np.broadcast_to(r, 3)

    def f(p):
        k0 = np.linalg.norm((p - at) / r, axis=-1)
        k1 = np.linalg.norm((p - at) / r**2, axis=-1)
        return k0 * (k0 - 1) / np.maximum(k1, 1e-9)

    return f


def limb(a, b, ra, rb):
    a, b = np.array(a, float), np.array(b, float)

    def f(p):
        t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - (ra + (rb - ra) * t)

    return f


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def shape(p, side):
    """Distance to the animal. `side` is 1 or -1: the two sides stand differently."""
    m = p * V(side, 1, 1)
    d = ball(V(0, 0.168, 0.046), V(0.050, 0.058, 0.072))(p)
    for f, k in (
        (ball(V(0, 0.166, 0.098), V(0.037, 0.044, 0.032)), 0.03),
        (ball(V(0, 0.170, -0.035), V(0.037, 0.040, 0.062)), 0.03),
        (ball(V(0, 0.180, -0.096), V(0.040, 0.042, 0.044)), 0.03),
        (limb((0, 0.196, 0.080), (0, 0.262, 0.122), 0.040, 0.031), 0.03),
        (limb((0, 0.214, 0.045), (0, 0.206, -0.09), 0.014, 0.014), 0.03),
    ):
        d = smin(d, f(p), k)
    # legs: weight on the near fore, the other a step ahead; hind legs braced
    fz, hz = (0.004, 0.0) if side > 0 else (0.026, -0.022)
    fore = limb((0.036, 0.165, 0.070), (0.041, 0.112, 0.048 + fz * 0.4), 0.025, 0.0155)
    d = smin(d, fore(m), 0.018)
    low = limb((0.041, 0.112, 0.048 + fz * 0.4), (0.040, 0.044, 0.056 + fz), 0.0145, 0.0095)(m)
    low = smin(low, limb((0.040, 0.044, 0.056 + fz), (0.041, 0.014, 0.064 + fz), 0.0098, 0.0092)(m), 0.008)
    d = smin(d, low, 0.014)
    d = smin(d, ball(V(0.036, 0.150, -0.092), V(0.022, 0.044, 0.036))(m), 0.018)
    hind = limb((0.041, 0.122, -0.078), (0.043, 0.062, -0.128 + hz), 0.0185, 0.0095)(m)
    hind = smin(hind, limb((0.043, 0.062, -0.128 + hz), (0.044, 0.014, -0.112 + hz), 0.0095, 0.0085)(m), 0.007)
    d = smin(d, hind, 0.016)
    for x0, z0 in ((0.041, 0.070 + fz), (0.044, -0.103 + hz)):  # paws: a pad and four toes with nails
        paw = ball(V(x0, 0.0098, z0), V(0.0125, 0.0098, 0.0150))(m)
        for i, (tx, tz) in enumerate(((-0.0088, 0.0095), (-0.0032, 0.0135), (0.0032, 0.0135), (0.0088, 0.0095))):
            toe = ball(V(x0 + tx, 0.0072, z0 + tz), V(0.0042, 0.0068, 0.0078))(m)
            paw = smin(paw, toe, 0.0018)
            paw = np.minimum(paw, limb((x0 + tx * 1.05, 0.0062, z0 + tz + 0.006), (x0 + tx * 1.12, 0.0022, z0 + tz + 0.0118), 0.0019, 0.0007)(m))
        d = smin(d, paw, 0.005)
    # head: a round dome, a clear stop, a fine tapering snout, cheeks that carry a bite
    h = ball(V(0, 0.299, 0.126), V(0.0450, 0.0415, 0.0445))(p)
    h = smin(h, ball(V(0.0255, 0.2755, 0.140), V(0.0205, 0.0195, 0.0240))(m), 0.014)
    h = smin(h, limb((0, 0.2790, 0.156), (0, 0.2738, 0.2030), 0.0178, 0.0078)(p), 0.009)
    h = smin(h, ball(V(0.0062, 0.2690, 0.1960), V(0.0066, 0.0066, 0.0130))(m), 0.005)  # the lip over the fang
    # the brow shades the eyes without a scowl
    h = smin(h, limb((0.0100, 0.3040, 0.1690), (0.0350, 0.3100, 0.1540), 0.0058, 0.0032)(m), 0.012)
    # the mouth: a clean wedge from the corner to the lip, a little open in front, over a narrow jaw
    y, z = p[..., 1], p[..., 2]
    run = np.clip((z - MOUTH[0]) / (0.205 - MOUTH[0]), 0, 1)
    upper = mouth_line(z)
    gape = 0.0006 + 0.0040 * run**1.2
    jaw = limb((0, 0.2600, 0.150), (0, 0.2560, 0.1955), 0.0118, 0.0056)(p)
    h = np.maximum(h, np.where(z > MOUTH[0], upper - y, -1))  # nothing of the snout below its lip
    h = np.minimum(h, np.maximum(jaw, np.where(z > MOUTH[0], y - upper + gape, -1)))
    h = np.minimum(h, np.maximum(limb((0, 0.2650, 0.150), (0, 0.2640, 0.186), 0.0105, 0.0050)(p), z - 0.190))  # dark behind the teeth
    # fangs: long ones above, outside the lip below; short ones below, in front
    h = np.minimum(h, limb((0.0066, 0.2690, 0.1985), (0.0076, 0.2570, 0.2005), 0.0023, 0.0005)(m))
    h = np.minimum(h, limb((0.0040, 0.2570, 0.1950), (0.0046, 0.2655, 0.1985), 0.0017, 0.0004)(m))
    e = EYE_AT
    r = np.linalg.norm(m - e, axis=-1)
    h = smin(h, r - EYE_R - 0.0024, 0.003)
    dx = m[..., 0] - e[0]
    top = e[1] + 0.0056 + 0.13 * dx - 18 * np.maximum(dx, 0) ** 2 - 26 * np.minimum(dx, 0) ** 2
    bot = e[1] - 0.0082 + 20 * dx**2 + 0.12 * dx
    open_ = np.maximum(np.maximum(m[..., 1] - top, bot - m[..., 1]), np.maximum(e[2] - 0.002 - m[..., 2], np.abs(dx + 0.0008) - 0.0112))
    h = np.maximum(h, -np.maximum(open_, r - EYE_R - 0.012))
    h = np.maximum(h, -(r - EYE_R - 0.0001))
    # nose: small, wet, set on the end of the snout
    n = smin(ball(V(0, 0.2790, 0.2095), V(0.0066, 0.0048, 0.0052))(p), ball(V(0, 0.2745, 0.2105), V(0.0036, 0.0042, 0.0040))(p), 0.003)
    n = np.maximum(n, -ball(V(0.0038, 0.2778, 0.2140), V(0.0016, 0.0013, 0.0034))(m))
    h = smin(h, n, 0.0018)
    d = smin(d, h, 0.016)
    # ears: deep cups that rise out of the skull, swung forward
    a, b = V(0.0300, 0.306, 0.120), V(0.0760, 0.408, 0.108)
    ax = (b - a) / np.linalg.norm(b - a)
    L = np.linalg.norm(b - a)
    face = V(0.42, -0.10, 1.0)
    face = face - (face @ ax) * ax
    face /= np.linalg.norm(face)
    sd = np.cross(ax, face)
    q = m - a
    t, u, w = q @ ax / L, q @ sd, q @ face
    tt = np.clip(t, 0, 1)
    width = 0.0315 * np.sin(np.pi * (0.27 + 0.73 * tt)) ** 0.75 * (1 - 0.10 * tt) + 0.0005
    if side > 0:  # an old bite out of one
        width = width - 0.0085 * gauss(tt - 0.62, 0.05) * (u > 0)
    cup = 0.62 * width * (1 - (np.clip(np.abs(u) / width, 0, 1)) ** 2) * (1 - 0.35 * tt)
    k = np.maximum(np.abs(u) - width, 0)
    ear = np.sqrt(k**2 + (np.maximum(np.maximum(t - 1, -0.12 - t), 0) * L) ** 2 + np.maximum(np.abs(w + cup) - 0.0, 0) ** 2) - (0.0030 - 0.0012 * tt)
    ear = ear * 0.8
    d = smin(d, ear, 0.009 * (1 - smooth(0.05, 0.35, t)) + 0.0008)
    d = smin(d, limb(a - 0.012 * ax - 0.006 * face, a + 0.020 * ax - 0.013 * face, 0.019, 0.011)(m), 0.010)
    # tail, carried high and over
    way = TAIL
    for i in range(4):
        d = smin(d, limb(way[i], way[i + 1], 0.0115 - 0.0018 * i, 0.0115 - 0.0018 * (i + 1))(p), 0.010 if i == 0 else 0.004)
    return d


def sculpt(h=0.0011):
    lo, hi = V(-0.115, -0.006, -0.19), V(0.115, 0.42, 0.236)
    n = np.ceil((hi - lo) / h).astype(int)
    axes = [lo[i] + h * np.arange(n[i]) for i in range(3)]
    B = 14  # only blocks the surface can pass through are worked out point by point
    out = np.full(n, 0.02, np.float32)
    both = lambda p: np.where(p[..., 0] >= 0, shape(p, 1), shape(p, -1))
    corner = np.stack(np.meshgrid(*[np.arange(0, k, B) for k in n], indexing="ij"), -1).reshape(-1, 3)
    d = both(lo + h * (corner + B / 2))
    out_sign = np.sign(d)
    near = np.abs(d) < h * B * 0.87 * 1.7 + 0.004
    for (i, j, k), hit, sg in zip(corner, near, out_sign):
        part = out[i : i + B, j : j + B, k : k + B]
        if not hit:
            part[...] = 0.02 * sg
            continue
        X, Y, Z = np.meshgrid(axes[0][i : i + B], axes[1][j : j + B], axes[2][k : k + B], indexing="ij")
        part[...] = both(np.stack([X, Y, Z], -1))
    v, f, _, _ = marching_cubes(out, 0, spacing=(h, h, h))
    v = v + lo
    o = make("body", v, f[:, ::-1].tolist())
    n = normals(o)
    if ((points(o) - points(o).mean(0)) * n).sum() < 0:
        o.data.flip_normals()
    set_points(o, relax(points(o), edges(o), 2))
    return o


COAT = 5400  # triangles
FUR = (
    strands("#7a3f1c", "#a05b28", "#bd783a", 31, root=0.6, sheen=0.5, coarse=0.7, edge=0.85),  # red fawn
    strands("#34211a", "#4c2f20", "#644430", 32, root=0.6, sheen=0.35, coarse=0.7, edge=0.85),  # sable hackles
    strands("#b39468", "#cfb286", "#e2cda2", 33, root=0.65, sheen=0.5, coarse=0.7, edge=0.85),  # cream
    strands("#6d665c", "#aaa294", "#ddd6c6", 34, root=0.6, sheen=0.7, coarse=0.7, edge=0.85),  # the grey of age
    strands("#241a13", "#5a4632", "#8d7354", 35, root=0.9, coarse=0.5),  # cord
)


def fawn(q, n):
    """The coat's colour without its hairs."""
    x, y, z = q.T
    ax = np.abs(x)
    wob = 0.010 * (fbm(q * 60, 3) - 0.5)
    c = np.tile(rgb("#b06a30"), (len(q), 1))
    c = blend(c, rgb("#87491f"), 0.6 * smooth(0.1, 0.8, n[:, 1]) * (z < 0.09))
    ridge = smooth(0.020, 0.008, ax + wob) * smooth(0.2, 0.7, n[:, 1]) * (z < 0.115)
    c = blend(c, rgb("#38231a"), 0.85 * ridge)
    c = blend(c, rgb("#e6cb9c"), 0.95 * smooth(0.03, -0.35, n[:, 1] - 0.9 * smooth(0.06, 0.11, z) * (y < 0.235) * 1 + 2 * wob) * (y > 0.085) * (y < 0.25))
    c = blend(c, rgb("#e6cb9c"), 0.9 * smooth(0.070, 0.045, y + wob))  # stockings
    head = smooth(0.245, 0.262, y - 0.25 * (z - 0.13)) * (z > 0.07) * (y > 0.24)
    face = blend(np.tile(rgb("#b8702f"), (len(q), 1)), rgb("#8a4a20"), 0.6 * smooth(0.318, 0.335, y))
    mask = np.maximum(gauss(np.hypot((ax - 0.0215) / 1.3, y - 0.2885), 0.0145), 0.8 * smooth(0.012, 0.004, ax) * smooth(0.288, 0.30, y) * smooth(0.135, 0.15, z)) * (z > 0.11)
    face = blend(face, rgb("#4a2a18"), 0.62 * mask)
    face = blend(face, rgb("#e2c391"), 0.9 * gauss(np.hypot(ax - 0.0165, (y - 0.3085) * 1.2), 0.0058) * (z > 0.12))  # brow spots
    grey = smooth(0.168, 0.186, z + wob) * (y < 0.285)
    grey = np.maximum(grey, 0.9 * smooth(0.270, 0.260, y + wob) * (z > 0.145))
    face = blend(face, rgb("#c9c0ae"), 0.92 * grey)
    c = blend(c, face, head)
    ear = smooth(0.312, 0.350, y) * smooth(0.024, 0.034, ax) * (z > 0.05)
    c = blend(c, rgb("#5d3219"), 0.75 * ear)
    inside = smooth(0.309, 0.324, y) * smooth(0.030, 0.036, ax) * (z > 0.05) * smooth(0.15, 0.5, n[:, 2])
    c = blend(c, rgb("#c98468"), 0.85 * inside)
    c = blend(c, rgb("#5a2a22"), 0.75 * inside * np.maximum(gauss(ax - 0.045 - 0.35 * (y - 0.33), 0.009), smooth(0.350, 0.318, y)))
    c = blend(c, rgb("#dba283"), 0.5 * inside * smooth(0.055, 0.066, ax - 0.2 * (y - 0.36)))
    tail = smooth(-0.128, -0.145, z) * (y > 0.21)
    return blend(c, rgb("#7c451f"), 0.6 * tail)


def paint_coat(o, locks):
    q, n = points(o), normals(o)
    x, y, z = q.T
    ax = np.abs(x)
    skin = np.maximum(gauss(np.linalg.norm(np.stack([ax, y, z], 1) - EYE_AT, axis=1) - EYE_R, 0.0022), smooth(0.203, 0.2055, z) * (y > 0.250))
    paw = smooth(0.018, 0.008, y)
    ear_in = smooth(0.309, 0.324, y) * smooth(0.030, 0.036, ax) * smooth(0.15, 0.5, n[:, 2])
    legs = smooth(0.12, 0.09, y)
    # hairs lie back along the body, down the legs, up the ears
    s = 1 - legs
    along = np.stack([q[:, 0] * 330, q[:, 1] * (330 * s + 70 * legs), q[:, 2] * (80 * s + 330 * legs)], 1)
    head = (y > 0.25) * (z > 0.08)
    along[head > 0] = (q * V(330, 130, 130))[head > 0]
    hair = 0.6 * noise(along, 41) + 0.4 * noise(along * 2.1, 42)
    clump = fbm(along * 0.33, 43, 3)
    cover = np.clip(1 - 1.2 * skin - 0.75 * paw - 0.85 * ear_in - 0.4 * head, 0, 1)
    cover = np.where(locks[0], 0, cover)
    q2 = q + n * (cover * (0.0026 * (clump - 0.5) + 0.0011 * (hair - 0.5)))[:, None]
    set_points(o, q2)
    cav, wide = cavity(o, 4), cavity(o, 20)
    c = fawn(q, n)
    c = blend(c, c * 0.45, np.clip(cover * (0.75 * smooth(0.5, 0.25, hair) + 0.6 * smooth(0.48, 0.3, clump)), 0, 0.85))
    c = blend(c, np.clip(c * 1.6 + 0.02, 0, 1), cover * 0.55 * smooth(0.55, 0.8, hair))
    c = blend(c, c * 0.3, np.clip(cav * 700 + wide * 90, 0, 0.7))
    on, T, U, who, tone, lines = locks
    base = np.stack([rgb("#a9622b"), rgb("#4a2d20"), rgb("#d9bd90")])[tone.astype(int)]
    lock = blend(base * 0.62, base * 1.12, smooth(0.0, 0.75, T))
    lock = blend(lock, base * 0.45, 0.7 * smooth(0.46, 0.28, lines))
    lock = blend(lock, np.clip(base * 1.45, 0, 1), 0.5 * smooth(0.55, 0.75, lines) * smooth(0.2, 0.7, T))
    lock = blend(lock, base * 0.35, 0.75 * smooth(0.80, 1.0, np.abs(U)))
    lock = lock * (0.88 + 0.24 * noise(who[:, None] * np.array([[3.1, 1.7, 0.9]]), 73))[:, None]
    c = blend(c, blend(lock, c * 0.3, np.clip(cav * 500 + wide * 40, 0, 0.6)), on * 1.0)
    # bare parts: nose, lids, lips, nails
    c = blend(c, rgb("#120d0c"), smooth(0.2045, 0.2060, z) * (y > 0.2700))
    m = q * V(1, 1, 1)
    m[:, 0] = ax
    r = np.linalg.norm(m - EYE_AT, axis=1) - EYE_R
    c = blend(c, rgb("#0e0908"), smooth(0.0032, 0.0014, r) * (z > EYE_AT[2] - 0.002))
    lip, run = mouth_line(z), np.clip((z - MOUTH[0]) / (0.205 - MOUTH[0]), 0, 1)
    gape = 0.0006 + 0.0040 * run**1.2
    front = smooth(0.156, 0.163, z) * (y > 0.245)
    c = blend(c, rgb("#1a0f0d"), 0.95 * front * np.maximum(gauss(y - lip, 0.0012), gauss(y - lip + gape, 0.0010)))
    c = blend(c, rgb("#3a1512"), front * (y < lip - 0.0002) * (y > lip - gape + 0.0002))
    near_ = lambda a, b, ra, rb: limb(a, b, ra, rb)(m)
    tooth = np.minimum(near_((0.0066, 0.2690, 0.1985), (0.0076, 0.2570, 0.2005), 0.0023, 0.0005), near_((0.0040, 0.2570, 0.1950), (0.0046, 0.2655, 0.1985), 0.0017, 0.0004))
    upper_ = (y < lip + 0.0004) | (ax < 0.0056) & (y > lip - gape - 0.0004)
    c = blend(c, rgb("#efe4c6"), smooth(0.0007, 0.0003, tooth) * upper_ * (z > 0.19))
    nail = (y < 0.0072) * (((z > 0.0905) & (z < 0.13) & (x > 0)) | ((z > 0.1125) & (x < 0)) | ((z > -0.0835) & (z < -0.05) & (x > 0)) | ((z > -0.1055) & (z < -0.08) & (x < 0)))
    c = blend(c, rgb("#1d1512"), 0.9 * nail)
    # a scar across the brow, old and pale
    s = np.abs((x - 0.030) + 0.55 * (y - 0.305)) + 0.0015 * (noise(q * 300, 8) - 0.5)
    c = blend(c, rgb("#d9a58c"), 0.85 * smooth(0.0019, 0.0008, s) * (np.abs(y - 0.306) < 0.020) * (z > 0.12) * (r > 0.0042))
    paint(o, c)


def ruff(o, rng):
    """Sculpts the long coat into the body: big soft locks, each lying over the one below it.

    Returns, for each point, (is there a lock, how far along it, how far across it, which, its tone)."""
    sc, q = Scalp(o), points(o)
    near = cKDTree(q)
    path_only = lambda path, up, width, thick: np.array(path)
    locks = []

    def lock(at, flow, L, w, h, tone):
        flow = np.array(flow, float)
        L, w = L * rng.uniform(0.85, 1.2), w * rng.uniform(0.85, 1.2)
        locks.append((comb(sc, at, lambda q, n, t: flow, L, lambda t: 0, 1, 1, steps=8, gap=0.0, curl=rng.normal(0, 0.16), shape=path_only, cling=1.0), w, h, tone))

    # from the bottom row up, so that each row covers the roots of the last
    for y in (0.150, 0.166, 0.182):
        for a in np.linspace(-1, 1, 5):
            lock(V((a + rng.normal(0, 0.1)) * 0.030, y, 0.13), (a * 0.25, -1, 0.0), 0.036, 0.0108, 0.0056, 2)
    for row, (y, z, num, L) in enumerate(((0.192, 0.080, 15, 0.040), (0.210, 0.092, 15, 0.040), (0.228, 0.102, 14, 0.036), (0.245, 0.110, 13, 0.030))):
        for i in range(num):
            a = 2 * np.pi * (i + 0.5 * (row % 2) + rng.uniform(-0.15, 0.15)) / num
            f = np.cos(a)
            lock(V(0, y, z) + V(np.sin(a), -0.45 * f, f) * 0.045, (np.sin(a) * 0.3, -1.0 if f > -0.3 else -0.5, 0.2 * f - 0.6 * (f < 0)), L, 0.0110, 0.0054, 2 if f > 0.3 else 0 if f > -0.7 else 1)
    for s_ in (1, -1):  # cheeks and breeches
        for i, (y, z) in enumerate(((0.268, 0.118), (0.281, 0.112), (0.270, 0.132), (0.284, 0.126))):
            lock(V(s_ * 0.045, y, z), (s_ * 0.3, -0.7, -0.8), 0.022, 0.0068, 0.0030, 0)
        for i in range(7):
            lock(V(s_ * (0.030 + 0.012 * (i % 2)), 0.115 + 0.011 * i, -0.14), (0, -1, -0.15), 0.030, 0.0085, 0.0034, 2 if i % 3 else 0)
    n = normals(o)
    on, T, U, who, tone, rise = (np.zeros(len(q)) for _ in range(6))
    for k, (path, w, h, kind) in enumerate(locks):
        fine = np.stack([np.interp(np.linspace(0, 8, 33), range(9), path[:, i]) for i in range(3)], 1)
        ids = np.unique(np.concatenate(near.query_ball_point(fine, w * 1.3)))
        d, seg = cKDTree(fine).query(q[ids])
        t = seg / 32
        tan = np.gradient(fine, axis=0)[seg]
        tan /= np.linalg.norm(tan, axis=1)[:, None]
        across = np.cross(tan, n[ids])
        u = ((q[ids] - fine[seg]) * across).sum(1)
        t = t + np.where(seg == 32, ((q[ids] - fine[-1]) * tan).sum(1) / (np.linalg.norm(np.diff(fine, axis=0), axis=1).sum()), 0)
        wide = w * np.minimum(1, 0.6 + 1.6 * t) * np.sqrt(np.clip(1.02 - t, 0, 1)) * (1 + 0.25 * (1 - t)) + 1e-5
        v = u / wide
        up = h * (0.15 + 0.85 * smooth(0.0, 0.7, t)) * np.sqrt(np.clip(1 - v**2, 0, 1))
        win = (np.abs(v) < 1) & (t < 1.02) & (t >= 0) & (up > 0.0002) & ((t > 0.22) | (on[ids] == 0))
        g = ids[win]
        on[g], T[g], U[g], who[g], tone[g], rise[g] = 1, t[win], v[win], k, kind, up[win]
    # combed: a few deep partings along each lock
    lines = noise(np.stack([U * 2.6, T * 1.3, who * 3.7], 1), 71)
    rise += on * (0.0016 * (lines - 0.5) + 0.0005 * (noise(np.stack([U * 7, T * 2, who * 3.7], 1), 72) - 0.5))
    set_points(o, q + n * rise[:, None])
    set_points(o, relax(points(o), edges(o), 1))
    return on > 0, T, U, who, tone, lines


def tufts(o, rng):
    """Loose locks, only where the coat should break the outline: ruff, hackles, breeches, tail."""
    sc = Scalp(o)
    T, tone = [], []

    def grow(at, flow, L, lift, w, k, steps=3, th=0.0018, droop=0.0):
        flow = np.array(flow, float)
        T.append(comb(sc, at, lambda q, n, t: flow + n * lift * (1.2 - t), L * rng.uniform(0.8, 1.25), lambda t: L * lift * 0.55 * np.sin(np.pi * 0.5 * min(1, t * 1.3)), w * rng.uniform(0.8, 1.2), th, steps=steps, gap=-0.0014, droop=droop, curl=rng.normal(0, 0.15), tip=0.08, shape=lite))
        tone.append(k)

    for y, z, num, L in ((0.192, 0.080, 11, 0.042),):
        for i in range(num):
            a = np.radians(50 + 260 * (i + rng.uniform(-0.2, 0.2)) / (num - 1))
            f = np.cos(a)
            grow(V(0, y, z) + V(np.sin(a), -0.45 * f, f) * 0.05, (np.sin(a) * 0.35, -1.0 if f > -0.3 else -0.5, -0.6), L, 0.16, 0.0088, 0 if f > -0.75 else 1)
    for s in (1, -1):
        for i in range(5):  # cheeks
            grow(V(s * 0.045, 0.262 + 0.007 * i, 0.108 + 0.004 * (i % 3)), (s * 0.5, -0.6, -0.8), 0.024, 0.34, 0.0062, 0)
        for i in range(5):  # feathering behind the forelegs
            grow(V(s * 0.041, 0.128 - 0.013 * i, 0.030), (s * 0.05, -1, -0.6), 0.022 - 0.001 * i, 0.3, 0.0056, 2 if i > 1 else 0)
        for i in range(5):  # breeches
            grow(V(s * (0.028 + 0.010 * (i % 2)), 0.178 - 0.012 * i, -0.145), (s * 0.08, -1, -0.45), 0.034 - 0.001 * i, 0.22, 0.0080, 0)
        for i in range(5):  # belly
            grow(V(s * 0.018, 0.128, 0.045 - 0.022 * i), (s * 0.05, -1, -0.6), 0.022, 0.28, 0.0075, 2)
    for i in range(5):  # hackles, up, only where the ruff ends: further back they catch the sun as pale flecks
        t = 0.10 + 0.30 * i / 4
        grow(V(0.004 * (-1) ** i, 0.262 - 0.05 * min(1, 4 * t), 0.092 - 0.185 * t), (0.10 * (-1) ** i, 0.55 - 0.3 * t, -1), 0.034 - 0.010 * t, 0.45 - 0.2 * t, 0.0085, 1)
    way = np.array(TAIL)
    for i in range(38):  # the tail: a sickle, not a brush
        t = i / 37 * 3.98
        j = int(t)
        c, d = way[j] + (way[j + 1] - way[j]) * (t - j), way[j + 1] - way[j]
        d /= np.linalg.norm(d)
        a = i * 2.4
        out = V(np.sin(a), 0, 0) + np.cross(d, V(1, 0, 0)) * np.cos(a)
        grow(c + out * 0.012, d * 1.0 + out * 0.10 + V(0, -0.15, 0), 0.040, 0.16, 0.0088, 0 if i < 30 else 2, droop=0.1)
    return T, tone


if __name__ == "__main__":
    folder = sys.argv[1]
    reset()
    rng = np.random.default_rng(11)
    o = sculpt(float(os.environ.get("GRAIN", 0.0011)))  # 0.0018 is quick
    print("dense", len(o.data.polygons))
    locks = ruff(o, rng)
    T, tone = tufts(o, rng)
    # a cord with a river stone: a gift, not a collar
    sc = Scalp(o)
    a = np.linspace(0, 2 * np.pi, 25)
    ring = [V(0, 0.224 - 0.016 * np.cos(k), 0.100 + 0.004 * np.cos(k)) + V(np.sin(k), -0.4 * np.cos(k), np.cos(k)) * 0.06 for k in a]
    ring = [sc.on(v)[0] + sc.on(v)[1] * 0.0050 for v in ring]
    T.append(rope(ring, 0.0022, 4))
    tone.append(4)
    hair = strip_object("fur-low", T, lambda i: tone[i], len(FUR))
    front = ring[0]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=1)
    stone = bpy.context.object
    q = points(stone)
    set_points(stone, q * V(0.0088, 0.0112, 0.0040) + front + V(0, -0.012, 0.006))
    c = blend(np.tile(rgb("#5f7f86"), (len(q), 1)), rgb("#2e4046"), 0.6 * smooth(0.4, 0.7, fbm(q * 3, 5)))
    r, th = np.hypot(q[:, 0], q[:, 1]), np.arctan2(q[:, 1], q[:, 0])
    c = blend(c, rgb("#ffc163"), smooth(0.2, 0.6, np.cos(r * 13 - th)) * (q[:, 2] > 0) * (r < 0.75))
    paint(stone, c)
    stone.data.shade_smooth()
    paint_coat(o, locks)
    balls, glints = [], []
    for s in (1, -1):
        at = EYE_AT * V(s, 1, 1)
        gaze = V(s * 0.16, -0.02, 1)
        b = eyeball("eye", at, EYE_R, gaze=gaze, iris="#b9701c", white="#2a1a12", iris_size=0.92, rim="#1a100c")
        balls.append(b)
        glints.append((at + gaze / np.linalg.norm(gaze) * EYE_R * 0.62).tolist())
    import bake

    q = points(o)  # the head gets the most triangles, then the paws
    fine = smooth(0.225, 0.255, q[:, 1] + 0.55 * (q[:, 2] - 0.10)) * (q[:, 2] > 0.02) + 0.6 * smooth(0.03, 0.02, q[:, 1])
    low = bake.lighten(o, COAT, "coat-low", 1 - 0.72 * np.clip(fine, 0, 1))
    n = sum(1 for f in low.data.polygons if f.center[2] > 0.09 and f.center[1] > 0.25)
    print("in the head:", n)
    pairs = [(o, low), (stone, bake.lighten(stone, 90, "stone-low"))]
    pairs += [(b, bake.lighten(b, 110, f"eye{i}-low")) for i, b in enumerate(balls)]
    face = lambda c: 1.9 if c[2] > 0.135 else 1.2
    lows = [l for _, l in pairs]
    bake.bake(pairs, folder, "guardian", 1024, reach=0.004, ao=0.7, scales={"coat-low": face, "stone-low": 1.5, "eye0-low": 2, "eye1-low": 2}, extra=dict(eye=glints), strips=[hair], rows=FUR, near=0.05, relief=512)
    lows.append(hair)
    for x in list(bpy.context.scene.objects):
        x.hide_render = x not in lows
    bake.show(lows, folder, "guardian")
    turnaround(os.path.join(folder, "guardian.png"), [0, 0.20, 0.01], 1.15, yaws=(0, 40, 90, 180), size=(560, 620), samples=12)
    turnaround(os.path.join(folder, "guardian-face.png"), [0, 0.30, 0.14], 0.55, yaws=(0, 40, 90), size=(620, 620), samples=12, pitch=8)
