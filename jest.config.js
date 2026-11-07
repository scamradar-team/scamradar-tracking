/** Configuración de Jest: proyecto "unit" (sin broker) e "integration" (RabbitMQ real). */
const base = { preset: 'ts-jest', testEnvironment: 'node', rootDir: '.' };

module.exports = {
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts'],
  coverageThreshold: { global: { lines: 60, statements: 60, functions: 60, branches: 60 } },
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    { ...base, displayName: 'integration', testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'] },
  ],
};
