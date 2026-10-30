import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blockAt, constInit, fnBody, frontmatter, imports, splitTop, stringMap, stringMap2 } from './source.js'

test('fnBody pula a anotação de retorno com objeto', () => {
  const src = 'function f(a: { x: number }): { label: string }[] {\n  return [{ label: "a" }]\n}\nconst z = 1'
  const f = fnBody(src, 'f')!
  assert.equal(f.params, 'a: { x: number }')
  assert.match(f.body, /^\{\n {2}return/)
  assert.ok(f.body.endsWith('}'))
})

test('blockEnd ignora strings, comentários, templates e regex', () => {
  const src = 'x({ a: "}", b: `${"{"}`, c: /[}{]/g, // }\n d: 1 })'
  assert.equal(blockAt(src, 0, '('), src.slice(1))
})

test('constInit com anotação de tipo e encadeamento', () => {
  const src = "const M: Record<string, { a: 1 }> = { x: 'y' };\nconst w = createWorkflow({ id: 'a' })\n  .then(s)\n  .commit();\nconst n = 2"
  assert.equal(constInit(src, 'M'), "{ x: 'y' }")
  assert.equal(constInit(src, 'w'), "createWorkflow({ id: 'a' })\n  .then(s)\n  .commit()")
})

test('splitTop, stringMap, stringMap2, imports e frontmatter', () => {
  assert.deepEqual(splitTop('{ a, b: f(x, y), c: "1,2" }'), ['a', 'b: f(x, y)', 'c: "1,2"'])
  assert.deepEqual(stringMap("{ beginner: 'iniciante', 'elite': \"avancado\" }"), { beginner: 'iniciante', elite: 'avancado' })
  assert.deepEqual(stringMap2('{ objetivo: { "5k10k": "Melhorar", zero: "Do zero" }, x: { a: "b" } }'), { objetivo: { '5k10k': 'Melhorar', zero: 'Do zero' }, x: { a: 'b' } })
  const imp = imports("import { generate as genA, render } from 'pkg-a';\nimport type { T } from './t'")
  assert.deepEqual(imp.get('genA'), { from: 'pkg-a', name: 'generate' })
  assert.deepEqual(imp.get('T'), { from: './t', name: 'T' })
  assert.deepEqual(frontmatter('---\nname: x\ndescription: "y z"\n---\n# t'), { name: 'x', description: 'y z' })
})
