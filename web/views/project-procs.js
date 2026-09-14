// views/project-procs.js — aba Processos do projeto: dev servers e one-shots que o
// Jarvis subiu (status, rede, log, parar, remover) + protótipos de porta fixa
// (`external`). `procRowHtml` e `handleProcClick` também servem a Home.
import { api, esc, toast, guard, relTime, openLinks } from '../app.js'
import { copy } from '../md-enhance.js'

export const ALIVE = new Set(['starting', 'up', 'running'])
export const isAlive = (p) => ALIVE.has(p?.status)

export function fmtDur(ms) {
  const s = Math.max(0, Math.round(Number(ms) / 1000))
  if (!Number.isFinite(s)) return '—'
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`
}

const LOCAL_ONLY = 'só escuta em localhost: adicione --host 0.0.0.0 / --hostname 0.0.0.0'

/** Pills de estado: iniciando · no ar :3000 · rodando · saiu N · parado · fora do ar · rede ✓/✗. */
export function procPills(p) {
  const out = []
  if (p.status === 'starting') out.push('<span class="pill acc"><i class="dot working"></i>iniciando</span>')
  else if (p.status === 'up') out.push(`<span class="pill ok">no ar${p.port ? ` :${esc(p.port)}` : ''}</span>`)
  else if (p.status === 'running') out.push('<span class="pill ok"><i class="dot working"></i>rodando</span>')
  else if (p.status === 'exited')
    out.push(`<span class="pill ${p.exitCode ? 'err' : ''}">saiu${p.exitCode === null || p.exitCode === undefined ? '' : ` ${esc(p.exitCode)}`}${
      p.endedAt && p.startedAt ? ` · ${esc(fmtDur(p.endedAt - p.startedAt))}` : ''
    }</span>`)
  else if (p.status === 'killed') out.push('<span class="pill">parado</span>')
  else if (p.status === 'down') out.push('<span class="pill err">fora do ar</span>')
  else if (!p.planUrl) out.push('<span class="pill" title="estado desconhecido">—</span>')
  if (p.exposed === true) out.push('<span class="pill ok" title="responde no IP público (Tailscale)">rede ✓</span>')
  else if (p.exposed === false) out.push(`<span class="pill warn" title="${esc(LOCAL_ONLY)}">rede ✗</span>`)
  if (p.planUrl) out.push('<span class="pill" title="prototype_url do plano">plano</span>')
  else if (p.external) out.push('<span class="pill" title="protótipo de porta fixa: não foi subido pelo Jarvis">externo</span>')
  return out.join('')
}

/**
 * Uma linha de processo. `actions` escolhe os botões: open (abrir, host-aware),
 * log, stop (parar), rm (remover, só encerrado), up (subir protótipo fora do ar).
 */
export function procRowHtml(p, { actions = ['open', 'log', 'stop', 'rm'], showProject = false } = {}) {
  const has = (a) => actions.includes(a)
  const btns = []
  if (has('open') && (p.status === 'up' || p.url) && (p.port || p.url)) btns.push(openLinks(p.url || p.port))
  if (has('log') && !p.external && p.id) btns.push(`<button class="btn sm" data-pact="log" data-id="${esc(p.id)}">log</button>`)
  if (has('stop') && !p.external && isAlive(p)) btns.push(`<button class="btn sm err" data-pact="stop" data-id="${esc(p.id)}">parar</button>`)
  if (has('rm') && !p.external && p.id && !isAlive(p)) btns.push(`<button class="btn sm" data-pact="rm" data-id="${esc(p.id)}">remover</button>`)
  if (has('up') && p.external && p.status !== 'up' && p.project)
    btns.push(`<button class="btn sm primary" data-pact="up" data-project="${esc(p.project)}" data-sub="${esc(p.subproject || '')}">subir</button>`)
  const where = [showProject && p.project, p.subproject !== p.label && p.subproject, p.startedAt && relTime(p.startedAt)].filter(Boolean).join(' · ')
  return `<li class="proc${isAlive(p) ? '' : ' ended'}" data-proc="${esc(p.id || '')}">
    <span class="t">${esc(p.label || p.cmd || '—')}
      ${p.cmd ? `<small class="mono" title="${esc(p.cmd)}">${esc(p.cmd)}</small>` : ''}
      ${where || p.port ? `<small>${esc(where || `porta ${p.port}`)}</small>` : ''}</span>
    <span class="pills">${procPills(p)}</span>
    ${btns.length ? `<span class="acts">${btns.join('')}</span>` : ''}
  </li>`
}

/** POST /api/procs com o aviso de porta ocupada virando toast (não bloqueia). */
export async function startProc(body) {
  const p = await guard(() => api('/api/procs', { method: 'POST', body }))
  if (!p) return null
  if (p.warning) toast(p.warning, 'err')
  toast(`${body.mode === 'serve' ? 'subindo' : 'rodando'}: ${p.label || body.cmd}`, 'ok')
  return p
}

/** O comando `dev`/`serve` do alvo (subprojeto pelo nome, ou raiz) no catálogo. */
export async function devCommand(project, sub) {
  const cat = await api(`/api/projects/${encodeURIComponent(project)}/commands`)
  const t = (cat?.targets || []).find((x) => (sub ? x.label === sub || x.id === sub : x.id === 'root'))
  if (!t) return null
  const serve = (t.commands || []).filter((c) => c.mode === 'serve' && c.source !== 'preset')
  const pick = serve.find((c) => c.label === 'dev') || serve.find((c) => c.label === 'serve') || serve[0]
  return pick ? { target: t, command: pick } : null
}

/** `subir` sem editar: acha o dev do alvo e manda para o motor de processos. */
export async function upDev(project, sub) {
  let hit
  try {
    hit = await devCommand(project, sub)
  } catch (err) {
    toast(err?.message || String(err), 'err')
    return null
  }
  if (!hit) {
    toast(`nenhum comando dev/serve em ${sub || 'raiz'}`, 'err')
    return null
  }
  return startProc({ project, subproject: sub || undefined, cwd: hit.target.cwd, cmd: hit.command.cmd, mode: 'serve', label: hit.command.label })
}

/**
 * Cliques de parar/remover/subir — Home e aba. `reload()` repinta quem chamou.
 * Devolve true quando tratou o clique.
 */
export async function handleProcClick(e, { reload } = {}) {
  const b = e.target.closest('[data-pact]')
  if (!b) return false
  const id = b.dataset.id
  const act = b.dataset.pact
  if (act === 'stop') {
    b.disabled = true
    const r = await guard(() => api(`/api/procs/${encodeURIComponent(id)}/stop`, { method: 'POST' }), 'processo parado')
    if (r) await reload?.()
    else b.disabled = false
    return true
  }
  if (act === 'rm') {
    const r = await guard(() => api(`/api/procs/${encodeURIComponent(id)}`, { method: 'DELETE' }), 'processo removido')
    if (r) await reload?.()
    return true
  }
  if (act === 'up') {
    b.disabled = true
    const r = await upDev(b.dataset.project, b.dataset.sub)
    b.disabled = false
    if (r) await reload?.()
    return true
  }
  return false
}

// ==========================================================================
// Aba Processos
// ==========================================================================

/**
 * Monta a aba em `el`. Lista com polling de 3 s e um painel de log (um por vez)
 * com refresh de 2 s enquanto o processo vive. Devolve { stop, onClick }.
 */
export function mountProcs(el, project, ctx) {
  let rows = []
  let logId = null
  let logN = 200
  let logTimer = null
  let listTimer = null
  let stopped = false

  el.innerHTML = `<section class="card"><h2>Processos<span class="n" data-el="pcount"></span></h2>
      <small class="dim">subidos pelo Jarvis neste projeto (vivos primeiro) e protótipos de porta fixa</small>
      <div data-el="plist"><div class="empty">carregando…</div></div>
    </section>
    <section class="card proclog" data-el="plog" hidden></section>`
  const listEl = el.querySelector('[data-el="plist"]')
  const logEl = el.querySelector('[data-el="plog"]')

  const paintList = async () => {
    let r
    try {
      r = await api(`/api/procs?project=${encodeURIComponent(project)}`)
    } catch (err) {
      if (!stopped && ctx.isCurrent()) listEl.innerHTML = `<div class="empty">erro: ${esc(err.message)}</div>`
      return
    }
    if (stopped || !ctx.isCurrent()) return
    rows = r || []
    const alive = rows.filter(isAlive).length
    el.querySelector('[data-el="pcount"]').textContent = rows.length ? `${alive} no ar · ${rows.length}` : ''
    listEl.innerHTML = rows.length
      ? `<ul class="list procs">${rows.map((p) => procRowHtml(p, { actions: ['open', 'log', 'stop', 'rm', 'up'] })).join('')}</ul>`
      : '<div class="empty">nenhum processo — suba um pela aba Comandos</div>'
    for (const li of listEl.querySelectorAll('[data-proc]')) li.classList.toggle('cur', li.dataset.proc === logId)
  }

  const paintLog = async () => {
    if (!logId) return
    let p
    try {
      p = await api(`/api/procs/${encodeURIComponent(logId)}?tail=${logN}`)
    } catch (err) {
      if (!stopped && ctx.isCurrent()) logEl.innerHTML = `<div class="empty">log indisponível: ${esc(err.message)}</div>`
      return
    }
    if (stopped || !ctx.isCurrent() || !p || p.id !== logId) return
    const lines = p.log || []
    const pre = logEl.querySelector('pre')
    const atBottom = !pre || pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8
    logEl.innerHTML = `<h2>Log<span class="n">${esc(p.label || p.id)}</span></h2>
      <div class="row">${procPills(p)}<small class="dim">últimas ${lines.length} de ${esc(p.lines ?? lines.length)} linhas${isAlive(p) ? ' · atualiza a cada 2 s' : ''}</small></div>
      <pre class="logtail">${esc(lines.join('\n')) || '(vazio)'}</pre>
      <div class="row">
        ${(p.lines ?? 0) > lines.length ? '<button class="btn sm" data-log="more">mais</button>' : ''}
        <button class="btn sm" data-log="copy">copiar</button>
        <span class="spacer" style="flex:1"></span>
        <button class="btn sm" data-log="close">fechar</button>
      </div>`
    const npre = logEl.querySelector('pre')
    if (atBottom) npre.scrollTop = npre.scrollHeight
    else if (pre) npre.scrollTop = pre.scrollTop
    clearTimeout(logTimer)
    if (isAlive(p)) logTimer = setTimeout(() => void (!document.hidden && paintLog()), 2000)
  }

  const openLog = (id) => {
    logId = id
    logN = 200
    logEl.hidden = false
    logEl.innerHTML = '<div class="empty">carregando log…</div>'
    for (const li of listEl.querySelectorAll('[data-proc]')) li.classList.toggle('cur', li.dataset.proc === id)
    void paintLog().then(() => logEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  }
  const closeLog = () => {
    logId = null
    clearTimeout(logTimer)
    logEl.hidden = true
    for (const li of listEl.querySelectorAll('[data-proc].cur')) li.classList.remove('cur')
  }

  void paintList()
  listTimer = setInterval(() => {
    if (!document.hidden && ctx.isCurrent()) void paintList()
  }, 3000)

  const stop = () => {
    stopped = true
    clearInterval(listTimer)
    clearTimeout(logTimer)
  }
  ctx.onLeave(stop)

  const onClick = async (e) => {
    const lg = e.target.closest('[data-pact="log"]')
    if (lg) {
      openLog(lg.dataset.id)
      return true
    }
    const la = e.target.closest('[data-log]')
    if (la) {
      if (la.dataset.log === 'close') closeLog()
      else if (la.dataset.log === 'copy') void copy(logEl.querySelector('pre')?.textContent || '')
      else if (la.dataset.log === 'more') {
        logN *= 2
        void paintLog()
      }
      return true
    }
    return handleProcClick(e, { reload: paintList })
  }

  return { stop, onClick, openLog, reload: paintList }
}
