/** Recorta o markdown do treino no `## DIA …(sessionDay=N)` pedido (sem o cabeçalho da semana). */
export function sliceDay(markdown: string, sessionDay: number): string {
  const parts = markdown.split(/^(?=## )/m)
  return parts.find((p) => p.includes(`(sessionDay=${sessionDay})`))?.trimEnd() ?? markdown
}

export function weekHeader(markdown: string): string {
  return markdown.split(/^(?=## )/m)[0].trimEnd()
}

const SECTION_HEADER = { warmup: '### Warmup', workouts: '### Exercícios', mobility: '### Mobility' } as const

/** Recorta a subseção (`### Warmup|Exercícios|Mobility`) de um dia já recortado. */
export function sliceSection(dayMarkdown: string, section: keyof typeof SECTION_HEADER): string {
  const parts = dayMarkdown.split(/^(?=### )/m)
  return parts.find((p) => p.startsWith(SECTION_HEADER[section]))?.trimEnd() ?? ''
}
