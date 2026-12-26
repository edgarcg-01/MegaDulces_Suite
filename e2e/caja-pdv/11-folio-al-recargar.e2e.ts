import { test, expect } from '@playwright/test';
import { PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, escanear, leerLibro, prepararCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * `[PDV.SEG]` El folio del ticket sigue al último que anotó la caja. Medido en prod el 2026-12-21: P-000001 trece veces en el
 * mismo equipo de Yurécuaro, porque la caja empezaba en 1 cada vez que se abría. Con folios repetidos, devolver o reimprimir
 * «P-000001» no dice cuál ticket es.
 *
 * A mano: se cobra P-000001, se recarga la caja (mismo equipo, mismo libro) y el siguiente ticket es P-000002, no P-000001.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

async function cobrar(page: import('@playwright/test').Page): Promise<void> {
  await escanear(page, '3*' + PALETA.clave);
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));
}

test('al recargar la caja, el siguiente ticket sigue la numeración: P-000002, no otra vez P-000001', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await cobrar(page);
  const folios = async () => (await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado').map((e) => e.payload.folio);
  expect(await folios()).toEqual(['P-000001']);

  await abrirCaja(page); // recarga: el mismo equipo, el mismo libro
  await expect(page.getByText(/abierto desde .*: sigue vendiendo\./)).toBeVisible();
  await expect(page.getByText('Ticket P-000002')).toBeVisible();
  await cobrar(page);
  expect(await folios()).toEqual(['P-000001', 'P-000002']);
});
