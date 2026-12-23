import {
  GAME_CODE_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  isValidGameCode,
  normalizeGameCode,
} from '@fch/protocol';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { IMPACT_EFFECT_LEVELS, type ImpactEffectLevel } from '../../combat-fx/impact-feel';
import { QUALITY_LEVELS, type QualityLevel } from '../../engine/quality';
import { benchUrl } from '../../engine/perf/bench-url';
import { MULTIPLAYER_UNAVAILABLE, multiplayerAvailable } from '../../net/multiplayer';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { presetOptions, profileParams } from './profile';
import { SoundSettings } from './SoundSettings';
import { TouchSettings } from '../touch/TouchSettings';

type Panel = 'NONE' | 'JOIN' | 'SETTINGS';

export function MainMenu() {
  const goTo = useApp((s) => s.goTo);
  const joinCode = useApp((s) => s.joinCode);
  const [panel, setPanel] = useState<Panel>(joinCode !== null ? 'JOIN' : 'NONE');
  const notice = useApp((s) => s.notice);
  const setNotice = useApp((s) => s.setNotice);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  // No game server in this build (the Pages preview, #163): Host and Join explain why.
  const online = multiplayerAvailable();
  // No GPU acceleration (#178): the game started on Low, and says so until the player closes the
  // notice or picks a preset themselves.
  const softwareRenderer = useApp((s) => s.softwareRenderer);
  const showSoftwareNotice =
    softwareRenderer && !settings.qualityChosen && !settings.softwareNoticeDismissed;
  const [focusQuality, setFocusQuality] = useState(false);
  const lookName = settings.appearancePreset
    ? presetOptions().find((p) => p.id === settings.appearancePreset)?.name
    : 'Custom';

  return (
    <div className={styles.root} data-testid="main-menu">
      <header className={styles.header}>
        <p className={styles.kicker}>Forest Chihuahuas</p>
        <h1 className={styles.title}>Hollowman</h1>
      </header>
      {notice && (
        <div className={styles.notice} role="alert" data-testid="menu-notice">
          <span>{notice}</span>
          <button className="btn" onClick={() => setNotice(null)} aria-label="Dismiss">
            OK
          </button>
        </div>
      )}
      {showSoftwareNotice && (
        <div className={styles.softwareNotice} role="status" data-testid="software-notice">
          <p className={styles.softwareText}>
            No GPU acceleration on this device, so graphics start on Low.{' '}
            <button
              type="button"
              className={styles.inlineLink}
              data-testid="software-notice-settings"
              onClick={() => {
                setPanel('SETTINGS');
                setFocusQuality(true);
              }}
            >
              Graphics settings
            </button>
          </p>
          <button
            type="button"
            className={styles.dismiss}
            data-testid="software-notice-dismiss"
            aria-label="Close the GPU notice"
            onClick={() => updateSettings({ softwareNoticeDismissed: true })}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      )}
      <nav className={styles.nav} aria-label="Main menu">
        <label className={styles.name}>
          <span className={styles.label}>Your name</span>
          <input
            className="input"
            data-testid="display-name"
            value={settings.displayName}
            maxLength={MAX_DISPLAY_NAME_LENGTH}
            placeholder="Survivor"
            autoComplete="nickname"
            spellCheck={false}
            onChange={(e) => updateSettings({ displayName: e.target.value })}
          />
        </label>
        <button
          className="btn"
          data-testid="menu-character"
          onClick={() => goTo('BUILDER', { returnTo: 'MENU' })}
        >
          Character
          {lookName && <span className={styles.subtle}> · {lookName}</span>}
        </button>
        <button
          className="btn"
          data-testid="menu-single-player"
          onClick={() => goTo('GAME', { mode: 'SINGLE_PLAYER', ...profileParams(settings) })}
        >
          Single Player
        </button>
        <button
          className="btn"
          data-testid="menu-host"
          onClick={() =>
            online ? goTo('LOBBY', profileParams(settings)) : setNotice(MULTIPLAYER_UNAVAILABLE)
          }
        >
          Host Game
        </button>
        <button
          className="btn"
          data-testid="menu-join"
          aria-expanded={panel === 'JOIN'}
          onClick={() =>
            online
              ? setPanel(panel === 'JOIN' ? 'NONE' : 'JOIN')
              : setNotice(MULTIPLAYER_UNAVAILABLE)
          }
        >
          Join Game
        </button>
        {panel === 'JOIN' && <JoinPanel />}
        <button
          className="btn"
          data-testid="menu-settings"
          aria-expanded={panel === 'SETTINGS'}
          onClick={() => setPanel(panel === 'SETTINGS' ? 'NONE' : 'SETTINGS')}
        >
          Settings
        </button>
        {panel === 'SETTINGS' && (
          <SettingsPanel focusQuality={focusQuality} onFocused={() => setFocusQuality(false)} />
        )}
      </nav>
      <p
        className={panel === 'NONE' ? styles.warning : `${styles.warning} ${styles.warningInFlow}`}
      >
        STAY IN THE LIGHT.
      </p>
    </div>
  );
}

