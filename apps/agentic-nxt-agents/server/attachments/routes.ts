// Feature Anexos: upload de um arquivo por chamada (multipart, campo `file`) para o
// staging, e apagar enquanto não foi preso a um pedido. Quem prende ao trabalho é a
// feature Trabalhos (`attachments: string[]` no pedido).
//
//   POST   /api/attachments       → 201 { id, name, size, kind, preview?, warnings }
//                                 | 413 / 415 / 400 { error, code }
//   DELETE /api/attachments/:id   → { ok: true } | 404
//
// O limite de 10 MB é conferido antes de ler o corpo inteiro (content-length e, sem ele,
// contando os bytes do stream). O nome enviado é só exibição: nunca vira caminho.
import type { Context, Hono } from 'hono'
import { ATTACHMENT_LIMITS, AttachmentError, prepareAttachment } from '@agentic-os/nxt-domain'
import type { AppContext } from '../boot/context.js'
import { need } from '../access/access.js'
import { cleanupStaging, removeStaged, stage } from './store.js'

/** Folga do multipart (cabeçalhos e boundary) por cima do limite do arquivo. */
const MULTIPART_SLACK = 64 * 1024
const MAX_BODY = ATTACHMENT_LIMITS.maxFileBytes + MULTIPART_SLACK
const TOO_LARGE = 'O arquivo passa de 10 MB.'

const STATUS: Record<AttachmentError['code'], 400 | 413 | 415> = { 'too-large': 413, unsupported: 415, corrupt: 400, dangerous: 400, 'too-many': 400 }

const refuse = (c: Context, e: AttachmentError) => c.json({ error: e.message, code: e.code }, STATUS[e.code])

/** Lê o corpo até `max` bytes; passou disso, para de ler e devolve `null`. */
async function readLimited(req: Request, max: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = req.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const ch of chunks) {
    out.set(ch, at)
    at += ch.byteLength
  }
  return out
}

export function register(app: Hono, ctx: AppContext) {
  const { dataDir } = ctx
  // limpeza do que ficou no staging sem pedido (24 h): no boot e a cada hora
  void cleanupStaging(dataDir).catch(() => {})
  const timer = setInterval(() => void cleanupStaging(dataDir).catch(() => {}), 60 * 60_000)
  timer.unref?.()

  app.post('/api/attachments', need('anexos:enviar'), async (c) => {
    const declared = Number(c.req.header('content-length') ?? NaN)
    if (Number.isFinite(declared) && declared > MAX_BODY) return refuse(c, new AttachmentError('too-large', TOO_LARGE))
    const type = c.req.header('content-type') ?? ''
    if (!type.toLowerCase().startsWith('multipart/form-data')) return c.json({ error: 'envie o arquivo como multipart/form-data, no campo file', code: 'unsupported' }, 400)
    const raw = await readLimited(c.req.raw, MAX_BODY)
    if (!raw) return refuse(c, new AttachmentError('too-large', TOO_LARGE))

    let file: File | null = null
    try {
      const form = await new Response(raw, { headers: { 'content-type': type } }).formData()
      const f = form.get('file')
      file = f && typeof f !== 'string' ? f : null
    } catch {
      return c.json({ error: 'pedido de upload ilegível', code: 'unsupported' }, 400)
    }
    if (!file) return c.json({ error: 'nenhum arquivo no campo file', code: 'unsupported' }, 400)
    if (file.size > ATTACHMENT_LIMITS.maxFileBytes) return refuse(c, new AttachmentError('too-large', TOO_LARGE))

    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const prepared = await prepareAttachment({ name: file.name || 'anexo', bytes })
      const meta = await stage(dataDir, prepared, bytes)
      return c.json({ id: meta.id, name: meta.name, size: meta.size, kind: meta.kind, ...(meta.preview ? { preview: meta.preview } : {}), warnings: meta.warnings }, 201)
    } catch (e) {
      if (e instanceof AttachmentError) return refuse(c, e)
      console.error('attachments:', e)
      return c.json({ error: 'não deu para guardar o anexo', code: 'corrupt' }, 500)
    }
  })

  app.delete('/api/attachments/:id', need('anexos:enviar'), async (c) => {
    const ok = await removeStaged(dataDir, c.req.param('id'))
    return ok ? c.json({ ok: true }) : c.json({ error: 'anexo não encontrado (ou já preso a um trabalho)' }, 404)
  })
}
