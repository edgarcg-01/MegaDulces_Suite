import { test, expect, type Page } from '@playwright/test';
import { AGUA, PALETA, SUC, mx } from './apoyo/catalogo';
import { PIN_ENCARGADA, aCobro, abrirCaja, abrirTurno, aviso, cmd, escanear, leerLibro, prepararCaja, sinFugas, teclear, total, type FilaLibro, type Sim } from './apoyo/simulador';

/**
 * Caso 4: cobrar. Efectivo con cambio, tarjeta (importe > 0 y referencia de comprobante válida), transferencia, pago
 * mixto, y que la prisa (doble clic, doble Enter, doble F12) no cobre dos veces.
 *
 * El ticket de todas: 3 paletas × $7.50 + 1 agua × $12.00 = $34.50.
 */
const TOTAL = 34.5;

let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await escanear(page, '3*' + PALETA.clave);
  await escanear(page, AGUA.clave);
  await expect(total(page)).toHaveText(mx(TOTAL));
});

const cerrados = async (page: Page): Promise<FilaLibro[]> => (await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado');
const panelCobrado = (page: Page) => page.locator('.cj-box-ok');

test('efectivo: «50 F12» cobra y da $15.50 de cambio; el libro guarda recibido, aplicado y cambio', async ({ page }) => {
  await teclear(page, '50', 'F12');
  await expect(panelCobrado(page).locator('.cj-total')).toHaveText(mx(50 - TOTAL));
  await expect(panelCobrado(page)).toContainText(`Recibido ${mx(50)} · total ${mx(TOTAL)} · efectivo`);
  await expect(page.getByText('Ticket P-000001 cobrado. Simulación')).toBeVisible();
  const [t] = await cerrados(page);
  expect(t.payload).toMatchObject({ folio: 'P-000001', total_con_impuestos: TOTAL, cliente: null });
  expect(t.payload.pagos).toEqual([{ forma: 'efectivo', forma_sat: '01', recibido: 50, aplicado: TOTAL, cambio: 15.5, referencia: null, origen: 'manual', terminal: null }]);
});

test('efectivo desde el cobro: F12, lo recibido muestra el cambio en vivo; vacío + Enter = exacto', async ({ page }) => {
  await page.keyboard.press('F12');
  await expect(page.locator('.cj-panel .cj-total')).toHaveText(mx(TOTAL));
  await teclear(page, '30');
  await expect(page.locator('.cj-fila', { hasText: 'Cambio' })).toContainText('falta ' + mx(4.5));
  await teclear(page, '100');
  await expect(page.locator('.cj-fila', { hasText: 'Cambio' })).toContainText(mx(65.5));
  await teclear(page, '', 'Enter');
  await expect(panelCobrado(page).locator('.cj-total')).toHaveText(mx(0));
  expect((await cerrados(page))[0].payload.pagos[0]).toMatchObject({ recibido: TOTAL, aplicado: TOTAL, cambio: 0 });
});

test('CONTROL efectivo: «2000 F12» (un código tecleado por error) no cobra: pregunta', async ({ page }) => {
  await teclear(page, '2000', 'F12');
  await expect(aviso(page)).toHaveText('¿Recibiste $2,000.00? Es $1,000 o más arriba de lo que falta. Si era un código, presiona Esc.');
  expect(await cerrados(page)).toEqual([]);
});

test('tarjeta de crédito: F2 pide la autorización; «AAAA» y «0000» no pasan; «ab 12 34» se guarda AB1234', async ({ page }) => {
  await aCobro(page);
  await page.keyboard.press('F2');
  await expect(page.locator('.cj-box-act .cj-lbl')).toHaveText('Tarjeta de crédito · ' + mx(TOTAL));
  await teclear(page, 'AAAA', 'Enter');
  await expect(aviso(page)).toHaveText('La referencia del comprobante lleva números: tecléala como viene en el comprobante.');
  await teclear(page, '0000', 'Enter');
  await expect(aviso(page)).toHaveText('Esa referencia no es de un comprobante: tecléala como viene en él.');
  expect(await cerrados(page)).toEqual([]);
  await teclear(page, 'ab 12 34', 'Enter');
  await expect(panelCobrado(page).locator('.cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
  await expect(panelCobrado(page).locator('.cj-total')).toHaveText(mx(TOTAL));
  expect((await cerrados(page))[0].payload.pagos).toEqual([
    { forma: 'tarjeta_credito', forma_sat: '04', recibido: TOTAL, aplicado: TOTAL, cambio: 0, referencia: 'AB1234', origen: 'manual', terminal: null },
  ]);
});

test('CONTROL tarjeta: importe $0 no se aplica; más de lo que falta tampoco', async ({ page }) => {
  await aCobro(page);
  await teclear(page, '40', 'F3');
  await expect(aviso(page)).toHaveText(`Tarjeta de débito no puede ser mayor que lo que falta (${mx(TOTAL)}).`);
  await teclear(page, '0', 'F3');
  await expect(page.locator('.cj-box-act .cj-lbl')).toHaveText('Tarjeta de débito · ' + mx(0));
  await teclear(page, '123456', 'Enter');
  await expect(aviso(page)).toHaveText('Teclea el importe que pagó con tarjeta de débito: no puede ser cero.');
  // No quedó trabado: Esc quita el aviso, Esc borra la referencia que se quedó en el campo, Esc vuelve a la venta.
  await expect(cmd(page)).toHaveValue('123456');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: /Cobrar/ })).toBeVisible();
  expect(await cerrados(page)).toEqual([]);
});

