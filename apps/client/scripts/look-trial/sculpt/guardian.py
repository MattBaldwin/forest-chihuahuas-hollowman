"""A Forest Chihuahua (#326): an old, fierce guardian, an apple-head 23 cm at the shoulder. Not a pet.

  python guardian.py <out folder>   (needs scikit-image)"""
import sys

from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

from people import *
from strips import lite, rope, strands, strip_object

EYE_AT, EYE_R = np.array([0.0245, 0.2915, 0.1610]), 0.0150
GAZE = lambda s: np.array([s * 0.16, 0.0, 1.0]) / np.hypot(0.16, 1.0)
V = lambda *a: np.array(a, float)
MOUTH = (0.1725, 0.2668)  # its corner

TAIL = [(0, 0.196, -0.128), (0.001, 0.226, -0.158), (0.006, 0.268, -0.172), (0.014, 0.306, -0.158), (0.021, 0.326, -0.126)]


def curve(way, n):
    """`n` points on a smooth line through `way`."""
    from scipy.interpolate import CubicSpline

    return CubicSpline(np.arange(len(way)), np.array(way))(np.linspace(0, len(way) - 1, n))


# A sickle: a little fuller past the middle where the hair is longest, then one long soft taper
SICKLE = curve(TAIL, 25)
THICK = np.interp(np.linspace(0, 1, 25), (0, 0.12, 0.40, 0.62, 0.85, 1), (0.0130, 0.0108, 0.0122, 0.0138, 0.0112, 0.0070))

# The trunk, from the breastbone to the seat: (z, back, belly, half as wide). Withers, a dip behind
# them, a slight arch over the loin, a croup that falls away round; a deep chest, then a tuck.
TRUNK = [
    (0.136, 0.180, 0.166, 0.006), (0.126, 0.200, 0.145, 0.022), (0.106, 0.219, 0.126, 0.036), (0.078, 0.2275, 0.114, 0.0430),
    (0.048, 0.2250, 0.110, 0.0465), (0.016, 0.2175, 0.114, 0.0460), (-0.016, 0.2155, 0.127, 0.0415), (-0.046, 0.2185, 0.143, 0.0355),
    (-0.074, 0.2195, 0.149, 0.0355), (-0.100, 0.2145, 0.146, 0.0365), (-0.120, 0.2050, 0.142, 0.0340), (-0.134, 0.1920, 0.146, 0.0270), (-0.143, 0.1760, 0.156, 0.0110),
]

# Each leg is one smooth line, thick to thin: (out, up, along, radius)
FORE = [(0.032, 0.176, 0.076, 0.0235), (0.038, 0.146, 0.060, 0.0205), (0.0405, 0.116, 0.049, 0.0140), (0.0405, 0.088, 0.0495, 0.0104), (0.0400, 0.064, 0.0515, 0.0087), (0.0400, 0.045, 0.0530, 0.0096), (0.0405, 0.029, 0.0610, 0.0080), (0.0410, 0.012, 0.0690, 0.0080)]
HIND = [(0.030, 0.170, -0.098, 0.0300), (0.036, 0.142, -0.088, 0.0275), (0.0405, 0.116, -0.087, 0.0212), (0.0422, 0.092, -0.102, 0.0142), (0.0430, 0.071, -0.121, 0.0092), (0.0435, 0.057, -0.1320, 0.0084), (0.0438, 0.036, -0.1245, 0.0074), (0.0440, 0.013, -0.1150, 0.0076)]


def pace(way, step):
    """The same leg with its foot set `step` further on: the hip stays, the ground end moves."""
    q = np.array(way, float)
    q[:, 2] += step * smooth(0.150, 0.030, q[:, 1])
    return curve(q, 22)


STEP = {1: (0.004, 0.0), -1: (0.026, -0.022)}  # weight on the near fore, the other a step ahead


# Hair is modelled only where it breaks the outline: (root, tip, thickness), for the left side
TUFTS = [
    (V(0.026, 0.226, 0.098), V(0.042, 0.196, 0.098), 0.0105),  # the ruff, at the sides of the neck
    (V(0.031, 0.274, 0.126), V(0.0440, 0.2510, 0.110), 0.0150),  # cheek fluff: it breaks the line from skull to neck
    (V(0.034, 0.298, 0.106), V(0.0400, 0.2830, 0.096), 0.0110),  # behind the root of the ear
    (V(0.007, 0.196, 0.118), V(0.0060, 0.1620, 0.134), 0.0120),  # the breast
    (V(0.034, 0.168, -0.116), V(0.0360, 0.1330, -0.137), 0.0125),  # the backs of the thighs
    (V(0.021, 0.176, -0.126), V(0.0230, 0.1500, -0.143), 0.0110),
]

