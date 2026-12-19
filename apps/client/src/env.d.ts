/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Game server base URL (see `.env.example`). */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