test('transferencia: F4 pide la clave de rastreo y la guarda con forma SAT 03', async ({ page }) => {
  await aCobro(page);
  await page.keyboard.press('F4');
  await expect(page.getByText('Teclea la clave de rastreo de la transferencia')).toBeVisible();
  await teclear(page, 'MBAN0100218-7781', 'Enter');
  await expect(panelCobrado(page).locator('.cj-lbl')).toHaveText('Cobrado con transferencia');
  expect((await cerrados(page))[0].payload.pagos[0]).toMatchObject({ forma: 'transferencia', forma_sat: '03', aplicado: TOTAL, referencia: 'MBAN0100218-7781' });
});

test('mixto: $20 en efectivo + débito por lo que falta ($14.50); con un pago aplicado Esc no regresa', async ({ page }) => {
  await aCobro(page);
  await teclear(page, '20', 'Enter');
  await expect(page.locator('.cj-panel .cj-total').first()).toHaveText(mx(TOTAL - 20));
  await page.keyboard.press('Escape');
  await expect(aviso(page)).toHaveText('Ya hay un pago aplicado: completa el saldo.');
  await page.keyboard.press('Escape'); // quita el aviso
  await page.keyboard.press('F3');
  await expect(page.locator('.cj-box-act .cj-lbl')).toHaveText('Tarjeta de débito · ' + mx(TOTAL - 20));
  await teclear(page, '778899', 'Enter');
  await expect(panelCobrado(page)).toContainText(`Recibido ${mx(TOTAL)} · total ${mx(TOTAL)} · efectivo + tarjeta de débito`);
  const pagos = (await cerrados(page))[0].payload.pagos as { forma: string; aplicado: number }[];
  expect(pagos.map((p) => [p.forma, p.aplicado])).toEqual([['efectivo', 20], ['tarjeta_debito', 14.5]]);
  expect(pagos.reduce((a, p) => a + p.aplicado, 0)).toBeCloseTo(TOTAL, 2);
});

test('doble clic en «Cobrar» y luego Enter: un solo ticket cobrado', async ({ page }) => {
  await page.getByRole('button', { name: /Cobrar/ }).dblclick();
  await expect(page.locator('.cj-lbl', { hasText: 'Por cobrar' })).toBeVisible();
  await teclear(page, '', 'Enter');
  await expect(panelCobrado(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect((await cerrados(page)).length).toBe(1);
});

test('doble Enter en el cobro (vacío = exacto): un solo ticket_cerrado en el libro', async ({ page }) => {
  await aCobro(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(panelCobrado(page)).toBeVisible();
  await page.waitForTimeout(800);
  const c = await cerrados(page);
  expect(c.map((e) => e.payload.folio)).toEqual(['P-000001']);
});

// [PDV.SEG] Cerrado en c479989e6 (cobrar() ocupado antes de leer el turno, pagar() sin pago de más, un solo cierre).
test('dos F12 antes de que el equipo conteste («50» F12 F12): un solo ticket, el cambio justo y el corte sin faltante', async ({ page }) => {
  // Era HALLAZGO. Medido el 2026-12-18 con el teclado de Playwright sin pausa: 2 de 4 corridas dejaron DOS ticket_cerrado del mismo
  // folio; el segundo con un pago de $50 aplicado $0 y cambio $50, y la pantalla dijo «CAMBIO $65.50» (debía $15.50).
  // Aquí se vuelve determinista: los dos F12 llegan en la misma vuelta, antes de que el libro (IndexedDB) conteste
  // `turnoAbierto()`, que es la ventana en la que `cobrar()` todavía está en «venta» con «50» en el campo.
  // Consecuencia para el dinero: `turnoDelLibro` suma el efectivo de los dos tickets y el corte espera $34.50 de más.
  await teclear(page, '50');
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12', bubbles: true, cancelable: true }));
  });
  await expect(panelCobrado(page)).toBeVisible();
  await page.waitForTimeout(800);
  const cambio = await panelCobrado(page).locator('.cj-total').innerText();
  const tickets = (await cerrados(page)).length;
  // El corte: se cuenta lo que DEBE haber, $500 de fondo + $34.50 cobrados = $534.50 (1×500, 1×20, 1×10, 2×2, 1×0.50).
  await page.keyboard.press('F7');
  await expect(page.getByText('Corte del turno · conteo ciego')).toBeVisible();
  for (const n of ['', '1', '', '', '', '1', '', '1', '', '2', '', '1']) await teclear(page, n, 'Enter');
  await page.keyboard.press('Enter');
  await teclear(page, PIN_ENCARGADA, 'Enter');
  await expect(page.getByText(/Corte entregado: contaste \$534\.50/)).toBeVisible();
  const corte = (await leerLibro(page)).find((e) => e.kind === 'corte')!;
  expect({ tickets, cambio, esperado: corte.payload.esperado, diferencia: corte.payload.diferencia })
    .toEqual({ tickets: 1, cambio: mx(15.5), esperado: 534.5, diferencia: 0 });
});

test('CONTROL: «50» F12 y F12 con 150 ms entre teclas (un doble toque humano): un solo cobro', async ({ page }) => {
  await teclear(page, '50');
  await page.keyboard.press('F12');
  await page.waitForTimeout(150);
  await page.keyboard.press('F12');
  await expect(panelCobrado(page)).toBeVisible();
  await page.waitForTimeout(800);
  const c = await cerrados(page);
  expect(c.length).toBe(1);
  expect(c[0].payload.pagos.length).toBe(1);
  await expect(panelCobrado(page).locator('.cj-total')).toHaveText(mx(15.5));
});
