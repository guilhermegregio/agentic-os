// Planilhas reais dos repos NXT (só leitura). Pula se os arquivos não existirem.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { prepareAttachment } from './prepare.js'

const code = process.env.NXT_CODE_DIR ?? join(homedir(), 'code')
const files = ['nxt-training-agents/specs', 'nxtapp-vps/specs'].flatMap((dir) => {
  const abs = join(code, dir)
  return existsSync(abs) ? readdirSync(abs).filter((f) => f.endsWith('.xlsx')).map((f) => join(abs, f)) : []
})

test('planilhas reais abrem e viram markdown não vazio', { skip: files.length === 0 && 'nenhuma planilha real em ~/code/*/specs' }, async () => {
  for (const file of files) {
    const p = await prepareAttachment({ name: file, bytes: new Uint8Array(readFileSync(file)) })
    assert.equal(p.kind, 'xlsx', file)
    assert.ok(p.agent.type === 'markdown' && /\| --- \|/.test(p.agent.text), `${file}: markdown sem tabela`)
    assert.ok(p.preview!.sheets.length > 0, file)
  }
})
