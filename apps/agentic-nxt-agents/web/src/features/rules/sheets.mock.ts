// Mock de mudanças nas regras, planilhas, upload de xlsx e produto novo a partir de
// planilha. As abas mostradas no visualizador são as reais (specs/*.xlsx, primeiras linhas).
import { daysAgo } from '~/mock/clock'
import type { ProductId } from '~/lib/types'
import sheetsData from './fixtures/sheets.json'
import type { ChangeSetPreview, NewProductPlan, Recognition, RuleChange, Sheet, SheetDiff, SheetsReport, SheetSummary, SheetTabKind, TouchedFile, UploadAnalysis } from './types'

// --- change-set → arquivos tocados ------------------------------------------------

/** Pastas de cada gerador (skill no nxt-training-agents, script no nxtapp-vps). */
const GEN_PATHS: Record<string, { skill: string; script: string }> = {
  'nxt-lift-iniciante': { skill: 'nxt-lift-iniciante', script: 'nxt-lift-beginer-script' },
  'nxt-lift-iniciante-lesao': { skill: 'nxt-lift-iniciante-lesao', script: 'nxt-lift-beginer-lesao-script' },
  'nxt-lift-intermediario': { skill: 'nxt-lift-intermediario', script: 'nxt-lift-intermediate-script' },
  'nxt-lift-intermediario-lesao': { skill: 'nxt-lift-intermediario-lesao', script: 'nxt-lift-intermediate-lesao-script' },
  'nxt-lift-avancado': { skill: 'nxt-lift-avancado', script: 'nxt-lift-advanced-script' },
  'nxt-lift-avancado-lesao': { skill: 'nxt-lift-avancado-lesao', script: 'nxt-lift-advanced-lesao-script' },
}

const sibling = (gen: string) => (gen.endsWith('-lesao') ? gen.replace(/-lesao$/, '') : `${gen}-lesao`)

export function changeSetMock(generator: string, changes: RuleChange[]): ChangeSetPreview {
  const g = GEN_PATHS[generator] ?? GEN_PATHS['nxt-lift-iniciante']
  const s = GEN_PATHS[sibling(generator)] ?? g
  const summary = changes.map((c) => {
    if (c.kind === 'add') return `Adicionar “${c.exercise}” (tier ${c.tier}, ${c.group})${c.video ? '' : ' — sem vídeo no card'}`
    if (c.kind === 'remove') return `Remover “${c.exercise}” da lista curada`
    if (c.kind === 'tier') return `Mudar “${c.exercise}” do tier ${c.from} para ${c.to}`
    return `Semana ${c.week}: ${c.field === 'rir' ? 'RIR' : c.field === 'reps' ? 'reps' : 'séries'} do tier ${c.tier} de ${c.from} para ${c.to}`
  })
  const exChange = changes.some((c) => c.kind !== 'period')
  const periodChange = changes.some((c) => c.kind === 'period')
  const files: TouchedFile[] = []
  if (exChange)
    files.push(
      { repo: 'agents', path: `skills/${g.skill}/references/tier-list.md`, what: 'tabela de exercícios da skill' },
      { repo: 'agents', path: `skills/${s.skill}/references/tier-list.md`, what: 'cópia na versão irmã (com/sem lesão)' },
      { repo: 'agents', path: `skills/${g.skill.replace(/-lesao$/, '')}-lesao/references/tier-list-substituicoes.md`, what: 'status por região (✅/⚠/🚫) do exercício' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/tier-list.ts`, what: 'catálogo do script' },
      { repo: 'mastra', path: `packages/${s.script}/src/data/tier-list.ts`, what: 'catálogo do script irmão' },
      { repo: 'agents', path: `skills/${g.skill}/scripts/grade_runs.py`, what: 'nomes que o validador aceita' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/splits.ts`, what: 'variações que usam o exercício' },
    )
  if (changes.some((c) => c.kind === 'add')) files.push({ repo: 'app', path: 'apps/white-label/src/shared/domain/exercise-display.ts', what: 'nome de exibição e vídeo do card' })
  if (periodChange)
    files.push(
      { repo: 'agents', path: `skills/${g.skill}/references/periodizacao.md`, what: 'tabela semana × tier da skill' },
      { repo: 'agents', path: `skills/${s.skill}/references/periodizacao.md`, what: 'cópia na versão irmã' },
      { repo: 'mastra', path: `packages/${g.script}/src/data/periodization.ts`, what: 'RIR/reps/séries do script' },
      { repo: 'mastra', path: `packages/${s.script}/src/data/periodization.ts`, what: 'cópia no script irmão' },
    )
  if (exChange && !periodChange) files.push({ repo: 'agents', path: `skills/${g.skill}/evals/evals.json`, what: 'casos de teste que citam o exercício' })
  const warnings = [
    'A planilha ativa (nxt-lift-iniciante-v3.xlsx) vai ficar diferente: o trabalho anota a divergência ou gera a v4.',
    ...changes.filter((c) => c.kind === 'add' && !c.video).map((c) => `“${(c as { exercise: string }).exercise}” não tem vídeo no catálogo: o card do aluno sai sem o botão de vídeo.`),
    ...changes.filter((c) => c.kind === 'remove').map((c) => `“${(c as { exercise: string }).exercise}” aparece em variações de split: o trabalho escolhe o substituto do mesmo tier e grupo.`),
  ]
  return { summary, files, warnings }
}

