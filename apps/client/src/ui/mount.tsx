import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { AppStore } from '../state/app-store';
import { App } from './App';
import { AppStoreContext } from './app-context';
import './fonts';
import './global.css';

/** Mount the React overlay into `container` and keep its pointer mode in sync with the scene. */
export function mountUi(container: HTMLElement, store: AppStore): () => void {
  const sync = () =>
    container.setAttribute('data-pointer', store.getState().pointer === 'UI' ? 'auto' : 'none');
  sync();
  const unsubscribe = store.subscribe(sync);
  const root = createRoot(container);
  root.render(
    <StrictMode>
      <AppStoreContext.Provider value={store}>
        <App />
      </AppStoreContext.Provider>
    </StrictMode>,
  );
  return () => {
    unsubscribe();
    root.unmount();
  };
}
