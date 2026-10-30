import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ToolGuard } from '@agentic-os/agent-runtime'

/**
 * Guard de deploy do operador: o operador prepara no worktree e para — quem sobe é o
 * humano. Nega comandos de deploy/push (mesmo disfarçados atrás de `cd x &&`,
 * `bash -c '...'`, `pnpm exec`, `env`, `$(...)`) e escrita fora dos worktrees do
 * trabalho (inclui as mains dos repos NXT). Roda como hook `PreToolUse` e no
 * `canUseTool` do `AgentSession` — vale mesmo para o que os settings já liberam.
 */

export const GUARD_PREFIX = 'negado pelo guard de deploy'

// --- tokenizer de shell (o bastante para achar comandos, não um parser POSIX) ---

const SEPARATORS = new Set(['&&', '||', ';', '|', '|&', '&', '\n', '(', ')', '{', '}'])

/** Palavras e separadores de uma linha de shell; `$(...)` e crases viram linhas aninhadas. */
export function tokenize(src: string): { words: string[][]; nested: string[] } {
  const words: string[][] = [[]]
  const nested: string[] = []
  let cur = ''
  let has = false
  const push = () => {
    if (has) words[words.length - 1].push(cur)
    cur = ''
    has = false
  }
  const split = () => {
    push()
    if (words[words.length - 1].length) words.push([])
  }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '\\' && i + 1 < src.length) {
      if (src[i + 1] !== '\n') {
        cur += src[i + 1]
        has = true
      }
      i++
    } else if (ch === "'") {
      const end = src.indexOf("'", i + 1)
      cur += src.slice(i + 1, end < 0 ? src.length : end)
      has = true
      i = end < 0 ? src.length : end
    } else if (ch === '"') {
      let j = i + 1
      while (j < src.length && src[j] !== '"') {
        if (src[j] === '\\' && j + 1 < src.length) j++
        j++
      }
      const inner = src.slice(i + 1, j)
      cur += inner.replace(/\\(.)/g, '$1')
      has = true
      for (const m of inner.matchAll(/\$\(([^)]*)\)|`([^`]*)`/g)) nested.push(m[1] ?? m[2])
      i = j
    } else if (ch === '$' && src[i + 1] === '(') {
      let depth = 1
      let j = i + 2
      while (j < src.length && depth) {
        if (src[j] === '(') depth++
        else if (src[j] === ')') depth--
        j++
      }
      nested.push(src.slice(i + 2, j - 1))
      cur += '$(…)'
      has = true
      i = j - 1
    } else if (ch === '`') {
      const end = src.indexOf('`', i + 1)
      nested.push(src.slice(i + 1, end < 0 ? src.length : end))
      i = end < 0 ? src.length : end
    } else if (ch === '#' && !has) {
      const end = src.indexOf('\n', i)
      i = end < 0 ? src.length : end - 1
    } else if (/\s/.test(ch)) {
      if (ch === '\n') split()
      else push()
    } else {
      const two = src.slice(i, i + 2)
      if (SEPARATORS.has(two)) {
        split()
        i++
      } else if (SEPARATORS.has(ch)) split()
      else if (ch === '>' || ch === '<') {
        // redirecionamento: o alvo não é argumento do comando
        push()
        while (src[i + 1] === '>' || src[i + 1] === '&') i++
      } else {
        cur += ch
        has = true
      }
    }
  }
  push()
  return { words: words.filter((w) => w.length), nested }
}

// --- prefixos que só embrulham outro comando -----------------------------------

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'fish', 'ksh'])
/** Wrapper → quantos argumentos posicionais ele consome antes do comando. */
const WRAPPERS: Record<string, number> = { sudo: 0, doas: 0, nohup: 0, time: 0, command: 0, exec: 0, builtin: 0, nice: 0, xargs: 0, stdbuf: 0, setsid: 0, timeout: 1, 'direnv-exec': 1, then: 0, do: 0, else: 0, '!': 0 }
const RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'yarn', 'pnpm', 'npm', 'bun', 'dotenv', 'op'])

const base = (w: string) => basename(w)

