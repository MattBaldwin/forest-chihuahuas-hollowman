import { SessionPresetType, resolveText } from '@fch/content';
import {
  MAX_PARTY_SIZE,
  NAME_MAX_LENGTH,
  type EntityId,
  type EntityState,
  type InventoryState,
  type PartyRecord,
  type TransformState,
} from '@fch/protocol';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { gameContent } from '../../../content';
import {
  challengeText,
  chooseSendHome,
  itemLabel,
  missingText,
  pressMethod,
  reopenNaming,
  skipNaming,
  submitName,
  typeDef,
  useChihuahuaState,
  type ChihuahuaNotice,
  type ChihuahuaState,
  type Cue,
  type TrialView,
} from '../../../state/chihuahua-store';
import { useGameState } from '../../../state/game-store';
import { useHideUnderCards } from '../../hide-under-cards';
import { useUnderCards } from '../downed/fit-between';
import styles from './ChihuahuaHud.module.css';
import { setNamingShown } from './naming-shown';

/** How long a cue or notice stays up, ms (matches the CSS fades). */
const CUE_MS = 2500;
const NOTICE_MS = 3000;
/** No naming prompt while a foe is this near, metres (owner: naming never blocks play). */
const FOE_NEAR = 15;

/**
 * Wild chihuahuas and the party on the HUD (#64), plain and working (final screens come later):
 * what the chihuahua in reach asks for, a trial's progress, where a bark or growl came from, a
 * small naming prompt that never blocks play, and the party. Every button sends an intent.
 */
export function ChihuahuaHud() {
  const state = useChihuahuaState((s) => s);
  const inventory = useGameState((s) => s.inventory);
  // Snapshots arrive 20 times a second: subscribe to what they decide (primitives), so the HUD
  // re-renders when those change, not on every snapshot.
  const nearKey = useGameState((s) => {
    const n = nearestWild(selfOf(s), s.entities, state.wild, recruitReach());
    return n ? `${n.eid}|${n.chihuahuaId}` : '';
  });
  const calm = useGameState((s) => {
    const self = selfOf(s);
    return !!self && isCalm(self, s.entities);
  });
  const cueShown = useFresh(state.cue?.id ?? null, CUE_MS);
  const noticeShown = useFresh(state.notice?.id ?? null, NOTICE_MS);
  // Positions only while something points (a fresh cue, or a trial): then every snapshot counts.
  const pointing = (state.cue !== null && cueShown) || state.trial !== null;
  const self = useGameState((s) => (pointing ? (selfOf(s)?.transform ?? null) : null));
  const dogAt = useGameState((s) =>
    state.trial ? (s.entities[state.trial.dog]?.transform ?? null) : null,
  );
  const [eid, chihuahuaId] = nearKey.split('|');
  return (
    <ChihuahuaHudView
      state={state}
      near={nearKey ? { eid: Number(eid), chihuahuaId: chihuahuaId! } : null}
      calm={calm}
      inventory={inventory}
      cueShown={cueShown}
      noticeShown={noticeShown}
      self={self}
      dogAt={dogAt}
    />
  );
}

function selfOf(s: {
  localEntityId: EntityId | null;
  entities: Readonly<Record<EntityId, EntityState>>;
}): EntityState | undefined {
  return s.localEntityId === null ? undefined : s.entities[s.localEntityId];
}

export interface ChihuahuaHudViewProps {
  state: ChihuahuaState;
  /** The wild chihuahua in reach, if any (`nearestWild`). */
  near: { eid: EntityId; chihuahuaId: string } | null;
  /** Unhurt with no foe near (`isCalm`): a moment to ask for a name. */
  calm: boolean;
  inventory: InventoryState | null;
  /** Whether the cue and the notice are still up (they fade). */
  cueShown: boolean;
  noticeShown: boolean;
  /** Where the player is and faces, while a cue or the trial pointer shows. */
  self: TransformState | null;
  /** Where the trial's chihuahua is, during a trial. */
  dogAt: TransformState | null;
}

/** The HUD as a pure view of its state (tests render it directly). */
export function ChihuahuaHudView({
  state,
  near,
  calm,
  inventory,
  cueShown,
  noticeShown,
  self,
  dogAt,
}: ChihuahuaHudViewProps) {
  const { party, trial, cue, notice, skipped, choosing } = state;
  const members = party?.members ?? [];
  const toName = members.find((m) => !m.named && !skipped.has(m.instanceId));
  return (
    <>
      {cue && cueShown && self && <CueBadge cue={cue} self={self} />}
      {trial && self && dogAt && <TrialPointer self={self} dog={dogAt} />}
      <div className={styles.anchor}>
        {notice && noticeShown && <Notice notice={notice} />}
        {trial && <TrialBar trial={trial} />}
        {choosing ? (
          <SendHomeChooser members={members} />
        ) : (
          !trial &&
          near && (
            <Methods
              dog={near.eid}
              chihuahuaId={near.chihuahuaId}
              inventory={inventory}
              partySize={members.length}
            />
          )
        )}
      </div>
      {toName && calm && !trial && !choosing && (
        <NamePrompt key={toName.instanceId} member={toName} />
      )}
    </>
  );
}

