/**
 * `[PDV.AUT]` AUT.2 — El turno de la caja sale de su libro. Los actos se arman con las MISMAS funciones que usa la
 * pantalla (`actos-caja.ts`) y se sellan con `LibroCaja`, así que la prueba cruza la frontera acto → libro → turno.
 * Los importes esperados están hechos a mano en cada caso.
 */
import { createHash, randomUUID } from 'node:crypto';
import { problemasDelEvento } from '@megadulces/contracts/pos/protocolo-caja';
import type { EventoCaja, RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import type { LineaCaja } from '../caja-motor';
import { AlmacenEnMemoria, DIAS_DE_COPIA, LibroCaja } from './libro-caja';
import { actoCorte, actoRetiro, actoTicketCerrado, actoTurnoAbierto, actoTurnoCerrado } from './actos-caja';
import { esperadoEnGaveta, marcaDePoda, turnoDelLibro } from './turno-del-libro';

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
  let reloj = new Date('2026-12-15T09:00:00-06:00');
  const l = new LibroCaja(almacen, {
    sha256: async (t) => createHash('sha256').update(t, 'utf8').digest('hex'),
    uuid: randomUUID, ahora: () => reloj,
    candado: (_n, fn) => fn(), subir: async (_id, evs) => todoNuevo(evs),
  });
  return { l, almacen, avanzar: (ms: number) => { reloj = new Date(reloj.getTime() + ms); } };
}

/** Un turno con fondo de $1,000, dos tickets (uno en efectivo con cambio, uno con tarjeta) y un retiro de $200. */
async function turnoTipico(l: LibroCaja) {
  await l.registrada('04', 'Caja 1');
  await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
  // Efectivo: recibió $500, el ticket es $230, cambio $270 → en la gaveta se quedan $230.
  await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 230, [{ forma: 'Efectivo', recibido: 500, aplicado: 230, cambio: 270 }]));
  // Tarjeta: no entra a la gaveta.
  await l.anotar(actoTicketCerrado('CAJERA1', 't2', 'P-000002', [linea()], 100, [{ forma: 'Tarjeta de débito', recibido: 100, aplicado: 100, cambio: 0, referencia: '123456' }]));
  // Mixto: $50 en efectivo y $70 con transferencia → $50 a la gaveta.
  await l.anotar(actoTicketCerrado('CAJERA1', 't3', 'P-000003', [linea()], 120, [
    { forma: 'Efectivo', recibido: 50, aplicado: 50, cambio: 0 },
    { forma: 'Transferencia', recibido: 70, aplicado: 70, cambio: 0, referencia: 'ABC123' },
  ]));
  await l.anotar(actoRetiro('CAJERA1', 'R-0001', { '200': 1 }));
}

describe('[PDV.AUT] AUT.2 — el turno sale del libro de la caja', () => {
  it('sin nada anotado no hay turno', async () => {
    const { l } = armar();
    await l.registrada('04', 'Caja 1');
    expect(await l.turnoAbierto()).toBeNull();
  });

  it('reconstruye fondo, efectivo cobrado y retiros; lo esperado es 1,000 + 230 + 50 − 200 = 1,080', async () => {
    const { l } = armar();
    await turnoTipico(l);
    const t = await l.turnoAbierto();
    expect(t).toMatchObject({ seq: 1, cajera: 'CAJERA1', fondo: 1000, efectivo_cobrado: 280 });
    expect(t!.retiros.map((r) => [r.folio, r.monto])).toEqual([['R-0001', 200]]);
    expect(esperadoEnGaveta(t!)).toBe(1080);
  });

  it('un turno anterior ya cerrado no se mezcla con el abierto', async () => {
    const { l } = armar();
    await turnoTipico(l);
    await l.anotar(actoTurnoCerrado('CAJERA1', 'corte entregado'));
    await l.anotar(actoTurnoAbierto('CAJERA2', { '100': 5 }));
    const t = await l.turnoAbierto();
    expect(t).toMatchObject({ cajera: 'CAJERA2', fondo: 500, efectivo_cobrado: 0, retiros: [] });
  });

  it('el corte cierra el turno aunque turno_cerrado no se haya guardado', async () => {
    const { l } = armar();
    await turnoTipico(l);
    const t = (await l.turnoAbierto())!;
    await l.anotar(actoCorte('CAJERA1', { '1000': 1, '50': 1 }, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }));
    expect(await l.turnoAbierto()).toBeNull();
  });

  it('el corte lleva contado, esperado y diferencia (contado − esperado: faltan $30) y la central lo aceptaría', async () => {
    const { l } = armar();
    await turnoTipico(l);
    const t = (await l.turnoAbierto())!;
    // Contó $1,050 ($1,000 + $50) donde debía haber $1,080: faltan $30.
    const ev = await l.anotar(actoCorte('SUPERVISORA', { '1000': 1, '50': 1 }, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }));
    expect(problemasDelEvento(ev)).toEqual([]);
    expect(ev.kind).toBe('corte');
    expect(ev.actor).toBe('SUPERVISORA');
    expect(ev.payload).toMatchObject({
      practica: true, moneda: 'MXN', turno_seq: 1, cajera: 'CAJERA1',
      contado: 1050, esperado: 1080, diferencia: -30, denominations: { '1000': 1, '50': 1 },
    });
  });

  it('NEGATIVA: un retiro sin monto frena; no se suma como cero', () => {
    const base = { v: 1, device_id: 'd', warehouse_code: '04', actor: 'C', authorized_by: null, prev_hash: null, hash: 'h', occurred_at: '2026-12-15T09:00:00-06:00' };
    const evs = [
      { ...base, event_id: 'a', seq: 1, kind: 'turno_abierto', payload: { fondo: 100 } },
      { ...base, event_id: 'b', seq: 2, kind: 'retiro', payload: { folio: 'R-1' } },
    ] as unknown as EventoCaja[];
    expect(() => turnoDelLibro(evs)).toThrow(/no dice su monto/);
  });

  it(`el turno abierto no se poda aunque pase de ${DIAS_DE_COPIA} días; cerrado, sí`, async () => {
    const { l, almacen, avanzar } = armar();
    await turnoTipico(l);
    await l.subirPendientes();
    avanzar((DIAS_DE_COPIA + 1) * 86_400_000);
    await l.anotar(actoRetiro('CAJERA1', 'R-0002', { '100': 1 }));
    await l.subirPendientes();
    expect(almacen.eventos.size).toBe(6);
    expect(esperadoEnGaveta((await l.turnoAbierto())!)).toBe(980);
    // Se cierra: lo confirmado viejo ya se puede podar.
    await l.anotar(actoTurnoCerrado('CAJERA1', 'corte entregado'));
    await l.subirPendientes();
    avanzar((DIAS_DE_COPIA + 1) * 86_400_000);
    await l.anotar(actoTurnoAbierto('CAJERA2', { '100': 1 }));
    await l.subirPendientes();
    expect([...almacen.eventos.keys()]).toEqual([8]);
  });

  it('marcaDePoda: con turno abierto nunca llega a su apertura', () => {
    expect(marcaDePoda(50, { seq: 10 })).toBe(9);
    expect(marcaDePoda(5, { seq: 10 })).toBe(5);
    expect(marcaDePoda(50, null)).toBe(50);
  });
});
