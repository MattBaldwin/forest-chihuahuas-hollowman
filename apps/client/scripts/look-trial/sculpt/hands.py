"""Hands shared by the player and the Hollowed (#326): shaped on the base mesh, then detailed and painted.

Everything here works in the base's own pose, on both sides at once."""
from figure import *


class Hand:
    """One hand's frame: which way its fingers run, its palm faces and its back faces."""

    def __init__(self, bones, side):
        at = lambda n: np.array(bones[f"{n}.{side}"][0])
        self.side = side
        self.wrist = at("hand")
        self.knuckles = [at(f"f{f}1") for f in range(2, 6)]
        self.along = self.knuckles[1] - self.wrist
        self.length = np.linalg.norm(self.along)
        self.along = self.along / self.length
        a = self.knuckles[0] - self.knuckles[3]
        a = a - (a @ self.along) * self.along
        self.across = a / np.linalg.norm(a)  # towards the index finger
        n = np.cross(self.along, self.across)
        self.palm = n if n @ (at("f12") - self.wrist) > 0 else -n
        self.fingers = {f: [np.array(bones[f"f{f}{k}.{side}"][0]) for k in (1, 2, 3)] + [np.array(bones[f"f{f}3.{side}"][1])] for f in range(1, 6)}
        # A finger's own back: square to it, away from the palm. The thumb is turned on its side.
        self.backs = {}
        for f, j in self.fingers.items():
            d = (j[3] - j[0]) / np.linalg.norm(j[3] - j[0])
            b = -self.palm if f > 1 else -self.palm * 0.45 + self.across * 0.9
            b = b - (b @ d) * d
            self.backs[f] = b / np.linalg.norm(b)


def both(bones):
    return [Hand(bones, s) for s in SIDES]


def shape_hands(p, w, names, bones, finger=1.0, knob=0.0, palm=1.0, flat=1.0):
    """Thinner fingers with knobs at the joints, and a narrower palm."""
    p = p.copy()
    for h in both(bones):
        for f, j in h.fingers.items():
            for k in range(3):
                q = w[:, names.index(f"f{f}{k + 1}.{h.side}")]
                d = j[k + 1] - j[k]
                L = np.linalg.norm(d)
                d = d / L
                t = (p - j[k]) @ d / L
                foot = j[k] + ((p - j[k]) @ d)[:, None] * d
                near = np.maximum(gauss(t, 0.2), gauss(t - 1, 0.2) * (k < 2))
                s = finger * (1 + knob * near)
                p += (q * (s - 1))[:, None] * (p - foot)
        q = w[:, names.index(f"hand.{h.side}")]
        mid = h.wrist + (np.mean(h.knuckles, 0) - h.wrist) * 0.6
        a, n = (p - mid) @ h.across, (p - mid) @ h.palm
        p += (q * (palm - 1) * a)[:, None] * h.across + (q * (flat - 1) * n)[:, None] * h.palm
    return p


def on_finger(og, bones):
    """For each point: (finger or 0, joint 0..3 as a run along it, side -1 palm .. 1 back, sideways metres)."""
    who, run, back, off = np.zeros(len(og), int), np.zeros(len(og)), np.zeros(len(og)), np.zeros(len(og))
    best = np.full(len(og), 0.0165)
    for h in both(bones):
        for f, j in h.fingers.items():
            for k in range(3):
                d = j[k + 1] - j[k]
                L = np.linalg.norm(d)
                d = d / L
                t = (og - j[k]) @ d / L
                r = og - j[k] - np.clip(t, 0, 1.0 if k < 2 else 1.4)[:, None] * L * d
                dist = np.linalg.norm(r, axis=1)
                m = dist < best
                best[m] = dist[m]
                who[m], run[m] = f, k + np.clip(t[m], 0, 1.4)
                b = h.backs[f] - (h.backs[f] @ d) * d
                b /= np.linalg.norm(b)
                back[m] = (r[m] @ b) / (dist[m] + 1e-6)
                off[m] = r[m] @ np.cross(d, b)
    return who, run, back, off


def tendons(og, bones):
    """0..1 on the cords that run over the back of the hand to each knuckle."""
    out = np.zeros(len(og))
    for h in both(bones):
        for i, k in enumerate(h.knuckles):
            a = h.wrist + h.across * (0.006 - 0.004 * i)
            d = k - a
            L = np.linalg.norm(d)
            t = (og - a) @ d / L**2
            r = og - a - t[:, None] * d
            r = r + (r @ h.palm * -1)[:, None] * h.palm  # only sideways counts
            on = smooth(0.1, 0.35, t) * smooth(1.12, 0.98, t) * (((og - a) @ h.palm) < 0.004)
            out = np.maximum(out, gauss(np.linalg.norm(r, axis=1), 0.0024) * on)
    return out


def detail_hands(o, bones, tendon, joint, nail, short=False):
    """Raises tendons and knuckles, creases the joints and beds the nails; returns what to paint."""
    q, n, og = points(o), normals(o), painted(o, "orig")
    who, run, back, off = on_finger(og, bones)
    f = who > 0
    j1, j2 = gauss(run - 1, 0.09), gauss(run - 2, 0.09)
    knuckle = f * np.maximum(j1 * (who > 1), j2) * smooth(0.2, 0.7, back) + gauss(run, 0.2) * f * (who > 1) * smooth(0.3, 0.8, back)
    crease = f * np.maximum(np.maximum(gauss(run - 1, 0.035) * (who > 1), gauss(run - 2, 0.04)), gauss(run - 0.42, 0.04) * (who > 1)) * smooth(0.1, -0.4, back)
    wrinkle = f * smooth(0.3, 0.7, back) * sum(gauss(run - c, 0.022) * ((who > 1) | (c > 1.5)) for c in (0.93, 1.03, 1.95, 2.03))
    wide = np.where(who == 1, 0.0062, 0.0050)
    plate = ((np.abs(off) / wide) ** 2.4 + (np.abs(run - 2.92 - 0.05 * (who == 1)) / 0.42) ** 2.4) ** (1 / 2.4)  # an oval, not a square
    if short:  # cut to the fingertip, squarer, and within the finger's own width
        half = np.where(who == 1, 0.0056, 0.0042)
        plate = ((np.abs(off) / half) ** 3.2 + (np.abs(run - 2.80) / 0.24) ** 3.2) ** (1 / 3.2)
    bed = f * smooth(1.08, 0.9, plate) * smooth(0.25, 0.55, back)
    rim = f * gauss(plate - 1.05, 0.10) * smooth(0.25, 0.55, back)
    cord = tendons(og, bones)
    q = q + n * (tendon * cord + joint * knuckle - 0.0009 * crease - 0.0004 * wrinkle + nail * bed - 0.0006 * rim)[:, None]
    set_points(o, q)
    return dict(finger=f, run=run, back=back, knuckle=knuckle, crease=crease, wrinkle=wrinkle, nail=bed, rim=rim, cord=cord)
