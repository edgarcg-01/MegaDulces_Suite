import { test, expect } from '@playwright/test';
import { AGUA, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * [PDV.SEG] S18 — Las teclas que llegan mientras la caja guarda en su libro esperan su turno; no se tiran.
 *
 * Antes de S18, F8 justo después de cobrar (mientras la caja guardaba el ticket) se descartaba sin aviso, y lo que el
 * lector mandaba en ese momento perdía su Enter: el código se quedaba escrito y el producto no entraba. La guarda contra
 * el doble F12 y el doble Enter sigue: la cubren `03-cobros` («dos F12 antes de que el equipo conteste», «doble Enter en
 * el cobro»).
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

test('F8 en el mismo instante en que «10 F12» cobra: abre el retiro, no se pierde', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await page.keyboard.press('F8');
  await expect(page.getByText('Retiro de efectivo · conteo ciego')).toBeVisible();
  // Un solo ticket cobrado: la espera no repitió el cobro.
  expect((await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado')).toHaveLength(1);
});

test('el lector justo cuando «10 F12» cobra: su código y su Enter esperan y empiezan el ticket siguiente', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await page.keyboard.type(AGUA.clave);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cj-cap b').first()).toHaveText('Ticket P-000002');
  await expect(total(page)).toHaveText(mx(12));
  expect((await filas(page)).map((f) => f[0])).toHaveLength(1);
  expect((await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado')).toHaveLength(1);
});
