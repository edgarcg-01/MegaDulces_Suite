import { test, expect } from '@playwright/test';
import { AGUA, PALETA, SUC, mx } from './apoyo/catalogo';
import { abrirCaja, abrirTurno, aviso, cmd, escanear, hallazgo, filas, leerLibro, prepararCaja, sinFugas, teclear, tipos, total, type Sim } from './apoyo/simulador';

/**
 * Caso 3: quitar un renglón. Dentro de los 15 s del escaneo, sin supervisor y sólo hasta lo que ese escaneo puso;
 * después, con motivo y PIN de supervisor. Cancelar el ticket completo, también con supervisor. Nada se borra: queda
 * tachado en pantalla y anotado en el libro.
 *
 * El reloj es el de Playwright (`page.clock`): los 15 s se cruzan sin esperarlos.
 */
const FONDO = { '500': 1 };

let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));
test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.clock.install();
  await abrirCaja(page);
  await abrirTurno(page, FONDO, '$500.00');
});

test('corrección inmediata (< 15 s): «−» baja lo recién escaneado sin supervisor y lo anota como tal', async ({ page }) => {
  await escanear(page, '3*' + PALETA.clave);
  await expect(total(page)).toHaveText(mx(22.5));
  await page.keyboard.press('-');
  await expect(aviso(page)).toHaveText('Corrección inmediata (menos de 15 s del escaneo).');
  await expect(total(page)).toHaveText(mx(15));
  await page.keyboard.press('-');
  await expect(total(page)).toHaveText(mx(7.5));
  await page.keyboard.press('-');
  // La tercera ya no baja: QUITA el renglón (queda tachado, no se borra).
  await expect(total(page)).toHaveText(mx(0));
  await expect(page.locator('tr.cj-quitado')).toContainText('Quitado · Corrección inmediata · sin supervisor, menos de 15 s');
  const libro = await leerLibro(page);
  expect(tipos(libro)).toEqual(['turno_abierto', 'renglon_quitado', 'renglon_quitado', 'renglon_quitado']);
  expect(libro.slice(1).map((e) => [e.payload.accion, e.payload.autorizacion, e.payload.renglon.cantidad])).toEqual([
    ['bajar', 'correccion_inmediata', 3], ['bajar', 'correccion_inmediata', 2], ['quitar', 'correccion_inmediata', 1],
  ]);
});

test('CONTROL: pasados los 15 s, «−» pide supervisor; un PIN corto no autoriza; el motivo y el PIN sí', async ({ page }) => {
  await escanear(page, '3*' + PALETA.clave);
  await page.clock.fastForward(16_000);
  await page.keyboard.press('-');
  await expect(page.getByText('Pide supervisor')).toBeVisible();
  await expect(page.locator('.cj-box-act .cj-h2')).toHaveText('Bajar a 2: PALETA FRESA E2E · ' + mx(22.5));
  await expect(page.locator('.cj-box-act')).toContainText(`El total pasa de ${mx(22.5)} a ${mx(15)}.`);
  await page.keyboard.press('2');
  await teclear(page, '12', 'Enter');
  await expect(aviso(page)).toHaveText('El PIN del supervisor lleva al menos 4 dígitos.');
  expect(tipos(await leerLibro(page))).toEqual(['turno_abierto']);
  await teclear(page, '1234', 'Enter');
  await expect(aviso(page)).toHaveText('Autorizado: se escaneó de más.');
  await expect(total(page)).toHaveText(mx(15));
  const q = (await leerLibro(page)).at(-1)!;
  expect(q.kind).toBe('renglon_quitado');
  expect(q.payload).toMatchObject({ accion: 'bajar', motivo: 'Se escaneó de más', autorizacion: 'pin_sin_validar', folio: 'P-000001' });
});

test('CONTROL de fraude: «+» no reabre la ventana; «−» sólo alcanza para lo que puso el escaneo', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await expect(total(page)).toHaveText(mx(22.5));
  // El escaneo puso 1: la primera «−» es corrección inmediata; la segunda ya pide supervisor.
  await page.keyboard.press('-');
  await expect(total(page)).toHaveText(mx(15));
  await page.keyboard.press('-');
  await expect(page.getByText('Pide supervisor')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(total(page)).toHaveText(mx(15));
});

