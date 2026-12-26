import { test, expect } from '@playwright/test';
import { CHICLE, CLIENTES, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, escanear, filas, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * Caso 5: el cliente del ticket (F5), de la lista de Alta de clientes, y el verificador de precios (F6), que NO agrega
 * nada al ticket.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

const [ESQUINA, SIN_CLAVE] = CLIENTES;

test('F5: busca «esquina», Enter lo pone en el ticket y el ticket_cerrado lleva su alta, clave, nombre y RFC', async ({ page }) => {
  await page.keyboard.press('F5');
  await expect(page.locator('.cj-box-act .cj-lbl')).toHaveText('Cliente del ticket');
  await expect(page.locator('.cj-box-act')).toContainText('2 clientes · al día');
  await teclear(page, 'esquina');
  const lista = page.getByRole('listbox', { name: 'Clientes registrados' });
  await expect(lista).toContainText(ESQUINA.nombre);
  await expect(lista).toContainText(`${ESQUINA.rfc} · clave ${ESQUINA.clave}`);
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toHaveText(`Ticket a nombre de ${ESQUINA.nombre}.`);
  await expect(page.locator('.cj-cap')).toContainText(ESQUINA.nombre);
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(2.5));
  const t = (await leerLibro(page)).find((e) => e.kind === 'ticket_cerrado')!;
  expect(t.payload.cliente).toEqual({ id: ESQUINA.id, clave: ESQUINA.clave, nombre: ESQUINA.nombre, rfc: ESQUINA.rfc });
});

test('F5: un cliente sin clave de Kepler se dice «clave pendiente»; uno que no existe no se inventa; Enter vacío = público en general', async ({ page }) => {
  await page.keyboard.press('F5');
  await teclear(page, 'zzzz', 'Enter');
  await expect(aviso(page)).toHaveText('Ningún cliente registrado con «zzzz».');
  await teclear(page, SIN_CLAVE.rfc.slice(0, 6));
  await expect(page.getByRole('listbox', { name: 'Clientes registrados' })).toContainText(`${SIN_CLAVE.rfc} · clave pendiente`);
  await page.keyboard.press('Enter');
  await expect(page.locator('.cj-cap')).toContainText(SIN_CLAVE.nombre);
  // Volver a público en general: F5 y Enter vacío.
  await page.keyboard.press('F5');
  await teclear(page, '', 'Enter');
  await expect(aviso(page)).toHaveText('Ticket de público en general.');
  await expect(page.locator('.cj-cap')).toContainText('Público en general');
});

test('F6: el verificador muestra cada presentación y el mayoreo, y lo escaneado NO entra al ticket', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await page.keyboard.press('F6');
  await expect(page.locator('.cj-verif-banda')).toContainText('Lo que escanees NO entra al ticket');
  await escanear(page, CHICLE.barras[0].codigo);
  const panel = page.locator('.cj-box-act');
  await expect(panel.locator('.cj-h2')).toHaveText(CHICLE.nombre);
  await expect(panel).toContainText('IVA 16 % incluido');
  await expect(panel.locator('.cj-fila', { hasText: 'PZA' })).toContainText(mx(2.5));
  await expect(panel.locator('.cj-fila', { hasText: 'PAQ' })).toContainText(mx(23.48));
  await expect(panel.locator('.cj-mayoreo')).toHaveText('Desde 10 piezas: $2.20 c/u');
  // Por nombre también.
  await teclear(page, 'paleta', 'Enter');
  await expect(panel.locator('.cj-h2')).toHaveText(PALETA.nombre);
  // Esc vuelve a vender; el ticket sigue con su único renglón.
  await page.keyboard.press('Escape');
  await expect(page.locator('.cj-verif-banda')).toHaveCount(0);
  expect((await filas(page)).length).toBe(1);
  await expect(total(page)).toHaveText(mx(7.5));
  expect((await leerLibro(page)).map((e) => e.kind)).toEqual(['turno_abierto']);
});

test('CONTROL F6: un código que no existe dice «No encontrado» y no deja nada a medias', async ({ page }) => {
  await page.keyboard.press('F6');
  await escanear(page, '123123');
  await expect(aviso(page)).toHaveText('No encontrado: 123123.');
  await expect(page.locator('.cj-box-act .cj-h2')).toHaveText('Escanea o escribe el producto que pregunta el cliente.');
});
