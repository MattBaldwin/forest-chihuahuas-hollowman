import type { AiState, AiStateName } from '../brain';
import { attack } from './attack';
import { chase } from './chase';
import { flee } from './flee';
import { idle } from './idle';
import { investigate } from './investigate';
import { patrol } from './patrol';
import { stunned } from './stunned';

/** Every state, by name. One file per state: add a file and its line here. */
export const AI_STATE_TABLE: Readonly<Record<AiStateName, AiState>> = {
  IDLE: idle,
  PATROL: patrol,
  INVESTIGATE: investigate,
  CHASE: chase,
  ATTACK: attack,
  FLEE: flee,
  STUNNED: stunned,
};
