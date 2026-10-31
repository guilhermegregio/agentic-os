import { Link } from 'react-router'
import { Card } from '~/components/ui'
import type { InstructionsReport } from './parsed'

/**
 * Instruções do exercício (técnica/tempo, observações): o que o markdown diz × o que o
 * card do app mostra. Perda aqui é do formato de saída — fica vermelha no Sync
 * (`output-schema`); o preview NÃO completa o card para esconder o problema.
 */
export function InstructionsPanel({ report }: { report: InstructionsReport }) {
  const { lost, hidden } = report
  const ok = !lost.length && !hidden.length
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Instruções do exercício
          <span className={ok ? 'font-mono text-[13px] text-ok' : 'font-mono text-[13px] text-bad'}>{ok ? 'chegam ao card' : `${lost.length + hidden.length} fora do card`}</span>
        </span>
      }
    >
      {ok ? (
        <div className="text-[13px] text-muted-foreground">Nenhuma instrução do markdown ficou fora do card neste dia.</div>
      ) : (
        <div className="space-y-3 text-[13px]">
          {lost.length > 0 && (
            <div>
              <div className="mb-1 font-medium text-bad">✕ {lost.length} técnica(s) do markdown somem no JSON (treino-parser)</div>
              <ul className="space-y-1">
                {lost.map((g) => (
                  <li key={g.line} className="break-words font-mono text-xs text-foreground/85">
                    <span className="text-bad">({g.text})</span> · {g.line.replace(/\s*\([^()]+\)\s*$/, '')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {hidden.length > 0 && (
            <div>
              <div className="mb-1 font-medium text-bad">✕ {hidden.length} exercício(s) com `instructions` que o card não mostra (lê `notes`)</div>
              <ul className="space-y-1">
                {hidden.slice(0, 6).map((h) => (
                  <li key={h.name} className="text-xs text-foreground/85">
                    <b>{h.name}</b>: <span className="text-muted-foreground">{h.instructions}</span>
                  </li>
                ))}
                {hidden.length > 6 && <li className="text-xs text-muted-foreground">+{hidden.length - 6}</li>}
              </ul>
            </div>
          )}
          <Link to="/sync" className="inline-block text-[13px] text-primary hover:underline">
            ver no Sync → Formato de saída × cards do app
          </Link>
        </div>
      )}
    </Card>
  )
}
