/**
 * `[PDV.R1]` El libro de la caja en el equipo, con un almacén en memoria y una central falsa que contesta lo que cada
 * caso necesita. Los valores esperados salen de la construcción del caso (qué se anotó y qué contestó la central).
 *
 * Lo que la central hace con estos eventos de verdad (huella, cadena, consecutivo) lo prueban contra Postgres real
 * `pos-libro.it.spec.ts` y `pos-caja.it.spec.ts`, que arman los eventos con el MISMO `siguienteEvento`/`sellarEvento`.
 */
import { webcrypto } from 'node:crypto';
import type { EventoCaja, RespuestaLoteCaja, ResultadoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { AlmacenEnMemoria, DIAS_DE_COPIA, LibroCaja, type DependenciasLibro } from './libro-caja';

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
const res = (e: EventoCaja, estado: ResultadoEventoCaja['estado'], motivo?: ResultadoEventoCaja['motivo']): ResultadoEventoCaja =>
  ({ event_id: e.event_id, seq: e.seq, estado, ...(motivo ? { motivo } : {}) });

describe('[PDV.R1] anotar: primero en la caja', () => {
  it('la identidad se genera una vez y se conserva', async () => {
    const { libro } = armar();
    const a = await libro.identidad();
    expect(await libro.identidad()).toEqual(a);
    expect(a).toMatchObject({ registrada: false, warehouse_code: null });
  });

  it('NEGATIVA: sin sucursal no se anota nada (el evento no se podría subir nunca)', async () => {
    const { libro, almacen } = armar();
    await libro.identidad();
    await expect(libro.anotar(acto(1))).rejects.toThrow(/no está registrada/);
    expect(almacen.eventos.size).toBe(0);
  });

  it('registrada, cada acto queda guardado y encadenado: 1, 2, 3', async () => {
    const { libro, almacen } = armar();
    await libro.registrada('04', 'Caja 1');
    const e = [await libro.anotar(acto(1)), await libro.anotar(acto(2)), await libro.anotar(acto(3))];
    expect(e.map((x) => x.seq)).toEqual([1, 2, 3]);
    expect(e[1].prev_hash).toBe(e[0].hash);
    expect(e[2].prev_hash).toBe(e[1].hash);
    expect(e.every((x) => x.warehouse_code === '04' && /[+-]\d{2}:\d{2}$/.test(x.occurred_at))).toBe(true);
    expect([...almacen.eventos.values()].map((x) => x.destino)).toEqual(['pendiente', 'pendiente', 'pendiente']);
  });

  it('20 actos a la vez (dos pestañas): 20 consecutivos sin hueco ni doble, todos encadenados', async () => {
    const { libro } = armar();
    await libro.registrada('04', 'Caja 1');
    const evs = await Promise.all(Array.from({ length: 20 }, (_, i) => libro.anotar(acto(i))));
    const ord = [...evs].sort((a, b) => a.seq - b.seq);
    expect(ord.map((x) => x.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    ord.slice(1).forEach((x, i) => expect(x.prev_hash).toBe(ord[i].hash));
  });

  it('NEGATIVA del candado: sin exclusión, los actos simultáneos chocan en el consecutivo y el almacén los rechaza', async () => {
    const { libro, almacen } = armar({ candado: (_n, fn) => fn() });
    await libro.registrada('04', 'Caja 1');
    const r = await Promise.allSettled(Array.from({ length: 5 }, (_, i) => libro.anotar(acto(i))));
    expect(r.filter((x) => x.status === 'rejected').length).toBeGreaterThan(0);
    expect(almacen.eventos.size).toBeLessThan(5);
  });
});

describe('[PDV.R1] subir: al menos una vez, y nada se tira', () => {
  it('sin registro no sube nada', async () => {
    const { libro, enviados } = armar();
    expect(await libro.subirPendientes()).toEqual({ estado: 'sin_registro' });
    expect(enviados).toHaveLength(0);
  });

  it('sube lo pendiente; lo confirmado bajo la marca ya no se vuelve a mandar', async () => {
    const { libro, almacen, enviados } = armar();
    await libro.registrada('04', 'Caja 1');
    for (let i = 1; i <= 3; i++) await libro.anotar(acto(i));
    expect(await libro.subirPendientes()).toMatchObject({ estado: 'subido', nuevos: 3, alarmas: 0, marca: 3 });
    expect([...almacen.eventos.values()].map((x) => x.destino)).toEqual(['confirmado', 'confirmado', 'confirmado']);
    expect(await libro.subirPendientes()).toEqual({ estado: 'nada' });
    expect(enviados).toHaveLength(1);
  });

  it('sin red: todo sigue pendiente y se manda en la siguiente vuelta', async () => {
    const { libro, almacen, contestar } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar(acto(1));
    contestar('sin_red');
    expect(await libro.subirPendientes()).toMatchObject({ estado: 'sin_respuesta', subidosAntes: 0 });
    expect(almacen.eventos.get(1)?.destino).toBe('pendiente');
    contestar(todoNuevo);
    expect(await libro.subirPendientes()).toMatchObject({ estado: 'subido', nuevos: 1 });
  });

  it('un rechazo de verdad se conserva como alarma, no se reenvía; lo de arriba del hueco queda «guardado» hasta que suba la marca', async () => {
    const { libro, almacen, contestar } = armar();
    await libro.registrada('04', 'Caja 1');
    const e = [await libro.anotar(acto(1)), await libro.anotar(acto(2)), await libro.anotar(acto(3))];
    contestar(() => ({ device_id: e[0].device_id, marca: 1, max: 3, huecos: [2], resultados: [res(e[0], 'nuevo'), res(e[1], 'rechazado', 'cadena_rota'), res(e[2], 'nuevo')] }));
    expect(await libro.subirPendientes()).toMatchObject({ estado: 'subido', nuevos: 2, alarmas: 1, marca: 1, huecos: [2] });
    expect([1, 2, 3].map((s) => almacen.eventos.get(s)?.destino)).toEqual(['confirmado', 'alarma', 'guardado']);
    expect(almacen.eventos.get(2)?.motivo).toBe('cadena_rota');
    expect(await libro.subirPendientes()).toEqual({ estado: 'nada' });
    expect(await libro.conteo()).toEqual({ confirmado: 1, alarma: 1, guardado: 1 });
  });

  it('la base de paso (base_rechazo) se reintenta en la siguiente vuelta', async () => {
    const { libro, almacen, contestar, enviados } = armar();
    await libro.registrada('04', 'Caja 1');
    const e1 = await libro.anotar(acto(1));
    contestar(() => ({ device_id: e1.device_id, marca: 0, max: 0, huecos: [], resultados: [res(e1, 'rechazado', 'base_rechazo')] }));
    await libro.subirPendientes();
    expect(almacen.eventos.get(1)).toMatchObject({ destino: 'reintentar', intentos: 1 });
    contestar(todoNuevo);
    await libro.subirPendientes();
    expect(almacen.eventos.get(1)?.destino).toBe('confirmado');
    expect(enviados).toHaveLength(2);
  });

  it('si la central no conoce la caja, espera el registro (no es alarma) y sube al registrarla', async () => {
    const { libro, almacen, contestar } = armar();
    await libro.registrada('04', 'Caja 1');
    const e1 = await libro.anotar(acto(1));
    contestar(() => ({ device_id: e1.device_id, marca: 0, max: 0, huecos: [], resultados: [res(e1, 'rechazado', 'dispositivo_no_registrado')] }));
    await libro.subirPendientes();
    expect(almacen.eventos.get(1)?.destino).toBe('esperar_registro');
    expect(await libro.subirPendientes()).toEqual({ estado: 'sin_registro' });
    await libro.registrada('04', 'Caja 1');
    contestar(todoNuevo);
    expect(await libro.subirPendientes()).toMatchObject({ estado: 'subido', nuevos: 1 });
  });

  it(`lo confirmado se guarda ${DIAS_DE_COPIA} días en el equipo y después se borra; lo reciente se queda`, async () => {
    const { libro, almacen, avanzar } = armar();
    await libro.registrada('04', 'Caja 1');
    await libro.anotar(acto(1));
    await libro.subirPendientes();
    avanzar((DIAS_DE_COPIA + 1) * 86_400_000);
    await libro.anotar(acto(2));
    await libro.subirPendientes();
    expect([...almacen.eventos.keys()]).toEqual([2]);
  });
});
