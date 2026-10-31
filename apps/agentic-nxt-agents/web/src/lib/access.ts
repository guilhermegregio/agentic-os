// Acesso por token com capacidades (plano agentic-nxt-acesso-remoto). Lista fechada,
// igual à do server (`server/access/caps.ts`). Quem decide de verdade é a API; aqui só
// some/trava o botão e explica o motivo. No mock o papel vem do seletor do menu.

export const CAPABILITIES = [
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
] as const

export type Capability = (typeof CAPABILITIES)[number]

/** O que a capacidade deixa fazer, em linguagem simples ("seu acesso não permite …"). */
export const CAP_LABEL: Record<Capability, string> = {
  ver: 'ver as telas',
  'lab:script': 'gerar treino pelo script',
  'lab:mastra': 'gerar treino pelo Mastra',
  feedback: 'dar nota e feedback nos treinos',
  'trabalhos:criar': 'abrir pedidos de ajuste',
  'trabalhos:operar': 'conversar com o assistente e validar trabalhos',
  'qualidade:promover': 'promover uma skill na qualidade',
  'regras:editar': 'editar as regras',
  'anexos:enviar': 'enviar anexos',
  'produtos:criar': 'criar produtos',
  deploy: 'publicar em produção',
  'acessos:gerenciar': 'gerenciar os acessos',
}

export type Role = 'admin' | 'operador' | 'validador' | 'leitura'

export const ROLES: Role[] = ['admin', 'operador', 'validador', 'leitura']

export const ROLE_CAPS: Record<Role, Capability[]> = {
  admin: [...CAPABILITIES],
  operador: CAPABILITIES.filter((c) => c !== 'deploy' && c !== 'acessos:gerenciar'),
  validador: ['ver', 'lab:script', 'feedback'],
  leitura: ['ver'],
}

export const ROLE_META: Record<Role, { label: string; tone: 'accent' | 'info' | 'ok' | 'muted'; hint: string }> = {
  admin: { label: 'Admin', tone: 'accent', hint: 'tudo, inclusive publicar e gerenciar acessos' },
  operador: { label: 'Operador', tone: 'info', hint: 'tudo menos publicar e acessos' },
  validador: { label: 'Validador', tone: 'ok', hint: 'ver, gerar pelo script e dar feedback' },
  leitura: { label: 'Leitura', tone: 'muted', hint: 'só ver' },
}

export const isRole = (x: unknown): x is Role => typeof x === 'string' && (ROLES as string[]).includes(x)

/** Capacidades que só o papel admin tem (avulso nunca recebe). */
export const ADMIN_ONLY: Capability[] = ['deploy', 'acessos:gerenciar']

export const isCapability = (x: unknown): x is Capability => typeof x === 'string' && (CAPABILITIES as readonly string[]).includes(x)

export const denyText = (cap: Capability) => `Seu acesso não permite ${CAP_LABEL[cap]}.`
