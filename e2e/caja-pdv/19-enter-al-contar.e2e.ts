import { test, expect, type Page } from '@playwright/test';
import { AGUA, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, escanear, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * [PDV.SEG] Lo tecleado mientras la caja guarda espera su turno. Al atenderlo, un Enter a menos de un segundo del anterior se
 * tiraba por doble golpe aunque hubiera un número en medio: el conteo se quedaba atrás y el código del lector no entraba
 * (2026-12-24, 2 de 30 corridas del retiro). Las teclas van en la misma vuelta del navegador: así caen siempre al guardar.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const deGolpe = (page: Page, teclas: string[]) => page.evaluate((ks) => {
  for (const key of ks) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}, teclas);

for (const [tecla, titulo] of [['F8', 'Retiro de efectivo · conteo ciego'], ['F7', null]] as const) {
  test(tecla + ' y contar de inmediato: ningún Enter se pierde', async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await abrirTurno(page, { '500': 1 }, '$500.00');
    // $1,000: ninguno · $500: 1 · $200: ninguno → sigue $100
    await deGolpe(page, [tecla, 'Enter', '1', 'Enter', 'Enter']);
    if (titulo) await expect(page.getByText(titulo)).toBeVisible();
    await expect(page.getByPlaceholder('Billetes de $100: cuántas, y Enter')).toBeVisible();
  });
}

test('el lector justo cuando Enter cobra: el producto entra al ticket siguiente, y un doble Enter no cobra dos veces', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, PALETA.clave);
  await page.keyboard.press('F12');
  await teclear(page, '10');
  await deGolpe(page, ['Enter', 'Enter', ...AGUA.clave, 'Enter']);
  await expect(page.locator('.cj-cap b').first()).toHaveText('Ticket P-000002');
  await expect(total(page)).toHaveText(mx(12));
  expect((await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado')).toHaveLength(1);
});
