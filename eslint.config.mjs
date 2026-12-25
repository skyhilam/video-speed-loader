import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import tseslint from 'typescript-eslint';

const sharedRules = {
  '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
  '@stylistic/semi': ['error', 'always'],
  '@stylistic/comma-dangle': ['error', 'always-multiline'],
  '@stylistic/max-len': ['error', { code: 100, ignoreUrls: true }],
  'no-var': 'error',
  'prefer-const': 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'max-lines': ['error', { max: 150, skipBlankLines: false, skipComments: false }],
  'no-restricted-properties': [
    'error',
    {
      property: 'innerHTML',
      message: '禁止使用 innerHTML，請改用安全 DOM API。',
    },
    {
      property: 'outerHTML',
      message: '禁止使用 outerHTML，請改用安全 DOM API。',
    },
  ],
};

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'video-speed-loader-*/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['**/*.ts', '**/*.mjs', '**/*.js'],
    plugins: {
      '@stylistic': stylistic,
    },
    rules: sharedRules,
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports' },
      ],
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        URL: 'readonly',
        Buffer: 'readonly',
      },
    },
  },
];
