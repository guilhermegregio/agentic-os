import assert from 'node:assert/strict'
import { test } from 'node:test'
import { AttachmentError } from './errors.js'
import { buildXlsx, sheetXml, writeZip } from './test-zip.js'
import { readXlsx } from './xlsx.js'

const rejects = (fn: () => unknown, code: string, msg?: RegExp) =>
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof AttachmentError, `esperava AttachmentError, veio ${String(e)}`)
    assert.equal(e.code, code, e.message)
    if (msg) assert.match(e.message, msg)
    return true
  })

const twoSheets = () =>
  buildXlsx({
    shared: ['Exercício', 'Séries', 'Agachamento &amp; cia', 'Mesclado'],
    sheets: [
      {
        name: 'Regras &amp; base',
        xml: sheetXml(
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
            '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>3</v></c></row>' +
            '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>99</v></c></row>' +
            '<row r="4"><c r="A4" t="inlineStr"><is><t>total</t></is></c><c r="B4"><f>B2*2</f><v>6</v></c></row>',
          '<mergeCells count="1"><mergeCell ref="A3:B3"/></mergeCells>',
        ),
      },
      { name: 'Pool', xml: sheetXml('<row r="2"><c r="C2" t="b"><v>1</v></c></row>') },
    ],
  })

test('xlsx válido: 2 abas na ordem, shared strings, mesclada vazia, fórmula com valor em cache', () => {
  const { sheets, warnings } = readXlsx(twoSheets())
  assert.deepEqual(sheets.map((s) => s.name), ['Regras & base', 'Pool'])
  assert.deepEqual(sheets[0]!.rows, [
    ['Exercício', 'Séries'],
    ['Agachamento & cia', '3'],
    ['Mesclado', ''], // B3 está dentro da mescla A3:B3: sai vazia
    ['total', '6'],
  ])
  assert.deepEqual(sheets[1]!.rows, [
    ['', '', ''],
    ['', '', 'TRUE'],
  ])
  assert.ok(warnings.some((w) => /Regras & base.*fórmulas.*último valor calculado/.test(w)), warnings.join('\n'))
})

test('relação externa é ignorada com aviso, nunca seguida', () => {
  const bytes = buildXlsx({
    sheets: [{ name: 'A', xml: sheetXml('<row r="1"><c r="A1"><v>1</v></c></row>') }],
    workbookExtraRels:
      '<Relationship Id="rIdX" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="file:///etc/passwd" TargetMode="External"/>',
  })
  const { sheets, warnings } = readXlsx(bytes)
  assert.deepEqual(sheets[0]!.rows, [['1']])
  assert.ok(warnings.some((w) => /relação\(ões\) externa/.test(w)))
})

test('datas pelo estilo viram ISO; números sem ruído de ponto flutuante', () => {
  const styles =
    '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="9"/></cellXfs></styleSheet>'
  const bytes = buildXlsx({
    sheets: [{ name: 'D', xml: sheetXml('<row r="1"><c r="A1" s="1"><v>45658</v></c><c r="B1"><v>0.30000000000000004</v></c><c r="C1" s="2"><v>0.25</v></c></row>') }],
    workbookExtraRels: '<Relationship Id="rIdSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    extraFiles: [{ name: 'xl/styles.xml', data: styles }],
  })
  assert.deepEqual(readXlsx(bytes).sheets[0]!.rows, [['2025-01-01', '0.3', '25%']])
})

test('DOCTYPE/entidade em qualquer XML do pacote: dangerous', () => {
  const doctype = buildXlsx({
    sharedXml: '<?xml version="1.0"?><!DOCTYPE sst [<!ENTITY x "boom">]><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>&x;</t></si></sst>',
    sheets: [{ name: 'A', xml: sheetXml('') }],
  })
  rejects(() => readXlsx(doctype), 'dangerous', /^Planilha com conteúdo perigoso \(XML com DOCTYPE ou entidade\): recusada\.$/)
  const hidden = buildXlsx({
    sheets: [{ name: 'A', xml: sheetXml('') }],
    extraFiles: [{ name: 'docProps/custom.xml', data: '<?xml version="1.0"?><!ENTITY  lol "lol"><x/>' }],
  })
  rejects(() => readXlsx(hidden), 'dangerous')
})

test('macro (vbaProject.bin ou content type de macro): dangerous', () => {
  const bin = buildXlsx({ sheets: [{ name: 'A', xml: sheetXml('') }], extraFiles: [{ name: 'xl/vbaProject.bin', data: 'x' }] })
  rejects(() => readXlsx(bin), 'dangerous', /macros/)
  const ct = buildXlsx({ macro: true, sheets: [{ name: 'A', xml: sheetXml('') }] })
  rejects(() => readXlsx(ct), 'dangerous', /macros/)
})

test('zip bomb: tamanho declarado alto recusa antes de descompactar; mentira no tamanho para no meio', () => {
  const declared = buildXlsx({
    sheets: [{ name: 'A', xml: sheetXml('') }],
    extraFiles: [{ name: 'xl/media/big.bin', data: 'aaaa', declaredSize: 61 * 1024 * 1024 }],
  })
  rejects(() => readXlsx(declared), 'dangerous', /60 MB/)
  // declara 10 bytes, mas descompacta 5 MB de zeros: o inflate para no teto
  const lie = buildXlsx({
    sheets: [{ name: 'A', xml: sheetXml('') }],
    extraFiles: [{ name: 'xl/media/lie.xml', data: new Uint8Array(5 * 1024 * 1024), declaredSize: 10 }],
  })
  rejects(() => readXlsx(lie), 'dangerous')
})

test('mais de 50 abas: dangerous com a mensagem do limite', () => {
  const sheets = Array.from({ length: 51 }, (_, i) => ({ name: `S${i}`, xml: sheetXml('') }))
  rejects(() => readXlsx(buildXlsx({ sheets })), 'dangerous', /mais de 50 abas/)
  assert.equal(readXlsx(buildXlsx({ sheets: sheets.slice(0, 50) })).sheets.length, 50)
})

test('mais de 20 000 linhas numa aba: dangerous', () => {
  const xml = sheetXml('<row r="20001"><c r="A20001"><v>1</v></c></row>')
  rejects(() => readXlsx(buildXlsx({ sheets: [{ name: 'Longa', xml }] })), 'dangerous', /Longa.*20\.000 linhas/)
})

test('zip truncado, CRC errado ou XML quebrado: corrupt', () => {
  const ok = twoSheets()
  rejects(() => readXlsx(ok.subarray(0, ok.length - 40)), 'corrupt', /^Planilha corrompida ou ilegível\.$/)
  rejects(() => readXlsx(ok.subarray(0, 100)), 'corrupt')
  const broken = buildXlsx({ sheets: [{ name: 'A', xml: '<worksheet><sheetData><row></sheetData>' }] })
  rejects(() => readXlsx(broken), 'corrupt')
  const flipped = new Uint8Array(ok)
  flipped[60] = flipped[60]! ^ 0xff // corrompe o corpo comprimido da 1ª entrada
  rejects(() => readXlsx(flipped), 'corrupt')
  rejects(() => readXlsx(writeZip([{ name: 'a.txt', data: 'oi' }])), 'corrupt')
})
