import {
  GAME_CODE_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  isValidGameCode,
  normalizeGameCode,
} from '@fch/protocol';
import { useState, type FormEvent } from 'react';
import { QUALITY_LEVELS, type QualityLevel } from '../../engine/quality';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { presetOptions, profileParams } from './profile';

type Panel = 'NONE' | 'JOIN' | 'SETTINGS';

export function MainMenu() {
  const goTo = useApp((s) => s.goTo);
  const joinCode = useApp((s) => s.joinCode);
  const [panel, setPanel] = useState<Panel>(joinCode !== null ? 'JOIN' : 'NONE');
  const notice = useApp((s) => s.notice);
  const setNotice = useApp((s) => s.setNotice);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const presets = presetOptions();
  const chosen = presets.find((p) => p.id === settings.appearancePreset);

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
        <label className={styles.name}>
          <span className={styles.label}>Character</span>
          <select
            data-testid="appearance-preset"
            value={chosen?.id ?? ''}
            onChange={(e) => updateSettings({ appearancePreset: e.target.value })}
          >
            {!chosen && <option value="">Default</option>}
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          {chosen && <span className={styles.help}>{chosen.description}</span>}
        </label>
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
          onClick={() => goTo('LOBBY', profileParams(settings))}
        >
          Host Game
        </button>
        <button
          className="btn"
          data-testid="menu-join"
          aria-expanded={panel === 'JOIN'}
          onClick={() => setPanel(panel === 'JOIN' ? 'NONE' : 'JOIN')}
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
        {panel === 'SETTINGS' && <SettingsPanel />}
      </nav>
      <p className={styles.warning}>STAY IN THE LIGHT.</p>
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

function SettingsPanel() {
  const settings = useApp((s) => s.settings);
  const update = useApp((s) => s.updateSettings);
  return (
    <div className={styles.panel} data-testid="settings-panel">
      <label className={styles.row}>
        <span className={styles.label}>Graphics quality</span>
        <select
          value={settings.quality}
          onChange={(e) => update({ quality: e.target.value as QualityLevel })}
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
    </div>
  );
}
