/**
 * ⭐ `[ICR.13+13.O8]` **El plan B contra el motor, con base real.**
 *
 * `database/scripts/icr/plan-b-13-13.js` saca las listas de recuento dirigido, búsqueda, muestra y barrido de lo que
 * la base tiene escrito, sin usar el motor. ¿Cómo se sabe que la lista es la correcta? Con un resultado que no se
 * escribió a mano: el simulador de piso (O4) corre el conteo con los servicios reales y **cero recontadores**. Al
 * terminar, las tareas que el motor dejó pendientes son la respuesta, y cada lista del script tiene que ser
 * IDÉNTICA: los mismos productos, los mismos renglones sorteados, los mismos anaqueles y las mismas personas
 * excluidas (regla 5).
 *
 * Los pisos salen del catálogo de escenarios (O7): sanos, con gente que se equivoca y con fallas sembradas. Uno más
 * se detiene A MEDIO CONTAR, donde lo que salió de menos todavía espera y nada se manda a buscar.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Todo corre en una base DESECHABLE.
 * Las copias de las reglas, cruzadas con sus originales, están en `plan-b.spec.ts` (sin base).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import type { Knex } from 'knex';
import { crearBaseDesechable, type BaseDesechable } from './base-desechable.arnes-it';
import { catalogo, type Entrada } from './catalogo-de-escenarios.arnes-it';
import { correrEscenario, type Escenario, type ResultadoDelPiso } from './simulador-de-piso.arnes-it';

/* eslint-disable @typescript-eslint/no-explicit-any */
const planB = createRequire(__filename)(resolvePath(__dirname, '../../../../../../database/scripts/icr/plan-b-13-13.js')) as any;

const URL = process.env.TP_IT_DB ?? '';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.13+13.O8] NO MEDIDO: sin TP_IT_DB el plan B no se compara contra el motor.');

const todas = catalogo();
const una = (id: string): Entrada => {
  const e = todas.find((x) => x.id === id);
  if (!e) throw new Error(`el catálogo no tiene ${id}`);
  return e;
};
/**
 * Los pisos: los dos controles sin falla, las fallas del CONTEO que cambian alguna lista (anotar mal, brincarse un
 * producto, el anaquel equivocado, las cajas, la captura doble, el cero tecleado, el nivel declarado vacío, la
 * captura que sube tarde, el que deja el anaquel y otro lo retoma) y los primeros pisos grandes de cada familia.
 */
const FALLAS = ['F-00', 'F-00b', 'F-01', 'F-03', 'F-04', 'F-05', 'F-06', 'F-07', 'F-08', 'F-10', 'F-11', 'F-12', 'F-15', 'F-17'];
const GRANDES = [...todas.filter((e) => e.familia === 'N' && e.corrida === 'siempre').slice(0, 3), ...todas.filter((e) => e.familia === 'C' && e.corrida === 'siempre').slice(0, 3)];
const PISOS: Entrada[] = [...FALLAS.map(una), ...GRANDES];
/** Los que además se detienen a medio contar. */
const A_MEDIAS: Entrada[] = [una('F-06'), ...GRANDES.filter((e) => e.familia === 'C')];

interface TareaViva {
  list: string;
  item_id: string | null;
  bin_id: string | null;
  aisle_id: string | null;
  reviewed_user_id: string | null;
  sample_round: number | null;
  excluded_user_ids: string[] | null;
}
/** Las tareas VIVAS que dejó el motor, leídas por un camino propio (no el del script). */
async function tareasDelMotor(knex: Knex, folio: string): Promise<TareaViva[]> {
  return (
    await knex.raw(
      `SELECT r.list, r.item_id, r.bin_id, r.aisle_id, r.reviewed_user_id, r.sample_round, r.excluded_user_ids
         FROM commercial.inventory_count_recounts r
         JOIN commercial.inventory_counts c ON c.id = r.count_id
        WHERE c.id = ? AND r.status IN ('pendiente', 'tomada')`,
      [folio],
    )
  ).rows as TareaViva[];
}

