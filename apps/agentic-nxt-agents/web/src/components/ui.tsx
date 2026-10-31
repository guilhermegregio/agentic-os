// Primitivos visuais deste app (o shell do operador). Os cards do treino NÃO vêm
// daqui: vêm do @nxt/workouts-core real, só na tela Run.
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cx } from '~/lib/format'

export function Card({ title, actions, children, className, pad = true }: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  pad?: boolean
}) {
  return (
    <section className={cx('rounded-lg border border-border bg-card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5">
          <h2 className="text-[15px] font-semibold tracking-wide text-foreground">{title}</h2>
          {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'p-4' : undefined}>{children}</div>
    </section>
  )
}

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'accent'

const tones: Record<Tone, string> = {
  ok: 'bg-ok/15 text-ok border-ok/30',
  warn: 'bg-warn/15 text-warn border-warn/30',
  bad: 'bg-bad/15 text-bad border-bad/30',
  info: 'bg-info/15 text-info border-info/30',
  muted: 'bg-muted text-muted-foreground border-border',
  accent: 'bg-accent/15 text-accent border-accent/30',
}

export function Badge({ tone = 'muted', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[13px] font-medium leading-none', tones[tone], className)}>
      {children}
    </span>
  )
}

export function Dot({ tone = 'muted', pulse }: { tone?: Tone; pulse?: boolean }) {
  const bg = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', info: 'bg-info', muted: 'bg-muted-foreground', accent: 'bg-accent' }[tone]
  return (
    <span className="relative inline-flex size-2">
      {pulse && <span className={cx('absolute inline-flex size-full animate-ping rounded-full opacity-60', bg)} />}
      <span className={cx('relative inline-flex size-2 rounded-full', bg)} />
    </span>
  )
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md' }

export function Btn({ variant = 'outline', size = 'md', className, ...rest }: BtnProps) {
  const v = {
    primary: 'bg-primary text-primary-foreground hover:opacity-90 border-transparent',
    outline: 'border-border bg-secondary text-foreground hover:bg-muted',
    ghost: 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted',
    danger: 'border-bad/40 bg-bad/10 text-bad hover:bg-bad/20',
  }[variant]
  const s = size === 'sm' ? 'h-7 px-2.5 text-[13px]' : 'h-9 px-3.5 text-[15px]'
  return (
    <button
      type="button"
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50', v, s, className)}
      {...rest}
    />
  )
}

export function Tabs<T extends string>({ value, onChange, items, className }: {
  value: T
  onChange: (v: T) => void
  items: { value: T; label: ReactNode }[]
  className?: string
}) {
  return (
    <div className={cx('inline-flex max-w-full gap-1 overflow-x-auto rounded-md border border-border bg-secondary p-0.5', className)}>
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          onClick={() => onChange(it.value)}
          className={cx(
            'shrink-0 whitespace-nowrap rounded px-2.5 py-1 text-[13px] font-medium transition-colors',
            it.value === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-[24px] font-bold text-foreground md:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cx('rounded bg-muted px-1 py-0.5 font-mono text-[13px] text-foreground', className)}>{children}</code>
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[13px] text-muted-foreground">{hint}</span>}
    </label>
  )
}

export const inputCls =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-[15px] text-foreground outline-none focus:border-ring'

export function Chips<T extends string | number>({ value, options, onToggle, multi }: {
  value: T | T[]
  options: { value: T; label: string }[]
  onToggle: (v: T) => void
  multi?: boolean
}) {
  const on = (v: T) => (multi ? (value as T[]).includes(v) : value === v)
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          onClick={() => onToggle(o.value)}
          className={cx(
            'rounded-md border px-2 py-1 text-[13px] transition-colors',
            on(o.value) ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Stars({ value, onChange, size = 'md' }: { value: number; onChange?: (v: number) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange?.(n === value ? 0 : n)}
          className={cx(size === 'sm' ? 'text-[15px]' : 'text-xl', 'leading-none', n <= value ? 'text-accent' : 'text-muted-foreground/40 hover:text-muted-foreground')}
          aria-label={`nota ${n}`}
        >
          ★
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-md border border-dashed border-border p-6 text-center text-[15px] text-muted-foreground">{children}</div>
}

export function Loading() {
  return <div className="p-6 text-[15px] text-muted-foreground">carregando…</div>
}

/** Passos de um trabalho. `current` é 1-based; passos antes dele estão concluídos. */
export function Stepper({ steps, current, compact }: { steps: readonly string[]; current: number; compact?: boolean }) {
  return (
    <ol className={cx('flex w-full items-center', compact ? 'gap-1' : 'gap-2')}>
      {steps.map((label, i) => {
        const n = i + 1
        const done = n < current || (n === current && n === steps.length)
        const now = n === current && !done
        const ship = label.startsWith('Pronto')
        return (
          <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
            {compact ? (
              <span
                title={label}
                className={cx('h-1.5 flex-1 rounded-full', done ? 'bg-ok' : now ? (ship ? 'bg-accent' : 'bg-primary') : 'bg-muted')}
              />
            ) : (
              <>
                <span
                  className={cx(
                    'flex size-7 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold',
                    done ? 'border-ok bg-ok/20 text-ok' : now ? (ship ? 'border-accent bg-accent text-accent-foreground' : 'border-primary bg-primary text-primary-foreground') : 'border-border text-muted-foreground',
                  )}
                >
                  {done ? '✓' : n}
                </span>
                <span className={cx('truncate text-[13px]', now ? 'font-semibold text-foreground' : done ? 'text-foreground/80' : 'text-muted-foreground')}>{label}</span>
                {n < steps.length && <span className={cx('h-px min-w-3 flex-1', done ? 'bg-ok/60' : 'bg-border')} />}
              </>
            )}
          </li>
        )
      })}
    </ol>
  )
}

// --- Vocabulário de pareamento -------------------------------------------------
// O mesmo da tabela "Perguntas da anamnese": verde = bate, vermelho = diferente,
// amarelo = falta. Usado também nos selos de onde uma regra está (Regras).
// Símbolo único: ausente e "não se aplica" são sempre `—`; a diferença fica na cor e no
// texto (`sealLabel`), nunca em outro símbolo.

export type PairState = 'ok' | 'diff' | 'missing' | 'free' | 'n/a'

export const pairCls: Record<PairState, string> = {
  ok: 'border-ok/30 bg-ok/10 text-ok',
  diff: 'border-bad/40 bg-bad/15 text-bad',
  missing: 'border-warn/30 bg-warn/10 text-warn',
  free: 'border-info/30 bg-info/10 text-info',
  'n/a': 'border-border text-muted-foreground',
}
export const pairIcon: Record<PairState, string> = { ok: '✓', diff: '✕', missing: '—', free: '~', 'n/a': '—' }

/** Estados de um selo de regra: ✓ igual / ✕ diferente / — ausente (e "não se aplica"). */
export type SealState = 'ok' | 'diff' | 'missing' | 'n/a'
export const sealIcon: Record<SealState, string> = { ok: '✓', diff: '✕', missing: '—', 'n/a': '—' }
export const sealLabel: Record<SealState, string> = { ok: 'igual', diff: 'diferente', missing: 'ausente', 'n/a': 'não se aplica' }

export type SealValue = { state: SealState; text?: string; ref?: string }

/** Um selo: ícone na cor do pareamento; `label` curto (ex.: "skill") quando fora de tabela. */
export function Seal({ seal, label, title }: { seal?: SealValue; label?: string; title?: string }) {
  const st = seal?.state ?? 'n/a'
  const tip = [title ?? label, sealLabel[st], seal?.text, seal?.ref].filter(Boolean).join(' · ')
  if (st === 'n/a')
    return label ? <span title={tip} className="inline-flex h-6 items-center rounded border border-dashed border-border/60 px-1.5 text-xs text-muted-foreground/50">— {label}</span> : <span title={tip} aria-label={sealLabel[st]} className="text-muted-foreground/40">—</span>
  return (
    <span title={tip} className={cx('inline-flex h-6 min-w-6 items-center justify-center gap-1 rounded border px-1.5 font-mono text-[13px] font-bold leading-none', pairCls[st])}>
      {sealIcon[st]}
      {label && <span className="font-sans text-xs font-medium">{label}</span>}
    </span>
  )
}

/** Legenda dos selos (rodapé das tabelas). */
export function SealLegend() {
  return (
    <div className="flex flex-wrap gap-4 text-[13px] text-muted-foreground">
      {(['ok', 'diff', 'missing'] as const).map((s) => (
        <span key={s} className="inline-flex items-center gap-1">
          <span className={cx('rounded border px-1 font-mono', pairCls[s])}>{sealIcon[s]}</span> {sealLabel[s]}
        </span>
      ))}
      <span className="inline-flex items-center gap-1">
        <span className="text-muted-foreground/40">—</span> não se aplica a esta regra
      </span>
    </div>
  )
}

/** Área de arrastar arquivo. `onFile` recebe o File; `sample` oferece um arquivo de exemplo (mock). */
export function DropZone({ accept, hint, onFile, sample }: { accept: string; hint?: ReactNode; onFile: (f: { name: string; size: number }) => void; sample?: { name: string; size: number } }) {
  const [over, setOver] = useState(false)
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        const f = e.dataTransfer.files[0]
        if (f) onFile({ name: f.name, size: f.size })
      }}
      className={cx('flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center', over ? 'border-primary bg-primary/10' : 'border-border')}
    >
      <div className="text-3xl">📄</div>
      <div className="text-[15px] font-medium">Arraste a planilha aqui</div>
      {hint && <div className="max-w-md text-[13px] text-muted-foreground">{hint}</div>}
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center rounded-md border border-border bg-secondary px-3.5 text-[15px] font-medium hover:bg-muted">
          escolher arquivo
          <input
            type="file"
            accept={accept}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile({ name: f.name, size: f.size })
            }}
          />
        </label>
        {sample && (
          <Btn variant="ghost" onClick={() => onFile(sample)}>
            usar exemplo ({sample.name})
          </Btn>
        )}
      </div>
    </div>
  )
}
