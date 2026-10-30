Mini-repos dos 3 repos NXT para os testes do `nxt-domain` — mesmos caminhos, conteúdo
reduzido. `app` e `mastra` espelham os padrões que os parsers leem (catálogos, passos do
form, builders das preferências, resumo do plano, zod, cadeia `.then()` e dispatch);
`agents` tem skills, evals, benchmarks e `dist/*.skill`. Drift plantado de propósito:
Força p/ Corredores com preferências de musculação, `nxt-lift-iniciante.skill` diferente
entre `agents/dist` e `mastra/specs`, e um `verify.ts` apontando para grader inexistente.
