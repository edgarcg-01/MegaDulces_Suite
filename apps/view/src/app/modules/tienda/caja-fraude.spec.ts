/**
 * Auditoría de prevención de pérdidas (pedido de Edgar, 2026-12-17): huecos por los que una cajera podría quedarse con
 * efectivo y que se pueden demostrar SIN navegador, con las mismas funciones que usa la pantalla y el libro.
 *
 * Cada `it` es un ATAQUE que hoy funciona: la prueba pasa en verde mientras el hueco siga abierto. Cuando se cierre,
 * la prueba debe ponerse en rojo y reescribirse como negativa (la compuerta que lo frena).
 *
 * La «central» de aquí replica SÓLO las validaciones puras de `libs/commercial/src/lib/commercial-pos/pos-libro.ts`
 * (`ingerirLoteCaja`): forma (`problemasDelEvento`), huella recalculada, consecutivo ocupado y cadena con el vecino. No
 * mira el payload: tampoco lo mira el servidor.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  problemasDelEvento, textoParaHuella, type EventoCaja, type RespuestaLoteCaja, type ResultadoEventoCaja,
} from '@megadulces/contracts/pos/protocolo-caja';
import type { LineaCaja } from './caja-motor';
import { esCorreccionInmediata } from './caja-motor';
import { AlmacenEnMemoria, LibroCaja } from './caja-libro/libro-caja';
import { actoCorte, actoRetiro, actoTicketCerrado, actoTurnoAbierto } from './caja-libro/actos-caja';
import { esperadoEnGaveta } from './caja-libro/turno-del-libro';
import { errorReferencia, formaPorTecla } from './caja-libro/formas-de-pago';

const sha = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');

const linea = (o: Partial<LineaCaja> = {}): LineaCaja => ({
  codigo: '7501', nombre: 'Paleta de cajeta', unidad: 'PZA', lista: 100, escalera: [],
  ivaPct: 0, iepsPct: 8, granel: false, cantidad: 3, quitado: null, presentaciones: [], ...o,
});

/** Las validaciones puras de `ingerirLoteCaja`, en memoria. */
class CentralSimulada {
  readonly guardados = new Map<number, EventoCaja>();
  recibir(evs: EventoCaja[]): RespuestaLoteCaja {
    const resultados: ResultadoEventoCaja[] = [];
    for (const e of [...evs].sort((a, b) => a.seq - b.seq)) {
      const rech = (motivo: ResultadoEventoCaja['motivo']) => resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'rechazado', motivo });
      if (problemasDelEvento(e).length) { rech('mal_formado'); continue; }
      if (sha(textoParaHuella(e)) !== e.hash) { rech('huella_no_coincide'); continue; }
      if (this.guardados.has(e.seq)) { rech('seq_ocupado'); continue; }
      const previo = this.guardados.get(e.seq - 1);
      if (previo && previo.hash !== e.prev_hash) { rech('cadena_rota'); continue; }
      this.guardados.set(e.seq, e);
      resultados.push({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' });
    }
    const seqs = [...this.guardados.keys()];
    let marca = 0;
    while (this.guardados.has(marca + 1)) marca++;
    const max = Math.max(0, ...seqs);
    const huecos: number[] = [];
    for (let n = 1; n <= max; n++) if (!this.guardados.has(n)) huecos.push(n);
    return { device_id: evs[0]?.device_id ?? '', marca, max, huecos, resultados };
  }
}

function caja(opts: { conRed: () => boolean }) {
  const almacen = new AlmacenEnMemoria();
  const central = new CentralSimulada();
  const l = new LibroCaja(almacen, {
    sha256: async (t) => sha(t), uuid: randomUUID, ahora: () => new Date('2026-12-17T10:00:00-06:00'),
    candado: (_n, fn) => fn(),
    subir: async (_id, evs) => { if (!opts.conRed()) throw new Error('sin red'); return central.recibir(JSON.parse(JSON.stringify(evs))); }, // viaja por HTTP como JSON
  });
  return { l, almacen, central };
}

const efectivo = (total: number) => [{ forma: 'Efectivo', recibido: total, aplicado: total, cambio: 0 }];

