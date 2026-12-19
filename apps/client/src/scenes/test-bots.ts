import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';

/**
 * Scripted inputs for the test scene's extra players, so every locomotion state
 * is on screen: each bot circles at its own radius and cycles through walking,
 * sprinting, crouching, standing still and jumping. Test-scene only.
 */
const PHASES = ['WALK', 'SPRINT', 'IDLE', 'CROUCH', 'JUMP'] as const;
const PHASE_TICKS = 60;

export function botInput(index: number, seq: number, tick: number): InputCommand {
  const phase = PHASES[(Math.floor(tick / PHASE_TICKS) + index) % PHASES.length]!;
  const turnRate = 0.02 + index * 0.004;
  const yaw = ((index * 0.7 + tick * turnRate) % (Math.PI * 2)) - Math.PI;
  let buttons = 0;
  let moveY = 1;
  if (phase === 'SPRINT') buttons |= INPUT_BUTTON.SPRINT;
  if (phase === 'CROUCH') buttons |= INPUT_BUTTON.CROUCH;
  if (phase === 'IDLE') moveY = 0;
  if (phase === 'JUMP' && tick % 30 === 0) buttons |= INPUT_BUTTON.JUMP;
  return { seq, tick, moveX: 0, moveY, yaw, pitch: 0, buttons };
}
