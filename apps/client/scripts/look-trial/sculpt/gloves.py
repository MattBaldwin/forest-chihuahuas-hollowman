"""Work gloves for the player's hands (#155): stiff leather with a flared cuff, sculpted over the very hands of
`player.py` and hung from the same joints with the same weights, so every grip of the bare hands is theirs too.

`python gloves.py <folder>` leaves `gloves.json` and its two textures there, for `build-figures.ts`."""
import json
import os
import sys

from player import *
from hands import both, on_finger, tendons
from player import LOOSE, bent, finish, jointed

TRIANGLES = 4400
#: Where along the arm (1 elbow, 2 wrist) the cuff ends, where its hem is widest, and where it is sewn on.
END, HEM, SEWN = 1.60, 1.66, 1.93


def along(H, og):
    """How far down the arm a point is (1 elbow, 2 wrist); all of the hand counts as 3."""
    t, a = H.arm_at(og)
    far = np.min([np.linalg.norm(og - h.wrist, axis=1) + 1e3 * ((og - h.wrist) @ h.along < 0.012) for h in both(H.bones)], 0)
    return np.where(far < 1, np.maximum(t, 2.05), t), a


def cut(H):
    """The hands and the wrists of the bare player, as one piece a side."""
    t, _ = H.arm_at(H.p0)
    hand = H.w[:, [i for i, n in enumerate(H.names) if n[:4] == "hand" or n[0] == "f" and n[1].isdigit()]].sum(1)
    faces = [f for f in H.g["body"] if hand[f].mean() > 0.4 or t[f].min() > END - 0.10]
    o = make("gloves", H.p, faces)
    paint(o, H.p0[np.unique(np.concatenate([np.asarray(f) for f in faces]))], "orig")
    subdivide(o, 3)
    keep = along(H, painted(o, "orig"))[0] > END
    ps = [tuple(f.vertices) for f in o.data.polygons if keep[list(f.vertices)].all()]
    og, q = painted(o, "orig"), points(o)
    used = np.unique(np.concatenate([np.asarray(f) for f in ps]))
    bpy.data.objects.remove(o)
    o = make("gloves", q, ps)
    paint(o, og[used], "orig")
    return o