const VACIO = '∅';
const sinQuien = (xs: string[] | null) => [...(xs ?? [])].sort().join(',');
const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort().join(',');
/** Lo que el motor pide, lista por lista, como texto ordenado. */
function delMotor(tareas: TareaViva[]) {
  const de = (l: string) => tareas.filter((t) => t.list === l);
  return {
    recuento: de('dirigido').map((t) => `${t.item_id} ✗ ${sinQuien(t.excluded_user_ids)}`).sort(),
    busqueda: de('busqueda').map((t) => String(t.item_id)).sort(),
    muestra: de('muestra').map((t) => `${t.reviewed_user_id}|${t.bin_id}|${t.item_id ?? VACIO}|ronda ${t.sample_round} ✗ ${sinQuien(t.excluded_user_ids)}`).sort(),
    completo: de('recuento_completo').map((t) => `${t.reviewed_user_id}|${t.bin_id}|${t.item_id ?? VACIO} ✗ ${sinQuien(t.excluded_user_ids)}`).sort(),
    barrido: de('barrido').map((t) => `${t.aisle_id} ✗ ${sinQuien(t.excluded_user_ids)}`).sort(),
    otras: tareas.filter((t) => !['dirigido', 'busqueda', 'muestra', 'recuento_completo', 'barrido'].includes(t.list)).map((t) => t.list).sort(),
  };
}
/** Lo que el script lista, en la misma forma. */
function delScript(r: any) {
  const renglon = (m: any, x: any) => `${m.persona}|${x.nivel.id}|${x.producto?.item_id ?? VACIO}`;
  return {
    recuento: r.recuento.map((x: any) => `${x.item_id} ✗ ${ids(x.no_lo_recuenta)}`).sort(),
    busqueda: r.busqueda.map((x: any) => String(x.item_id)).sort(),
    muestra: r.muestra.filter((m: any) => m.estado === 'muestra').flatMap((m: any) => m.renglones.map((x: any) => `${renglon(m, x)}|ronda ${m.ronda} ✗ ${ids(x.no_lo_recuenta)}`)).sort(),
    completo: r.muestra.filter((m: any) => m.estado === 'recuento_completo').flatMap((m: any) => m.renglones.map((x: any) => `${renglon(m, x)} ✗ ${ids(x.no_lo_recuenta)}`)).sort(),
    barrido: r.barrido.map((x: any) => `${x.anaquel.id} ✗ ${ids(x.no_lo_barre)}`).sort(),
    otras: [] as string[],
  };
}

interface Corrido {
  e: Entrada;
  piso: ResultadoDelPiso;
  lectura: any;
  script: ReturnType<typeof delScript>;
  motor: ReturnType<typeof delMotor>;
  plan: any;
  /** El `count_1` que escribió el SERVICIO, por renglón: el testigo que ni el script ni el motor calculan. */
  count1: Map<string, number | null>;
  /** Cuántas capturas se teclearon en cajas (con factor distinto de 1). */
  tecleadasEnCajas: number;
}

