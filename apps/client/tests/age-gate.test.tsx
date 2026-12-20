import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  AGE_CONFIRMATION_KEY,
  bindAgeGate,
  initialContentWarning,
  loadAgeConfirmed,
  saveAgeConfirmed,
} from '../src/state/age-confirmation';
import { createAppStore, type AppStore } from '../src/state/app-store';
import { App } from '../src/ui/App';
import { AppStoreContext } from '../src/ui/app-context';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

const throwing = (): Storage => {
  throw new DOMException('denied', 'SecurityError');
};

function render(store: AppStore) {
  return renderToStaticMarkup(
    <AppStoreContext.Provider value={store}>
      <App />
    </AppStoreContext.Provider>,
  );
}

describe('age confirmation storage', () => {
  it('round-trips the confirmation through localStorage', () => {
    const storage = memoryStorage();
    expect(loadAgeConfirmed(() => storage)).toBe(false);
    saveAgeConfirmed(() => storage);
    expect(storage.getItem(AGE_CONFIRMATION_KEY)).toBe('true');
    expect(loadAgeConfirmed(() => storage)).toBe(true);
    storage.setItem(AGE_CONFIRMATION_KEY, 'yes');
    expect(loadAgeConfirmed(() => storage)).toBe(false);
  });

  it('treats storage that throws (private mode) as not confirmed, without crashing', () => {
    expect(loadAgeConfirmed(throwing)).toBe(false);
    expect(() => saveAgeConfirmed(throwing)).not.toThrow();
    expect(initialContentWarning(false)).toBe('GATE');
    expect(initialContentWarning(true)).toBe('NONE');
  });
});

describe('content warning flow', () => {
  it('confirming closes the gate and saves the confirmation once', async () => {
    const store = createAppStore({ contentWarning: 'GATE' });
    const save = vi.fn();
    const passed = bindAgeGate(store, save);
    store.getState().answerContentWarning(false);
    expect(store.getState().contentWarning).toBe('DECLINED');
    store.getState().answerContentWarning(null);
    expect(store.getState().contentWarning).toBe('GATE');
    expect(save).not.toHaveBeenCalled();
    store.getState().answerContentWarning(true);
    await passed;
    expect(store.getState().contentWarning).toBe('NONE');
    expect(save).toHaveBeenCalledTimes(1);
    store.getState().reviewContentWarning(true);
    store.getState().reviewContentWarning(false);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('resolves at once when already confirmed', async () => {
    const save = vi.fn();
    await bindAgeGate(createAppStore(), save);
    expect(save).not.toHaveBeenCalled();
  });

  it('settings can re-open the warning only after confirming', () => {
    const store = createAppStore({ contentWarning: 'GATE' });
    store.getState().reviewContentWarning(true);
    expect(store.getState().contentWarning).toBe('GATE');
    store.getState().answerContentWarning(true);
    store.getState().reviewContentWarning(true);
    expect(store.getState().contentWarning).toBe('REVIEW');
    // Answering is not possible while reviewing; only closing.
    store.getState().answerContentWarning(false);
    expect(store.getState().contentWarning).toBe('REVIEW');
    store.getState().reviewContentWarning(false);
    expect(store.getState().contentWarning).toBe('NONE');
  });
});

describe('content warning screen', () => {
  it('shows only the warning on first launch, naming the content and asking for 18+', () => {
    const html = render(createAppStore({ contentWarning: 'GATE' }));
    expect(html).toContain('data-testid="age-gate"');
    expect(html).toContain('data-testid="age-confirm"');
    expect(html).toContain('data-testid="age-decline"');
    for (const text of ['Horror', 'Graphic violence', 'Blood and gore', '18 or older']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('main-menu');
  });

  it('gates /join/:code deep links too', () => {
    const html = render(createAppStore({ contentWarning: 'GATE', joinCode: 'ABCDEF' }));
    expect(html).toContain('data-testid="age-gate"');
    expect(html).not.toContain('join-panel');
  });

  it('shows a polite exit screen when declined, with a way back', () => {
    const html = render(createAppStore({ contentWarning: 'DECLINED' }));
    expect(html).toContain('data-testid="age-declined"');
    expect(html).toContain('adults only');
    expect(html).toContain('data-testid="age-back"');
    expect(html).not.toContain('main-menu');
    expect(html).not.toContain('age-confirm');
  });

  it('re-viewed from settings: over the menu, with Close instead of the question', () => {
    const html = render(createAppStore({ contentWarning: 'REVIEW' }));
    expect(html).toContain('data-testid="main-menu"');
    expect(html).toContain('data-mode="REVIEW"');
    expect(html).toContain('data-testid="age-review-close"');
    expect(html).not.toContain('age-confirm');
  });

  it('is absent once confirmed', () => {
    expect(render(createAppStore())).not.toContain('age-gate');
  });
});
