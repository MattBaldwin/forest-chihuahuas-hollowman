import { DEFAULT_APPEARANCE, MAX_HEIGHT_M } from '@fch/protocol';
import { describe, expect, it, vi } from 'vitest';
import { presetAppearance } from '../src/characters/presets';
import { DEFAULT_SETTINGS, createAppStore } from '../src/state/app-store';
import {
  INITIAL_GAME_STATE,
  MAX_RECENT_EVENTS,
  bindIntentSink,
  dispatchIntent,
  gameStore,
  publishEvents,
  publishGameState,
  resetGameState,
  selectLocalPlayer,
  selectPlayerCount,
} from '../src/state/game-store';
import { parseSettings } from '../src/state/settings-storage';

describe('game store bridge', () => {
  it('publishes state and selects from it', () => {
    resetGameState();
    publishGameState({
      localEntityId: 1,
      entities: { 1: { kind: 'PLAYER' }, 2: { kind: 'PLAYER' }, 3: { kind: 'ENEMY' } },
    });
    const s = gameStore.getState();
    expect(selectLocalPlayer(s)).toEqual({ kind: 'PLAYER' });
    expect(selectPlayerCount(s)).toBe(2);
    expect(selectLocalPlayer(INITIAL_GAME_STATE)).toBeUndefined();
  });

  it('keeps a bounded list of recent events', () => {
    resetGameState();
    publishEvents([]);
    const events = Array.from({ length: MAX_RECENT_EVENTS + 5 }, (_, i) => ({
      type: 'PLAYER_LEFT' as const,
      tick: i,
      playerId: 'p',
      entityId: 1,
    }));
    publishEvents(events);
    expect(gameStore.getState().recentEvents).toHaveLength(MAX_RECENT_EVENTS);
    expect(gameStore.getState().recentEvents.at(-1)?.tick).toBe(MAX_RECENT_EVENTS + 4);
  });

  it('dispatches intents through the bound sink only', () => {
    expect(dispatchIntent({ type: 'SET_READY', ready: true })).toBeNull();
    const sendIntent = vi.fn(() => 7);
    bindIntentSink({ sendIntent });
    expect(dispatchIntent({ type: 'SET_READY', ready: true })).toBe(7);
    expect(sendIntent).toHaveBeenCalledWith({ type: 'SET_READY', ready: true });
    bindIntentSink(null);
  });
});

describe('app store', () => {
  it('updates settings immutably and requires goTo to be bound', () => {
    const store = createAppStore();
    store.getState().updateSettings({ invertY: true });
    expect(store.getState().settings).toEqual({ ...DEFAULT_SETTINGS, invertY: true });
    store.getState().setJoinCode('ABCDEF');
    expect(store.getState().joinCode).toBe('ABCDEF');
    expect(() => store.getState().goTo('GAME')).toThrow(/before the scene manager/);
  });
});

describe('settings storage', () => {
  it('parses stored settings defensively', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(
      parseSettings('{"quality":"ULTRA","mouseSensitivity":3,"invertY":true,"displayName":"Ana"}'),
    ).toEqual({
      quality: 'ULTRA',
      qualityChosen: true,
      softwareNoticeDismissed: false,
      mouseSensitivity: 3,
      invertY: true,
      displayName: 'Ana',
      appearance: DEFAULT_SETTINGS.appearance,
      appearancePreset: DEFAULT_SETTINGS.appearancePreset,
      reduceGore: false,
      impactEffects: 'FULL',
    });
    expect(
      parseSettings('{"quality":"POTATO","mouseSensitivity":"x","invertY":1,"displayName":7}'),
    ).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"appearancePreset":"appearance-preset.x"}').appearancePreset).toBe(
      'appearance-preset.x',
    );
    expect(parseSettings(JSON.stringify({ displayName: 'x'.repeat(99) })).displayName).toHaveLength(
      24,
    );
  });

  it('tells a chosen quality from a default one (#178)', () => {
    const parse = (value: object) => parseSettings(JSON.stringify(value));
    expect(DEFAULT_SETTINGS.qualityChosen).toBe(false);
    expect(parse({ quality: 'LOW', qualityChosen: false })).toMatchObject({
      quality: 'LOW',
      qualityChosen: false,
    });
    expect(parse({ quality: 'MEDIUM', qualityChosen: true }).qualityChosen).toBe(true);
    // Saved before the flag existed: the default was stored whether or not it was picked.
    expect(parse({ quality: 'MEDIUM' }).qualityChosen).toBe(false);
    expect(parse({ quality: 'HIGH' }).qualityChosen).toBe(true);
    expect(parse({ quality: 'POTATO', qualityChosen: true }).qualityChosen).toBe(false);
    expect(parse({ softwareNoticeDismissed: true }).softwareNoticeDismissed).toBe(true);
    expect(parse({ softwareNoticeDismissed: 'yes' }).softwareNoticeDismissed).toBe(false);
  });

  it('keeps the built look, sanitized, and migrates preset-only settings', () => {
    const look = { ...DEFAULT_APPEARANCE, ageBand: 'ELDERLY', skinTone: '#ABCDEF', height: 7 };
    const parsed = parseSettings(JSON.stringify({ appearance: look, appearancePreset: null }));
    expect(parsed.appearancePreset).toBeNull();
    expect(parsed.appearance).toMatchObject({
      ageBand: 'ELDERLY',
      skinTone: '#abcdef',
      height: MAX_HEIGHT_M,
    });
    // Saved before the builder existed: the look comes from the preset.
    const old = parseSettings('{"appearancePreset":"appearance-preset.retired-trapper"}');
    expect(old.appearance).toEqual(presetAppearance('appearance-preset.retired-trapper'));
    expect(old.appearance.ageBand).toBe('ELDERLY');
    expect(parseSettings('{"appearancePreset":"appearance-preset.gone"}').appearance).toEqual(
      DEFAULT_APPEARANCE,
    );
    // A look saved before body frames: it was built on the masculine body, so it stays there
    // even though the default preset is feminine. An invalid frame is treated the same way.
    const { bodyFrame: _dropped, ...preFrames } = look;
    for (const saved of [preFrames, { ...preFrames, bodyFrame: 'ROBOT' }]) {
      const migrated = parseSettings(JSON.stringify({ appearance: saved, appearancePreset: null }));
      expect(migrated.appearance.bodyFrame).toBe('MASCULINE');
      expect(migrated.appearance.ageBand).toBe('ELDERLY');
    }
    expect(DEFAULT_SETTINGS.appearance.bodyFrame).toBe('FEMININE');
    // The default look is the default preset's.
    expect(DEFAULT_SETTINGS.appearance).toEqual(
      presetAppearance(DEFAULT_SETTINGS.appearancePreset),
    );
  });
});