/** Remove wrappers (`env A=1`, `sudo`, `timeout 5`, `pnpm exec`, `npx`…) até o comando real. */
export function unwrap(argv: string[]): string[] {
  let a = argv
  for (let guard = 0; guard < 20 && a.length; guard++) {
    const head = base(a[0])
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0])) a = a.slice(1)
    else if (head === 'env') {
      a = a.slice(1)
      while (a.length && (a[0].startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(a[0]))) a = a.slice(a[0] === '-u' || a[0] === '-C' ? 2 : 1)
    } else if (head in WRAPPERS) {
      a = a.slice(1)
      while (a.length && a[0].startsWith('-')) a = a.slice(1)
      a = a.slice(WRAPPERS[head])
    } else if (RUNNERS.has(head)) {
      a = a.slice(1)
      while (a.length && a[0].startsWith('-')) a = a.slice(a[0] === '--filter' || a[0] === '-F' || a[0] === '-C' || a[0] === '--dir' || a[0] === '--prefix' ? 2 : 1)
      if (['exec', 'dlx', 'run', 'x', '--'].includes(a[0] ?? '')) a = a.slice(1)
      if (head === 'dotenv' || head === 'op') {
        const dd = a.indexOf('--')
        if (dd >= 0) a = a.slice(dd + 1)
      }
    } else return a
  }
  return a
}

/** Argumentos sem as opções (e seus valores, para as opções que sabemos que levam um). */
function positional(args: string[], withValue: Set<string>): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      out.push(...args.slice(i + 1))
      break
    }
    if (a.startsWith('-')) {
      if (withValue.has(a)) i++
      continue
    }
    out.push(a)
  }
  return out
}

const GIT_OPTS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'])
const MAKE_OPTS_WITH_VALUE = new Set(['-C', '-f', '--file', '--makefile', '--directory', '-I', '-o', '-W', '-j', '-l'])
const SUPABASE_OPTS_WITH_VALUE = new Set(['--workdir', '--profile', '--project-ref', '--db-url', '-p', '--password'])

/**
 * Alvos de make negados: os do contrato (`deploy*`, `*prod*`, `sync-vps*`,
 * `seed-skills-prod`) + os do Makefile do nxtapp-vps que mexem na VPS por
 * dependência ou ssh (`full-setup` → `prod`, `setup-hostinger`, `update-service`).
 */
const MAKE_DENY = [/^deploy/, /prod/, /^sync-vps/, /^seed-skills-prod$/, /^full-setup$/, /^setup-hostinger$/, /^update-service$/]
/** `scripts/deploy*.sh` + os scripts de VPS que esses alvos chamam. */
const DEPLOY_SCRIPT = /(^|\/)scripts\/(deploy[^/]*|[^/]*prod[^/]*|setup-hostinger|update)\.sh$/

/** Motivo da negação para um comando simples (já sem wrappers), ou `null`. */
function deniedSimple(argv: string[]): string | null {
  if (!argv.length) return null
  const head = base(argv[0])
  const rest = argv.slice(1)

  if (head === 'git') {
    const pos = positional(rest, GIT_OPTS_WITH_VALUE)
    if (pos[0] === 'push') return 'git push'
    return null
  }
  if (head === 'make' || head === 'gmake') {
    const targets = positional(rest, MAKE_OPTS_WITH_VALUE).filter((t) => !t.includes('='))
    const bad = targets.find((t) => MAKE_DENY.some((re) => re.test(t)))
    return bad ? `make ${bad}` : null
  }
  if (head === 'fly' || head === 'flyctl') {
    const pos = positional(rest, new Set(['-a', '--app', '-c', '--config']))
    return pos[0] === 'deploy' ? `${head} deploy` : null
  }
  if (head === 'supabase') {
    const pos = positional(rest, SUPABASE_OPTS_WITH_VALUE)
    return pos[0] === 'db' && pos[1] === 'push' ? 'supabase db push' : null
  }
  if (head === 'mastra') {
    return positional(rest, new Set())[0] === 'deploy' ? 'mastra deploy' : null
  }
  // scripts/deploy*.sh direto, via shell (`bash scripts/deploy.sh`) ou `source`.
  const script = [argv[0], ...(SHELLS.has(head) || head === 'source' || head === '.' ? positional(rest, new Set(['-o'])).slice(0, 1) : [])].find((w) => DEPLOY_SCRIPT.test(w))
  if (script) return script
  return null
}

