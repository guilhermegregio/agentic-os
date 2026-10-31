// Mock do rascunho de produto novo: o "assistente" responde na hora com o reconhecido por
// anexo, as regras propostas e as lacunas (o real vem do operador, pelo servidor).
import { minutesAgo } from '~/mock/clock'
import type { DraftInfo } from './api'
import type { DraftView, ProductRulesDraft } from './types'

const RULES: ProductRulesDraft = {
  tiers: [
    { tier: 'S', label: 'composto âncora', reps: '6-8', rest: '2 min' },
    { tier: 'A', label: 'semi-composto', reps: '8-10', rest: '90 s' },
    { tier: 'B', label: 'isolamento', reps: '12-15' },
  ],
  exercises: [
    { name: 'Goblet Squat', tier: 'S', group: 'Quadríceps', equipment: 'kettlebell' },
    { name: 'Swing', tier: 'S', group: 'Posterior', equipment: 'kettlebell' },
    { name: 'Clean and Press', tier: 'A', group: 'Ombro', equipment: 'kettlebell' },
    { name: 'Remada Unilateral', tier: 'A', group: 'Costas', equipment: 'kettlebell' },
    { name: 'Halo', tier: 'B', group: 'Ombro', equipment: 'kettlebell' },
  ],
  splits: [
    { freq: 2, name: 'Full body A/B', days: [{ label: 'A', exercises: ['Goblet Squat', 'Clean and Press', 'Halo'] }, { label: 'B', exercises: ['Swing', 'Remada Unilateral'] }] },
    { freq: 3, name: 'Full body A/B/C', days: [{ label: 'A', exercises: ['Goblet Squat', 'Halo'] }, { label: 'B', exercises: ['Swing', 'Clean and Press'] }, { label: 'C', exercises: ['Remada Unilateral'] }] },
  ],
  phases: [
    { id: 'base', name: 'Base', deload: false },
    { id: 'carga', name: 'Carga', deload: false },
    { id: 'deload', name: 'Deload', deload: true },
  ],
  periodization: [
    { week: 1, phaseId: 'base', byTier: { S: { sets: '3', reps: '8', rir: '3' }, A: { sets: '3', reps: '10' }, B: { sets: '2', reps: '15' } } },
    { week: 2, phaseId: 'base', byTier: { S: { sets: '4', reps: '8', rir: '2' }, A: { sets: '3', reps: '10' }, B: { sets: '3', reps: '12' } } },
    { week: 3, phaseId: 'carga', byTier: { S: { sets: '4', reps: '6', rir: '1' }, A: { sets: '4', reps: '8' }, B: { sets: '3', reps: '12' } } },
    { week: 4, phaseId: 'deload', byTier: { S: { sets: '2', reps: '8' }, A: { sets: '2', reps: '10' }, B: { sets: '2', reps: '12' } } },
  ],
  constraints: { weeks: { kind: 'fixed', n: 4 }, daysPerWeek: [2, 3] },
}

type State = { view: DraftView }
const drafts = new Map<string, State>()
let n = 22

const seed = (id: string, input: { text: string } & DraftInfo, names: string[]): DraftView => ({
  id,
  state: 'proposed',
  ...input,
  attachments: names.map((name, i) => ({ n: i + 1, name, size: 48_000 + i * 900_000, kind: /\.pdf$/i.test(name) ? 'pdf' : /\.(png|jpe?g|webp|gif)$/i.test(name) ? 'image' : /\.csv$/i.test(name) ? 'csv' : /\.(md|txt)$/i.test(name) ? 'text' : 'xlsx', warnings: [] })),
  recognized: names.map((name) =>
    /\.pdf$/i.test(name)
      ? { name, recognized: ['método: 3 tiers por complexidade', 'deload na última semana do ciclo'], unrecognized: ['tabela de cargas por peso do kettlebell (PDF sem tabela legível)'] }
      : { name, recognized: ['aba ② TIER LIST: 3 tiers, 5 exercícios', 'aba ④ MATRIZ DE SPLIT: 2× e 3× por semana', 'aba ⑤ PERIODIZAÇÃO: 4 semanas, S4 deload'], unrecognized: ['aba ⑦ PROGRESSÕES (texto livre)', 'aba Rascunho'] },
  ),
  rules: RULES,
  gaps: [
    { field: 'constraints.durations', question: 'Quanto tempo dura cada sessão (ex.: 20, 30 ou 45 min)?' },
    { field: 'tiers.B.rest', question: 'Qual o descanso do tier B? Não está no pedido nem nos anexos.' },
    { field: 'periodization.4.rir', question: 'O deload (S4) tem RIR? A planilha deixa em branco.' },
  ],
  messages: [
    { id: 'm1', role: 'operator', at: minutesAgo(1), text: names.length ? `Li ${names.length} anexo(s). Montei as regras com 3 tiers, 5 exercícios, 2 splits e 4 semanas (S4 deload). Ficaram 3 lacunas — respondi com — e a pergunta.` : 'Montei as regras só a partir do texto. O que o texto não diz ficou como lacuna, com a pergunta.' },
    ...(!input.slug ? [{ id: 'm2', role: 'operator' as const, at: minutesAgo(1), text: 'Para abrir o trabalho preciso do nome, do slug (endereço no app), da modalidade e da família base. Pode preencher ao lado?' }] : []),
  ],
  session: 'idle',
})

export const draftMock = {
  create(input: { text: string } & DraftInfo, names: string[]) {
    const id = `w-0${n++}`
    drafts.set(id, { view: seed(id, input, names) })
    return { draftId: id }
  },
  get(id: string): DraftView {
    const d = drafts.get(id) ?? { view: seed(id, { text: 'Produto de kettlebell para treinar em casa, 2 ou 3 vezes por semana.', name: 'Kettlebell em Casa' }, ['nxt-kettlebell-home-v1.xlsx', 'metodo-do-coach.pdf']) }
    drafts.set(id, d)
    if (d.view.state === 'revising') d.view = { ...d.view, state: 'proposed', messages: [...d.view.messages, { id: `m${d.view.messages.length + 1}`, role: 'operator', at: new Date().toISOString(), text: 'Corrigi e mandei de novo.' }] }
    return d.view
  },
  revise(id: string, text: string): DraftView {
    const d = drafts.get(id) ?? { view: this.get(id) }
    d.view = { ...d.view, state: 'revising', messages: [...d.view.messages, { id: `u${d.view.messages.length + 1}`, role: 'user', at: new Date().toISOString(), text }] }
    drafts.set(id, d)
    return d.view
  },
  accept(_id: string) {
    return { workId: 'w-021' }
  },
}
