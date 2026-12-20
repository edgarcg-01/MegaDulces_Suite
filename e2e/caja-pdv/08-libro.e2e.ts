import { test, expect, type Page } from '@playwright/test';
import { AGUA, PALETA, SUC } from './apoyo/catalogo';
import {
  aCobro, abrirCaja, aviso, conectarGaveta, contar, escanear, huellaDe, leerLibro, prepararCaja, registrarCaja, sinFugas, teclear, tipos, type Sim,
} from './apoyo/simulador';

/**
 * Caso 9: lo que queda en el libro de la caja (IndexedDB) y lo que sube a la central. Una jornada entera, con la gaveta
 * conectada, y el orden exacto de los actos; cada evento sube a `POST commercial/pos/devices/:id/events`, encadenado con
 * la huella del anterior. La central de la prueba recalcula cada huella con su propio código.
 *
 * Sin la central, lo cobrado se queda en el equipo y sale solo cuando vuelve. Y la prueba negativa del instrumento: un
 * evento alterado en el equipo lo rechaza la central de la prueba (si no lo rechazara, esta batería no vería nada).
 */
let sim: Sim | undefined;
test.afterEach(() => sinFugas(sim));

const cabecera = (page: Page) => page.locator('.cj-head');
const cerrar = async (page: Page) => { sim!.agente.abierta = false; await expect(cabecera(page).getByText('Gaveta cerrada')).toBeVisible(); };
const abiertaVista = (page: Page) => expect(cabecera(page).getByText('Gaveta abierta: ciérrala para cobrar')).toBeVisible();

test('una jornada: 13 actos en orden, todos en la central con su huella y su cadena, y la pantalla dice «Todo enviado»', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.clock.install();
  await abrirCaja(page);
  await registrarCaja(page);
  await conectarGaveta(page);
  await abiertaVista(page);
  await cerrar(page);
  await contar(page, { '500': 1 });
  await abiertaVista(page);
  await cerrar(page);
  // Ticket en efectivo: 3 × 7.50 + 12 = 34.50.
  await escanear(page, '3*' + PALETA.clave);
  await escanear(page, AGUA.clave);
  await teclear(page, '50', 'F12');
  await abiertaVista(page);
  await cerrar(page);
  // Ticket con tarjeta: 7.50, sin gaveta.
  await escanear(page, PALETA.clave);
  await aCobro(page);
  await page.keyboard.press('F2');
  await teclear(page, '556677', 'Enter');
  await expect(page.locator('.cj-box-ok .cj-lbl')).toHaveText('Cobrado con tarjeta de crédito');
  // Retiro de $200: la orden va al libro, la gaveta se abre (el sensor lo ve) y luego el retiro.
  await page.keyboard.press('F8');
  await abiertaVista(page);
  await contar(page, { '200': 1 }, false);
  await teclear(page, '4321', 'Enter');
  await expect(aviso(page)).toContainText('Retiro R-0001 por $200.00');
  await cerrar(page);
  // Corte: 500 + 34.50 − 200 = 334.50, contado exacto (3×100, 1×20, 1×10, 2×2, 1×0.50).
  await page.keyboard.press('F7');
  await abiertaVista(page);
  await contar(page, { '100': 3, '20': 1, '10': 1, '2': 2, '0.5': 1 });
  await expect(aviso(page)).toContainText('Corte entregado: contaste $334.50.');

  const libro = await leerLibro(page);
  expect(libro.map((e) => e.kind === 'gaveta_abierta' ? `gaveta:${e.payload.motivo}${e.payload.orden ? '(orden)' : ''}` : e.kind)).toEqual([
    'gaveta:calibracion', 'turno_abierto', 'gaveta:apertura_turno', 'ticket_cerrado', 'gaveta:cobro_efectivo', 'ticket_cerrado',
    'gaveta:retiro(orden)', 'gaveta:retiro', 'retiro', 'gaveta:arqueo(orden)', 'gaveta:arqueo', 'corte', 'turno_cerrado',
  ]);
  expect(libro.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  expect(libro.find((e) => e.kind === 'corte')!.payload).toMatchObject({ esperado: 334.5, contado: 334.5, diferencia: 0 });
  // Cadena: cada huella es la de su contenido, y cada evento apunta a la del anterior.
  for (const [i, e] of libro.entries()) {
    const { destino: _local, ...ev } = e;
    expect(e.hash, `huella del seq ${e.seq}`).toBe(huellaDe(ev));
    expect(e.prev_hash).toBe(i === 0 ? null : libro[i - 1].hash);
    expect(e.payload.practica, 'todo acto de la caja de práctica lo dice').toBe(true);
  }
  // Todo subió a la central, por el endpoint de lotes de ESTE equipo, y el equipo lo sabe. Observación medida: el último
  // acto (turno_cerrado) se anota mientras sube el corte, y `subir()` no arranca otra subida encima: sale en la vuelta
  // de 30 s. Se adelanta el reloj en vez de esperarla.
  await page.clock.fastForward(31_000);
  await expect.poll(() => sim!.central.size, { timeout: 15_000 }).toBe(13);
  const deviceId = libro[0].device_id;
  expect(new Set(sim.lotes.map((l) => l.device_id))).toEqual(new Set([deviceId]));
  expect([...sim.central.values()].map((e) => e.hash)).toEqual(libro.map((e) => e.hash));
  await expect.poll(async () => [...new Set((await leerLibro(page)).map((e) => e.destino))]).toEqual(['confirmado']);
  await expect(cabecera(page).getByText('Todo enviado')).toBeVisible();
});

