import { test, expect } from '@playwright/test';
import { PALETA, SUC } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, contar, escanear, leerLibro, prepararCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * [PDV.SEG] S19 — Reportado el 2026-12-21: la caja dejaba retirar más efectivo del que hay en la gaveta.
 *
 * El turno de la prueba, a mano:
 *   fondo 1 × $500                          =  500.00
 *   ticket: 1 paleta $7.50 en efectivo      →   +7.50
 *   en la gaveta debe haber                 =  507.50
 * Un retiro de $1,000 no cabe; uno de $500 sí. El retiro sigue a ciegas: el rechazo no dice cuánto hay.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
});

const retiros = async (page: import('@playwright/test').Page) => (await leerLibro(page)).filter((e) => e.kind === 'retiro');

test('un retiro de $1,000 con $507.50 en la gaveta se rechaza, sin decir cuánto hay, y no queda en el libro', async ({ page }) => {
  await page.keyboard.press('F8');
  await expect(page.getByText('Retiro de efectivo · conteo ciego')).toBeVisible();
  await contar(page, { '1000': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toHaveText('Ese retiro es mayor que el efectivo que debe haber en la gaveta. Cuenta otra vez lo que vas a retirar (Esc para no retirar).');
  await expect(page.getByText(/507\.50/)).toHaveCount(0);
  expect(await retiros(page)).toEqual([]);
  // Se queda en el conteo, en la primera denominación, para corregir.
  await expect(page.getByText('Retiro de efectivo · conteo ciego')).toBeVisible();
});

test('CONTROL: un retiro de $500 con $507.50 en la gaveta sí se registra', async ({ page }) => {
  await page.keyboard.press('F8');
  await contar(page, { '500': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toHaveText('Retiro R-0001 por $500.00 registrado en práctica: entra al corte del turno.');
  expect((await retiros(page)).map((e) => e.payload.monto)).toEqual([500]);
});

test('el segundo retiro cuenta lo ya retirado: tras $500, uno de $20 ya no cabe ($7.50 en la gaveta)', async ({ page }) => {
  await page.keyboard.press('F8');
  await contar(page, { '500': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toHaveText('Retiro R-0001 por $500.00 registrado en práctica: entra al corte del turno.');
  await page.keyboard.press('F8');
  await contar(page, { '20': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toHaveText('Ese retiro es mayor que el efectivo que debe haber en la gaveta. Cuenta otra vez lo que vas a retirar (Esc para no retirar).');
  expect((await retiros(page)).map((e) => e.payload.monto)).toEqual([500]);
});