/**
 * Comando de deploy/push dentro de uma linha de shell, com o trecho que casou —
 * ou `null`. Desce em `bash -c '…'`, `eval '…'`, `$(…)` e crases.
 */
export function deniedCommand(command: string, depth = 0): string | null {
  if (depth > 6) return null
  const { words, nested } = tokenize(command)
  for (const raw of words) {
    const argv = unwrap(raw)
    if (!argv.length) continue
    const head = base(argv[0])
    if (SHELLS.has(head)) {
      const i = argv.findIndex((a, k) => k > 0 && /^-[a-z]*c[a-z]*$/.test(a))
      if (i > 0 && argv[i + 1] !== undefined) {
        const hit = deniedCommand(argv[i + 1], depth + 1)
        if (hit) return hit
        continue
      }
    }
    if (head === 'ssh') {
      const remote = positional(argv.slice(1), new Set(['-p', '-i', '-l', '-o', '-F', '-J', '-L', '-R', '-D', '-E', '-S', '-W', '-b', '-c', '-m', '-e'])).slice(1)
      const hit = remote.length ? deniedCommand(remote.join(' '), depth + 1) : null
      if (hit) return hit
      continue
    }
    if (head === 'eval') {
      const hit = deniedCommand(argv.slice(1).join(' '), depth + 1)
      if (hit) return hit
      continue
    }
    const hit = deniedSimple(argv)
    if (hit) return hit
  }
  for (const n of nested) {
    const hit = deniedCommand(n, depth + 1)
    if (hit) return hit
  }
  return null
}

// --- escrita fora dos worktrees ------------------------------------------------

const WRITE_TOOLS: Record<string, string> = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' }

const expandHome = (p: string) => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p)

/** Caminho real (symlinks resolvidos) do ancestral mais próximo que existe + o resto. */
function realish(p: string): string {
  let cur = resolve(p)
  const tail: string[] = []
  while (!existsSync(cur)) {
    const up = dirname(cur)
    if (up === cur) break
    tail.unshift(basename(cur))
    cur = up
  }
  try {
    cur = realpathSync(cur)
  } catch {
    /* fica o resolvido */
  }
  return join(cur, ...tail)
}

/** `path` está dentro de algum dos `roots` (ou é um deles)? */
export function isInside(path: string, roots: string[]): boolean {
  const p = realish(path)
  return roots.some((r) => {
    const rel = relative(realish(r), p)
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  })
}

export interface GuardOptions {
  /** Onde a escrita é permitida: os worktrees do trabalho (nunca as mains). */
  writableRoots: () => string[]
  /** Base dos caminhos relativos nas ferramentas de escrita (o `cwd` da sessão). */
  cwd: string
}

/** Motivo da negação de uma chamada de ferramenta, ou `null` (segue o fluxo normal). */
export function checkTool(toolName: string, input: Record<string, unknown>, opts: GuardOptions): string | null {
  if (toolName === 'Bash' || toolName === 'BashOutput' || toolName === 'Monitor') {
    const cmd = typeof input.command === 'string' ? input.command : ''
    const hit = cmd ? deniedCommand(cmd) : null
    return hit ? `${GUARD_PREFIX}: \`${hit}\` (o operador prepara e para — quem faz push/deploy é você). Comando: ${cmd}` : null
  }
  const key = WRITE_TOOLS[toolName]
  if (key) {
    const raw = typeof input[key] === 'string' ? (input[key] as string) : ''
    if (!raw) return null
    const abs = resolve(opts.cwd, expandHome(raw))
    const roots = opts.writableRoots()
    if (!roots.length) return `${GUARD_PREFIX}: escrita em ${abs} — o trabalho ainda não tem worktree (prepare antes de editar).`
    if (!isInside(abs, roots)) return `${GUARD_PREFIX}: escrita fora dos worktrees do trabalho (${abs}). Edite só em: ${roots.join(', ')}`
  }
  return null
}

export function createGuard(opts: GuardOptions): ToolGuard {
  return (toolName, input) => checkTool(toolName, input, opts)
}