def mouth_line(z):
    """The edge of the upper lip: it turns up at the corner."""
    return 0.2628 + 0.0040 * smooth(0.184, 0.171, z) - 0.0008 * gauss(z - 0.198, 0.005)


def lid_at(dx, dy):
    """1 on the edge of the lids: a round eye, its arc highest over the inner half, its outer corner a little low."""
    dy = dy + 0.05 * dx
    high = np.where(dy > 0, 0.0110 - 0.10 * np.clip(dx, -0.006, 0.010), 0.0097)
    return np.hypot(dx / 0.0119, dy / high)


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


def tapered(q):
    """One smooth line of changing thickness: rows of a point and a radius."""

    def f(p):
        d = np.full(p.shape[:-1], 1e3)
        for a, b in zip(q[:-1], q[1:]):
            d = np.minimum(d, limb(a[:3], b[:3], a[3], b[3])(p))
        return d

    return f


def trunk(p):
    from scipy.interpolate import PchipInterpolator, CubicSpline

    t = np.array(TRUNK)[::-1]
    fit = [CubicSpline(t[:, 0], t[:, k]) if k < 3 else PchipInterpolator(t[:, 0], t[:, k]) for k in (1, 2, 3)]
    z = np.clip(p[..., 2], t[0, 0], t[-1, 0])
    top, low, wide = (f(z) for f in fit)
    y = (p[..., 1] - (top + low) / 2) / ((top - low) / 2)
    x = p[..., 0] / (wide * (1 - 0.10 * y))  # ribs are fullest below the middle, the back is narrower
    r = np.stack([(top - low) / 2, wide], -1)
    k0 = np.hypot(x, y)
    k1 = np.hypot(x / r[..., 1], y / r[..., 0])
    d = k0 * (k0 - 1) / np.maximum(k1, 1e-9)
    d = np.maximum(d, -np.minimum(r[..., 0], r[..., 1]))
    return np.where(p[..., 2] == z, d, np.hypot(np.maximum(d, 0), p[..., 2] - z))


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def nose(p):
    """Wide and round on top, narrow where it meets the lip."""
    return smin(ball(V(0, 0.2792, 0.2095), V(0.0072, 0.0050, 0.0054))(p), ball(V(0, 0.2742, 0.2100), V(0.0030, 0.0040, 0.0040))(p), 0.003)


def ear_at(m):
    """Where a point is on the left ear: along it, across it, and in front of its middle plane."""
    a, b = V(0.0300, 0.306, 0.120), V(0.0760, 0.408, 0.108)
    L = np.linalg.norm(b - a)
    ax = (b - a) / L
    face = V(0.42, -0.10, 1.0)
    face = face - (face @ ax) * ax
    face /= np.linalg.norm(face)
    q = m - a
    t, u, w = q @ ax / L, q @ np.cross(ax, face), q @ face
    tt = np.clip(t, 0, 1)
    width = 0.0315 * np.sin(np.pi * (0.27 + 0.73 * tt)) ** 0.75 * (1 - 0.10 * tt) + 0.0005
    cup = 0.62 * width * (1 - (np.clip(np.abs(u) / width, 0, 1)) ** 2) * (1 - 0.35 * tt)
    return t, u, w, width, cup, a, ax, face, L


