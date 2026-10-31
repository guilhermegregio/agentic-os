// Upload de anexos para o staging: válido, grande, tipo não aceito, xlsx corrompido e com
// entidade (todos com a mensagem e nada guardado), apagar, limpeza de 24 h e o nome
// enviado nunca virando caminho.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { Hono } from 'hono'
// gerador de xlsx de teste do nxt-domain (não é exportado pelo pacote: só para testes)
// eslint-disable-next-line @nx/enforce-module-boundaries
import { buildXlsx, sheetXml } from '../../../../packages/nxt-domain/src/attachments/test-zip.js'
import type { AppContext } from '../boot/context.js'
import { register } from './routes.js'
import { attachToWork, attachmentsBlock, checkStaged, cleanupStaging, extOf, readStaged, slugOfName, stagingDir } from './store.js'


const SCRATCH = join(homedir(), 'code', '.scratchpad')
const dirs: string[] = []
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

const enc = (s: string) => new TextEncoder().encode(s)
const XLSX = () =>
  buildXlsx({
    shared: ['Exercício', 'Tier'],
    sheets: [{ name: 'TIER LIST', xml: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Afundo BW</t></is></c><c r="B2" t="inlineStr"><is><t>A</t></is></c></row>') }],
  })
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const PDF = enc('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')

function setup() {
  mkdirSync(SCRATCH, { recursive: true })
  const dataDir = mkdtempSync(join(SCRATCH, 'nxtag-t07-anexos-'))
  dirs.push(dataDir)
  const app = new Hono()
  register(app, { dataDir } as unknown as AppContext)
  const upload = async (name: string, bytes: Uint8Array) => {
    const form = new FormData()
    form.set('file', new File([bytes as Uint8Array<ArrayBuffer>], name))
    const res = await app.request('/api/attachments', { method: 'POST', body: form })
    return { status: res.status, body: (await res.json()) as { id?: string; name?: string; size?: number; kind?: string; error?: string; code?: string; warnings?: string[]; preview?: unknown } }
  }
  const staged = () => readdirSync(stagingDir(dataDir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  return { dataDir, app, upload, staged: () => (existsSync(stagingDir(dataDir)) ? staged() : []) }
}

// Cenário: "Anexar arquivos a um pedido"
test('upload válido: 201 com nome, tamanho, tipo e preview; bytes, meta e markdown no staging', async () => {
  const t = setup()
  const x = await t.upload('Planilha do coach.xlsx', XLSX())
  assert.equal(x.status, 201, JSON.stringify(x.body))
  assert.equal(x.body.name, 'Planilha do coach.xlsx')
  assert.equal(x.body.kind, 'xlsx')
  assert.equal(x.body.size, XLSX().length)
  assert.ok(x.body.preview, 'xlsx tem preview')
  const dir = join(stagingDir(t.dataDir), x.body.id!)
  assert.deepEqual(readdirSync(dir).sort(), ['agent.md', 'arquivo', 'meta.json'])
  assert.match(readFileSync(join(dir, 'agent.md'), 'utf8'), /Afundo BW/)

  const p = await t.upload('foto do quadro.png', PNG)
  assert.equal(p.status, 201)
  assert.equal(p.body.kind, 'image')
  assert.deepEqual(readdirSync(join(stagingDir(t.dataDir), p.body.id!)).sort(), ['arquivo', 'meta.json'], 'imagem segue nativa, sem markdown')
  assert.equal((await t.upload('notas.md', enc('# notas\n- tier S: 6 reps\n'))).body.kind, 'text')
  assert.equal((await t.upload('cargas.csv', enc('exercicio,tier\nAfundo BW,A\n'))).body.kind, 'csv')
  assert.equal((await t.upload('livro.pdf', PDF)).body.kind, 'pdf')
})

// Cenários: "Limites de anexo" e "Tipo não aceito ou planilha inválida" (nada chega ao operador)
test('recusas: grande (413), tipo não aceito (415), xlsx corrompido e com entidade (400) — com a mensagem e nada guardado', async () => {
  const t = setup()
  const big = await t.upload('grande.pdf', new Uint8Array(10 * 1024 * 1024 + 1))
  assert.equal(big.status, 413)
  assert.equal(big.body.error, 'O arquivo passa de 10 MB.')
  assert.equal(big.body.code, 'too-large')

  const exe = await t.upload('programa.exe', new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2, 3]))
  assert.equal(exe.status, 415)
  assert.match(exe.body.error!, /^Tipo de arquivo não aceito/)

  const ok = XLSX()
  const broken = await t.upload('quebrada.xlsx', ok.subarray(0, ok.length - 30))
  assert.equal(broken.status, 400)
  assert.equal(broken.body.error, 'Planilha corrompida ou ilegível.')
  assert.equal(broken.body.code, 'corrupt')

  const entity = buildXlsx({
    sheets: [{ name: 'A', xml: sheetXml('') }],
    sharedXml: '<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY x "boom">]><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>&x;</t></si></sst>',
  })
  const bad = await t.upload('perigosa.xlsx', entity)
  assert.equal(bad.status, 400)
  assert.equal(bad.body.code, 'dangerous')
  assert.match(bad.body.error!, /^Planilha com conteúdo perigoso/)

  assert.deepEqual(t.staged(), [], 'nada recusado fica guardado (não há o que mandar ao operador)')
})

test('content-length acima do limite é recusado antes de ler o corpo', async () => {
  const t = setup()
  const res = await t.app.request('/api/attachments', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(50 * 1024 * 1024) }, body: '--x--' })
  assert.equal(res.status, 413)
  assert.equal(((await res.json()) as { error: string }).error, 'O arquivo passa de 10 MB.')
})

