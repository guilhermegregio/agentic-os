// Produto → aba "Planilhas": as planilhas do coach (versão ativa marcada), o visualizador
// das abas, a visão "Planilha × implementado" e o upload de uma planilha nova.
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useAsk } from '~/components/Assistant'
import { Badge, Btn, Card, DropZone, Empty, Field, inputCls, Loading, Mono, Tabs } from '~/components/ui'
import { ago, cx } from '~/lib/format'
import { REPOS, type ProductId } from '~/lib/types'
import { useApi } from '~/lib/use-api'
import { acceptDiff, alignDiffs, getSheet, getSheets, openSheetWork, uploadSheet } from './api'
import { RULE_SOURCES, type SheetDiff, type SheetSummary, type SheetTabKind, type UploadAnalysis } from './types'

type View = 'lista' | 'divergencias' | 'upload'

const kindLabel: Record<NonNullable<SheetTabKind>, string> = {
  tiers: 'tiers',
  parametros: 'parâmetros',
  split: 'splits',
  periodizacao: 'periodização',
  anamnese: 'anamnese',
  lesoes: 'lesões',
  metodos: 'métodos',
  visao: 'texto',
}

export function SheetsView({ product }: { product: ProductId }) {
  const [params, setParams] = useSearchParams()
  const view = (params.get('view') as View) ?? 'lista'
  const { data, reload } = useApi(() => getSheets(product), [product])
  if (!data) return <Loading />
  const open = data.diffs.filter((d) => !d.accepted)
  const set = (v: View) => setParams((p) => (p.set('view', v), p.delete('sheet'), p))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs<View>
          value={view}
          onChange={set}
          items={[
            { value: 'lista', label: `Planilhas (${data.sheets.length})` },
            { value: 'divergencias', label: `Planilha × implementado${open.length ? ` (${open.length} ✕)` : ''}` },
            { value: 'upload', label: '⇪ Atualizar regras deste produto' },
          ]}
        />
        <span className="text-[13px] text-muted-foreground">a planilha é do coach; o implementado é skill + script + validador</span>
      </div>
      {view === 'lista' && <SheetList sheets={data.sheets} />}
      {view === 'divergencias' && <DiffsView product={product} diffs={data.diffs} onChanged={reload} />}
      {view === 'upload' && <UploadView product={product} />}
    </div>
  )
}

// --- lista + visualizador -------------------------------------------------------------

function SheetList({ sheets }: { sheets: SheetSummary[] }) {
  const [params, setParams] = useSearchParams()
  const sel = params.get('sheet') ?? sheets.find((s) => s.active)?.id ?? sheets[0]?.id
  const groups = [...new Set(sheets.map((s) => s.note ?? ''))]
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
      <Card pad={false} title="Planilhas do produto">
        {groups.map((g) => (
          <div key={g} className="border-b border-border/60 last:border-0">
            <div className="px-4 pt-2.5 pb-1 text-[13px] font-semibold uppercase tracking-wider text-muted-foreground">{g}</div>
            {sheets
              .filter((s) => (s.note ?? '') === g)
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setParams((p) => (p.set('sheet', s.id), p))}
                  className={cx('flex w-full items-center gap-2 px-4 py-2 text-left hover:bg-muted/30', sel === s.id && 'bg-primary/10')}
                >
                  <span className="text-lg">📗</span>
                  <span className="min-w-0 flex-1">
                    <span className={cx('block truncate text-[15px]', !s.active && 'text-muted-foreground')}>{s.file}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {s.tabs} abas · {s.uploadedBy} · {ago(s.uploadedAt)}
                    </span>
                  </span>
                  {s.active ? <Badge tone="ok">● {s.version} ativa</Badge> : <Badge>{s.version} histórica</Badge>}
                </button>
              ))}
          </div>
        ))}
      </Card>
      {sel ? <SheetViewer id={sel} /> : <Empty>nenhuma planilha</Empty>}
    </div>
  )
}