def shape(p, side):
    """Distance to the animal. `side` is 1 or -1: the two sides stand differently."""
    m = p * V(side, 1, 1)
    d = trunk(p) * 0.8
    d = smin(d, limb((0, 0.186, 0.084), (0, 0.262, 0.112), 0.0375, 0.0225)(p), 0.024)
    d = smin(d, limb((0, 0.212, 0.050), (0, 0.250, 0.092), 0.0110, 0.0150)(p), 0.024)  # the crest of the neck
    fz, hz = STEP[side]
    d = smin(d, tapered(pace(FORE, fz))(m), 0.014)
    d = smin(d, ball(V(0.038, 0.170, 0.070), V(0.0165, 0.034, 0.026))(m), 0.016)  # shoulder
    d = smin(d, ball(V(0.031, 0.152, -0.103), V(0.0235, 0.046, 0.038))(m), 0.018)  # thigh
    d = smin(d, tapered(pace(HIND, hz))(m), 0.014)
    for x0, z0 in ((0.041, 0.072 + fz), (0.044, -0.106 + hz)):  # paws: small, arched, four toes with nails
        paw = ball(V(x0, 0.0124, z0 - 0.002), V(0.0118, 0.0118, 0.0142))(m)
        paw = smin(paw, ball(V(x0, 0.0066, z0 - 0.0145), V(0.0078, 0.0066, 0.0066))(m), 0.0025)  # the heel
        for tx, tz in ((-0.0098, 0.0078), (-0.0036, 0.0128), (0.0036, 0.0128), (0.0098, 0.0078)):
            toe = limb((x0 + tx * 0.8, 0.0108, z0 + tz - 0.003), (x0 + tx, 0.0056, z0 + tz + 0.0048), 0.0048, 0.0043)(m)
            paw = smin(paw, toe, 0.0009)
            paw = np.minimum(paw, limb((x0 + tx * 1.03, 0.0062, z0 + tz + 0.0075), (x0 + tx * 1.08, 0.0022, z0 + tz + 0.0118), 0.0017, 0.0007)(m))
        d = smin(d, paw, 0.005)
    # head: a round dome, a clear stop, a fine tapering snout, cheeks that carry a bite
    h = ball(V(0, 0.301, 0.126), V(0.0480, 0.0440, 0.0465))(p)
    h = smin(h, ball(V(0.0255, 0.2755, 0.140), V(0.0205, 0.0195, 0.0240))(m), 0.014)
    h = smin(h, limb((0, 0.2765, 0.156), (0, 0.2738, 0.2030), 0.0168, 0.0078)(p), 0.006)
    h = smin(h, ball(V(0.0056, 0.2692, 0.1950), V(0.0058, 0.0060, 0.0125))(m), 0.005)  # the lip over the fang
    h = smin(h, ball(V(0, 0.2680, 0.2015), V(0.0060, 0.0052, 0.0056))(p), 0.005)  # the lips meet under the nose
    # the brow is highest over the inner corner: lower there and it scowls
    h = smin(h, limb((0.0135, 0.3135, 0.1650), (0.0350, 0.3085, 0.1520), 0.0050, 0.0032)(m), 0.012)
    # the mouth: the lip lies over a narrow jaw
    y, z = p[..., 1], p[..., 2]
    upper = mouth_line(z)
    jaw = limb((0, 0.2608, 0.150), (0, 0.2630, 0.1885), 0.0122, 0.0070)(p * V(0.86, 1, 1))
    h = np.maximum(h, np.where(z > MOUTH[0], upper - y, -1))  # nothing of the snout below its lip
    h = smin(h, jaw, 0.0016)  # solid behind the lip: a slit there bakes as dark flecks on the chin
    e = EYE_AT
    r = np.linalg.norm(m - e, axis=-1)
    h = smin(h, r - EYE_R - 0.0028, 0.008)
    dx = m[..., 0] - e[0]
    lids = (lid_at(dx, m[..., 1] - e[1]) - 1) * 0.0100
    open_ = np.maximum(lids, e[2] - 0.002 - m[..., 2])
    h = np.maximum(h, -np.maximum(open_, r - EYE_R - 0.012))
    h = np.maximum(h, -(r - EYE_R - 0.0001))
    # nose: small, wet, set on the end of the snout
    n = np.maximum(nose(p), -ball(V(0.0038, 0.2778, 0.2140), V(0.0017, 0.0014, 0.0034))(m))
    h = smin(h, n, 0.0018)
    d = smin(d, h, 0.016)
    # ears: deep cups that rise out of the skull, swung forward
    t, u, w, width, cup, a, ax, face, L = ear_at(m)
    tt = np.clip(t, 0, 1)
    k = np.maximum(np.abs(u) - width, 0)
    ear = np.sqrt(k**2 + (np.maximum(np.maximum(t - 1, -0.12 - t), 0) * L) ** 2 + np.maximum(np.abs(w + cup) - 0.0, 0) ** 2) - (0.0036 - 0.0010 * tt)
    ear = ear * 0.8
    d = smin(d, ear, 0.017 * (1 - smooth(0.02, 0.42, t)) + 0.0008)
    d = smin(d, limb(a - 0.012 * ax - 0.006 * face, a + 0.020 * ax - 0.013 * face, 0.019, 0.012)(m), 0.016)
    # tail, carried high and over
    t = tapered(np.column_stack([SICKLE, THICK]))(p)
    d = smin(d, t, 0.014)
    for a, b, w in TUFTS:
        d = smin(d, limb(a, b, w, 0.0062)(m), 0.022)
    return d


def sculpt(h=0.0011):
    lo, hi = V(-0.115, -0.006, -0.23), V(0.115, 0.42, 0.236)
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


COAT = 7150  # triangles
HALF = 16000  # after the first thinning
FUR = (
    strands("#7a3f1c", "#a05b28", "#bd783a", 31, root=0.6, sheen=0.5, coarse=0.7, edge=0.85),  # red fawn
    strands("#34211a", "#4c2f20", "#644430", 32, root=0.6, sheen=0.35, coarse=0.7, edge=0.85),  # sable hackles
    strands("#b39468", "#cfb286", "#e2cda2", 33, root=0.65, sheen=0.5, coarse=0.7, edge=0.85),  # cream
    strands("#6d665c", "#aaa294", "#ddd6c6", 34, root=0.6, sheen=0.7, coarse=0.7, edge=0.85),  # the grey of age
    strands("#241a13", "#5a4632", "#8d7354", 35, root=0.9, coarse=0.5),  # cord
)