function JoinPanel() {
  const goTo = useApp((s) => s.goTo);
  const initial = useApp((s) => s.joinCode) ?? '';
  const setJoinCode = useApp((s) => s.setJoinCode);
  const settings = useApp((s) => s.settings);
  const [code, setCode] = useState(initial);
  const valid = isValidGameCode(code);
  const showError = code.length >= GAME_CODE_LENGTH && !valid;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setJoinCode(code);
    goTo('LOBBY', { code, ...profileParams(settings) });
  };

  return (
    <form className={styles.panel} onSubmit={submit} data-testid="join-panel">
      <label htmlFor="join-code" className={styles.label}>
        Game code
      </label>
      <input
        id="join-code"
        className="input"
        data-testid="join-code-input"
        value={code}
        maxLength={GAME_CODE_LENGTH + 2}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        onChange={(e) => setCode(normalizeGameCode(e.target.value))}
        aria-invalid={showError}
        aria-describedby="join-code-help"
      />
      <p id="join-code-help" className={showError ? styles.error : styles.help}>
        {showError
          ? 'Codes use letters and numbers without 0, O, 1, I or L.'
          : '6 characters, from the host.'}
      </p>
      <button className="btn" type="submit" disabled={!valid} data-testid="join-submit">
        Join
      </button>
    </form>
  );
}

function SettingsPanel({
  focusQuality = false,
  onFocused,
}: {
  /** Move focus to the quality picker (opened from the software-renderer notice, #178). */
  focusQuality?: boolean;
  onFocused?: () => void;
}) {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  const reviewContentWarning = useApp((s) => s.reviewContentWarning);
  const qualityRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (!focusQuality) return;
    qualityRef.current?.focus();
    onFocused?.();
  }, [focusQuality, onFocused]);
  return (
    <div className={styles.panel} data-testid="settings-panel">
      <label className={styles.row}>
        <span className={styles.label}>Graphics quality</span>
        <select
          ref={qualityRef}
          data-testid="settings-quality"
          value={settings.quality}
          // A preset picked here is the player's: it wins over the software-renderer default.
          onChange={(e) => update({ quality: e.target.value as QualityLevel, qualityChosen: true })}
        >
          {QUALITY_LEVELS.map((q) => (
            <option key={q} value={q}>
              {q[0]}
              {q.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.row}>
        <span className={styles.label}>Mouse sensitivity</span>
        <input
          type="range"
          min={0.5}
          max={6}
          step={0.1}
          value={settings.mouseSensitivity}
          onChange={(e) => update({ mouseSensitivity: Number(e.target.value) })}
        />
      </label>
      <label className={styles.row}>
        <span className={styles.label}>Invert Y</span>
        <input
          type="checkbox"
          checked={settings.invertY}
          onChange={(e) => update({ invertY: e.target.checked })}
        />
      </label>
      <SoundSettings />
      <label className={styles.row}>
        <span className={styles.label}>Reduce gore</span>
        <input
          type="checkbox"
          data-testid="settings-reduce-gore"
          checked={settings.reduceGore}
          onChange={(e) => update({ reduceGore: e.target.checked })}
        />
      </label>
      <label className={styles.row}>
        <span className={styles.label}>Camera shake and hit-stop</span>
        <select
          data-testid="settings-impact-effects"
          value={settings.impactEffects}
          onChange={(e) => update({ impactEffects: e.target.value as ImpactEffectLevel })}
        >
          {IMPACT_EFFECT_LEVELS.map((level) => (
            <option key={level} value={level}>
              {level[0]}
              {level.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      <TouchSettings />
      <button
        className="btn"
        data-testid="settings-content-warning"
        onClick={() => reviewContentWarning(true)}
      >
        Content warning (18+)
      </button>
      <button
        className="btn"
        data-testid="settings-run-benchmark"
        onClick={() => location.assign(benchUrl(settings.quality))}
      >
        Run benchmark
      </button>
    </div>
  );
}
