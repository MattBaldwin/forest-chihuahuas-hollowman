import { useEffect, useRef } from 'react';
import { useApp } from '../../app-context';
import { SettingsSection } from '../settings/controls';
import settingsStyles from '../settings/settings.module.css';
import { PRIVACY_NOTICE, type PrivacyBlock } from './privacy-notice-text';
import styles from './PrivacyNotice.module.css';

/**
 * The privacy notice (#244), over whatever screen opened it (the main menu's settings or the
 * lobby). Drawn with the settings panel's shared styles (#214); the words live in
 * `privacy-notice-text.ts`. The card scrolls on a short landscape phone.
 */
export function PrivacyNotice() {
  const open = useApp((s) => s.privacyNotice);
  const show = useApp((s) => s.showPrivacyNotice);
  const dialog = useRef<HTMLDivElement>(null);

  // Focus moves into the notice, and back to whatever opened it when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus();
    return () => opener?.focus();
  }, [open]);

  if (!open) return null;
  const text = PRIVACY_NOTICE;
  return (
    <div className={styles.root} onClick={(e) => e.target === e.currentTarget && show(false)}>
      <div
        ref={dialog}
        className={`${settingsStyles.panel} ${styles.card}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacy-title"
        tabIndex={-1}
        data-testid="privacy-notice"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation();
          show(false);
        }}
      >
        <header className={styles.header}>
          <p className={styles.kicker}>{text.kicker}</p>
          <h1 id="privacy-title" className={styles.title}>
            {text.title}
          </h1>
          <p className={styles.updated}>{text.updated}</p>
          <p className={styles.para}>{text.intro}</p>
        </header>
        {text.sections.map((section) => (
          <SettingsSection key={section.heading} title={section.heading}>
            {section.body.map((block, i) => (
              <Block key={i} block={block} />
            ))}
          </SettingsSection>
        ))}
        <div className={styles.footer}>
          <button
            type="button"
            className="btn"
            data-testid="privacy-close"
            onClick={() => show(false)}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function Block({ block }: { block: PrivacyBlock }) {
  if (typeof block === 'string') return <p className={styles.para}>{block}</p>;
  if ('email' in block)
    return (
      <p className={styles.para}>
        {block.before}
        <a
          className={`ui-interactive ${styles.mail}`}
          href={`mailto:${block.email}`}
          data-testid="privacy-contact"
        >
          {block.email}
        </a>
        {block.after}
      </p>
    );
  return (
    <ul className={styles.list}>
      {block.list.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