def ragged(q, size, seed):
    """-1 to 1 in tongues of hair: what breaks up the edge between two colours."""
    return 2 * fbm(q / np.array(size), seed, 3) - 1


def coat(q, n):
    """Its colours, in a few large areas that run into each other along the hair. No hairs yet."""
    x, y, z = q.T
    ax = np.abs(x)
    body, legs = ragged(q, (0.010, 0.010, 0.034), 51), ragged(q, (0.007, 0.030, 0.007), 52)
    wide = ragged(q, (0.030, 0.026, 0.060), 53)
    red, cream, sable = rgb("#a4562a"), rgb("#e9d3aa"), rgb("#5a2d14")
    c = np.tile(red, (len(q), 1))
    c = blend(c, rgb("#c27a42"), 0.7 * smooth(0.185, 0.135, y + 0.012 * body) * (z < 0.09))  # flanks and thighs are lighter
    c = blend(c, rgb("#8a4522"), 0.6 * smooth(0.10, 0.05, y + 0.012 * legs) * (z < 0.12))
    # old sable along the back: strongest on the spine, broken up well before it ends
    back = smooth(0.160, 0.218, y + 0.010 * wide + 0.012 * body + 0.10 * np.minimum(z + 0.02, 0)) * smooth(0.108, 0.070, z + 0.010 * body)
    c = blend(c, sable, 0.92 * back * (z > -0.150))
    nape = gauss(ax, 0.0230 + 0.007 * legs) * smooth(0.200, 0.220, y) * smooth(0.352, 0.338, y) * smooth(0.134, 0.108, z + 0.006 * legs)
    c = blend(c, sable, 0.88 * nape)
    front = smooth(0.070, 0.104, z + 0.022 * legs * smooth(0.25, 0.21, y) + 0.012 * wide - 0.45 * np.maximum(ax - 0.020, 0) - 0.40 * np.maximum(y - 0.205, 0)) * (y > 0.10)
    belly = smooth(-0.30, -0.80, n[:, 1] + 0.35 * body) * (y > 0.10) * (y < 0.2) * smooth(-0.092, -0.066, z + 0.012 * body)
    # the seat: a cream patch under the tail, its edge in tongues of hair
    seat = np.interp(y, (0.098, 0.128, 0.150, 0.186), (0.016, 0.031, 0.027, 0.006))  # a drop, its point under the tail
    breech = smooth(-0.108, -0.138, z + 0.020 * legs) * smooth(0.088, 0.138, y + 0.034 * legs) * smooth(0.192, 0.170, y + 0.008 * legs) * smooth(0.009, -0.009, ax - seat + 0.012 * legs)
    c = blend(c, rgb("#e6c794"), 0.82 * breech)
    c = blend(c, cream, 0.95 * np.maximum(front, belly))
    sock = 0.036 + 0.010 * np.sign(x) * np.where(z > 0, 1, -0.7) + 0.006 * (z < 0)  # no two socks as high
    c = blend(c, rgb("#e6d0a6"), 0.9 * smooth(sock + 0.007, sock - 0.004, y + 0.013 * legs))
    c = blend(c, rgb("#b8743f"), 0.40 * gauss(np.hypot((y - 0.243) / 0.9, z - 0.150), 0.014) * smooth(0.030, 0.015, ax))  # warm shade under the chin
    head = smooth(0.246, 0.266, y - 0.25 * (z - 0.13) + 0.012 * legs) * (z > 0.07) * (y > 0.23)
    face = blend(np.tile(rgb("#b9682f"), (len(q), 1)), rgb("#8a4522"), 0.7 * smooth(0.308, 0.336, y + 0.008 * body))
    blaze = smooth(0.0085, 0.0030, ax + 0.0020 * legs) * smooth(0.284, 0.292, y) * smooth(0.336, 0.316, y + 0.006 * legs) * (z > 0.13)
    face = blend(face, rgb("#e6cda2"), 0.8 * blaze)
    # light fur about the eyes, widest above the inner corner: the face is found by it from across a camp
    about = np.hypot((ax - 0.0225) / 1.15, (y - 0.2925) / 1.05) + 0.0022 * legs
    spot = np.hypot((ax - 0.0195) / 1.25, (y - 0.3080) / 0.85) + 0.0030 * legs  # two pale brows
    face = blend(face, rgb("#dda86a"), 0.85 * smooth(0.0290, 0.0165, about) * (z > 0.115))
    face = blend(face, rgb("#f3e0ba"), 0.92 * np.maximum(smooth(0.0118, 0.0060, spot), smooth(0.0195, 0.0160, about)) * (z > 0.120))
    pale = smooth(0.118, 0.136, z) * smooth(0.279, 0.260, y + 0.010 * legs + 0.25 * np.maximum(ax - 0.026, 0) - 0.14 * np.maximum(z - 0.160, 0))
    face = blend(face, rgb("#ecd8b2"), 0.92 * pale)
    face = blend(face, rgb("#e4dcc8"), 0.85 * smooth(0.168, 0.186, z + 0.006 * body) * (y < 0.287))
    c = blend(c, face, head)
    c = blend(c, rgb("#43230f"), 0.92 * nape * head)  # the crown, down the nape and into the saddle
    c = blend(c, rgb("#cf9355"), 0.6 * smooth(0.034, 0.006, np.linalg.norm((np.stack([ax, y, z], 1) - V(0.046, 0.290, 0.092)) / V(1, 1, 1), axis=1) + 0.010 * legs) * (z < 0.112))  # a little paler behind the ears: a clear pale spot there is a false eye
    ear = smooth(0.298, 0.376, y + 0.010 * legs) * smooth(0.020, 0.036, ax) * (z > 0.05)
    c = blend(c, rgb("#552a16"), 0.9 * ear)
    c = blend(c, rgb("#6b371c"), 0.35 * smooth(0.306, 0.316, y) * smooth(0.346, 0.324, y) * gauss(ax - 0.034 - 0.42 * (y - 0.31), 0.0065) * smooth(0.0, -0.4, n[:, 2]))  # a soft fold at its root
    off = smooth(1.06, 1.16, np.linalg.norm((q - V(0, 0.301, 0.126)) / V(0.0480, 0.0440, 0.0465), axis=1))  # clear of the skull
    t, u, w, width, cup, *_ = ear_at(q * V(1, 1, 1) + (ax - x)[:, None] * V(1, 0, 0))
    # in front of the ear's middle plane, not by the normal: that turns round at so thin a rim
    inside = off * smooth(0.309, 0.324, y) * (z > 0.05) * smooth(0.0004, 0.0016, w + cup) * smooth(0.0002, 0.0022, width - np.abs(u) + 0.0006 * legs) * smooth(0.98, 0.90, t)
    c = blend(c, rgb("#d9988a"), 0.92 * inside)
    c = blend(c, rgb("#a8604f"), 0.55 * inside * gauss(ax - 0.045 - 0.35 * (y - 0.33), 0.008) * smooth(0.385, 0.335, y))
    wisps = ragged(q, (0.0035, 0.030, 0.0035), 54)  # long pale hairs stand in the bottom of the cup
    c = blend(c, rgb("#f0dfbc"), 0.9 * inside * smooth(0.346, 0.322, y + 0.016 * wisps))
    # the tail: the back's sable thins out along it into red, then a pale soft end
    d, near = cKDTree(SICKLE).query(q)
    at = smooth(0.026, 0.018, d) * smooth(1.0, 4.0, near + 1.2 * body) * (z < -0.10)
    tail = blend(np.tile(rgb("#8a4826"), (len(q), 1)), rgb("#c98a50"), smooth(5, 16, near + 5 * wide + 2 * body))
    tail = blend(tail, rgb("#e9d3aa"), 0.9 * smooth(16.5, 22.5, near + 3.0 * body))
    return blend(c, tail, at)


