import { existsSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { ToolGuard } from '@agentic-os/agent-runtime'
import { defaultRoots, nxtDomainConfig } from '@agentic-os/nxt-domain'

/**
 * Guard de deploy do operador: o operador prepara no worktree e para — quem sobe é o
 * humano. Nega comandos de deploy/push (mesmo disfarçados atrás de `cd x &&`,
 * `bash -c '...'`, `pnpm exec`, `env`, `$(...)`), escrita das ferramentas de edição
 * fora dos worktrees do trabalho e escrita via Bash (redirecionamento, `tee`, `sed -i`,
 * `cp`/`mv`/`rm`…, `git -C <main> commit|checkout|reset…`) na main dos repos NXT. Roda
 * como hook `PreToolUse` e no `canUseTool` do `AgentSession` — vale mesmo para o que
 * os settings já liberam.
 */

export const GUARD_PREFIX = 'negado pelo guard de deploy'

// --- tokenizer de shell (o bastante para achar comandos, não um parser POSIX) ---

const SEPARATORS = new Set(['&&', '||', ';', '|', '|&', '&', '\n', '(', ')', '{', '}'])

/** Um comando simples: as palavras e os alvos de redirecionamento de escrita (`>`, `>>`, `&>`). */
export interface ShellCommand {
  argv: string[]
  writes: string[]
}

/**
 * Palavras e separadores de uma linha de shell; `$(...)` e crases viram linhas aninhadas.
 * `commands` traz, por comando simples, os alvos de `>`/`>>`/`&>`/`>|` (fora do argv);
 * `words` são só os argvs não vazios.
 */
export function tokenize(src: string): { words: string[][]; commands: ShellCommand[]; nested: string[] } {
  const commands: ShellCommand[] = [{ argv: [], writes: [] }]
  const nested: string[] = []
  let cur = ''
  let has = false
  /** A próxima palavra é alvo de redirecionamento: de escrita (`out`) ou de leitura (`in`, descartada). */
  let redirect: 'out' | 'in' | false = false
  const push = () => {
    if (has && redirect !== 'in') (redirect ? commands[commands.length - 1].writes : commands[commands.length - 1].argv).push(cur)
    if (has) redirect = false
    cur = ''
    has = false
  }
  const split = () => {
    push()
    redirect = false
    const last = commands[commands.length - 1]
    if (last.argv.length || last.writes.length) commands.push({ argv: [], writes: [] })
  }
  /** `>` em `i`: consome `>>`, `>|` e `>&N` (duplicação de fd não tem alvo); devolve o novo `i`. */
  const writeRedirect = (i: number) => {
    // `2>`: o número é o fd, não um argumento
    if (/^\d+$/.test(cur)) {
      cur = ''
      has = false
    } else push()
    while (src[i + 1] === '>' || src[i + 1] === '|') i++
    if (src[i + 1] === '&') {
      i++
      if (/[\d-]/.test(src[i + 1] ?? '')) {
        while (/[\d-]/.test(src[i + 1] ?? '')) i++
        return i
      }
    }
    redirect = 'out'
    return i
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
    } else if (ch === '&' && src[i + 1] === '>') {
      // `&>arquivo` / `&>>arquivo`: stdout+stderr para o arquivo
      push()
      i = writeRedirect(i + 1)
    } else {
      const two = src.slice(i, i + 2)
      if (SEPARATORS.has(two)) {
        split()
        i++
      } else if (SEPARATORS.has(ch)) split()
      else if (ch === '>') i = writeRedirect(i)
      else if (ch === '<') {
        // redirecionamento de entrada: o alvo é só lido (sai do argv)
        push()
        while (src[i + 1] === '<' || src[i + 1] === '&') i++
        redirect = 'in'
      } else {
        cur += ch
        has = true
      }
    }
  }
  push()
  const filled = commands.filter((c) => c.argv.length || c.writes.length)
  return { words: filled.filter((c) => c.argv.length).map((c) => c.argv), commands: filled, nested }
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

// --- escrita via Bash na main dos repos NXT -------------------------------------

/** Um destino de escrita achado num comando de shell: o caminho absoluto e o trecho. */
export interface ShellWrite {
  path: string
  via: string
}

const expandVars = (p: string) => p.replace(/^\$\{?HOME\}?(?=\/|$)/, homedir())
const at = (cwd: string, p: string) => resolve(cwd, expandHome(expandVars(p)))

/** Subcomandos do git que mexem no working tree, no índice ou nas refs do repo. */
const GIT_WRITE = new Set(['add', 'am', 'apply', 'checkout', 'cherry-pick', 'clean', 'commit', 'merge', 'mv', 'pull', 'rebase', 'reset', 'restore', 'revert', 'rm', 'stash', 'switch', 'tag', 'worktree', 'branch', 'update-ref', 'init'])
/** Formas só de leitura de subcomandos de `GIT_WRITE`. */
const GIT_READ_ONLY: Record<string, (rest: string[]) => boolean> = {
  stash: (r) => ['list', 'show'].includes(r[0] ?? ''),
  worktree: (r) => r[0] === 'list',
  branch: (r) => r.every((a) => a.startsWith('-') && !/^-(-delete|-move|-copy|-force|[dDmMcCf])/.test(a)) || r.some((a) => a === '--list' || a === '-l' || a === '--show-current'),
  tag: (r) => r.length === 0 || r.some((a) => a === '-l' || a === '--list'),
}

/** Repo em que o git roda (`-C` acumulado, `--work-tree`/`--git-dir`) e o subcomando. */
function gitTarget(rest: string[], cwd: string): { dir: string; sub: string | undefined; args: string[] } {
  let dir = cwd
  let i = 0
  for (; i < rest.length; i++) {
    const a = rest[i]
    if (a === '-C') dir = at(dir, rest[++i] ?? '.')
    else if (a === '--work-tree' || a === '--git-dir') dir = at(dir, rest[++i] ?? '.')
    else if (a.startsWith('--work-tree=') || a.startsWith('--git-dir=')) dir = at(dir, a.slice(a.indexOf('=') + 1))
    else if (GIT_OPTS_WITH_VALUE.has(a)) i++
    else if (!a.startsWith('-')) break
  }
  return { dir, sub: rest[i], args: rest.slice(i + 1) }
}

/** Destinos de `-t DIR` / `--target-directory=DIR` (cp, mv, ln, install). */
function targetDir(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-t' || args[i] === '--target-directory') return args[i + 1]
    if (args[i].startsWith('--target-directory=')) return args[i].slice('--target-directory='.length)
    if (/^-[a-zA-Z]*t$/.test(args[i]) && !args[i].startsWith('--')) return args[i + 1]
  }
  return undefined
}

