import type { RepoKey } from '@agentic-os/nxt-domain'

/**
 * Receitas de publicação: listas FIXAS e declarativas de comandos (argv, sem shell) por
 * repo NXT. Quem executa é o servidor (`runner.ts`), nunca o assistente e nunca texto
 * livre. Os únicos valores que entram num argv são a branch do trabalho (`<branch>`) e a
 * tag do Mastra anotada antes do deploy (`<tag>`), os dois conferidos por regex.
 *
 * Receitas reais (contrato agentic-nxt-acesso-remoto, gate TB):
 *
 * | receita | repo            | produção                               | rollback                                   |
 * |---------|-----------------|----------------------------------------|--------------------------------------------|
 * | Mastra  | nxtapp-vps      | `make deploy-mastra`                   | `make deploy-mastra-rollback TAG=<tag>`    |
 * | Skills  | nxtapp-vps      | `make sync-vps` → `make seed-skills-prod` | não tem                                 |
 * | Agents  | nxt-training-agents | `git push origin main` (GitHub)    | não tem                                    |
 * | App     | nxt-app-workout | `git push origin main` (Actions → Fly) | não tem                                    |
 *
 * Toda receita começa conferindo a main limpa e juntando a branch com `git merge --ff-only`
 * (uma vez por repo). Fora de qualquer receita: `supabase db push`, `make sync-vps-env`, os
 * alvos que só rodam dentro da VPS e o deploy de workflows do n8n.
 */

/** Como o resultado de um comando é julgado (além do código de saída 0). */
export type Expect =
  /** só o código de saída 0 */
  | { kind: 'exit0' }
  /** saída de `git status --porcelain --branch`: no branch `main` e sem nenhuma mudança */
  | { kind: 'cleanMain' }
  /** primeira palavra da saída igual à primeira palavra da saída de `argv` (mesmo cwd) */
  | { kind: 'sameAs'; argv: string[] }
  /** anota um valor da saída (grupo 1 do `pattern`) para usar nos passos seguintes/rollback */
  | { kind: 'capture'; name: 'tag'; pattern: string }

export interface Cmd {
  id: string
  label: string
  argv: string[]
  /** Sempre o checkout da main do repo da receita (nunca um worktree). */
  cwd: 'main'
  expect?: Expect
  timeoutMs?: number
  /** Passo de produção (muda servidor/banco/remoto) — para o relatório e o rollback. */
  prod?: boolean
}

export interface Recipe {
  id: string
  label: string
  repo: RepoKey
  /** Onde chega (texto para a tela). */
  target: string
  steps: Cmd[]
  rollback?: Cmd[]
  /** Checagens só de leitura do dry-run (nenhuma altera repo, servidor ou banco). */
  dryRunChecks: Cmd[]
  /** Aviso fixo (ex.: deploy assíncrono, sem passo de produção). */
  note?: string
}

/** O que a escolha das receitas sabe do trabalho. */
export interface RecipeInput {
  branch: string
  repos: RepoKey[]
  /** Arquivos que a branch muda em relação à main, por repo (`git diff --name-only main...<branch>`). */
  changedFiles: (repo: RepoKey) => Promise<string[]>
}

export type RecipeSource = (input: RecipeInput) => Promise<Recipe[]>

export const REPO_LABEL: Record<RepoKey, string> = { app: 'nxt-app-workout', mastra: 'nxtapp-vps', agents: 'nxt-training-agents' }

/**
 * Ordem: Agents primeiro (só GitHub; produção depende da sincronização no nxtapp-vps),
 * depois Mastra/Skills e o App por último (o Mastra aceita o valor novo antes do app oferecer).
 */
export const REPO_ORDER: RepoKey[] = ['agents', 'mastra', 'app']

/**
 * Aviso fixo depois de publicar um trabalho que toca nxt-training-agents: o push só chega ao
 * GitHub; as skills valem em produção depois de empacotar, copiar para o nxtapp-vps e
 * publicar a receita Skills (por um trabalho `sync`).
 */
export const AGENTS_SYNC_NOTICE =
  'As skills só valem em produção depois de empacotar (scripts/package-skills.sh → dist/), copiar para nxtapp-vps/specs/ e publicar a receita Skills.'

const MIN = 60_000

// --- blocos comuns --------------------------------------------------------------------

const cleanMain = (repo: RepoKey): Cmd => ({
  id: `${repo}-clean`,
  label: `Conferir que a main de ${REPO_LABEL[repo]} está limpa`,
  argv: ['git', '--no-optional-locks', 'status', '--porcelain', '--branch'],
  cwd: 'main',
  expect: { kind: 'cleanMain' },
})

const ffPossible = (repo: RepoKey): Cmd => ({
  id: `${repo}-ff-check`,
  label: 'Conferir que o merge --ff-only é possível (sem juntar nada)',
  argv: ['git', 'merge-base', '--is-ancestor', 'main', '<branch>'],
  cwd: 'main',
})