// --- planilhas -------------------------------------------------------------------

const kindOf = (name: string): SheetTabKind =>
  /TIER/.test(name) ? (/SUBST/.test(name) ? 'lesoes' : 'tiers') : /PAR[ÂA]METROS/.test(name) ? 'parametros' : /MATRIZ|Semana/.test(name) ? 'split' : /REGI[ÃA]O|TRIAGEM/.test(name) ? 'lesoes' : /M[ÉE]TODOS|OBJETIVOS/.test(name) ? 'metodos' : /PROGRESS/.test(name) ? 'periodizacao' : /VIS[ÃA]O/.test(name) ? 'visao' : null

const data = sheetsData as Record<string, { name: string; rows: string[][] }[]>
const tabs = (file: string) => (data[file] ?? []).map((t) => ({ ...t, kind: kindOf(t.name) }))

const S = (id: string, file: string, version: string, active: boolean, at: string, by: string, n: number, note?: string): SheetSummary => ({ id, file, version, active, uploadedAt: at, uploadedBy: by, tabs: n, note })

const sheetsByProduct: Record<ProductId, SheetSummary[]> = {
  'weight-training': [
    S('ini-v3', 'nxt-lift-iniciante-v3.xlsx', 'v3', true, daysAgo(21), 'coach Rafa', 9, 'Iniciante'),
    S('ini-v2', 'nxt-lift-iniciante-v2-regras-biset.xlsx', 'v2', false, daysAgo(64), 'coach Rafa', 6, 'Iniciante · regras do bi-set'),
    S('ini-v1', 'nxt-lift-iniciante.xlsx', 'v1', false, daysAgo(120), 'coach Rafa', 8, 'Iniciante'),
    S('ini-les', 'nxt-lift-iniciante-lesoes.xlsx', 'v3', true, daysAgo(21), 'coach Rafa', 10, 'Iniciante com lesão'),
    S('int', 'nxt-lift-intermediario.xlsx', 'v1', true, daysAgo(40), 'coach Rafa', 9, 'Intermediário'),
    S('int-les', 'nxt-lift-intermediario-lesoes.xlsx', 'v1', true, daysAgo(40), 'coach Rafa', 10, 'Intermediário com lesão'),
    S('adv', 'nxt-lift-avancado.xlsx', 'v1', true, daysAgo(33), 'coach Rafa', 9, 'Avançado'),
    S('adv-les', 'nxt-lift-avancado-lesoes.xlsx', 'v1', true, daysAgo(33), 'coach Rafa', 10, 'Avançado com lesão'),
    S('warm', 'nxt-lift-warmup.xlsx', 'v1', true, daysAgo(50), 'coach Rafa', 5, 'Aquecimento'),
    S('mob', 'nxt-lift-mobility.xlsx', 'v1', true, daysAgo(18), 'coach Rafa', 6, 'Mobilidade'),
  ],
  'strength-runners': [S('sr', 'nxt-strength-runners.xlsx', 'v2', true, daysAgo(12), 'coach Bia', 7, 'Força para corredores')],
  running: [
    S('run-prod', 'nxt-run-produto.xlsx', 'v1', true, daysAgo(9), 'coach Bia', 9, 'Métodos e templates'),
    S('run-fund', 'nxt-run-fundacao.xlsx', 'v1', true, daysAgo(9), 'coach Bia', 8, 'Anamnese e zonas'),
    S('run-modos', 'nxt-run-modos-dinamica.xlsx', 'v1', true, daysAgo(9), 'coach Bia', 6, 'Modo prova × contínuo'),
    S('run-p1', 'nxt-run-protocols-test-01.xlsx', 'test-01', false, daysAgo(30), 'coach Bia', 4, 'Protocolos de teste'),
    S('run-p2', 'nxt-run-protocols-test-02.xlsx', 'test-02', false, daysAgo(26), 'coach Bia', 4, 'Protocolos de teste'),
  ],
}

const D = (id: string, area: SheetDiff['area'], item: string, sheet: string, implemented: string, where: SheetDiff['where'], accepted?: SheetDiff['accepted']): SheetDiff => ({ id, area, item, sheet, implemented, where, ...(accepted ? { accepted } : {}) })

