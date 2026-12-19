import { test, expect, type Page } from '@playwright/test';
import { AGUA, CHICLE, CLIENTES, PALETA, SUC, SUC_NOMBRE, cent, impuestosDe, mx } from './apoyo/catalogo';
import { cabe, leerTicket, type Ticket } from './apoyo/escpos';
import { aCobro, CAJERA_MAYUS, abrirCaja, abrirTurno, aviso, conectarGaveta, escanear, leerLibro, prepararCaja, sinFugas, teclear, total, type Sim } from './apoyo/simulador';

/**
 * Caso 7: F9 con el programa de la caja. Los bytes que llegan a `/v1/enviar` se leen con un lector ESC/POS propio
 * (`apoyo/escpos.ts`) y se revisan contra la hoja hecha a mano:
 *
 *   10001 PALETA FRESA E2E      3 PZA  × 7.50   IVA16 IEPS8   $22.50
 *   10002 CHICLE MENTA E2E     12 PZA  × 2.20   IVA16 IEPS8   $26.40   (mayoreo desde 10: antes $2.50)
 *   10004 AGUA NATURAL E2E 1L   1 PZA  × 12.00  IVA 0%        $12.00
 *   TOTAL $60.90 · Efectivo $100.00 · Cambio $39.10 · ahorro 12 × 0.30 = $3.60
 *   IVA 16 % incluido: 22.50·16/116 + 26.40·16/116 = 3.1034 + 3.6414 = $6.74
 */
const ANCHO = 42;
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

async function venderEImprimir(page: Page): Promise<Ticket> {
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await conectarGaveta(page);
  await expect(aviso(page)).toContainText('Gaveta conectada');
  sim!.agente.abierta = false;
  await expect(page.locator('.cj-head').getByText('Gaveta cerrada')).toBeVisible();
  await page.keyboard.press('F5');
  await teclear(page, 'esquina', 'Enter');
  await escanear(page, '3*' + PALETA.clave);
  await escanear(page, '12*' + CHICLE.clave);
  await escanear(page, AGUA.clave);
  await expect(total(page)).toHaveText(mx(60.9));
  await teclear(page, '100', 'F12');
  await expect(page.locator('.cj-box-ok .cj-total')).toHaveText(mx(39.1));
  // La gaveta se abre con el cobro y la caja anota esa apertura; un F9 en ese instante se descarta (ver el HALLAZGO de
  // 02-quitar-y-cancelar): se espera a que quede anotada, como esperaría la cajera a ver la gaveta abierta.
  await expect(page.locator('.cj-head').getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();
  await expect.poll(async () => (await leerLibro(page)).some((e) => e.payload.motivo === 'cobro_efectivo')).toBe(true);
  const antes = sim!.agente.envios.length;
  await page.keyboard.press('F9');
  await expect(aviso(page)).toHaveText('Ticket enviado a la impresora.');
  const nuevos = sim!.agente.envios.slice(antes).filter((e) => !(e.bytes[0] === 0x1b && e.bytes[1] === 0x70));
  expect(nuevos.length, 'un F9, un envío').toBe(1);
  return leerTicket(nuevos[0].bytes);
}

test.beforeEach(async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await abrirCaja(page);
});