/** Arquivos que um `sed -i`/`perl -i` reescreve (sem `-i`, nenhum). */
function inPlaceFiles(args: string[]): string[] {
  if (!args.some((a) => a.startsWith('--in-place') || /^-[a-zA-Z]*i/.test(a))) return []
  const pos: string[] = []
  let script = false
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--') {
      pos.push(...args.slice(i + 1))
      break
    }
    if (a === '-e' || a === '-f' || a === '-E' || a === '--expression' || a === '--file') {
      script = true
      i++
    } else if (/^-[a-zA-Z]*[ef]$/.test(a) && !a.startsWith('--')) {
      script = true
      i++
    } else if (a.startsWith('--expression=') || a.startsWith('--file=')) script = true
    else if (a === '-l' || a === '--line-length') i++
    else if (!a.startsWith('-')) pos.push(a)
  }
  return script ? pos : pos.slice(1)
}

/** Opções que levam valor, por comando que escreve arquivo (o resto é flag). */
const WRITE_OPTS_WITH_VALUE: Record<string, string[]> = {
  cp: ['-t', '--target-directory', '-S', '--suffix'],
  mv: ['-t', '--target-directory', '-S', '--suffix'],
  ln: ['-t', '--target-directory', '-S', '--suffix'],
  install: ['-t', '--target-directory', '-S', '--suffix', '-m', '--mode', '-o', '--owner', '-g', '--group'],
  rsync: ['-e', '--rsh', '--exclude', '--include', '--filter', '-f'],
  touch: ['-r', '--reference', '-d', '--date', '-t'],
  mkdir: ['-m', '--mode'],
  truncate: ['-s', '--size', '-r', '--reference'],
  shred: ['-n', '--iterations', '-s', '--size'],
}

