// ESLint flat config: recommended JS + TypeScript rules; formatting is left to Prettier.
import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// A leading "#" starts a comment in an import pattern, hence the backslash before #src.
const workerCode = ['**/worker/**', '**/worker.ts', '\\#src/**/worker/**', '\\#src/worker.ts']
const panelCode = ['**/ui/**', '**/shell/**', '\\#src/**/ui/**', '\\#src/shell/**']

export default tseslint.config(
  { ignores: ['**/.orca/', '**/.astro/', '**/dist/', '**/node_modules/', 'plans/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // Functions are declared as arrow functions assigned to const.
      'func-style': ['error', 'expression'],
      // Orca loads a plugin without a bundler: at run time only "orca" and relative paths resolve.
      // The #src/* alias exists for the type checker, so it is allowed in `import type` only.
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['\\#src/**'],
              allowTypeImports: true,
              message:
                'Orca resolves only relative paths at run time: use #src/* in `import type` only.',
            },
          ],
        },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The panel and the editor tabs run in a browser: they never import worker code, even for types.
    files: ['apps/plugin/src/**/ui/**', 'apps/plugin/src/shell/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: workerCode,
              message:
                'Panel code must not import worker code: share types through a *.types.ts file.',
            },
          ],
        },
      ],
    },
  },
  {
    // The worker runs in Node on the Orca host: it never imports panel code, even for types.
    files: ['apps/plugin/src/**/worker/**', 'apps/plugin/src/worker.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: panelCode,
              message:
                'Worker code must not import panel code: share types through a *.types.ts file.',
            },
          ],
        },
      ],
    },
  },
  prettier,
)
