import { chooseLookTrial } from '../../scenes/look-trial/flag';
import { useApp } from '../app-context';
import styles from './MainMenu.module.css';
import { profileParams } from './profile';

/**
 * Starts single player in the look trial (#315), for builds with the test kit whose page address
 * can't carry `?look=trial`. Every other way into a game plays the ordinary look.
 */
export function NewLook({ className = styles.trial }: { className?: string }) {
  const goTo = useApp((s) => s.goTo);
  const settings = useApp((s) => s.settings);
  return (
    <button
      type="button"
      className={`btn ${className}`}
      data-testid="menu-new-look"
      onClick={() => {
        chooseLookTrial(true);
        goTo('GAME', { mode: 'SINGLE_PLAYER', ...profileParams(settings) });
      }}
    >
      New look (trial)
    </button>
  );
}
