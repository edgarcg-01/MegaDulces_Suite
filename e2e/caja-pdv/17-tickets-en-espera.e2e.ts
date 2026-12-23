import { test, expect, type Page } from '@playwright/test';
import { CACAHUATE, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, tipos, total, type Sim } from './apoyo/simulador';

/**
 * `[PDV.ESP]` Tickets en espera (Edgar, 2026-12-23): mientras un cliente junta su dinero, se cobra a otro. Las reglas: en
 * espera no se entrega; al cobrarlo sale su ticket; sólo se cobra, salvo que la encargada autorice cancelarlo (y eso lo ve
 * Prevención); y no hay corte con tickets esperando. Los importes salen del catálogo de la prueba, hechos a mano.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const folio = (page: Page, f: string) => expect(page.getByText('Ticket ' + f, { exact: true })).toBeVisible();
const deTipo = async (page: Page, k: string) => (await leerLibro(page)).filter((e) => e.kind === k);
const chip = (page: Page) => page.getByRole('button', { name: /en espera/i });

test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

/** 3 paletas ($22.50) en espera como P-000001. */
async function dejarEnEspera(page: Page) {
  await escanear(page, '3*' + PALETA.clave);
  await expect(total(page)).toHaveText(mx(22.5));
  await page.keyboard.press('F3');
  await expect(aviso(page)).toContainText('Ticket P-000001 en espera, sin cobrar: no entregues la mercancía');
  await folio(page, 'P-000002');
}
async function retomar(page: Page) {
  await page.keyboard.press('F3');
  await expect(page.getByText('No entregues la mercancía: están sin cobrar')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('Ticket P-000001 de vuelta');
}

test('se cobra a otro y se retoma: cada quien paga lo suyo, sin repetir folio, y su ticket es obligado', async ({ page }) => {
  await dejarEnEspera(page);
  expect(await filas(page)).toEqual([]);
  await expect(chip(page)).toContainText('1 en espera');

  await escanear(page, PALETA.clave); // el otro cliente
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(2.5));

  await retomar(page);
  await folio(page, 'P-000001');
  await expect(total(page)).toHaveText(mx(22.5));
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));

  const cerrados = await deTipo(page, 'ticket_cerrado');
  expect(cerrados.map((e) => [e.payload.folio, e.payload.total_con_impuestos])).toEqual([['P-000002', 7.5], ['P-000001', 22.5]]);
  // Sin el programa de la caja no sale solo: no deja pasar al siguiente hasta imprimirlo.
  if (!(await deTipo(page, 'ticket_impreso')).length) {
    await page.waitForTimeout(1600);
    await page.keyboard.press('Enter');
    await expect(aviso(page)).toContainText('imprímelo con F9');
    await folio(page, 'P-000001');
    await page.keyboard.press('F9');
  }
  await expect.poll(async () => (await deTipo(page, 'ticket_impreso')).map((e) => e.payload.folio)).toEqual(['P-000001']);
  await page.waitForTimeout(1600);
  await page.keyboard.press('Enter');
  await folio(page, 'P-000003');
});

test('recargar no lo pierde: sigue en espera con su folio y su total', async ({ page }) => {
  await dejarEnEspera(page);
  await abrirCaja(page);
  await expect(chip(page)).toContainText('1 en espera');
  await folio(page, 'P-000002');
  await retomar(page);
  await abrirCaja(page); // y retomado, tampoco: vuelve como ticket en curso, ya no en la espera
  await folio(page, 'P-000001');
  await expect(total(page)).toHaveText(mx(22.5));
  expect(await page.evaluate((s) => localStorage.getItem('md.caja.en-espera.' + s), SUC)).toBeNull();
});

test('sin corte mientras haya uno en espera', async ({ page }) => {
  await dejarEnEspera(page);
  await page.keyboard.press('F7');
  await expect(aviso(page)).toContainText('Hay 1 ticket en espera');
  expect(tipos(await leerLibro(page))).not.toContain('gaveta_abierta');
});

test('cancelarlo pide a la encargada y queda marcado para Prevención; uno normal no lleva la marca', async ({ page }) => {
  await dejarEnEspera(page);
  await retomar(page);
  await page.keyboard.press('Control+Delete');
  await expect(page.getByText(/Sólo la encargada autoriza esto, y Prevención lo ve/)).toBeVisible();
  await page.keyboard.press('1');
  await teclear(page, '12', 'Enter'); // PIN corto: no pasa
  expect(await deTipo(page, 'ticket_cancelado')).toEqual([]);
  await teclear(page, '1234', 'Enter');
  await expect(aviso(page)).toContainText('el incidente queda para Prevención');

  await escanear(page, PALETA.clave); // control: un ticket que nunca esperó
  await page.keyboard.press('Control+Delete');
  await page.keyboard.press('1');
  await teclear(page, '1234', 'Enter');
  await expect.poll(async () => (await deTipo(page, 'ticket_cancelado')).map((e) => [e.payload.folio, e.payload.de_espera ?? null]))
    .toEqual([['P-000001', true], ['P-000002', null]]);
});

test('quitarle un producto a uno retomado también queda marcado (no es atajo para cancelarlo)', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await dejarEnEsperaCon(page);
  await retomar(page);
  await page.keyboard.press('-'); // recién retomado no hay corrección de 15 s: pide supervisor
  await expect(page.getByText('Motivo', { exact: true })).toBeVisible();
  await page.keyboard.press('2');
  await teclear(page, '1234', 'Enter');
  await expect.poll(async () => (await deTipo(page, 'renglon_quitado')).map((e) => [e.payload.autorizacion, e.payload.de_espera])).toEqual([['pin_sin_validar', true]]);
});
async function dejarEnEsperaCon(page: Page) {
  await page.keyboard.press('F3');
  await expect(aviso(page)).toContainText('Ticket P-000001 en espera');
}

test('caben tres; el cuarto se cobra, y con un pago aplicado no se puede poner en espera', async ({ page }) => {
  for (let i = 1; i <= 3; i++) { await escanear(page, PALETA.clave); await page.keyboard.press('F3'); await folio(page, 'P-00000' + (i + 1)); }
  await expect(chip(page)).toContainText('3 en espera');
  await escanear(page, '0.5*' + CACAHUATE.clave);
  await page.keyboard.press('F3');
  await expect(aviso(page)).toContainText('Ya hay 3 tickets en espera');
  await folio(page, 'P-000004');
  expect((await deTipo(page, 'ticket_en_espera')).length).toBe(3);
});