const ffMerge = (repo: RepoKey): Cmd => ({
  id: `${repo}-merge`,
  label: 'Juntar a branch do trabalho na main local com "git merge --ff-only"',
  argv: ['git', 'merge', '--ff-only', '<branch>'],
  cwd: 'main',
})

const sameAsOrigin = (repo: RepoKey): Cmd => ({
  id: `${repo}-origin`,
  label: 'Conferir que a main local está igual à origin/main',
  // `ls-remote` só lê o remoto: nada de `git fetch` (não mexe no repo)
  argv: ['git', 'ls-remote', 'origin', 'refs/heads/main'],
  cwd: 'main',
  expect: { kind: 'sameAs', argv: ['git', 'rev-parse', 'HEAD'] },
  timeoutMs: 30_000,
})

const ssh = (host: string, remote: string): string[] => ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', host, remote]

/** Imagem do container `mastra-prod` = `mastra-prod:<tag>` (scripts/deploy-mastra.sh). */
export const MASTRA_TAG_PATTERN = '^mastra-prod:([A-Za-z0-9][A-Za-z0-9_.-]*)\\s*$'

const mastraTag = (host: string): Cmd => ({
  id: 'mastra-tag',
  label: 'Anotar a tag do Mastra que está no ar',
  argv: ssh(host, "docker inspect --format '{{.Config.Image}}' mastra-prod"),
  cwd: 'main',
  expect: { kind: 'capture', name: 'tag', pattern: MASTRA_TAG_PATTERN },
  timeoutMs: 30_000,
})

const sshReachable = (host: string): Cmd => ({
  id: 'vps-ssh',
  label: `Conferir que o servidor ${host} está alcançável (SSH BatchMode)`,
  argv: ssh(host, 'true'),
  cwd: 'main',
  timeoutMs: 30_000,
})

// --- receitas reais ---------------------------------------------------------------------

export interface RealRecipesOptions {
  /** `MASTRA_SSH_HOST` (default `nxtapp-vps`, o mesmo do script). */
  mastraSshHost: string
}

export function mastraRecipe(o: RealRecipesOptions, withMerge = true): Recipe {
  return {
    id: 'mastra',
    label: 'Mastra',
    repo: 'mastra',
    target: `VPS ${o.mastraSshHost} · container mastra-prod`,
    steps: [
      ...(withMerge ? [cleanMain('mastra'), ffMerge('mastra')] : []),
      mastraTag(o.mastraSshHost),
      { id: 'mastra-deploy', label: 'Publicar o Mastra na VPS', argv: ['make', 'deploy-mastra'], cwd: 'main', prod: true, timeoutMs: 45 * MIN },
    ],
    rollback: [{ id: 'mastra-rollback', label: 'Voltar o Mastra para a tag anotada', argv: ['make', 'deploy-mastra-rollback', 'TAG=<tag>'], cwd: 'main', prod: true, timeoutMs: 15 * MIN }],
    dryRunChecks: [cleanMain('mastra'), ffPossible('mastra'), sshReachable(o.mastraSshHost), mastraTag(o.mastraSshHost)],
  }
}

export function skillsRecipe(o: RealRecipesOptions, withMerge = true): Recipe {
  return {
    id: 'skills',
    label: 'Skills',
    repo: 'mastra',
    target: `VPS ${o.mastraSshHost} · skills de produção`,
    steps: [
      ...(withMerge ? [cleanMain('mastra'), ffMerge('mastra')] : []),
      { id: 'skills-sync', label: 'Sincronizar o repo com a VPS', argv: ['make', 'sync-vps'], cwd: 'main', prod: true, timeoutMs: 15 * MIN },
      { id: 'skills-seed', label: 'Publicar as skills no banco de produção', argv: ['make', 'seed-skills-prod'], cwd: 'main', prod: true, timeoutMs: 20 * MIN },
    ],
    dryRunChecks: [cleanMain('mastra'), ffPossible('mastra'), sshReachable(o.mastraSshHost), { id: 'skills-sync-check', label: 'Ver o que mudaria na VPS (rsync -n)', argv: ['make', 'sync-vps-check'], cwd: 'main', timeoutMs: 2 * MIN }],
  }
}

export function appRecipe(): Recipe {
  return {
    id: 'app',
    label: 'App',
    repo: 'app',
    target: 'GitHub Actions → Fly.io',
    steps: [cleanMain('app'), sameAsOrigin('app'), ffMerge('app'), { id: 'app-push', label: 'Enviar a main para o GitHub', argv: ['git', 'push', 'origin', 'main'], cwd: 'main', prod: true, timeoutMs: 5 * MIN }],
    dryRunChecks: [cleanMain('app'), sameAsOrigin('app'), ffPossible('app')],
    note: 'O deploy no Fly.io é assíncrono (GitHub Actions): o log mostra o push, não o deploy.',
  }
}