let reach: number | undefined;
/** How near an offer can be made from, metres: the session preset's (content), read once. */
function recruitReach(): number {
  reach ??= gameContent().all(SessionPresetType)[0]?.chihuahuaEncounters.recruit.reach ?? 3;
  return reach;
}

/** The nearest wild chihuahua (of a known type) within `reach` of the player, if any. */
export function nearestWild(
  self: EntityState | undefined,
  entities: Readonly<Record<EntityId, EntityState>>,
  wild: ReadonlyMap<EntityId, string>,
  reach: number,
): { eid: EntityId; chihuahuaId: string } | null {
  const at = self?.transform;
  if (!at) return null;
  let best: { eid: EntityId; chihuahuaId: string } | null = null;
  let bestD = reach;
  for (const [eid, chihuahuaId] of wild) {
    const t = entities[eid]?.transform;
    if (!t || entities[eid]?.kind !== 'CHIHUAHUA') continue;
    const d = Math.hypot(t.x - at.x, t.z - at.z);
    if (d <= bestD) {
      best = { eid, chihuahuaId };
      bestD = d;
    }
  }
  return best;
}

/** Unhurt, and no foe near: a moment to name a chihuahua. */
export function isCalm(
  self: EntityState,
  entities: Readonly<Record<EntityId, EntityState>>,
): boolean {
  const c = self.combat;
  if (c && c.health < c.healthMax) return false;
  const at = self.transform;
  if (!at) return false;
  return !Object.values(entities).some(
    (e) =>
      e.kind === 'ENEMY' &&
      e.transform &&
      Math.hypot(e.transform.x - at.x, e.transform.z - at.z) < FOE_NEAR,
  );
}

function count(inv: InventoryState | null, itemId: string): number {
  return (inv?.slots ?? []).reduce((n, s) => n + (s?.itemId === itemId ? s.count : 0), 0);
}

/** One button per way to win it; a missing item is said on the button, never a dead button. */
function Methods({
  dog,
  chihuahuaId,
  inventory,
  partySize,
}: {
  dog: EntityId;
  chihuahuaId: string;
  inventory: InventoryState | null;
  partySize: number;
}) {
  const def = typeDef(chihuahuaId);
  if (!def) return null;
  const full = partySize >= MAX_PARTY_SIZE;
  return (
    <div className={styles.methods} data-testid="chihuahua-methods">
      <div className={styles.title}>
        Wild {resolveText(def.name)} <span className={styles.rarity}>{def.rarity}</span>
      </div>
      {def.recruitment.map((m, i) => {
        if (m.kind === 'PURIFY') return null;
        let label: string;
        let short = false;
        if (m.kind === 'OFFERING') {
          const missing = m.items
            .map((it) => ({ itemId: it.item, needed: it.count, have: count(inventory, it.item) }))
            .filter((x) => x.have < x.needed);
          short = missing.length > 0;
          label = short
            ? `NEEDS ${missingText(missing)}`
            : `OFFER ${m.items.map((it) => `${it.count} ${itemLabel(it.item)}`).join(' + ')}`;
        } else {
          label = `TRIAL: ${challengeText(m.challenge).toUpperCase()}${m.durationSeconds ? ` · ${m.durationSeconds} S` : ''}`;
        }
        return (
          <button
            key={i}
            type="button"
            className={`ui-interactive ${styles.method}`}
            data-short={short ? 'true' : 'false'}
            data-testid={`recruit-method-${i}`}
            onClick={() => pressMethod(dog, i, partySize, MAX_PARTY_SIZE)}
          >
            {full ? `PARTY FULL · ${label}` : label}
          </button>
        );
      })}
    </div>
  );
}

/** Party full: who goes home if this one joins. Nobody leaves unless it does. */
function SendHomeChooser({ members }: { members: readonly PartyRecord[] }) {
  return (
    <div className={styles.methods} data-testid="send-home-chooser">
      <div className={styles.title}>Party full: who goes home if it joins?</div>
      {members.map((m) => (
        <button
          key={m.instanceId}
          type="button"
          className={`ui-interactive ${styles.method}`}
          data-testid={`send-home-${m.instanceId}`}
          onClick={() => chooseSendHome(m.instanceId)}
        >
          {m.name}
        </button>
      ))}
      <button
        type="button"
        className={`ui-interactive ${styles.method}`}
        data-testid="send-home-none"
        onClick={() => chooseSendHome(null)}
      >
        Leave it
      </button>
    </div>
  );
}

function TrialBar({ trial }: { trial: TrialView }) {
  return (
    <div className={styles.trial} data-testid="trial-bar" role="status">
      <div className={styles.trialLabel}>{challengeText(trial.challenge)}</div>
      <div className={styles.track}>
        <div className={styles.fill} style={{ width: `${Math.round(trial.progress * 100)}%` }} />
      </div>
    </div>
  );
}

