/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Game server base URL (see `.env.example`). */
  readonly VITE_SERVER_URL?: string;
  /** `true` exposes debugging handles in a build (end-to-end tests only; see `debug.ts`). */
  readonly VITE_DEBUG_HANDLES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
