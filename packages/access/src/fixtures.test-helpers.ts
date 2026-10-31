import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineCapabilities } from './capabilities.js'

/** Capacidades de exemplo (genéricas) usadas nos testes. */
export const demoCaps = () =>
  defineCapabilities({
    caps: ['view', 'edit', 'run', 'deploy', 'access:manage'],
    roles: { admin: '*', operator: { except: ['deploy', 'access:manage'] }, reviewer: ['view', 'run'], reader: ['view'] },
    describe: { deploy: 'publicar', 'access:manage': 'gerenciar os acessos', edit: 'editar' },
    baseline: ['view'],
    roleOnly: ['deploy', 'access:manage'],
  })

export const tmp = (tag: string) => mkdtempSync(join(tmpdir(), `access-${tag}-`))
