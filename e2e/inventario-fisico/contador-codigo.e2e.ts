import { test, expect } from '@playwright/test';
import { enElNivel1, esCruzada, KINDER, ORIGEN, servidorDelContador } from './apoyo/contador-falso';

/**
 * `[ICR.Z1.17]` **El código no existe o marca otro producto** — la pantalla del contador.
 *
 *  1. «¿No es este producto?»: el código de Ferrero en realidad es un Kinder. Se busca por nombre y se
 *     anota con el producto ELEGIDO y el código ESCANEADO (el código cruzado lo deriva el servidor).
 *  2. «No lo encuentro: anótalo sin nombre»: un código que nadie conoce se anota POR CÓDIGO, en piezas,
 *     y cae en los pendientes por identificar (lo nombra el supervisor). Antes no se anotaba nada y en el
 *     cuadre a cero pasaba a cero: una merma falsa.
 *
 * Corre contra un servidor de la pantalla con el código de este árbol (ver `apoyo/contador-falso.ts`).
 *   CONTADOR_URL=http://[::1]:4300 npx playwright test -c e2e/inventario-fisico/playwright.config.ts contador-codigo
 */
const FERRERO_CODIGO = '8000500003787';
const DESCONOCIDO = '7501234567899';

test.describe('[ICR.Z1.17] código desconocido o equivocado', () => {
  test.beforeAll(async ({ request }) => {
    const vivo = await request.get(ORIGEN, { timeout: 3000 }).then((r) => r.ok()).catch(() => false);
    test.skip(!vivo, `NO MEDIDO: sin servidor de la pantalla en ${ORIGEN}`);
  });
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 390, height: 844 }); });

  test('1 · «¿No es este producto?» → por nombre → se anota el ELEGIDO con el código ESCANEADO', async ({ page }) => {
    const srv = await servidorDelContador(page);
    await enElNivel1(page);
    await page.fill('#ic-code', FERRERO_CODIGO);
    await page.press('#ic-code', 'Enter');
    await expect(page.locator('.ic-prod-linea')).toContainText('Ferrero Rocher 24P');
    await page.getByRole('button', { name: '¿No es este producto?' }).click();
    // La hoja de búsqueda (agente T) se abre con «¿Qué producto es?» y el código escaneado.
    await expect(page.locator('.bp-hoja .bp-titulo')).toHaveText('¿Qué producto es?');
    await expect(page.locator('.bp-hoja .bp-marcado')).toContainText(FERRERO_CODIGO);
    await page.fill('.bp-hoja .bp-input', 'kinder');
    await page.locator('.bp-hoja .bp-renglon', { hasText: 'Kinder Delice' }).first().click();
    await expect(page.locator('.ic-prod-linea')).toContainText('Kinder Delice');
    await page.fill('#ic-qty', '4');
    await page.press('#ic-qty', 'Enter');
    await expect(page.locator('.ic-anotado')).toContainText('Anotado: Kinder Delice');
    await expect.poll(() => srv.capturas.length).toBeGreaterThan(0);
    expect(esCruzada(srv.capturas[0], KINDER.product_id, FERRERO_CODIGO), JSON.stringify(srv.capturas[0])).toBe(true);
    // ⛔ Con product_id NUNCA viaja `barcode` (en folios de inventory ganaría el código equivocado).
    expect(srv.capturas[0]['barcode']).toBeUndefined();
  });

  test('1 · NEGATIVA — sin decir «no es este», la captura NO lleva el código: el instrumento la ve como normal', async ({ page }) => {
    const srv = await servidorDelContador(page);
    await enElNivel1(page);
    await page.fill('#ic-code', FERRERO_CODIGO);
    await page.press('#ic-code', 'Enter');
    await page.fill('#ic-qty', '4');
    await page.press('#ic-qty', 'Enter');
    await expect.poll(() => srv.capturas.length).toBeGreaterThan(0);
    expect(srv.capturas[0]['barcode']).toBeUndefined();
    expect(esCruzada(srv.capturas[0], KINDER.product_id, FERRERO_CODIGO)).toBe(false);
  });

  test('2 · «No lo encuentro: anótalo sin nombre» → se anota POR CÓDIGO, en piezas, y la tarjeta lo dice', async ({ page }) => {
    const srv = await servidorDelContador(page);
    await enElNivel1(page);
    await page.fill('#ic-code', DESCONOCIDO);
    await page.press('#ic-code', 'Enter');
    await expect(page.locator('.bp-hoja .bp-titulo')).toHaveText('¿Qué producto es?');
    await page.locator('.bp-hoja .bp-sin-nombre').click();
    await expect(page.locator('.ic-sin-nombre-unidad')).toContainText('piezas');
    await page.fill('#ic-qty', '12');
    await page.press('#ic-qty', 'Enter');
    await expect(page.locator('.ic-anotado')).toContainText('Anotado sin nombre');
    await expect(page.locator('.ic-anotado')).toContainText('12 piezas en TC06 · nivel 1. El supervisor le pone nombre.');
    await expect.poll(() => srv.capturas.length).toBeGreaterThan(0);
    expect(srv.capturas[0]).toMatchObject({ barcode: DESCONOCIDO, quantity: 12, unit: 'PZA' });
    expect(srv.capturas[0]['product_id']).toBeUndefined();
    // El servidor sólo lo guarda como pendiente si trae `scan_uuid`.
    expect(srv.capturas[0]['scan_uuid']).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('3 · el supervisor ya le puso nombre: sale de la bandeja y la pantalla lo dice en una línea', async ({ page }) => {
    const srv = await servidorDelContador(page, { nombradoPorElSupervisor: 'Kinder Delice caramelo 10P' });
    await enElNivel1(page);
    await page.fill('#ic-code', DESCONOCIDO);
    await page.press('#ic-code', 'Enter');
    await page.locator('.bp-hoja .bp-sin-nombre').click();
    await page.fill('#ic-qty', '12');
    await page.press('#ic-qty', 'Enter');
    await expect(page.locator('.ic-nombrada')).toContainText('El supervisor ya le puso nombre: Kinder Delice caramelo 10P', { timeout: 15000 });
    // El segundo envío fue con el MISMO scan_uuid (idempotente).
    expect(srv.capturas.length).toBeGreaterThanOrEqual(2);
    expect(srv.capturas[1]['scan_uuid']).toBe(srv.capturas[0]['scan_uuid']);
  });

  test('lupa «Buscar»: abre la hoja de búsqueda y lo elegido se puede anotar', async ({ page }) => {
    const srv = await servidorDelContador(page);
    await enElNivel1(page);
    await page.getByRole('button', { name: 'Buscar un producto por nombre' }).click();
    await expect(page.locator('.bp-hoja .bp-titulo')).toHaveText('Buscar producto');
    await page.fill('.bp-hoja .bp-input', 'kinder');
    await page.locator('.bp-hoja .bp-renglon', { hasText: 'Kinder Delice' }).first().click();
    await expect(page.locator('.ic-prod-linea')).toContainText('Kinder Delice');
    await page.fill('#ic-qty', '2');
    await page.press('#ic-qty', 'Enter');
    await expect.poll(() => srv.capturas.length).toBeGreaterThan(0);
    expect(srv.capturas[0]).toMatchObject({ product_id: KINDER.product_id });
    // Una búsqueda normal NO es un código cruzado.
    expect(srv.capturas[0]['scanned_barcode']).toBeUndefined();
  });

  test('3 · NEGATIVA — sin nombre del supervisor, no se dice nada y el escaneo sigue pendiente', async ({ page }) => {
    await servidorDelContador(page);
    await enElNivel1(page);
    await page.fill('#ic-code', DESCONOCIDO);
    await page.press('#ic-code', 'Enter');
    await page.locator('.bp-hoja .bp-sin-nombre').click();
    await page.fill('#ic-qty', '12');
    await page.press('#ic-qty', 'Enter');
    await page.waitForTimeout(2500);
    await expect(page.locator('.ic-nombrada')).toHaveCount(0);
  });

  test('2 · NEGATIVA — sin el botón, un código desconocido no deja anotar nada (el hueco que esto cierra)', async ({ page }) => {
    const srv = await servidorDelContador(page);
    await enElNivel1(page);
    await page.fill('#ic-code', DESCONOCIDO);
    await page.press('#ic-code', 'Enter');
    // Se cierra la hoja sin elegir y se quita el botón de la tarjeta: queda el hueco de antes.
    await page.locator('.bp-hoja .bp-cerrar').click();
    await expect(page.locator('.ic-prod-bad')).toBeVisible();
    await page.evaluate(() => document.querySelector('.ic-sin-nombre-btn')?.remove());
    await expect(page.locator('#ic-qty')).toHaveCount(0);
    await expect(page.locator('.ic-submit')).toHaveCount(0);
    expect(srv.capturas).toHaveLength(0);
  });
});
