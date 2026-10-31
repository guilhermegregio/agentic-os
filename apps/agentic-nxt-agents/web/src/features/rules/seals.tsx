// Selos de onde uma regra está: colunas na tabela (desktop) ou fileira com rótulo (celular).
// Selo ausente na regra = a cópia não se aplica (—, em cinza); `missing` = falta (—, em amarelo).
import { Seal } from '~/components/ui'
import { cx } from '~/lib/format'
import { COPIES, type CopyId, type Seals } from './types'

/** Alguma cópia diferente (✕) ou ausente (—). */
export const hasDiff = (s: Seals) => Object.values(s).some((v) => v && (v.state === 'diff' || v.state === 'missing'))
/** Fundo da linha: vermelho se alguma cópia é diferente, amarelo se só falta. */
export const rowTone = (s: Seals) => (Object.values(s).some((v) => v?.state === 'diff') ? 'bg-bad/5' : hasDiff(s) ? 'bg-warn/5' : undefined)
export const countDiff = (rows: { seals: Seals }[]) => rows.filter((r) => hasDiff(r.seals)).length

const cols = (copies: CopyId[]) => COPIES.filter((c) => copies.includes(c.id))

export function SealHead({ copies, className }: { copies: CopyId[]; className?: string }) {
  return (
    <>
      {cols(copies).map((s) => (
        <th key={s.id} title={s.hint} className={cx('w-[62px] px-0.5 py-2 text-center font-medium', className)}>
          {s.label}
        </th>
      ))}
    </>
  )
}

export function SealCells({ copies, seals }: { copies: CopyId[]; seals: Seals }) {
  return (
    <>
      {cols(copies).map((s) => (
        <td key={s.id} className="px-0.5 py-2 text-center align-middle">
          <Seal seal={seals[s.id]} title={s.label} />
        </td>
      ))}
    </>
  )
}

/** Fileira de selos com rótulo (celular e listas fora de tabela). Só os que se aplicam. */
export function SealRow({ copies, seals, className }: { copies: CopyId[]; seals: Seals; className?: string }) {
  return (
    <div className={cx('flex flex-wrap gap-1', className)}>
      {cols(copies)
        .filter((s) => seals[s.id])
        .map((s) => (
          <Seal key={s.id} seal={seals[s.id]} label={s.short} />
        ))}
    </div>
  )
}

/** Texto das cópias que divergem (embaixo do item). */
export function DiffNotes({ seals }: { seals: Seals }) {
  const items = COPIES.filter((s) => seals[s.id] && seals[s.id]!.state !== 'ok' && seals[s.id]!.text)
  if (!items.length) return null
  return (
    <ul className="mt-1 space-y-0.5 text-[13px]">
      {items.map((s) => (
        <li key={s.id} className={seals[s.id]!.state === 'diff' ? 'text-bad' : 'text-warn'}>
          <span className="font-medium">{s.short}: </span>
          {seals[s.id]!.text}
        </li>
      ))}
    </ul>
  )
}
