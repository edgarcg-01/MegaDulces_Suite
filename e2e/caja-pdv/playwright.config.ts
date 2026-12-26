import { defineConfig, devices } from '@playwright/test';

/**
 * `[PDV.E2E]` La caja de práctica (`/tienda/caja`) de punta a punta, en un navegador real, contra el componente REAL.
 *
 * ── Correr ──────────────────────────────────────────────────────────────────
 *   npx playwright test -c e2e/caja-pdv/playwright.config.ts
 *   (`E2E_BASE_URL` elige el front; por omisión el de producción, `https://megadulcessuite.com`. En el CI, el bundle
 *    del commit servido con `e2e/inventario-fisico/apoyo/servir-bundle.cjs`.)
 *
 * ⛔ Nada sale de la página hacia la Suite:
 *   · la API va SIMULADA ENTERA (`page.route('**\/api/**')`, `apoyo/simulador.ts`): lo que la prueba no contesta se
 *     aborta y se reclama en `afterEach`; una escritura no contestada se aborta igual;
 *   · el programa local de la caja (`http://127.0.0.1:17411/v1/*`) también es de la prueba: la «impresora» y la
 *     «gaveta» viven en memoria y se pueden descomponer a propósito;
 *   · `serviceWorkers: 'block'`: `page.route` no ve lo que contesta el service worker;
 *   · cualquier otro origen (fuentes, mapas…) se aborta y se anota.
 * Lo único que se baja de verdad es el bundle estático (HTML, JS, CSS), que es público.
 *
 * ⛔ No se usa `webServer`: levantar el front o el back en local está prohibido (CLAUDE.md, «Nunca» 3).
 * ⛔ No se usa el Chromium de la sesión de Edgar (CDP 9333): Playwright lanza el suyo.
 */
export default defineConfig({
  testDir: __dirname,
  testMatch: /.*\.e2e\.ts$/,
  outputDir: `${__dirname}/.resultados`,
  // Cada prueba tiene su contexto (su IndexedDB, su localStorage): pueden ir en paralelo.
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['json', { outputFile: `${__dirname}/.resultados/reporte.json` }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL || 'https://megadulcessuite.com',
    // La caja de mostrador vive en una PC de oficina.
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    // ⚠️ Contra el nodo de la LAN (`http://192.168.0.222:30080`) hace falta, como en `e2e/inventario-fisico`: el servidor
    // manda `upgrade-insecure-requests` y el navegador pediría cada script por https a un puerto que habla http.
    // Contra megadulcessuite.com (https) y contra el bundle del CI (127.0.0.1) NO se apaga la política.
    bypassCSP: /^http:\/\/192\.168\./.test(process.env.E2E_BASE_URL || ''),
  },
  projects: [{ name: 'caja' }],
});