const diffsByProduct: Record<ProductId, SheetDiff[]> = {
  'weight-training': [
    D('d1', 'Tiers', 'Nome dos tiers', 'T1 / T2 / T3', 'S / A / B', ['skill', 'script', 'validador'], { reason: 'Padronizado em S/A/B em toda a família nxt-lift; equivalência T1=S, T2=A, T3=B.', by: 'Gregio', at: daysAgo(20) }), // real
    D('d2', 'Tiers', 'Reps do tier S (T1)', '6–8', '8 → 10 (piso → teto)', ['skill', 'script']), // real
    D('d3', 'Exercícios', 'Mergulho no Banco BW', 'Mergulho no Banco BW (Dips)', 'Mergulho no Banco BW', ['skill', 'script', 'validador']), // real
    D('d4', 'Exercícios', 'Afundo BW', 'Afundo BW (Lunge)', 'Afundo BW', ['skill', 'script', 'validador']), // real
    D('d5', 'Splits', '3× · Variação 3', 'Full Body Glúteo (Hip Thrust no DIA A)', 'Glúteo e Pernas Priorizados (Elevação Pélvica no DIA A)', ['skill', 'script']),
    D('d6', 'Periodização', 'Tabela semana × tier', 'não existe na v3', 'S1–S6 na skill e no script', ['skill', 'script']), // real
    D('d7', 'Lesões', 'Face Pull no ombro', '2× por semana', 'todo dia com empurrar ou puxar', ['skill']),
  ],
  'strength-runners': [D('s1', 'Exercícios', 'Nordic Curl', 'tier A', 'ausente', ['skill', 'script'])],
  running: [
    D('r1', 'Métodos', 'Force Run', 'P1 para Muscular', 'ausente no script', ['script']),
    D('r2', 'Métodos', 'Cruise Intervals', '4–6 × 1 km', '3–5 × 1 km', ['script']),
    D('r3', 'Métodos', 'Walk-Run', 'P1 só para “Do Zero”', 'P1 também para “Saúde”', ['skill'], { reason: 'Decisão do coach em 10/09: saúde sedentário começa com Walk-Run.', by: 'coach Bia', at: daysAgo(15) }),
  ],
}

export const sheetsMock = (product: ProductId): SheetsReport => ({ product, sheets: sheetsByProduct[product], diffs: diffsByProduct[product] })

export function sheetMock(id: string): Sheet {
  const all = Object.values(sheetsByProduct).flat()
  const s = all.find((x) => x.id === id) ?? all[0]
  const file = data[s.file] ? s.file : s.file.includes('lesoes') ? 'nxt-lift-iniciante-lesoes.xlsx' : s.file.startsWith('nxt-run') ? 'nxt-run-produto.xlsx' : 'nxt-lift-iniciante-v3.xlsx'
  return { ...s, tabsData: tabs(file) }
}

// --- upload: atualizar regras de um produto ---------------------------------------

export const uploadMock = (product: ProductId, file: string): UploadAnalysis => ({
  file,
  generator: product === 'running' ? 'nxt-run' : 'nxt-lift-iniciante',
  vsSheet:
    product === 'running'
      ? [{ area: 'Métodos', item: 'Force Run', before: 'P3 para VO2max', after: 'P2 para VO2max' }]
      : [
          { area: 'Exercícios', item: 'Leg Press Unilateral', before: '—', after: 'novo · tier A · FIXO · Quadríceps' },
          { area: 'Exercícios', item: 'Push-up Déficit BW', before: 'tier B', after: 'removido' },
          { area: 'Tiers', item: 'Reps do tier S (T1)', before: '6–8', after: '8–10' },
          { area: 'Periodização', item: 'Tabela semana × tier', before: 'não existia', after: 'aba nova “⑤ PERIODIZAÇÃO” com S1–S6' },
          { area: 'Periodização', item: 'S4 · séries do tier B', before: '—', after: '5' },
        ],
  vsImplemented:
    product === 'running'
      ? [D('u1', 'Métodos', 'Force Run', 'P2 para VO2max', 'P3 (skill) · ausente (script)', ['skill', 'script'])]
      : [
          D('u1', 'Exercícios', 'Leg Press Unilateral', 'tier A · FIXO', 'ausente', ['skill', 'script', 'validador']),
          D('u2', 'Exercícios', 'Push-up Déficit BW', 'removido', 'tier B (skill e script)', ['skill', 'script']),
          D('u3', 'Periodização', 'S3 · RIR do tier S', '3', '2 no script', ['script']),
          D('u4', 'Periodização', 'S4 · séries do tier B', '5', '4 no script', ['script']),
        ],
  files: [
    { repo: 'agents', path: 'specs/nxt-lift-iniciante-v4.xlsx', what: 'planilha nova vira a ativa (v3 fica histórica)' },
    ...changeSetMock('nxt-lift-iniciante', [
      { kind: 'add', exercise: 'Leg Press Unilateral', tier: 'A', group: 'Quadríceps', video: null },
      { kind: 'period', week: 4, field: 'sets', tier: 'B', from: '4', to: '5' },
    ]).files,
  ],
})

