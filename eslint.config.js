import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
  },
  {
    // A <button> without a type submits the form around it. Say what you mean.
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXOpeningElement[name.name='button']:not(:has(JSXAttribute[name.name='type']))",
          message: 'Give every <button> an explicit type ("button" or "submit"): the default is "submit", which sends the surrounding form.',
        },
      ],
    },
  },
  {
    // These modules deliberately export small helpers next to components.
    files: ['src/components/ui.tsx', 'src/features/tournaments/{TournamentCard,context}.tsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
])
