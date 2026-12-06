import { randomUUID } from 'node:crypto';
import { defineConfig } from 'vitest/config';
import { aliasDeTsconfig, raizCanonica } from '../../vitest.shared';

export default defineConfig({
  root: raizCanonica(__dirname),
  plugins: [aliasDeTsconfig(__dirname)],
  test: {
    name: 'trade',
    environment: 'node',
    globals: true,
    include: ['src/**/*.spec.ts'],
    passWithNoTests: true,
    // `platform-core` exige JWT_SECRET AL IMPORTARSE (fail-fast a propósito): mismo valor GENERADO que libs/hr.
    env: { JWT_SECRET: `pruebas-${randomUUID()}-${randomUUID()}` },
    coverage: {
      provider: 'v8',
      reportsDirectory: '../../coverage/libs/trade',
    },
  },
});
