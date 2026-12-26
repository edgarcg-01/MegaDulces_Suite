import { test, expect, type Page } from '@playwright/test';
import { PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * `[PDV.SEG]` Ningún ticket se pierde (Edgar, 2026-12-22). Antes, recargar a media venta borraba el ticket en curso: el
 * turno, el folio y los cobrados ya volvían del libro, pero los renglones escaneados no. Ahora el ticket vuelve tal cual.
 *
 * Y lo que no se negocia: un ticket que el libro ya asentó como cobrado NO se cobra otra vez, aunque lo guardado en el
 * equipo diga que estaba a medio cobro (una recarga justo entre que el libro lo asienta y la pantalla lo guarda).
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const CLAVE = 'md.caja.ticket-en-curso.' + SUC;
const cerrados = async (page: Page) => (await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado').map((e) => e.payload.folio);

test('a media venta se recarga y el ticket vuelve con sus productos y su folio; se cobra una sola vez', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, '3*' + PALETA.clave);
  await expect(page.locator('.cj-ticket tbody tr')).toHaveCount(1);

  await abrirCaja(page); // recarga
  await expect(page.getByText('Recuperé el ticket P-000001 que quedó sin cobrar, con 1 producto. Sigue donde ibas.')).toBeVisible();
  await expect(page.getByText('Ticket P-000001', { exact: true })).toBeVisible();
  expect((await filas(page)).map((f) => f[2])).toEqual(['3']);

  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));
  expect(await cerrados(page)).toEqual(['P-000001']);

  await escanear(page, PALETA.clave); // el siguiente cliente
  await expect(page.getByText('Ticket P-000002', { exact: true })).toBeVisible();
});

test('ya cobrado y se recarga: no vuelve (ya está en el libro), no se cobra otra vez, y sigue P-000002', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, '3*' + PALETA.clave);
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));

  expect(await page.evaluate((k) => localStorage.getItem(k), CLAVE)).toBeNull();
  await abrirCaja(page);
  await expect(page.getByText('Ticket P-000002', { exact: true })).toBeVisible();
  expect(await filas(page)).toEqual([]);
  expect(await cerrados(page)).toEqual(['P-000001']);
});

test('guardado «a medio cobro» pero el libro ya lo cobró: no se cobra dos veces', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, '3*' + PALETA.clave);
  // Lo guardado justo antes de cobrar: es lo que quedaría si la recarga cae entre que el libro asienta y la pantalla guarda.
  const antes = await page.evaluate((k) => localStorage.getItem(k), CLAVE);
  expect(antes).not.toBeNull();
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));
  await page.evaluate(([k, v]) => { const t = JSON.parse(v); t.estado = 'cobro'; localStorage.setItem(k, JSON.stringify(t)); }, [CLAVE, antes as string]);

  await abrirCaja(page);
  await expect(page.getByText(/El ticket P-000001 ya estaba cobrado: no se cobra otra vez/)).toBeVisible();
  await expect(page.getByText('Ticket P-000002', { exact: true })).toBeVisible();
  await teclear(page, '50', 'F12'); // aunque la cajera insista, no hay qué cobrar
  expect(await cerrados(page)).toEqual(['P-000001']);
});

test('sin ticket no queda nada guardado', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  expect(await page.evaluate((k) => localStorage.getItem(k), CLAVE)).toBeNull();
  await escanear(page, PALETA.clave);
  expect(await page.evaluate((k) => localStorage.getItem(k), CLAVE)).not.toBeNull();
});
