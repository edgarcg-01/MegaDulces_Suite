import { test, expect, type Page } from '@playwright/test';
import { PALETA, SUC, mx } from './apoyo/catalogo';
import { leerTicket } from './apoyo/escpos';
import { aCobro, abrirCaja, abrirTurno, aviso, conectarGaveta, contar, escanear, leerLibro, prepararCaja, sinFugas, teclear, type Sim } from './apoyo/simulador';

/**
 * `[PDV.SEG]` S13 y S14: devolver el ticket entero (D9) y reimprimir con registro (PDV.25).
 *
 * El turno de la prueba, a mano:
 *   fondo 1 × $500                                  =  500.00
 *   ticket 1: 3 paletas × $7.50 = $22.50, efectivo  → +22.50
 *   ticket 2: 1 paleta $7.50, tarjeta               → no entra al efectivo
 *   devolución del ticket 1 (efectivo)              → −22.50
 *   esperado en la gaveta al corte                  =  500.00
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

async function venderEfectivo(page: Page): Promise<void> {
  await escanear(page, '3*' + PALETA.clave);
  await teclear(page, '50', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(27.5));
}

async function venderTarjeta(page: Page): Promise<void> {
  await escanear(page, PALETA.clave);
  await aCobro(page);
  await page.keyboard.press('F2');
  await teclear(page, '445566', 'Enter');
  await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
}

const panel = (page: Page) => page.locator('.cj-panel .cj-box-act');

test.describe('sin programa de la caja', () => {
  test.beforeEach(async ({ page, context }) => {
    sim = await prepararCaja(page, context, { sucursalPropia: SUC });
    await abrirCaja(page);
    await abrirTurno(page, { '500': 1 }, '$500.00');
  });

  test('F2 lista los tickets del turno, el más nuevo arriba; F10 devuelve el de efectivo con supervisor y el corte espera $500', async ({ page }) => {
    await venderEfectivo(page);
    await escanear(page, PALETA.clave); // el siguiente ticket empieza al escanear
    await aCobro(page);
    await page.keyboard.press('F2');
    await teclear(page, '445566', 'Enter');
    await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
    const cerrados = (await leerLibro(page)).filter((e) => e.kind === 'ticket_cerrado');
    const [f1, f2] = cerrados.map((e) => String(e.payload.folio));

    await page.keyboard.press('F2');
    await expect(panel(page)).toContainText('Tickets cobrados en este turno · 2');
    const opciones = page.getByRole('option');
    await expect(opciones.nth(0)).toContainText(f2);
    await expect(opciones.nth(0)).toContainText('Tarjeta de crédito');
    await expect(opciones.nth(1)).toContainText(f1);
    await page.keyboard.press('ArrowDown');
    await expect(opciones.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('F10');
    await expect(panel(page)).toContainText('Devolver el ticket entero');
    await expect(panel(page)).toContainText('Entrega $22.50 en efectivo de la gaveta');
    await page.keyboard.press('1');
    await teclear(page, '12', 'Enter');
    await expect(aviso(page)).toHaveText('El PIN del supervisor lleva al menos 4 dígitos.');
    await teclear(page, '1234', 'Enter');
    await expect(aviso(page)).toHaveText(`Ticket ${f1} devuelto. Entrega $22.50 en efectivo de la gaveta.`);

    const dev = (await leerLibro(page)).at(-1)!;
    expect(dev.kind).toBe('ticket_devuelto');
    expect(dev.payload).toMatchObject({
      ticket_id: cerrados[0].payload.ticket_id, folio: f1, motivo: 'El cliente lo regresa', total_con_impuestos: 22.5, efectivo: 22.5,
      reembolsos: [{ forma: 'efectivo', importe: 22.5, referencia: null }], autorizacion: 'pin_sin_validar',
    });

    // Otra vez el mismo: ya se devolvió.
    await page.keyboard.press('F2');
    await expect(opciones.nth(1)).toContainText('Devuelto');
    await expect(opciones.nth(0)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('F10');
    await expect(aviso(page)).toHaveText('Este ticket ya se devolvió.');
    await page.keyboard.press('Escape');

    // El corte: 500 + 22.50 − 22.50 = 500.
    await page.keyboard.press('F7');
    await contar(page, { '500': 1 });
    await expect(aviso(page)).toContainText('Corte entregado');
    const corte = (await leerLibro(page)).find((e) => e.kind === 'corte')!;
    expect(corte.payload).toMatchObject({ esperado: 500, contado: 500, diferencia: 0 });
  });

  test('CONTROL: devolver el de tarjeta no cambia lo esperado del corte (el dinero regresa por el banco)', async ({ page }) => {
    await venderEfectivo(page);
    await escanear(page, PALETA.clave);
    await aCobro(page);
    await page.keyboard.press('F2');
    await teclear(page, '445566', 'Enter');
    await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
    await page.keyboard.press('F2');
    await expect(panel(page)).toContainText('Tickets cobrados en este turno · 2');
    await page.keyboard.press('F10');
    await expect(panel(page)).toContainText('Cancela en la terminal el cobro de $7.50 (ref. 445566)');
    await page.keyboard.press('3');
    await teclear(page, '1234', 'Enter');
    await expect(aviso(page)).toContainText('devuelto. Cancela en la terminal el cobro de $7.50 (ref. 445566).');
    await page.keyboard.press('F7');
    await contar(page, { '500': 1 });
    await expect(aviso(page)).toContainText('Corte entregado');
    const corte = (await leerLibro(page)).find((e) => e.kind === 'corte')!;
    // 500 + 22.50 (el de efectivo sigue cobrado) = 522.50.
    expect(corte.payload).toMatchObject({ esperado: 522.5 });
  });

  test('con un ticket a medias F2 no abre la lista y lo dice', async ({ page }) => {
    await escanear(page, PALETA.clave);
    await page.keyboard.press('F2');
    await expect(aviso(page)).toHaveText('Termina o cancela el ticket en curso antes de ver los tickets del turno.');
    await expect(page.getByRole('listbox', { name: 'Tickets cobrados en este turno' })).toHaveCount(0);
  });
});

test('F9 al cobrar es la original y queda anotada; F9 en F2 sale «COPIA 1» y también queda anotada', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await conectarGaveta(page);
  await expect(aviso(page)).toContainText('Gaveta conectada');
  sim!.agente.abierta = false;
  await expect(page.locator('.cj-head').getByText('Gaveta cerrada')).toBeVisible();
  await venderTarjeta(page);
  const antes = sim!.agente.envios.length;
  await page.keyboard.press('F9');
  await expect(aviso(page)).toHaveText('Ticket enviado a la impresora.');
  expect(sim!.agente.envios.length).toBe(antes + 1);
  const original = leerTicket(sim!.agente.envios.at(-1)!.bytes);
  expect(original.renglones.length).toBeGreaterThan(5); // control: se leyó un ticket, no un envío vacío
  expect(original.renglones.map((r) => r.texto).join('\n')).not.toContain('COPIA');
  let impresos = (await leerLibro(page)).filter((e) => e.kind === 'ticket_impreso');
  expect(impresos.map((e) => e.payload.copia)).toEqual([0]);

  await page.keyboard.press('F2');
  await expect(page.getByRole('option').first()).toContainText('Impreso 1 vez');
  await page.keyboard.press('F9');
  await expect(aviso(page)).toHaveText(/^Copia 1 del ticket P-\d+ enviada a la impresora; quedó anotada\.$/);
  await expect.poll(() => sim!.agente.envios.length).toBe(antes + 2);
  const copia = leerTicket(sim!.agente.envios.at(-1)!.bytes);
  expect(copia.renglones.map((r) => r.texto)).toContain('TICKET DE PRÁCTICA - COPIA 1');
  impresos = (await leerLibro(page)).filter((e) => e.kind === 'ticket_impreso');
  expect(impresos.map((e) => e.payload.copia)).toEqual([0, 1]);
  expect(impresos[1].payload.folio).toBe(impresos[0].payload.folio);
});
