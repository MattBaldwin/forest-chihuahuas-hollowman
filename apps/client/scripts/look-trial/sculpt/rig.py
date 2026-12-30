"""Gives the baked standing Hollowed and the guardian (#326) joints to move by: where each one sits
in the sculpted pose, and which of them every point follows. Run it after their sculpts.

  python rig.py <folder with hollowed-standing.json and guardian.json>"""
import json
import sys

from guardian import FORE, HIND, SICKLE, STEP, pace, proportions
from hollowed import *
from scipy.spatial import cKDTree


def save(path, data, names, parents, heads, W):
    top = np.argsort(-W, axis=1)[:, :4]
    v = np.take_along_axis(W, top, 1)
    v /= v.sum(1)[:, None]
    data.update(joints=names, skin=top.ravel().tolist(), weights=v.round(4).ravel().tolist())
    data["rest"] = [[p, *np.round(h, 5).tolist()] for p, h in zip(parents, heads)]
    json.dump(data, open(path, "w"))
    print(os.path.basename(path), "has", len(names), "joints")


def shared(q, index, W, rounds, free):
    """The weights W, evened out between neighbours; `free` (of the points) says how much of the way."""
    _, own, same = np.unique(q.round(5), axis=0, return_index=True, return_inverse=True)
    same = same.ravel()
    f = same[np.array(index).reshape(-1, 3)]
    a, b = np.concatenate([f, f[:, [1, 2, 0]]]).ravel(), np.concatenate([f[:, [1, 2, 0]], f]).ravel()
    w, count = W[own], np.maximum(np.bincount(a, minlength=len(own)), 1)[:, None]
    much = free(q[own])[:, None]
    for _ in range(rounds):
        near = np.stack([np.bincount(a, w[b, k], len(own)) for k in range(w.shape[1])], 1) / count
        w += much * (near - w)
    return w[same]


def pieces(data):
    out, i = {}, 0
    for name, n, _ in data["pieces"]:
        out[name.replace("-low", "")] = np.arange(i, i + n)
        i += n
    return out


def hollowed(path):
    data = json.load(open(path))
    q, part = np.array(data["position"]).reshape(-1, 3), pieces(data)
    H = Hollowed()
    M, J = pose(H.bones, STANDING)
    body = skin(H.p, H.w, M)[H.used]
    near, down = cKDTree(body), 0.0
    for _ in range(12):  # how far the finished figure was lowered on to the ground
        d, i = near.query(q[part["hands"]] + [0, down, 0])
        down += np.median(body[i, 1] - q[part["hands"], 1] - down)
    print("lowered by", down, "off by", d.max())
    into = lambda n: "hand." + n[-1] if n[0] == "f" and n[1].isdigit() else "chest" if n[:4] == "clav" else n
    names = [n for n in H.names if into(n) == n]
    w = np.zeros((len(body), len(names)))
    for k, n in enumerate(H.names):
        w[:, names.index(into(n))] += H.w[H.used][:, k]
    W = np.zeros((len(q), len(names)))
    ban = {"trousers": ("arm", "fore", "hand", "chest", "neck", "head"), "jacket": ("hand", "neck", "head", "shin", "foot"), "shirt": ("arm", "fore", "hand", "thigh"), "collar": ("arm", "head"), "roots": ("arm", "fore", "hand"), "boot": ("thigh",), "laces": ("thigh",)}
    for kind, ids in part.items():
        if kind in ("maw", "upper", "lower", "eye", "hair", "cap", "bowl", "sinew"):
            W[ids, names.index("head")] = 1
            continue
        d, i = near.query(q[ids] + [0, down, 0], k=4 if kind in ("skin", "hands") else 24)
        k = 1 / (d + 0.004) ** 2
        v = np.einsum("nk,nkb->nb", k, w[i])
        for j, n in enumerate(names):
            if n.startswith(ban.get(kind, ())):
                v[:, j] = 0
        if kind == "laces":  # a loose end lies far from the boot it hangs from
            up_ = smooth(0.07, 0.13, q[ids, 1])[:, None]
            v = up_ * np.array([n == "shin.l" for n in names]) + (1 - up_) * np.array([n == "foot.l" for n in names])
        W[ids] = v + 1e-9 * np.array([n == "hips" for n in names])
    # Sleeve and side share their pull under the arm, or the cloth between them stretches into a web.
    W /= W.sum(1)[:, None]
    W[part["jacket"]] = shared(q, data["index"], W, 10, lambda at: 0.7 * smooth(0.90, 1.00, at[:, 1]))[part["jacket"]]
    # And a leg of cloth bends over a hand's breadth, not along a line: sharp, the knee was a hinge.
    near_knee = lambda at: 0.85 * smooth(0.30, 0.40, at[:, 1]) * smooth(0.64, 0.54, at[:, 1])
    W[part["trousers"]] = shared(q, data["index"], W, 14, near_knee)[part["trousers"]]
    up = {n: H.bones[n][2] for n in names}
    parents = [-1 if up[n] is None else names.index(into(up[n])) for n in names]
    save(path, data, names, parents, [J[n][0] - np.array([0, down, 0]) for n in names], W)


