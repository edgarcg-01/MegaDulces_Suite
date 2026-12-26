import { test, expect, type Page } from '@playwright/test';
import { AGUA, PALETA, SUC, mx } from './apoyo/catalogo';
import { aCobro, CAJERA_MAYUS, abrirCaja, abrirTurno, aviso, contar, escanear, leerLibro, prepararCaja, sinFugas, teclear, tipos, total, type Sim } from './apoyo/simulador';

/**
 * Caso 6: retiro (F8) y corte (F7), los dos a CIEGAS: la caja no dice cuánto debería haber. La orden de abrir la gaveta
 * queda en el libro ANTES del conteo (S2): si la cajera da Esc a medio conteo, la encargada ve la gaveta abierta sin su
 * retiro o su corte.
 *
 * El turno de la prueba, a mano:
 *   fondo 1 × $500                                   =  500.00
 *   ticket 1: 3 paletas + 1 agua = $34.50, efectivo  → +34.50
 *   ticket 2: 1 paleta $7.50, tarjeta                → no entra al efectivo
 *   retiro R-0001: 1 × $200                          → −200.00
 *   esperado en la gaveta                            =  334.50
 *   la cajera cuenta 3 × $100 + 1 × $20 + 1 × $10 = $330.00  → diferencia −4.50 (faltó)
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
});

async function vender(page: Page): Promise<void> {
  await escanear(page, '3*' + PALETA.clave);
  await escanear(page, AGUA.clave);
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await escanear(page, PALETA.clave); // el siguiente ticket empieza al escanear
  await aCobro(page);
  await page.keyboard.press('F2');
  await teclear(page, '445566', 'Enter');
  await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
}

test('retiro: con un ticket a medias no se puede; luego F8, conteo ciego, PIN de quien recibe, y queda R-0001', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await page.keyboard.press('F8');
  await expect(aviso(page)).toHaveText('Termina o cancela el ticket en curso antes del retiro.');
  await teclear(page, '10', 'F12');
  // F8 mientras la caja guarda el ticket se descarta (`ocupado`): se espera a ver «cobrado», como la cajera.
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await page.keyboard.press('F8');
  await expect(page.getByText('Retiro de efectivo · conteo ciego')).toBeVisible();
  await expect(page.getByText('La caja no dice cuánto hay en la gaveta')).toBeVisible();
  // La orden de abrir ya está en el libro, antes de contar.
  expect((await leerLibro(page)).at(-1)!.payload).toEqual({ practica: true, motivo: 'retiro', orden: true });
  await contar(page, { '200': 1 }, false);
  await expect(page.getByText('Quien recibe pasa el QR de su teléfono por el lector.')).toBeVisible();
  // El campo del PIN no se ve al teclearlo.
  await expect(page.locator('#cj-cmd')).toHaveAttribute('type', 'password');
  await teclear(page, '12', 'Enter');
  await expect(aviso(page)).toHaveText('Quien recibe el dinero pasa el QR de su teléfono, o teclea su PIN de respaldo.');
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toHaveText('Retiro R-0001 por $200.00 registrado en práctica: entra al corte del turno.');
  const r = (await leerLibro(page)).at(-1)!;
  expect(r.kind).toBe('retiro');
  expect(r.payload).toMatchObject({ folio: 'R-0001', monto: 200, denominations: { '200': 1 }, autorizacion: 'pin' });
});

test('Esc a medio retiro (F8) y a medio corte (F7): la orden de abrir queda en el libro SIN su retiro ni su corte, y el turno sigue', async ({ page }) => {
  await page.keyboard.press('F8');
  await teclear(page, '0', 'Enter');
  await teclear(page, '1', 'Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Retiro de efectivo · conteo ciego')).toHaveCount(0);
  await page.keyboard.press('F7');
  await expect(page.getByText('Corte del turno · conteo ciego')).toBeVisible();
  await teclear(page, '0', 'Enter');
  await page.keyboard.press('Escape');
  await expect(page.getByText('Corte del turno · conteo ciego')).toHaveCount(0);
  const libro = await leerLibro(page);
  expect(tipos(libro)).toEqual(['turno_abierto', 'gaveta_abierta', 'gaveta_abierta']);
  expect(libro.slice(1).map((e) => e.payload)).toEqual([
    { practica: true, motivo: 'retiro', orden: true },
    { practica: true, motivo: 'arqueo', orden: true },
  ]);
  // El turno sigue abierto: se vende.
  await escanear(page, PALETA.clave);
  await expect(total(page)).toHaveText(mx(7.5));
});

test('corte ciego: el libro calcula esperado $334.50 (sólo efectivo, menos el retiro), contado $330, diferencia −4.50; la cajera no ve ni lo esperado ni la diferencia', async ({ page }) => {
  await vender(page);
  await page.keyboard.press('F8');
  await contar(page, { '200': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toContainText('Retiro R-0001 por $200.00');

  await page.keyboard.press('F7');
  await expect(page.getByText('La caja no dice cuánto debería haber')).toBeVisible();
  await contar(page, { '100': 3, '20': 1, '10': 1 }, false);
  await expect(page.getByText('Con eso se cierra el turno y ya no se puede cambiar.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(aviso(page)).toContainText('Quien autoriza confirma el corte');
  await teclear(page, '482915', 'Enter');
  await expect(aviso(page)).toHaveText('Corte entregado: contaste $330.00. La diferencia la ve tu encargada. Para vender otra vez, abre turno.');
  // Ciego: ni lo esperado ni la diferencia aparecen en la pantalla.
  const texto = await page.locator('app-tienda-caja').innerText();
  expect(texto).not.toContain('334.50');
  expect(texto).not.toContain('4.50');
  // Y la caja pide abrir otro turno.
  await expect(page.getByText('Abrir turno · cuenta el fondo que recibes')).toBeVisible();

  const libro = await leerLibro(page);
  expect(tipos(libro)).toEqual(['turno_abierto', 'ticket_cerrado', 'ticket_cerrado', 'gaveta_abierta', 'retiro', 'gaveta_abierta', 'corte', 'turno_cerrado']);
  const corte = libro.find((e) => e.kind === 'corte')!;
  expect(corte.payload).toEqual({
    practica: true, moneda: 'MXN', turno_seq: 1, cajera: CAJERA_MAYUS,
    contado: 330, esperado: 334.5, diferencia: -4.5, denominations: { '100': 3, '20': 1, '10': 1 },
    autorizacion: 'pin', autorizacion_id: expect.any(String),
  });
  expect(libro.at(-1)!.payload).toEqual({ practica: true, motivo: 'corte entregado' });
});

test('CONTROL corte: con un ticket a medias no se corta, y un conteo en cero no se entrega', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await page.keyboard.press('F7');
  await expect(aviso(page)).toHaveText('Termina o cancela el ticket en curso antes del corte.');
  await page.keyboard.press('Control+Delete');
  await page.keyboard.press('1');
  await teclear(page, '1234', 'Enter');
  await expect(aviso(page)).toHaveText('Ticket cancelado con autorización. Autorizó Rosa Prueba.');
  await page.keyboard.press('F7');
  await expect(page.getByText('Corte del turno · conteo ciego')).toBeVisible();
  await contar(page, {});
  await expect(aviso(page)).toHaveText('El conteo está en cero: cuenta otra vez (Esc para no cortar).');
  expect(tipos(await leerLibro(page))).not.toContain('corte');
});
