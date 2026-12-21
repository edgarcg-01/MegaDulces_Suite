import { test, expect } from '@playwright/test';
import { CELULAR_ESQUINA, CLIENTES, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, escanear, leerLibro, prepararCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * F5 por celular (R3 de la factura por QR): la cajera teclea el celular del cliente y la caja lo encuentra por su huella;
 * el número no está en el equipo. La huella esperada la calcula `catalogo.ts` con node, no la caja.
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

const [ESQUINA] = CLIENTES;

test('F5: el celular tecleado como lo dicta el cliente (con espacios) encuentra a su cliente, y el ticket sale a su nombre', async ({ page }) => {
  await page.keyboard.press('F5');
  await expect(page.locator('.cj-box-act')).toContainText('Busca por nombre, RFC, clave o celular');
  await teclear(page, `${CELULAR_ESQUINA.slice(0, 3)} ${CELULAR_ESQUINA.slice(3, 6)} ${CELULAR_ESQUINA.slice(6)}`);
  const lista = page.getByRole('listbox', { name: 'Clientes registrados' });
  await expect(lista).toContainText(ESQUINA.nombre);
  await expect(lista).not.toContainText(CELULAR_ESQUINA); // la cajera no ve teléfonos
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toHaveText(`Ticket a nombre de ${ESQUINA.nombre}.`);
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(2.5));
  const t = (await leerLibro(page)).find((e) => e.kind === 'ticket_cerrado')!;
  expect(t.payload.cliente).toEqual({ id: ESQUINA.id, clave: ESQUINA.clave, nombre: ESQUINA.nombre, rfc: ESQUINA.rfc });
  expect(JSON.stringify(t)).not.toContain(CELULAR_ESQUINA);
});

test('CONTROL F5: un celular que nadie tiene no inventa cliente y lo dice; el ticket sigue de público en general', async ({ page }) => {
  await page.keyboard.press('F5');
  await teclear(page, '3530000000', 'Enter');
  await expect(aviso(page)).toHaveText('Ningún cliente registrado con ese celular. Pídele su nombre o su RFC.');
  await expect(page.locator('.cj-cap')).toContainText('Público en general');
});