test('F9: cada renglón cabe en su letra, las columnas caen donde van, los totales cuadran y el folio va en CODE128', async ({ page }) => {
  const t = await venderEImprimir(page);
  const textos = t.renglones.map((r) => r.texto);
  // Nada se sale del rollo.
  for (const r of t.renglones) expect(r.texto.length, `«${r.texto}» no cabe`).toBeLessThanOrEqual(cabe(r, ANCHO));
  expect(t.tabla, 'la tabla PC850 (ESC t 2) para los acentos').toBe(2);

  // Arriba: marca en doble ancho, práctica en negritas, fecha y folio al ancho exacto, caja y cajera, cliente.
  expect(t.renglones[0]).toMatchObject({ texto: 'MEGA DULCES', ancho: 2, alto: 2, centrado: true });
  expect(t.renglones.find((r) => r.texto === 'TICKET DE PRÁCTICA')).toMatchObject({ negrita: true, centrado: true });
  expect(textos).toContain(`Sucursal ${SUC_NOMBRE} - [DOMICILIO, CP]`);
  const folio = textos.find((x) => x.endsWith('Folio P-000001'))!;
  expect(folio).toMatch(/^\d{2}\/\d{2}\/\d{2} \d{2}:\d{2} +Folio P-000001$/);
  expect(folio.length).toBe(ANCHO);
  expect(textos).toContain('Caja 1 - Atendió ' + CAJERA_MAYUS);
  expect(textos).toContain(`Cliente: ${CLIENTES[0].nombre} (${CLIENTES[0].clave})`);
  expect(t.renglones.find((r) => r.texto === 'RFC del cliente ' + CLIENTES[0].rfc)?.chica).toBe(true);

  // Partidas: renglón 1 código y descripción; renglón 2 cantidad (col 2), P.U. que TERMINA en la col 19, impuesto desde
  // la col 21 e importe pegado a la derecha (col 42).
  const partida = (desc: string) => { const i = textos.indexOf(desc); expect(i, desc).toBeGreaterThan(-1); return textos[i + 1]; };
  const columnas = (l: string, cant: string, pu: string, imp: string, importe: string) => {
    expect(l.length).toBe(ANCHO);
    expect(l.slice(0, 10)).toBe('  ' + cant.padEnd(8));
    expect(l.slice(10, 19)).toBe(('x ' + pu).padStart(9));
    expect(l.slice(21).startsWith(imp)).toBe(true);
    expect(l.endsWith(' ' + importe)).toBe(true);
  };
  columnas(partida('10001 PALETA FRESA E2E'), '3 PZA', '7.50', 'IVA16 IEPS8', mx(22.5));
  columnas(partida('10002 CHICLE MENTA E2E'), '12 PZA', '2.20', 'IVA16 IEPS8', mx(26.4));
  columnas(partida('10004 AGUA NATURAL E2E 1L'), '1 PZA', '12.00', 'IVA 0%', mx(12));
  expect(t.renglones.find((r) => r.texto.includes('Mayoreo desde 10'))).toMatchObject({ texto: '    Mayoreo desde 10: antes $2.50 c/u', chica: true });

  // Totales: cada uno al ancho exacto con su importe a la derecha.
  const fila = (izq: string) => textos.find((x) => x.startsWith(izq + ' '))!;
  const iva = cent(impuestosDe(22.5, 16, 8).iva + impuestosDe(26.4, 16, 8).iva);
  expect(iva).toBe(6.74);
  expect(fila('IVA 16% incluido')).toBe('IVA 16% incluido'.padEnd(ANCHO - mx(iva).length) + mx(iva));
  const tot = t.renglones.find((r) => r.texto.startsWith('TOTAL'))!;
  expect(tot).toMatchObject({ alto: 2, ancho: 1, negrita: true });
  expect(tot.texto).toBe('TOTAL'.padEnd(ANCHO - 6) + '$60.90');
  expect(fila('Efectivo')).toBe('Efectivo'.padEnd(ANCHO - 7) + '$100.00');
  expect(t.renglones.find((r) => r.texto.startsWith('Cambio'))!.texto).toBe('Cambio'.padEnd(ANCHO - 6) + '$39.10');
  expect(textos).toContain('16 artículos');
  expect(textos).toContain('Ahorraste $3.60 con precio de mayoreo');

  // El folio en código de barras, y sin QR mientras no haya página para facturar.
  expect(t.barras).toEqual(['{BP-000001']);
  expect(t.qr).toEqual([]);
  expect(textos).toContain('Pídela en caja con el folio P-000001.');
  // Avanza y corta una vez.
  expect(t.cortes).toBe(1);
  expect(t.avanceFinal).toBeGreaterThanOrEqual(4);
});

test('CONTROL F9: si la impresora no contesta (503) lo dice y no lo manda por el navegador', async ({ page }) => {
  await abrirTurno(page, { '500': 1 }, '$500.00');
  await conectarGaveta(page);
  await expect(aviso(page)).toContainText('Gaveta conectada');
  sim!.agente.abierta = false;
  await expect(page.locator('.cj-head').getByText('Gaveta cerrada')).toBeVisible();
  await escanear(page, AGUA.clave);
  await aCobro(page);
  await page.keyboard.press('F2');
  await teclear(page, '112233', 'Enter');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  sim!.agente.fallaEnvio = 503;
  let dialogos = 0;
  page.on('popup', () => dialogos++);
  await page.keyboard.press('F9');
  await expect(aviso(page)).toHaveText('La impresora no contestó. Revisa que esté prendida y con su cable de red. Luego vuelve a dar F9.');
  expect(dialogos, 'no abre la impresión del navegador').toBe(0);
});

// [PDV.SEG] Cerrado el 2026-12-19 en totalesCaja (base = importe / 1.16 / 1.08). Era HALLAZGO.
test('con IVA e IEPS a la vez, el IEPS del ticket impreso sale de la base, como manda la ley', async ({ page }) => {
  // Por ley el IVA se calcula sobre precio + IEPS: base = importe / 1.16 / 1.08. Con 22.50 y 26.40 (IVA 16 e IEPS 8):
  //   IEPS correcto = 0.08 × (22.50 + 26.40) / 1.2528 = $3.12; la caja calcula 26.40·8/108 + 22.50·8/108 = $3.62.
  //   Subtotal sin impuestos correcto = 60.90 − 6.74 − 3.12 = $51.04 (la caja imprime $50.54).
  // Ya está como HALLAZGO unitario en caja-adversarial.spec.ts; aquí se ve dónde lo lee la persona.
  const t = await venderEImprimir(page);
  const ieps = cent(impuestosDe(22.5, 16, 8).ieps + impuestosDe(26.4, 16, 8).ieps);
  expect(ieps).toBe(3.12);
  const textos = t.renglones.map((r) => r.texto);
  const deTicket = (izq: string) => textos.find((x) => x.startsWith(izq))?.split(' ').pop();
  expect({ ieps: deTicket('IEPS 8% incluido'), subtotal: deTicket('Subtotal sin impuestos') })
    .toEqual({ ieps: mx(ieps), subtotal: mx(cent(60.9 - 6.74 - ieps)) });
});