describe('Control del instrumento: la central simulada SÍ da rojo con lo que el protocolo frena', () => {
  it('editar el payload sin volver a sellar → alarma huella_no_coincide (y lo de en medio no se puede tapar)', async () => {
    let red = false;
    const { l, almacen, central } = caja({ conRed: () => red });
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
    const medio = await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, efectivo(300)));
    const ultimo = await l.anotar(actoRetiro('CAJERA1', 'R-0001', { '100': 1 }));
    almacen.eventos.delete(medio.seq);
    almacen.eventos.set(ultimo.seq, { ev: { ...ultimo, payload: { ...ultimo.payload, monto: 900 } }, destino: 'pendiente', intentos: 0 });
    red = true;
    const r = await l.subirPendientes();
    expect(r).toMatchObject({ estado: 'subido', nuevos: 1, alarmas: 1, marca: 1 }); // el 3 alterado queda en alarma y el 2 nunca llega
    expect(central.guardados.has(ultimo.seq)).toBe(false);
  });
});

describe('Auditoría de fraude de la caja — huecos que hoy funcionan', () => {
  it('🔴 sin red, borrar del equipo un ticket en efectivo antes de que suba: la cadena sigue íntegra, sin hueco, y el corte «cuadra»', async () => {
    let red = false;
    const { l, almacen, central } = caja({ conRed: () => red });
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 })); // fondo $1,000
    const ticket = await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, efectivo(300)));
    // La cajera (DevTools → Application → IndexedDB «md-caja-libro» → eventos) borra la cola: el ticket es el último.
    almacen.eventos.delete(ticket.seq);
    const t = (await l.turnoAbierto())!;
    expect(esperadoEnGaveta(t)).toBe(1000); // debía ser 1,300
    // Cuenta $1,300 en la gaveta, se queda $300 y entrega $1,000: el corte dice diferencia 0.
    const corte = await l.anotar(actoCorte('CAJERA1', { '500': 2 }, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }));
    expect(corte.seq).toBe(2); // ocupó el consecutivo del ticket borrado
    expect(corte.payload['diferencia']).toBe(0);
    red = true;
    const r = await l.subirPendientes();
    expect(r).toMatchObject({ estado: 'subido', alarmas: 0, huecos: [] });
    expect(central.guardados.size).toBe(2);
    // El único rastro: el folio P-000001 nunca llega a la central (nadie revisa saltos de folio).
    expect([...central.guardados.values()].some((e) => e.payload['folio'] === 'P-000001')).toBe(false);
  });

  it('🔴 la huella no lleva llave: un evento aún sin subir se reescribe (esperado = contado) y la central lo acepta', async () => {
    let red = false;
    const { l, almacen, central } = caja({ conRed: () => red });
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
    await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, efectivo(300)));
    const t = (await l.turnoAbierto())!;
    const corte = await l.anotar(actoCorte('CAJERA1', { '500': 2 }, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }));
    expect(corte.payload['diferencia']).toBe(-300); // faltan $300: la encargada lo vería
    // Reescribe el corte: esperado = contado, diferencia 0, y de paso lo marca como práctica. Vuelve a sellar con SHA-256.
    const { hash: _h, ...sinHuella } = corte;
    const falso = { ...sinHuella, payload: { ...corte.payload, esperado: 1000, diferencia: 0, practica: true } } as EventoCaja;
    falso.hash = sha(textoParaHuella(falso));
    almacen.eventos.set(corte.seq, { ev: falso, destino: 'pendiente', intentos: 0 });
    red = true;
    const r = await l.subirPendientes();
    expect(r).toMatchObject({ estado: 'subido', alarmas: 0 });
    expect(central.guardados.get(corte.seq)!.payload).toMatchObject({ esperado: 1000, diferencia: 0 });
  });

  it('🔴 un cobro en efectivo anotado como transferencia (referencia inventada) no entra a lo esperado ni abre la gaveta', async () => {
    const { l } = caja({ conRed: () => true });
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
    // La referencia sólo se revisa por forma: desde [PDV.SEG] «AAAA» o «0000» ya no pasan, pero una inventada y creíble sí.
    // Lo que la cierra es conciliar con el banco.
    expect(errorReferencia(formaPorTecla('F4')!, '483920')).toBeNull();
    expect(errorReferencia(formaPorTecla('F2')!, '1234')).toBeNull();
    await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, [
      { forma: 'Transferencia', recibido: 300, aplicado: 300, cambio: 0, referencia: '483920' },
    ]));
    // El cliente pagó $300 en billetes; la cajera se los guarda: lo esperado sigue en el fondo.
    expect(esperadoEnGaveta((await l.turnoAbierto())!)).toBe(1000);
  });

  it('🔴 el fondo lo cuenta y declara la cajera sola: declarar de menos deja dinero libre que el corte no ve', async () => {
    const { l } = caja({ conRed: () => true });
    await l.registrada('04', 'Caja 1');
    // Recibió $1,000 de fondo; declara $500.
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 1 }));
    await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, efectivo(300)));
    const t = (await l.turnoAbierto())!;
    expect(esperadoEnGaveta(t)).toBe(800);
    // En la gaveta hay $1,300; entrega $800 y se queda $500: diferencia 0.
    const corte = await l.anotar(actoCorte('CAJERA1', { '500': 1, '100': 3 }, { seq: t.seq, cajera: t.cajera, esperado: esperadoEnGaveta(t) }));
    expect(corte.payload['diferencia']).toBe(0);
  });

  it('🔴 el retiro lo declara quien lo entrega: sin quién lo recibió, inflarlo baja lo esperado', async () => {
    const { l } = caja({ conRed: () => true });
    await l.registrada('04', 'Caja 1');
    await l.anotar(actoTurnoAbierto('CAJERA1', { '500': 2 }));
    await l.anotar(actoTicketCerrado('CAJERA1', 't1', 'P-000001', [linea()], 300, efectivo(300)));
    // Anota un retiro de $500 y entrega $200; el PIN de quien recibe no se valida ni se guarda.
    const ret = await l.anotar(actoRetiro('CAJERA1', 'R-0001', { '500': 1 }));
    expect(ret.authorized_by).toBeNull();
    expect(ret.payload['autorizacion']).toBe('pin_sin_validar');
    expect(esperadoEnGaveta((await l.turnoAbierto())!)).toBe(800);
  });

  it('🟠 el actor lo escribe la caja: un acto a nombre de otra persona pasa la forma y la huella', async () => {
    const { l, central } = caja({ conRed: () => true });
    await l.registrada('04', 'Caja 1');
    await l.anotar({ kind: 'ticket_cancelado', actor: 'OTRA_CAJERA', authorized_by: 'ENCARGADA', payload: { practica: false, total_con_impuestos: 300 } });
    const r = await l.subirPendientes();
    expect(r).toMatchObject({ estado: 'subido', nuevos: 1, alarmas: 0 });
    // La central guarda el actor y el autorizador tal como vinieron (el servidor sólo agrega `submitted_by`).
    expect(central.guardados.get(1)).toMatchObject({ actor: 'OTRA_CAJERA', authorized_by: 'ENCARGADA' });
  });

  it('🟠 la corrección sin supervisor depende sólo del último toque: cada cambio reabre la ventana de 15 s', () => {
    // `tocar()` (tienda-caja.component.ts) pone `ultimo = {indice, en: ahora}` en CADA cambio del renglón, también con «+».
    const t0 = 1_000_000;
    // Escaneó hace 10 minutos: «-» pediría supervisor…
    expect(esCorreccionInmediata({ indice: 0, en: t0 }, 0, t0 + 600_000)).toBe(false);
    // …pero «+» toca el renglón y lo reabre: «-» y «-» de nuevo quedan como corrección inmediata.
    const tocadoConMas = t0 + 600_000;
    expect(esCorreccionInmediata({ indice: 0, en: tocadoConMas }, 0, tocadoConMas + 1_000)).toBe(true);
    expect(esCorreccionInmediata({ indice: 0, en: tocadoConMas + 1_000 }, 0, tocadoConMas + 2_000)).toBe(true);
  });
});
