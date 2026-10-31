// Web do agentic-nxt-agents. Os cards do treino vêm direto do nxt-app-workout
// (`@nxt/workouts-core` + `@nxt/shared-components-app`) por alias para o código-fonte:
// raiz em NXT_APP_ROOT (main ou worktree do app), padrão ~/code/nxt-app-workout.
import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const here = fileURLToPath(new URL('.', import.meta.url))
const nxtAppRoot = resolve(process.env.NXT_APP_ROOT ?? `${homedir()}/code/nxt-app-workout`)
// worktree com `node_modules` linkado para outro checkout: libera também o destino real.
const nxtAppModules = existsSync(resolve(nxtAppRoot, 'node_modules')) ? realpathSync(resolve(nxtAppRoot, 'node_modules')) : nxtAppRoot
const shim = (name: string) => resolve(here, 'src/shims', name)
// Portas: web e API (o preview por worktree sobe este mesmo Vite com outra porta e raiz).
const webPort = Number(process.env.NXTAG_WEB_PORT ?? 5178)
const apiPort = Number(process.env.NXTAG_API_PORT ?? process.env.NXTAG_PORT ?? 4748)
const api = `http://127.0.0.1:${apiPort}`
// Preview de worktree (`server/preview`): este Vite com `base: /preview/<id>/`, em
// loopback, atrás do proxy da API (origem única). Sem HMR: nem servidor de WebSocket nem
// cliente tentando conectar (o fallback dele pediria 127.0.0.1 a partir do celular).
const previewBase = process.env.NXTAG_PREVIEW_BASE
if (previewBase && !/^\/preview\/[\w-]+\/$/.test(previewBase)) throw new Error(`NXTAG_PREVIEW_BASE inválido: ${previewBase} (esperado /preview/<id>/)`)

// O CSS do app NXT (preset, contract, temas, @source dos cards) é referenciado como
// `@nxt-app/...`; o Tailwind não passa `@import`/`@source` pelos aliases, então
// reescrevemos essas linhas para o caminho absoluto antes dele (os `url()` das fontes
// ficam com o alias, que o Vite resolve).
const nxtAppCss = (): Plugin => ({
  name: 'nxt-app-css',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('.css') || !code.includes('@nxt-app/')) return null
    return code.replace(/^(@(?:import|source)\s+")@nxt-app\//gm, `$1${nxtAppRoot}/`)
  },
})

// Só no preview: o cliente do Vite não abre o WebSocket do HMR (o `server.ws: false` só
// tira o servidor), e a página tira a base da barra antes do app montar — o router do
// web não tem `basename`, e a rota dos cards é `/preview/runs/:id`. Os módulos seguem
// pedidos com a base (URLs absolutas geradas pelo Vite), então passam pelo proxy.
const previewMode = (base: string): Plugin => ({
  name: 'nxtag-preview-mode',
  apply: 'serve',
  transform(code, id) {
    if (!/[\\/]vite[\\/]dist[\\/]client[\\/]client\.mjs$/.test(id)) return null
    const call = 'transport.connect(createHMRHandler(handleMessage));'
    if (!code.includes(call)) this.error('nxtag-preview-mode: o cliente do Vite mudou; revise o desligamento do HMR')
    return code.replace(call, '/* nxtag: preview sem HMR (atrás do proxy da API) */')
  },
  transformIndexHtml: () => [
    {
      tag: 'script',
      injectTo: 'head-prepend',
      children: `(()=>{const b=${JSON.stringify(base)},p=location.pathname;if(p.startsWith(b))history.replaceState(history.state,'',p.slice(b.length-1)+location.search+location.hash)})()`,
    },
  ],
})

export default defineConfig({
  base: previewBase ?? '/',
  plugins: [nxtAppCss(), react(), tailwindcss(), ...(previewBase ? [previewMode(previewBase)] : [])],
  resolve: {
    alias: [
      { find: /^~\//, replacement: `${resolve(here, 'src')}/` },
      // `next` é peer do shared-components-app; fora do Next, shims mínimos.
      { find: /^next\/link$/, replacement: shim('next-link.tsx') },
      { find: /^next\/image$/, replacement: shim('next-image.tsx') },
      { find: /^next\/navigation$/, replacement: shim('next-navigation.ts') },
      { find: /^@nxt\/workouts-core$/, replacement: `${nxtAppRoot}/packages/workouts-core/src/index.ts` },
      { find: /^@nxt\/workouts-core\/(.*)$/, replacement: `${nxtAppRoot}/packages/workouts-core/src/$1` },
      { find: /^@nxt\/shared-components-app$/, replacement: `${nxtAppRoot}/packages/shared-components-app/src/index.ts` },
      { find: /^@nxt\/shared-components-app\/(.*)$/, replacement: `${nxtAppRoot}/packages/shared-components-app/src/$1` },
      { find: /^@nxt\/tailwind-config\/(.*)$/, replacement: `${nxtAppRoot}/packages/tailwind-config/$1` },
      { find: /^@nxt\/brand-themes\/(.*)$/, replacement: `${nxtAppRoot}/packages/brand-themes/src/$1` },
      { find: /^@nxt-app\/(.*)$/, replacement: `${nxtAppRoot}/$1` },
    ],
    // o código do app resolve deps do node_modules dele; React tem que ser um só.
    dedupe: ['react', 'react-dom'],
  },
  define: {
    'import.meta.env.VITE_NXT_APP_ROOT': JSON.stringify(nxtAppRoot),
  },
  server: {
    port: webPort,
    host: '127.0.0.1',
    fs: { allow: [resolve(here, '../../..'), nxtAppRoot, nxtAppModules] },
    ...(previewBase ? { ws: false as const } : {}),
    // no dev, os previews de worktree também vêm da API (como no `start`); o Vite de
    // preview não repassa `/preview/*` (a base dele) — voltaria para a API em loop.
    proxy: previewBase ? { '/api': api } : { '/api': api, '^/preview/wt-': api },
  },
})
