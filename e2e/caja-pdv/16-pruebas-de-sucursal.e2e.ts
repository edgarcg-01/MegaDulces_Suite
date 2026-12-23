import { test, expect, type Page } from '@playwright/test';
import { CACAHUATE, CHICLE, CLIENTES, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aCobro, aviso, cmd, contar, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, tipos, total, type Sim } from './apoyo/simulador';

/**
 * `[PDV.MOS]` Lo que encontraron las pruebas en sucursal del 2026-12-22, uno por uno. Los importes salen del catálogo de
 * la prueba y están hechos a mano.
 */
const FONDO = { '500': 1 };
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const recargar = async (page: Page) => { await page.reload(); await expect(page.getByRole('heading', { name: 'Caja' })).toBeVisible({ timeout: 60_000 }); };

test.describe('caja sin registrar y sin sucursal propia', () => {
  test.beforeEach(async ({ page, context }) => { sim = await prepararCaja(page, context); });

  test('recargar a media venta no pide sucursal ni fondo: vuelve el ticket y se cobra', async ({ page }) => {
    await abrirCaja(page);
    await contar(page, FONDO);
    await expect(page.getByText('Turno abierto con $500.00 de fondo.')).toBeVisible();
    await escanear(page, '3*' + PALETA.clave);
    await expect(total(page)).toHaveText(mx(22.5));
    await recargar(page); // a propósito NO se elige la sucursal: la caja tiene que recordarla
    await expect(aviso(page)).toContainText('Recuperé el ticket P-000001');
    await expect(total(page)).toHaveText(mx(22.5));
    await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toHaveCount(0);
    await aCobro(page);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Ticket P-000001 cobrado en práctica')).toBeVisible();
    await recargar(page);
    await expect(page.getByText('Ticket P-000002', { exact: true })).toBeVisible();
    await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toHaveCount(0);
  });

  test('CONTROL: tras el corte, recargar sí pide abrir turno', async ({ page }) => {
    await abrirCaja(page);
    await contar(page, FONDO);
    await expect(page.getByText('Turno abierto con $500.00 de fondo.')).toBeVisible();
    await page.keyboard.press('F7');
    await contar(page, FONDO);
    await expect(aviso(page)).toContainText('Corte entregado');
    await recargar(page);
    await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();
  });
});

test.describe('dos pestañas de la misma caja', () => {
  test('lo que se cobra en una no se vuelve a cobrar en la otra', async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await abrirTurno(page, FONDO, '$500.00');
    await escanear(page, PALETA.clave);
    await expect(total(page)).toHaveText(mx(7.5));
    // La otra pestaña cobró este ticket: en el equipo ya no está.
    await page.evaluate((s) => localStorage.removeItem('md.caja.ticket-en-curso.' + s), SUC);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(aviso(page)).toContainText('El ticket P-000001 cambió en otra pestaña');
    expect(await filas(page)).toEqual([]);
  });

  test('CONTROL: cambiar de pestaña y volver, sin tocar nada, deja el ticket igual', async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await abrirTurno(page, FONDO, '$500.00');
    await escanear(page, PALETA.clave);
    await expect(total(page)).toHaveText(mx(7.5));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(total(page)).toHaveText(mx(7.5));
    expect(await filas(page)).toHaveLength(1);
  });
});

