import { defineConfig, devices } from '@playwright/test';

/**
 * `[MCP.40.4.1]` Suite e2e de **«Cobrar en Kepler»** en Revisión de pedidos (`/almacen/pedidos/revision`), contra el
 * componente REAL que está en producción.
 *
 * ── Correr ──────────────────────────────────────────────────────────────────
 *   npx playwright test -c e2e/cobrar-kepler/playwright.config.ts
 *
 * ── ⛔ Contra qué apunta, y por qué es seguro ───────────────────────────────
 * El mismo criterio de `e2e/inventario-fisico` (leer su config: ahí está medido cada ajuste): se descarga el **bundle
 * estático de producción**, que es público, y **toda** llamada a `/api` se contesta dentro del navegador. Ninguna
 * petición llega al servidor, y por lo tanto **ninguna llega a Kepler**: el `POST` que cobra lo contesta la propia
 * prueba (`route.fulfill()` no sale a la red) y cualquier otra escritura se bloquea y pone la prueba en rojo.
 *
 * ⚠️ Nivel `[C]`: la API está simulada. Esto NO prueba el guard del servidor, la compuerta ni el escritor — eso lo
 * miden `ticket-kepler.*.spec.ts` y el ensayo con `ROLLBACK` en `md`. Prueba lo que vitest no puede: **qué ve y qué
 * puede tocar la cajera frente a la pantalla que está en prod**, antes del canario.
 *
 * ⛔ Sin `webServer`: levantar el front o el back en local está prohibido (regla 3).
 */
export const SUITE_URL = process.env.SUITE_URL || 'http://192.168.0.222:30080';

export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.e2e\.ts$/,
  outputDir: `${__dirname}/.resultados`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: SUITE_URL,
    // Quien revisa entra desde computadora (medido el 2026-12-06: 111 persona-días contra 32 en celular).
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'block',
    bypassCSP: true,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium' }],
});
