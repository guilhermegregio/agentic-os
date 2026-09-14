// views/project.js — detalhe do projeto (#/projects/<nome>?tab=&doc=&sub=): cabeçalho
// com git/kb/grupos e as abas Visão geral, Docs, Contratos, Subprojetos, Comandos e
// Processos. Docs, Comandos e Processos moram nos módulos project-*.js.
import { api, esc, md, shortPath, toast, guard, setCrumb, openSessionDialog, health, openLinks } from '../app.js'
import { enhance, copy } from '../md-enhance.js'
import { sections, toggleFeats } from './plan-contracts.js'
import { activityPill } from './plan-activity.js'
import { pills, gitLine, wireWorktrees } from './projects.js'
import { mountDocs } from './project-docs.js'
import { mountCommands } from './project-commands.js'
import { mountProcs, procRowHtml, procPills, handleProcClick, upDev, isAlive } from './project-procs.js'

const TABS = [
  ['overview', 'Visão geral'],
  ['docs', 'Docs'],
  ['contracts', 'Contratos'],
  ['subprojects', 'Subprojetos'],
  ['commands', 'Comandos'],
  ['procs', 'Processos'],
]

const STATUS_CLS = { done: 'ok', approved: 'acc', 'in-progress': 'warn', 'ready-for-review': 'warn' }
const statusPill = (s) => `<span class="pill ${STATUS_CLS[s] || ''}">${esc(s || '—')}</span>`
const card = (title, n, body, cls = '') =>
  `<section class="card ${cls}"><h2>${esc(title)}${n !== undefined && n !== null && n !== '' ? `<span class="n">${esc(n)}</span>` : ''}</h2>${body}</section>`
const empty = (msg) => `<div class="empty">${esc(msg)}</div>`
const projHref = (n) => `#/projects/${encodeURIComponent(n)}`
/** `2026-09-13` como no índice do kb: data pura fica como veio (Date.parse a leria em UTC e
 * voltaria um dia no Brasil); timestamp vira a data local. */
