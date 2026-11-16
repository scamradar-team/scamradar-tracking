/** Configuración de Jest: proyecto "unit" (sin broker) e "integration" (RabbitMQ real). */
const base = { preset: 'ts-jest', testEnvironment: 'node', rootDir: '.' };

module.exports = {
  // El cliente generado por Prisma se excluye: es código generado, no lógica propia.
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/generated/**'],
  coverageThreshold: { global: { lines: 60, statements: 60, functions: 60, branches: 60 } },
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts'] },
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'],
      setupFiles: ['<rootDir>/test/integration/load-env.ts'],
    },
  ],
};
