// Anexos de um pedido ("pedir ajuste", "mudar regras", "novo produto"): arrastar e soltar
// ou escolher arquivo. Cada arquivo sobe sozinho (`POST /api/attachments`, multipart) e
// aparece com nome e tamanho; o recusado mostra o motivo e os já aceitos continuam. O 11º
// é recusado com a mensagem do limite. Sem `anexos:enviar` o botão fica desabilitado com
// o motivo — o texto do pedido continua enviável.
import { useRef, useState } from 'react'
import { ApiError, isMock } from '~/lib/http'
import { cx } from '~/lib/format'
import { DenyNote, useCan } from './access'

export const MAX_FILES = 10
export const MAX_BYTES = 10 * 1024 * 1024
export const ACCEPT = '.xlsx,.csv,.pdf,.png,.jpg,.jpeg,.gif,.webp,.md,.txt'
const MSG = {
  tooMany: 'No máximo 10 anexos por pedido.',
  tooLarge: 'O arquivo passa de 10 MB.',
  unsupported: 'Tipo de arquivo não aceito (aceitos: xlsx, csv, pdf, imagem, md, txt).',
  corrupt: 'Planilha corrompida ou ilegível.',
}

export type AttachmentKind = 'xlsx' | 'csv' | 'pdf' | 'image' | 'text'
export type Uploaded = { id: string; name: string; size: number; kind: AttachmentKind; warnings: string[] }
export type PendingAttachment = { key: string; name: string; size: number; state: 'uploading' | 'ok' | 'refused'; id?: string; kind?: AttachmentKind; reason?: string; warnings?: string[] }

export const KIND_ICON: Record<AttachmentKind, string> = { xlsx: '📊', csv: '📊', pdf: '📕', image: '🖼️', text: '📝' }
export const KIND_LABEL: Record<AttachmentKind, string> = { xlsx: 'planilha', csv: 'planilha', pdf: 'PDF', image: 'foto', text: 'texto' }

export const fmtSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`)

const EXT_KIND: Record<string, AttachmentKind> = { xlsx: 'xlsx', csv: 'csv', pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', md: 'text', txt: 'text' }

let seq = 0

/** Sobe um arquivo para o staging. No mock: decide pela extensão (o real decide pelo conteúdo). */
export async function uploadAttachment(file: File): Promise<Uploaded> {
  if (isMock()) {
    await new Promise((r) => setTimeout(r, 250))
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    const kind = EXT_KIND[ext]
    if (file.size > MAX_BYTES) throw new Error(MSG.tooLarge)
    if (!kind) throw new Error(MSG.unsupported)
    if (/corromp/i.test(file.name)) throw new Error(MSG.corrupt)
    return { id: `a-${(++seq).toString(16).padStart(16, '0')}`, name: file.name, size: file.size, kind, warnings: [] }
  }
  const form = new FormData()
  form.set('file', file)
  let res: Response
  try {
    res = await fetch('/api/attachments', { method: 'POST', body: form })
  } catch (e) {
    throw new ApiError(`API fora do ar: ${e instanceof Error ? e.message : String(e)}`, 0, '/api/attachments')
  }
  const body = (await res.json().catch(() => null)) as (Uploaded & { error?: string }) | null
  if (!res.ok || !body?.id) throw new ApiError(body?.error ?? `não deu para enviar (${res.status})`, res.status, '/api/attachments')
  return body
}

export const removeAttachment = async (id: string) => {
  if (isMock()) return
  await fetch(`/api/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
}

