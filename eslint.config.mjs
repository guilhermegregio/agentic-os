// ESLint mínimo do workspace: só fronteira entre projetos (@nx/enforce-module-boundaries)
// e o básico do parser TS. Não é formatador — estilo de código não entra aqui.
// Tags vivem em cada project.json: `scope:<produto>` (jarvis, nxt…) ou `scope:shared`,
// e `type:app` ou `type:lib`.
import nx from '@nx/eslint-plugin'
import tseslint from 'typescript-eslint'

export default [
  { ignores: ['**/node_modules/**', '**/.nx/**', 'graphify-out/**', 'apps/jarvis/web/**', '**/dist/**'] },
  ...nx.configs['flat/base'],
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    // o código traz `eslint-disable` para regras do editor que não ligamos aqui
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          allow: [],
          depConstraints: [
            // lib nunca importa app; app nunca importa outro app.
            { sourceTag: 'type:lib', onlyDependOnLibsWithTags: ['type:lib'] },
            { sourceTag: 'type:app', onlyDependOnLibsWithTags: ['type:lib'] },
            // shared é a base: só depende de shared.
            { sourceTag: 'scope:shared', onlyDependOnLibsWithTags: ['scope:shared'] },
            // cada produto: ele mesmo + shared.
            { sourceTag: 'scope:jarvis', onlyDependOnLibsWithTags: ['scope:jarvis', 'scope:shared'] },
            { sourceTag: 'scope:nxt', onlyDependOnLibsWithTags: ['scope:nxt', 'scope:shared'] },
          ],
        },
      ],
    },
  },
]
