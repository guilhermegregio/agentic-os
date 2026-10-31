import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectDelimiter, parseCsv } from './csv.js'
import { AttachmentError } from './errors.js'
import { rowsToMarkdown } from './markdown.js'

test('csv RFC 4180 com ; detectado, aspas, "" e quebra de linha dentro de aspas', () => {
  const text = 'nome;obs;"a,b"\r\n"Supino; reto";"diz ""oi""";1,5\r\n"linha\r\nquebrada";;\n'
  assert.equal(detectDelimiter(text), ';')
  assert.deepEqual(parseCsv(text), [
    ['nome', 'obs', 'a,b'],
    ['Supino; reto', 'diz "oi"', '1,5'],
    ['linha\r\nquebrada', '', ''],
  ])
})

test('csv com , e sem quebra final', () => {
  assert.deepEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']])
})

test('csv com aspas abertas até o fim: corrupt; mais de 20 000 linhas: dangerous', () => {
  assert.throws(() => parseCsv('a,"b\n1,2'), (e) => e instanceof AttachmentError && e.code === 'corrupt')
  assert.throws(() => parseCsv('x\n'.repeat(20_001)), (e) => e instanceof AttachmentError && e.code === 'dangerous')
  assert.equal(parseCsv('x\n'.repeat(20_000)).length, 20_000)
})

test('markdown: título por aba, | e quebra escapados, linha vazia sai, colunas vazias à direita saem', () => {
  const md = rowsToMarkdown('Regras', [
    ['Campo', 'Valor', ''],
    ['', '', ''],
    ['a|b', 'linha 1\nlinha 2', ''],
    ['c:\\x', '', ''],
  ])
  assert.equal(md, ['### Regras', '', '| Campo | Valor |', '| --- | --- |', '| a\\|b | linha 1<br>linha 2 |', '| c:\\\\x |  |'].join('\n'))
})

test('markdown truncado avisa (N linhas omitidas); aba vazia', () => {
  const rows = [['h'], ['1'], ['2'], ['3'], ['4']]
  const md = rowsToMarkdown('T', rows, { maxRows: 3 })
  assert.match(md, /\| 2 \|\n\n_\(2 linhas omitidas\)_$/)
  assert.doesNotMatch(md, /\| 3 \|/)
  assert.equal(rowsToMarkdown('Vazia', [['', ' ']]), '### Vazia\n\n_(aba vazia)_')
})
