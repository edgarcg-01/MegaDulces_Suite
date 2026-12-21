/**
 * `[PDV.SEG]` El folio del ticket sigue al último que anotó la caja: al abrirla ya no vuelve a P-000001 (medido en prod el
 * 2026-12-21: P-000001 trece veces en el mismo equipo de Yurécuaro). Con folios repetidos, devolver o reimprimir «P-000001»
 * no dice cuál ticket es.
 */
import { webcrypto } from 'node:crypto';
import type { EventoCaja, RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { AlmacenEnMemoria, LibroCaja, numeroDeFolio, type DependenciasLibro } from './libro-caja';

const sha256 = async (t: string) => {
  const b = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
};

/** Un candado de verdad (cola por nombre), como el de Web Locks en un solo equipo. */
function candadoReal() {
  const colas = new Map<string, Promise<unknown>>();
  return <T>(nombre: string, fn: () => Promise<T>): Promise<T> => {
    const antes = colas.get(nombre) ?? Promise.resolve();
    const ahora = antes.then(fn, fn);
    colas.set(nombre, ahora.catch(() => undefined));
    return ahora;
  };
}

type Contesta = (eventos: EventoCaja[]) => RespuestaLoteCaja;
const todoNuevo: Contesta = (evs) => {
  const max = Math.max(...evs.map((e) => e.seq));
  return { device_id: evs[0].device_id, marca: max, max, huecos: [], resultados: evs.map((e) => ({ event_id: e.event_id, seq: e.seq, estado: 'nuevo' as const })) };
};

function armar(o: { candado?: DependenciasLibro['candado']; contesta?: Contesta } = {}) {
  const almacen = new AlmacenEnMemoria();
  let n = 0;
  let reloj = new Date('2026-12-12T10:00:00-06:00');
  const enviados: EventoCaja[][] = [];
  let contesta: Contesta | 'sin_red' = o.contesta ?? todoNuevo;
  const dep: DependenciasLibro = {
    sha256,
    uuid: () => `0193b1c2-0000-7000-8000-${String(++n).padStart(12, '0')}`,
    ahora: () => reloj,
    candado: o.candado ?? candadoReal(),
    subir: async (_id, evs) => {
      enviados.push(evs);
      if (contesta === 'sin_red') throw new Error('Failed to fetch');
      return contesta(evs);
    },
  };
  const libro = new LibroCaja(almacen, dep);
  return {
    libro, almacen, enviados,
    contestar: (c: Contesta | 'sin_red') => { contesta = c; },
    avanzar: (ms: number) => { reloj = new Date(reloj.getTime() + ms); },
  };
}

const acto = (i: number) => ({ kind: 'renglon_agregado' as const, actor: 'CAJERA1', payload: { i } });

describe('[PDV.CLI] el folio del ticket sigue al último que anotó la caja', () => {
  const cerrado = (folio: string) => ({ kind: 'ticket_cerrado' as const, actor: 'CAJERA1', payload: { folio } });

  it('una caja que nunca cobró empieza en 1', async () => {
    const { libro } = armar();
    await libro.registrada('04', 'Caja 1');
    expect(await libro.siguienteFolio()).toBe(1);
  });

  it('al recargar (otro libro sobre el mismo almacén) sigue en el siguiente, no en P-000001', async () => {
    const { libro, almacen } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar(cerrado('P-000001'));
    await libro.anotar(cerrado('P-000002'));
    const recargado = new LibroCaja(almacen, (libro as unknown as { dep: DependenciasLibro }).dep);
    expect(await recargado.siguienteFolio()).toBe(3);
  });

  it('la copia local podada no lo regresa: el número queda guardado en la caja', async () => {
    const { libro, almacen } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar(cerrado('P-000007'));
    almacen.eventos.clear();
    expect(await libro.siguienteFolio()).toBe(8);
  });

  it('sin el número guardado, el folio de un ticket a medias del turno también cuenta', async () => {
    const { libro, almacen } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar({ kind: 'renglon_quitado', actor: 'CAJERA1', payload: { folio: 'P-000009' } });
    const id = (await almacen.identidad())!;
    await almacen.guardarIdentidad({ ...id, ultimo_folio: undefined });
    expect(await libro.siguienteFolio()).toBe(10);
  });

  it('un retiro (R-0001) u otro acto sin folio de ticket no mueve el folio', async () => {
    const { libro } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar(cerrado('P-000004'));
    await libro.anotar({ kind: 'retiro', actor: 'CAJERA1', payload: { folio: 'R-0099' } });
    await libro.anotar(acto(1));
    expect(await libro.siguienteFolio()).toBe(5);
    expect([numeroDeFolio('P-000012'), numeroDeFolio('R-0001'), numeroDeFolio(undefined), numeroDeFolio('P-12x')]).toEqual([12, null, null, null]);
  });
});
