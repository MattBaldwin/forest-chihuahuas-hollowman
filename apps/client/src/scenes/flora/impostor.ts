import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Material,
  NoBlending,
  OrthographicCamera,
  Scene,
  type Texture,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';

/** Pixels of the baked billboard (width × height). */
const SIZE = { w: 128, h: 256 };

/**
 * Bake a far-distance billboard of a one-unit-tall tree model: its side-on silhouette, unlit
 * textured vertex colours, on a transparent background (art direction: "Tree: instanced, with billboard
 * LOD"). Returns the texture and how wide the model is, so the cards match it.
 */
export function bakeImpostor(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  textures: { bark: { map: Texture | null }; cards: { map: Texture | null } },
): { texture: Texture; halfWidth: number } {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const halfWidth = Math.max(0.05, Math.abs(box.min.x), box.max.x, Math.abs(box.min.z), box.max.z);
  // Multisampled, then mipmapped, so distant billboards neither stair-step nor shimmer.
  const target = new WebGLRenderTarget(SIZE.w, SIZE.h, {
    samples: 4,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
  });
  const scene = new Scene();
  // Unlit, with the same bark and alpha-tested card textures as the 3D model.
  const materials: Material[] = [
    new MeshBasicMaterial({ vertexColors: true, map: textures.bark.map }),
    new MeshBasicMaterial({
      vertexColors: true,
      map: textures.cards.map,
      alphaTest: 0.5,
      side: DoubleSide,
    }),
  ];
  scene.add(new Mesh(geometry, materials));
  const camera = new OrthographicCamera(-halfWidth, halfWidth, 1.02, 0, -5, 5);
  camera.position.set(0, 0, 2);
  camera.lookAt(0, 0, 0);
  const previous = renderer.getRenderTarget();
  const clear = new Color();
  renderer.getClearColor(clear);
  const alpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(previous);
  renderer.setClearColor(clear, alpha);
  for (const m of materials) m.dispose();
  // Keep the resolved texture; free the multisampled framebuffers behind it.
  const texture = target.texture;
  target.texture = texture.clone();
  target.dispose();
  return { texture, halfWidth };
}

/** Two crossed cards, one unit tall and `2 × halfWidth` wide, trunk base at the origin. */
export function impostorGeometry(halfWidth: number): BufferGeometry {
  const w = halfWidth;
  const pos = [
    // card along X
    -w,
    0,
    0,
    w,
    0,
    0,
    w,
    1.02,
    0,
    -w,
    1.02,
    0,
    // card along Z
    0,
    0,
    -w,
    0,
    0,
    w,
    0,
    1.02,
    w,
    0,
    1.02,
    -w,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  // Normals face up-ish so moonlight lights both cards the same way.
  g.setAttribute(
    'normal',
    new BufferAttribute(new Float32Array(Array.from({ length: 8 }, () => [0, 1, 0]).flat()), 3),
  );
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  g.computeBoundingSphere();
  return g;
}

export function impostorMaterial(texture: Texture): MeshStandardMaterial {
  return new MeshStandardMaterial({
    map: texture,
    alphaTest: 0.45,
    alphaToCoverage: true,
    side: DoubleSide,
    roughness: 1,
  });
}

/**
 * How much of a baked billboard a tree covers, read back from the GPU (debug handles and tests,
 * #177): `coverage` is the fraction of pixels the cards' alpha test keeps, and `luma` the mean
 * brightness (0–255) of those pixels. A billboard lost with the WebGL context reads as empty
 * (nothing kept) or as a black rectangle (everything kept, luma near 0).
 */
export function impostorCoverage(
  renderer: WebGLRenderer,
  texture: Texture,
): { coverage: number; luma: number } {
  const target = new WebGLRenderTarget(SIZE.w / 2, SIZE.h / 2);
  const scene = new Scene();
  // Copy colour and alpha as they are (an opaque material would write alpha 1).
  const material = new MeshBasicMaterial({ map: texture, transparent: true, blending: NoBlending });
  const plane = new BufferGeometry();
  plane.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
  );
  plane.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  plane.setIndex([0, 1, 2, 0, 2, 3]);
  scene.add(new Mesh(plane, material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, -1, 1);
  const previous = renderer.getRenderTarget();
  const clear = new Color();
  renderer.getClearColor(clear);
  const alpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(target.width * target.height * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
  } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear, alpha);
    target.dispose();
    material.dispose();
    plane.dispose();
  }
  let kept = 0;
  let luma = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 115) continue; // the cards' alpha test (0.45)
    kept++;
    luma += (pixels[i]! + pixels[i + 1]! + pixels[i + 2]!) / 3;
  }
  return { coverage: kept / (pixels.length / 4), luma: kept ? luma / kept : 0 };
}
