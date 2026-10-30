// views/project-docs.js — aba Docs do projeto: a casa no vault (`_project.md`, raiz,
// uma seção por pasta; `behaviors/` é a aba Contratos) + README/CLAUDE.md do repo.
// Conteúdo com md() + enhance() (mermaid, highlight); frontmatter vira pills e
// [[wikilinks]] da casa viram link interno (?tab=docs&doc=<rel>).
import { api, esc, md } from '../app.js'
import { enhance } from '../md-enhance.js'

const MAX_BYTES = 512 * 1024
const isMobile = () => window.innerWidth < 1100
const fmtKb = (n) => `${Math.max(1, Math.round(Number(n) / 1024))} KB`

/** Seções da lista: casa (`_project.md` + raiz), uma por pasta, e Repo. */
function groupTree(tree) {
  const rows = (tree || []).filter((d) => !/^behaviors(\/|$)/.test(d.folder || ''))
  const root = rows.filter((d) => !d.folder).sort((a, b) => (a.rel === '_project.md' ? -1 : b.rel === '_project.md' ? 1 : a.rel.localeCompare(b.rel)))
  const folders = new Map()
  for (const d of rows.filter((x) => x.folder).sort((a, b) => a.rel.localeCompare(b.rel))) {
    if (!folders.has(d.folder)) folders.set(d.folder, [])
    folders.get(d.folder).push(d)
  }
  return { root, folders: [...folders.entries()].sort((a, b) => a[0].localeCompare(b[0])) }
}

/** [[alvo]] e [[alvo|alias]] → link interno quando o .md existe na casa; senão texto. */
export function linkWikis(text, tree, project) {
  const byName = new Map()
  for (const d of tree || []) {
    byName.set(d.rel.replace(/\.md$/, '').toLowerCase(), d.rel)
    byName.set(d.rel.split('/').pop().replace(/\.md$/, '').toLowerCase(), d.rel)
  }
  const conv = (chunk) =>
    chunk.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, alias) => {
      const key = target.trim().replace(/#.*$/, '').replace(/\.md$/, '').toLowerCase()
      const rel = byName.get(key) || byName.get(key.split('/').pop())
      const label = (alias || target).trim().replace(/[[\]]/g, '')
      return rel ? `[${label}](#/projects/${encodeURIComponent(project)}?tab=docs&doc=${encodeURIComponent(rel)})` : label
    })
  // não mexe dentro de blocos de código
  return String(text ?? '')
    .split(/(^```[\s\S]*?^```)/m)
    .map((part, i) => (i % 2 ? part : conv(part)))
    .join('')
}

function fmPills(fm) {
  if (!fm) return ''
  const out = []
  if (fm.type) out.push(`<span class="pill acc">${esc(fm.type)}</span>`)
  if (fm.status) out.push(`<span class="pill">${esc(fm.status)}</span>`)
  if (fm.updated) out.push(`<span class="pill" title="updated">atualizado ${esc(fm.updated)}</span>`)
  return out.join('')
}

/**
 * Monta a aba em `el`. `opts.doc` abre direto (deep link); `opts.onDoc(rel)` avisa a
 * view para sincronizar a URL. Devolve { onClick, open }.
 */
