import assert from 'node:assert/strict'
import { test } from 'node:test'
import { permissionModeFrom } from './config.js'

test('NXTAG_PERMISSION_MODE: auto por padrão; modo válido passa; lixo volta para auto', () => {
  assert.equal(permissionModeFrom(undefined), 'auto')
  assert.equal(permissionModeFrom('acceptEdits'), 'acceptEdits')
  assert.equal(permissionModeFrom('default'), 'default')
  assert.equal(permissionModeFrom('plan'), 'auto')
  assert.equal(permissionModeFrom(''), 'auto')
})
