// Quem disparou a geração (plano agentic-nxt-fluxo-do-trabalho, "Testar com este
// trabalho"): só o teste da pessoa conta para validar o trabalho; o que vem com o token
// do assistente (operador) fica marcado como `operator` e não conta.
import type { Context } from 'hono'
import { accessOf, OPERATOR_ID } from '../access/access.js'

export type RunBy = 'human' | 'operator'

/** O pedido veio por socket (`@hono/node-server` põe `env.incoming`)? Sem isso, é `app.request` em processo. */
const viaSocket = (c: Context) => !!(c.env as { incoming?: unknown } | undefined)?.incoming

/**
 * - token do assistente: sempre `operator` (nem o corpo muda isso);
 * - por socket, qualquer outro acesso: `human`;
 * - em processo (uma feature chamando a outra): o `by` que a rota de fora repassou —
 *   sem ele, `operator` (na dúvida, não conta como teste da pessoa).
 */
export function byOf(c: Context, asked?: unknown): RunBy {
  if (accessOf(c)?.mw.principal(c)?.id === OPERATOR_ID) return 'operator'
  if (viaSocket(c)) return 'human'
  return asked === 'human' ? 'human' : 'operator'
}
