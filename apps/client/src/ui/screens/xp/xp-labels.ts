/**
 * Words and numbers for the XP bar and level-up feedback (#43). Display only: XP and levels are
 * the authority's; perks are read from the content's progression to name what a level gave.
 */
import { ProgressionType, type ContentRegistry, type StatModifier } from '@fch/content';
import type { ProgressionState, XpSource } from '@fch/protocol';
import type { XpGainView } from '../../../state/game-store';
import { STAT_FORMAT, formatNumber } from '../inventory/model';

const grouped = new Intl.NumberFormat('en-US');

/**
 * Progress within the current level, on the same scale as the bar: "160 / 370 XP" means 160 of
 * the 370 XP this level spans. "Max level" at the cap.
 */
export function xpLine(p: ProgressionState): string {
  if (p.nextLevelXp === null) return 'Max level';
  const into = Math.max(0, p.xp - p.levelXp);
  return `${grouped.format(into)} / ${grouped.format(p.nextLevelXp - p.levelXp)} XP`;
}

/** For screen readers and the tooltip: "160 XP to level 5 · 340 XP in all". */
export function xpDetail(p: ProgressionState): string {
  const total = `${grouped.format(p.xp)} XP in all`;
  if (p.nextLevelXp === null) return `Max level · ${total}`;
  return `${grouped.format(p.nextLevelXp - p.xp)} XP to level ${p.level + 1} · ${total}`;
}

/** "+40 XP". */
export function gainLabel(gain: Pick<XpGainView, 'gained'>): string {
  return `+${grouped.format(gain.gained)} XP`;
}

const SOURCE_TEXT: Readonly<Record<Exclude<XpSource, 'SYNC'>, string>> = {
  KILL: 'Kill',
  POI_DISCOVERY: 'New place found',
  RECRUITMENT: 'Chihuahua recruited',
  CAMP_UPGRADE: 'Camp upgraded',
  START: 'Test start',
};

/** Why the XP came: "Kill", or "Night kill outside the light ×1.5" with the bonus. */
export function gainNote(gain: Pick<XpGainView, 'source' | 'multiplier'>): string {
  if (gain.source === 'SYNC') return '';
  if (gain.source === 'KILL' && gain.multiplier > 1) {
    return `Night kill outside the light ×${formatNumber(gain.multiplier, 2)}`;
  }
  return SOURCE_TEXT[gain.source];
}

/** One perk as a line: "+4 max stamina", "+2% move speed". */
export function perkLine(m: StatModifier): string {
  const label = STAT_FORMAT[m.stat].label.toLowerCase();
  if (m.op === 'ADD') {
    return `${m.value >= 0 ? '+' : '−'}${formatNumber(Math.abs(m.value), 2)} ${label}`;
  }
  const pct = Math.round((m.value - 1) * 100);
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% ${label}`;
}

/**
 * What reaching `level` from `level - levelsGained` gave, one line per stat, summed across the
 * levels crossed (ADDs add; MULTIPLYs multiply), in the order stats first appear.
 */
export function perkLines(content: ContentRegistry, level: number, levelsGained: number): string[] {
  const def = content.all(ProgressionType)[0];
  if (!def) return [];
  const totals = new Map<string, StatModifier>();
  for (let l = Math.max(2, level - levelsGained + 1); l <= level; l++) {
    for (const m of def.levels[l - 1]?.perks ?? []) {
      const key = `${m.stat}:${m.op}`;
      const prev = totals.get(key);
      const value = prev ? (m.op === 'ADD' ? prev.value + m.value : prev.value * m.value) : m.value;
      totals.set(key, { ...m, value });
    }
  }
  return [...totals.values()].map(perkLine);
}
