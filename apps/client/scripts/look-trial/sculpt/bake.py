"""Bakes a dense painted sculpt onto a light model (#326): one colour and one normal texture.

`bake(parts, folder, name, size)` takes [(high, low)], where `low` may be the same object. It writes
`<name>.json` (geometry) and `<name>-color.png` and `<name>-normal.png`, for `build-figures.ts` to pack,
and webp copies the right way up to look at."""
import json

from PIL import Image
from scipy import ndimage

from kit import *
from strips import BAND, band


def lighten(o, triangles, name, spare=None):
    """A coarse copy of a dense part. `spare` (0..1 per point) says where triangles can go first."""
    me = o.data.copy()
    low = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(low)
    if me.color_attributes.get("paint"):
        me.color_attributes.remove(me.color_attributes["paint"])
    n = sum(len(f.vertices) - 2 for f in me.polygons)
    how = {}
    if spare is not None:
        g = low.vertex_groups.new(name="spare")
        for v in np.unique(np.round(spare, 2)):
            g.add(np.flatnonzero(np.round(spare, 2) == v).tolist(), float(v), "REPLACE")
        how = dict(vertex_group="spare", vertex_group_factor=1.0)
    apply(low, "DECIMATE", ratio=min(1, triangles / n), use_collapse_triangulate=True, **how)
    low.vertex_groups.clear()
    low.data.shade_smooth()
    return low


