import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { AttachmentError, ATTACHMENT_LIMITS } from './errors.js'
import { assertCanAdd, prepareAttachment } from './prepare.js'
import { buildXlsx, sheetXml, writeZip } from './test-zip.js'

const enc = (s: string) => new TextEncoder().encode(s)
const PDF = enc('%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16])
const GIF = enc('GIF89a\x01\x00')
const WEBP = enc('RIFF\x10\x00\x00\x00WEBPVP8 ')

const rejectsWith = async (p: Promise<unknown>, code: string, msg?: RegExp) =>
  assert.rejects(p, (e: unknown) => {
    assert.ok(e instanceof AttachmentError, String(e))
    assert.equal(e.code, code, e.message)
    if (msg) assert.match(e.message, msg)
    return true
  })

test('xlsx vira markdown + preview, com sha256, tamanho e media type pelo conteúdo', async () => {
  const bytes = buildXlsx({
    shared: ['Nome', 'Carga'],
    sheets: [
      { name: 'Regras', xml: sheetXml('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>a|b</t></is></c><c r="B3"><v>10</v></c></row>') },
      { name: 'Vazia', xml: sheetXml('') },
    ],
  })
  const p = await prepareAttachment({ name: '../../etc/planilha.XLSX', bytes })
  assert.equal(p.kind, 'xlsx')
  assert.equal(p.name, 'planilha.XLSX') // só exibição: sem diretórios
  assert.equal(p.size, bytes.length)
  assert.equal(p.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(p.mediaType, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.equal(p.agent.type, 'markdown')
  assert.equal(
    p.agent.type === 'markdown' && p.agent.text,
    '### Regras\n\n| Nome | Carga |\n| --- | --- |\n| a\\|b | 10 |\n\n### Vazia\n\n_(aba vazia)_',
  )
  assert.deepEqual(p.preview, {
    sheets: [
      { name: 'Regras', rows: [['Nome', 'Carga'], ['a|b', '10']], truncated: false },
      { name: 'Vazia', rows: [], truncated: false },
    ],
  })
})

test('csv vira markdown; md/txt vão como texto', async () => {
  const csv = await prepareAttachment({ name: 'pool.csv', bytes: enc('\uFEFFa;b\n"x;y";2\n') })
  assert.equal(csv.kind, 'csv')
  assert.equal(csv.agent.type === 'markdown' && csv.agent.text, '### pool\n\n| a | b |\n| --- | --- |\n| x;y | 2 |')
  const md = await prepareAttachment({ name: 'nota.md', bytes: enc('# Oi\n') })
  assert.deepEqual([md.kind, md.mediaType, md.agent], ['text', 'text/markdown', { type: 'markdown', text: '# Oi\n' }])
  const txt = await prepareAttachment({ name: 'nota.txt', bytes: enc('oi') })
  assert.equal(txt.mediaType, 'text/plain')
})

test('pdf e imagens vão nativos, com media type pelo conteúdo', async () => {
  for (const [name, bytes, mt, kind] of [
    ['a.pdf', PDF, 'application/pdf', 'pdf'],
    ['a.png', PNG, 'image/png', 'image'],
    ['a.JPG', JPEG, 'image/jpeg', 'image'],
    ['a.jpeg', JPEG, 'image/jpeg', 'image'],
    ['a.gif', GIF, 'image/gif', 'image'],
    ['a.webp', WEBP, 'image/webp', 'image'],
  ] as const) {
    const p = await prepareAttachment({ name, bytes })
    assert.deepEqual([p.kind, p.mediaType, p.agent, p.preview], [kind, mt, { type: 'native', mediaType: mt }, undefined], name)
  }
})

test('extensão que não bate com o conteúdo: unsupported', async () => {
  const msg = /^Tipo de arquivo não aceito \(aceitos: xlsx, csv, pdf, imagem, md, txt\)\.$/
  await rejectsWith(prepareAttachment({ name: 'regras.xlsx', bytes: PDF }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'foto.png', bytes: JPEG }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'doc.pdf', bytes: PNG }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'nota.txt', bytes: PDF }), 'unsupported', msg)
  const xlsx = buildXlsx({ sheets: [{ name: 'A', xml: sheetXml('') }] })
  await rejectsWith(prepareAttachment({ name: 'planilha.zip', bytes: xlsx }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'planilha.csv', bytes: xlsx }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'arquivo.xlsx', bytes: writeZip([{ name: 'a.txt', data: 'oi' }]) }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'script.sh', bytes: enc('echo oi') }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'img.svg', bytes: enc('<svg/>') }), 'unsupported', msg)
  await rejectsWith(prepareAttachment({ name: 'binario.txt', bytes: new Uint8Array([0x6f, 0, 0x69]) }), 'unsupported')
})

test('xlsm com macro é dangerous mesmo com outra extensão', async () => {
  const xlsm = buildXlsx({ macro: true, sheets: [{ name: 'A', xml: sheetXml('') }], extraFiles: [{ name: 'xl/vbaProject.bin', data: 'x' }] })
  await rejectsWith(prepareAttachment({ name: 'regras.xlsx', bytes: xlsm }), 'dangerous', /^Planilha com conteúdo perigoso \(macros\): recusada\.$/)
  await rejectsWith(prepareAttachment({ name: 'regras.xlsm', bytes: xlsm }), 'dangerous')
})

test('xlsx truncado: corrupt com a mensagem da planilha', async () => {
  const ok = buildXlsx({ sheets: [{ name: 'A', xml: sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') }] })
  await rejectsWith(prepareAttachment({ name: 'a.xlsx', bytes: ok.subarray(0, ok.length - 30) }), 'corrupt', /^Planilha corrompida ou ilegível\.$/)
})

test('10 MB passa; 10 MB + 1 byte: too-large', async () => {
  const max = ATTACHMENT_LIMITS.maxFileBytes
  const big = new Uint8Array(max + 1).fill(0x61)
  await rejectsWith(prepareAttachment({ name: 'a.txt', bytes: big }), 'too-large', /^O arquivo passa de 10 MB\.$/)
  const p = await prepareAttachment({ name: 'a.txt', bytes: big.subarray(0, max) })
  assert.equal(p.size, max)
})

test('assertCanAdd: 10 já aceitos lança too-many; 9 não', () => {
  assert.doesNotThrow(() => assertCanAdd(0))
  assert.doesNotThrow(() => assertCanAdd(9))
  assert.throws(() => assertCanAdd(10), (e) => e instanceof AttachmentError && e.code === 'too-many' && e.message === 'No máximo 10 anexos por pedido.')
})

test('arquivo vazio é recusado', async () => {
  await rejectsWith(prepareAttachment({ name: 'a.txt', bytes: new Uint8Array() }), 'unsupported')
})
