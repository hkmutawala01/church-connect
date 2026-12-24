// ESLint flat config (re-audit: "there is still no lint setup").
// Scope: a pragmatic, CLEAN baseline over the whole workspace —
// typescript-eslint recommended (no type-checked rules, so `pnpm lint`
// stays fast) plus a few deliberate relaxations documented inline.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-scripts/**',
      '**/.next/**',
      '**/node_modules/**',
      '**/.data/**',
      '**/coverage/**',
      'apps/web/src/generated/**',
      'apps/web/next-env.d.ts',
    ],
  },
  ...tseslint.configs.recommended,
  {
    // The codebase predates the linter; this flags hundreds of lines that
    // carry deliberate, commented `any` boundaries (pg rows, JWT payloads).
    // Tighten later — presence and CI gating come first.
    rules: {
      // Register the rule NAME so the codebase's existing
      // `/* eslint-disable @next/next/no-img-element */` pragmas resolve.
      '@next/next/no-img-element': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Test files may use non-null assertions liberally.
    files: ['**/*.test.ts', '**/test/**/*.ts'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
);