def paint_coat(o):
    q, n = points(o), normals(o)
    x, y, z = q.T
    ax = np.abs(x)
    skin = np.maximum(gauss(np.linalg.norm(np.stack([ax, y, z], 1) - EYE_AT, axis=1) - EYE_R, 0.0022), smooth(0.203, 0.2055, z) * (y > 0.250))
    paw = smooth(0.018, 0.008, y)
    ear_in = smooth(0.309, 0.324, y) * smooth(0.030, 0.036, ax) * smooth(0.15, 0.5, n[:, 2])
    # hairs lie back along the body, down the legs and the chest
    tail = (z < -0.115) & (y > 0.19)
    down = np.maximum(smooth(0.13, 0.10, y), smooth(0.055, 0.090, z) * (y < 0.27))
    down = np.maximum(down, 0.85 * smooth(-0.050, -0.085, z) * smooth(0.205, 0.165, y))  # and down the thighs
    down = np.where(tail, 0.9, down)
    head = (y > 0.25) * (z > 0.08)
    ways = [q * V(210, 210, 42), q * V(210, 42, 210)]  # hairs along the body, and hairs down the limbs
    for w in ways:
        w[head > 0] = (q * V(210, 90, 80))[head > 0]
    mixed = lambda f: (1 - down) * f(ways[0]) + down * f(ways[1])
    hair = mixed(lambda w: 0.65 * noise(w, 41) + 0.35 * noise(w * 2, 42))
    clump = mixed(lambda w: fbm(w * 0.36, 43, 3))
    cover = np.clip(1 - 1.2 * skin - 0.75 * paw - 0.85 * ear_in - 0.45 * head, 0, 1)
    # the hairs have no direction at the very back of the skull: smooth there
    cover *= smooth(0.004, 0.024, np.linalg.norm(q - V(0, 0.300, 0.074), axis=1))
    fine = mixed(lambda w: 0.6 * noise(w * 2.6, 44) + 0.4 * noise(w * 4.5, 45))
    set_points(o, q + n * (cover * (0.0021 * (clump - 0.5) + 0.0007 * (hair - 0.5) + 0.0005 * (fine - 0.5)))[:, None])
    cav, wide = cavity(o, 4), cavity(o, 20)
    broad = relax(n, edges(o), 40)  # colour by where the body faces, not by the side of a tuft
    broad /= np.linalg.norm(broad, axis=1)[:, None] + 1e-9
    c = coat(q, broad)
    # painted fur: a few broad strokes with an edge, dark ones under light ones
    c = blend(c, c * 0.68, cover * 0.7 * smooth(0.47, 0.41, clump))
    c = blend(c, np.clip(c * 1.28 + 0.008, 0, 1), cover * 0.7 * smooth(0.54, 0.60, clump))
    c = blend(c, c * 0.70, cover * 0.45 * smooth(0.42, 0.30, hair))
    c = blend(c, np.clip(c * 1.30 + 0.008, 0, 1), cover * 0.40 * smooth(0.60, 0.70, fine))
    c = blend(c, c * 0.35, np.clip(cav * 500 + wide * 70, 0, 0.6))
    # bare parts: nose, lids, lips, nails
    leather = smooth(0.0011, 0.0004, nose(q)) * (z > 0.2050)
    c = blend(c, rgb("#1c1412"), leather)
    # wet: a broad soft sheen over the top, a small bright one on each side of it
    c = blend(c, rgb("#5b4c49"), 0.8 * leather * smooth(0.2795, 0.2835, y) * smooth(0.0075, 0.002, ax))
    c = blend(c, rgb("#cfc8c6"), 0.9 * leather * gauss(np.hypot((x - 0.0022) / 1.6, (y - 0.2812) / 0.9), 0.0013))
    m = q * V(1, 1, 1)
    m[:, 0] = ax
    r = np.linalg.norm(m - EYE_AT, axis=1) - EYE_R
    c = blend(c, rgb("#0e0908"), smooth(0.0016, 0.0006, r) * (z > EYE_AT[2] - 0.002))
    # pale hairs about the lids, thin and broken: what finds the dark eyes from across the camp
    dx, dy = m[:, 0] - EYE_AT[0], y - EYE_AT[1]
    lid, turn = lid_at(dx, dy), np.degrees(np.arctan2(dy, dx))
    # one stroke over the outer half of the eye, one under it towards the nose
    stroke = np.maximum(gauss(turn - 62, 34), 0.9 * gauss((turn + 118 + 180) % 360 - 180, 36))
    rim = gauss(lid - 1.42 - 0.10 * (noise(m * 420, 61) - 0.5), 0.13) * smooth(0.25, 0.75, stroke) * (0.65 + 0.5 * noise(m * 700, 62))
    c = blend(c, rgb("#fbeccb"), np.clip(0.7 * rim, 0, 0.7) * (z > EYE_AT[2] - 0.012))
    lip, front = mouth_line(z), smooth(0.168, 0.174, z) * (y > 0.245)
    c = blend(c, rgb("#1a0f0d"), (0.9 - 0.6 * smooth(0.182, 0.192, z)) * front * gauss(y - lip, 0.0009) * smooth(0.0, 0.003, ax + 0.010 * (z < 0.196)))
    # the chin is one pale piece: nothing of the dark inside a shut mouth may show on it
    c = blend(c, rgb("#e4d6b8"), 0.95 * (z > 0.172) * (y > 0.24) * smooth(lip - 0.0002, lip - 0.0008, y))
    for s in (1, -1):  # toes: a dark line between each two, and nails at their ends
        for x0, z0 in ((0.041, 0.072 + STEP[s][0]), (0.044, -0.106 + STEP[s][1])):
            u, w = s * x - x0, z - z0
            there = (np.abs(u) < 0.018) * (np.abs(w) < 0.029)
            gap = np.maximum(gauss(u, 0.0008), gauss(np.abs(u) - 0.0067, 0.0008))
            c = blend(c, c * 0.32, there * gap * smooth(0.002, 0.007, w) * smooth(0.0175, 0.013, y))
            tip = 0.0208 - 0.0050 * (np.abs(u) > 0.0067)
            c = blend(c, rgb("#1d1512"), 0.9 * there * (y < 0.0068) * smooth(tip - 0.001, tip + 0.0004, w))
    paint(o, c)