/** Estado dos anexos de um pedido: `ids` vão no corpo (`attachments`). */
export function useAttachments(initial: PendingAttachment[] = []) {
  const [items, setItems] = useState<PendingAttachment[]>(initial)
  const live = useRef(items)
  live.current = items
  const patch = (key: string, p: Partial<PendingAttachment>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)))

  const add = (files: File[]) => {
    let accepted = live.current.filter((x) => x.state !== 'refused').length
    const next: PendingAttachment[] = []
    for (const f of files) {
      const key = `${Date.now()}-${++seq}`
      const base = { key, name: f.name, size: f.size }
      if (accepted >= MAX_FILES) next.push({ ...base, state: 'refused', reason: MSG.tooMany })
      else if (f.size > MAX_BYTES) next.push({ ...base, state: 'refused', reason: MSG.tooLarge })
      else {
        accepted++
        next.push({ ...base, state: 'uploading' })
        uploadAttachment(f).then(
          (u) => patch(key, { state: 'ok', id: u.id, kind: u.kind, warnings: u.warnings, size: u.size }),
          (e: unknown) => patch(key, { state: 'refused', reason: e instanceof Error ? e.message : String(e) }),
        )
      }
    }
    setItems((xs) => [...xs, ...next])
  }
  const remove = (key: string) => {
    const it = live.current.find((x) => x.key === key)
    if (it?.id) void removeAttachment(it.id)
    setItems((xs) => xs.filter((x) => x.key !== key))
  }
  const ids = items.filter((x) => x.state === 'ok' && x.id).map((x) => x.id!)
  const uploading = items.some((x) => x.state === 'uploading')
  /** Depois de enviar o pedido: os presos saem da lista (não apaga do servidor). */
  const clear = () => setItems([])
  return { items, ids, uploading, add, remove, clear }
}

export type AttachmentsState = ReturnType<typeof useAttachments>

/** Área de anexar + a lista. `hint` explica o que o assistente faz com os anexos. */
export function AttachmentPicker({ state, hint, className }: { state: AttachmentsState; hint?: string; className?: string }) {
  const can = useCan()('anexos:enviar')
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const accepted = state.items.filter((x) => x.state !== 'refused').length

  return (
    <div className={className}>
      <div
        data-testid="attach-drop"
        onDragOver={(e) => {
          if (!can) return
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (can) state.add([...e.dataTransfer.files])
        }}
        className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-dashed px-3 py-2.5', over ? 'border-primary bg-primary/10' : 'border-border', !can && 'opacity-80')}
      >
        <button
          type="button"
          disabled={!can}
          onClick={() => input.current?.click()}
          aria-description={can ? undefined : 'Seu acesso não permite enviar anexos.'}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-border bg-secondary px-3 text-[15px] font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60 md:min-h-9"
        >
          {can ? '📎' : '🔒'} anexar arquivos
        </button>
        <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">
          {can ? (
            <>
              ou arraste aqui · xlsx, csv, pdf, imagem, md, txt · até 10 MB cada, {MAX_FILES} por pedido
              {accepted > 0 && <b className="ml-1 text-foreground">({accepted}/{MAX_FILES})</b>}
            </>
          ) : (
            <DenyNote cap="anexos:enviar" />
          )}
        </span>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            state.add([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
      </div>
      {hint && can && <p className="mt-1.5 text-[13px] text-muted-foreground">{hint}</p>}
      {state.items.length > 0 && (
        <ul className="mt-2 space-y-1.5" aria-label="anexos do pedido">
          {state.items.map((a) => (
            <li key={a.key} className={cx('flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px]', a.state === 'refused' ? 'border-bad/40 bg-bad/5' : 'border-border bg-background/50')}>
              <span className="mt-px text-[15px]">{a.kind ? KIND_ICON[a.kind] : a.state === 'refused' ? '⛔' : '📄'}</span>
              <span className="min-w-0 flex-1">
                <span className={cx('block truncate font-medium', a.state === 'refused' && 'text-bad line-through')}>{a.name}</span>
                <span className="text-muted-foreground">
                  {fmtSize(a.size)}
                  {a.kind && ` · ${KIND_LABEL[a.kind]}`}
                  {a.state === 'uploading' && ' · enviando…'}
                  {a.state === 'ok' && <span className="text-ok"> · ✓ anexado</span>}
                </span>
                {a.state === 'refused' && <span className="block text-bad">✕ recusado: {a.reason}</span>}
                {a.warnings?.map((w) => (
                  <span key={w} className="block text-warn">
                    ⚠ {w}
                  </span>
                ))}
              </span>
              <button type="button" onClick={() => state.remove(a.key)} aria-label={`remover ${a.name}`} className="-my-1 -mr-1 flex size-11 shrink-0 items-center justify-center text-[17px] text-muted-foreground hover:text-bad md:size-8">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