suite('[ICR.13+13.O8] el plan B contra el motor: cada lista del script es la que el motor dejó pendiente', () => {
  let bd: BaseDesechable;
  const corridos = new Map<string, Corrido>();
  /** Los pisos detenidos a medio contar (los dos más grandes: con dos anaqueles casi no hay nada que comparar). */
  const medios: Corrido[] = [];
  /** Los pisos grandes, tecleados en cajas. */
  const enCajas = new Map<string, Corrido>();

  const correr = async (e: Entrada, sufijo: string, extra: Partial<Escenario> = {}): Promise<Corrido> => {
    const esc: Escenario = { ...e.armar(), ...extra, recontadores: 0 };
    const piso = await correrEscenario(bd.knex, { ...esc, id: `${esc.id}-${sufijo}` });
    const lectura = await planB.leer(bd.knex, piso.contexto.folio);
    const plan = planB.armar(lectura);
    const count1 = new Map<string, number | null>(
      ((await bd.knex('commercial.inventory_count_items').where({ count_id: piso.contexto.folio }).select('id', 'count_1')) as { id: string; count_1: string | null }[]).map((x) => [x.id, x.count_1 == null ? null : Number(x.count_1)]),
    );
    const tecleadasEnCajas = Number((await bd.knex('commercial.inventory_count_scan_log').where({ count_id: piso.contexto.folio }).whereNot({ unit_factor: 1 }).count('* as n'))[0].n);
    return { e, piso, lectura, plan, count1, tecleadasEnCajas, script: delScript(plan), motor: delMotor(await tareasDelMotor(bd.knex, piso.contexto.folio)) };
  };

  beforeAll(async () => {
    bd = await crearBaseDesechable(URL, 'o8');
    for (const e of PISOS) corridos.set(e.id, await correr(e, 'pb'));
    // `[ICR.13+13.O8]` Los mismos pisos grandes, tecleados en CAJAS de 2 (lo que el simulador nunca hacía).
    for (const e of GRANDES) enCajas.set(e.id, await correr(e, 'pbc', { enCajasDe: 2 }));
    // A medio contar: el mismo piso, detenido en tres momentos de los turnos que le tomó terminar. Se quedan los
    // que de verdad tienen anaqueles cerrados Y abiertos (la prueba de abajo exige que sean varios).
    for (const e of A_MEDIAS) {
      for (const [i, parte] of [0.4, 0.6, 0.8].entries()) {
        const m = await correr(e, `pbm${i}`, { maxTurnos: Math.max(2, Math.floor(corridos.get(e.id)!.piso.turnos * parte)) });
        if (m.plan.anaqueles.cerrados > 0 && !m.plan.todo_cerrado) medios.push(m);
      }
    }
    const fila = (c: Corrido) => `${c.e.id.padEnd(6)} recuento ${String(c.script.recuento.length).padStart(3)} · búsqueda ${String(c.script.busqueda.length).padStart(3)} · muestra ${String(c.script.muestra.length).padStart(3)} · completo ${String(c.script.completo.length).padStart(3)} · barrido ${c.script.barrido.length} · anaqueles ${c.plan.anaqueles.cerrados}/${c.plan.anaqueles.en_el_croquis}`;
    console.log(['[ICR.13+13.O8] lo que listó el plan B en cada piso:', ...[...corridos.values()].map(fila), ...medios.map((m) => 'a medio contar: ' + fila(m))].join('\n'));
  }, 900_000);

  afterAll(async () => {
    await bd?.destruir();
  });

  it('los pisos corrieron sin tropiezos del simulador, y el motor no dejó nada sin repartir', () => {
    for (const c of corridos.values()) {
      expect(c.piso.tropiezos, c.e.id).toEqual([]);
      expect(c.piso.salud.motor, `${c.e.id}: el motor quedó desfasado, la comparación no valdría`).toEqual({ faltan: [], sobran: [] });
    }
  });

  it.each(PISOS.map((e) => [e.id, e.titulo] as const))('%s · %s: las cuatro listas son las tareas del motor', (id) => {
    const c = corridos.get(id)!;
    expect(c.plan.todo_cerrado, 'el conteo no terminó: este piso no sirve de oráculo').toBe(true);
    expect(c.script.recuento, 'recuento dirigido').toEqual(c.motor.recuento);
    expect(c.script.busqueda, 'búsqueda').toEqual(c.motor.busqueda);
    expect(c.script.muestra, 'muestra').toEqual(c.motor.muestra);
    expect(c.script.completo, 'recuento completo').toEqual(c.motor.completo);
    expect(c.script.barrido, 'barrido').toEqual(c.motor.barrido);
    // Sin recontadores, el motor no puede haber abierto nada más (tercer conteo, escalamiento, anaquel).
    expect(c.motor.otras).toEqual([]);
    // Lo que el script no pudo usar: en un piso simulado no debe haber nada fuera del croquis.
    expect(c.plan.declarado.filter((d: string) => /NO entran/.test(d))).toEqual([]);
  });

  it('⛔ la comparación no es vacía: entre todos los pisos, cada lista tuvo con qué equivocarse', () => {
    const suma = (k: 'recuento' | 'busqueda' | 'muestra' | 'completo' | 'barrido') => [...corridos.values()].reduce((s, c) => s + c.motor[k].length, 0);
    const conAlgo = (k: 'recuento' | 'busqueda' | 'muestra' | 'completo' | 'barrido') => [...corridos.values()].filter((c) => c.motor[k].length).length;
    expect(suma('recuento')).toBeGreaterThan(30);
    expect(suma('busqueda')).toBeGreaterThan(5);
    expect(suma('muestra')).toBeGreaterThan(100);
    expect(suma('completo')).toBeGreaterThan(10);
    expect(suma('barrido')).toBeGreaterThan(PISOS.length - 1);
    expect([conAlgo('recuento'), conAlgo('busqueda'), conAlgo('muestra'), conAlgo('completo')].every((n) => n >= 3)).toBe(true);
    // Y hubo recuentos con MÁS de una persona excluida (el producto estaba en dos anaqueles de dos contadores).
    expect([...corridos.values()].some((c) => c.motor.recuento.some((x) => x.split(' ✗ ')[1].includes(',')))).toBe(true);
  });

  /**
   * ⛔ Hallado con el folio real de Yurécuaro (2026-12-06): el script y el motor leían `quantity` (lo tecleado) en vez de
   * `quantity_native` (lo convertido a la unidad de Kepler). La paridad script↔motor pasaba porque los dos estaban mal
   * y el simulador nunca tecleaba en cajas. El testigo que no comparte ese defecto es el `count_1` del servicio.
   */
  describe('tecleado en CAJAS (la cantidad es la convertida a la unidad de Kepler, no la tecleada)', () => {
    it('CONTROL: en estos pisos sí se tecleó en cajas, y en los de arriba nadie', () => {
      for (const c of enCajas.values()) expect(c.tecleadasEnCajas, c.e.id).toBeGreaterThan(0);
      const total = [...enCajas.values()].reduce((s, c) => s + c.tecleadasEnCajas, 0);
      console.log(`[ICR.13+13.O8] capturas tecleadas en cajas: ${[...enCajas.values()].map((c) => `${c.e.id} ${c.tecleadasEnCajas}`).join(" · ")}`);
      expect(total).toBeGreaterThan(100);
      for (const c of corridos.values()) expect(c.tecleadasEnCajas, c.e.id).toBe(0);
    });

    it.each(GRANDES.map((e) => [e.id] as const))('%s en cajas: las cuatro listas son las tareas del motor, y el motor cuadra con el count_1 del servicio', (id) => {
      const c = enCajas.get(id)!;
      expect(c.piso.tropiezos).toEqual([]);
      expect(c.piso.salud.motor).toEqual({ faltan: [], sobran: [] });
      expect(c.piso.salud.no_cuadran).toEqual([]);
      expect(c.script.recuento, 'recuento dirigido').toEqual(c.motor.recuento);
      expect(c.script.busqueda, 'búsqueda').toEqual(c.motor.busqueda);
      expect(c.script.muestra, 'muestra').toEqual(c.motor.muestra);
      expect(c.script.completo, 'recuento completo').toEqual(c.motor.completo);
      expect(c.script.barrido, 'barrido').toEqual(c.motor.barrido);
    });

    it.each(GRANDES.map((e) => [e.id] as const))('⭐ %s en cajas: se recuenta y se busca lo mismo que tecleando en piezas (lo físico no cambió)', (id) => {
      const c = enCajas.get(id)!;
      const p = corridos.get(id)!;
      expect([c.script.recuento.length, c.script.busqueda.length, c.script.muestra.length, c.script.completo.length]).toEqual([p.script.recuento.length, p.script.busqueda.length, p.script.muestra.length, p.script.completo.length]);
      expect(c.plan.cajones).toEqual(p.plan.cajones);
    });

    it('⭐⭐ segundo testigo, en TODOS los pisos terminados: lo contado que usa el script es el count_1 que escribió el servicio', () => {
      let comparados = 0;
      for (const c of [...corridos.values(), ...enCajas.values()]) {
        // Una captura que subió después del último cierre no entra al reparto (y se declara): ese piso no se compara.
        if (!c.plan.todo_cerrado || c.plan.declarado.some((d: string) => /posteriores al último cierre/.test(d))) continue;
        for (const k of c.plan.clave as { item_id: string; contado: number | null }[]) {
          const servicio = c.count1.get(k.item_id) ?? null;
          expect(k.contado ?? 0, `${c.e.id} ${k.item_id}`).toBe(servicio ?? 0);
          comparados++;
        }
      }
      expect(comparados).toBeGreaterThan(500);
    });
  });

  describe('a medio contar', () => {
    it('los pisos de verdad se detuvieron a la mitad: hay anaqueles cerrados y anaqueles abiertos', () => {
      expect(medios.length).toBeGreaterThanOrEqual(6);
      expect(new Set(medios.map((m) => m.e.id)).size).toBe(A_MEDIAS.length);
      for (const medio of medios) {
        const a = medio.plan.anaqueles;
        expect(a.cerrados, medio.e.id).toBeGreaterThan(0);
        expect(a.cerrados, medio.e.id).toBeLessThan(a.en_el_croquis);
        expect(medio.plan.todo_cerrado, medio.e.id).toBe(false);
      }
    });

    it('las listas siguen siendo las del motor: lo de más ya se recuenta, lo de menos espera y NADA se manda a buscar', () => {
      for (const medio of medios) {
        expect(medio.piso.salud.motor, `${medio.e.id}: el motor quedó desfasado`).toEqual({ faltan: [], sobran: [] });
        expect(medio.script.recuento, medio.e.id).toEqual(medio.motor.recuento);
        expect(medio.script.busqueda, medio.e.id).toEqual([]);
        expect(medio.motor.busqueda, medio.e.id).toEqual([]);
        expect(medio.script.muestra, medio.e.id).toEqual(medio.motor.muestra);
        expect(medio.script.completo, medio.e.id).toEqual(medio.motor.completo);
        expect(medio.script.barrido, medio.e.id).toEqual(medio.motor.barrido);
        expect(medio.plan.cajones.espera, medio.e.id).toBeGreaterThan(0);
        expect(medio.plan.cajones.buscar + medio.plan.cajones.cero_solo, medio.e.id).toBe(0);
      }
      // No es vacía: a medio contar el motor ya había pedido algún recuento («de más» o sobrante).
      expect(medios.reduce((s, m) => s + m.motor.recuento.length, 0)).toBeGreaterThan(0);
      // Y en alguno un contador ya había terminado: su muestra se sorteó con el piso todavía abierto.
      expect(medios.reduce((s, m) => s + m.motor.muestra.length, 0)).toBeGreaterThanOrEqual(13);
    });

    it('⛔ CONTROL: tratado «como si todo hubiera cerrado», el mismo piso SÍ manda a buscar lo que sólo falta contar', () => {
      for (const medio of medios) {
        const forzado = delScript(planB.armar(medio.lectura, { comoSiTodoCerro: true }));
        expect(forzado.busqueda.length, medio.e.id).toBeGreaterThan(0);
        expect(forzado.busqueda, medio.e.id).not.toEqual(medio.motor.busqueda);
      }
    });


  });

  describe('⛔ CONTROLES: con una regla distinta, el script deja de coincidir con el motor', () => {
    const conOtraRegla = (c: Corrido, cambio: (l: any) => any) => delScript(planB.armar(cambio(c.lectura)));
    const algunoCambia = (k: 'recuento' | 'busqueda' | 'muestra' | 'barrido', cambio: (l: any) => any) => [...corridos.values()].filter((c) => JSON.stringify(conOtraRegla(c, cambio)[k]) !== JSON.stringify(c.motor[k])).map((c) => c.e.id);

    it('con otra tolerancia, la lista de recuento es otra', () => {
      const cambian = algunoCambia('recuento', (l) => ({ ...l, folio: { ...l.folio, parametros: { ...l.folio.parametros, tolerancia_pct: 0.9, tolerancia_min_piezas: 50 } } }));
      expect(cambian.length).toBeGreaterThan(2);
    });

    it('con otra semilla, la muestra y el barrido son otros', () => {
      const otra = (l: any) => ({ ...l, folio: { ...l.folio, sample_seed: `${l.folio.sample_seed}-otra` } });
      expect(algunoCambia('muestra', otra).length).toBeGreaterThan(2);
      expect(algunoCambia('barrido', otra).length).toBeGreaterThan(0);
    });

    it('sin la foto de Kepler de un producto, deja de mandarlo a buscar', () => {
      const cambian = algunoCambia('busqueda', (l) => ({ ...l, items: l.items.map((i: any) => ({ ...i, expected_qty: null })) }));
      expect(cambian.length).toBeGreaterThan(2);
    });

    it('si el script contara las capturas deshechas o repitiera el pliegue mal, el recuento sería otro (el piso de la captura doble)', () => {
      const c = corridos.get('F-08')!;
      const sinLaDoble = conOtraRegla(c, (l) => {
        const vistas = new Set<string>();
        return { ...l, capturas: l.capturas.filter((x: any) => (vistas.has(`${x.item_id}|${x.bin_id}`) ? false : (vistas.add(`${x.item_id}|${x.bin_id}`), true))) };
      });
      expect(sinLaDoble.recuento).not.toEqual(c.motor.recuento);
    });
  });

  it('las listas que salen de la base son ciegas: ninguna trae lo contado ni Kepler', () => {
    const c = corridos.get('F-06')!;
    const prohibidas = /contado|kepler|cantidad|expected|cajon|quantity/i;
    const malas: string[] = [];
    const ver = (x: unknown, llave = ''): void => {
      if (Array.isArray(x)) x.forEach((y) => ver(y, llave));
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) ver(v, k);
      else if (prohibidas.test(llave) || (typeof x === 'number' && !['bloque', 'ronda', 'renglones_suyos'].includes(llave))) malas.push(`${llave}=${String(x)}`);
    };
    ver({ recuento: c.plan.recuento, busqueda: c.plan.busqueda, muestra: c.plan.muestra, barrido: c.plan.barrido });
    expect(malas).toEqual([]);
    // Y cada renglón trae con qué encontrarlo: la clave, el nombre y el código del anaquel.
    expect(c.plan.recuento.length).toBeGreaterThan(0);
    for (const x of c.plan.recuento) {
      expect(x.clave, 'clave del producto').toBeTruthy();
      expect(x.nombre, 'nombre del producto').toBeTruthy();
      expect(x.donde_se_anoto.every((a: any) => !!a.codigo), 'código del anaquel').toBe(true);
      expect(x.no_lo_recuenta.every((u: any) => !!u.nombre && u.nombre !== u.id), 'nombre de quien no lo recuenta').toBe(true);
      expect(x.en_el_sistema).toBe('pendiente');
    }
  });
});
