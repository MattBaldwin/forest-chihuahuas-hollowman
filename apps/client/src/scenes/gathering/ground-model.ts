import {
  Box3,
  BufferAttribute,
  Color,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * How an item's model (#194) is re-made to lie on the ground (#37, #341): the recipe the build-time
 * bake runs (`scripts/ground-models/bake.ts`, #352). The game never runs it: it loads the baked
 * file (`world-item-models.ts`). A change here makes every baked model stale
 * (`tests/ground-models.test.ts`) until `pnpm --filter @fch/client ground-models:bake` is run.
 *
 * - **One shader program.** Every part gets one `MeshStandardMaterial` of the same kind as the
 *   world-item sack's (a colour map, a normal map, vertex colours, scalar roughness), so all
 *   items share the program the sack already compiles: nothing new on Low (40 programs).
 *   The material's own colour is baked into the vertex colours; sheen, clearcoat and the like
 *   are dropped, and everything is opaque.
 * - **Readable.** Small items are scaled up to `MIN_SIZE` across (at most `MAX_SCALE` times) so
 *   an acorn reads on the forest floor from a phone, and every model rests on the ground.
 */

/**
 * Each part glows faintly with its own mean colour times this, so a find reads at night outside
 * the flashlight's beam (a uniform: no new shader program). Little against daylight.
 */
export const GLINT = 0.12;

/**
 * How finely an item on the ground is built (`ItemModelKit.detail`; the icon studio builds at 1).
 * A find is a few centimetres across on a phone screen: at full detail some models cost over
 * 100k triangles and seconds of a phone's main thread at the moment they are found (#341).
 */
export const GROUND_DETAIL = 0.3;

/** The smallest a dropped item is drawn across, metres. */
export const MIN_SIZE = 0.26;
/** The most a dropped item is enlarged. */
export const MAX_SCALE = 4;

/** How much to scale a model `size` across so it reads on the ground. */
export function dropScale(size: number): number {
  if (!(size > 0)) return 1;
  return Math.min(MAX_SCALE, Math.max(1, MIN_SIZE / size));
}

/**
 * `geometry` (in the model's space) with the material's colour baked into white-defaulted vertex
 * colours, and a UV set (zero where it had none). A double-sided part gets its back faces as
 * geometry (reversed, normals flipped): the ground material is one-sided, because double-sided
 * is another shader program.
 */
function bake(
  geometry: BufferGeometry,
  color: Color,
  hadVertexColors: boolean,
  doubleSided: boolean,
): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const existing = hadVertexColors ? g.getAttribute('color') : undefined;
  // A model's own colour can be NaN where its maths slips (a power of a value a rounding error
  // below zero): it would draw black, and make the whole part's glint NaN. Count it as 0.
  const channel = (v: number) => (Number.isFinite(v) ? v : 0);
  for (let i = 0; i < n; i++) {
    const r = existing ? channel(existing.getX(i)) : 1;
    const gg = existing ? channel(existing.getY(i)) : 1;
    const b = existing ? channel(existing.getZ(i)) : 1;
    colors[i * 3] = r * color.r;
    colors[i * 3 + 1] = gg * color.g;
    colors[i * 3 + 2] = b * color.b;
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  }
  return doubleSided ? withBackFaces(g) : g;
}

/** The part's own emissive, or a faint glow of its mean vertex colour if that is brighter. */
function glint(geometry: BufferGeometry, own: Color | undefined, intensity: number): Color {
  const colors = geometry.getAttribute('color');
  const mean = new Color(0, 0, 0);
  for (let i = 0; i < colors.count; i++) {
    mean.r += colors.getX(i);
    mean.g += colors.getY(i);
    mean.b += colors.getZ(i);
  }
  mean.multiplyScalar(GLINT / Math.max(1, colors.count));
  const lit = own ? own.clone().multiplyScalar(intensity) : new Color(0, 0, 0);
  const sum = (c: Color) => c.r + c.g + c.b;
  return sum(lit) > sum(mean) ? lit : mean;
}

/** A non-indexed geometry with every triangle also facing the other way. */
function withBackFaces(g: BufferGeometry): BufferGeometry {
  const n = g.getAttribute('position').count;
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name);
    const size = a.itemSize;
    const out = new Float32Array(n * 2 * size);
    for (let i = 0; i < n * size; i++) out[i] = a.array[i] as number;
    for (let t = 0; t < n; t += 3) {
      // Triangle (a, b, c) again as (a, c, b).
      for (const [k, from] of [
        [0, 0],
        [1, 2],
        [2, 1],
      ] as const) {
        for (let c = 0; c < size; c++) {
          const v = a.array[(t + from) * size + c] as number;
          out[(n + t + k) * size + c] = name === 'normal' ? -v : v;
        }
      }
    }
    g.setAttribute(name, new BufferAttribute(out, size));
  }
  return g;
}

