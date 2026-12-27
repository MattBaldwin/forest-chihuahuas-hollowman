"""Posing, clothing and baking a figure (#326)."""
import time

from people import *

SIDES = ("l", "r")
# bone: (from joint, to joint, parent); {s} is the side.
CHAIN = [
    ("hips", "joint-pelvis", "joint-spine-3", None),
    ("belly", "joint-spine-3", "joint-spine-2", "hips"),
    ("chest", "joint-spine-2", "joint-neck", "belly"),
    ("neck", "joint-neck", "joint-head", "chest"),
    ("head", "joint-head", "joint-head-2", "neck"),
    ("clav.{s}", "joint-{s}-clavicle", "joint-{s}-shoulder", "chest"),
    ("arm.{s}", "joint-{s}-shoulder", "joint-{s}-elbow", "clav.{s}"),
    ("fore.{s}", "joint-{s}-elbow", "joint-{s}-hand", "arm.{s}"),
    ("hand.{s}", "joint-{s}-hand", "joint-{s}-finger-3-1", "fore.{s}"),
    ("thigh.{s}", "joint-{s}-upper-leg", "joint-{s}-knee", "hips"),
    ("shin.{s}", "joint-{s}-knee", "joint-{s}-ankle", "thigh.{s}"),
    ("foot.{s}", "joint-{s}-ankle", "joint-{s}-foot-1", "shin.{s}"),
] + [
    (f"f{f}{k}.{{s}}", f"joint-{{s}}-finger-{f}-{k}", f"joint-{{s}}-finger-{f}-{k+1}", f"f{f}{k-1}.{{s}}" if k > 1 else "hand.{s}")
    for f in range(1, 6)
    for k in range(1, 4)
]


def skeleton(p, g):
    """{bone: (head, tail, parent)} in the base's own pose."""
    out = {}
    for name, a, b, parent in CHAIN:
        for s in SIDES if "{s}" in name else ("",):
            f = lambda t: t.format(s=s) if t else t
            head = centre(p, g, f(a))
            tail = centre(p, g, f(b)) if f(b) in g else head + np.array([0, 0.12, 0.0])
            out[f(name)] = (head, tail, f(parent))
    return out


def weigh(p, faces, bones):
    """Blender's heat weights for the body: (points x bones)."""
    o = make("weigh", p, faces)
    used = np.unique(np.concatenate([np.asarray(f) for f in faces]))
    arm = bpy.data.armatures.new("rig")
    ao = bpy.data.objects.new("rig", arm)
    bpy.context.scene.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (h, t, _) in bones.items():
        b = arm.edit_bones.new(n)
        b.head, b.tail = h, t
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    ao.select_set(True)
    bpy.context.view_layer.objects.active = ao
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    names = list(bones)
    w = np.zeros((len(p), len(names)))
    gi = {vg.index: names.index(vg.name) for vg in o.vertex_groups}
    for i, v in enumerate(o.data.vertices):
        for q in v.groups:
            w[used[i], gi[q.group]] = q.weight
    lost = used[w[used].sum(1) < 1e-4]
    if len(lost):
        heads = np.array([(h + t) / 2 for h, t, _ in bones.values()])
        for i in lost:
            w[i, np.argmin(np.linalg.norm(heads - p[i], axis=1))] = 1
    print("weights: lost", len(lost), "of", len(used))
    bpy.data.objects.remove(o)
    bpy.data.objects.remove(ao)
    w[used] /= w[used].sum(1)[:, None]
    return w


def turn(x=0, y=0, z=0):
    """Rotation in degrees about the world's axes, x first."""
    return np.array(Matrix.Rotation(math.radians(z), 3, "Z") @ Matrix.Rotation(math.radians(y), 3, "Y") @ Matrix.Rotation(math.radians(x), 3, "X"))


def aim(frm, to):
    """The smallest turn taking direction `frm` to `to`."""
    return np.array(Vector(frm).rotation_difference(Vector(to)).to_matrix())


