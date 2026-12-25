/**
 * Playback that cannot pop. Every clip on a layer keeps its own weight; each frame the wanted one
 * takes a share of all the others, so the weights always add up to one and move smoothly however
 * often the choice changes mid-blend (three's own `fadeOut` restarts from full weight when it is
 * interrupted, which snaps the pose).
 */
import type { AnimationAction, AnimationClip, AnimationMixer } from 'three';

/** How fast a choice takes over: 95% of the way in this many seconds. */
export const SETTLE = { move: 0.2, act: 0.1, back: 0.22 };

export class BlendLayer {
  private readonly actions: AnimationAction[] = [];
  private current = 0;
  private settle = SETTLE.move;

  /** Every action runs all the time at some weight, so nothing starts or stops with a jump. */
  add(mixer: AnimationMixer, clip: AnimationClip): number {
    const action = mixer.clipAction(clip);
    action.play();
    action.enabled = true;
    action.setEffectiveWeight(this.actions.length === 0 ? 1 : 0);
    // Time is ours to set (gaits share a phase, one-shots stop on their last frame).
    action.timeScale = 0;
    return this.actions.push(action) - 1;
  }
  choose(index: number, settle: number): void {
    this.current = index;
    this.settle = settle;
  }
  setTime(index: number, time: number): void {
    this.actions[index]!.time = time;
  }
  weight(index: number): number {
    return this.actions[index]!.getEffectiveWeight();
  }
  update(dt: number): void {
    const k = 1 - Math.exp((-3 * dt) / this.settle);
    this.actions.forEach((a, i) => {
      const w = a.weight + ((i === this.current ? 1 : 0) - a.weight) * k;
      a.setEffectiveWeight(w < 1e-4 ? 0 : w);
    });
  }
}