def guardian(path):
    data = json.load(open(path))
    q, part = np.array(data["position"]).reshape(-1, 3), pieces(data)
    # joint: (its parent, where, where it ends, how thick the leg or body is round it)
    B = {
        "body": (None, (0, 0.182, -0.040), (0, 0.178, 0.000), 0.044),
        "chest": ("body", (0, 0.178, 0.020), (0, 0.170, 0.085), 0.050),
        "rump": ("body", (0, 0.186, -0.075), (0, 0.176, -0.125), 0.040),
        "neck": ("chest", (0, 0.206, 0.084), (0, 0.250, 0.108), 0.034),
        "head": ("neck", (0, 0.262, 0.112), (0, 0.292, 0.150), 0.049),
        "tail": ("rump", SICKLE[0], SICKLE[6], 0.013),
        "brush": ("tail", SICKLE[6], SICKLE[12], 0.013),
        "plume": ("brush", SICKLE[12], SICKLE[18], 0.012),
        "tip": ("plume", SICKLE[18], SICKLE[24], 0.008),
    }
    for s, k in (("l", 1), ("r", -1)):
        B["ear." + s] = ("head", (0.034 * k, 0.318, 0.119), (0.056 * k, 0.364, 0.113), 0.02)
        B["eartip." + s] = ("ear." + s, (0.056 * k, 0.364, 0.113), (0.074 * k, 0.404, 0.108), 0.02)
        fz, hz = STEP[k]
        # along the drawn leg: shoulder, elbow, wrist; hip, knee, hock
        for way, step, top, parts, thick in (
            (FORE, fz, "chest", (("arm", 0, 6), ("fore", 6, 15), ("paw", 15, 21)), (0.020, 0.0105, 0.010)),
            (HIND, hz, "rump", (("thigh", 0, 6), ("shin", 6, 15), ("foot", 15, 21)), (0.030, 0.0125, 0.009)),
        ):
            line = pace(way, step)[:, :3] * [k, 1, 1]
            for (name, a, b), r in zip(parts, thick):
                B[name + "." + s] = (top, line[a], line[b], r)
                top = name + "." + s
    names = list(B)
    ends = proportions(np.array([p for _, a, b, _ in B.values() for p in (a, b)], float)).reshape(-1, 2, 3)
    far = np.zeros((len(q), len(names)))
    for j, (n, (a, b)) in enumerate(zip(names, ends)):
        t = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
        far[:, j] = np.linalg.norm(q - a - t[:, None] * (b - a), axis=1) - B[n][3]
        if "." in n:  # no leg pulls on the other side
            far[:, j] += np.maximum(0, -q[:, 0] * (1 if n[-1] == "l" else -1)) * 8
        if n[:3] in ("arm", "thi"):
            far[:, j] += np.maximum(0, q[:, 1] - (0.172 if n[0] == "a" else 0.178)) * 2.5
    W = np.exp(-(far - far.min(1)[:, None]) / 0.0075)
    one = np.eye(len(names))
    head = (q[:, 1] > 0.272) & (q[:, 2] > 0.05)
    up = smooth(0.312, 0.345, q[:, 1])[:, None] * (np.abs(q[:, 0]) > 0.024)[:, None]  # an ear bends from its root
    end = smooth(0.348, 0.384, q[:, 1])[:, None]  # and its tip a little more
    side = lambda n: np.where(q[:, :1] > 0, one[names.index(n + ".l")], one[names.index(n + ".r")])
    W[:, [names.index(n) for n in names if n.startswith("ear")]] = 0
    W[head] = ((1 - up) * one[names.index("head")] + up * ((1 - end) * side("ear") + end * side("eartip")))[head]
    coat = part["coat"]
    # neighbours share their pull, so haunch and shoulder roll over in a curve and don't crease
    W /= W.sum(1)[:, None]
    free = lambda at: 0.6 * smooth(0.060, 0.090, at[:, 1]) * smooth(0.240, 0.215, at[:, 1])
    W[coat] = shared(q, data["index"], W, 8, free)[coat]
    for kind in ("stone", "fur"):  # the cord goes with the fur under it
        W[part[kind]] = W[coat][cKDTree(q[coat]).query(q[part[kind]])[1]]
    for kind in ("eye0", "eye1"):
        W[part[kind]] = np.eye(len(names))[names.index("head")]
    save(path, data, names, [-1 if p is None else names.index(p) for p, *_ in B.values()], ends[:, 0], W)


if __name__ == "__main__":
    folder = sys.argv[1]
    reset()
    hollowed(os.path.join(folder, "hollowed-standing.json"))
    guardian(os.path.join(folder, "guardian.json"))