/** Caminhos que um comando simples (já sem wrappers) escreve, relativos a `cwd`. */
function simpleWrites(argv: string[], cwd: string): ShellWrite[] {
  const head = base(argv[0])
  const rest = argv.slice(1)
  const pos = () => positional(rest, new Set(WRITE_OPTS_WITH_VALUE[head] ?? []))
  const out = (paths: Array<string | undefined>, via = head) => paths.filter((p): p is string => !!p).map((p) => ({ path: at(cwd, p), via: `${via} ${p}` }))
  switch (head) {
    case 'tee':
      return out(positional(rest, new Set()))
    case 'sed':
    case 'perl':
      return out(inPlaceFiles(rest), `${head} -i`)
    case 'cp':
    case 'install':
    case 'ln':
    case 'rsync': {
      const t = targetDir(rest)
      return out([t ?? pos().at(-1)])
    }
    case 'mv': {
      // mover tira o arquivo da origem: origem e destino são escrita
      const t = targetDir(rest)
      return out([...pos(), t])
    }
    case 'rm':
    case 'rmdir':
    case 'unlink':
    case 'touch':
    case 'mkdir':
    case 'truncate':
    case 'shred':
      return out(pos())
    case 'chmod':
    case 'chown':
    case 'chgrp':
      return out(pos().slice(1))
    case 'dd':
      return out(rest.filter((a) => a.startsWith('of=')).map((a) => a.slice(3)), 'dd of=')
    case 'git': {
      const { dir, sub, args } = gitTarget(rest, cwd)
      if (!sub || !GIT_WRITE.has(sub) || GIT_READ_ONLY[sub]?.(args)) return []
      return [{ path: dir, via: `git ${sub}` }]
    }
    default:
      return []
  }
}

/**
 * Tudo o que uma linha de shell escreve: alvos de `>`/`>>`, `tee`, `sed -i`, `cp`/`mv`/`rm`…
 * e o repo de `git commit|checkout|reset…`. Acompanha `cd` dentro da linha (a partir de
 * `cwd`) e desce em `bash -c`, `eval`, `$(…)` e crases. `ssh` fica de fora (é remoto).
 */
export function shellWrites(command: string, cwd: string, depth = 0): ShellWrite[] {
  if (depth > 6) return []
  const { commands, nested } = tokenize(command)
  const found: ShellWrite[] = []
  let here = cwd
  for (const cmd of commands) {
    for (const w of cmd.writes) if (w !== '/dev/null' && !w.startsWith('/dev/fd/')) found.push({ path: at(here, w), via: `> ${w}` })
    const argv = unwrap(cmd.argv)
    if (!argv.length) continue
    const head = base(argv[0])
    if (head === 'cd' || head === 'pushd') {
      const to = positional(argv.slice(1), new Set())[0]
      if (to !== '-') here = at(here, to ?? '~')
      continue
    }
    if (SHELLS.has(head)) {
      const i = argv.findIndex((a, k) => k > 0 && /^-[a-z]*c[a-z]*$/.test(a))
      if (i > 0 && argv[i + 1] !== undefined) {
        found.push(...shellWrites(argv[i + 1], here, depth + 1))
        continue
      }
    }
    if (head === 'eval') {
      found.push(...shellWrites(argv.slice(1).join(' '), here, depth + 1))
      continue
    }
    if (head === 'ssh') continue
    found.push(...simpleWrites(argv, here))
  }
  for (const n of nested) found.push(...shellWrites(n, here, depth + 1))
  return found
}

export interface GuardOptions {
  /** Onde a escrita é permitida: os worktrees do trabalho (nunca as mains). */
  writableRoots: () => string[]
  /** Base dos caminhos relativos nas ferramentas de escrita (o `cwd` da sessão). */
  cwd: string
  /**
   * Mains dos repos NXT ("no ar"), onde o Bash não pode escrever. Default: as raízes do
   * `nxt-domain` configuradas no boot (`NXTAG_*_REPO`), ou `~/code/<repo>` sem config.
   */
  protectedRoots?: () => string[]
  /**
   * Trava do plano: sem plano aceito, toda escrita é negada (Edit/Write e Bash que
   * escreve, em qualquer lugar); com plano aceito, só nos worktrees dos repos dele.
   * Sem esta opção o guard só cuida de deploy e das mains (comportamento antigo).
   */
  plan?: () => { accepted: boolean; repos: string[]; worktrees: { repo: string; path: string }[] }
}

/** Texto do bloqueio sem plano aprovado (a conversa mostra isso). */
export const NO_PLAN = 'falta o plano aprovado'

function defaultProtectedRoots(): string[] {
  try {
    return Object.values(nxtDomainConfig().roots)
  } catch {
    return Object.values(defaultRoots(join(homedir(), 'code')))
  }
}