// Cenário: "Limites de anexo" (11º)
test('11º anexo do pedido é recusado com a mensagem do limite; ids desconhecidos também', async () => {
  const t = setup()
  const ids: string[] = []
  for (let i = 0; i < 11; i++) ids.push((await t.upload(`f${i}.png`, PNG)).body.id!)
  assert.equal((await checkStaged(t.dataDir, ids.slice(0, 10))).length, 10)
  await assert.rejects(checkStaged(t.dataDir, ids), /^AttachmentError: No máximo 10 anexos por pedido\.$|No máximo 10 anexos por pedido\./)
  await assert.rejects(checkStaged(t.dataDir, ['a-0000000000000000']), /envie de novo/)
  await assert.rejects(checkStaged(t.dataDir, ['../../etc']), /envie de novo/)
})

test('apagar só enquanto está no staging; limpeza tira o que tem mais de 24 h', async () => {
  const t = setup()
  const a = (await t.upload('a.png', PNG)).body.id!
  const b = (await t.upload('b.png', PNG)).body.id!
  assert.equal((await t.app.request(`/api/attachments/${a}`, { method: 'DELETE' })).status, 200)
  assert.equal((await t.app.request(`/api/attachments/${a}`, { method: 'DELETE' })).status, 404)
  assert.equal((await t.app.request('/api/attachments/..%2F..%2Fetc', { method: 'DELETE' })).status, 404)
  const meta = await readStaged(t.dataDir, b)
  assert.deepEqual(await cleanupStaging(t.dataDir, Date.parse(meta!.createdAt) + 23 * 3600_000), [])
  assert.deepEqual(await cleanupStaging(t.dataDir, Date.parse(meta!.createdAt) + 25 * 3600_000), [b])
  assert.deepEqual(t.staged(), [])
  // pasta estranha no staging (sem meta) também sai pelo mtime
  const junk = join(stagingDir(t.dataDir), 'lixo')
  mkdirSync(junk)
  utimesSync(junk, new Date(0), new Date(0))
  assert.deepEqual(await cleanupStaging(t.dataDir), ['lixo'])
})

// Cenário: "Anexo fica com o trabalho" + "o nome enviado nunca vira caminho"
test('prender ao trabalho: nome gerado (n-slug.ext do tipo detectado), markdown junto e o staging esvazia', async () => {
  const t = setup()
  const x = (await t.upload('../../Planilha Ação #1.xlsx', XLSX())).body.id!
  const p = (await t.upload('foto.jpg.png', PNG)).body.id!
  const staged = await checkStaged(t.dataDir, [x, p])
  const bound = await attachToWork(t.dataDir, 'w-009', staged, 0)
  const dir = join(t.dataDir, 'works', 'w-009', 'attachments')
  assert.deepEqual(readdirSync(dir).sort(), ['01-planilha-acao-1.xlsx', '01-planilha-acao-1.xlsx.md', '02-foto-jpg.png'])
  assert.equal(bound[0].name, 'Planilha Ação #1.xlsx', 'o nome original fica só para exibir (sem diretório)')
  assert.equal(bound[0].md, join(dir, '01-planilha-acao-1.xlsx.md'))
  assert.equal(bound[1].md, undefined)
  assert.deepEqual(t.staged(), [])
  const block = attachmentsBlock(bound)
  assert.match(block, /tabelas em markdown .*01-planilha-acao-1\.xlsx\.md/)
  assert.match(block, /leia com a ferramenta Read: .*02-foto-jpg\.png/)
  assert.match(block, /Diga de qual anexo veio cada item; o que não entender, pergunte\./)
  assert.equal(slugOfName(''), 'anexo')
  assert.equal(extOf('text', 'text/markdown'), 'md')
  assert.equal(extOf('image', 'image/jpeg'), 'jpg')
})
