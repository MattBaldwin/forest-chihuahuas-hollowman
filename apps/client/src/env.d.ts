/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Game server base URL (see `.env.example`). */
  readonly VITE_SERVER_URL?: string;
  /** `true` exposes debugging handles in a build (end-to-end tests only; see `debug.ts`). */
  readonly VITE_DEBUG_HANDLES?: string;
  /** `off` builds a client with no game server (the GitHub Pages preview, #163). */
  readonly VITE_MULTIPLAYER?: string;
  /** `on` includes the look-dev scene at `/lookdev` in a build (the Pages preview, #163). */
  readonly VITE_LOOKDEV?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