def unfold(o):
    """Takes out every triangle that faces away from those round it, by its shortest edge. Collapsed at
    random, a sliver sometimes ends up folded in among its neighbours: its shade is a dark line on bare skin."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    before = len(bm.faces)
    while True:
        bm.normal_update()
        worst, least = None, 0.2
        for f in bm.faces:
            beside = [g for e in f.edges for g in e.link_faces if g is not f]
            if len(beside) == 3:
                round_it = sum((g.normal * g.calc_area() for g in beside), Vector()).normalized()
                if round_it.dot(f.normal) < least:
                    worst, least = f, round_it.dot(f.normal)
        if worst is None or before - len(bm.faces) > 60:
            break
        bmesh.ops.collapse(bm, edges=[min(worst.edges, key=lambda e: e.calc_length())])
    print(f"{o.name}: {before - len(bm.faces)} triangles went with its folds")
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()


def _image(name, size, colour):
    im = bpy.data.images.new(name, size, size, alpha=True, float_buffer=True)
    im.colorspace_settings.name = "Non-Color"
    px = np.zeros((size * size, 4), np.float32)
    px[:, :3] = colour
    im.pixels.foreach_set(px.ravel())
    return im


def woven(rest, on, col, draw):
    """A cloth's pattern drawn from where each texel lies in it. The rays from a light mesh fan out at its
    edges, and a line drawn from where they land zigzags: so the places are evened out first, in each piece
    of the texture by itself. And a thread is thinner than a texel: nine samples, or it breaks into steps."""
    out = col.copy()
    pieces, _ = ndimage.label(on)
    for k, box in enumerate(ndimage.find_objects(pieces), 1):
        box = tuple(slice(max(0, b.start - 1), b.stop + 1) for b in box)
        m = pieces[box] == k
        if m.sum() < 4:
            continue
        q = np.where(m[..., None], rest[box], 0)
        w = ndimage.gaussian_filter(m.astype(float), 2.5, truncate=3) + 1e-9
        soft = np.stack([ndimage.gaussian_filter(q[..., i].astype(float), 2.5, truncate=3) / w for i in range(3)], -1)
        ij = ndimage.distance_transform_edt(~m, return_indices=True)[1]
        q = np.where(np.abs(q - soft).max(-1, keepdims=True) > 0.02, q, soft)  # but not across a real gap
        q = q[ij[0], ij[1]]
        dy, dx = (np.clip(d, -0.004, 0.004) for d in np.gradient(q, axis=(0, 1))) if min(m.shape) > 2 else (0 * q, 0 * q)
        c = col[box]
        out[box][m] = np.mean([draw((q + dy * a + dx * b)[m], c[m]) for a in (-1 / 3, 0, 1 / 3) for b in (-1 / 3, 0, 1 / 3)], 0)
    return out


def _pixels(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def _emit(o, layer="paint"):
    m = bpy.data.materials.new("emit")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new("ShaderNodeOutputMaterial")
    e = t.nodes.new("ShaderNodeEmission")
    a = t.nodes.new("ShaderNodeVertexColor")
    a.layer_name = layer
    t.links.new(a.outputs["Color"], e.inputs["Color"])
    t.links.new(e.outputs["Emission"], out.inputs["Surface"])
    o.data.materials.clear()
    o.data.materials.append(m)


def _target(o, images):
    m = bpy.data.materials.new("target")
    m.use_nodes = True
    t = m.node_tree
    nodes = {}
    for k, im in images.items():
        n = t.nodes.new("ShaderNodeTexImage")
        n.image = im
        nodes[k] = n
    o.data.materials.clear()
    o.data.materials.append(m)
    return lambda k: (setattr(t.nodes, "active", nodes[k]))


def spread(img, mask):
    """Fills the gaps between islands from the nearest painted texel, so no seam bleeds."""
    i = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return img[tuple(i)]


def in_one_piece(l, pick):
    """Lays the faces that `pick(centre)` chooses out flat together, as large as the rest are."""
    me = l.data
    on = np.array([pick(np.array(f.center)) for f in me.polygons])
    size = np.array([f.area for f in me.polygons])

    def spread_of():
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        a = np.array([0.5 * abs(sum(uv[i][0] * uv[j][1] - uv[j][0] * uv[i][1] for i, j in zip(f.loop_indices, [*f.loop_indices[1:], f.loop_indices[0]]))) for f in me.polygons])
        return uv, a

    _, before = spread_of()
    want = before[~on].sum() / size[~on].sum()
    bpy.ops.object.select_all(action="DESELECT")
    l.select_set(True)
    bpy.context.view_layer.objects.active = l
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    me.polygons.foreach_set("select", on)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0)
    bpy.ops.object.mode_set(mode="OBJECT")
    uv, a = spread_of()
    k = math.sqrt(want * size[on].sum() / a[on].sum())
    for f in np.flatnonzero(on):
        for i in me.polygons[f].loop_indices:
            uv[i] *= k
    me.uv_layers[0].data.foreach_set("uv", uv.ravel())
    for o in bpy.context.scene.objects:
        o.select_set(False)


def _glow(l, layer):
    """For what is baked from itself: its material keeps the picture it is baked into, and shines in this layer's colour."""
    t = l.data.materials[0].node_tree
    e, a = t.nodes.new("ShaderNodeEmission"), t.nodes.new("ShaderNodeVertexColor")
    a.layer_name = layer
    out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL")
    t.links.new(a.outputs["Color"], e.inputs["Color"])
    t.links.new(e.outputs["Emission"], out.inputs["Surface"])


