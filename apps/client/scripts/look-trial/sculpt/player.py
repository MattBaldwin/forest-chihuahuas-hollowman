"""The player (#326): somebody who has walked in the woods for a week, on the game's own skeleton.

  python player.py <out folder>

Sculpted and cut in the base's pose, moved onto the game's joints, dressed with the arms hanging,
then taken back to the game's rest pose for skinning. The joints are the game's; nothing here moves them."""
import json

from hollowed import *
from hands import detail_hands, shape_hands

G = {  # the game's rest pose (left side), from player-female.glb
    "arm": (0.1566, 1.4264, 0.0598), "fore": (0.4620, 1.4272, 0.0558), "hand": (0.7237, 1.4293, 0.0864),
    "thigh": (0.1043, 0.9137, 0.0451), "shin": (0.0920, 0.5029, 0.0874),
    "f1": ((0.7488, 1.4153, 0.1114), (0.7637, 1.4044, 0.1251), (0.7833, 1.3954, 0.1413), (0.797, 1.389, 0.152)),
    "f2": ((0.8204, 1.4221, 0.1058), (0.8426, 1.4262, 0.1079), (0.8652, 1.4292, 0.1093), (0.886, 1.430, 0.110)),
    "f3": ((0.8223, 1.4296, 0.0844), (0.8508, 1.4326, 0.0845), (0.8820, 1.4345, 0.0846), (0.904, 1.434, 0.085)),
    "f4": ((0.8205, 1.4258, 0.0631), (0.8428, 1.4285, 0.0594), (0.8682, 1.4316, 0.0562), (0.888, 1.432, 0.055)),
    "f5": ((0.8126, 1.4257, 0.0465), (0.8284, 1.4278, 0.0407), (0.8487, 1.4304, 0.0343), (0.866, 1.430, 0.029)),
}
FINGER = {"f1": "Thumb", "f2": "Index", "f3": "Middle", "f4": "Ring", "f5": "Pinky"}
SIZE, SHIFT = 1.09, np.array([0, -0.02, 0.032])
HEAD = 1.05  # a little larger than life, to read on a phone


def frame(d, a):
    d = d / np.linalg.norm(d)
    n = np.cross(d, a)
    n /= np.linalg.norm(n)
    return np.stack([d, np.cross(n, d), n], 1)


def fit(bones):
    """Matrices from the base's pose to the game's rest pose, and where its bones then are."""
    M, out = {}, {}
    home = np.eye(4)
    home[:3, :3] *= SIZE
    home[:3, 3] = SHIFT
    for n in ("hips", "belly", "chest", "neck"):
        M[n] = home
    h = bones["head"][0]
    m = np.eye(4)
    m[:3, :3] *= SIZE * HEAD
    m[:3, 3] = h * SIZE + SHIFT - h * SIZE * HEAD
    M["head"] = m
    for s, k in (("l", 1), ("r", -1)):
        flip = np.array([k, 1, 1])
        at = lambda v: np.array(v, float) * flip
        ankle = at((0.092, 0.0915, 0.064))
        to = {
            f"clav.{s}": (home[:3, :3] @ bones[f"clav.{s}"][0] + SHIFT, at(G["arm"])),
            f"arm.{s}": (at(G["arm"]), at(G["fore"])),
            f"fore.{s}": (at(G["fore"]), at(G["hand"])),
            f"hand.{s}": (at(G["hand"]), at(G["f3"][0])),
            f"thigh.{s}": (at(G["thigh"]), at(G["shin"])),
            f"shin.{s}": (at(G["shin"]), ankle),
            f"foot.{s}": (ankle, None),
        }
        for f in FINGER:
            for j in range(3):
                to[f"{f}{j+1}.{s}"] = (at(G[f][j]), at(G[f][j + 1]))
        d0 = bones[f"hand.{s}"]
        B = frame(d0[1] - d0[0], bones[f"f51.{s}"][0] - bones[f"f21.{s}"][0])
        g0 = to[f"hand.{s}"]
        H = frame(g0[1] - g0[0], at(G["f5"][0]) - at(G["f2"][0])) @ B.T
        for n, (gh, gt) in to.items():
            h, t, _ = bones[n]
            d = (t - h) / np.linalg.norm(t - h)
            if gt is None:
                R, stretch = np.eye(3), 1
            else:
                g = gt - gh
                stretch = np.linalg.norm(g) / np.linalg.norm(t - h) / SIZE
                base = H if n[0] == "f" and n[1].isdigit() or n[:4] == "hand" else np.eye(3)
                R = aim(base @ d, g) @ base
                if n[:4] == "fore":  # the forearm takes half the hand's twist
                    a = g / np.linalg.norm(g)
                    rel = Matrix(H @ R.T).to_quaternion()
                    ang = 2 * math.atan2(Vector((rel.x, rel.y, rel.z)).dot(Vector(a)), rel.w)
                    ang = (ang + math.pi) % (2 * math.pi) - math.pi
                    R = np.array(Matrix.Rotation(ang * 0.5, 3, Vector(a))) @ R
                    print(n, "twist", round(math.degrees(ang)))
            A = R @ (np.eye(3) + (stretch - 1) * np.outer(d, d)) * SIZE
            m = np.eye(4)
            m[:3, :3], m[:3, 3] = A, gh - A @ h
            M[n] = m
    M = {n: M[n] for n in bones}  # in the order the weights count them
    for n, (h, t, parent) in bones.items():
        A = M[n]
        out[n] = (A[:3, :3] @ h + A[:3, 3], A[:3, :3] @ t + A[:3, 3], parent)
    return M, out


# Arms held clear of the body: any closer and they crush the shirt between, and the bake takes one for
# the other where they touch.
EASE = {}
for _s, _k in (("l", 1), ("r", -1)):
    EASE[f"clav.{_s}"] = dict(turn=turn(z=-5 * _k))
    EASE[f"thigh.{_s}"] = dict(turn=turn(z=6 * _k))  # legs too: thighs that touch are baked onto each other
    EASE[f"foot.{_s}"] = dict(turn=turn(z=-6 * _k))
    EASE[f"arm.{_s}"] = dict(aim=(0.62 * _k, -1, -0.02))
    EASE[f"fore.{_s}"] = dict(aim=(0.55 * _k, -1, 0.36))
    for _f in (2, 3, 4, 5):
        for _j in (1, 2, 3):
            EASE[f"f{_f}{_j}.{_s}"] = dict(turn=turn(x=-9))




def grown(p, eye):
    """A grown face with round, simple volumes: big eyes, full cheeks, a soft jaw, and a neck that isn't a post."""
    p = brush(p, tuple(eye), 0.040, scale=1.42)
    p = brush(p, (0.03, 1.568, 0.135), (0.036, 0.016, 0.03), move=(0, -0.002, 0.0045))
    p = brush(p, (0, 1.590, 0.125), (0.050, 0.040, 0.05), move=(0, 0, 0.0040))  # a round forehead
    p = brush(p, (0.062, 1.590, 0.090), (0.034, 0.045, 0.045), move=(-0.0040, 0, -0.0050))
    p = brush(p, (0.074, 1.555, 0.045), (0.030, 0.040, 0.050), move=(0.0032, 0, 0))  # temples
    p = brush(p, (0, 1.532, 0.155), (0.014, 0.034, 0.03), move=(0, 0.001, 0.0045), scale=(1.10, 1, 1))
    p = brush(p, (0, 1.512, 0.165), (0.022, 0.016, 0.03), move=(0, -0.001, 0.003), scale=(1.12, 1, 1))
    p = brush(p, (0.044, 1.512, 0.115), (0.030, 0.026, 0.040), move=(0.0032, 0.001, 0.0058))  # the apple of the cheek
    p = brush(p, (0.052, 1.475, 0.055), (0.036, 0.045, 0.055), move=(0.0050, -0.003, 0.002))
    p = brush(p, (0.024, 1.432, 0.105), (0.03, 0.03, 0.04), move=(0.0045, -0.003, 0.003))
    p = brush(p, (0, 1.435, 0.12), (0.03, 0.03, 0.04), move=(0, -0.001, 0.0060))
    p = brush(p, (0, MOUTH_Y, 0.145), (0.036, 0.019, 0.03), move=(0, 0, -0.0010), scale=(0.98, 0.9, 1))
    p = brush(p, (0.024, MOUTH_Y, 0.138), 0.012, move=(0, 0.0016, -0.0008))  # corners that rest upwards
    p = brush(p, (0.034, 1.556, 0.140), (0.024, 0.0092, 0.02), move=(0, -0.0068, 0.0030))  # the upper lids, a week short of sleep
    return p


