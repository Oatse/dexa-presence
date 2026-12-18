import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/**',
    '**/src/generated/**',
    'playwright-report/**',
    'test-results/**',
  ]),
  {
    files: ['**/*.js'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: [
      'apps/*/test/**/*.ts',
      'apps/workforce-service/prisma/**/*.ts',
      'apps/workforce-service/prisma.config.ts',
      'apps/attendance-service/prisma.config.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: ['apps/*/tsconfig.test.json'],
      },
    },
  },
  {
    files: ['tests/e2e/**/*.ts', 'playwright.config.ts'],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: ['tests/e2e/tsconfig.json'],
      },
    },
  },
);