function SheetViewer({ id }: { id: string }) {
  const { data: s } = useApi(() => getSheet(id), [id])
  const [tab, setTab] = useState(0)
  if (!s) return <Loading />
  const t = s.tabsData[Math.min(tab, s.tabsData.length - 1)]
  const width = Math.max(1, ...(t?.rows.map((r) => r.length) ?? [1]))
  // linha de cabeçalho = primeira com 4+ células preenchidas
  const head = t?.rows.findIndex((r) => r.filter(Boolean).length >= 4) ?? -1
  return (
    <Card
      pad={false}
      className="min-w-0"
      title={
        <span className="flex flex-wrap items-center gap-2">
          {s.file}
          {s.active ? <Badge tone="ok">● ativa</Badge> : <Badge>histórica — só consulta</Badge>}
        </span>
      }
      actions={<span className="hidden text-[13px] text-muted-foreground sm:inline">subida por {s.uploadedBy} · {ago(s.uploadedAt)}</span>}
    >
      <div className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2">
        {s.tabsData.map((x, i) => (
          <button
            key={x.name}
            type="button"
            onClick={() => setTab(i)}
            className={cx('shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[13px]', i === tab ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground hover:text-foreground')}
          >
            {x.name}
            {x.kind ? <span className="ml-1 text-xs text-ok">· {kindLabel[x.kind]}</span> : <span className="ml-1 text-xs text-warn">· ?</span>}
          </button>
        ))}
      </div>
      {t ? (
        <div className="max-h-[620px] overflow-auto">
          <table className="w-full min-w-[720px] border-collapse text-[13px]">
            <tbody>
              {t.rows.map((r, i) => {
                const title = r.filter(Boolean).length === 1
                return (
                  <tr key={i} className={cx('border-b border-border/40', i === head && 'sticky top-0 bg-secondary font-semibold', title && 'bg-background/60')}>
                    <td className="w-8 border-r border-border/40 px-1.5 py-1 text-right font-mono text-xs text-muted-foreground/60">{i + 1}</td>
                    {title ? (
                      <td colSpan={width} className="px-2 py-1.5 font-semibold text-foreground/90">
                        {r.find(Boolean)}
                      </td>
                    ) : (
                      Array.from({ length: width }, (_, j) => (
                        <td key={j} className="max-w-[260px] border-r border-border/30 px-2 py-1 align-top text-foreground/90">
                          {r[j] ?? ''}
                        </td>
                      ))
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4">
          <Empty>planilha sem abas</Empty>
        </div>
      )}
      <div className="border-t border-border px-4 py-2 text-[13px] text-muted-foreground">
        Mostrando as primeiras {t?.rows.length ?? 0} linhas com conteúdo · abas com <span className="text-ok">·tipo</span> foram reconhecidas; <span className="text-warn">· ?</span> não.
      </div>
    </Card>
  )
}

// --- planilha × implementado -------------------------------------------------------------

const srcLabel = (s: string) => RULE_SOURCES.find((x) => x.id === s)?.label ?? s

function DiffsView({ product, diffs, onChanged }: { product: ProductId; diffs: SheetDiff[]; onChanged: () => void }) {
  const [accepting, setAccepting] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [workId, setWorkId] = useState<string | null>(null)
  const ask = useAsk()
  const open = diffs.filter((d) => !d.accepted)
  const accepted = diffs.filter((d) => d.accepted)
  const toggle = (id: string) => setPicked((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))

  return (
    <div className="space-y-4">
      <Card
        pad={false}
        title={`Divergências abertas · ${open.length}`}
        actions={
          <Btn
            size="sm"
            variant="primary"
            disabled={!open.length}
            onClick={async () => setWorkId((await alignDiffs(product, picked.length ? picked : open.map((d) => d.id))).workId)}
          >
            abrir trabalho para alinhar {picked.length ? `(${picked.length})` : `(todas)`}
          </Btn>
        }
      >
        {workId && (
          <div role="status" className="border-b border-border bg-ok/10 px-4 py-2 text-[13px] text-ok">
            ✓ Trabalho {workId} aberto para alinhar o implementado à planilha.{' '}
            <Link to={`/works/${workId}`} className="text-primary hover:underline">
              acompanhar →
            </Link>
          </div>
        )}
        {!open.length && <div className="p-4 text-[13px] text-ok">✓ o implementado bate com a planilha ativa</div>}
        <ul className="divide-y divide-border/60">
          {open.map((d) => (
            <li key={d.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start gap-3">
                <input type="checkbox" checked={picked.includes(d.id)} onChange={() => toggle(d.id)} className="mt-1.5 accent-[var(--primary)]" aria-label={`selecionar ${d.item}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{d.area}</Badge>
                    <span className="font-medium">{d.item}</span>
                  </div>
                  <div className="mt-1.5 grid gap-2 text-[13px] sm:grid-cols-2">
                    <div className="rounded border border-info/30 bg-info/10 px-2 py-1.5">
                      <span className="text-muted-foreground">planilha:</span> <span className="text-foreground">{d.sheet}</span>
                    </div>
                    <div className="rounded border border-bad/40 bg-bad/10 px-2 py-1.5">
                      <span className="text-muted-foreground">implementado:</span> <span className="text-foreground">{d.implemented}</span>
                      <div className="mt-0.5 text-xs text-muted-foreground">em {d.where.map(srcLabel).join(', ')}</div>
                    </div>
                  </div>
                  {accepting === d.id && (
                    <div className="mt-2 space-y-2">
                      <Field label="motivo (fica registrado e o selo vira ✓)">
                        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ex.: nome padronizado sem o parêntese no catálogo do app" className={inputCls} />
                      </Field>
                      <div className="flex gap-2">
                        <Btn
                          size="sm"
                          variant="primary"
                          disabled={reason.trim().length < 5}
                          onClick={async () => {
                            await acceptDiff(product, d.id, reason)
                            setAccepting(null)
                            setReason('')
                            onChanged()
                          }}
                        >
                          aceitar divergência
                        </Btn>
                        <Btn size="sm" variant="ghost" onClick={() => setAccepting(null)}>
                          cancelar
                        </Btn>
                      </div>
                    </div>
                  )}
                </div>
                {accepting !== d.id && (
                  <div className="flex flex-wrap gap-1.5">
                    <Btn size="sm" onClick={() => setAccepting(d.id)}>
                      aceitar (com motivo)
                    </Btn>
                    <Btn size="sm" variant="ghost" title="pedir ajuste" onClick={() => ask({ product, about: `planilha: ${d.item}`, draft: `Planilha diz “${d.sheet}”, implementado está “${d.implemented}”. Quero…` })}>
                      💬
                    </Btn>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {accepted.length > 0 && (
        <Card pad={false} title={`Aceitas · ${accepted.length}`}>
          <ul className="divide-y divide-border/60">
            {accepted.map((d) => (
              <li key={d.id} className="px-4 py-2.5 text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="ok">✓ aceita</Badge>
                  <span className="text-[15px] font-medium">{d.item}</span>
                  <span className="text-muted-foreground">
                    planilha “{d.sheet}” × implementado “{d.implemented}”
                  </span>
                </div>
                <div className="mt-1 text-muted-foreground">
                  “{d.accepted!.reason}” — {d.accepted!.by}, {ago(d.accepted!.at)}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}

// --- upload (a): atualizar regras deste produto ------------------------------------------

export function UploadView({ product }: { product: ProductId }) {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<UploadAnalysis | null>(null)
  const [workId, setWorkId] = useState<string | null>(null)
  if (!res)
    return (
      <Card title="Atualizar regras deste produto">
        <DropZone
          accept=".xlsx"
          hint="Suba a planilha nova do coach. Mostramos o que mudou contra a planilha ativa e contra o que está implementado — nada muda até você abrir um trabalho."
          sample={{ name: product === 'running' ? 'nxt-run-produto-v2.xlsx' : 'nxt-lift-iniciante-v4.xlsx', size: 148_000 }}
          onFile={async (f) => {
            setBusy(true)
            setRes(await uploadSheet(product, f))
            setBusy(false)
          }}
        />
        {busy && <p className="mt-3 text-[13px] text-muted-foreground">lendo as abas…</p>}
      </Card>
    )
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-[15px]">
        <span className="text-lg">📗</span>
        <b>{res.file}</b>
        <span className="text-muted-foreground">→ gerador {res.generator}</span>
        <Btn size="sm" variant="ghost" onClick={() => setRes(null)}>
          trocar arquivo
        </Btn>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card pad={false} title={`Contra a planilha ativa · ${res.vsSheet.length} mudanças`}>
          <ul className="divide-y divide-border/60">
            {res.vsSheet.map((c) => (
              <li key={c.item + c.after} className="px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{c.area}</Badge>
                  <span className="font-medium">{c.item}</span>
                </div>
                <div className="mt-1 text-[13px]">
                  <span className="text-bad line-through">{c.before}</span> <span className="text-muted-foreground">→</span> <span className="text-ok">{c.after}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card pad={false} title={`Contra o implementado · ${res.vsImplemented.length} divergências`}>
          <ul className="divide-y divide-border/60">
            {res.vsImplemented.map((d) => (
              <li key={d.id} className="px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{d.area}</Badge>
                  <span className="font-medium">{d.item}</span>
                </div>
                <div className="mt-1 text-[13px]">
                  <span className="text-muted-foreground">planilha nova:</span> {d.sheet} · <span className="text-muted-foreground">hoje:</span> <span className="text-bad">{d.implemented}</span>
                </div>
                <div className="text-xs text-muted-foreground">muda em {d.where.map(srcLabel).join(', ')}</div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card pad={false} title={`O trabalho vai tocar ${res.files.length} arquivos`}>
        <ul className="divide-y divide-border/60">
          {res.files.map((f) => (
            <li key={f.repo + f.path} className="flex flex-wrap items-center gap-2 px-4 py-2 text-[13px]">
              <Badge tone="info">{f.repo === 'vault' ? 'vault' : REPOS[f.repo].label}</Badge>
              <Mono className="break-all bg-transparent px-0 text-xs">{f.path}</Mono>
              <span className="text-muted-foreground">— {f.what}</span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-4 py-3">
          {workId ? (
            <span className="text-[15px] text-ok">
              ✓ Trabalho {workId} aberto.{' '}
              <Link to={`/works/${workId}`} className="text-primary hover:underline">
                acompanhar →
              </Link>
            </span>
          ) : (
            <>
              <span className="text-[13px] text-muted-foreground">a planilha nova vira a ativa só quando o trabalho for para o ar</span>
              <Btn variant="primary" onClick={async () => setWorkId((await openSheetWork(product, res.file)).workId)}>
                abrir trabalho com essa planilha
              </Btn>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}