def hairline(x, y, z):
    ax = np.abs(x)
    a = np.degrees(np.arctan2(ax, z - 0.02))
    h = np.interp(a, [0, 25, 40, 47, 53, 58, 63, 66, 82, 95, 115, 140, 180], [1.583, 1.584, 1.587, 1.577, 1.558, 1.541, 1.545, 1.572, 1.568, 1.534, 1.515, 1.492, 1.482])
    h = h + (0.0042 * np.sin(x * 97 + 0.9) + 0.0036 * np.sin(x * 211 + 2.0) + 0.0026 * np.sin(x * 389 + 0.4)) * smooth(52, 44, a)  # uneven over the brow
    ear = (np.abs(z - 0.014) < 0.046) & (ax > 0.066) & (y < 1.560)
    return np.where(ear, -0.02, y - h)


LACES = (strands("#5d4522", "#c39b56", "#e8cf92", 17, root=0.9, coarse=0.5),)


def lock(path, up, width, thick):
    """A fat tapering lock, sixteen points round, for the voxels to melt into its neighbours."""
    path, k = np.asarray(path), 16
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1)[:, None] + 1e-9
    up = np.asarray(up, float)
    up = up - (up * tan).sum(1)[:, None] * tan
    up /= np.linalg.norm(up, axis=1)[:, None] + 1e-9
    side, a = np.cross(tan, up), np.arange(k) / k * 2 * np.pi
    pts, uv, q = [], [], []
    for i in range(len(path)):
        pts += list(path[i] + np.cos(a)[:, None] * side[i] * width[i] + np.where(np.sin(a) > 0, 1 - np.abs(np.cos(a)) ** 1.4, np.sin(a) * 0.7)[:, None] * up[i] * thick[i])
        uv += [(c, i / (len(path) - 1)) for c in np.cos(a)]
        if i:
            q += [((i - 1) * k + j, (i - 1) * k + (j + 1) % k, i * k + (j + 1) % k, i * k + j) for j in range(k)]
    return np.array(pts), q + [tuple(reversed(range(k))), tuple(range(len(pts) - k, len(pts)))], np.array(uv)


def plaid(og, col, sleeve_of):
    """Red flannel: broad dark checks and a fine cream line, woven with the cloth."""
    x, y, z = og.T
    t, ang = sleeve_of(og)
    arm = t > 0
    wob = 0.0025 * (noise(og * 30, 71) - 0.5)
    u = np.where(arm, ang * 0.052, np.arctan2(x, z - 0.0) * 0.135) + wob
    v = np.where(arm, t * 0.227, y) + wob
    q = 0.064

    def bars(c, at, w, soft=0.0011):
        d = np.abs((c / q + 0.5 - at) % 1 - 0.5) * q
        return smooth(w + soft, w - soft, d)

    # Twill: threads show as a fine diagonal where two colours cross.
    twill = 0.5 + 0.5 * np.sin((u + v) * 2 * np.pi / 0.0032)
    a, b = bars(u, 0, 0.0125), bars(v, 0, 0.0125)
    c = blend(np.tile(rgb("#a92a22"), (len(og), 1)), rgb("#4a1216"), 0.62 * np.maximum(a * (0.65 + 0.35 * twill), b * (0.65 + 0.35 * (1 - twill))))
    c = blend(c, rgb("#1d0a10"), 0.72 * a * b)
    c = blend(c, rgb("#d9a765"), 0.78 * np.maximum(bars(u, 0.5, 0.0013), bars(v, 0.5, 0.0013)))
    c = blend(c, rgb("#33141a"), 0.5 * np.maximum(bars(u, 0.38, 0.0012), bars(v, 0.38, 0.0012)))
    c *= (0.90 + 0.2 * noise(og * 900, 72))[:, None]
    lum = col @ np.array([0.2126, 0.7152, 0.0722])  # the paint underneath holds the wear and the folds
    k = np.clip(lum / 0.18, 0.12, 2.2)[:, None]
    return c * k


def lips(og, c):
    """The mouth, sharper than the sculpt's points can hold it."""
    x, y, z = og.T
    u = np.abs(x) / 0.0262
    on = (z > 0.12) * (y > 1.44) * (y < 1.52)
    top = 0.0090 * np.sqrt(np.clip(1 - u**1.8, 0, 1)) * (1 - 0.2 * gauss(x, 0.0035))
    bot = 0.0112 * np.sqrt(np.clip(1 - u**2, 0, 1))
    d = np.where(y > MOUTH_Y, y - MOUTH_Y - top, MOUTH_Y - y - bot)
    c = blend(c, rgb("#a2503f"), 0.72 * smooth(0.0012, -0.0016, d) * (u < 1) * on)
    c = blend(c, rgb("#cf8a72"), 0.35 * gauss(np.hypot(x / 2.4, y - MOUTH_Y + 0.0065), 0.0028) * on)
    c = blend(c, rgb("#7d4433"), 0.35 * gauss(np.hypot(x / 3.2, y - MOUTH_Y + 0.0150), 0.0032) * on)
    return blend(c, rgb("#43190f"), 0.92 * smooth(1.06, 0.92, u) * gauss(y - MOUTH_Y - 0.0006 * np.cos(x * 420), 0.0010) * on)


def curve_through(way, n):
    from scipy.interpolate import PchipInterpolator

    return PchipInterpolator(np.arange(len(way)), way)(np.linspace(0, len(way) - 1, n))