def bake(parts, folder, name, size=1024, reach=0.012, ao=0.8, scales=None, extra=None, strips=(), rows=(), relief=None, texels=None, keep=None, near=0.14, clear=(), whole=None, swings=None, airy=()):
    """`texels` draw a part's colour on its texture itself, from where each spot lies ("orig"; on a part baked from
    itself, "cut").
    `reach` is how far the light model may lie from the dense one: a number, or one per part.
    `whole` picks faces of a part that must lie in one piece in the texture: a seam across a face shows.
    `airy` parts stand off what is under them: the shade painted on them stays light.
    `strips` already have their texture coordinates in the band that `rows` paint."""
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    lows = [l for _, l in parts]
    bpy.ops.object.select_all(action="DESELECT")
    for l in lows:
        l.select_set(True)
        while l.data.uv_layers:
            l.data.uv_layers.remove(l.data.uv_layers[0])
        l.data.uv_layers.new(name="uv")
    # Cut on a smoothed copy: every wrinkle would otherwise become its own scrap of texture, and
    # scraps bleed into each other when the texture is seen small.
    true = [points(l) for l in lows]
    for l, p in zip(lows, true):
        set_points(l, relax(p, edges(l), 10))
    bpy.context.view_layer.objects.active = lows[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.0, area_weight=0.3, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for l in lows:
        if l.name in (whole or {}):
            in_one_piece(l, whole[l.name])
    for l, p in zip(lows, true):
        set_points(l, p)
    for l in lows:  # faces and fronts get more texels than what hides
        k = (scales or {}).get(l.name, 1.0)
        uv = np.empty(len(l.data.loops) * 2, np.float32)
        l.data.uv_layers[0].data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        if callable(k):  # by where each face is
            for f in l.data.polygons:
                uv[f.loop_start : f.loop_start + f.loop_total] *= k(np.array(f.center))
        else:
            uv *= k
        l.data.uv_layers[0].data.foreach_set("uv", uv.ravel())
    for l in lows:
        l.select_set(True)
    bpy.context.view_layer.objects.active = lows[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=(6.0 if size > 1024 else 4.0) / size, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    if strips:
        for l in lows:
            uv = np.empty(len(l.data.loops) * 2, np.float32)
            l.data.uv_layers[0].data.foreach_get("uv", uv)
            uv[1::2] = BAND + 0.002 + (1 - BAND - 0.002) * uv[1::2]
            l.data.uv_layers[0].data.foreach_set("uv", uv)

    im = {k: _image(f"{name}-{k}", size, c) for k, c in (("color", 0), ("normal", 0), ("ao", 1))}
    act = {l.name: _target(l, im) for l in lows}
    for h, l in parts:
        if h is not l:
            _emit(h)
    redo = []
    everything = list(bpy.context.scene.objects)
    b = sc.render.bake
    b.margin, b.use_clear = 0, False
    highs = {h.name for h, _ in parts}

    far = lambda l: reach.get(l.name, reach[None]) if isinstance(reach, dict) else reach

    def run(kind, key, h, l, samples):
        sc.cycles.samples = samples
        bpy.ops.object.select_all(action="DESELECT")
        same = h is l
        l.select_set(True)
        h.select_set(True)
        bpy.context.view_layer.objects.active = l
        act[l.name](key)
        b.use_selected_to_active = not same
        b.cage_extrusion = 0 if same else far(l)
        b.max_ray_distance = far(l) * 2.5
        bpy.ops.object.bake(type=kind)

    # colour and normal: only the pair is in the scene
    for h, l in parts:
        for o in everything:
            o.hide_render = o not in (h, l)
        run("NORMAL", "normal", h, l, 1)
        if h is l:
            _glow(l, "paint")
        run("EMIT", "color", h, l, 1)
        if texels and l.name in texels:
            im["rest"] = _image(f"{name}-rest-{l.name}", size, -9)
            act[l.name] = _target(l, im)
            _glow(l, "cut") if h is l else _emit(h, "orig")
            run("EMIT", "rest", h, l, 1)
            rest = _pixels(im["rest"])[..., :3]
            on = rest[..., 1] > -5
            redo.append((on, rest, texels[l.name]))
    # shade: the light models shade each other
    for o in everything:
        o.hide_render = o not in lows and o not in strips
    sc.world = sc.world or bpy.data.worlds.new("w")
    sc.world.light_settings.distance = near
    for h, l in parts:
        if l.name not in clear:
            for o in lows:  # what swings about over a part must not leave its shade painted there
                o.hide_render = o.name in (swings or {}).get(l.name, ())
            before = _pixels(im["ao"]) if l.name in airy else None
            run("AO", "ao", l, l, 24)
            if before is not None:
                now = _pixels(im["ao"])
                new = now[..., 0] != before[..., 0]
                now[new, :3] = 0.5 + 0.5 * now[new, :3]
                im["ao"].pixels.foreach_set(now.ravel())
    for o in everything:
        o.hide_render = False

    col, nor, occ = (_pixels(im[k]) for k in ("color", "normal", "ao"))
    mask = nor[..., 2] > 0.01
    for on, rest, draw in redo:
        if getattr(draw, "woven", False):
            col[..., :3] = woven(rest, on, col[..., :3], draw)
        else:
            col[on, :3] = draw(rest[on], col[on, :3])
    shade = 1 - ao * (1 - ndimage.gaussian_filter(spread(occ[..., 0], mask), 0.7))
    c = spread(col[..., :3], mask)
    c = np.stack([c[..., 0] * shade, c[..., 1] * shade**1.12, c[..., 2] * shade**1.18], -1)
    # At a hem the rays land on the lining, which faces away: lit as it says, the edge turns black.
    v = nor[..., :3] * 2 - 1
    print(f"{name}: {(mask & (v[..., 2] < 0.3)).sum() / mask.sum():.1%} of the relief faced away or nearly")
    v[v[..., 2] < 0] = (0, 0, 1)
    v[..., 2] = np.maximum(v[..., 2], 0.45)
    v /= np.linalg.norm(v, axis=-1, keepdims=True)
    n = spread(v / 2 + 0.5, mask)
    if strips:
        a, b = band(rows, size)
        c[: len(a)], n[: len(a)] = a, b
    srgb = np.where(c <= 0.0031308, c * 12.92, 1.055 * np.clip(c, 0, 1) ** (1 / 2.4) - 0.055)
    for img, k in ((srgb, "color"), (n, "normal")):
        out = Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8))
        if k == "normal" and relief:
            out = out.resize((relief, relief), Image.BOX)
        out.save(os.path.join(folder, f"{name}-{k}.png"))  # bottom row first, as the graphics card wants it
        out.transpose(Image.FLIP_TOP_BOTTOM).save(os.path.join(folder, f"{name}-{k}.webp"), quality=95)
    print(f"{name}: textures cover {mask.mean():.0%}")
    return save(list(lows) + list(strips), folder, name, extra, keep)


