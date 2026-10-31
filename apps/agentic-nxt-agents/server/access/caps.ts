import { defineCapabilities } from '@agentic-os/access'

/**
 * Capacidades e papéis do agentic-nxt-agents. Quem decide de verdade é a API: toda
 * rota declara a capacidade com `need(...)` (ver `access.ts`).
 *
 * - admin: tudo;
 * - operador: tudo menos `deploy` e `acessos:gerenciar`;
 * - validador: `ver`, `lab:script`, `feedback`;
 * - leitura: `ver`.
 *
 * Avulso (sem papel) recebe sempre `ver` e pelo menos mais uma; `deploy` e
 * `acessos:gerenciar` só vêm por papel.
 */
export const CAPS = defineCapabilities({
  caps: [
    'ver',
    'lab:script',
    'lab:mastra',
    'feedback',
    'trabalhos:criar',
    'trabalhos:operar',
    'qualidade:promover',
    'regras:editar',
    'anexos:enviar',
    'produtos:criar',
    'deploy',
    'acessos:gerenciar',
  ],
  roles: {
    admin: '*',
    operador: { except: ['deploy', 'acessos:gerenciar'] },
    validador: ['ver', 'lab:script', 'feedback'],
    leitura: ['ver'],
  },
  describe: {
    ver: 'ver o app',
    'lab:script': 'gerar pelo script',
    'lab:mastra': 'gerar pelo Mastra',
    feedback: 'dar feedback',
    'trabalhos:criar': 'criar trabalhos',
    'trabalhos:operar': 'operar os trabalhos (conversar com o assistente, validar, encerrar)',
    'qualidade:promover': 'promover na Qualidade',
    'regras:editar': 'editar as regras',
    'anexos:enviar': 'enviar anexos',
    'produtos:criar': 'criar produtos',
    deploy: 'publicar',
    'acessos:gerenciar': 'gerenciar os acessos',
  },
  baseline: ['ver'],
  roleOnly: ['deploy', 'acessos:gerenciar'],
})

export type Cap = typeof CAPS.$cap
export type Role = typeof CAPS.$role

/** Prefixo dos tokens do app (`nxtag_<id>_<segredo>`). */
export const TOKEN_PREFIX = 'nxtag'
/** Nome curto do app: o token vem em `x-nxtag-token` (ou `?token=`). */
export const APP_NAME = 'nxtag'

/** `NXTAG_LOOPBACK_ROLE`: papel de quem chega por loopback de verdade sem token (`none` = precisa de token). */
export function parseLoopbackRole(raw: string | undefined): Role | null {
  const v = (raw ?? '').trim()
  if (!v) return 'operador'
  if (v === 'none') return null
  if (!CAPS.isRole(v)) throw new Error(`NXTAG_LOOPBACK_ROLE=${v} desconhecido; use ${CAPS.roles.join(', ')} ou none.`)
  return v
}
