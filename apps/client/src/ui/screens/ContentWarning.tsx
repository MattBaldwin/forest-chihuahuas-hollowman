import { useEffect, useRef } from 'react';
import { useApp } from '../app-context';
import styles from './ContentWarning.module.css';

/**
 * The 18+ content warning and age confirmation (#93, bible Non-Negotiable #8). Shown over
 * everything on first launch (also before a `/join/:code` link opens the join flow), and
 * re-viewable from Settings. Declining leads to a polite exit screen.
 */
export function ContentWarning() {
  const view = useApp((s) => s.contentWarning);
  const answer = useApp((s) => s.answerContentWarning);
  const review = useApp((s) => s.reviewContentWarning);
  const dialog = useRef<HTMLDivElement>(null);

  // Move focus into the dialog (not onto a button, so Enter never confirms age by accident).
  useEffect(() => dialog.current?.focus(), [view]);

  if (view === 'NONE') return null;
  if (view === 'DECLINED') {
    return (
      <div className={styles.root}>
        <div
          ref={dialog}
          className={styles.card}
          role="dialog"
          aria-modal="true"
          aria-labelledby="age-exit-title"
          tabIndex={-1}
          data-testid="age-declined"
        >
          <h1 id="age-exit-title" className={styles.title}>
            Not tonight
          </h1>
          <p className={styles.body}>
            Thank you for being honest. Hollowman is made for adults only, so we can&rsquo;t let you
            in. You can close this tab now.
          </p>
          <p className={styles.bark}>COME BACK WHEN YOU ARE GROWN.</p>
          <div className={styles.actions}>
            <button className="btn" data-testid="age-back" onClick={() => answer(null)}>
              Go back
            </button>
          </div>
        </div>
      </div>
    );
  }
  const reviewing = view === 'REVIEW';
  return (
    <div className={styles.root}>
      <div
        ref={dialog}
        className={styles.card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="age-gate-title"
        aria-describedby="age-gate-body"
        tabIndex={-1}
        data-testid="age-gate"
        data-mode={view}
      >
        <p className={styles.kicker}>Content warning · 18+</p>
        <h1 id="age-gate-title" className={styles.title}>
          The forest is not kind
        </h1>
        <div id="age-gate-body" className={styles.body}>
          <p>Hollowman is a horror game for adults. It contains:</p>
          <ul className={styles.list}>
            <li>Horror, sudden frights and sustained dread</li>
            <li>Graphic violence against people and creatures</li>
            <li>Blood and gore</li>
          </ul>
          <p>It is rated 18+. You must be 18 or older to play.</p>
        </div>
        <div className={styles.actions}>
          {reviewing ? (
            <button className="btn" data-testid="age-review-close" onClick={() => review(false)}>
              Close
            </button>
          ) : (
            <>
              <button className="btn" data-testid="age-confirm" onClick={() => answer(true)}>
                I am 18 or older. Enter.
              </button>
              <button className="btn" data-testid="age-decline" onClick={() => answer(false)}>
                I am under 18
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
