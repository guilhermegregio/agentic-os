// Publicar (deploy) por RECEITA FIXA por repo — só admin, com dry-run e confirmação. O
// assistente (operador) nunca publica. Protótipo: só o mock; o server ainda não tem
// `/api/works/:id/publish/*`.
import { REPOS, type RepoKey } from '~/lib/types'
import type { WorkDetail } from './types'

export type RecipeStep = { id: string; repo: RepoKey; label: string; why?: string; cmd: string; check?: string }

export type Recipe = { repo: RepoKey; title: string; target: string; steps: RecipeStep[]; rollback: string[] }

/** Ordem segura: o Mastra aceita o valor novo antes do app oferecer. */
const ORDER: RepoKey[] = ['mastra', 'agents', 'app']

function recipeFor(repo: RepoKey, branch: string): Recipe {
  const path = REPOS[repo].path
  const merge: RecipeStep[] = [
    { id: `${repo}-clean`, repo, label: 'Conferir que a main está limpa e igual à do servidor', cmd: `git -C ${path} fetch && git -C ${path} status -sb`, check: 'main sem mudanças locais, 0 atrás' },
    { id: `${repo}-merge`, repo, label: `Juntar o trabalho na main (${branch})`, why: 'só avança a main: se tiver conflito, para aqui', cmd: `git -C ${path} merge --ff-only ${branch}`, check: 'fast-forward possível' },
    { id: `${repo}-test`, repo, label: 'Rodar os testes', cmd: `pnpm -C ${path} test`, check: '128 testes passam' },
  ]
  if (repo === 'mastra')
    return {
      repo,
      title: 'Mastra (nxtapp-vps)',
      target: 'VPS · mastra.nxt',
      steps: [
        ...merge,
        { id: 'mastra-push', repo, label: 'Enviar a main para o GitHub', cmd: `git -C ${path} push origin main` },
        { id: 'mastra-deploy', repo, label: 'Publicar o Mastra na VPS', why: 'troca o container sem derrubar (rolling)', cmd: 'ssh nxt-vps "cd nxtapp-vps && git pull && docker compose up -d --build mastra"' },
        { id: 'mastra-health', repo, label: 'Conferir que está de pé', cmd: 'http GET https://mastra.nxt.app/health', check: '200 em < 2 s' },
      ],
      rollback: [`git -C ${path} revert --no-edit HEAD~N..HEAD && git push`, 'ssh nxt-vps "docker compose up -d mastra@<imagem anterior>"'],
    }
  if (repo === 'app')
    return {
      repo,
      title: 'App (nxt-app-workout)',
      target: 'Vercel · produção',
      steps: [
        ...merge,
        { id: 'app-build', repo, label: 'Montar o app', cmd: `pnpm -C ${path} nx build white-label`, check: 'build ok' },
        { id: 'app-push', repo, label: 'Enviar a main para o GitHub', cmd: `git -C ${path} push origin main` },
        { id: 'app-deploy', repo, label: 'Publicar o app (produção)', cmd: 'vercel deploy --prod --prebuilt' },
        { id: 'app-health', repo, label: 'Conferir que o app abre', cmd: 'http GET https://app.nxt.app/api/health', check: '200' },
      ],
      rollback: ['vercel rollback <deploy anterior>', `git -C ${path} revert --no-edit HEAD~N..HEAD && git push`],
    }
  return {
    repo,
    title: 'Agents (nxt-training-agents)',
    target: 'skills de produção',
    steps: [...merge, { id: 'agents-seed', repo, label: 'Publicar as skills', cmd: `pnpm -C ${path} seed-skills-prod`, check: 'skills atualizadas' }],
    rollback: [`git -C ${path} revert --no-edit HEAD~N..HEAD`, `pnpm -C ${path} seed-skills-prod`],
  }
}

export function buildRecipes(w: WorkDetail): Recipe[] {
  const merges = w.ship?.merges ?? w.repos.map((repo) => ({ repo, branch: w.branch, commits: 0 }))
  return [...merges].sort((a, b) => ORDER.indexOf(a.repo) - ORDER.indexOf(b.repo)).map((m) => recipeFor(m.repo, m.branch))
}

export type LogLine = { at: number; text: string; tone?: 'ok' | 'bad' | 'warn' | 'muted' | 'cmd'; step?: string }

/** Log "ao vivo" de uma receita (mock): comando, saída e ✓ por passo. */
export function* publishLog(recipes: Recipe[]): Generator<LogLine> {
  let t = 0
  for (const r of recipes) {
    yield { at: (t += 200), text: `── ${r.title} → ${r.target}`, tone: 'muted' }
    for (const s of r.steps) {
      yield { at: (t += 250), text: `$ ${s.cmd}`, tone: 'cmd', step: s.id }
      if (s.id.endsWith('-test')) yield { at: (t += 900), text: ' ✓ 128 passed (41 files) in 8.2s', tone: 'muted', step: s.id }
      if (s.id.endsWith('-merge')) yield { at: (t += 300), text: ' Updating 3f9c2a1..8d41e07  Fast-forward', tone: 'muted', step: s.id }
      if (s.id.endsWith('-deploy')) {
        yield { at: (t += 700), text: ' building… pushing image… switching traffic', tone: 'muted', step: s.id }
        yield { at: (t += 900), text: ' deployed 8d41e07', tone: 'muted', step: s.id }
      }
      yield { at: (t += 300), text: `✓ ${s.label}`, tone: 'ok', step: s.id }
    }
  }
  yield { at: (t += 300), text: '✓ publicado — está no ar', tone: 'ok' }
}

export function* rollbackLog(recipes: Recipe[]): Generator<LogLine> {
  let t = 0
  for (const r of [...recipes].reverse()) {
    yield { at: (t += 200), text: `── desfazendo ${r.title}`, tone: 'warn' }
    for (const c of r.rollback) {
      yield { at: (t += 400), text: `$ ${c}`, tone: 'cmd' }
      yield { at: (t += 500), text: '✓ ok', tone: 'ok' }
    }
  }
  yield { at: (t += 300), text: '↶ voltou para a versão anterior', tone: 'warn' }
}
