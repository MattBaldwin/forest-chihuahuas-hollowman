import {
  DIFFICULTIES,
  SESSION_LENGTHS,
  type Difficulty,
  type LobbySettings,
  type LobbyState,
  type SessionLength,
} from '@fch/protocol';
import { useState } from 'react';
import { dispatchIntent, useGameState } from '../../state/game-store';
import { useApp } from '../app-context';
import { DIFFICULTY_LABELS, SESSION_LENGTH_LABELS, joinLink } from './lobby-labels';
import { LobbyChat } from './comms/ChatPanel';
import styles from './LobbyScreen.module.css';

/** Copy text, showing "Copied" on the button briefly. Falls back to a prompt without clipboard. */
function CopyButton({ text, label, testId }: { text: string; label: string; testId: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Copy this:', text);
    }
  };
  return (
    <button className="btn" data-testid={testId} onClick={() => void copy()}>
      {copied ? 'Copied' : label}
    </button>
  );
}

/** The multiplayer lobby: share the code, see who is here, ready up, and (host) set up and start. */
export function LobbyScreen() {
  const lobby = useGameState((s) => s.lobby);
  const code = useGameState((s) => s.gameCode);
  const me = useGameState((s) => s.localPlayerId);
  if (!lobby || !code) return null;
  return <LobbyView lobby={lobby} code={code} me={me} />;
}

export interface LobbyViewProps {
  lobby: LobbyState;
  code: string;
  /** The local player's id. */
  me: string | null;
}

export function LobbyView({ lobby, code, me }: LobbyViewProps) {
  const goTo = useApp((s) => s.goTo);
  const self = lobby.players.find((p) => p.playerId === me);
  const isHost = self?.host ?? false;
  const anyReady = lobby.players.some((p) => p.ready);

  return (
    <div className={styles.root} data-testid="lobby">
      <header className={styles.header}>
        <p className={styles.kicker}>Lobby</p>
        <div className={styles.code}>
          <span className={styles.label}>Game code</span>
          <span className={styles.codeValue} data-testid="lobby-code">
            {code}
          </span>
        </div>
        <div className={styles.actions}>
          <CopyButton text={code} label="Copy code" testId="copy-code" />
          <CopyButton text={joinLink(code)} label="Copy link" testId="copy-link" />
        </div>
      </header>

      <div className={styles.columns}>
        <section className={styles.panel} aria-labelledby="lobby-players">
          <h2 id="lobby-players" className={styles.heading}>
            Players {lobby.players.length} / 10
          </h2>
          <ul className={styles.players} data-testid="lobby-players">
            {lobby.players.map((p) => (
              <li
                key={p.playerId}
                className={styles.player}
                data-testid="lobby-player"
                data-ready={p.ready}
                data-connected={p.connected}
              >
                <span className={styles.name}>
                  {p.displayName}
                  {p.playerId === me && <span className={styles.you}> (you)</span>}
                </span>
                {p.host && <span className={styles.badge}>Host</span>}
                {!p.connected && <span className={styles.away}>Reconnecting</span>}
                <span className={p.ready ? styles.ready : styles.waiting}>
                  {p.ready ? 'Ready' : 'Not ready'}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <SettingsPanel lobby={lobby} editable={isHost} />
      </div>

      <LobbyChat />

      <footer className={styles.footer}>
        <button className="btn" onClick={() => goTo('MENU')} data-testid="lobby-leave">
          Leave
        </button>
        <button
          className="btn"
          onClick={() => goTo('BUILDER', { returnTo: 'LOBBY' })}
          data-testid="lobby-character"
        >
          Change character
        </button>
        <button
          className="btn"
          data-testid="lobby-ready"
          aria-pressed={self?.ready ?? false}
          onClick={() => dispatchIntent({ type: 'SET_READY', ready: !(self?.ready ?? false) })}
        >
          {self?.ready ? 'Cancel ready' : "I'm ready"}
        </button>
        {isHost ? (
          <button
            className={`btn ${styles.start}`}
            data-testid="lobby-start"
            disabled={!anyReady}
            title={anyReady ? undefined : 'At least one player must be ready.'}
            onClick={() => dispatchIntent({ type: 'START_GAME' })}
          >
            Start game
          </button>
        ) : (
          <p className={styles.wait}>Waiting for the host to start.</p>
        )}
      </footer>
    </div>
  );
}

function SettingsPanel({ lobby, editable }: { lobby: LobbyState; editable: boolean }) {
  const { settings } = lobby;
  const showPrivacyNotice = useApp((s) => s.showPrivacyNotice);
  const update = (patch: Partial<LobbySettings>) =>
    dispatchIntent({ type: 'UPDATE_LOBBY_SETTINGS', settings: patch });
  return (
    <section className={styles.panel} aria-labelledby="lobby-settings" data-testid="lobby-settings">
      <h2 id="lobby-settings" className={styles.heading}>
        Game settings {!editable && <span className={styles.hostOnly}>(host)</span>}
      </h2>
      <label className={styles.row}>
        <span className={styles.label}>Session length</span>
        <select
          data-testid="setting-session-length"
          value={settings.sessionLength}
          disabled={!editable}
          onChange={(e) => update({ sessionLength: e.target.value as SessionLength })}
        >
          {SESSION_LENGTHS.map((v) => (
            <option key={v} value={v}>
              {SESSION_LENGTH_LABELS[v]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.row}>
        <span className={styles.label}>Difficulty</span>
        <select
          data-testid="setting-difficulty"
          value={settings.difficulty}
          disabled={!editable}
          onChange={(e) => update({ difficulty: e.target.value as Difficulty })}
        >
          {DIFFICULTIES.map((v) => (
            <option key={v} value={v}>
              {DIFFICULTY_LABELS[v]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.row}>
        <span className={styles.label}>Late join (until Night 2)</span>
        <input
          type="checkbox"
          data-testid="setting-late-join"
          checked={settings.lateJoin}
          disabled={!editable}
          onChange={(e) => update({ lateJoin: e.target.checked })}
        />
      </label>
      <label className={styles.row}>
        <span className={styles.label}>The Hollowman listens</span>
        <input
          type="checkbox"
          data-testid="setting-hollowman-listens"
          checked={settings.hollowmanListens}
          disabled={!editable}
          onChange={(e) => update({ hollowmanListens: e.target.checked })}
        />
      </label>
      <button
        type="button"
        className={styles.privacyLink}
        data-testid="lobby-privacy"
        onClick={() => showPrivacyNotice(true)}
      >
        Privacy
      </button>
    </section>
  );
}