test.describe('con turno abierto', () => {
  test.beforeEach(async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await page.clock.install();
    await abrirCaja(page);
    await abrirTurno(page, FONDO, '$500.00');
  });

  test('500 a granel se pregunta; .500 entra; repetirlo igual lo confirma', async ({ page }) => {
    await escanear(page, '500*' + CACAHUATE.clave);
    await expect(aviso(page)).toContainText('¿500 kg de CACAHUATE GRANEL E2E? Si son gramos, teclea .500*' + CACAHUATE.clave);
    expect(await filas(page)).toEqual([]);
    await escanear(page, '.500*' + CACAHUATE.clave);
    await expect(total(page)).toHaveText(mx(44.95));
    await escanear(page, '60*' + CACAHUATE.clave);
    await expect(aviso(page)).toContainText('¿60 kg de');
    await escanear(page, '60*' + CACAHUATE.clave);
    await expect(total(page)).toHaveText(mx(5438.95)); // 44.95 + 60 × 89.90
  });

  test('«+» a granel suma el peso tecleado al mismo renglón', async ({ page }) => {
    await escanear(page, '1.500*' + CACAHUATE.clave);
    await page.keyboard.press('+');
    await expect(page.locator('.cj-modo')).toHaveText('Sumar kg');
    await teclear(page, '.250', 'Enter');
    await expect(aviso(page)).toContainText('1.750 kg de CACAHUATE GRANEL E2E');
    expect(await filas(page)).toHaveLength(1);
    await expect(total(page)).toHaveText(mx(157.33)); // 1.750 × 89.90 = 157.325
    await page.keyboard.press('+');
    await page.keyboard.press('Escape');
    await expect(total(page)).toHaveText(mx(157.33));
  });

  test('«Se escaneó de más» pregunta cuántas se lleva y sólo quita las demás', async ({ page }) => {
    await escanear(page, '12*' + CHICLE.clave);
    await expect(total(page)).toHaveText(mx(26.4)); // 12 × 2.20, mayoreo desde 10
    await page.clock.fastForward(16_000);
    await page.keyboard.press('F10');
    await page.keyboard.press('2');
    await expect(page.getByText('¿Cuántas se lleva el cliente?')).toBeVisible();
    await teclear(page, '12', 'Enter');
    await expect(aviso(page)).toHaveText('Teclea cuántas se lleva el cliente: de 0 a 11.');
    await teclear(page, '5', 'Enter');
    await expect(page.locator('.cj-box-act .cj-h2')).toHaveText('Quitar 7 de 12, quedan 5: CHICLE MENTA E2E');
    await expect(page.locator('.cj-box-act')).toContainText(`El total pasa de ${mx(26.4)} a ${mx(12.5)}.`); // 5 × 2.50
    await teclear(page, '1234', 'Enter');
    await expect(total(page)).toHaveText(mx(12.5));
    const q = (await leerLibro(page)).at(-1)!;
    expect(q.payload).toMatchObject({ accion: 'quitar', motivo: 'Se escaneó de más', renglon: { cantidad: 7, importe_con_impuestos: 15.4 } }); // 7 × 2.20
  });

  test('cobrado: se ve el sello y Enter o Esc dejan la caja lista; un Enter repetido no', async ({ page }) => {
    await escanear(page, PALETA.clave);
    await aCobro(page);
    await page.keyboard.press('Enter');
    await expect(page.locator('.cj-sello')).toContainText('Cobrado');
    await page.keyboard.press('Enter');
    await expect(page.locator('.cj-sello')).toBeVisible();
    await page.clock.fastForward(2_000);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Ticket P-000002', { exact: true })).toBeVisible();
    await expect(page.locator('.cj-sello')).toHaveCount(0);
    expect(tipos(await leerLibro(page)).filter((k) => k === 'ticket_cerrado')).toHaveLength(1);
  });
});

test('F6 mientras se cuenta el fondo: el código no son billetes, y al salir el conteo sigue', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();
  await page.keyboard.press('F6');
  await teclear(page, PALETA.clave, 'Enter');
  await expect(page.locator('.cj-panel')).toContainText('PALETA FRESA E2E');
  await expect(page.locator('.cj-panel')).toContainText(mx(7.5));
  await page.keyboard.press('Escape');
  await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();
  await expect(page.locator('.cj-panel .cj-grande')).toHaveText(mx(0));
  await teclear(page, '18022', 'Enter');
  await expect(aviso(page)).toContainText('18022 piezas de');
  await expect(page.locator('.cj-panel .cj-grande')).toHaveText(mx(0));
});

test('sin permiso para los clientes, F5 lo dice en vez de culpar a la red', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.route('**/api/commercial/pos/customers', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"sin permiso (e2e)"}' }));
  await abrirCaja(page);
  await abrirTurno(page, FONDO, '$500.00');
  await page.keyboard.press('F5');
  await expect(page.locator('.cj-panel')).toContainText('Tu usuario no tiene permiso para bajar la lista de clientes.');
  await teclear(page, CLIENTES[0].nombre.slice(0, 6), 'Enter');
  await expect(aviso(page)).toContainText('Ningún cliente registrado');
  await expect(cmd(page)).toBeFocused();
});
