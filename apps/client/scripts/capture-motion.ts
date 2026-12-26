/**
 * Take the swings' recorded motion out of Quaternius's "Universal Animation Library 2" (CC0, see
 * ASSETS.md) into `src/characters/captured-motion.json` (#310): each bone's turn in space from the
 * T-pose, the hips' path and the ankles', 30 times a second. No meshes and no skeleton: what is
 * kept fits any body whose bones point the same way.
 *
 *   pnpm --filter @fch/client exec tsx scripts/capture-motion.ts <UAL2_Standard.glb>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { AnimationClip, AnimationMixer, LoopOnce, type Object3D, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const CLIPS = ['Sword_Regular_Combo', 'Sword_Regular_A_Rec', 'Sword_Regular_B_Rec'];
const FPS = 30;
/** Our bone → theirs, and the bone it points at. */
const MAP: Record<string, readonly [string, string]> = {
  Hips: ['pelvis', 'spine_01'],
  Abdomen: ['spine_01', 'spine_02'],
  Torso: ['spine_02', 'spine_03'],
  Chest: ['spine_03', 'neck_01'],
  Neck: ['neck_01', 'Head'],
  Head: ['Head', 'Head'],
};
for (const [side, s] of [
  ['L', 'l'],
  ['R', 'r'],
])
  Object.assign(MAP, {
    [`Shoulder.${side}`]: [`clavicle_${s}`, `upperarm_${s}`],
    [`UpperArm.${side}`]: [`upperarm_${s}`, `lowerarm_${s}`],
    [`LowerArm.${side}`]: [`lowerarm_${s}`, `hand_${s}`],
    [`Hand.${side}`]: [`hand_${s}`, `middle_01_${s}`],
    [`UpperLeg.${side}`]: [`thigh_${s}`, `calf_${s}`],
    [`LowerLeg.${side}`]: [`calf_${s}`, `foot_${s}`],
    [`Foot.${side}`]: [`foot_${s}`, `ball_${s}`],
  });

const file = process.argv.slice(2).find((a) => a !== '--');
if (!file) throw new Error('usage: capture-motion.ts <UAL2_Standard.glb>');
const buf = readFileSync(file);
const gltf = await new GLTFLoader().parseAsync(
  buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
  '',
);
const root: Object3D = gltf.scene;
const mixer = new AnimationMixer(root);
const bone = (n: string) => {
  const found = root.getObjectByName(n);
  if (!found) throw new Error(`no bone "${n}"`);
  return found;
};
const place = (n: string) => bone(n).getWorldPosition(new Vector3());
const turn = (n: string) => bone(n).getWorldQuaternion(new Quaternion());
const clipOf = (name: string) => {
  const clip = AnimationClip.findByName(gltf.animations, name);
  if (!clip) throw new Error(`no clip "${name}"`);
  return clip;
};
function pose(clip: AnimationClip, seconds: number): void {
  mixer.stopAllAction();
  const action = mixer.clipAction(clip).reset();
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(Math.min(clip.duration, seconds));
  root.updateMatrixWorld(true);
}
const whole = (v: readonly number[]) => v.map((x) => Math.round(x * 1e4));

const bones = Object.keys(MAP);
pose(clipOf('A_TPose'), 0);
const undo = bones.map((b) => turn(MAP[b]![0]).invert());
const rest = {
  dirs: bones.map((b) => {
    const [from, to] = MAP[b]!;
    return whole(place(to).sub(place(from)).normalize().toArray());
  }),
  hip: place('pelvis').toArray(),
  ankle: place('foot_l').toArray(),
  leg: place('thigh_l').distanceTo(place('calf_l')) + place('calf_l').distanceTo(place('foot_l')),
};
const clips = Object.fromEntries(
  CLIPS.map((name) => {
    const clip = clipOf(name);
    const frames = Math.round(clip.duration * FPS) + 1;
    const [quats, hip, feet]: number[][] = [[], [], []];
    const last: Quaternion[] = [];
    for (let f = 0; f < frames; f++) {
      pose(clip, f / FPS);
      bones.forEach((b, i) => {
        const q = turn(MAP[b]![0]).multiply(undo[i]!);
        if (last[i] && last[i].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        last[i] = q;
        quats!.push(...whole(q.toArray()));
      });
      hip!.push(...whole(place('pelvis').toArray()));
      feet!.push(...whole(place('foot_l').toArray()), ...whole(place('foot_r').toArray()));
    }
    return [name, { frames, quats, hip, feet }];
  }),
);
const out = new URL('../src/characters/captured-motion.json', import.meta.url);
writeFileSync(out, `${JSON.stringify({ fps: FPS, bones, rest, clips })}\n`);
console.log(`${CLIPS.length} clips → ${out.pathname}`);
