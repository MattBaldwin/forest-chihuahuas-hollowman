import { useApp } from '../app-context';

/** Temporary screen for scenes whose UI is built in later issues. */
export function Placeholder({ title, detail }: { title: string; detail?: string }) {
  const goTo = useApp((s) => s.goTo);
  return (
    <div
      data-testid="placeholder-screen"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'grid',
        placeContent: 'center',
        gap: 'var(--space-4)',
        textAlign: 'center',
      }}
    >
      <h2
        style={{
          fontFamily: 'var(--font-lore)',
          fontWeight: 400,
          fontSize: 'var(--font-size-xl)',
          margin: 0,
        }}
      >
        {title}
      </h2>
      {detail && <p style={{ color: 'var(--color-ink-soft)', margin: 0 }}>{detail}</p>}
      <button className="btn" style={{ textAlign: 'center' }} onClick={() => goTo('MENU')}>
        Back to menu
      </button>
    </div>
  );
}
