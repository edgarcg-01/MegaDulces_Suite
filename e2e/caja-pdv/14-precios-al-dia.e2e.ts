import { test, expect } from '@playwright/test';
import { PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, cambiarPrecio, escanear, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * [PDV.AUT.5] Edgar, 2026-12-21: «mientras todo esté sano debe tomar los precios del ODS; cada ticket nuevo detectar
 * los cambios de precios y sólo actualizar los que hayan cambiado».
 *
 * El testigo es el precio que pone la prueba en el «servidor»: la paleta pasa de $7.50 a $8.00. El ticket que ya se
 * cobró conserva $7.50; el siguiente cobra $8.00 sin que la caja baje la lista entera.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

const pedidas = (s: Sim, ruta: string) => s.vistas.filter((v) => v.startsWith('GET ' + ruta + '?')).length;

test('un precio que cambió en el ODS lo cobra el ticket siguiente, sin bajar la lista entera', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await expect(total(page)).toHaveText(mx(7.5));
  cambiarPrecio(sim!, PALETA.clave, 8);
  // La descarga completa del arranque del turno ya terminó: desde aquí no debe haber otra.
  await expect.poll(() => pedidas(sim!, 'kp/precios-todos')).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const completas = pedidas(sim!, 'kp/precios-todos');

  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect.poll(() => sim!.vistas.find((v) => v.startsWith('GET kp/precios-de?')) ?? '').toContain('c=' + PALETA.clave);
  await page.waitForTimeout(500);

  await escanear(page, PALETA.clave);
  await expect(page.locator('.cj-cap b').first()).toHaveText('Ticket P-000002');
  await expect(total(page)).toHaveText(mx(8));
  expect(pedidas(sim!, 'kp/precios-todos')).toBe(completas);
  // El ticket cobrado conserva el precio con que se escaneó.
  const cerrado = (await leerLibro(page)).find((e) => e.kind === 'ticket_cerrado')!;
  expect((cerrado.payload.renglones as { precio_con_impuestos: number }[]).map((r) => r.precio_con_impuestos)).toEqual([7.5]);
});

test('CONTROL: sin cambios, al cerrar el ticket sólo se compara la huella y no se pide ningún producto', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect.poll(() => pedidas(sim!, 'kp/precios-huella')).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  expect(pedidas(sim!, 'kp/precios-de')).toBe(0);
  await escanear(page, PALETA.clave);
  await expect(total(page)).toHaveText(mx(7.5));
});
