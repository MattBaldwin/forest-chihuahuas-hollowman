import { StartScenarioType, resolveText } from '@fch/content';
import { useState } from 'react';
import { gameContent } from '../../content';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { profileParams } from './profile';
import { SwitchRow } from './settings/controls';

/**
 * The Test starts panel (#306): one button per `start-scenario` in content, in menu order, each
 * starting single player from that scenario. Shown only in builds with the test kit (see
 * `MainMenu`); a production build leaves it out, and the sim worker ignores a scenario there.
 */
export function TestStarts() {
  const goTo = useApp((s) => s.goTo);
  const settings = useApp((s) => s.settings);
  const scenarios = [...gameContent().all(StartScenarioType)].sort((a, b) => a.order - b.order);
  // Creature spawning (#46): off in the shipped game until the creatures have their models.
  const [creatures, setCreatures] = useState(false);
  // Wild chihuahua encounters (#64): off in the shipped game until chihuahuas have their models.
  const [chihuahuas, setChihuahuas] = useState(false);
  return (
    <div className={styles.panel} data-testid="test-starts-panel">
      <p className={styles.help}>Start a test game further along. Not saved.</p>
      <SwitchRow
        label="Creatures (stand-in bodies)"
        checked={creatures}
        onChange={setCreatures}
        testId="test-start-creatures"
      />
      <SwitchRow
        label="Chihuahua encounters (stand-in bodies)"
        checked={chihuahuas}
        onChange={setChihuahuas}
        testId="test-start-chihuahuas"
      />
      {scenarios.map((s) => (
        <button
          key={s.id}
          type="button"
          className={`btn ${styles.scenario}`}
          data-testid={`test-start-${s.id.replace('start-scenario.', '')}`}
          onClick={() =>
            goTo('GAME', {
              mode: 'SINGLE_PLAYER',
              scenario: s.id,
              ...(creatures ? { creatures: true } : {}),
              ...(chihuahuas ? { chihuahuas: true } : {}),
              ...profileParams(settings),
            })
          }
        >
          <span className={styles.scenarioName}>{resolveText(s.name)}</span>
          <span className={styles.scenarioLine}>{resolveText(s.description)}</span>
        </button>
      ))}
    </div>
  );
}

/** The menu's Test starts entry: a button under Single Player that opens the panel. */
export function TestStartsMenu({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  /** Extra class for the button (the menu pairs it with Single Player in short landscape). */
  className?: string;
}) {
  return (
    <>
      <button
        className={className ? `btn ${className}` : 'btn'}
        data-testid="menu-test-starts"
        aria-expanded={open}
        onClick={onToggle}
      >
        Test starts
      </button>
      {open && <TestStarts />}
    </>
  );
}
