/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MOCK?: string
  /** Raiz do nxt-app-workout resolvida no vite.config.ts (NXT_APP_ROOT). */
  readonly VITE_NXT_APP_ROOT: string
}
