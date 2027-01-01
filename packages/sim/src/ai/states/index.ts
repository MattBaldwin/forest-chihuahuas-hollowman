import type { AiState, AiStateName } from '../brain';
import { attack } from './attack';
import { breach } from './breach';
import { chase } from './chase';
import { escape } from './escape';
import { dive } from './dive';
import { flee } from './flee';
import { follow } from './follow';
import { idle } from './idle';
import { investigate } from './investigate';
import { patrol } from './patrol';
import { steal } from './steal';
import { perch } from './perch';
import { retreat } from './retreat';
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
  STEAL: steal,
  ESCAPE: escape,
  PERCH: perch,
  DIVE: dive,
  RETREAT: retreat,
  FOLLOW: follow,
  BREACH: breach,
};
