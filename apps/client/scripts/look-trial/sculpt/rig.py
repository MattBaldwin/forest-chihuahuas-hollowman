"""Gives the baked standing Hollowed and the guardian (#326) joints to move by: where each one sits
in the sculpted pose, and which of them every point follows. Run it after their sculpts.

  python rig.py <folder with hollowed-standing.json and guardian.json>"""
import json
import sys

from guardian import SICKLE, proportions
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
    up = {n: H.bones[n][2] for n in names}
    parents = [-1 if up[n] is None else names.index(into(up[n])) for n in names]
    save(path, data, names, parents, [J[n][0] - np.array([0, down, 0]) for n in names], W)


def guardian(path):
    data = json.load(open(path))
    q, part = np.array(data["position"]).reshape(-1, 3), pieces(data)
    # joint: (its parent, where, where it ends, how thick the leg or body is round it)
    B = {
        "body": (None, (0, 0.175, -0.02), (0, 0.175, 0.05), 0.050),
        "rump": ("body", (0, 0.180, -0.05), (0, 0.180, -0.10), 0.043),
        "neck": ("body", (0, 0.200, 0.080), (0, 0.255, 0.112), 0.036),
        "head": ("neck", (0, 0.262, 0.112), (0, 0.292, 0.150), 0.046),
        "tail": ("rump", SICKLE[0], SICKLE[5], 0.018),
        "plume": ("tail", SICKLE[5], SICKLE[10], 0.020),
        "tip": ("plume", SICKLE[10], SICKLE[14], 0.018),
        "ear.l": ("head", (0.034, 0.318, 0.119), (0.072, 0.400, 0.108), 0.02),
        "ear.r": ("head", (-0.034, 0.318, 0.119), (-0.072, 0.400, 0.108), 0.02),
    }
    for s, k, fz, hz in (("l", 1, 0.004, 0.0), ("r", -1, 0.026, -0.022)):
        at = lambda x, y, z: (k * x, y, z)
        B["arm." + s] = ("body", at(0.036, 0.165, 0.070), at(0.041, 0.112, 0.048 + 0.4 * fz), 0.018)
        B["fore." + s] = ("arm." + s, at(0.041, 0.112, 0.048 + 0.4 * fz), at(0.040, 0.044, 0.056 + fz), 0.012)
        B["paw." + s] = ("fore." + s, at(0.040, 0.044, 0.056 + fz), at(0.041, 0.008, 0.074 + fz), 0.011)
        B["thigh." + s] = ("rump", at(0.036, 0.165, -0.098), at(0.042, 0.118, -0.072), 0.022)
        B["shin." + s] = ("thigh." + s, at(0.042, 0.118, -0.072), at(0.043, 0.062, -0.128 + hz), 0.013)
        B["foot." + s] = ("shin." + s, at(0.043, 0.062, -0.128 + hz), at(0.044, 0.008, -0.100 + hz), 0.010)
    names = list(B)
    ends = proportions(np.array([p for _, a, b, _ in B.values() for p in (a, b)], float)).reshape(-1, 2, 3)
    far = np.zeros((len(q), len(names)))
    for j, (n, (a, b)) in enumerate(zip(names, ends)):
        t = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
        far[:, j] = np.linalg.norm(q - a - t[:, None] * (b - a), axis=1) - B[n][3]
        if "." in n:  # no leg pulls on the other side
            far[:, j] += np.maximum(0, -q[:, 0] * (1 if n[-1] == "l" else -1)) * 8
        if n[:3] in ("arm", "thi"):
            far[:, j] += np.maximum(0, q[:, 1] - 0.165) * 3
    W = np.exp(-(far - far.min(1)[:, None]) / 0.0065)
    one = np.eye(len(names))
    head = (q[:, 1] > 0.272) & (q[:, 2] > 0.05)
    up = smooth(0.312, 0.350, q[:, 1])[:, None] * (np.abs(q[:, 0]) > 0.024)[:, None]  # an ear bends from its root
    ear = np.where(q[:, :1] > 0, one[names.index("ear.l")], one[names.index("ear.r")])
    W[:, [names.index("ear.l"), names.index("ear.r")]] = 0
    W[head] = ((1 - up) * one[names.index("head")] + up * ear)[head]
    coat = part["coat"]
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
