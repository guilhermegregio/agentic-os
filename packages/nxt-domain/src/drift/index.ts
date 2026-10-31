// Checagens técnicas de drift entre os 3 repos NXT. Só leitura: fs, parse estático e a
// extração por `tsx` (que importa módulos puros com cwd no repo).
import { snapshot } from '../extract.js'
import type { Roots } from '../registry.js'
import type { DriftCheck, DriftCheckId } from '../types.js'
import { skillBundle, skillVsScript, verifyPaths } from './files.js'
import { outputSchema } from './schema.js'
import { allQuestions, anamneseVocab, preferencesVocab } from './vocab.js'
import { rulesReader, type RulesReaderOptions } from '../rules/resolve.js'
import { CYCLE_WEEKS_TITLE, RULES_PARITY_TITLE, cycleWeeksCheck, rulesParityCheck } from './rules.js'

export { graderPaths } from './files.js'
export { tsTypeFields } from './schema.js'
export { cycleWeeks, parityLines, type CycleWeeksInput } from './rules.js'

export const DRIFT_CHECK_IDS: DriftCheckId[] = ['anamnese-vocab', 'preferences-vocab', 'skill-bundle', 'skill-vs-script', 'output-schema', 'verify-paths', 'rules-parity', 'cycle-weeks']

const TITLES: Record<DriftCheckId, string> = {
  'anamnese-vocab': 'Anamnese do app × validação do Mastra',
  'preferences-vocab': 'Preferências do plano usam as mesmas opções da anamnese',
  'skill-bundle': 'Skill empacotada (dist/*.skill) = cópia no nxtapp-vps',
  'skill-vs-script': 'Skill × script: grader da skill e verify do script',
  'output-schema': 'Formato de saída × cards do app',
  'verify-paths': 'Verificação automática dos scripts roda',
  'rules-parity': RULES_PARITY_TITLE,
  'cycle-weeks': CYCLE_WEEKS_TITLE,
}

/**
 * Roda as 8 checagens; a que quebra vira uma checagem vermelha com o erro, sem derrubar
 * as outras. `rules` = opções do leitor de regras (vault-nxt do validador).
 */
export async function runDriftChecks(roots: Roots, rules: RulesReaderOptions = {}): Promise<DriftCheck[]> {
  const checkedAt = new Date().toISOString()
  const failed = (id: DriftCheckId, e: unknown): DriftCheck => ({
    id,
    title: TITLES[id],
    ok: false,
    summary: `checagem falhou: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`,
    details: e instanceof Error && e.message.includes('\n') ? e.message.split('\n').slice(1) : [],
    checkedAt,
  })
  const snap = snapshot(roots)
  const qs = snap.then((s) => allQuestions(roots, s))
  const reader = rulesReader(roots, rules)
  const jobs: [DriftCheckId, () => Promise<Omit<DriftCheck, 'checkedAt'>>][] = [
    ['anamnese-vocab', async () => anamneseVocab(await qs, await snap)],
    ['preferences-vocab', async () => preferencesVocab(await qs)],
    ['skill-bundle', () => skillBundle(roots)],
    ['skill-vs-script', () => skillVsScript(roots)],
    ['output-schema', async () => outputSchema(roots, await snap)],
    ['verify-paths', () => verifyPaths(roots)],
    ['rules-parity', () => rulesParityCheck(reader)],
    ['cycle-weeks', () => cycleWeeksCheck(roots, reader)],
  ]
  return Promise.all(jobs.map(([id, fn]) => fn().then((c) => ({ ...c, checkedAt }), (e) => failed(id, e))))
}
