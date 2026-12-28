import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/*.test.ts'],
  // TypeScript first, so a leftover compiled .js never shadows the source.
  moduleFileExtensions: ['ts', 'js', 'json', 'node'],
  moduleNameMapper: {
    '^@blackcloud/shared/(.*)$': '<rootDir>/../shared/src/$1',
    '^@blackcloud/shared$': '<rootDir>/../shared/src/index.ts',
  },
  globals: {
    'ts-jest': {
      diagnostics: false,
    },
  },
};

export default config;
