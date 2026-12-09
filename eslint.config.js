// ESLint flat config: recommended JS + TypeScript rules; formatting is left to Prettier.
import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['**/.orca/', '**/node_modules/', 'plans/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.{js,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // Functions are declared as arrow functions assigned to const.
      'func-style': ['error', 'expression'],
      // Import through the #src/* alias instead of climbing directories.
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['../*'], message: 'Use the #src/* alias.' }] },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  prettier,
)