/**
 * How to turn a model so it lies on the ground: a flat thing modelled upright (a cloth facing the
 * icon camera) is laid down, its thin side up. Null when it already rests as it should.
 */
export function layFlat(size: Vector3): 'X' | 'Z' | null {
  const thin = Math.min(size.x, size.z);
  if (thin >= size.y * FLAT) return null;
  return size.z <= size.x ? 'Z' : 'X';
}
/** Thinner across than this fraction of its height, a model is laid flat. */
const FLAT = 0.35;

/** The model's meshes, re-made for the ground (see the module comment), scaled and grounded. */
export function groundModel(
  built: Object3D,
  blank: { map: Texture; normalMap: Texture },
): { template: Group; textures: Texture[]; geometries: BufferGeometry[]; materials: Material[] } {
  built.updateMatrixWorld(true);
  const template = new Group();
  const textures: Texture[] = [];
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  /** Parts with the same material, merged: one draw call each (a cloth's threads are 18 parts). */
  const groups = new Map<
    string,
    { std: Partial<MeshStandardMaterial>; name: string; parts: BufferGeometry[] }
  >();
  built.traverse((node) => {
    if (!(node instanceof Mesh) || !node.visible) return;
    const source = (Array.isArray(node.material) ? node.material[0] : node.material) as Material;
    const std = source as Partial<MeshStandardMaterial>;
    const geometry = bake(
      node.geometry as BufferGeometry,
      std.color instanceof Color ? std.color : new Color(1, 1, 1),
      std.vertexColors === true && !!node.geometry.getAttribute('color'),
      source.side === DoubleSide,
    );
    geometry.applyMatrix4(node.matrixWorld);
    const key = [
      std.map?.uuid ?? '-',
      std.normalMap?.uuid ?? '-',
      std.normalScale ? `${std.normalScale.x},${std.normalScale.y}` : '-',
      std.roughness ?? '-',
      std.metalness ?? '-',
      std.emissive ? `${std.emissive.getHexString()}*${std.emissiveIntensity ?? 1}` : '-',
    ].join('|');
    const group = groups.get(key);
    if (group) group.parts.push(geometry);
    else groups.set(key, { std, name: source.name || node.name, parts: [geometry] });
  });
  for (const { std, name, parts } of groups.values()) {
    const geometry = parts.length === 1 ? (parts[0] as BufferGeometry) : mergeGeometries(parts);
    if (parts.length > 1) for (const part of parts) part.dispose();
    const material = new MeshStandardMaterial({
      name: `world-item:${name}`,
      vertexColors: true,
      map: std.map ?? blank.map,
      normalMap: std.normalMap ?? blank.normalMap,
      normalScale: std.normalScale?.clone() ?? new Vector2(1, 1),
      roughness: std.roughness ?? 0.8,
      metalness: std.metalness ?? 0,
      emissive: glint(geometry, std.emissive, std.emissiveIntensity ?? 1),
    });
    for (const t of [std.map, std.normalMap]) if (t && !textures.includes(t)) textures.push(t);
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    template.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  }
  let box = new Box3().setFromObject(template);
  const flat = layFlat(box.getSize(new Vector3()));
  if (flat) {
    // Thin along z: tip it back (+z turns up). Thin along x: onto its side (+x turns up).
    const turn = new Matrix4();
    if (flat === 'Z') turn.makeRotationX(-Math.PI / 2);
    else turn.makeRotationZ(Math.PI / 2);
    for (const g of geometries) g.applyMatrix4(turn);
    box = new Box3().setFromObject(template);
  }
  const size = box.getSize(new Vector3());
  const s = dropScale(Math.max(size.x, size.y, size.z));
  // Rest on the ground (y = 0), centred over the drop point.
  const centre = box.getCenter(new Vector3());
  for (const g of geometries) g.translate(-centre.x, -box.min.y, -centre.z);
  template.scale.setScalar(s);
  return { template, textures, geometries, materials };
}
