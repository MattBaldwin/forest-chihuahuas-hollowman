// @ts-check
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

/** Packages that must stay deterministic: seeded RNG only (bible Non-Negotiable #7). */
const DETERMINISTIC_PACKAGES = ['packages/sim/**/*.ts', 'packages/worldgen/**/*.ts'];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-e2e/**',
      '**/dist-pages/**',
      '**/dist-perf/**',
      '**/dist*-sourcemaps/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '**/coverage/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      eqeqeq: ['error', 'smart'],
    },
  },
  {
    files: DETERMINISTIC_PACKAGES,
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Math.random is banned in sim/worldgen. Use createRng() from @fch/shared.',
        },
      ],
      // Sim and worldgen run headless on the server and in a Web Worker (bible → Simulation).
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['three', 'three/*', 'postprocessing'],
              message: 'No rendering in sim/worldgen.',
            },
            {
              group: ['react', 'react-dom', 'react/*', 'react-dom/*'],
              message: 'No UI in sim/worldgen.',
            },
            {
              group: ['colyseus', 'colyseus.js', '@colyseus/*'],
              message: 'No networking in sim/worldgen; rooms adapt the sim, not the reverse.',
            },
            {
              group: ['@fch/client', '@fch/server'],
              message: 'sim/worldgen must not depend on apps.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...[
          'window',
          'document',
          'navigator',
          'localStorage',
          'requestAnimationFrame',
          'performance',
        ].map((name) => ({
          name,
          message: `No DOM or wall-clock access (${name}) in sim/worldgen.`,
        })),
      ],
    },
  },
  {
    // The React overlay reads game state through src/state/game-store.ts only (bible → UI).
    files: ['apps/client/src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@fch/sim', '@fch/sim/*'],
              message: 'UI must not touch the sim. Use useGameState()/dispatchIntent().',
            },
            { group: ['three', 'three/*'], message: 'UI is React DOM only; 3D belongs in scenes.' },
          ],
        },
      ],
    },
  },
  prettier,
);
