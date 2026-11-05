// Trabalho `regras` (mudar, consolidar, alinhar): o contexto do operador, o checklist de
// cópias com o estado no worktree e o critério extra de passo (rules-parity verde no
// worktree para os geradores tocados).
//
// O validador (Apêndice B/D do `validator-prompt.md`) mora no vault-nxt, fora dos
// worktrees, e o guard não deixa o operador escrever lá: ele entra no checklist como
// "atualizar no vault depois do merge" e fica FORA do rules-parity do worktree (o
// leitor roda com `vaultNxt: null`). Senão nenhum trabalho de regras ficaria verde antes
// do merge.
import { compareRules, generator, rulesParity, rulesReader, type Roots } from '@agentic-os/nxt-domain'
import { copyChecklist, ruleRows, sectionOfRow } from '../rules/changes.js'
import type { CopyItem, GeneratorRules } from '../rules/types.js'
import type { RulesCopyState, RulesGate, WorkRecord, WorkRules } from './types.js'

/** O checklist de cópias do trabalho (sem estado). */
export function rulesCopies(r: WorkRules): CopyItem[] {
  if (r.mode === 'mudar') return copyChecklist(r.generator, { mode: 'mudar', changes: r.changes, hasSource: r.hasSource })
  if (r.mode === 'alinhar' && r.rule) {
    const sections = sectionOfRow({ section: r.rule.section })
    const off = new Set(r.rule.copies.map((c) => c.split(':')[0]))
    return copyChecklist(r.generator, { mode: 'alinhar', sections, hasSource: r.hasSource }).filter((c) => c.copy === 'fonte-unica' || off.has(c.copy))
  }
  return copyChecklist(r.generator, { mode: r.mode, hasSource: r.hasSource })
}

/** Estado de cada cópia: arquivo já mudou no worktree do repo (`done`), falta (`todo`) ou é do vault depois do merge. */
export function checklistState(items: CopyItem[], changed: Partial<Record<string, string[]>>): RulesCopyState[] {
  return items.map((c) => ({ ...c, state: c.afterMerge ? 'after-merge' : (changed[c.repo] ?? []).includes(c.path) ? 'done' : 'todo' }))
}

const line = (c: CopyItem) => `- [ ] ${c.repo} · \`${c.path}\`${c.symbol ? ` (${c.symbol})` : ''} — ${c.what}`

/**
 * Contexto do operador para um trabalho `regras`: o change-set em JSON, o checklist de
 * cópias e as instruções (ordem segura, verificações, nada de seed/deploy/push/merge).
 */