NAPE, SKULL = V(0, 0.200, 0.090), V(0, 0.262, 0.112)  # the neck, from its root to the head
HEAD = 1.09  # a chihuahua's is big for it


def proportions(q):
    """Set last, so the painting above can keep its measures: a shorter back, a shorter and deeper muzzle,
    a shorter neck and a larger head. The ears move with it and keep their size."""
    q = q.copy()
    x, y, z = q.T.copy()
    eye = smooth(EYE_R + 0.007, EYE_R + 0.001, np.linalg.norm(np.stack([np.abs(x), y, z], 1) - EYE_AT, axis=1))
    snout = smooth(0.024, 0.015, np.abs(x)) * (y > 0.245) * (z > 0.15) * (1 - eye)
    q[:, 1] = y + snout * smooth(0.168, 0.186, z) * 0.17 * (y - 0.270)
    q[:, 2] = np.where(z < 0.03, 0.03 + 0.86 * (z - 0.03), z - snout * 0.46 * np.maximum(z - 0.170, 0))
    up = (SKULL - NAPE) / np.linalg.norm(SKULL - NAPE)
    along = (np.stack([0 * x, y, z], 1) - NAPE) @ up
    ear = smooth(0.318, 0.345, y) * smooth(0.020, 0.030, np.abs(x)) * (z > 0.05)
    root = np.stack([0.034 * np.sign(x), 0 * y + 0.318, 0 * z + 0.119], 1)
    grown = (HEAD - 1) * ((1 - ear)[:, None] * (q - SKULL) + ear[:, None] * (root - SKULL))
    return q + smooth(0.044, 0.074, along)[:, None] * grown - smooth(0.012, 0.060, along)[:, None] * 0.007 * up