test('sin central: lo cobrado se queda en el equipo, la caja lo dice y sale solo a la siguiente vuelta (30 s)', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.clock.install();
  await abrirCaja(page);
  await registrarCaja(page);
  sim.centralCaida = true;
  await contar(page, { '500': 1 });
  await escanear(page, PALETA.clave);
  await teclear(page, '10', 'F12');
  await expect(page.locator('.cj-box-ok')).toBeVisible();
  await expect(cabecera(page).getByText('2 movimientos guardados en la caja: se reintenta solo')).toBeVisible();
  expect(sim.central.size).toBe(0);
  expect(tipos(await leerLibro(page))).toEqual(['turno_abierto', 'ticket_cerrado']);
  sim.centralCaida = false;
  await page.clock.fastForward(31_000);
  await expect(cabecera(page).getByText('Todo enviado')).toBeVisible();
  expect(sim.central.size).toBe(2);
});

test('CONTROL del instrumento: un evento alterado en el equipo lo rechaza la central de la prueba y la caja lo dice en rojo', async ({ page, context }) => {
  sim = await prepararCaja(page, context, { sucursalPropia: SUC });
  await page.clock.install();
  await abrirCaja(page);
  await registrarCaja(page);
  sim.centralCaida = true;
  await contar(page, { '500': 1 });
  await expect(cabecera(page).getByText('1 movimiento guardado en la caja: se reintenta solo')).toBeVisible();
  // Alguien cambia el fondo de $500 a $5,000 en la copia del equipo, sin volver a sellar.
  await page.evaluate(() => new Promise<void>((res, rej) => {
    const r = indexedDB.open('md-caja-libro');
    r.onsuccess = () => {
      const tx = r.result.transaction('eventos', 'readwrite');
      const st = tx.objectStore('eventos');
      const g = st.get(1);
      g.onsuccess = () => { const f = g.result; f.ev.payload.fondo = 5000; st.put(f); };
      tx.oncomplete = () => { r.result.close(); res(); };
      tx.onerror = () => rej(tx.error);
    };
    r.onerror = () => rej(r.error);
  }));
  sim.centralCaida = false;
  await page.clock.fastForward(31_000);
  await expect.poll(() => sim!.rechazos).toEqual([{ seq: 1, motivo: 'huella_no_coincide' }]);
  await expect(cabecera(page).getByText('1 movimiento rechazado: avisa a Sistemas')).toBeVisible();
  expect(sim.central.size).toBe(0);
  // El rechazo es lo que esta prueba busca: se limpia para que `sinFugas` mida lo demás.
  sim.rechazos = [];
});