export function rulesBrief(w: Pick<WorkRecord, 'id'> & { rules: WorkRules }): string {
  const r = w.rules
  const g = generator(r.generator)
  const items = rulesCopies(r)
  const repos = [...new Set(items.filter((c) => !c.afterMerge).map((c) => c.repo))]
  const inWorktree = items.filter((c) => !c.afterMerge)
  const vault = items.filter((c) => c.afterMerge)
  const head =
    r.mode === 'consolidar'
      ? `## Trabalho de regras: consolidar ${g.label} (${g.id})`
      : r.mode === 'alinhar'
        ? `## Trabalho de regras: alinhar “${r.rule?.name}” em ${g.label} (${g.id})`
        : `## Trabalho de regras: mudar ${g.label} (${g.id})`
  const parts: string[] = [head]

  if (r.mode === 'mudar')
    parts.push(`Mudança (change-set validado contra a main):\n\n\`\`\`json\n${JSON.stringify(r.changes, null, 2)}\n\`\`\``)

  if (r.mode === 'consolidar') {
    parts.push(
      [
        `Criar a fonte única \`skills/${g.skill ?? g.id}/rules.json\` no worktree de nxt-training-agents.`,
        r.draft ? `O rascunho, gerado do script e validado pelo zod (\`ProductRulesSchema\`), está em \`${r.draft}\`: copie para o worktree.` : '',
        'Depois liste **cada divergência** abaixo para a pessoa e pergunte, uma a uma, qual valor vale. **Não decida sozinho**: espere a resposta e só então ajuste a fonte única e as cópias.',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    parts.push(`Divergências entre as cópias na main (${r.divergences?.length ?? 0}):\n\n${(r.divergences ?? []).map((d, i) => `${i + 1}. ${d}`).join('\n') || '(nenhuma)'}`)
  }

  if (r.mode === 'alinhar' && r.rule)
    parts.push(
      [
        `Regra: ${r.rule.section} · ${r.rule.name}`,
        `Valor ${r.hasSource ? 'da fonte única' : 'do script (o gerador ainda não tem fonte única)'}: ${r.rule.value}`,
        `Cópias que precisam mudar:\n${r.rule.copies.map((c) => `- ${c}`).join('\n') || '- (nenhuma)'}`,
        'Leve as cópias ao valor de referência. Se achar que o certo é o valor da cópia, pergunte antes.',
      ].join('\n'),
    )

  parts.push(`Checklist de cópias (uma linha por cópia):\n\n${inWorktree.map(line).join('\n') || '- (nenhuma)'}`)
  if (vault.length)
    parts.push(
      `Atualizar no vault depois do merge (o vault-nxt fica fora dos worktrees e o guard não deixa escrever lá; não bloqueia o rules-parity do worktree — avise a pessoa no fim):\n\n${vault.map(line).join('\n')}`,
    )

  parts.push(
    [
      'Como fazer:',
      `1. Com o plano aprovado, prepare os worktrees só nos repos do checklist: ${repos.join(', ') || '(nenhum)'} (POST /api/works/${w.id}/prepare). Sem plano aprovado ainda (trabalho aberto sem proposta): mande antes o plano em POST /api/works/${w.id}/plan — o change-set em linguagem simples, esses repos e como vai testar — e pare até a pessoa aprovar.`,
      `2. Ordem segura: ${r.hasSource || r.mode === 'consolidar' ? 'fonte única primeiro, depois ' : ''}script → skill → lesão → vídeo → n8n.`,
      `3. Rode \`pnpm verify\` no script tocado (\`packages/${g.script}\` do nxtapp-vps)${g.skill ? ` e os evals da skill \`${g.skill}\`` : ''}.`,
      '4. Se a lista curada mudou: refaça o catálogo de vídeos (`apps/nxt-agents/scripts/build-exercise-catalog.ts`) e reempacote o `.skill` (`dist/*.skill`) — tudo no worktree.',
      '5. Nada de seed, deploy, push ou merge. Commite no worktree.',
      `6. O trabalho só vai para "Sua validação" com o rules-parity verde no worktree para ${g.id}: a tela mostra a cópia que falta.`,
    ].join('\n'),
  )
  return parts.join('\n\n')
}

/** Leitura do rules-parity numa raiz (main ou worktree) para os geradores tocados. */
export type RulesGateFn = (roots: Roots, generators: string[]) => Promise<RulesGate[]>

/**
 * rules-parity como o check do Sync (referência × cópias e, com fonte única, script ×
 * skill), sem o validador do vault. Um gerador por vez (memória).
 */
export const defaultRulesGate: RulesGateFn = async (roots, generators) => {
  const reader = rulesReader(roots, { vaultNxt: null })
  const out: RulesGate[] = []
  for (const id of generators) {
    const label = generator(id).label
    try {
      const p = await rulesParity(reader, id)
      const blockers: string[] = []
      if (p.sourceErrors?.length) blockers.push(`${label}: o rules.json não passa no zod — ${p.sourceErrors[0]}`)
      const rows = ruleRows({ ...p, id, label } as unknown as GeneratorRules)
      for (const copy of p.copies) {
        const n = p.counts[copy]
        const extra = rows.filter((r) => r.extraIn?.includes(copy))
        const bad = (n ? n.diff + n.missing : 0) + extra.length
        if (!bad) continue
        const first = rows.find((r) => r.seals[copy] && r.seals[copy]!.state !== 'ok') ?? extra[0]
        const why = first ? ` — ex.: ${first.rule}${first.seals[copy]?.text ? ` (${first.seals[copy]!.text})` : ''}${first.seals[copy]?.ref ? ` em ${first.seals[copy]!.ref}` : ''}` : ''
        blockers.push(`${label}: falta alinhar a cópia ${copy} (${bad} regra(s))${why}`)
      }
      let svs = 0
      if (p.origin === 'fonte-unica') {
        const c = await reader.copies(id)
        svs = compareRules({ rules: c.script, origin: 'script' }, { script: c.script, skill: c.skill }).divergent
        if (svs) blockers.push(`${label}: script × skill ainda divergem em ${svs} regra(s)`)
      }
      const ok = p.divergent === 0 && !p.sourceErrors?.length && svs === 0
      out.push({ generator: id, ok, divergent: p.divergent + svs, blockers: ok ? [] : blockers.length ? blockers : [`${label}: rules-parity com ${p.divergent} regra(s) divergente(s)`] })
    } catch (e) {
      out.push({ generator: id, ok: false, divergent: 0, blockers: [`${label}: não deu para medir o rules-parity — ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`] })
    }
  }
  return out
}