/** Primeira escrita do comando que cai numa main protegida e fora dos worktrees, ou `null`. */
export function deniedWrite(command: string, opts: GuardOptions): ShellWrite | null {
  const writes = shellWrites(command, opts.cwd)
  if (!writes.length) return null
  const mains = (opts.protectedRoots ?? defaultProtectedRoots)()
  const roots = opts.writableRoots()
  return writes.find((w) => isInside(w.path, mains) && !isInside(w.path, roots)) ?? null
}

/**
 * A trava do plano para uma lista de destinos de escrita: sem plano aceito, qualquer
 * escrita; com plano aceito, escrita num worktree de repo fora do plano. `null` = segue.
 */
function planDenial(paths: { path: string; via: string }[], opts: GuardOptions): string | null {
  if (!opts.plan || !paths.length) return null
  const p = opts.plan()
  if (!p.accepted) {
    const mains = (opts.protectedRoots ?? defaultProtectedRoots)()
    const w = paths[0]
    const inMain = paths.some((x) => isInside(x.path, mains) && !isInside(x.path, p.worktrees.map((t) => t.path)))
    return `${GUARD_PREFIX}: ${NO_PLAN} — nada é alterado antes do aceite da pessoa (\`${w.via}\` → ${w.path}${inMain ? '; e é escrita na main de um repo NXT' : ''}). Mande o plano (POST /api/works/<id>/plan) e espere a aprovação.`
  }
  for (const x of paths) {
    const wt = p.worktrees.find((t) => isInside(x.path, [t.path]))
    if (wt && !p.repos.includes(wt.repo)) return `${GUARD_PREFIX}: o repo ${wt.repo} não está no plano aprovado (\`${x.via}\` → ${x.path}). O plano aprovado toca só: ${p.repos.join(', ')}.`
  }
  return null
}

/** Worktrees em que o plano aceito deixa escrever (sem trava de plano: todos). */
const allowedRoots = (opts: GuardOptions): string[] => {
  if (!opts.plan) return opts.writableRoots()
  const p = opts.plan()
  const inPlan = new Set(p.worktrees.filter((t) => p.repos.includes(t.repo)).map((t) => t.path))
  return opts.writableRoots().filter((r) => inPlan.has(r))
}

/** Motivo da negação de uma chamada de ferramenta, ou `null` (segue o fluxo normal). */
export function checkTool(toolName: string, input: Record<string, unknown>, opts: GuardOptions): string | null {
  if (toolName === 'Bash' || toolName === 'BashOutput' || toolName === 'Monitor') {
    const cmd = typeof input.command === 'string' ? input.command : ''
    if (!cmd) return null
    const hit = deniedCommand(cmd)
    if (hit) return `${GUARD_PREFIX}: \`${hit}\` (o operador prepara e para — quem faz push/deploy é você). Comando: ${cmd}`
    const locked = planDenial(shellWrites(cmd, opts.cwd), opts)
    if (locked) return `${locked} Comando: ${cmd}`
    const write = deniedWrite(cmd, { ...opts, writableRoots: () => allowedRoots(opts) })
    if (write) {
      const roots = allowedRoots(opts)
      return `${GUARD_PREFIX}: escrita na main de um repo NXT (\`${write.via}\` → ${write.path}). Edite só ${roots.length ? `nos worktrees do trabalho: ${roots.join(', ')}` : 'depois de preparar o worktree do trabalho'}. Comando: ${cmd}`
    }
    return null
  }
  const key = WRITE_TOOLS[toolName]
  if (key) {
    const raw = typeof input[key] === 'string' ? (input[key] as string) : ''
    if (!raw) return null
    const abs = resolve(opts.cwd, expandHome(raw))
    const locked = planDenial([{ path: abs, via: toolName }], opts)
    if (locked) return locked
    const roots = allowedRoots(opts)
    if (!roots.length) return `${GUARD_PREFIX}: escrita em ${abs} — o trabalho ainda não tem worktree (prepare antes de editar).`
    if (!isInside(abs, roots)) return `${GUARD_PREFIX}: escrita fora dos worktrees do trabalho (${abs}). Edite só em: ${roots.join(', ')}`
  }
  return null
}

export function createGuard(opts: GuardOptions): ToolGuard {
  return (toolName, input) => checkTool(toolName, input, opts)
}
