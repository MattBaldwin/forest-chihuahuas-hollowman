"""Shared tools for the look trial's sculpts (#326), run with Blender as a Python module:
  python3 -m venv .venv && .venv/bin/pip install bpy==5.3.1 scipy pillow scikit-image

Everything stays in the game's axes (metres, +Y up, characters face +Z); Blender is only told where
up is. The human base is MakeHuman's hm08 mesh (CC0, `pnpm assets:fetch`).
"""
import math
import os

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../../../.."))
BASE = os.path.join(ROOT, "assets-src/.sources/makehuman/base.obj")


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.gravity = (0, -9.81, 0)


def smooth(a, b, v):
    t = np.clip((np.asarray(v, dtype=float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def gauss(v, s):
    return np.exp(-((np.asarray(v, dtype=float) / s) ** 2))


def rgb(h):
    """sRGB hex to linear."""
    v = np.array([int(h[i : i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def blend(a, b, t):
    t = np.asarray(t)[..., None]
    return a * (1 - t) + b * t


# --- noise (seeded, so a build repeats) ------------------------------------------------------------
def _hash(i, seed):
    n = (i[..., 0] * 374761393 + i[..., 1] * 668265263 + i[..., 2] * 2147483647 + seed * 974711) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def noise(p, seed=0):
    """Value noise in 0..1 at points `p` (n, 3)."""
    p = np.asarray(p, dtype=float)
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in range(8):
        o = np.array([c & 1, (c >> 1) & 1, (c >> 2) & 1])
        w = np.prod(np.where(o == 1, f, 1 - f), axis=-1)
        out = out + w * _hash(i + o, seed)
    return out


def fbm(p, seed=0, octaves=4):
    p = np.asarray(p, dtype=float)
    out, amp, tot = 0, 1.0, 0.0
    for k in range(octaves):
        out = out + amp * noise(p * 2**k, seed + k * 17)
        tot += amp
        amp *= 0.5
    return out / tot


# --- the human base --------------------------------------------------------------------------------
def load_base():
    """hm08 as (positions in metres, {group: faces}). The body stands on y = 0."""
    v, uv, groups, g = [], [], {}, ""
    with open(BASE) as f:
        for line in f:
            if line.startswith("v "):
                v.append([float(t) for t in line.split()[1:4]])
            elif line.startswith("g "):
                g = line[2:].strip()
            elif line.startswith("f "):
                groups.setdefault(g, []).append([int(t.split("/")[0]) - 1 for t in line.split()[1:]])
    p = np.array(v) * 0.1
    body = np.unique(np.concatenate([np.array(q) for q in groups["body"]]))
    p[:, 1] -= p[body, 1].min()
    return p, groups


def centre(p, groups, name):
    return p[np.unique(np.concatenate(groups[name]))].mean(0)


# --- meshes ----------------------------------------------------------------------------------------
def make(name, p, faces, smooth_shade=True):
    """A mesh object from points and faces, keeping only the points in use."""
    used = np.unique(np.concatenate([np.asarray(f) for f in faces]))
    back = np.full(len(p), -1)
    back[used] = np.arange(len(used))
    m = bpy.data.meshes.new(name)
    m.from_pydata(p[used].tolist(), [], [[int(back[i]) for i in f] for f in faces])
    m.validate()
    o = bpy.data.objects.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    if smooth_shade:
        m.shade_smooth()
    o["used"] = used.tolist() if len(used) < 40000 else []
    return o


def points(o):
    a = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3).astype(float)


def set_points(o, p):
    o.data.vertices.foreach_set("co", np.asarray(p, dtype=np.float32).ravel())
    o.data.update()


def normals(o):
    a = np.empty(len(o.data.vertices) * 3, dtype=np.float32)
    o.data.vertices.foreach_get("normal", a)
    return a.reshape(-1, 3).astype(float)


def edges(o):
    a = np.empty(len(o.data.edges) * 2, dtype=np.int32)
    o.data.edges.foreach_get("vertices", a)
    return a.reshape(-1, 2)


def apply(o, kind=None, **props):
    """Adds a modifier and applies it (or applies what is there)."""
    if kind:
        m = o.modifiers.new(kind, kind)
        for k, v in props.items():
            setattr(m, k, v)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = o.data
    o.modifiers.clear()
    o.data = me
    bpy.data.meshes.remove(old)
    return o


def subdivide(o, levels=1):
    return apply(o, "SUBSURF", levels=levels, render_levels=levels)


def relax(v, e, steps=10, k=0.5):
    """Laplacian smoothing of any per-vertex values along the edges."""
    n = len(v)
    deg = np.bincount(e.ravel(), minlength=n).astype(float)
    deg[deg == 0] = 1
    v = np.array(v, dtype=float)
    flat = v.ndim == 1
    if flat:
        v = v[:, None]
    for _ in range(steps):
        s = np.zeros_like(v)
        np.add.at(s, e[:, 0], v[e[:, 1]])
        np.add.at(s, e[:, 1], v[e[:, 0]])
        v += k * (s / deg[:, None] - v)
    return v[:, 0] if flat else v


def cavity(o, steps=6):
    """How sunken (+) or raised (-) each point is against its surroundings, in metres."""
    p, n, e = points(o), normals(o), edges(o)
    return ((relax(p, e, steps) - p) * n).sum(1)


def paint(o, c, name="paint"):
    """Linear colours on the vertices."""
    a = o.data.color_attributes.get(name) or o.data.color_attributes.new(name, "FLOAT_COLOR", "POINT")
    full = np.ones((len(c), 4), dtype=np.float32)
    full[:, :3] = c
    a.data.foreach_set("color", full.ravel())
    o.data.color_attributes.active_color = a


def painted(o, name="paint"):
    a = o.data.color_attributes[name]
    v = np.empty(len(o.data.vertices) * 4, dtype=np.float32)
    a.data.foreach_get("color", v)
    return v.reshape(-1, 4)[:, :3].astype(float)


def tree(o):
    dg = bpy.context.evaluated_depsgraph_get()
    return BVHTree.FromObject(o, dg)


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    objs[0].name = name
    return objs[0]


def paint_material(rough=0.75, name="paint"):
    m = bpy.data.materials.get("show") or bpy.data.materials.new("show")
    m.use_nodes = True
    t = m.node_tree
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    if not t.nodes.get("vc"):
        a = t.nodes.new("ShaderNodeVertexColor")
        a.name = "vc"
        a.layer_name = name
        t.links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
    return m


# --- pictures ---------------------------------------------------------------------------------------
def look_at(cam, eye, at):
    eye, at = Vector(eye), Vector(at)
    z = (eye - at).normalized()
    x = Vector((0, 1, 0)).cross(z).normalized()
    y = z.cross(x)
    cam.matrix_world = Matrix(((x.x, y.x, z.x, eye.x), (x.y, y.y, z.y, eye.y), (x.z, y.z, z.z, eye.z), (0, 0, 0, 1)))


def light(name, frm, at, power, color, size):
    d = bpy.data.lights.new(name, "AREA")
    d.energy, d.color, d.size = power, color, size
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    look_at(o, frm, at)
    return o


def turnaround(path, at, dist, yaws=(0, 40, 90, 180), size=(520, 700), lens=70, samples=24, pitch=4, mood="day", bg=(0.11, 0.14, 0.13)):
    """One row of views, 0 = the front, lit like the trial: key from ahead-left, sky, a warm fill."""
    from PIL import Image

    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.get("w") or bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (*bg, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 1.0 if mood == "day" else 0.35
    cam = bpy.data.objects.get("cam")
    if not cam:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
        sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = lens
    cam.data.sensor_width = 36
    at = np.array(at, dtype=float)
    shots = []
    for i, yaw in enumerate(yaws):
        for n in ("key", "fill", "rim"):
            if bpy.data.objects.get(n):
                bpy.data.objects.remove(bpy.data.objects[n])
        a = math.radians(yaw)

        def rel(right, up, fwd):
            f = np.array([math.sin(a), 0, math.cos(a)])
            r = np.array([math.cos(a), 0, -math.sin(a)])
            return at + r * right + np.array([0, up, 0]) + f * fwd

        k = dist * dist
        if mood == "day":
            light("key", rel(-1.1 * dist, 1.1 * dist, 0.9 * dist), at, 42 * k, (1, 0.86, 0.68), 0.5 * dist)
            light("fill", rel(1.3 * dist, 0.2 * dist, 0.9 * dist), at, 9 * k, (0.7, 0.85, 1), 1.5 * dist)
            light("rim", rel(0.9 * dist, 0.9 * dist, -1.1 * dist), at, 30 * k, (0.75, 0.9, 1), 0.6 * dist)
        elif mood == "torch":
            light("key", rel(0.25 * dist, -0.15 * dist, 1.0 * dist), at, 26 * k, (1, 0.95, 0.85), 0.08 * dist)
            light("rim", rel(-0.9 * dist, 0.9 * dist, -1.1 * dist), at, 16 * k, (0.45, 0.65, 1), 0.6 * dist)
        look_at(cam, rel(0, math.sin(math.radians(pitch)) * dist, math.cos(math.radians(pitch)) * dist), at)
        sc.render.filepath = f"/tmp/_shot{os.getpid()}_{i}.png"
        bpy.ops.render.render(write_still=True)
        shots.append(Image.open(sc.render.filepath).convert("RGB"))
    sheet = Image.new("RGB", (size[0] * len(shots), size[1]))
    for i, s in enumerate(shots):
        sheet.paste(s, (i * size[0], 0))
    sheet.save(path)
