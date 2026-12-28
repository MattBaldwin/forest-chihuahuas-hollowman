"""A shirt's or jacket's collar (#326): a stand round the neck, a rolled fold, and a leaf lying on the cloth.

Each row across it is one clean curve with a single thing left to find, how far its leaf comes down
before it rests on the cloth. That is evened out along the collar, so nothing in it can crumple."""
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree

from kit import *


def rim_edges(faces):
    n = {}
    for f in faces:
        for i in range(len(f)):
            k = tuple(sorted((int(f[i]), int(f[(i + 1) % len(f)]))))
            n[k] = n.get(k, 0) + 1
    return [k for k, c in n.items() if c == 1]


def _even(v, times):
    v = np.array(v, float)
    for _ in range(times):
        v[1:-1] = v[1:-1] / 2 + (v[:-2] + v[2:]) / 4
    return v


def _unit(v):
    return v / (np.linalg.norm(v, axis=1)[:, None] + 1e-9)


def neck_edge(rest, F, longest=9.0):
    """The points round a garment's neck in order, from one front opening over the back to the other:
    its open edge, as far as that runs round and not down, or `longest` to either side of the middle
    (`rest`: the garment before it is worn)."""
    near = {}
    for a, b in rim_edges(F):
        near.setdefault(a, []).append(b)
        near.setdefault(b, []).append(a)
    start = min((i for i in near if rest[i][1] > 1.36 and abs(rest[i][0]) < 0.02), key=lambda i: rest[i][2])
    sides = []
    for first in near[start]:
        way = [start, first]
        while len(way) < 60:
            way.append(next(i for i in near[way[-1]] if i != way[-2]))
        step = np.gradient(_even(rest[way], 6), axis=0)
        step /= np.linalg.norm(step, axis=1)[:, None]
        end = next((k for k in range(12, len(way)) if step[k][1] < -0.62), len(way) - 1)
        end = min(end, int(np.searchsorted(np.cumsum(np.linalg.norm(np.diff(rest[way], axis=0), axis=1)), longest)))
        sides.append(way[: end + 1])
    sides.sort(key=lambda way: rest[way[8]][0])
    return sides[0][:0:-1] + sides[1]


def drawn(edge, home, n):
    """That edge as a tailor would draw it, evenly spaced, not as each fold has left it."""
    far = np.r_[0, np.cumsum(np.linalg.norm(np.diff(edge, axis=0), axis=1))]
    s = np.linspace(-1, 1, n)
    out = []
    for v in (edge, home):
        v = np.stack([np.interp(np.linspace(0, far[-1], n), far, _even(v, 14)[:, i]) for i in range(3)], 1)
        out.append(np.stack([np.polyval(np.polyfit(s, v[:, i], 8), s) for i in range(3)], 1))
    return out


