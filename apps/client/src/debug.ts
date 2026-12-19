/**
 * Whether to put debugging handles on `window` (`__FCH__`, `__FCH_SESSION__`), which
 * end-to-end tests read game state through: always in development, and in builds made with
 * `VITE_DEBUG_HANDLES=true` (the end-to-end test build). Never set it for a deployed build.
 */
export const DEBUG_HANDLES: boolean =
  import.meta.env.DEV || import.meta.env.VITE_DEBUG_HANDLES === 'true';