export function mountDocs(el, project, ctx, { doc = null, onDoc } = {}) {
  let data = null
  let current = doc
  let seq = 0

  const itemHtml = (d) => {
    const big = (d.size || 0) > MAX_BYTES
    return `<li class="link${d.rel === current ? ' cur' : ''}" data-doc="${esc(d.rel)}">
      <span class="t">${esc(d.title || d.rel)}<small>${esc(d.rel)}</small></span>
      ${big ? `<span class="pill warn" title="acima de 512 KB: não abre">${esc(fmtKb(d.size))}</span>` : d.type ? `<span class="pill">${esc(d.type)}</span>` : ''}
    </li>`
  }

  const listHtml = () => {
    const { root, folders } = groupTree(data.tree)
    const home = data.home
    const cur = [...(data.tree || []), ...(data.repo || [])].find((d) => d.rel === current)
    const repo = (data.repo || [])
      .map((r) =>
        r.exists
          ? `<li class="link${r.rel === current ? ' cur' : ''}" data-doc="${esc(r.rel)}"><span class="t">${esc(r.rel)}<small>repo</small></span></li>`
          : `<li class="off"><span class="t">${esc(r.rel)}<small>não existe no repo</small></span></li>`,
      )
      .join('')
    return `<details class="doclist"${!isMobile() || !current ? ' open' : ''}>
      <summary><span class="t">Documentos${cur ? ` · <b>${esc(cur.title || cur.rel)}</b>` : ''}</span><span class="pill">${(data.tree || []).length + (data.repo || []).filter((r) => r.exists).length}</span></summary>
      ${
        home
          ? `<h3>casa <span class="dim" title="${esc(home.path)}">${esc(home.vault)}</span></h3><ul class="list">${root.map(itemHtml).join('') || '<li class="off"><span class="t">vazia</span></li>'}</ul>
             ${folders.map(([f, rows]) => `<h3>${esc(f)}/</h3><ul class="list">${rows.map(itemHtml).join('')}</ul>`).join('')}`
          : '<p class="empty">sem casa no vault — <code>kb project add</code> cria</p>'
      }
      <h3>Repo</h3><ul class="list">${repo}</ul>
    </details>`
  }

  const paint = () => {
    el.innerHTML = `<div class="docs">${listHtml()}<article class="card doc" data-el="doc"></article></div>`
  }

  const open = async (rel, { push = true } = {}) => {
    current = rel
    if (push) onDoc?.(rel)
    // repinta a lista (item corrente) e fecha a lista no mobile
    const list = el.querySelector('.doclist')
    if (list) list.outerHTML = listHtml()
    const box = el.querySelector('[data-el="doc"]')
    if (!box) return
    const meta = [...(data.tree || []), ...(data.repo || [])].find((d) => d.rel === rel)
    if (!meta) {
      box.innerHTML = `<div class="empty">doc não encontrado: ${esc(rel)}</div>`
      return
    }
    if ((meta.size || 0) > MAX_BYTES) {
      box.innerHTML = `<h2>${esc(meta.title || rel)}</h2><small class="dim">${esc(rel)}</small>
        <div class="empty">arquivo grande demais para abrir aqui (${esc(fmtKb(meta.size))} &gt; 512 KB) — abra no editor.</div>`
      return
    }
    const my = ++seq
    box.innerHTML = '<div class="empty">carregando…</div>'
    let d
    try {
      d = await api(`/api/projects/${encodeURIComponent(project)}/docs?path=${encodeURIComponent(rel)}`)
    } catch (err) {
      if (my === seq && ctx.isCurrent()) box.innerHTML = `<div class="empty">erro: ${esc(err.message)}</div>`
      return
    }
    if (my !== seq || !ctx.isCurrent()) return
    const where = data.repo?.some((r) => r.rel === rel) ? 'repo' : `${data.home?.vault || ''}/${rel}`
    box.innerHTML = `<div class="doc-head">
        <h2>${esc(d.fm?.title || meta.title || rel)}</h2>
        <small class="dim mono" title="${esc(data.home ? `${data.home.path}/${rel}` : rel)}">${esc(where)}</small>
        ${fmPills(d.fm) ? `<div class="row">${fmPills(d.fm)}</div>` : ''}
      </div>
      <div class="md">${md(linkWikis(d.body, data.tree, project))}</div>`
    // links internos (wikilinks) ficam na mesma aba: o sanitize marcou target=_blank
    for (const a of box.querySelectorAll('.md a[href^="#/projects/"]')) {
      a.removeAttribute('target')
      a.removeAttribute('rel')
      a.classList.add('wiki')
      const u = new URLSearchParams(a.getAttribute('href').split('?')[1] || '')
      if (u.get('doc')) a.dataset.doc = u.get('doc')
    }
    await enhance(box)
    if (my === seq && isMobile() && push) box.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const load = async () => {
    el.innerHTML = '<div class="empty">carregando docs…</div>'
    try {
      data = await api(`/api/projects/${encodeURIComponent(project)}/docs`)
    } catch (err) {
      if (ctx.isCurrent()) el.innerHTML = `<div class="empty">docs indisponíveis: ${esc(err.message)}</div>`
      return
    }
    if (!ctx.isCurrent()) return
    const repoOk = (data.repo || []).filter((r) => r.exists)
    if (!data.home && !repoOk.length) {
      el.innerHTML = '<div class="card"><div class="empty">nenhuma doc — crie a casa com <code>kb project add</code></div></div>'
      return
    }
    const all = [...(data.tree || []), ...repoOk]
    if (!current || !all.some((d) => d.rel === current)) {
      const fallback = all.find((d) => d.rel === '_project.md') || all.find((d) => d.rel === 'README.md') || all[0]
      current = doc && !all.some((d) => d.rel === doc) ? doc : fallback?.rel || null
    }
    paint()
    if (current) await open(current, { push: false })
  }

  const onClick = (e) => {
    const d = e.target.closest('[data-doc]')
    if (!d) return false
    e.preventDefault()
    void open(d.dataset.doc)
    return true
  }

  void load()
  return { onClick, open }
}
