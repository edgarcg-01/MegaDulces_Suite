/**
 * `[PDV.SEG]` Devoluciones (D9) y reimpresión con registro (PDV.25). Los actos se arman con las MISMAS funciones que usa la
 * pantalla y se sellan con `LibroCaja`, así que la prueba cruza la frontera acto → libro → lista y acto → libro → corte.
 * Los importes esperados están hechos a mano en cada caso.
 */
import { createHash, randomUUID } from 'node:crypto';
import { problemasDelEvento, type EventoCaja, type RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { totalesCaja, type LineaCaja } from '../caja-motor';
import { AlmacenEnMemoria, LibroCaja } from './libro-caja';
import { actoCorte, actoRetiro, actoTicketCerrado, actoTurnoAbierto } from './actos-caja';
import { BORDES_DE_TURNO, esperadoEnGaveta, turnoDelLibro } from './turno-del-libro';
import {
  actoTicketDevuelto, actoTicketImpreso, efectivoDelTicket, lineasDelTicket, marcaConCopia, porQueNoSeDevuelve, reembolsosEnPalabras,
  ticketsDelTurno,
} from './tickets-del-turno';

const linea = (o: Partial<LineaCaja> = {}): LineaCaja => ({
  codigo: '7501', nombre: 'Paleta de cajeta', unidad: 'PZA', lista: 12.5, escalera: [],
  ivaPct: 0, iepsPct: 8, granel: false, cantidad: 1, quitado: null, presentaciones: [], ...o,
});

const todoNuevo = (evs: EventoCaja[]): RespuestaLoteCaja => {
  const max = Math.max(...evs.map((e) => e.seq));
  return { device_id: evs[0].device_id, marca: max, max, huecos: [], resultados: evs.map((e) => ({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' as const })) };
};

function armar() {
  const almacen = new AlmacenEnMemoria();
  let reloj = new Date('2026-12-20T09:00:00-06:00');
  const l = new LibroCaja(almacen, {
    sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
    uuid: randomUUID, ahora: () => { reloj = new Date(reloj.getTime() + 60_000); return reloj; },
    candado: (_n, fn) => fn(), subir: async (_id, evs) => todoNuevo(evs),
  });
  return { l, almacen, delTurno: () => almacen.desdeElUltimo(BORDES_DE_TURNO) };
}

/** Fondo $1,000; t1 efectivo $230 (recibió $500); t2 tarjeta $100; t3 mixto $50 efectivo + $70 transferencia. */
async function turno(l: LibroCaja) {
  await l.registrada('04', 'Caja 1');
  await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
  await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea({ cantidad: 2, lista: 115 })], 230, [{ forma: 'Efectivo', recibido: 500, aplicado: 230, cambio: 270 }]));
  await l.anotar(actoTicketCerrado('CAJERA1', 't2', 'P-000002', [linea({ lista: 100 })], 100, [{ forma: 'Tarjeta de débito', recibido: 100, aplicado: 100, cambio: 0, referencia: '123456' }]));
  await l.anotar(actoTicketCerrado('CAJERA1', 't3', 'P-000003', [linea({ lista: 120 })], 120, [
    { forma: 'Efectivo', recibido: 50, aplicado: 50, cambio: 0 },
    { forma: 'Transferencia', recibido: 70, aplicado: 70, cambio: 0, referencia: 'ABC123' },
  ]));
}

describe('[PDV.SEG] tickets del turno — lista, reimpresión y devolución', () => {
  it('lista los tickets cobrados del turno, del más nuevo al más viejo, con su forma de pago', async () => {
    const { l, delTurno } = armar();
    await turno(l);
    const ts = ticketsDelTurno(await delTurno());
    expect(ts.map((t) => t.folio)).toEqual(['P-000003', 'P-000002', 'P-000001']);
    expect(ts[2]).toMatchObject({ total: 230, impresiones: 0, devuelto: null, pagos: [{ forma: 'efectivo', aplicado: 230, referencia: null }] });
    expect(ts[0].pagos.map((p) => p.forma)).toEqual(['efectivo', 'transferencia']);
  });

  it('después del corte no hay tickets que devolver (se devuelven en Kepler)', async () => {
    const { l, delTurno } = armar();
    await turno(l);
    await l.anotar(actoCorte('CAJERA1', { '500': 2 }, { seq: 2, cajera: 'CAJERA1', esperado: 1280 }));
    expect(ticketsDelTurno(await delTurno())).toEqual([]);
    // Control: sin el corte, la misma lista trae los tres.
    const otro = armar();
    await turno(otro.l);
    expect(ticketsDelTurno(await otro.delTurno())).toHaveLength(3);
  });

  it('cada impresión queda en el libro con su número de copia; el papel dice «COPIA n» desde la segunda', async () => {
    const { l, delTurno } = armar();
    await turno(l);
    const [, , t1] = ticketsDelTurno(await delTurno());
    const ev = await l.anotar(actoTicketImpreso('CAJERA1', t1, t1.impresiones));
    expect(problemasDelEvento(ev)).toEqual([]);
    expect(ev.payload).toMatchObject({ practica: true, ticket_id: 't1', folio: 'P-000001', copia: 0 });
    await l.anotar(actoTicketImpreso('CAJERA1', t1, 1));
    const despues = ticketsDelTurno(await delTurno()).find((t) => t.ticket_id === 't1')!;
    expect(despues.impresiones).toBe(2);
    expect(marcaConCopia('TICKET DE PRÁCTICA', 0)).toBe('TICKET DE PRÁCTICA');
    expect(marcaConCopia('TICKET DE PRÁCTICA', 2)).toBe('TICKET DE PRÁCTICA · COPIA 2');
  });

  it('la copia impresa dice el mismo total que el ticket cobrado', async () => {
    const { l, delTurno } = armar();
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
    // Mayoreo: 12 piezas a $10.50 (lista $12.50) = $126.00, más un renglón quitado que no cuenta.
    const original = [linea({ cantidad: 12, escalera: [{ desde: 12, precio: 10.5 }] }), linea({ codigo: '9', quitado: { motivo: 'No lo quiso', quien: 'x' } })];
    await l.anotar(actoTicketCerrado('CAJERA1', 't9', 'P-000009', original, 126, [{ forma: 'Efectivo', recibido: 200, aplicado: 126, cambio: 74 }]));
    const [t] = ticketsDelTurno(await delTurno());
    expect(totalesCaja(lineasDelTicket(t)).total).toBe(126);
    expect(totalesCaja(original).total).toBe(126);
  });

  it('devolver un ticket en efectivo baja lo esperado del corte; con tarjeta, no', async () => {
    const { l, delTurno } = armar();
    await turno(l);
    await l.anotar(actoRetiro('CAJERA1', 'R-0001', { '200': 1 }));
    // Antes: 1,000 + 230 + 50 − 200 = 1,080.
    expect(esperadoEnGaveta((await l.turnoAbierto())!)).toBe(1080);
    const [t3, t2] = ticketsDelTurno(await delTurno());
    const ev = await l.anotar(actoTicketDevuelto('CAJERA1', t3, 'El cliente lo regresa'));
    expect(problemasDelEvento(ev)).toEqual([]);
    expect(ev.payload).toMatchObject({ ticket_id: 't3', total_con_impuestos: 120, efectivo: 50, autorizacion: 'pin_sin_validar' });
    expect(ev.payload['reembolsos']).toEqual([
      { forma: 'efectivo', importe: 50, referencia: null },
      { forma: 'transferencia', importe: 70, referencia: 'ABC123' },
    ]);
    // Sale el efectivo de t3: 1,080 − 50 = 1,030.
    const t = (await l.turnoAbierto())!;
    expect(t.efectivo_devuelto).toBe(50);
    expect(esperadoEnGaveta(t)).toBe(1030);
    // Tarjeta: el dinero regresa por el banco, la gaveta no cambia.
    await l.anotar(actoTicketDevuelto('CAJERA1', t2, 'Se cobró mal'));
    expect(esperadoEnGaveta((await l.turnoAbierto())!)).toBe(1030);
  });

  it('un ticket devuelto se marca y no se devuelve dos veces', async () => {
    const { l, delTurno } = armar();
    await turno(l);
    const [, , t1] = ticketsDelTurno(await delTurno());
    expect(porQueNoSeDevuelve(t1)).toBeNull();
    await l.anotar(actoTicketDevuelto('CAJERA1', t1, 'Producto dañado o caducado'));
    const ya = ticketsDelTurno(await delTurno()).find((t) => t.ticket_id === 't1')!;
    expect(ya.devuelto?.motivo).toBe('Producto dañado o caducado');
    expect(porQueNoSeDevuelve(ya)).toBe('Este ticket ya se devolvió.');
  });

  it('el efectivo a devolver es lo aplicado, no lo recibido (el cambio ya se entregó)', () => {
    expect(efectivoDelTicket({ pagos: [{ forma: 'efectivo', aplicado: 230, referencia: null }] })).toBe(230);
    expect(efectivoDelTicket({ pagos: [{ forma: 'tarjeta_credito', aplicado: 100, referencia: '1234' }] })).toBe(0);
    expect(reembolsosEnPalabras({ pagos: [
      { forma: 'efectivo', aplicado: 50, referencia: null },
      { forma: 'tarjeta_debito', aplicado: 1234.5, referencia: '987654' },
      { forma: 'transferencia', aplicado: 70, referencia: 'ABC123' },
    ] })).toEqual([
      'Entrega $50.00 en efectivo de la gaveta',
      'Cancela en la terminal el cobro de $1,234.50 (ref. 987654)',
      'Regresa por transferencia $70.00 (ref. ABC123)',
    ]);
  });

  it('un turno que se lee sin el monto de una devolución frena: no se suma como cero', () => {
    const base = { v: 1, device_id: 'd', warehouse_code: '04', actor: 'C', authorized_by: null, prev_hash: null, hash: 'h' };
    const evs = [
      { ...base, event_id: 'a', seq: 1, kind: 'turno_abierto', occurred_at: '2026-12-20T09:00:00-06:00', payload: { fondo: 100 } },
      { ...base, event_id: 'b', seq: 2, kind: 'ticket_devuelto', occurred_at: '2026-12-20T09:05:00-06:00', payload: { efectivo: 'x' } },
    ] as unknown as EventoCaja[];
    expect(() => turnoDelLibro(evs)).toThrow(/no dice cuánto efectivo/);
  });
});