def folded(base, high, wide, cloth, gap=0.005, lean=0.12, roll=0.0036, ahead=0.5, across=17, UP=(0, 1.0, 0)):
    """`base` runs along the neck from one front end to the other; `high` is the stand's height and `wide`
    the leaf's width along it. Returns the points, row by row, where each lies
    in the flat cloth, and which way the leaf faces."""
    n, UP = len(base), np.array(UP, float)
    s = np.linspace(-1, 1, n)
    way = np.gradient(base, axis=0)
    way = _unit(_even(way - (way @ UP)[:, None] * UP, 12))
    out = np.cross(way, UP)
    out *= np.sign(((base - base.mean(0)) * out).sum())
    out = _unit(_even(out, 12))
    # The leaf's points reach forward; the rest of it hangs straight out.
    side = _unit(out + way * np.sign(s)[:, None] * (ahead * smooth(0.70, 1.0, np.abs(s)))[:, None])
    up = _unit(UP + out * lean)
    top = base + up * high[:, None]
    start = top + out * 2 * roll

    def leaf(b, k):
        return start + (np.cos(b)[:, None] * side - np.sin(b)[:, None] * UP) * (wide * k)[:, None]

    down = np.full(n, np.radians(8.0))
    resting = np.zeros(n, bool)
    for b in np.radians(np.arange(8, 165, 2.0)):
        for k in (0.5, 0.75, 1.0):
            for i, v in enumerate(leaf(np.full(n, b), k)):
                if not resting[i]:
                    at, up_ = cloth.on(v)
                    far = np.linalg.norm(v - at)
                    # (Or it starts under the cloth. Later that says nothing: the garment's own rim faces the neck.)
                    resting[i] = far < gap or b < 0.15 and far < 0.015 and (v - at) @ up_ < 0
        down[~resting] = b
    low = np.minimum(np.minimum(np.roll(down, 1), np.roll(down, -1)), down)
    low[0], low[-1] = down[:2].min(), down[-2:].min()
    down = _even(low, 40)
    flat = np.sin(down)[:, None] * side + np.cos(down)[:, None] * UP  # out of the leaf's face
    rows = [
        base - up * 0.007 - out * 0.003,
        base + up * high[:, None] * 0.5 - out * 0.0015,
        top - up * roll * 0.6,
        top + out * roll + up * roll * 0.7,
        leaf(down, 0.12),
        leaf(down, 0.55) + flat * 0.0030,
        leaf(down, 1.0),
    ]
    P = np.stack(rows, 1)
    far = np.cumsum(np.r_[0, np.linalg.norm(np.diff(P, axis=1), axis=2).mean(0)])
    t = far / far[-1]
    P = np.stack([CubicSpline(t, row)(np.linspace(0, 1, across)) for row in P])
    # Towards its two ends the leaf turns with the cloth: what is left under it there comes out.
    out_of = np.zeros(P.shape[:2])
    for i in np.flatnonzero(np.abs(s) > 0.55):
        for j in range(across // 2, across):
            at, face = cloth.on(P[i, j])
            under = gap - (P[i, j] - at) @ face
            out_of[i, j] = under if 0 < under < 0.03 else 0
    out_of = np.maximum.accumulate(out_of, 1) * smooth(0.55, 0.7, np.abs(s))[:, None]
    for _ in range(6):
        out_of[1:-1] = np.maximum(out_of[1:-1], out_of[1:-1] / 2 + (out_of[:-2] + out_of[2:]) / 4)
        out_of[:, 1:-1] = out_of[:, 1:-1] / 2 + (out_of[:, :-2] + out_of[:, 2:]) / 4
    print("collar: ends lifted by", (out_of.max() * 1000).round(1), "mm")
    P = P + flat[:, None] * out_of[:, :, None]
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(base, axis=0), axis=1))]
    lie = np.stack(np.meshgrid(along - along[-1] / 2, np.linspace(0, far[-1], across), indexing="ij"), 2)
    print("collar: comes down", np.degrees(down[:: n // 8]).round(0), "round", along[-1].round(3))
    return P, lie, flat


def quads(u, v):
    return [(i * v + j, (i + 1) * v + j, (i + 1) * v + j + 1, i * v + j + 1) for i in range(u - 1) for j in range(v - 1)]


def light(o, P, rows, cols, turned):
    """The light mesh of a finished collar, outside and inside: chosen rows of its own grid."""
    fine = points(o)
    n = len(fine) // 2  # its outside first, then its inside in the same order
    ids = cKDTree(fine[:n]).query(P[rows][:, cols].reshape(-1, 3))[1]
    ids = np.r_[ids, n + ids]
    u, v = len(rows), len(cols)
    G = quads(u, v)
    G = [f[::-1] for f in G] if turned else G
    have = {(f[k], f[(k + 1) % 4]) for f in G for k in range(4)}
    G += [tuple(u * v + k for k in reversed(f)) for f in G] + [(b, a, a + u * v, b + u * v) for a, b in have if (b, a) not in have]
    return make("collar-low", fine[ids], G), ids