function Notice({ notice }: { notice: ChihuahuaNotice }) {
  return (
    <div
      key={notice.id}
      className={styles.notice}
      data-tone={notice.tone}
      role="status"
      data-testid="chihuahua-notice"
    >
      {notice.text}
    </div>
  );
}

/** The local player's party, for the HUD's top-right column (under the menu buttons). */
export function PartyList() {
  const party = useChihuahuaState((s) => s.party);
  return party && party.members.length > 0 ? <PartyChips members={party.members} /> : null;
}

/** The party as chips; an unnamed member's chip brings its naming prompt back. */
export function PartyChips({ members }: { members: readonly PartyRecord[] }) {
  // A name never shows through a card over it (playable 16: through the woke card's edge).
  const list = useRef<HTMLDivElement>(null);
  useHideUnderCards(list);
  return (
    <div
      ref={list}
      className={styles.party}
      data-testid="party-list"
      aria-label="Party"
      data-guide-clear
    >
      {members.map((m) => (
        <button
          key={m.instanceId}
          type="button"
          className={`ui-interactive ${styles.chip}`}
          data-named={m.named ? 'true' : 'false'}
          data-testid="party-member"
          onClick={() => (m.named ? undefined : reopenNaming(m.instanceId))}
        >
          {m.name}
        </button>
      ))}
    </div>
  );
}

/** A small prompt to name a recruit; it never blocks play, and "Later" puts it away. */
function NamePrompt({ member }: { member: PartyRecord }) {
  const [name, setName] = useState('');
  // The guide card steps aside while it is up (item 9 of the #397 follow-up), and it goes under
  // any other card in its place (sideways, the XP card the recruiting gave lay on it).
  const form = useRef<HTMLFormElement>(null);
  useUnderCards(form);
  useLayoutEffect(() => {
    setNamingShown(true);
    return () => setNamingShown(false);
  }, []);
  const type = typeDef(member.chihuahuaId);
  return (
    <form
      ref={form}
      className={`ui-interactive ${styles.naming}`}
      data-testid="name-prompt"
      onSubmit={(e) => {
        e.preventDefault();
        submitName(member.instanceId, name);
      }}
    >
      <label className={styles.namingLabel}>
        Name your {type ? resolveText(type.name) : 'chihuahua'}
        <input
          className={styles.input}
          value={name}
          maxLength={NAME_MAX_LENGTH * 2}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="done"
          data-testid="name-input"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className={styles.namingButtons}>
        <button type="submit" className={styles.method} data-testid="name-submit">
          Name
        </button>
        <button
          type="button"
          className={styles.method}
          data-testid="name-later"
          onClick={() => skipNaming(member.instanceId)}
        >
          Later
        </button>
      </div>
    </form>
  );
}

/**
 * Where a bark or growl came from, on a ring round the crosshair: for players without sound
 * (owner: a phone on mute). Relative to where the player faces, as the follow camera looks.
 */
function CueBadge({ cue, self }: { cue: Cue; self: TransformState }) {
  const angle = cueAngle(self, cue);
  return (
    <div
      key={cue.id}
      className={styles.cue}
      data-kind={cue.kind}
      data-testid="chihuahua-cue"
      style={{ ['--cue-angle' as string]: `${angle}rad` }}
      aria-live="polite"
    >
      <span className={styles.cueText}>{cue.kind === 'BARK' ? 'WOOF' : 'GRRR'}</span>
    </div>
  );
}

/**
 * During a trial, where its chihuahua is and how far (owner item 9: FOLLOW at night on an upright
 * phone, whose view is narrower than the sim's 60° cone; the pointer is never off-screen).
 */
function TrialPointer({ self: t, dog: d }: { self: TransformState; dog: TransformState }) {
  const angle = cueAngle(t, d);
  return (
    <div
      className={styles.cue}
      data-kind="TRIAL"
      data-testid="trial-pointer"
      style={{ ['--cue-angle' as string]: `${angle}rad` }}
      aria-hidden="true"
    >
      <span className={styles.cueText} data-testid="trial-pointer-label">
        <span className={styles.arrow}>↑</span>
        {Math.round(Math.hypot(d.x - t.x, d.z - t.z))} m
      </span>
    </div>
  );
}

/** Screen angle of a sound: 0 straight ahead (up), clockwise positive. Yaw 0 faces −Z. */
export function cueAngle(
  t: { x: number; z: number; yaw: number },
  at: { x: number; z: number },
): number {
  const dx = at.x - t.x;
  const dz = at.z - t.z;
  // Right of the player is (cos yaw, −sin yaw); forward is (−sin yaw, −cos yaw).
  const right = dx * Math.cos(t.yaw) - dz * Math.sin(t.yaw);
  const forward = -dx * Math.sin(t.yaw) - dz * Math.cos(t.yaw);
  return Math.atan2(right, forward);
}

/** True for `ms` after `id` changes (a cue or notice fading out). */
function useFresh(id: number | null, ms: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (id === null) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), ms);
    return () => clearTimeout(t);
  }, [id, ms]);
  return shown;
}