const fmtDate = (v) => {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v
  const t = typeof v === 'number' ? v : Date.parse(v)
  if (!Number.isFinite(t)) return '—'
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ==========================================================================
// Visão geral
// ==========================================================================
function aboutCard(p) {
  const a = p.about
  if (!a) return card('Sobre', null, empty('sem _project.md na casa e sem README no repo'), 'wide')
  const doc = a.source === 'vault' ? '_project.md' : 'README.md'
  return card(
    'Sobre',
    a.source === 'vault' ? `vault · ${p.home?.vault || ''}` : 'README',
    `${a.title ? `<div class="about-title">${esc(a.title)}</div>` : ''}
     <div class="md">${md(a.md)}</div>
     <div class="row"><button class="btn sm" data-act="readall" data-doc="${esc(doc)}">ler tudo</button></div>`,
    'wide',
  )
}

function relatedCard(p) {
  const r = p.related || {}
  const parts = []
  // a API mantém `<este>#<sub>` como membro; na tela o próprio projeto não aparece
  const groups = (r.groups || []).map((g) => ({ ...g, members: (g.members || []).filter((m) => m.project !== p.name) }))
  if (groups.length)
    parts.push(
      `<h3>Grupos</h3>${groups
        .map(
          (g) => `<div class="rel-group"><span class="pill acc">${esc(g.title || g.name)}</span>
            ${(g.members || []).length ? `<ul class="list">${g.members
              .map((m) => `<li class="link" data-go="${projHref(m.project)}"><span class="t">${esc(m.project)}${m.sub ? `<small>${esc(m.sub)}</small>` : ''}</span></li>`)
              .join('')}</ul>` : '<small class="dim">só este projeto</small>'}</div>`,
        )
        .join('')}`,
    )
  if ((r.projects || []).length)
    parts.push(`<h3>Projetos citados</h3><div class="row">${r.projects.map((n) => `<a class="pill acc" href="${projHref(n)}">${esc(n)}</a>`).join('')}</div>`)
  const plans = r.plans || []
  parts.push(
    `<h3>Planos</h3>${
      plans.length
        ? `<ul class="list">${plans
            .map(
              (pl) => `<li class="link stack" data-go="#/plans/${esc(pl.vault)}/${esc(pl.slug)}"${pl.archived ? ' style="opacity:.75"' : ''}>
              <span class="t">${esc(pl.title || pl.slug)}<small>${esc(pl.vault)}/${esc(pl.slug)}${pl.archived ? ' · arquivado' : ''}</small></span>
              <span class="pills">${statusPill(pl.status)}${pl.archived ? '' : activityPill(pl.activity)}</span></li>`,
            )
            .join('')}</ul>`
        : empty('nenhum plano cita este projeto')
    }`,
  )
  const sess = r.sessions || []
  const agents = r.agents || []
  parts.push(
    `<h3>Agora no repo</h3>${
      sess.length || agents.length
        ? `<ul class="list">${sess
            .map(
              (s) => `<li class="link" data-go="#/s/${esc(s.id)}"><span class="dot ${esc(s.state || 'closed')}"></span>
              <span class="t">${esc(s.title || 'sessão')}<small>sessão web · ${esc(shortPath(s.cwd))}${s.pendingPermissions ? ` · ${s.pendingPermissions} pendente(s)` : ''}</small></span></li>`,
            )
            .join('')}${agents
            .map(
              (a) => `<li><span class="dot ${esc(a.status || 'unknown')}"></span>
              <span class="t">${esc(a.title || 'agente')}<small>herdr · ${esc(shortPath(a.cwd))} · ${esc(a.paneId || '—')}</small></span>
              ${a.paneId ? `<button class="btn sm" data-focus="${esc(a.paneId)}">focar</button>` : ''}</li>`,
            )
            .join('')}</ul>`
        : empty('nenhuma sessão ou agente no repo e worktrees')
    }`,
  )
  return card('Relacionados', null, parts.join(''))
}

function liveProcsCard(p) {
  const rows = (p.procs || []).filter(isAlive)
  const body = rows.length
    ? `<ul class="list procs">${rows
        .slice(0, 5)
        .map((x) => procRowHtml(x, { actions: ['open', 'stop'] }))
        .join('')}</ul>`
    : empty('nada no ar')
  return card('Processos no ar', rows.length || null, `${body}<div class="row"><button class="btn sm" data-tab="procs">ver todos os processos</button></div>`)
}

function overviewHtml(p) {
  return `<div class="act-grid">
    ${aboutCard(p)}
    ${relatedCard(p)}
    ${liveProcsCard(p)}
    <section class="card" data-proj="${esc(p.path)}" data-el="wtcard"><h2>Worktrees</h2><div data-wtbox></div></section>
  </div>`
}

// ==========================================================================
// Contratos
// ==========================================================================
function contractCard(c, plansAll) {
  const secs = c.body ? sections(c.body) : []
  const intro = secs.find((s) => s.heading === null)
  const feats = secs.filter((s) => s.heading !== null)
  const total = feats.reduce((a, s) => a + s.scenarios, 0)
  const startOpen = !(window.innerWidth < 900 && feats.length > 3)
  const planVault = (slug) => (plansAll || []).find((x) => x.slug === slug)?.vault
  const fz = c.frozen
  const frozenPill = fz
    ? `<span class="pill ok" title="${esc(fz.frozenAt || '')}">🧊 congelado · ${esc(fz.plan || '—')} · ${esc(fmtDate(fz.frozenAt))}</span>`
    : '<span class="pill">livre</span>'
  const planPills = (c.plans || [])
    .map((pl) => `<a class="pill acc" href="#/plans/${esc(pl.vault || planVault(pl.slug) || '')}/${esc(pl.slug)}">plano: ${esc(pl.slug)}${pl.archived ? ' (arquivado)' : ''}</a>`)
    .join('')
  return `<section class="card" data-contract="${esc(c.file)}">
    <h2>${esc(c.file)}<span class="n">${feats.length ? `${feats.length} func. · ${total} cenário${total === 1 ? '' : 's'}` : ''}</span></h2>
    <small class="dim">${esc(c.path || '—')}</small>
    <div class="row">${frozenPill}${planPills}${feats.length > 1 ? `<span class="spacer" style="flex:1"></span><button class="btn sm" data-feats="toggle">${startOpen ? 'recolher tudo' : 'expandir tudo'}</button>` : ''}</div>
    ${intro && intro.text.trim() ? `<div class="md intro">${md(intro.text)}</div>` : ''}
    ${feats
      .map(
        (s) => `<details class="feat"${startOpen ? ' open' : ''}>
        <summary><span class="t">${esc(s.heading.replace(/^Funcionalidade:\s*/i, ''))}</span>
          <span class="pill">${s.scenarios} cenário${s.scenarios === 1 ? '' : 's'}</span></summary>
        <div class="md">${md(s.text)}</div>
      </details>`,
      )
      .join('')}
  </section>`
}

async function mountContracts(el, p, ctx) {
  el.innerHTML = '<div class="empty">carregando contratos…</div>'
  let rows
  try {
    rows = await api(`/api/projects/${encodeURIComponent(p.name)}/contracts`)
  } catch (err) {
    if (ctx.isCurrent()) el.innerHTML = empty(`contratos indisponíveis: ${err.message}`)
    return
  }
  if (!ctx.isCurrent()) return
  el.innerHTML = (rows || []).length
    ? `<small class="dim contracts-note">contratos da casa (<code>behaviors/*.feature.md</code>) — congelar e descongelar é no console de planos</small>${rows.map((c) => contractCard(c, p.related?.plans)).join('')}`
    : `<div class="card">${empty(p.home ? 'nenhum contrato em behaviors/' : 'sem casa no vault — sem contratos')}</div>`
  await enhance(el)
}

// ==========================================================================
// Subprojetos
// ==========================================================================
const KIND_TITLE = { app: 'Apps', package: 'Packages', other: 'Outros' }

function subRowHtml(s, procs) {
  // processo gerenciado vivo do subprojeto (pela porta ou pelo nome) manda no estado;
  // sem ele, um protótipo externo no ar na mesma porta ainda conta como "no ar"
  const managed = procs.find((x) => !x.external && isAlive(x) && ((s.port && x.port === s.port) || x.subproject === s.name))
  const ext = !managed && s.port ? procs.find((x) => x.external && x.port === s.port && x.status === 'up') : null
  const pl = []
  if (s.missing) pl.push('<span class="pill err" title="registrado no kb, mas a pasta não existe">ausente</span>')
  else if (!s.registered) pl.push('<span class="pill warn" title="existe no disco, não está no registro do kb">fora do kb</span>')
  if (managed) pl.push(procPills(managed))
  else if (ext) pl.push(`<span class="pill ok">no ar :${esc(s.port)}</span>`)
  else if (s.port) pl.push(`<span class="pill">:${esc(s.port)}</span>`)
  const upPort = managed ? (managed.status === 'up' ? managed.port : null) : ext ? s.port : null
  const canUp = (s.scripts || []).concat(s.targets || []).some((x) => /^(dev|serve)$/.test(x))
  const btns = s.missing
    ? ''
    : `<button class="btn sm" data-new="${esc(s.path)}">sessão</button>
       <button class="btn sm" data-act="subcmds" data-sub="${esc(s.root)}">comandos</button>
       ${upPort ? openLinks(upPort) : managed || !canUp ? '' : `<button class="btn sm primary" data-act="subup" data-sub="${esc(s.name)}">subir</button>`}`
  return `<li class="stack sub${s.missing ? ' off' : ''}">
    <span class="t">${esc(s.name)}<small class="mono">${esc(s.root)}</small>${(s.deps || []).length ? `<small>→ ${esc(s.deps.join(', '))}</small>` : ''}</span>
    ${pl.length ? `<span class="pills">${pl.join('')}</span>` : ''}
    ${btns ? `<span class="acts">${btns}</span>` : ''}
  </li>`
}

function mountSubprojects(el, p, ctx, { goCommands }) {
  let ws = null
  let procs = []
  let scanLog = ''

  const paint = () => {
    if (!ctx.isCurrent()) return
    const subs = ws?.subprojects || []
    const found = subs.filter((s) => !s.missing).length
    const out = subs.filter((s) => !s.missing && !s.registered).length
    const missing = subs.filter((s) => s.missing).length
    const groups = ['app', 'package', 'other'].map((k) => [k, subs.filter((s) => (s.kind || 'other') === k)]).filter(([, r]) => r.length)
    el.innerHTML = `<section class="card">
        <h2>Descoberta<span class="n">${esc(ws?.tool || '—')}</span></h2>
        <div class="row">
          <span>descoberto via <b>${esc(ws?.tool || '—')}</b> · ${found}${out ? ` · <span class="pill warn">${out} fora do kb</span>` : ''}${missing ? ` <span class="pill err">${missing} ausente${missing === 1 ? '' : 's'}</span>` : ''}</span>
        </div>
        ${ws?.warning ? `<small class="warn-text">${esc(ws.warning)}</small>` : ''}
        <div class="row">
          <button class="btn sm" data-act="wsrefresh">atualizar</button>
          <button class="btn sm${out || missing ? ' primary' : ''}" data-act="kbscan">registrar no kb</button>
        </div>
        ${scanLog ? `<pre data-el="scanlog">${esc(scanLog)}</pre>` : ''}
      </section>
      ${
        groups.length
          ? groups
              .map(([k, rows]) => card(`${KIND_TITLE[k]} (${rows.length})`, null, `<ul class="list subs">${rows.map((s) => subRowHtml(s, procs)).join('')}</ul>`))
              .join('')
          : `<div class="card">${empty('nenhum subprojeto encontrado')}</div>`
      }`
  }

  let follow = null
  let stopped = false
  const load = async (refresh = false) => {
    if (!ws) el.innerHTML = '<div class="empty">descobrindo subprojetos…</div>'
    try {
      ;[ws, procs] = await Promise.all([
        api(`/api/projects/${encodeURIComponent(p.name)}/workspace${refresh ? '?refresh=1' : ''}`),
        api(`/api/procs?project=${encodeURIComponent(p.name)}`).catch(() => []),
      ])
    } catch (err) {
      if (ctx.isCurrent() && !stopped) el.innerHTML = empty(`descoberta falhou: ${err.message}`)
      return
    }
    if (stopped) return
    paint()
    // algo subindo: acompanha a cada 2 s até sair de `iniciando` (dev server leva segundos)
    clearTimeout(follow)
    if (procs.some((x) => !x.external && x.status === 'starting')) follow = setTimeout(() => ctx.isCurrent() && !stopped && void load(), 2000)
  }
  const stop = () => {
    stopped = true
    clearTimeout(follow)
  }
  ctx.onLeave(stop)

  const onClick = async (e) => {
    const b = e.target.closest('[data-act]')
    if (!b) return false
    const act = b.dataset.act
    if (act === 'wsrefresh') {
      b.disabled = true
      b.textContent = 'atualizando…'
      await load(true)
      return true
    }
    if (act === 'kbscan') {
      const ok = confirm(
        `registrar os subprojetos de ${p.name} no kb?\n\nRoda "kb project scan ${p.name}", que grava .graphifyignore e graphify-out/.gitignore em cada subprojeto.`,
      )
      if (!ok) return true
      b.disabled = true
      b.textContent = 'registrando…'
      const r = await guard(() => api(`/api/projects/${encodeURIComponent(p.name)}/kb/scan`, { method: 'POST' }))
      if (r) {
        toast(r.ok ? 'registro do kb atualizado' : 'kb project scan falhou', r.ok ? 'ok' : 'err')
        scanLog = Array.isArray(r.log) ? r.log.join('\n') : String(r.log || '')
      }
      await load(true)
      return true
    }
    if (act === 'subcmds') return goCommands(b.dataset.sub), true
    if (act === 'subup') {
      b.disabled = true
      const r = await upDev(p.name, b.dataset.sub)
      if (r) await load()
      else b.disabled = false
      return true
    }
    return false
  }

  void load()
  return { onClick, stop }
}

// ==========================================================================
// Tela
// ==========================================================================
export async function render(root, params, ctx) {
  const name = params.name
  const q = new URLSearchParams(params.query || '')
  let tab = q.get('tab') || 'overview'
  let doc = q.get('doc')
  let sub = q.get('sub')
  setCrumb(name)

  let p
  try {
    p = await api(`/api/projects/${encodeURIComponent(name)}`)
  } catch (err) {
    if (!ctx.isCurrent()) return
    root.innerHTML = `<div class="card"><h2>projeto</h2><p class="dim">${esc(err.status === 404 ? `projeto não encontrado: ${name}` : err.message)}</p>
      <div class="row"><a class="btn sm" href="#/projects">voltar para Projetos</a></div></div>`
    return
  }
  if (!ctx.isCurrent()) return
  const h = await health()

  const hasSubs = Boolean(p.monorepo || Number(p.liveSubprojects) > 0 || (p.subprojects || []).length)
  const tabs = TABS.filter(([k]) => k !== 'subprojects' || hasSubs)
  if (!tabs.some(([k]) => k === tab)) tab = 'overview'

  const syncUrl = () => {
    const u = new URLSearchParams()
    if (tab !== 'overview') u.set('tab', tab)
    if (tab === 'docs' && doc) u.set('doc', doc)
    if (tab === 'commands' && sub) u.set('sub', sub)
    const next = `#/projects/${encodeURIComponent(name)}${u.size ? `?${u}` : ''}`
    if (location.hash !== next) history.replaceState(null, '', next)
  }

  const wt = wireWorktrees(root, ctx)
  let mod = null // módulo da aba corrente: { onClick?, onSubmit?, stop? }

  root.innerHTML = `<div class="proj-head" data-proj="${esc(p.path)}">
      <div class="toolbar"><h1>${esc(p.name)}</h1>${p.exists === false ? '<span class="pill err">ausente</span>' : ''}</div>
      <button class="pathbtn mono" data-copy="${esc(p.path)}" title="tocar copia o caminho">${esc(p.path)}<span class="dim">copiar</span></button>
      <div class="row">${gitLine(p.git)}${pills(p)}</div>
      <div class="row">
        <button class="btn sm primary" data-new="${esc(p.path)}">nova sessão</button>
        <button class="btn sm" data-act="worktrees">worktrees</button>
      </div>
    </div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button data-tab="${k}" role="tab"${k === tab ? ' class="active" aria-selected="true"' : ''}>${l}</button>`).join('')}</div>
    <div data-el="panel"></div>`
  const panel = root.querySelector('[data-el="panel"]')

  const paintPanel = async () => {
    mod?.stop?.()
    mod = null
    syncUrl()
    for (const b of root.querySelectorAll('.tabs [data-tab]')) {
      b.classList.toggle('active', b.dataset.tab === tab)
      b.setAttribute('aria-selected', String(b.dataset.tab === tab))
    }
    root.querySelector('.tabs .active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (tab === 'overview') {
      panel.innerHTML = overviewHtml(p)
      void enhance(panel)
      void wt.load(p.path, panel.querySelector('[data-wtbox]'))
    } else if (tab === 'docs') {
      mod = mountDocs(panel, p.name, ctx, {
        doc,
        onDoc: (rel) => {
          doc = rel
          syncUrl()
        },
      })
    } else if (tab === 'contracts') {
      await mountContracts(panel, p, ctx)
    } else if (tab === 'subprojects') {
      mod = mountSubprojects(panel, p, ctx, { goCommands: (s) => switchTab('commands', { sub: s }) })
    } else if (tab === 'commands') {
      mod = mountCommands(panel, p.name, ctx, { sub, herdr: Boolean(h.herdr), onGoProcs: () => switchTab('procs') })
    } else if (tab === 'procs') {
      mod = mountProcs(panel, p.name, ctx)
    }
  }

  const switchTab = (next, extra = {}) => {
    tab = next
    if ('doc' in extra) doc = extra.doc
    if ('sub' in extra) sub = extra.sub
    return paintPanel()
  }

  /** Recarrega o detalhe (procs vivos, related) e repinta a visão geral. */
  const reloadOverview = async () => {
    const fresh = await api(`/api/projects/${encodeURIComponent(name)}`).catch(() => null)
    if (!fresh || !ctx.isCurrent()) return
    p = fresh
    if (tab === 'overview') await paintPanel()
  }

  await paintPanel()

  root.addEventListener('click', async (e) => {
    // wikilink/lista de docs: o preventDefault tem de sair antes de qualquer await
    if (tab === 'docs' && e.target.closest('[data-doc]') && !e.target.closest('[data-act]')) return void mod?.onClick?.(e)
    const t = e.target.closest('[data-tab]')
    if (t) return void switchTab(t.dataset.tab)
    const cp = e.target.closest('[data-copy]')
    if (cp) return void copy(cp.dataset.copy)
    const nw = e.target.closest('[data-new]')
    if (nw) return void openSessionDialog(nw.dataset.new)
    const focus = e.target.closest('[data-focus]')
    if (focus) {
      const r = await guard(() => api(`/api/agents/${encodeURIComponent(focus.dataset.focus)}/focus`, { method: 'POST' }))
      if (r) toast(r.ok === false ? `herdr não focou ${focus.dataset.focus}` : `pane ${focus.dataset.focus} focado`, r.ok === false ? 'err' : 'ok')
      return
    }
    const feats = e.target.closest('[data-feats]')
    if (feats) return toggleFeats(feats)
    const act = e.target.closest('[data-act]')?.dataset.act
    if (act === 'readall') return void switchTab('docs', { doc: e.target.closest('[data-act]').dataset.doc })
    if (act === 'worktrees') {
      if (tab !== 'overview') await switchTab('overview')
      root.querySelector('[data-el="wtcard"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
      return
    }
    if (tab === 'overview' && (await handleProcClick(e, { reload: reloadOverview }))) return
    if (mod?.onClick && (await mod.onClick(e))) return
    const go = e.target.closest('[data-go]')
    if (go && !e.target.closest('button, a')) location.hash = go.dataset.go
  })
  root.addEventListener('submit', (e) => void mod?.onSubmit?.(e))
}