class Player(Hollowed):
    def __init__(self):
        self.rng = np.random.default_rng(7)
        self.p0, self.g = load_base()
        self.bones = skeleton(self.p0, self.g)
        self.names = list(self.bones)
        self.w = weigh(self.p0, self.g["body"], self.bones)
        # The whole face follows the head: a mouth shared with the neck crumples when it nods.
        k = smooth(1.405, 1.455, self.p0[:, 1] + 0.35 * np.maximum(0, self.p0[:, 2] - 0.03))[:, None] * (np.abs(self.p0[:, :1]) < 0.13)
        self.w = self.w * (1 - k) + np.eye(len(self.names))[self.names.index("head")] * k
        eye, _ = eye_fit(self.p0, self.g, "l")
        self.used = np.unique(np.concatenate([np.array(f) for f in self.g["body"]]))
        self.p = shape_hands(grown(self.p0, eye), self.w, self.names, self.bones, finger=0.9, knob=0.10, palm=0.95)
        self.near = cKDTree(self.p[self.used])
        self.eyes = [eye_fit(self.p, self.g, s) for s in "lr"]
        self.parts = []
        self.F, self.game = fit(self.bones)
        self.E, _ = pose(self.game, EASE)

    def dress(self, q, w=None):
        """From the sculpt's pose to hanging arms."""
        w = self.weights(q) if w is None else w
        return skin(skin(q, w, self.F), w, self.E)

    def arm_at(self, q):
        """How far down the arm (0: not on it, 1 elbow, 2 wrist) and the angle round it."""
        h, e, w = (np.array(self.bones[b][0]) for b in ("arm.l", "fore.l", "hand.l"))
        m = q * np.array([1, 1, 1.0])
        m[:, 0] = np.abs(m[:, 0])
        a1, a2 = (e - h) / np.linalg.norm(e - h), (w - e) / np.linalg.norm(w - e)
        t1, t2 = (m - h) @ a1 / np.linalg.norm(e - h), (m - e) @ a2 / np.linalg.norm(w - e)
        r1 = m - h - np.clip(t1, 0, 1)[:, None] * (e - h)
        r2 = m - e - np.clip(t2, 0, 1.6)[:, None] * (w - e)
        far = np.minimum(np.linalg.norm(r1, axis=1), np.linalg.norm(r2, axis=1))
        t = np.where(t1 < 1, np.clip(t1, 0.001, 1), 1 + np.clip(t2, 0, 2))
        t = np.where((m[:, 0] < 0.172) | (far > 0.095), 0, t)
        # one reference direction for the whole sleeve: the back of the arm
        ref = np.array([0.0, 0.2, -1.0])
        axis = np.where((t1 < 1)[:, None], a1, a2)
        r = np.where((t1 < 1)[:, None], r1, r2)
        u = ref - (axis @ ref)[:, None] * axis
        u /= np.linalg.norm(u, axis=1)[:, None]
        v = np.cross(axis, u)
        return t, np.arctan2((r * v).sum(1), (r * u).sum(1))

    # --- skin --------------------------------------------------------------------------------------
    def body(self):
        p, p0, g = self.p, self.p0, self.g
        faces = []
        for f in g["body"]:
            c, at = p[f].mean(0), p0[f].mean(0)
            # not what lies behind the eyes and the lips: unwrapped, it lands on top of the cheek
            socket = any(np.linalg.norm(c - e) < er * 1.4 and c[2] < e[2] for e, er in self.eyes)
            mouth = abs(at[0]) < 0.034 and 1.4575 < at[1] < MOUTH_Y + 0.03 and 0.03 < at[2] < 0.122
            throat = abs(at[0]) < 0.02 and 1.43 < at[1] < 1.4575 and 0.055 < at[2] < 0.073  # the end of the same pocket
            if at[1] > 1.29 and abs(at[0]) < 0.115 and not socket and not mouth and not throat:
                faces.append(f)
        o = make("skin", p, faces)
        used = np.unique(np.concatenate([np.asarray(f) for f in faces]))
        paint(o, p0[used], "orig")
        subdivide(o, 2)
        self.carve(o, 260, 0.10)
        q, n, og = points(o), normals(o), painted(o, "orig")
        cav = cavity(o, 8)
        x, y, z = q.T
        ax = np.abs(x)
        FL = rgb("#c25c43")
        c = np.tile(rgb("#c98c66"), (len(q), 1))
        c = blend(c, rgb("#dca57c"), 0.5 * smooth(0.0, 0.8, n[:, 1]) * smooth(1.40, 1.5, y))
        c = blend(c, FL, 0.60 * gauss(np.hypot(ax - 0.05, (y - 1.513) * 1.3), 0.024) * smooth(0.05, 0.1, z))
        c = blend(c, FL, 0.5 * gauss(np.hypot(x, y - 1.51), 0.016) * smooth(0.14, 0.16, z))
        c = blend(c, FL, 0.6 * smooth(0.071, 0.082, ax) * gauss(y - 1.53, 0.05) * (z < 0.06) * (y > 1.4))
        c = blend(c, rgb("#a4694c"), 0.45 * gauss(np.hypot((ax - 0.062) * 0.8, y - 1.482 - 0.5 * (ax - 0.062)), 0.013) * (z > 0.02) * (y > 1.4))  # under the cheekbone
        smooth_jaw = 1 - 0.85 * gauss(np.hypot(y - 1.503, (z - 0.055) * 0.7), 0.022) * (ax > 0.05)  # a fold of the base, not of the face
        c = blend(c, rgb("#8c4a38"), np.clip(cav * 420, 0, 0.75) * smooth_jaw)
        c = blend(c, rgb("#e8b990"), np.clip(-cav * 230, 0, 0.35))
        ox, oy, oz = og.T
        u = np.abs(ox) / 0.026
        top = 0.0092 * np.sqrt(np.clip(1 - u**1.8, 0, 1)) * (1 - 0.16 * gauss(ox, 0.0035))
        bot = 0.0115 * np.sqrt(np.clip(1 - u**2, 0, 1))
        lip = smooth(0.0012, -0.0012, np.where(oy > MOUTH_Y, oy - MOUTH_Y - top, MOUTH_Y - oy - bot)) * (oz > 0.135) * (u < 1.02)
        c = blend(c, rgb("#3a1712"), 0.85 * gauss(oy - MOUTH_Y, 0.0011) * (np.abs(ox) < 0.027) * (oz > 0.135))
        c = blend(c, rgb("#a85a47"), 0.6 * lip)
        for e, er in self.eyes:
            d = np.linalg.norm(q - e, axis=1) - er
            near = np.hypot(x - e[0], y - e[1]) < er * 1.35
            c = blend(c, rgb("#7d4634"), 0.35 * gauss(np.hypot((x - e[0]) / 1.3, y - e[1]), 0.016) * smooth(0.1, 0.12, z))
            up = (y - e[1]) > -0.001
            c = blend(c, rgb("#1d100b"), np.where(near & up, 0.95 * smooth(0.0021, 0.0008, d), 0))
            c = blend(c, rgb("#6b3427"), np.where(near & ~up, 0.6 * smooth(0.0016, 0.0006, d), 0))
        st = smooth(1.497, 1.482, y - 0.25 * np.maximum(0, ax - 0.03)) * smooth(1.385, 1.43, y) * smooth(0.0, 0.035, z)
        st = np.maximum(st, 0.7 * smooth(1.500, 1.490, y) * smooth(0.030, 0.018, ax) * smooth(1.480, 1.486, y) * (z > 0.12)) * (1 - lip)
        c = blend(c, rgb("#6b4a39"), 0.24 * relax(st, edges(o), 6) * (0.72 + 0.55 * noise(q * 900, 3)))
        # brows, painted: soft at the edge, thinning out towards the temple
        t = (ax - 0.0115) / 0.0425
        arch = 1.5537 + 0.0085 * np.sin(np.pi * np.clip(t * 0.72, 0, 1)) - 0.0050 * t**2 + 0.0010 * (x > 0)
        brow = smooth(1.0, 0.35, np.abs(y - arch) / (0.0050 * (1 - 0.6 * np.clip(t, 0, 1) ** 2))) * smooth(-0.04, 0.12, t) * smooth(1.04, 0.80, t) * (z > 0.05)
        c = blend(c, rgb("#5f3420"), 0.80 * brow * (0.7 + 0.5 * noise(np.stack([x * 260, (y - 0.5 * ax) * 900, z * 0], 1), 9)))
        H = hairline(x, y, z)
        c = blend(c, rgb("#5c2f1a"), 0.93 * smooth(-0.001, 0.007, H) * (y > 1.4))
        c = blend(c, rgb("#7d4128"), 0.45 * smooth(-0.017, -0.001, H) ** 1.5 * (y > 1.55) * (z > 0.03))  # the hair's shade on the brow
        paint(o, c)
        self.parts.append([o, None, "skin"])
        for i, (e, er) in enumerate(self.eyes):
            b = eyeball("eye", e, er * 0.99, gaze=(0.02 if i == 0 else -0.02, -0.01, 1), white="#ad9c8a", iris="#4d2b14", iris_size=0.51, pupil=0.50)
            paint(b, points(b), "orig")
            self.parts.append([b, None, f"eye{i}"])
        # the dark behind the lips, or the parting shows the trees behind the head
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=20, radius=1)
        b = bpy.context.object
        b.name = "mouth"
        set_points(b, points(b) * np.array([0.027, 0.008, 0.008]) + np.array([0, MOUTH_Y, 0.128]))
        paint(b, np.tile(rgb("#2a100c"), (len(points(b)), 1)))
        paint(b, points(b), "orig")
        self.parts.append([b, None, "mouth"])
        self.hair(o, H, n)

    HANDS = 2600

    def hands(self):
        """Forearms and hands: warm knuckles and fingertips, pale nails, a week of dirt in the creases."""
        named = lambda *k: self.w[:, [i for i, n in enumerate(self.names) if n[:4] in k or "hand" in k and n[0] == "f" and n[1].isdigit()]].sum(1)
        t, _ = self.arm_at(self.p0)
        arm, hand = named("fore", "hand"), named("hand")
        faces = [f for f in self.g["body"] if hand[f].mean() > 0.4 or t[f].min() > 1.12 and arm[f].mean() > 0.5]
        o = make("hands", self.p, faces)
        paint(o, self.p0[np.unique(np.concatenate([np.asarray(f) for f in faces]))], "orig")
        subdivide(o, 2)
        on = detail_hands(o, self.bones, 0.0008, 0.0005, 0.0006)
        q, og, cav = points(o), painted(o, "orig"), cavity(o, 8)
        FL = rgb("#c25c43")
        c = np.tile(rgb("#c98c66"), (len(q), 1))
        c = blend(c, rgb("#dca57c"), 0.35 * smooth(0.4, 0.75, fbm(q * 40, 62)))
        c = blend(c, rgb("#8c4a38"), np.clip(cav * 480, 0, 0.7))
        c = blend(c, rgb("#e2ae86"), 0.45 * on["cord"])
        c = blend(c, FL, np.clip(0.5 * on["knuckle"] + 0.38 * on["finger"] * smooth(2.3, 2.9, on["run"]), 0, 0.6))
        c = blend(c, rgb("#8a5240"), 0.22 * np.maximum(on["crease"], on["wrinkle"]))
        c = blend(c, rgb("#e6b99c"), 0.8 * on["nail"])
        c = blend(c, rgb("#7a4a38"), 0.7 * on["rim"])
        c = blend(c, rgb("#6b4630"), 0.22 * smooth(0.5, 0.8, fbm(q * 60, 61)) * (0.4 + on["finger"]))
        paint(o, c)
        self.parts.append([o, None, "hands"])

    def hair(self, o, H, hn):
        """One sculpted mass: a cap with big locks melted into it, combed and painted along each lock."""
        rng, hq = self.rng, points(o)
        keep = [tuple(f.vertices) for f in o.data.polygons]
        ragged = H + 0.008 * (noise(hq * 130, 5) - 0.5)
        keep = [f for f in keep if ragged[list(f)].min() > -0.001 and hq[f[0], 1] > 1.4]
        rise = 0.0012 + 0.0125 * smooth(0.0, 0.03, H) * (0.45 + 0.55 * smooth(1.50, 1.57, hq[:, 1]))
        front = smooth(-0.03, 0.06, hq[:, 2]) * smooth(1.580, 1.618, hq[:, 1]) * smooth(0.085, 0.05, np.abs(hq[:, 0]))
        rise = rise + 0.0130 * front  # the front stands up
        cap = make("cap", hq + hn * rise[:, None], keep)
        cs, locks, tone = Scalp(cap), [], []

        def add(r0, fl, L, lift, w, th, **kw):
            locks.append(comb(cs, r0, fl, L, lift, w, th, gap=-0.0015, shape=lock, cling=0.8, steps=24, tip=0.03, **kw))
            tone.append(rng.normal(0, 1))

        def down(q, n, t):
            f = q - np.array([0.01, 1.70, -0.03])
            f /= np.linalg.norm(f)
            return f * np.array([0.55, 1, 1]) + np.array([0, -0.7, -0.12])

        def aside(q, n, t):  # over the ear, not into it
            return np.array([0, -0.62 - 0.25 * t, -1.0])

        def swept(q, n, t):  # up off the brow, back and a little to the right
            return np.array([-0.20 + 3.0 * q[0], 1.15 - 1.9 * t, -1.0 + 0.1 * t])

        at = np.array([0, 1.565, 0.02])

        def root(phi, th):
            d = np.array([np.sin(phi) * np.sin(th), np.cos(th), np.cos(phi) * np.sin(th)])
            r = cs.t.ray_cast(Vector(at + d * 0.4), Vector(-d))[0]
            return np.array(r) if r is not None else np.zeros(3)

        # back and sides, from the nape up, each row over the last one's roots
        for th, num, L, w, lo in ((1.98, 15, 0.034, 0.0095, 104), (1.72, 17, 0.046, 0.0105, 84), (1.44, 18, 0.060, 0.0110, 56), (1.16, 17, 0.074, 0.0115, 56), (0.86, 15, 0.090, 0.0120, 60), (0.52, 11, 0.10, 0.0125, 75)):
            for i in range(num):
                r0 = root(np.radians(lo + (360 - 2 * lo) * (i + rng.uniform(-0.22, 0.22)) / (num - 1)), th + rng.normal(0, 0.05))
                if hairline(*r0) < 0.004:
                    continue
                a = rng.uniform(0.001, 0.0035)
                side = r0[2] > -0.012
                if side and r0[1] < 1.566:
                    continue
                room = max(0.020, (r0[1] - (1.560 if side else 1.484)) * (2.4 if side else 1.1))
                add(r0, aside if side else down, min(L, room) * rng.uniform(0.9, 1.15), lambda t: a * np.sin(np.pi * t), w * rng.uniform(0.8, 1.2), 0.0052, curl=rng.normal(0, 0.10))
        # the front stands up off the brow and falls back
        for dy, num, L, amp in ((0.000, 17, 0.080, 0.0035), (0.007, 15, 0.085, 0.0045), (0.012, 15, 0.095, 0.0055), (0.028, 13, 0.10, 0.0050), (0.048, 11, 0.10, 0.004), (0.066, 8, 0.095, 0.003)):
            for i in range(num):
                ph = np.radians(np.interp(i, [0, num - 1], [-58, 58]) + rng.normal(0, 2.5))
                d = np.array([np.sin(ph), 0, np.cos(ph)])
                y = np.interp(np.degrees(abs(ph)), [0, 25, 40, 47, 60], [1.584, 1.585, 1.588, 1.579, 1.566]) + dy + rng.normal(0, 0.0022)
                h = cs.t.ray_cast(Vector(np.array([0, y, 0.0]) + d * 0.4), Vector(-d))[0]
                if h is None:
                    continue
                a = amp * rng.uniform(0.75, 1.2) * (0.35 + 0.65 * np.cos(ph))
                add(h, swept, L * rng.uniform(0.9, 1.12), lambda t: a * np.sin(np.pi * min(1, 0.12 + t * 0.88)) ** 0.8, 0.0118 * rng.uniform(0.8, 1.25), 0.0058, curl=rng.normal(0, 0.10))
        # over the crown, front to back: what the game's camera looks down on
        def back(q, n, t):
            return np.array([-0.16 + 3.5 * q[0], -0.25 - 0.9 * smooth(0.0, -0.07, q[2]), -1.0])

        for k, z in enumerate((0.082, 0.062, 0.040, 0.018, -0.004, -0.026, -0.048, -0.066)):
            for i in range(9):
                x = (i - 4 + 0.5 * (k % 2)) * 0.0145 + rng.normal(0, 0.002)
                h = cs.t.ray_cast(Vector((x, 1.9, z + rng.normal(0, 0.004))), Vector((0, -1, 0)))[0]
                if h is not None and h[1] > 1.60:
                    a = rng.uniform(0.0020, 0.0048)
                    add(np.array(h), back, 0.070 * rng.uniform(0.85, 1.2), lambda t: a * np.sin(np.pi * min(1, 0.1 + t * 0.9)), 0.0112 * rng.uniform(0.8, 1.2), 0.0056, curl=rng.normal(0, 0.12))
        skin = tree(o)
        for way, w in (  # strands that got away: from the hairline down over the brow
            (((0.004, 1.601), (-0.004, 1.592), (-0.013, 1.580), (-0.019, 1.568), (-0.021, 1.561)), 0.0046),
            (((-0.012, 1.600), (-0.020, 1.590), (-0.027, 1.579), (-0.030, 1.571)), 0.0036),
            (((0.030, 1.600), (0.034, 1.590), (0.040, 1.579), (0.043, 1.570)), 0.0040),
            (((-0.040, 1.602), (-0.045, 1.591), (-0.049, 1.578), (-0.049, 1.563), (-0.046, 1.553)), 0.0050),
            (((-0.030, 1.602), (-0.036, 1.593), (-0.040, 1.584), (-0.042, 1.577)), 0.0032),
            (((0.016, 1.601), (0.017, 1.592), (0.021, 1.583), (0.022, 1.576)), 0.0030),
            (((0.050, 1.600), (0.055, 1.588), (0.059, 1.574), (0.060, 1.562)), 0.0044),
        ):
            path = curve_through(np.array(way), 14)
            hit = [skin.ray_cast(Vector((a, b, 0.4)), Vector((0, 0, -1)))[:2] for a, b in path]
            t = np.linspace(0, 1, 14)
            path = np.array([np.array(h) + np.array(n) * g for (h, n), g in zip(hit, np.interp(t, (0, 0.35, 1), (0.007, 0.0060, 0.0024)))])
            taper = np.interp(t, (0, 0.45, 1), (1, 0.85, 0.22))
            locks.append(lock(path, np.array([n for _, n in hit]), w * taper, 0.0034 * taper))
            tone.append(0.6)

        apply(cap, "SOLIDIFY", thickness=0.012, offset=-1)
        q, f = [points(cap)], [tuple(p.vertices) for p in cap.data.polygons]
        for p, lf, _ in locks:
            k = sum(len(a) for a in q)
            q.append(p)
            f += [tuple(i + k for i in a) for a in lf]
        bpy.data.objects.remove(cap)
        h = make("hair", np.concatenate(q), f)
        apply(h, "REMESH", mode="VOXEL", voxel_size=0.0011)
        for grow in (0.0018, -0.0018):  # grown, melted and shrunk again: closes pinholes and slits between locks
            set_points(h, points(h) + normals(h) * grow)
            apply(h, "REMESH", mode="VOXEL", voxel_size=0.0011)
        set_points(h, relax(points(h), edges(h), 3))
        # what lies inside the head is never seen
        q, sc = points(h), Scalp(o)
        deep = np.array([(v - a) @ b for v in q for a, b in (sc.on(v),)]) < -0.0008
        h2 = make("hair", q, [tuple(p.vertices) for p in h.data.polygons if not deep[list(p.vertices)].all()])
        bpy.data.objects.remove(h)
        h = h2
        keep_biggest(h)  # crumbs too small to have a normal
        # paint along the lock each point belongs to: dark at the root, warm at the tip
        lq, uv = np.concatenate([p for p, _, _ in locks]), np.concatenate([u for _, _, u in locks])
        faces, own = [], np.concatenate([np.full(len(p), i) for i, (p, _, _) in enumerate(locks)])
        for (p, lf, _), k in zip(locks, np.cumsum([0] + [len(p) for p, _, _ in locks])):
            faces += [tuple(i + k for i in a) for a in lf if len(a) == 4]
        near, q = BVHTree.FromPolygons([tuple(v) for v in lq], faces), points(h)
        i = np.array([faces[near.find_nearest(Vector(v))[2]] for v in q])
        k = 1 / (((lq[i] - q[:, None]) ** 2).sum(2) + 1e-8)
        u, t = ((uv[i] * k[..., None]).sum(1) / k.sum(1)[:, None]).T
        seed = own[i[:, 0]]
        fine = fbm(np.stack([u * 4 + seed * 7.3, t * 1.2, seed * 1.7], 1), 13) - 0.5
        cav = relax(cavity(h, 8), edges(h), 2)
        k = np.clip(0.16 + 0.62 * t + 0.12 * np.array(tone)[seed] + 0.95 * fine - 0.16 * u**2, 0, 1)
        c = blend(np.tile(rgb("#47210f"), (len(q), 1)), rgb("#7a3f1d"), smooth(0.05, 0.5, k))
        c = blend(c, rgb("#b87236"), 0.9 * smooth(0.5, 0.95, k))
        c = blend(c, rgb("#2b120a"), np.clip(cav * 300, 0, 0.75))
        c = blend(c, rgb("#c07a3c"), np.clip(-cav * 160, 0, 0.35))
        paint(h, c)
        paint(h, q, "orig")
        self.parts.append([h, None, "hair"])

    # --- clothes -----------------------------------------------------------------------------------
    def clothes(self, folder, only=None):
        body = make("hit", self.dress(self.p, self.w), self.g["body"])
        subdivide(body, 1)
        ns = lambda q, f, k: fbm(q * f, k, 3) - 0.5
        sleeve = lambda q: self.arm_at(q)[0]

        def tee(q):
            x, y, z = q.T
            neck = (y > 1.40) | (z > 0) & (np.hypot(x / 0.066, (y - 1.40) / 0.088) < 1)
            return ~neck & (y > 0.932) & (sleeve(q) == 0) & (np.abs(x) < 0.125) & (z > -0.01 - 0.5 * smooth(1.33, 1.36, y))

        def shirt(q):
            x, y, z = q.T
            gap = 0.030 + 0.13 * np.maximum(0, 1.24 - y) + 0.05 * np.maximum(0, y - 1.3)
            front = (z > 0.03) & (np.abs(x + 0.004) < gap) & (y < 1.45)
            neck = (y > 1.392 + 0.030 * smooth(0.04, -0.03, z)) & (np.abs(x) < 0.088) | (y > 1.435) & (np.abs(x) < 0.13)
            tail = 0.795 + 0.03 * np.abs(np.sin(np.arctan2(x, z)))  # tails front and back, high at the sides
            return ~front & ~neck & (y > tail) & (sleeve(q) < 1.33)

        def trousers(q):
            x, y, z = q.T
            return (y < 0.965) & (y > 0.158 + 0.010 * ns(q, 20, 9)) & (np.abs(x) < 0.31)

        garments = {
            "tee": (tee, 0.008, (), 0.010, 1.0, -0.03, 0.004),
            "shirt": (shirt, 0.018, (((0, 0.87, 0.012), (0.155, 0.19, 0.116)),), 0.0135, 4, -0.05, 0.011),
            "trousers": (trousers, 0.011, (), 0.011, 5, -0.07, 0.005),
        }

        def fall(name):
            keep, off, extra, vox, stiff, shrink, gap = garments[name]
            o = self.cut(name, keep, lambda q: off + (0.007 * gauss(np.hypot(np.abs(q[:, 0]) - 0.175, q[:, 1] - 1.35), 0.06) if name == "shirt" else 0 * q[:, 0]), vox, extra)
            rest = points(o)
            F = [tuple(f.vertices) for f in o.data.polygons]
            rest = smooth_rim(rest, F, np.ones(len(rest), bool), 24)
            w = relax(self.weights(rest), edges(o), 6)
            set_points(o, self.dress(rest, w))
            y = rest[:, 1]
            pin = {"tee": np.maximum(smooth(1.275, 1.30, y), smooth(0.098, 0.115, np.abs(rest[:, 0]))), "shirt": 0.7 * smooth(1.355, 1.385, y) * (np.abs(rest[:, 0]) < 0.12), "trousers": smooth(0.93, 0.95, y)}[name]
            print(name, len(rest), flush=True)
            drape(o, body, 28, pin, gap, stiff, 0.3, shrink, selfhit=False)
            return o, rest, F

        if only:
            o, rest, F = fall(only)
            np.savez(os.path.join(folder, f"player-{only}.npz"), q=points(o), rest=rest, F=np.array([list(f) + [-1] * (4 - len(f)) for f in F]))
            return
        done = lambda n: os.environ.get("REUSE") and os.path.exists(os.path.join(folder, f"player-{n}.npz"))
        jobs = [subprocess.Popen([sys.executable, os.path.abspath(__file__), folder, n], stdout=subprocess.DEVNULL) for n in garments if not done(n)]
        assert all(j.wait() == 0 for j in jobs), "a garment failed"
        self.still("boots", lambda q: q[:, 1] < 0.195 + 0.01 * (q[:, 2] < -0.02), lambda q: 0.0085 + 0.003 * smooth(0.10, 0.04, q[:, 1]) + 0.006 * smooth(0.024, 0.018, q[:, 1]) + 0.004 * smooth(0.165, 0.18, q[:, 1]), 0.0055)
        shaft = Scalp(self.parts[-1][0])
        self.laces()
        for name in garments:
            d = np.load(os.path.join(folder, f"player-{name}.npz"))
            o = make(name, d["q"], [[i for i in f if i >= 0] for f in d["F"].tolist()])
            if name == "trousers":
                q, low = points(o), d["rest"][:, 1]
                for _ in range(3):  # over the boots, all the way round
                    for i in np.flatnonzero(low < 0.235):
                        q[i] = shaft.outside(q[i], 0.0085)
                    k = smooth(0.26, 0.22, low)[:, None]
                    q = q * (1 - k) + relax(q, edges(o), 2) * k
                x, y, z = d["rest"].T
                k = (gauss(x, 0.05) * gauss(y - 0.83, 0.055) * smooth(0.0, 0.05, z))[:, None]
                set_points(o, q * (1 - k) + relax(q, edges(o), 60) * k)
            if name == "shirt":  # the sleeve goes in under the rolled cuff, and ends there
                t, sc = sleeve(d["rest"]), Scalp(body)
                k, q = smooth(1.06, 1.16, t) * (t > 0), points(o)
                for i in np.flatnonzero(k > 0):
                    at, n = sc.on(q[i])
                    lift = (q[i] - at) @ n
                    q[i] += n * k[i] * (min(max(lift, 0.004), 0.009) - lift)
                o2 = make(name, q, [tuple(f.vertices) for f in o.data.polygons if t[list(f.vertices)].max() < 1.25])
                rest = d["rest"][np.unique(np.concatenate([list(f.vertices) for f in o.data.polygons if t[list(f.vertices)].max() < 1.25]))]
                bpy.data.objects.remove(o)
                o = o2
            else:
                rest = d["rest"]
            paint(o, rest, "orig")
            self.finish(o, name)
            self.parts.append([o, "done", name])
            if name == "shirt":  # one clean layer, for what lies on it
                self.shell = make("shell", d["q"], [[i for i in f if i >= 0] for f in d["F"].tolist()])
        self.cuffs()
        self.collar("shirt", self.dress, "collar")
        self.pack()
        bpy.data.objects.remove(body)

    def still(self, name, keep, off, vox):
        """A piece that keeps its cut: no cloth simulation. It may be a pair."""
        o = make(name, self.p, self.g["body"])
        set_points(o, points(o) + normals(o) * off(points(o))[:, None])
        o = apply(o, "REMESH", mode="VOXEL", voxel_size=vox)
        q = relax(points(o), edges(o), 5)
        if name == "boots":
            q[:, 1] = np.maximum(q[:, 1], -0.012)
        good = keep(q)
        F = [tuple(f.vertices) for f in o.data.polygons]
        F = [f for f in F if good[list(f)].all()]
        bpy.data.objects.remove(o)
        q = smooth_rim(q, F, np.ones(len(q), bool), 8)
        o = make(name, q, F)
        q = points(o)
        paint(o, q, "orig")
        set_points(o, self.dress(q))
        self.finish(o, name)
        self.parts.append([o, "done", name])

    def cuffs(self):
        """Sleeves rolled twice: one band each, whose section turns in at both ends, so that no layer can cross another."""
        body = make("arm", self.p, self.g["body"])
        t = tree(body)
        profile = np.array([(1.340, 3), (1.372, 5), (1.392, 9), (1.398, 14), (1.390, 19), (1.360, 22), (1.326, 22.5), (1.314, 21.8), (1.302, 23.5), (1.270, 25.5), (1.215, 25.5), (1.180, 22), (1.168, 16), (1.172, 9), (1.190, 4)], float)
        way = curve_through(profile, 34)
        n, Q, F = 64, [], []
        for side in "lr":
            e, w = (np.array(self.bones[f"{b}.{side}"][0]) for b in ("fore", "hand"))
            ax = (w - e) / np.linalg.norm(w - e)
            u = np.array([0, 0.2, -1.0])
            u -= (u @ ax) * ax
            u /= np.linalg.norm(u)
            v = np.cross(ax, u)
            rings = []
            for at in np.linspace(1.15, 1.42, 10):  # how thick the arm is under it, smoothed
                c, r = e + (at - 1) * (w - e), []
                for a in np.arange(n) * 2 * np.pi / n:
                    d = np.cos(a) * u + np.sin(a) * v
                    hit = t.ray_cast(Vector(c), Vector(d))[3]
                    r.append(min(hit or 0.06, 0.06))
                for _ in range(12):
                    r = [(r[k - 1] + 2 * r[k] + r[(k + 1) % n]) / 4 for k in range(n)]
                rings.append(r)
            rings, base = np.array(rings), sum(len(q) for q in Q)
            a = np.arange(n) * 2 * np.pi / n
            for at, off in way:
                skew = at + 0.016 * np.sin(a + 1) + 0.008 * np.sin(2 * a)  # rolled by hand
                r = np.array([np.interp(at, np.linspace(1.15, 1.42, 10), rings[:, k]) for k in range(n)])
                r = r + off / 1000 * (1 + 0.10 * np.sin(3 * a + at * 9) + 0.06 * np.sin(5 * a + 2))
                Q.append(e + (skew - 1)[:, None] * (w - e) + r[:, None] * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v))
            for i in range(len(way) - 1):
                for k in range(n):
                    b = [base + i * n + k, base + i * n + (k + 1) % n, base + (i + 1) * n + (k + 1) % n, base + (i + 1) * n + k]
                    F.append(tuple(b))
        bpy.data.objects.remove(body)
        q = np.concatenate(Q)
        o = make("cuffs", q, F)
        # facing out: the middle of the band must look away from the arm
        mid = 20 * n
        out = normals(o)[mid] @ (q[mid] - q[mid : mid + n].mean(0))
        if out < 0:
            o.data.flip_normals()
        paint(o, q, "orig")
        set_points(o, self.dress(q))
        self.finish(o, "cuffs")
        self.parts.append([o, "done", "cuffs"])

    def laces(self):
        boots = Scalp(self.parts[-1][0])
        T = []
        for side in (1, -1):
            at = lambda x, y, z: self.dress(np.array([[x * side, y, z]]))[0]
            for i in range(5):  # only as far up as the trousers leave the boot bare
                t = 0.14 * i
                for s in (1, -1):
                    a, e = at(0.220 - s * 0.021, 0.080 + 0.070 * t, 0.10 - 0.045 * t), at(0.220 + s * 0.021, 0.092 + 0.070 * t, 0.095 - 0.045 * t)
                    T.append(rope([boots.outside(a + (e - a) * u + np.array([0, 0.004, 0.014]) * u * (1 - u) * 4, 0.0004) for u in np.linspace(0, 1, 5)], 0.0027, 3))
        l = strip_object("laces-low", T, lambda i: 0, len(LACES))
        q = points(l)  # they move with the shin and foot
        rest = np.where(q[:, :1] > 0, [[0.22, 0.12, 0.07]], [[-0.22, 0.12, 0.07]])
        paint(l, rest, "orig")
        self.parts.append([l, "done", "laces"])

    def pack(self):
        """A small canvas rucksack, a rolled blanket under it, and leather straps."""
        shirt = Scalp(self.shell)
        back = points(self.shell)
        back = back[(np.abs(back[:, 0]) < 0.09) & (back[:, 1] > 1.12) & (back[:, 1] < 1.42), 2].min()
        bpy.data.objects.remove(self.shell)
        zb = back + 0.022

        def home(q):
            """Where it would be in the sculpt's pose, for weights. What hangs on the pack is one stiff piece."""
            stiff = smooth(zb + 0.045, zb + 0.005, q[:, 2])[:, None]
            return (q - SHIFT) / SIZE * (1 - stiff) + np.array([0, 1.20, -0.085]) * stiff


        def box(name, at, size, round_, cut=6, puff=0.0):
            bpy.ops.mesh.primitive_cube_add(size=1)
            o = bpy.context.object
            o.name = name
            set_points(o, points(o) * np.array(size))
            apply(o, "BEVEL", width=round_, segments=4, limit_method="NONE")
            apply(o, "REMESH", mode="VOXEL", voxel_size=min(size) / 14 if min(size) > 0.03 else 0.0028)
            q = points(o)
            u = q / (np.array(size) / 2)
            bulge = np.clip(1 - u**2, 0, 1)
            q = q + np.stack([np.sign(q[:, 0]) * puff * bulge[:, 1] * bulge[:, 2], 0 * u[:, 0], np.sign(q[:, 2]) * puff * bulge[:, 0] * bulge[:, 1]], 1)
            set_points(o, q + np.array(at))
            return o

        def wear(o, kind, col, deep, light, sag=0.003, f=26, seams=()):
            subdivide(o, 1)
            q, n = points(o), normals(o)
            q = q + n * (sag * 2 * (fbm(q * np.array([f, f * 0.6, f]), 81, 3) - 0.5))[:, None]
            set_points(o, q)
            cav, wide = cavity(o, 5), cavity(o, 24)
            c = np.tile(rgb(col), (len(q), 1))
            c = blend(c, rgb(light), 0.35 * smooth(0.4, 0.75, fbm(q * 17, 82)))
            c = blend(c, rgb(deep), np.clip(cav * 420 + wide * 60, 0, 0.8))
            c = blend(c, rgb(light), np.clip(-cav * 420 - wide * 60, 0, 0.75))
            for line in seams:
                d = line(q)
                c = blend(c, rgb(deep), 0.7 * gauss(d, 0.0016))
                c = blend(c, rgb(light), 0.6 * gauss(np.abs(d) - 0.0045, 0.0012))
            c = blend(c, rgb("#3b2a1c"), 0.5 * smooth(0.55, 0.8, fbm(q * 11, 83)) + 0.35 * smooth(1.16, 1.02, q[:, 1]))
            c *= (0.88 + 0.24 * noise(q * 700, 84))[:, None]
            paint(o, c)
            paint(o, home(q), "orig")
            return o

        canvas = ("#a57a35", "#4c3414", "#d8ae63")
        hide = ("#5b3018", "#241009", "#9a5c30")
        bag = wear(box("bag", (0, 1.228, zb - 0.045), (0.250, 0.300, 0.125), 0.035, puff=0.018), "bag", *canvas, sag=0.006, seams=(lambda q: np.where(q[:, 2] < zb - 0.05, np.abs(q[:, 0]) - 0.098, 1),))
        flap = box("flap", (0, 1.352, zb - 0.052), (0.262, 0.062, 0.150), 0.028, puff=0.01)
        q = points(flap)
        front = smooth(zb - 0.09, zb - 0.12, q[:, 2])
        q[:, 1] -= 0.075 * front * smooth(1.37, 1.33, q[:, 1]) * (0.8 + 0.2 * np.cos(q[:, 0] * 24))
        q[:, 1] += 0.012 * gauss(q[:, 0], 0.07)
        q[:, 2] -= 0.010 * front
        set_points(flap, q)
        wear(flap, "flap", "#96692b", canvas[1], canvas[2], sag=0.005, seams=(lambda q: np.where(q[:, 2] < zb - 0.1, q[:, 1] - 1.272, 1),))
        pocket = wear(box("pocket", (0, 1.150, zb - 0.121), (0.160, 0.115, 0.048), 0.018, puff=0.01), "pocket", *canvas, sag=0.004, seams=(lambda q: np.where(q[:, 2] < zb - 0.13, q[:, 1] - 1.182, 1),))
        sides = [wear(box("side", (s * 0.139, 1.160, zb - 0.045), (0.044, 0.130, 0.085), 0.018, puff=0.008), "side", *canvas, sag=0.004) for s in (1, -1)]
        bag = join([bag, flap, pocket, *sides], "bag")
        self.parts.append([bag, "done", "bag"])
        # the blanket: a spiral seen at the ends
        bpy.ops.mesh.primitive_cylinder_add(radius=0.052, depth=0.31, vertices=48, rotation=(0, math.pi / 2, 0))
        roll = bpy.context.object
        bpy.ops.object.transform_apply(rotation=True)
        apply(roll, "BEVEL", width=0.012, segments=3)
        apply(roll, "REMESH", mode="VOXEL", voxel_size=0.006)
        subdivide(roll, 1)
        q = points(roll)
        r, th = np.hypot(q[:, 1], q[:, 2]), np.arctan2(q[:, 1], q[:, 2])
        end = np.abs(q[:, 0]) > 0.146
        coil = np.cos((r / 0.0105 - th / (2 * np.pi)) * 2 * np.pi)
        q[:, 0] += np.sign(q[:, 0]) * end * 0.0028 * coil
        tight = gauss(np.abs(q[:, 0]) - 0.082, 0.016)
        q[:, 1:] *= (1 - 0.13 * tight + 0.035 * (noise(q * np.array([60, 14, 14]), 85) - 0.5))[:, None]
        c = np.tile(rgb("#2f6a68"), (len(q), 1))
        c = blend(c, rgb("#d6c79a"), 0.85 * (smooth(0.007, 0.0055, np.abs(np.abs(q[:, 0]) - 0.118)) + smooth(0.0035, 0.0025, np.abs(np.abs(q[:, 0]) - 0.104))))
        c = blend(c, rgb("#122e30"), 0.75 * np.where(end, smooth(0.2, -0.7, coil), 0) + 0.5 * tight)
        c = blend(c, rgb("#5f9a90"), 0.35 * smooth(0.5, 0.8, fbm(q * 40, 86)))
        c *= (0.8 + 0.4 * noise(q * 500, 87))[:, None]
        q = q + np.array([0, 1.030, zb - 0.055])
        set_points(roll, q)
        paint(roll, c)
        paint(roll, home(q), "orig")
        roll.data.shade_smooth()
        self.parts.append([roll, "done", "roll"])
        # leather
        L = []

        def strap(path, w, t, up=None, rest=None):
            path = np.array(path)
            P, Q, _ = ribbon(path, np.tile([0, 0, -1.0], (len(path), 1)) if up is None else up, np.full(len(path), w), np.full(len(path), t), 0.4)
            o = make("strap", P, Q)
            bpy.context.view_layer.objects.active = o
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(o.data)
            bm.free()
            subdivide(o, 1)
            wear(o, "strap", *hide, sag=0.0008, f=60)
            L.append(o)

        for s in (1, -1):
            for x, y0, y1 in ((0.062, 1.36, 1.205),):  # the flap's buckled straps
                ys = np.linspace(y0, y1, 7)
                strap([[s * x, y, zb - 0.137 - 0.009 * np.sin(np.pi * (y0 - y) / (y0 - y1)) + 0.014 * smooth(1.335, 1.365, y)] for y in ys], 0.0095, 0.004)
            th = np.linspace(0, 2 * np.pi, 15)
            strap([[s * 0.082, 1.030 + 0.050 * np.sin(k), zb - 0.055 + 0.050 * np.cos(k)] for k in th], 0.009, 0.004, up=np.stack([0 * th, np.sin(th), np.cos(th)], 1))
            # over the shoulder, down the chest, back under the arm
            way = np.array([[0.060, 1.375, -0.125], [0.078, 1.440, -0.060], [0.092, 1.470, 0.020], [0.096, 1.440, 0.090], [0.098, 1.370, 0.150], [0.103, 1.280, 0.175], [0.112, 1.190, 0.170], [0.135, 1.120, 0.120], [0.150, 1.085, 0.040], [0.140, 1.075, -0.050], [0.112, 1.090, -0.130]])
            fine = np.stack([np.interp(np.linspace(0, 10, 41), range(11), way[:, i]) for i in range(3)], 1)
            fine[:, 0] *= s
            ends = smooth(-0.06, -0.125, fine[:, 2])
            fine[:, 2] = fine[:, 2] * (1 - ends) + (zb - 0.002) * ends
            for _ in range(4):
                fine[1:-1] = (fine[:-2] + fine[2:]) / 2
            out, up = [], []
            for i, v in enumerate(fine):
                loc, n = shirt.on(v)
                inside = 2 < i < 38
                out.append(loc + n * 0.0075 if inside else v)
                up.append(n)
            out, up = np.array(out), np.array(up)
            for i in range(24):
                if i % 3 == 0:  # taut, but never through the shirt
                    out[3:38] = [shirt.outside(v, 0.0065) for v in out[3:38]]
                out[1:-1] = out[1:-1] * 0.5 + (out[:-2] + out[2:]) / 4
                up[1:-1] = up[1:-1] * 0.5 + (up[:-2] + up[2:]) / 4
            strap(out + up * 0.002, 0.0215, 0.0060, up=up)
        straps = join(L, "straps")
        self.parts.append([straps, "done", "straps"])

    LOOK = {
        "tee": ("#d8c9a8", "#f0e6cc", "#8a7552", "#8d7857"),
        "shirt": ("#767676", "#b4b0aa", "#1e1c20", "#5c5148"),
        "cuffs": ("#7e7e7c", "#b4b0aa", "#1e1c20", "#5c5148"),
        "collar": ("#7e7e7c", "#b4b0aa", "#1e1c20", "#5c5148"),
        "trousers": ("#5a5b35", "#8b8a58", "#25271a", "#4f4029"),
        "boots": ("#74401f", "#b0713c", "#2c150b", "#4a3423"),
    }

    def finish(self, o, kind):
        subdivide(o, 1)
        q, og, n = points(o), painted(o, "orig"), normals(o)
        ox, oy, oz = og.T
        F = [tuple(f.vertices) for f in o.data.polygons]
        rim = rim_edges(F)
        d = cKDTree(q[np.unique(rim)]).query(q)[0] if len(rim) else np.full(len(q), 1.0)
        cav = cavity(o, 14)
        q = q - n * np.clip(cav, -0.004, 0.004)[:, None] * 0.35
        if kind != "boots":
            q = q + n * (0.0010 * (fbm(og * np.array([55, 90, 55]), 40, 3) - 0.5) * 2)[:, None]
            q = q + n * (0.0016 * gauss(d - 0.002, 0.003))[:, None]  # a turned hem
        if kind == "trousers":  # where the cloth breaks: behind the knee, at the groin, over the boot
            break_ = gauss(oy - 0.47, 0.075) + 0.9 * smooth(0.34, 0.20, oy) + 0.7 * gauss(oy - 0.84, 0.05) * smooth(0.05, 0.09, np.abs(ox))
            fold = fbm(np.stack([ox * 15, oy * 46 + np.abs(ox) * 24 * np.sign(oz + 0.02), oz * 15], 1), 44, 2)
            q = q + n * (0.012 * break_ * (np.abs(fold - 0.5) * -2 + 0.35))[:, None]
            q = q + n * (0.0035 * smooth(0.0215, 0.0195, np.abs(oy - 0.938)))[:, None]
        set_points(o, q)
        cav, wide = cavity(o, 5), cavity(o, 24)
        base, light, deep, dirt = self.LOOK[kind]
        c = np.tile(rgb(base), (len(q), 1))
        c = blend(c, rgb(light), 0.2 * smooth(0.35, 0.8, fbm(og * 13, 50)))
        c = blend(c, rgb(deep), np.clip(cav * 420 + wide * 70, 0, 0.72))
        c = blend(c, rgb(light), np.clip(-cav * 330 - wide * 45, 0, 0.55))
        hem = 0.009 if kind != "boots" else 0.006
        c = blend(c, rgb(deep), 0.5 * gauss(d - hem, 0.0014))
        c = blend(c, rgb(light), 0.35 * smooth(hem, 0.002, d))
        for line in self.lines(kind, og):
            c = blend(c, rgb(deep), 0.7 * gauss(line, 0.0016))
            c = blend(c, rgb(light), 0.5 * gauss(np.abs(line) - 0.0048, 0.0012) * (np.sin((oy + ox * 0.7 + oz) * 1000) > -0.3))
        if kind == "trousers":
            c = blend(c, rgb(dirt), 0.75 * smooth(0.50, 0.13, oy) * (0.3 + fbm(og * 14, 52)))
            c = blend(c, rgb(light), 0.35 * gauss(np.hypot(np.abs(ox) - 0.155, oy - 0.47), 0.055) * (oz > 0))
            belt = smooth(0.0215, 0.0200, np.abs(oy - 0.938))
            c = blend(c, blend(np.tile(rgb("#4d2a16"), (len(q), 1)), rgb("#8a5530"), smooth(0.4, 0.8, fbm(og * 40, 58))), belt)
            buckle = np.maximum(np.abs(ox) / 0.024, np.abs(oy - 0.938) / 0.019)
            c = blend(c, rgb("#d8b468"), (oz > 0) * smooth(1.05, 0.98, buckle) * smooth(0.62, 0.7, buckle))
        if kind == "boots":
            c = blend(c, rgb("#a9713f"), 0.45 * smooth(0.09, 0.16, oz) * smooth(0.02, 0.05, oy))
            c = blend(c, rgb(dirt), 0.75 * smooth(0.075, 0.025, oy) * (0.4 + 0.9 * fbm(og * 30, 53)))
            c = blend(c, rgb("#17110d"), smooth(0.024, 0.021, oy))
            c = blend(c, rgb("#c39a62"), 0.75 * gauss(oy - 0.0268, 0.0014))
        c *= (0.88 + 0.24 * noise(og * 640, 51))[:, None]
        thick = {"tee": 0.0022, "shirt": 0.003, "cuffs": 0.006, "collar": 0.003, "trousers": 0.0035, "boots": 0.005}[kind]
        N = len(q)
        inner = q - normals(o) * thick
        reach = {"collar": 9, "shirt": 0.05, "cuffs": 0.02}.get(kind, 0.03)
        FF = F + [tuple(N + i for i in reversed(f)) for f in F if kind != "cuffs" and d[list(f)].min() < reach]
        have = {(f[i], f[(i + 1) % len(f)]) for f in F for i in range(len(f))}
        for a, b in rim if kind != "cuffs" else ():
            if (a, b) not in have:
                a, b = b, a
            FF.append((b, a, a + N, b + N))
        o2 = make(kind, np.concatenate([q, inner]), FF)
        used = np.unique(np.concatenate([np.asarray(f) for f in FF]))
        paint(o2, np.concatenate([og, og])[used], "orig")
        paint(o2, np.concatenate([c, c * 0.4])[used])
        old = o.data
        o.data = o2.data
        bpy.data.objects.remove(o2)
        bpy.data.meshes.remove(old)

    def lines(self, kind, og):
        x, y, z = og.T
        ax = np.abs(x)
        if kind == "shirt":
            body = self.arm_at(og)[0] == 0
            yield np.where((z < 0.0) & body, y - 1.31, 1)
            yield np.where((ax > 0.150) & (y > 1.2), ax - 0.170, 1)
            edge = 0.030 + 0.13 * np.maximum(0, 1.24 - y) + 0.05 * np.maximum(0, y - 1.3)
            yield np.where((z > 0.03) & body, ax - edge - 0.026, 1)
            yield np.where((z > 0.03) & body, np.maximum(np.abs(ax - 0.103) - 0.033, np.abs(y - 1.205) - 0.040), 1)
        elif kind == "trousers":
            yield np.where(y < 0.86, z - 0.012, 1)
            yield np.where((z > 0) & (y > 0.845), x + 0.004, 1)
            yield np.where((z > 0) & (y > 0.86) & (x > 0), x - 0.028, 1)
            yield np.where((z > 0.0) & (y > 0.80), ax - 0.135 - 0.25 * (0.93 - y), 1)
            yield np.where((ax > 0.17) & (y > 0.45), np.maximum(np.abs(z - 0.01) - 0.052, np.abs(y - 0.615) - 0.065), 1)
            yield np.where((ax > 0.17) & (np.abs(z - 0.01) < 0.052), y - 0.655, 1)
            yield np.where((z < 0) & (y > 0.70), np.maximum(np.abs(ax - 0.09) - 0.042, np.abs(y - 0.81) - 0.05), 1)
        elif kind == "boots":
            yield np.where(z > 0.075, y - 0.060 - 0.6 * (z - 0.10), 1)
            yield np.where(z < 0.0, y - 0.075, 1)
            yield y - 0.172