def pose(bones, moves, root=(0, 0, 0)):
    """World matrices per bone. A move is dict(aim=direction | turn=R, stretch=k, twist=deg)."""
    M, J = {}, {}
    for n, (h, t, parent) in bones.items():
        base = M[parent] if parent else np.vstack([np.hstack([np.eye(3), np.array(root, float)[:, None]]), [0, 0, 0, 1]])
        mv = moves.get(n, {})
        d = (t - h) / np.linalg.norm(t - h)
        R0 = base[:3, :3]
        u, _, vt = np.linalg.svd(R0)
        R0 = u @ vt  # a stretch isn't passed on
        R = R0
        if "aim" in mv:
            R = aim(R0 @ d, np.array(mv["aim"], float)) @ R0
        if "turn" in mv:
            R = mv["turn"] @ R
        if "twist" in mv:
            R = np.array(Matrix.Rotation(math.radians(mv["twist"]), 3, Vector(R @ d))) @ R
        k = mv.get("stretch", 1)
        S = np.eye(3) + (k - 1) * np.outer(d, d)
        A = R @ S * mv.get("size", 1)
        at = base[:3, :3] @ h + base[:3, 3]
        m = np.eye(4)
        m[:3, :3] = A
        m[:3, 3] = at - A @ h
        M[n] = m
        J[n] = (at, m[:3, :3] @ t + m[:3, 3])
    return M, J


def skin(p, w, M):
    mats = np.stack(list(M.values()))
    blendm = np.tensordot(w, mats, axes=(1, 0))
    return np.einsum("nij,nj->ni", blendm[:, :3, :3], p) + blendm[:, :3, 3]


def drape(cloth, body, frames=40, pins=None, thickness=0.004, stiff=8.0, mass=0.25, shrink=0.0, pressure=None, selfhit=True):
    """Lets a garment fall on a body for `frames` and keeps the shape."""
    sc = bpy.context.scene
    c = body.modifiers.new("hit", "COLLISION")
    body.collision.thickness_outer = thickness
    body.collision.cloth_friction = 12
    if pins is not None:
        vg = cloth.vertex_groups.new(name="pin")
        for i, v in enumerate(pins):
            if v > 0:
                vg.add([i], float(v), "REPLACE")
    m = cloth.modifiers.new("cloth", "CLOTH")
    s = m.settings
    s.quality = 6
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = 15
    s.shear_stiffness = 6
    s.bending_stiffness = stiff
    s.air_damping = 2
    s.shrink_min = shrink
    if pins is not None:
        s.vertex_group_mass = "pin"
        s.pin_stiffness = 1
    k = m.collision_settings
    k.distance_min = thickness
    k.collision_quality = 3
    k.use_self_collision = selfhit
    k.self_distance_min = 0.003
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        t0 = time.time()
        sc.frame_set(f)
        if time.time() - t0 > 6:
            print(cloth.name, "slow frame", f, round(time.time() - t0), flush=True)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = cloth.evaluated_get(dg)
    me = ev.to_mesh()
    q = np.empty(len(me.vertices) * 3, dtype=np.float32)
    me.vertices.foreach_get("co", q)
    ev.to_mesh_clear()
    cloth.modifiers.remove(m)
    body.modifiers.remove(c)
    sc.frame_set(1)
    set_points(cloth, q.reshape(-1, 3))


def garment(name, p, faces, keep, offset, levels=1):
    """A shell over the body where `keep(centre)` says, `offset` metres out (a number, or per point)."""
    fs = [f for f in faces if keep(p[f].mean(0))]
    o = make(name, p, fs)
    if levels:
        subdivide(o, levels)
    q, n = points(o), normals(o)
    q = relax(q + n * (offset(q) if callable(offset) else offset)[..., None] if callable(offset) else q + n * offset, edges(o), 3)
    set_points(o, q)
    return o
