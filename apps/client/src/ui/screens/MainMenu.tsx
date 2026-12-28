import {
  GAME_CODE_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  isValidGameCode,
  normalizeGameCode,
} from '@fch/protocol';
import { useState, type FormEvent } from 'react';
import { MULTIPLAYER_UNAVAILABLE, multiplayerAvailable } from '../../net/multiplayer';
import { TEST_KIT } from '../../net/starter-kit';
import { PLAYABLE_BUILD } from '../../net/playable-build';
import { clocksTestSearch, speedTestSearch } from '../../engine/perf/bench-url';
import { test5QueueOffSearch, test5Search } from '../../engine/perf/test5';
import { startWith } from '../../page-search';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { NewLook } from './NewLook';
import { presetOptions, profileParams } from './profile';
import { SettingsPanel } from './settings/SettingsPanel';
import { TestStartsMenu } from './TestStarts';

type Panel = 'NONE' | 'JOIN' | 'SETTINGS' | 'TEST_STARTS';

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
      <div className={styles.content}>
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
            <span className={`${styles.label} ${styles.nameLabel}`}>Your name</span>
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
            // Beside Test starts where they share a row (short landscape), so the menu still fits.
            className={TEST_KIT ? `btn ${styles.pair}` : 'btn'}
            data-testid="menu-single-player"
            onClick={() => goTo('GAME', { mode: 'SINGLE_PLAYER', ...profileParams(settings) })}
          >
            Single Player
          </button>
          {
            // Test-kit builds only (#306). Spelled out here, not read from `TEST_KIT`: Vite turns
            // it into a literal `false` in a production build, so the minifier drops this branch
            // and the panel with it (`scripts/check-bundle.mjs` checks).
            (import.meta.env.DEV ||
              import.meta.env.VITE_TEST_KIT === 'on' ||
              import.meta.env.VITE_DEBUG_HANDLES === 'true') && (
              <TestStartsMenu
                className={styles.pair}
                open={panel === 'TEST_STARTS'}
                onToggle={() => setPanel(panel === 'TEST_STARTS' ? 'NONE' : 'TEST_STARTS')}
              />
            )
          }
          <button
            className={`btn ${styles.pair}`}
            data-testid="menu-host"
            onClick={() =>
              online ? goTo('LOBBY', profileParams(settings)) : setNotice(MULTIPLAYER_UNAVAILABLE)
            }
          >
            Host Game
          </button>
          <button
            className={`btn ${styles.pair}`}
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
          {
            // Spelled out, like the trial itself, so an ordinary build leaves it out (#315).
            (import.meta.env.DEV ||
              import.meta.env.VITE_TEST_KIT === 'on' ||
              import.meta.env.VITE_DEBUG_HANDLES === 'true') && <NewLook />
          }
          {
            // The speed test (#412): the playable build and test builds only, never an ordinary
            // one (spelled out so the minifier drops it there).
            (import.meta.env.DEV ||
              import.meta.env.VITE_TEST_KIT === 'on' ||
              import.meta.env.VITE_DEBUG_HANDLES === 'true' ||
              PLAYABLE_BUILD) && (
              <>
                <button
                  className="btn"
                  data-testid="menu-speed-test"
                  onClick={() => startWith(speedTestSearch())}
                >
                  Speed test
                </button>
                <button
                  className="btn"
                  data-testid="menu-clock-test"
                  onClick={() => startWith(clocksTestSearch())}
                >
                  Clock test
                </button>
                <button
                  className="btn"
                  data-testid="menu-speed-test-5"
                  onClick={() => startWith(test5Search())}
                >
                  Speed test 5
                </button>
                <button
                  className="btn"
                  data-testid="menu-speed-test-5-queue-off"
                  onClick={() => startWith(test5QueueOffSearch())}
                >
                  Speed test 5, queue off
                </button>
              </>
            )
          }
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
      </div>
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