TRIS = dict(hands=2600, skin=3500, eye0=150, eye1=150, mouth=60, hair=5200, tee=500, shirt=2900, cuffs=900, collar=600, trousers=1950, boots=1500, bag=1500, roll=450, straps=700)
JOINT = {"hips": "Hips", "belly": "Abdomen", "neck": "Neck", "head": "Head", "clav": "Shoulder", "arm": "UpperArm", "fore": "LowerArm", "hand": "Hand", "thigh": "UpperLeg", "shin": "LowerLeg", "foot": "Foot"}


def bind(H, data):
    """Takes the baked model back to the game's rest pose and gives it the game's joints."""
    q, n, og = (np.array(data[k]).reshape(-1, 3) for k in ("position", "normal", "orig"))
    w = H.weights(og)
    mats = np.tensordot(w, np.stack([H.E[b] for b in H.names]), axes=(1, 0))
    t = np.linalg.solve(mats[:, :3, :3], (q - mats[:, :3, 3])[..., None])[..., 0]
    nt = np.einsum("nji,nj->ni", mats[:, :3, :3], n)
    nt /= np.linalg.norm(nt, axis=1)[:, None]
    names, cols = [], []
    for i, b in enumerate(H.names):
        side = b.split(".")[1].upper() if "." in b else ""
        k = b.split(".")[0]
        if k == "chest":
            up = smooth(1.156, 1.266, og[:, 1])
            for nm, share in (("Torso", 1 - up), ("Chest", up)):
                names.append(nm)
                cols.append(w[:, i] * share)
            continue
        nm = f"{FINGER[k[:2]]}{int(k[2]) + 1}" if k[:2] in FINGER else JOINT[k]
        names.append(nm + ("." + side if side else ""))
        cols.append(w[:, i])
    W = np.stack(cols, 1)
    top = np.argsort(-W, axis=1)[:, :4]
    v = np.take_along_axis(W, top, 1)
    v /= v.sum(1)[:, None]
    data.update(position=t.round(5).ravel().tolist(), normal=nt.round(4).ravel().tolist(), joints=names, skin=top.ravel().tolist(), weights=v.round(4).ravel().tolist())
    del data["orig"]
    print("height", t[:, 1].min().round(3), t[:, 1].max().round(3))
    return data


