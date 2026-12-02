import { test, expect, type Page } from '@playwright/test';
import { enElNivel1, ORIGEN, servidorDelContador } from './apoyo/contador-falso';

/**
 * ⭐⭐ `[ICR.Z1.19]` **Red lenta en las tiendas** (Edgar, 2026-12-02). Cada respuesta de la API llega
 * con retraso (`lento`), como la midió el PM con `arranque-red-lenta.js`.
 *
 * Metas: escanear → ver el producto en ≤ 300 ms con 1.5 s y con 6 s de red (se reconoce en el
 * TELÉFONO); anotar ≤ 300 ms; sin señal y con señal alternando no se pierde ninguna captura; la franja
 * dice «Subiendo…» mientras va en camino. NEGATIVA: con el caché vacío y el servidor tardando 6 s, el
 * escaneo no se congela más de 3 s (se anota y se identifica al subir).
 *
 *   CONTADOR_URL=http://[::1]:4300 npx playwright test -c e2e/inventario-fisico/playwright.config.ts contador-red-lenta
 */
const FERRERO_CODIGO = '8000500003787';
const META_MS = 300;

/** Espera a que el catálogo del teléfono se haya servido y guardado (con red lenta tarda `lento`). */
async function conCatalogo(page: Page, srv: { catalogoServido: boolean }) {
  await expect.poll(() => srv.catalogoServido, { timeout: 20_000 }).toBe(true);
  await expect(page.locator('text=Descargando el catálogo')).toHaveCount(0, { timeout: 20_000 });
  await page.waitForTimeout(300);
}

/** Milisegundos desde el Enter del lector hasta que se ve el producto. */
async function escanearYMedir(page: Page, codigo: string): Promise<number> {
  await page.fill('#ic-code', codigo);
  const t0 = Date.now();
  await page.press('#ic-code', 'Enter');
  await page.locator('.ic-prod-linea').waitFor({ state: 'visible', timeout: 10_000 });
  return Date.now() - t0;
}

test.describe('[ICR.Z1.19] el contador con la red lenta', () => {
  test.beforeAll(async ({ request }) => {
    const vivo = await request.get(ORIGEN, { timeout: 3000 }).then((r) => r.ok()).catch(() => false);
    test.skip(!vivo, `NO MEDIDO: sin servidor de la pantalla en ${ORIGEN}`);
  });
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 390, height: 844 }); });

  for (const lento of [1500, 6000]) {
    test(`con ${lento / 1000} s de red: escanear → producto ≤ ${META_MS} ms y anotar ≤ ${META_MS} ms`, async ({ page }) => {
      test.setTimeout(120_000);
      const srv = await servidorDelContador(page, { lento });
      await enElNivel1(page);
      await conCatalogo(page, srv);
      const ms = await escanearYMedir(page, FERRERO_CODIGO);
      console.log(`[ICR.Z1.19] lento=${lento}: escanear → producto ${ms} ms`);
      expect(ms, `el producto tardó ${ms} ms`).toBeLessThanOrEqual(META_MS);
      await page.fill('#ic-qty', '3');
      const t0 = Date.now();
      await page.press('#ic-qty', 'Enter');
      await page.locator('.ic-anotado').waitFor({ state: 'visible', timeout: 5000 });
      const anotar = Date.now() - t0;
      console.log(`[ICR.Z1.19] lento=${lento}: anotar → «Anotado» ${anotar} ms`);
      expect(anotar).toBeLessThanOrEqual(META_MS);
      // Mientras sube: «Subiendo 1…», nunca «sin subir… Reintentar».
      await expect(page.locator('.ic-net')).toContainText('Subiendo');
      await expect(page.locator('.ic-net-retry')).toHaveCount(0);
      await expect.poll(() => srv.capturas.length, { timeout: lento + 10_000 }).toBe(1);
    });
  }

  test('sin señal y con señal alternando: ninguna captura se pierde', async ({ page }) => {
    test.setTimeout(120_000);
    const srv = await servidorDelContador(page, { lento: 1500 });
    await enElNivel1(page);
    await conCatalogo(page, srv);
    for (const [i, q] of ['2', '5', '7'].entries()) {
      await page.context().setOffline(i % 2 === 0);
      await escanearYMedir(page, i === 1 ? '8000500167106' : FERRERO_CODIGO);
      await page.fill('#ic-qty', q);
      await page.press('#ic-qty', 'Enter');
      await page.locator('.ic-anotado').waitFor({ state: 'visible' });
    }
    await page.context().setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => new Set(srv.capturas.map((c) => c['scan_uuid'])).size, { timeout: 40_000 }).toBe(3);
    expect(srv.capturas.map((c) => c['quantity']).sort()).toEqual([2, 5, 7]);
  });

  test('NEGATIVA — caché vacío y el servidor tarda 6 s: el escaneo no se congela más de 3 s', async ({ page }) => {
    test.setTimeout(120_000);
    const srv = await servidorDelContador(page, { sinCatalogoDelTelefono: true, resolveLento: 6000 });
    await enElNivel1(page);
    await expect.poll(() => srv.catalogoServido, { timeout: 20_000 }).toBe(true);
    await page.fill('#ic-code', FERRERO_CODIGO);
    const t0 = Date.now();
    await page.press('#ic-code', 'Enter');
    await expect(page.locator('.ic-prod-warn')).toContainText('La red está lenta', { timeout: 4000 });
    const ms = Date.now() - t0;
    console.log(`[ICR.Z1.19] caché vacío + servidor 6 s: aviso a los ${ms} ms`);
    expect(ms).toBeLessThanOrEqual(3600);
    // Y se puede anotar igual (por código, se identifica al subir).
    await expect(page.locator('#ic-qty')).toBeVisible();
  });
});