// --- produto novo a partir de planilha --------------------------------------------

export const recognizeMock = (file: string): Recognition => ({
  file,
  tabs: [
    { name: '① VISÃO GERAL', kind: 'visao', summary: 'texto livre — vira a descrição do produto' },
    { name: '② TIER LIST', kind: 'tiers', summary: '3 tiers · 48 exercícios em 8 grupos' },
    { name: '③ PARÂMETROS + TEMPO', kind: 'parametros', summary: 'séries, reps, RIR e descanso por tier' },
    { name: '④ MATRIZ DE SPLIT', kind: 'split', summary: '2×, 3× e 4× por semana' },
    { name: '⑤ PERIODIZAÇÃO', kind: 'periodizacao', summary: '4 semanas · S4 deload' },
    { name: '⑥ ANAMNESE', kind: 'anamnese', summary: '5 perguntas com opções' },
    { name: '⑦ KETTLEBELL — PROGRESSÕES', kind: null, summary: 'não reconhecida' },
    { name: 'Rascunho', kind: null, summary: 'não reconhecida' },
  ],
  tiers: ['S · composto âncora', 'A · semi-composto', 'B · isolamento'],
  exercises: 48,
  splits: [
    { freq: 2, variations: 3 },
    { freq: 3, variations: 5 },
    { freq: 4, variations: 2 },
  ],
  periodization: { weeks: 4, deload: 4 },
  questions: [
    { title: 'Experiência com kettlebell', options: ['nunca usei', 'menos de 6 meses', 'mais de 6 meses'] },
    { title: 'Kettlebells disponíveis', options: ['8 kg', '12 kg', '16 kg', '20 kg', '24 kg'] },
    { title: 'Dias por semana', options: ['2', '3', '4'] },
    { title: 'Tempo por sessão', options: ['20 min', '30 min', '45 min'] },
    { title: 'Lesão ativa', options: ['nenhuma', 'ombro', 'lombar', 'joelho'] },
  ],
  unrecognized: ['⑦ KETTLEBELL — PROGRESSÕES', 'Rascunho'],
  suggested: { name: 'Kettlebell em Casa', slug: 'kettlebell-home', modality: 'Musculação em casa', family: 'nxt-lift (tiers + periodização)' },
})

export const newProductMock = (slug: string): NewProductPlan => ({
  workId: 'w-018',
  kind: 'novo-produto',
  repos: [
    { repo: 'agents', what: `skill nova skills/nxt-${slug}/ (SKILL.md + references a partir da planilha) e a planilha em specs/` },
    { repo: 'mastra', what: `script packages/nxt-${slug}-script/ e o workflow generate-microcycle-${slug}-free` },
    { repo: 'app', what: `anamnese, preferências e resumo do plano em /plan/${slug} + workflow do n8n` },
  ],
  steps: [
    'Copiar a família base (nxt-lift) e trocar tier-list, parâmetros, splits e periodização pelos da planilha',
    'Criar as 5 perguntas da anamnese no app e conferir o pareamento (anamnese × preferências × Mastra)',
    'Gerar o script determinístico e o validador a partir da skill',
    'Ligar o workflow no Mastra e o agendamento no n8n',
    'Rodar os cenários no Lab (ciclo completo S1…S4) e trazer para sua validação',
  ],
  files: [
    { repo: 'agents', path: `skills/nxt-${slug}/SKILL.md`, what: 'nova' },
    { repo: 'agents', path: `skills/nxt-${slug}/references/tier-list.md`, what: 'nova · 48 exercícios' },
    { repo: 'agents', path: `skills/nxt-${slug}/references/periodizacao.md`, what: 'nova · 4 semanas' },
    { repo: 'agents', path: `specs/nxt-${slug}-v1.xlsx`, what: 'planilha de origem' },
    { repo: 'mastra', path: `packages/nxt-${slug}-script/src/data/*.ts`, what: 'novo' },
    { repo: 'mastra', path: `apps/nxt-agents/src/mastra/workflows/generate-microcycle-${slug}-free.ts`, what: 'novo' },
    { repo: 'app', path: `apps/white-label/src/features/${slug}/anamnese.ts`, what: 'novo' },
    { repo: 'app', path: `apps/n8n-workflows/workflows/nxt-app-${slug}-04-microcycle-generate.json`, what: 'novo' },
  ],
})