if __name__ == "__main__":
    folder, *rest = sys.argv[1:]
    reset()
    H = Player()
    if rest:
        H.clothes(folder, rest[0])
        sys.exit()
    H.body()
    H.hands()
    H.clothes(folder)
    for o, w, _ in H.parts:
        if w is None:
            og = painted(o, "orig")
            set_points(o, H.dress(points(o), H.weights(og)))
    import bake

    strips = [o for o, _, _ in H.parts if o.get("strip")]
    pairs = [(o, bake.lighten(o, TRIS[k], k + "-low")) for o, _, k in H.parts if o not in strips]
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(folder, "player.blend"))
    lows = [l for _, l in pairs]
    face = lambda c: 1.9 if c[1] > 1.5 and c[2] > 0.06 else 1.0 if c[1] > 1.4 else 1.15
    scales = {"skin-low": face, "hands-low": 1.5, "eye0-low": 1.8, "eye1-low": 1.8, "mouth-low": 0.4, "hair-low": 0.8, "roll-low": 0.8, "bag-low": 0.9}
    flannel = lambda og, c: plaid(og, c, H.arm_at)
    data = bake.bake(pairs, folder, "player", 2048, scales=scales, strips=strips, rows=LACES, reach={None: 0.012, "skin-low": 0.009, "hands-low": 0.005, "cuffs-low": 0.0035, "shirt-low": 0.009}, relief=1024, texels={**{k + "-low": flannel for k in ("shirt", "cuffs", "collar")}, "skin-low": lips}, keep="orig", clear=("eye0-low", "eye1-low"))
    with open(os.path.join(folder, "player.json"), "w") as f:
        json.dump(bind(H, data), f)
    lows += strips
    for o in list(bpy.context.scene.objects):
        o.hide_render = o not in lows
    bake.show(lows, folder, "player")
    turnaround(os.path.join(folder, "player.png"), [0, 0.93, 0.03], 4.0, yaws=(0, 40, 90, 180), size=(480, 760), samples=8)
    turnaround(os.path.join(folder, "player-face.png"), [0, 1.62, 0.05], 0.95, yaws=(0, 40, 90, 180), size=(520, 640), samples=12)
