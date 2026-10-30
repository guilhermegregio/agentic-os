// views/project-commands.js — aba Comandos do projeto: catálogo por alvo (raiz e
// subprojetos) com scripts do package.json, targets do nx e presets. Cada comando
// sobe (serve) ou roda (run) no motor de processos, pode ser editado antes e
// salvo como preset; `abrir no herdr` joga num pane sem gerência do Jarvis.
import { api, esc, toast, guard, openLinks } from '../app.js'
import { copy } from '../md-enhance.js'
import { startProc, procPills, isAlive, fmtDur } from './project-procs.js'

const SOURCE_PILL = { script: '', nx: 'acc', preset: 'ok' }
const verb = (mode) => (mode === 'serve' ? 'subir' : 'rodar')

/**
 * Monta a aba em `el`. `opts.sub` pré-seleciona o alvo (id = root do subprojeto
 * ou nome); `opts.herdr` liga o botão de pane. Devolve { onClick, onSubmit, stop, select }.
 */
export function mountCommands(el, project, ctx, { sub = null, herdr = false, onGoProcs } = {}) {
  let cat = null
  let targetId = null
  const openForm = new Set() // ids de comando com o form aberto
  const unmanaged = new Set() // ids abertos no herdr nesta visita
  const runs = new Map() // id do comando → { procId, timer }
  let stopped = false

  const target = () => (cat?.targets || []).find((t) => t.id === targetId) || cat?.targets?.[0]
  const findCmd = (id) => (target()?.commands || []).find((c) => c.id === id)

  const rowHtml = (t, c) => {
    const k = esc(c.id)
    return `<li class="cmd stack" data-cmd="${k}">
      <span class="t"><span class="cmd-name">${esc(c.label)}
        <span class="pill ${SOURCE_PILL[c.source] || ''}">${esc(c.source)}</span>
        ${c.port ? `<span class="pill">:${esc(c.port)}</span>` : ''}
        ${unmanaged.has(c.id) ? '<span class="pill warn" title="aberto num pane do herdr: o Jarvis não acompanha">não gerenciado</span>' : ''}</span>
        <code class="cmdline">${esc(c.cmd)}</code></span>
      <span class="acts">
        <button class="btn sm ${c.mode === 'serve' ? 'primary' : ''}" data-cact="exec" data-id="${k}">${verb(c.mode)}</button>
        <button class="btn sm" data-cact="edit" data-id="${k}" aria-expanded="${openForm.has(c.id)}">editar</button>
        ${herdr ? `<button class="btn sm" data-cact="herdr" data-id="${k}" title="roda num pane novo do herdr, sem gerência do Jarvis">abrir no herdr</button>` : ''}
        ${c.source === 'preset' ? `<button class="btn sm err" data-cact="rmpreset" data-id="${k}">remover</button>` : ''}
      </span>
      ${openForm.has(c.id) ? formHtml(t, c) : ''}
      <div class="runout" data-runout="${k}" hidden></div>
    </li>`
  }

  const formHtml = (t, c) => `<form class="cmdform" data-cmdform="${esc(c.id)}">
      <label>comando<textarea name="cmd" rows="2" spellcheck="false" autocapitalize="off">${esc(c.cmd)}</textarea></label>
      <label>cwd<input name="cwd" value="${esc(t.cwd)}" readonly></label>
      <div class="seg" role="group" aria-label="modo">
        <button type="button" data-mode="serve" aria-pressed="${c.mode === 'serve'}">subir · serve</button>
        <button type="button" data-mode="run" aria-pressed="${c.mode !== 'serve'}">rodar · run</button>
      </div>
      <input type="hidden" name="mode" value="${esc(c.mode)}">
      <div class="row">
        <input name="label" placeholder="nome do preset" value="${c.source === 'preset' ? esc(c.label) : ''}" style="flex:1;min-width:140px">
        <button type="button" class="btn sm" data-cact="save" data-id="${esc(c.id)}">salvar preset</button>
      </div>
      <div class="row">
        <button type="submit" class="btn sm primary" data-el="submit">${verb(c.mode)}</button>
        <button type="button" class="btn sm" data-cact="edit" data-id="${esc(c.id)}">cancelar</button>
      </div>
    </form>`

  const paint = () => {
    if (stopped || !ctx.isCurrent()) return
    const t = target()
    if (!t) {
      el.innerHTML = '<div class="empty">nenhum comando — sem package.json, nx ou presets</div>'
      return
    }
    targetId = t.id
    const cmds = t.commands || []
    el.innerHTML = `<div class="chips targets" role="tablist" aria-label="alvo">${cat.targets
      .map((x) => `<button class="chip${x.id === t.id ? ' on' : ''}" data-target="${esc(x.id)}" role="tab" aria-selected="${x.id === t.id}">${esc(x.label)}<b>${(x.commands || []).length}</b></button>`)
      .join('')}</div>
      <section class="card">
        <h2>${esc(t.label)}<span class="n">${cmds.length} comando${cmds.length === 1 ? '' : 's'}</span></h2>
        <small class="dim mono" title="cwd">${esc(t.cwd)}</small>
        ${cat.warning ? `<small class="warn-text">${esc(cat.warning)}</small>` : ''}
        ${cmds.length ? `<ul class="list cmds">${cmds.map((c) => rowHtml(t, c)).join('')}</ul>` : '<div class="empty">nenhum comando neste alvo</div>'}
      </section>`
    for (const [id, r] of runs) if (r.last) paintRun(id, r.last)
  }

  const load = async () => {
    try {
      cat = await api(`/api/projects/${encodeURIComponent(project)}/commands`)
    } catch (err) {
      if (!stopped && ctx.isCurrent()) el.innerHTML = `<div class="empty">catálogo indisponível: ${esc(err.message)}</div>`
      return
    }
    if (sub && !targetId) targetId = (cat.targets || []).find((t) => t.id === sub || t.label === sub)?.id || null
    paint()
  }

  const runBox = (id) => el.querySelector(`[data-runout="${CSS.escape(id)}"]`)

  /** Acompanha inline: serve até ficar no ar; run até sair (com a cauda do log). */
  const paintRun = (cmdId, p) => {
    const box = runBox(cmdId)
    if (!box) return
    box.hidden = false
    const elapsed = p.endedAt && p.startedAt ? p.endedAt - p.startedAt : Date.now() - (p.startedAt || Date.now())
    if (p.mode === 'serve') {
      box.innerHTML = `<div class="row">${procPills(p)}${p.status === 'up' && p.port ? openLinks(p.port) : ''}
        <button class="btn sm" data-cact="goprocs">ver em Processos</button></div>`
      return
    }
    const ended = !isAlive(p)
    box.innerHTML = `<div class="row">${ended ? procPills(p) : `<span class="pill acc"><i class="dot working"></i>rodando · ${esc(fmtDur(elapsed))}</span>`}
        <span class="spacer" style="flex:1"></span>
        <button class="btn sm" data-cact="copylog" data-id="${esc(cmdId)}">copiar</button></div>
      <pre class="logtail">${esc((p.log || []).join('\n')) || '…'}</pre>`
    const pre = box.querySelector('pre')
    pre.scrollTop = pre.scrollHeight
  }

  const follow = (cmdId, procId) => {
    const prev = runs.get(cmdId)
    clearTimeout(prev?.timer)
    const r = { procId, timer: null, last: null, ticks: 0 }
    runs.set(cmdId, r)
    const tick = async () => {
      if (stopped || !ctx.isCurrent()) return
      const p = await api(`/api/procs/${encodeURIComponent(procId)}?tail=60`).catch(() => null)
      if (stopped || !ctx.isCurrent() || runs.get(cmdId) !== r) return
      if (p) {
        r.last = p
        paintRun(cmdId, p)
      }
      r.ticks++
      const done = !p || !isAlive(p) || (p.mode === 'serve' && p.status !== 'starting') || r.ticks > 600
      if (!done) r.timer = setTimeout(tick, 1000)
    }
    void tick()
  }

  const exec = async (c, { cmd = c.cmd, mode = c.mode } = {}) => {
    const t = target()
    const p = await startProc({ project, subproject: t.id === 'root' ? undefined : t.label, cwd: t.cwd, cmd, mode, label: c.label })
    if (p && ctx.isCurrent()) follow(c.id, p.id)
  }

  const onClick = async (e) => {
    const chip = e.target.closest('[data-target]')
    if (chip) {
      targetId = chip.dataset.target
      openForm.clear()
      paint()
      return true
    }
    const seg = e.target.closest('.seg [data-mode]')
    if (seg) {
      const f = seg.closest('form')
      f.mode.value = seg.dataset.mode
      for (const b of f.querySelectorAll('.seg [data-mode]')) b.setAttribute('aria-pressed', String(b === seg))
      f.querySelector('[data-el="submit"]').textContent = verb(seg.dataset.mode)
      return true
    }
    const b = e.target.closest('[data-cact]')
    if (!b) return false
    const act = b.dataset.cact
    if (act === 'goprocs') return onGoProcs?.(), true
    const c = findCmd(b.dataset.id)
    if (!c) return true
    if (act === 'exec') {
      b.disabled = true
      await exec(c)
      b.disabled = false
    } else if (act === 'edit') {
      if (openForm.has(c.id)) openForm.delete(c.id)
      else openForm.add(c.id)
      paint()
      if (openForm.has(c.id)) el.querySelector(`[data-cmdform="${CSS.escape(c.id)}"] textarea`)?.focus()
    } else if (act === 'herdr') {
      const r = await guard(() => api('/api/procs/herdr', { method: 'POST', body: { cwd: target().cwd, cmd: c.cmd } }))
      if (r) {
        toast(`aberto no herdr${r.pane?.paneId ? ` (${r.pane.paneId})` : ''} — não gerenciado`, 'ok')
        unmanaged.add(c.id)
        paint()
      }
    } else if (act === 'rmpreset') {
      if (!confirm(`remover o preset "${c.label}"?`)) return true
      const r = await guard(() => api(`/api/projects/${encodeURIComponent(project)}/commands/presets/${encodeURIComponent(c.id)}`, { method: 'DELETE' }), 'preset removido')
      if (r) await load()
    } else if (act === 'save') {
      const f = b.closest('form')
      // nome/comando vazios vão mesmo assim: o 400 da API vira o toast de erro
      const label = f.label.value.trim()
      const t = target()
      const r = await guard(
        () =>
          api(`/api/projects/${encodeURIComponent(project)}/commands/presets`, {
            method: 'POST',
            body: { cwd: t.cwd, label, cmd: f.cmd.value.trim(), mode: f.mode.value, target: t.id },
          }),
        `preset "${label}" salvo`,
      )
      if (r) {
        openForm.delete(c.id)
        await load()
      }
    } else if (act === 'copylog') {
      void copy(runBox(c.id)?.querySelector('pre')?.textContent || '')
    }
    return true
  }

  const onSubmit = async (e) => {
    const f = e.target.closest('[data-cmdform]')
    if (!f) return false
    e.preventDefault()
    const c = findCmd(f.dataset.cmdform)
    const cmd = f.cmd.value.trim()
    if (!c || !cmd) return true
    const btn = f.querySelector('[data-el="submit"]')
    btn.disabled = true
    await exec(c, { cmd, mode: f.mode.value })
    btn.disabled = false
    return true
  }

  const stop = () => {
    stopped = true
    for (const r of runs.values()) clearTimeout(r.timer)
  }
  ctx.onLeave(stop)
  el.innerHTML = '<div class="empty">carregando catálogo…</div>'
  void load()

  return {
    onClick,
    onSubmit,
    stop,
    select(id) {
      targetId = id
      if (cat) paint()
    },
  }
}