/** nxt-training-agents: mesmo padrão do App — main limpa, igual à origin, ff-only e push para o GitHub. */
export function agentsRecipe(): Recipe {
  return {
    id: 'agents',
    label: 'Agents',
    repo: 'agents',
    target: 'GitHub guilhermegregio/nxt-training-agents',
    steps: [cleanMain('agents'), sameAsOrigin('agents'), ffMerge('agents'), { id: 'agents-push', label: 'Enviar a main para o GitHub', argv: ['git', 'push', 'origin', 'main'], cwd: 'main', prod: true, timeoutMs: 5 * MIN }],
    dryRunChecks: [cleanMain('agents'), sameAsOrigin('agents'), ffPossible('agents')],
    note: `O push só chega ao GitHub. ${AGENTS_SYNC_NOTICE}`,
  }
}

/** Repo sem receita de produção (nxtapp-vps fora de Mastra/Skills): só o merge na main local. */
export function mergeOnlyRecipe(repo: RepoKey): Recipe {
  return {
    id: `${repo}-merge-only`,
    label: `${REPO_LABEL[repo]} (só merge)`,
    repo,
    target: 'main local',
    steps: [cleanMain(repo), ffMerge(repo)],
    dryRunChecks: [cleanMain(repo), ffPossible(repo)],
    note: 'Sem passo de produção: só o merge --ff-only na main local.',
  }
}

/** Arquivos do nxtapp-vps que vão na imagem do Mastra (`apps/nxt-agents` e o que ele usa). */
export const touchesMastra = (f: string) =>
  f.startsWith('apps/nxt-agents/') || f.startsWith('packages/') || f.startsWith('docker/prod/') || ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'].includes(f)
/** Skills empacotadas (`specs/*.skill`). */
export const touchesSkills = (f: string) => /^specs\/[^/]+\.skill$/.test(f)

/**
 * Receitas reais do trabalho, na ordem em que rodam (Agents → Mastra/Skills → App). Trabalho
 * com `agents` no `repos` ganha a receita Agents. No nxtapp-vps a receita sai do diff da
 * branch: Mastra, Skills ou as duas (Mastra e depois Skills, com o merge uma vez só); diff
 * fora dos dois = só o merge.
 */
export function realRecipes(o: RealRecipesOptions): RecipeSource {
  return async ({ repos, changedFiles }) => {
    const out: Recipe[] = []
    for (const repo of REPO_ORDER.filter((r) => repos.includes(r))) {
      if (repo === 'app') out.push(appRecipe())
      else if (repo === 'agents') out.push(agentsRecipe())
      else {
        const files = await changedFiles('mastra')
        const m = files.some(touchesMastra)
        const s = files.some(touchesSkills)
        if (m) out.push(mastraRecipe(o))
        if (s) out.push(skillsRecipe(o, !m))
        if (!m && !s) out.push(mergeOnlyRecipe('mastra'))
      }
    }
    return out
  }
}

/** `MASTRA_SSH_HOST` do ambiente. */
export const mastraSshHost = (env: NodeJS.ProcessEnv = process.env) => env.MASTRA_SSH_HOST?.trim() || 'nxtapp-vps'

/** `NXTAG_DEPLOY=1` liga o Publicar; qualquer outro valor (ou ausente) = desligado. */
export const deployEnabled = (env: NodeJS.ProcessEnv = process.env) => env.NXTAG_DEPLOY === '1'

// --- valores dentro do argv ---------------------------------------------------------------

/** Branch de trabalho segura para virar argumento (`nxtag/w-001-slug`): nunca começa com `-`. */
export const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/
export const SAFE_TAG = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/

export interface Vars {
  branch: string
  tag?: string
}

/** Troca `<branch>`/`<tag>` no argv; sem o valor (ou com valor fora do formato), lança. */
export function fill(argv: string[], vars: Vars): string[] {
  if (!SAFE_BRANCH.test(vars.branch) || vars.branch.includes('..')) throw new Error(`branch fora do formato: ${vars.branch}`)
  return argv.map((a) => {
    let out = a.replaceAll('<branch>', vars.branch)
    if (out.includes('<tag>')) {
      if (!vars.tag || !SAFE_TAG.test(vars.tag)) throw new Error('a tag do Mastra que estava no ar não foi anotada')
      out = out.replaceAll('<tag>', vars.tag)
    }
    return out
  })
}

/** Argv para mostrar (sem lançar): a tag que ainda não existe aparece como `<tag anotada>`. */
export function show(argv: string[], vars: Partial<Vars>): string[] {
  return argv.map((a) => a.replaceAll('<branch>', vars.branch ?? '<branch>').replaceAll('<tag>', vars.tag ?? '<tag anotada>'))
}