def spared(o):
    """Where the light copy may lose triangles (1) and where it may not (0). Even 0.9 is all but held, so
    only what draws a line is: the ears' rims, the lids, the nose; the muzzle and toes a little."""
    q = points(o)
    m = np.column_stack([np.abs(q[:, 0]), q[:, 1:]])
    up, z = q[:, 1], q[:, 2]
    at, tip = proportions(np.stack([EYE_AT, V(0, 0.278, 0.210)]))
    held = (up > 0.312) & (m[:, 0] > 0.034) & (np.abs(normals(o)[:, 2]) < 0.40)
    lids = np.linalg.norm((m - at)[:, :2] / V(1, 0.93), axis=1) - 0.0119 * HEAD
    held |= (np.abs(lids) < 0.0030) & (z > at[2] + 0.002) & (np.linalg.norm(m - at, axis=1) > EYE_R * HEAD * 1.01)
    held |= np.linalg.norm(q - tip, axis=1) < 0.0105
    some = ((z > 0.165) & (up > 0.245) & (m[:, 0] < 0.018)) | (up < 0.018)
    tail = np.linalg.norm(q - SICKLE[-7], axis=1) < 0.052  # its round end, and the bend below it
    some |= tail
    return np.where(held, 0.0, np.where(some, 0.97, 1.0))


def light_coat(o):
    """Thinned evenly first: a part that may lose nothing (nose, lids) would otherwise keep every dense triangle."""
    import bake

    half = bake.lighten(o, HALF, "half")
    low = bake.lighten(half, COAT, "coat-low", spared(half))
    bpy.data.objects.remove(half)
    return low


