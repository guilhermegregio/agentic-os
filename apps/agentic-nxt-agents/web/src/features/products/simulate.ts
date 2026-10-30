import type { FlowBranch, FlowNode, Scenario } from './types'

/** Qual ramo do nó o cenário percorre: o primeiro cujo `when` casa com as respostas. */
export function pickBranch(node: FlowNode, s: Scenario): FlowBranch | undefined {
  return node.branches?.find((b) =>
    Object.entries(b.when).every(([k, vals]) => {
      const a = s.answers[k]
      if (a == null) return false
      return Array.isArray(a) ? a.some((v) => vals.includes(v)) : vals.includes(a)
    }),
  )
}

export const runsNode = (node: FlowNode, s: Scenario) => (node.onlyIf ? !!s.flags[node.onlyIf] : true)