def glove(H):
    o = cut(H)
    # Leather bridges what skin follows: no nails, no tendons, no creases.
    og, e = painted(o, "orig"), edges(o)
    who, run, back, off = on_finger(og, H.bones)
    bare = points(o)
    tips = ((who > 0) * smooth(2.0, 2.35, run))[:, None]
    even = relax(bare, e, 14)
    set_points(o, even * (1 - tips) + relax(bare, e, 90) * tips)
    n = normals(o)
    n = relax(n, e, 10)
    n /= np.linalg.norm(n, axis=1)[:, None]
    t, round_ = along(H, og)
    f = who > 0
    arm = np.where(f, 3, t)
    wrist = smooth(SEWN - 0.03, SEWN + 0.05, np.where(f, 3, t))
    palm = np.zeros(len(og))
    for h in both(H.bones):
        side = (og[:, 0] > 0) == (h.wrist[0] > 0)
        palm[side] = n[side] @ h.palm
    # How far it stands off the skin.
    flare = smooth(SEWN, HEM, arm)
    lip = smooth(HEM - 0.005, END + 0.004, arm)
    thick = 0.0030 + 0.0016 * f * smooth(2.0, 2.7, run)
    thick = blend1(0.0030 + 0.0100 * flare**1.3, thick, wrist)
    thick = thick * (1 - lip) + -0.0030 * lip
    thick -= 0.0010 * gauss(arm - SEWN, 0.012) * (1 - f)
    q = points(o) + n * thick[:, None]
    set_points(o, q)
    paint(o, q, "plain")
    # Sewn: a seam down both sides of each finger, darts to the knuckles, a patch on the palm, two hems.
    seam = f * gauss(back + 0.05, 0.085) * smooth(0.25, 0.6, run) * smooth(3.2, 2.9, run)
    dart = tendons(og, H.bones) * smooth(0.1, -0.2, palm)
    patch = smooth(0.30, 0.42, palm + 0.10 * (fbm(og * 60, 3) - 0.5)) * wrist * np.where(f, smooth(0.55, 0.35, run) + (who <= 2) * smooth(2.7, 2.5, run), 1).clip(0, 1)
    rim = gauss(patch - 0.5, 0.16)
    folds = f * sum(gauss(run - c + 0.05 * np.sin(off * 700 + who), 0.05) for c in (1.0, 1.95)) * smooth(-0.3, 0.5, back)
    bulk = fbm(og * 55, 21) - 0.5
    grain = noise(og * 900, 8) - 0.5
    hem = gauss(arm - (HEM + 0.035), 0.006) * (1 - f)
    sewn = gauss(arm - SEWN, 0.010) * (1 - f)
    creased = gauss((arm - 1.86 + 0.03 * np.sin(round_ * 3)) * smooth(1.80, 1.84, arm), 0.02) * (1 - f) * flare
    up = 0.0011 * dart + 0.0007 * patch - 0.0007 * rim - 0.0008 * seam - 0.0007 * folds - 0.0006 * hem - 0.0008 * sewn - 0.0006 * creased
    up += (0.0018 * bulk * wrist + 0.0012 * bulk * (1 - wrist)) * (1 - lip) + 0.00012 * grain
    set_points(o, q + n * up[:, None])
    # Colour.
    cav = cavity(o, 8)
    c = np.tile(rgb("#a56a22"), (len(q), 1))
    c = blend(c, rgb("#bd8438"), 0.55 * smooth(0.45, 0.75, fbm(og * 45, 5)))
    c = blend(c, rgb("#7c4a18"), 0.55 * smooth(0.55, 0.85, fbm(og * 28, 9)))
    worn = f * np.maximum(gauss(run - 1, 0.22) * (who > 1), gauss(run - 2, 0.2)) * smooth(0.1, 0.6, back)
    worn = np.maximum(worn, f * (who > 1) * gauss(run, 0.3) * smooth(0.2, 0.7, back))
    c = blend(c, rgb("#cf9b52"), 0.55 * worn)
    c = blend(c, rgb("#63371a"), 0.9 * patch)
    c = blend(c, rgb("#3a200c"), 0.75 * np.clip(seam + 0.8 * rim + 0.4 * folds, 0, 1))
    c = blend(c, rgb("#5a3413"), np.clip(cav * 420, 0, 0.6))
    # The cuff is canvas, dark, with a leather hem and light thread.
    canvas_ = rgb("#4a3a2b") * (0.86 + 0.28 * fbm(og * 80, 14))[:, None]
    cuff = 1 - wrist
    c = blend(c, canvas_, cuff * smooth(HEM + 0.035, HEM + 0.050, arm))
    dash = lambda k: smooth(-0.1, 0.35, np.sin(round_ * k))
    c = blend(c, rgb("#e6cf9a"), 0.9 * (1 - f) * dash(44) * np.maximum(gauss(arm - (HEM + 0.055), 0.0045), gauss(arm - (SEWN - 0.025), 0.0045)))
    c = blend(c, rgb("#2a1a0d"), 0.85 * lip)
    c = blend(c, rgb("#53381d"), 0.35 * smooth(0.5, 0.8, fbm(og * 70, 31)) * (f * smooth(2.2, 2.8, run) + 0.4))
    paint(o, c)
    return o


def blend1(a, b, k):
    return a * (1 - k) + b * k


if __name__ == "__main__":
    folder, *rest = sys.argv[1:]
    reset()
    H = Player()
    o = glove(H)
    print("dense", len(points(o)))
    w = H.weights(painted(o, "orig"))
    fine = H.dress(points(o), w)
    set_points(o, H.dress(painted(o, "plain"), w))
    import bake

    t = along(H, painted(o, "orig"))[0]
    low = bake.lighten(o, TRIANGLES, "gloves-low", np.clip(1.1 - 0.55 * smooth(2.0, 1.8, t), 0, 1))
    bake.unfold(low)
    set_points(o, fine)
    look = np.mean([p for p in fine if p[0] > 0], 0) + [0, 0.02, 0]
    if rest:  # only a look at the sculpt
        low.hide_render = True
        o.data.materials.clear()
        o.data.materials.append(paint_material())
        turnaround(os.path.join(folder, "gloves.png"), look.tolist(), 0.8, yaws=(0, 90, 180, 270), size=(480, 640), samples=12)
        sys.exit()
    data = bake.bake([(o, low)], folder, "gloves", 1024, scales={}, reach=0.005, relief=512, keep="orig", near=0.05)
    _, at, nt, names, W = jointed(H, data)
    data = finish(data, at, nt, names + LOOSE, np.column_stack([W, np.zeros((len(W), len(LOOSE)))]))
    with open(os.path.join(folder, "gloves.json"), "w") as f:
        json.dump(data, f)
    for x in list(bpy.context.scene.objects):
        x.hide_render = x is not low
    bake.show([low], folder, "gloves")
    turnaround(os.path.join(folder, "gloves.png"), look.tolist(), 0.8, yaws=(0, 90, 180, 270), size=(480, 640), samples=12)