def wet_eye(at, s):
    """A dark, warm eye: the cornea stands out from the ball, so the iris is seen from the side too."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=96, radius=1)
    o = bpy.context.object
    o.name = "eye"
    n, f = points(o), GAZE(s)
    a = np.arccos(np.clip(n @ f, -1, 1))
    c = np.tile(rgb("#5a3018"), (len(n), 1))
    lit = smooth(0.35, -0.55, n[:, 1])
    iris = blend(np.tile(rgb("#8a4a16"), (len(n), 1)), rgb("#e09a3c"), lit * smooth(0.40, 0.62, a))
    c = blend(c, iris, smooth(0.92, 0.88, a))
    c = blend(c, rgb("#1d0f09"), 0.85 * gauss(a - 0.90, 0.045))
    c = blend(c, rgb("#070504"), smooth(0.53, 0.47, a))
    c = blend(c, c * 0.45, smooth(0.30, 0.70, n[:, 1]))  # the lid's shade
    for turn, size, much in ((V(-0.24, 0.32, 0), 0.170, 1.0), (V(0.22, -0.30, 0), 0.075, 0.75)):
        g = f + turn
        g /= np.linalg.norm(g)
        c = blend(c, rgb("#fbf8ee"), much * smooth(size + 0.02, size - 0.02, np.arccos(np.clip(n @ g, -1, 1))))
    set_points(o, at + n * (EYE_R * (0.985 + 0.075 * smooth(0.95, 0.35, a)))[:, None])
    paint(o, c)
    o.data.shade_smooth()
    return o


if __name__ == "__main__":
    folder = sys.argv[1]
    reset()
    o = sculpt(float(os.environ.get("GRAIN", 0.0011)))  # 0.0018 is quick
    print("dense", len(o.data.polygons))
    T, tone = [], []
    # a cord with a river stone: a gift, not a collar
    sc = Scalp(o)
    a = np.linspace(0, 2 * np.pi, 41)
    ring = [V(0, 0.214 - 0.012 * np.cos(k), 0.096 + 0.004 * np.cos(k)) + V(0.75 * np.sin(k), -0.4 * np.cos(k), np.cos(k) * (1 if np.cos(k) > 0 else 0.55)) * 0.06 for k in a]
    ring = [sc.on(v)[0] + sc.on(v)[1] * 0.0008 for v in ring]
    for _ in range(3):  # smoothed, then laid back on the fur
        ring = [(ring[k - 1 if k else -2] + 2 * v + ring[(k + 1) % 40]) / 4 for k, v in enumerate(ring)]
        ring = [sc.on(v)[0] + sc.on(v)[1] * 0.0010 for v in ring]
    T.append(rope(ring, 0.0026, 5))
    tone.append(4)
    hair = strip_object("fur-low", T, lambda i: tone[i], len(FUR))
    front = ring[0]
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=40, radius=1)
    stone = bpy.context.object
    q = points(stone)
    rest, out = sc.on(front + V(0, -0.0112, 0.002))  # it lies on the chest, its top behind the cord
    lean = np.arctan2(-out[1], out[2])
    q = q * V(0.0088, 0.0112, 0.0040)
    flat = np.stack([q[:, 0], q[:, 1] * np.cos(lean) - q[:, 2] * np.sin(lean), q[:, 1] * np.sin(lean) + q[:, 2] * np.cos(lean)], 1)
    set_points(stone, flat + rest + out * 0.0028)
    q = q / V(0.0088, 0.0112, 0.0040)
    c = blend(np.tile(rgb("#5f7f86"), (len(q), 1)), rgb("#2e4046"), 0.6 * smooth(0.4, 0.7, fbm(q * 3, 5)))
    r, th = np.hypot(q[:, 0], q[:, 1]), np.arctan2(q[:, 1], q[:, 0])
    c = blend(c, rgb("#ffc163"), smooth(0.2, 0.6, np.cos(r * 13 - th)) * (q[:, 2] > 0) * (r < 0.75))
    paint(stone, c)
    stone.data.shade_smooth()
    paint_coat(o)
    balls, glints = [], []
    for s in (1, -1):
        at = EYE_AT * V(s, 1, 1)
        balls.append(wet_eye(at, s))
        glints.append(at + GAZE(s) * EYE_R * 1.06)
    import bake

    for x in (o, stone, hair, *balls):
        set_points(x, proportions(points(x)))
    glints = proportions(np.array(glints)).tolist()

    low = light_coat(o)
    n = sum(1 for f in low.data.polygons if f.center[2] > 0.09 and f.center[1] > 0.25)
    print("in the head:", n)
    pairs = [(o, low), (stone, bake.lighten(stone, 90, "stone-low"))]
    pairs += [(b, bake.lighten(b, 170, f"eye{i}-low")) for i, b in enumerate(balls)]
    face = lambda c: 1.9 if c[2] > 0.135 else 1.2
    lows = [l for _, l in pairs]
    bake.bake(pairs, folder, "guardian", 1024, reach=0.004, ao=0.7, scales={"coat-low": face, "stone-low": 1.5, "eye0-low": 2, "eye1-low": 2}, extra=dict(eye=glints), strips=[hair], rows=FUR, near=0.05, relief=512)
    lows.append(hair)
    for x in list(bpy.context.scene.objects):
        x.hide_render = x not in lows
    bake.show(lows, folder, "guardian")
    turnaround(os.path.join(folder, "guardian.png"), [0, 0.20, 0.01], 1.15, yaws=(0, 40, 90, 180), size=(560, 620), samples=12)
    turnaround(os.path.join(folder, "guardian-face.png"), [0, 0.30, 0.14], 0.55, yaws=(0, 40, 90), size=(620, 620), samples=12, pitch=8)