test('F10 quita el renglón seleccionado con supervisor; Esc no deja nada en el libro', async ({ page }) => {
  await escanear(page, PALETA.clave);
  await escanear(page, AGUA.clave);
  await page.clock.fastForward(16_000);
  // El ticket se pinta del más nuevo al más viejo: el agua arriba y seleccionada; ↓ baja a la paleta.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('F10');
  await expect(page.locator('.cj-box-act .cj-h2')).toHaveText('Quitar renglón: PALETA FRESA E2E · ' + mx(7.5));
  await page.keyboard.press('Escape');
  expect(tipos(await leerLibro(page))).toEqual(['turno_abierto']);
  await page.keyboard.press('F10');
  await page.keyboard.press('3');
  await teclear(page, '5678', 'Enter');
  await expect(aviso(page)).toHaveText('Autorizado: producto dañado o caducado.');
  await expect(total(page)).toHaveText(mx(12));
  await expect(page.locator('tr.cj-quitado')).toContainText('PALETA FRESA E2E');
  await expect(page.locator('tr.cj-quitado')).toContainText('Quitado · Producto dañado o caducado · autorizó supervisor (práctica)');
  const q = (await leerLibro(page)).at(-1)!;
  expect(q.payload).toMatchObject({ accion: 'quitar', motivo: 'Producto dañado o caducado', renglon: { codigo: PALETA.clave, cantidad: 1, importe_con_impuestos: 7.5, quitado: null } });
  // El renglón va como estaba ANTES de quitarlo: lo que se quitó, con su importe.
});

test('Ctrl+Supr cancela el ticket con supervisor: el libro guarda lo que traía y el folio avanza', async ({ page }) => {
  await escanear(page, '2*' + PALETA.clave);
  await escanear(page, AGUA.clave);
  await page.keyboard.press('Control+Delete');
  // 2 × 7.50 + 12 = $27.00
  await expect(page.locator('.cj-box-act .cj-h2')).toHaveText('Cancelar el ticket completo · ' + mx(27));
  await page.keyboard.press('1');
  await teclear(page, '9999', 'Enter');
  await expect(aviso(page)).toHaveText('Ticket cancelado con autorización.');
  await expect(page.locator('.cj-cap b').first()).toHaveText('Ticket P-000002');
  expect(await filas(page)).toEqual([]);
  const c = (await leerLibro(page)).at(-1)!;
  expect(c.kind).toBe('ticket_cancelado');
  expect(c.payload).toMatchObject({ folio: 'P-000001', motivo: 'El cliente ya no lo quiere', total_con_impuestos: 27, autorizacion: 'pin_sin_validar' });
  expect(c.payload.renglones.map((r: { codigo: string; cantidad: number }) => [r.codigo, r.cantidad])).toEqual([[PALETA.clave, 2], [AGUA.clave, 1]]);
});

test('HALLAZGO: «−» seguido (tecla sostenida, ~0 ms) mientras se guarda en el libro: las teclas se pierden y caen como texto en la línea de comandos', async ({ page }) => {
  // Medido el 2026-12-18 contra el bundle de prod: 3 «−» sin pausa → una sola baja ($22.50 → $15.00) y «--» en la línea
  // de comandos; con 30 ms entre teclas, las tres pasan. Mientras `anotar` guarda, `ocupado()` devuelve sin
  // `preventDefault()` para «−», así que el carácter entra al campo (ley 13: ninguna acción pierde trabajo).
  // La misma familia, vista al armar esta batería: F8 justo después de cobrar, F7 justo después de cancelar, F3 justo
  // después de F12 (mientras `cobrar()` lee el turno del libro) y F9 justo cuando el sensor ve abrirse la gaveta del
  // cobro se DESCARTAN sin aviso. El comentario de `ocupado` dice «las teclas esperan»; no esperan: se tiran.
  await escanear(page, '3*' + PALETA.clave);
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  await page.waitForTimeout(800);
  await hallazgo(async () => {
    expect({ total: await total(page).innerText(), linea: await cmd(page).inputValue() }).toEqual({ total: mx(0), linea: '' });
  });
});
