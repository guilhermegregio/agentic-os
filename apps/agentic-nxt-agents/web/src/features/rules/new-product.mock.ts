// Mock do produto novo (protótipo; a T07 refaz com anexos).
import type { NewProductPlan, Recognition } from './types'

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

