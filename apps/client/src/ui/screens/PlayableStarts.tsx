import { StartScenarioType, resolveText } from '@fch/content';
import { gameContent } from '../../content';
import { PLAYABLE_STARTS } from '../../net/playable-build';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { profileParams } from './profile';

/**
 * The playable build's starts (#393, owner order #308): the starts in `PLAYABLE_STARTS`, each with
 * its own line, in the Test starts panel's style but without the test kit's switches. Its own
 * test ids, so `scripts/check-bundle.mjs` still finds no test-kit panel in this build.
 */
export function PlayableStarts() {
  const goTo = useApp((s) => s.goTo);
  const settings = useApp((s) => s.settings);
  const content = gameContent();
  return (
    <div className={styles.panel} data-testid="starts-panel">
      <p className={styles.help}>Start a test game further along. Not saved.</p>
      {PLAYABLE_STARTS.map(({ id, line }) => {
        const scenario = content.get(StartScenarioType, id);
        if (!scenario) return null;
        return (
          <button
            key={id}
            type="button"
            className={`btn ${styles.scenario}`}
            data-testid={`start-${id.replace('start-scenario.', '')}`}
            onClick={() =>
              goTo('GAME', { mode: 'SINGLE_PLAYER', scenario: id, ...profileParams(settings) })
            }
          >
            <span className={styles.scenarioName}>{resolveText(scenario.name)}</span>
            <span className={styles.scenarioLine}>{line}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The menu's entry: a button beside Single Player that opens the panel. */
export function PlayableStartsMenu({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <>
      <button
        className={className ? `btn ${className}` : 'btn'}
        data-testid="menu-starts"
        aria-expanded={open}
        onClick={onToggle}
      >
        Test starts
      </button>
      {open && <PlayableStarts />}
    </>
  );
}
