/** Linha do diff: igual, só em A (removida) ou só em B (adicionada). */
export type DiffLine = { op: '=' | '-' | '+'; text: string; a?: number; b?: number }

/** Diff de linhas por LCS (markdown de treino: centenas de linhas, O(n·m) basta). */
export function diffLines(a: string, b: string): DiffLine[] {
  const x = a.split('\n')
  const y = b.split('\n')
  const n = x.length
  const m = y.length
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) out.push({ op: '=', text: x[i], a: ++i, b: ++j })
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) out.push({ op: '-', text: x[i], a: ++i })
    else out.push({ op: '+', text: y[j], b: ++j })
  }
  while (i < n) out.push({ op: '-', text: x[i], a: ++i })
  while (j < m) out.push({ op: '+', text: y[j], b: ++j })
  return out
}

/** Recolhe trechos iguais longos, deixando `ctx` linhas de contexto em volta das mudanças. */
export function foldEqual(lines: DiffLine[], ctx = 3): (DiffLine | { op: '…'; count: number })[] {
  const keep = lines.map((l, k) => l.op !== '=' || lines.slice(Math.max(0, k - ctx), k + ctx + 1).some((o) => o.op !== '='))
  const out: (DiffLine | { op: '…'; count: number })[] = []
  let skipped = 0
  lines.forEach((l, k) => {
    if (keep[k]) {
      if (skipped) out.push({ op: '…', count: skipped })
      skipped = 0
      out.push(l)
    } else skipped++
  })
  if (skipped) out.push({ op: '…', count: skipped })
  return out
}
