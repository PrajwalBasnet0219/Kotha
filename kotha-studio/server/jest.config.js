/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests', '<rootDir>/src'],
  testMatch: ['**/*.test.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  // Generous ceiling: suites boot an in-memory MongoDB in beforeAll, and a
  // cold binary download on a fresh CI runner must not look like a failure.
  testTimeout: 120000,
  maxWorkers: 1,
  passWithNoTests: true,
  clearMocks: true,
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts', '!src/scripts/**'],
  coverageDirectory: 'coverage',
  moduleNameMapper: {
    '^@kotha/shared$': '<rootDir>/../packages/shared/src/index.ts',
  },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { module: 'CommonJS', esModuleInterop: true, target: 'ES2022' } }],
  },
};
