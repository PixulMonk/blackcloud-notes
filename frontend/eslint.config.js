import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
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

  // Privacy guard for the local-AI code. Prompts contain the user's note text,
  // so AI code must not reach BlackCloud's backend, open any other network
  // channel, or log. The one allowed network caller is provider/ollama.ts.
  {
    files: [
      'src/lib/ai/**/*.{ts,tsx}',
      'src/components/ai/**/*.{ts,tsx}',
      'src/store/useAi*.ts',
    ],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'axios',
              message: 'AI code must not use the backend HTTP client.',
            },
            {
              name: '@/lib/axios',
              message: 'AI code must not use the backend HTTP client.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map(
          (name) => ({
            name,
            message:
              'Model requests go through src/lib/ai/provider/ollama.ts only.',
          }),
        ),
      ],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].map((object) => ({
          object,
          property: 'fetch',
          message:
            'Model requests go through src/lib/ai/provider/ollama.ts only.',
        })),
        {
          object: 'navigator',
          property: 'sendBeacon',
          message: 'AI code must not send data anywhere.',
        },
      ],
    },
  },
  {
    files: ['src/lib/ai/provider/ollama.ts'],
    rules: { 'no-restricted-globals': 'off', 'no-restricted-properties': 'off' },
  },
])
