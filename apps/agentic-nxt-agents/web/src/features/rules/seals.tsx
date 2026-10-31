// Selos de onde uma regra está: colunas na tabela (desktop) ou fileira com rótulo (celular).
import { Seal } from '~/components/ui'
import { cx } from '~/lib/format'
import { RULE_SOURCES, type RuleSource, type Seals } from './types'

export const hasDiff = (s: Seals) => Object.values(s).some((v) => v && (v.state === 'diff' || v.state === 'missing'))
/** Fundo da linha: vermelho se alguma cópia é diferente, amarelo se só falta. */
export const rowTone = (s: Seals) => (Object.values(s).some((v) => v?.state === 'diff') ? 'bg-bad/5' : hasDiff(s) ? 'bg-warn/5' : undefined)
export const countDiff = (rows: { seals: Seals }[]) => rows.filter((r) => hasDiff(r.seals)).length

const short: Record<RuleSource, string> = { planilha: 'planilha', skill: 'skill', script: 'script', lesao: 'lesão', video: 'vídeo', validador: 'validador', n8n: 'n8n' }

export function SealHead({ sources, className }: { sources: RuleSource[]; className?: string }) {
  return (
    <>
      {RULE_SOURCES.filter((s) => sources.includes(s.id)).map((s) => (
        <th key={s.id} title={s.hint} className={cx('w-[62px] px-0.5 py-2 text-center font-medium', className)}>
          {s.label}
        </th>
      ))}
    </>
  )
}

export function SealCells({ sources, seals }: { sources: RuleSource[]; seals: Seals }) {
  return (
    <>
      {RULE_SOURCES.filter((s) => sources.includes(s.id)).map((s) => (
        <td key={s.id} className="px-0.5 py-2 text-center align-middle">
          <Seal seal={seals[s.id]} title={s.label} />
        </td>
      ))}
    </>
  )
}

/** Fileira de selos com rótulo (celular e listas fora de tabela). Esconde os que não se aplicam. */
export function SealRow({ sources, seals, className }: { sources: RuleSource[]; seals: Seals; className?: string }) {
  return (
    <div className={cx('flex flex-wrap gap-1', className)}>
      {RULE_SOURCES.filter((s) => sources.includes(s.id) && seals[s.id] && seals[s.id]!.state !== 'n/a').map((s) => (
        <Seal key={s.id} seal={seals[s.id]} label={short[s.id]} />
      ))}
    </div>
  )
}

/** Texto das cópias que divergem (para mostrar embaixo do item). */
export function DiffNotes({ seals }: { seals: Seals }) {
  const items = RULE_SOURCES.filter((s) => seals[s.id] && (seals[s.id]!.state === 'diff' || seals[s.id]!.state === 'missing') && seals[s.id]!.text)
  if (!items.length) return null
  return (
    <ul className="mt-1 space-y-0.5 text-[13px]">
      {items.map((s) => (
        <li key={s.id} className={seals[s.id]!.state === 'diff' ? 'text-bad' : 'text-warn'}>
          <span className="font-medium">{short[s.id]}: </span>
          {seals[s.id]!.text}
        </li>
      ))}
    </ul>
  )
}
