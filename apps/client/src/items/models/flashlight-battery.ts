import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { paintedTexture } from '../kit/canvas';
import { line, roundedProfile, sweep } from '../kit/geometry';
import { noise3, seeded } from '../kit/noise';
import { defineItemModel } from '../model';

/**
 * A D cell: a printed steel can (charcoal, with a copper-coloured top band and no brand),
 * nickel terminals and a little wear.
 */

const LENGTH = 0.0615;
const RADIUS = 0.0171;

/** The wrapper, u around and v along the cell (0 at the − end). */
function wrapper() {
  return paintedTexture(1024, (ctx, s) => {
    const rnd = seeded(17);
    const band = s * 0.64;
    ctx.fillStyle = '#1b1d1f';
    ctx.fillRect(0, 0, s, s);
    // Canvas y runs down, v up: the top band is at the top of the canvas.
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, '#7a4d2c');
    g.addColorStop(0.5, '#93633a');
    g.addColorStop(1, '#7a4d2c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s - band);
    ctx.fillStyle = '#c9b48c';
    ctx.fillRect(0, s - band - 6, s, 4);
    // Print: the cell size and voltage, along the cell's length.
    ctx.save();
    ctx.translate(s * 0.13, s * 0.82);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#d8d2c4';
    ctx.font = '700 150px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText('D', 0, 0);
    // "ALKALINE" over "1.5V", beside the "D" along the cell's length, so all three print within
    // the same span of the circumference and face the camera together.
    ctx.font = '600 44px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText('ALKALINE', 130, -62);
    ctx.font = '600 56px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.fillText('1.5V', 130, 0);
    ctx.restore();
    ctx.fillStyle = '#d8d2c4';
    ctx.font = '700 70px "Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.save();
    ctx.translate(s * 0.75, s * 0.3);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('+', 0, 0);
    ctx.restore();
    // Scuffs and grime.
    for (let k = 0; k < 140; k++) {
      ctx.strokeStyle = `rgba(${rnd() < 0.5 ? '200,190,170' : '10,8,6'}, ${0.08 + rnd() * 0.18})`;
      ctx.lineWidth = 0.5 + rnd() * 1.5;
      const x = rnd() * s;
      const y = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 12);
      ctx.stroke();
    }
  });
}

/** Roughness and metalness of the wrapper: the copper band is metallic film. */
function wrapperData() {
  return paintedTexture(
    256,
    (ctx, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x += 4) {
          const r = 0.38 + 0.18 * noise3(x * 0.05, y * 0.05, 0, 23);
          // Green: roughness. Blue: metalness (three reads G and B).
          const metal = y < s * 0.36 ? 0.75 : 0.15;
          ctx.fillStyle = `rgb(0, ${Math.round(r * 255)}, ${Math.round(metal * 255)})`;
          ctx.fillRect(x, y, 4, 1);
        }
      }
    },
    { color: false },
  );
}

export default defineItemModel({
  asset: 'models/items/flashlight-battery',
  uses: [],
  async build(kit) {
    const cell = sweep({
      path: line(new Vector3(0, -LENGTH / 2, 0), new Vector3(0, LENGTH / 2, 0)),
      radius: (t) => roundedProfile(t, LENGTH, RADIUS, 0.0016),
      lengthSegments: kit.segments(200, 6),
      radialSegments: kit.segments(96, 12),
      uRepeat: 1,
      vScale: LENGTH,
    });
    const data = wrapperData();
    const can = new Mesh(
      cell,
      new MeshStandardMaterial({
        map: wrapper(),
        roughnessMap: data,
        metalnessMap: data,
        roughness: 1,
        metalness: 1,
      }),
    );
    const nickel = new MeshStandardMaterial({ color: 0xb9b6ad, metalness: 1, roughness: 0.32 });
    const root = new Group();
    const top = new Mesh(new CylinderGeometry(RADIUS * 0.86, RADIUS * 0.86, 0.0006, 64), nickel);
    top.position.y = LENGTH / 2 - 0.0001;
    const nub = new Mesh(new CylinderGeometry(0.0045, 0.0048, 0.0016, 48), nickel);
    nub.position.y = LENGTH / 2 + 0.0008;
    const bottom = new Mesh(new CylinderGeometry(RADIUS * 0.9, RADIUS * 0.9, 0.0006, 64), nickel);
    bottom.position.y = -LENGTH / 2 + 0.0001;
    root.add(can, top, nub, bottom);
    return root;
  },
  icon: { yaw: 150, pitch: 35, roll: -55 },
});