def save(lows, folder, name, extra=None, keep=None):
    """The light model, split where the texture has seams."""
    P, N, U, I, K, at = [], [], [], [], [], 0
    pieces = []
    for l in lows:
        me = l.data
        me.calc_loop_triangles()
        L = len(me.loops)
        vi = np.empty(L, np.int32)
        me.loops.foreach_get("vertex_index", vi)
        uv = np.empty(L * 2, np.float32)
        me.uv_layers[0].data.foreach_get("uv", uv)
        no = np.empty(L * 3, np.float32)
        me.corner_normals.foreach_get("vector", no)
        tri = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tri)
        key = np.concatenate([vi[:, None], np.round(uv.reshape(-1, 2) * 65535), np.round(no.reshape(-1, 3) * 60)], 1).astype(np.int64)
        _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
        P.append(points(l)[vi[first]])
        N.append(no.reshape(-1, 3)[first])
        if keep:
            K.append(painted(l, keep)[vi[first]])
        U.append(uv.reshape(-1, 2)[first])
        I.append(back.ravel()[tri] + at)
        pieces.append([l.name, len(first), len(tri) // 3])
        at += len(first)
    P, N, U, I = np.concatenate(P), np.concatenate(N), np.concatenate(U), np.concatenate(I)
    data = dict(position=P.round(5).ravel().tolist(), normal=N.round(4).ravel().tolist(), uv=U.round(5).ravel().tolist(), index=I.tolist(), pieces=pieces, **(extra or {}))
    if keep:
        data[keep] = np.concatenate(K).round(5).ravel().tolist()
    with open(os.path.join(folder, f"{name}.json"), "w") as f:
        json.dump(data, f)
    print(name, "vertices", len(P), "triangles", len(I) // 3, pieces)
    return data


def show(lows, folder, name):
    """Dresses the light model in its own textures, to look at what the game will get."""
    m = bpy.data.materials.new("baked")
    m.use_nodes = True
    t = m.node_tree
    bsdf = t.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.92
    a, b = t.nodes.new("ShaderNodeTexImage"), t.nodes.new("ShaderNodeTexImage")
    a.image = bpy.data.images.load(os.path.join(folder, f"{name}-color.webp"))
    b.image = bpy.data.images.load(os.path.join(folder, f"{name}-normal.webp"))
    b.image.colorspace_settings.name = "Non-Color"
    nm = t.nodes.new("ShaderNodeNormalMap")
    t.links.new(a.outputs["Color"], bsdf.inputs["Base Color"])
    t.links.new(b.outputs["Color"], nm.inputs["Color"])
    t.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    for l in lows:
        l.data.materials.clear()
        l.data.materials.append(m)
        l.hide_render = False
