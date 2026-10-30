// Checagens técnicas de drift entre os 3 repos NXT. Só leitura: fs, parse estático e a
// extração por `tsx` (que importa módulos puros com cwd no repo).
import { snapshot } from '../extract.js'
import type { Roots } from '../registry.js'
import type { DriftCheck, DriftCheckId } from '../types.js'
import { skillBundle, skillVsScript, verifyPaths } from './files.js'
import { outputSchema } from './schema.js'
import { allQuestions, anamneseVocab, preferencesVocab } from './vocab.js'

export { graderPaths } from './files.js'
export { tsTypeFields } from './schema.js'

export const DRIFT_CHECK_IDS: DriftCheckId[] = ['anamnese-vocab', 'preferences-vocab', 'skill-bundle', 'skill-vs-script', 'output-schema', 'verify-paths']

const TITLES: Record<DriftCheckId, string> = {
  'anamnese-vocab': 'Anamnese do app × validação do Mastra',
  'preferences-vocab': 'Preferências do plano usam as mesmas opções da anamnese',
  'skill-bundle': 'Skill empacotada (dist/*.skill) = cópia no nxtapp-vps',
  'skill-vs-script': 'Skill × script: grader da skill e verify do script',
  'output-schema': 'Formato de saída × cards do app',
  'verify-paths': 'Verificação automática dos scripts roda',
}

/** Roda as 6 checagens; a que quebra vira uma checagem vermelha com o erro, sem derrubar as outras. */
export async function runDriftChecks(roots: Roots): Promise<DriftCheck[]> {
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
  const jobs: [DriftCheckId, () => Promise<Omit<DriftCheck, 'checkedAt'>>][] = [
    ['anamnese-vocab', async () => anamneseVocab(await qs, await snap)],
    ['preferences-vocab', async () => preferencesVocab(await qs)],
    ['skill-bundle', () => skillBundle(roots)],
    ['skill-vs-script', () => skillVsScript(roots)],
    ['output-schema', async () => outputSchema(roots, await snap)],
    ['verify-paths', () => verifyPaths(roots)],
  ]
  return Promise.all(jobs.map(([id, fn]) => fn().then((c) => ({ ...c, checkedAt }), (e) => failed(id, e))))
}
