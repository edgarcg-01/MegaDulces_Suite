/**
 * ⭐⭐ `[ICR.Z1.28]` (mejora M1 del plan de inventarios) **La cola del 13+13 reparte a la gente por pasillo y no la
 * amontona** — contra Postgres real, con el servicio de verdad, con el rol de la app (`app_runtime`, ley 8) y en una
 * transacción que se revierte.
 *
 * De dónde sale lo esperado (ley 16: no del código que se prueba): el anexo del preconteo,
 * `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §11, «Qué hace hoy el sistema» y la
 * fila M1. Lo que Edgar pidió tras Yurécuaro (2-dic, 14 de 14 personas en el pasillo A): *«que no se vayan todos a un
 * solo pasillo»*. Lo declarado: **gana el pasillo (zona + pasillo) con menos gente contando en ese momento; dentro del
 * pasillo, el orden del recorrido**; y quien termina la bodega va al pasillo con menos gente.
 *
 * El croquis está armado para que el recorrido SOLO dé la respuesta equivocada: los cuatro anaqueles del pasillo A
 * van primero en `pick_sequence`, luego los del B y al final los del C. Si la cola sólo siguiera el recorrido, las
 * seis personas del caso 1 quedarían 4 en A, 2 en B y 0 en C.
 *
 *  1. ⭐ 3 pasillos y 6 personas que piden una tras otra: después de CADA asignación ningún pasillo le lleva más de
 *     una persona a otro, y al final quedan 2, 2 y 2. Dentro de cada pasillo, los dos primeros del recorrido.
 *  2. ⭐ Quien tiene la bodega reservada la recibe primero; al terminarla, la cola le da el pasillo con MENOS gente
 *     (C, con 1, contra 2 y 2), no el siguiente del recorrido (A).
 *  3. Quien termina un anaquel del piso y pide otro va al pasillo que quedó con menos gente (su propio pasillo B,
 *     que bajó a 1), no al primero del recorrido.
 *
 * ⛔ La negativa (quitar el orden por pasillo del `ORDER BY` de `takeNext`) se corrió a mano el 2026-12-20: con la
 * subconsulta quitada los tres casos dan rojo. El 1 cae en la segunda persona (A 2, B 0, C 0); el 2 y el 3 caen antes
 * de su cierre, al armar el piso (A 4, B 1, C 0 y A 4, B 2, C 0), porque el reparto que preparan es el mismo.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod (se compara el `system_identifier`). Sin la
 * variable se salta y lo DICE. No aplica migraciones: si falta una pieza de la base, falla diciendo cuál.
 */
import knexFactory, { type Knex } from 'knex';
import { InventoryRackQueueService, type TomarSiguienteRespuesta } from './inventory-rack-queue.service';
import { folioEnEstado } from './folio-en-estado.arnes-it';
import { PARAMETROS_13_13 } from './trece-mas-trece/reglas';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const suite = baseRealDisponible('el reparto por pasillo de la cola 13+13 no se ejerce contra base real', '[ICR.Z1.28]').medir ? describe : describe.skip;

type Pasillo = 'A' | 'B' | 'C';
const PASILLOS: Pasillo[] = ['A', 'B', 'C'];
type Quien = 'bodeguero' | 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'p6';

interface Esc {
  folio: string;
  /** Rótulo propio (`TA01`, `BA01`) → id del anaquel (su único nivel, que es el id que publica la vista). */
  rack: Record<string, string>;
  /** id del anaquel → pasillo del piso, o `bodega`. Es el testigo: sale de lo que se sembró, no de la cola. */
  pasilloDe: Record<string, Pasillo | 'bodega'>;
}

suite('[ICR.Z1.28] la cola 13+13 reparte por pasillo sin amontonar (Postgres real, rol de la app, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U: Record<Quien, string> = { bodeguero: '', p1: '', p2: '', p3: '', p4: '', p5: '', p6: '' };
  let sup = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /** Cada llamada del servicio corre en un savepoint, con el tenant y COMO `app_runtime` (no superusuario). */
  const tk = {
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        try {
          return await fn(sp);
        } finally {
          await sp.raw(`RESET ROLE`).catch(() => undefined);
        }
      }),
  };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z128' }) });
  const cola = (q: Quien) => new InventoryRackQueueService(tk as never, ctx(U[q]) as never);

  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows
      .length > 0;

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz128_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z128 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /**
   * Un almacén con tres pasillos de piso (`T`, pasillos A, B y C, 4 anaqueles de un nivel cada uno) y, si se pide,
   * un anaquel de bodega (`BA01`, tipo `bodega`). El recorrido: A1–A4 = 1–4, B1–B4 = 5–8, C1–C4 = 9–12, bodega 100.
   * Un folio 13+13 contando, con todos como contadores; `reservaBodega` reserva la bodega a esa persona.
   */
  async function escenario(opts: { reservaBodega?: Quien } = {}): Promise<Esc> {
    const s = sufijo();
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `Z128-${s}`.slice(0, 10), name: `ICR.Z128 almacén ${s}` })
      .returning('id');
    const e: Esc = { folio: '', rack: {}, pasilloDe: {} };
    const ubic: [string, 'T' | 'B', string, number, number, string, Pasillo | 'bodega'][] = [];
    PASILLOS.forEach((p, i) => {
      for (let r = 1; r <= 4; r++) ubic.push([`T${p}0${r}1`, 'T', p, r, i * 4 + r, 'venta', p]);
    });
    if (opts.reservaBodega) ubic.push(['BA011', 'B', 'A', 1, 100, 'bodega', 'bodega']);
    for (const [code, zona, pasillo, rack, seq, clase, testigo] of ubic) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: w.id, code, familia: 'ubicacion', zona, pasillo, rack, nivel: 1, estado: 'activa', pick_sequence: seq })
        .returning('id');
      await trx('commercial.warehouse_bins').where({ id: b.id }).update({ inventory_class: clase });
      e.rack[code.slice(0, 4)] = b.id as string;
      e.pasilloDe[b.id as string] = testigo;
    }
    // Control del arnés: la vista de anaqueles publica justo estos ids (uno por anaquel), o la cola no los vería.
    const vista = (await trx('commercial.v_warehouse_racks').where({ warehouse_id: w.id }).select('id')) as { id: string }[];
    expect(vista.map((v) => v.id).sort()).toEqual(Object.values(e.rack).sort());

    e.folio = await folioEnEstado(trx, {
      tenant_id: M,
      warehouse_id: w.id,
      folio: `Z128-${s}`,
      type: 'full',
      status: 'counting',
      method: 'trece_mas_trece',
      blind_double_count: false,
      // Los parámetros del 13+13 completos: así el motor corre de verdad al cerrar un anaquel (y podría pausar la cola).
      method_params: JSON.stringify({ version: 2, parametros: { ...PARAMETROS_13_13 }, firmante_user_id: sup }),
      sample_seed: `semilla-z128-${s}`,
    });
    for (const q of Object.keys(U) as Quien[])
      await trx('commercial.inventory_count_assignments').insert({
        tenant_id: M,
        count_id: e.folio,
        user_id: U[q],
        assignment_role: 'counter',
        assigned_by: sup,
        reserved_classes: opts.reservaBodega === q ? ['bodega'] : null,
      });
    return e;
  }

  /** La persona pide anaquel; la respuesta tiene que ser una asignación, y se devuelve el pasillo (por el testigo). */
  function pasilloDeLaRespuesta(e: Esc, r: TomarSiguienteRespuesta, quien: string): Pasillo | 'bodega' {
    expect(r.estado, `${quien} debía recibir anaquel y recibió «${r.estado}» (${r.motivo ?? 'sin motivo'})`).toMatch(/^(asignado|ya_era_tuyo)$/);
    const id = r.rack?.aisle_id;
    expect(id, `${quien} recibió un anaquel sin id`).toBeTruthy();
    const p = e.pasilloDe[id as string];
    expect(p, `${quien} recibió un anaquel que no es de este croquis: ${id}`).toBeDefined();
    return p;
  }

  /** Gente contando por pasillo del piso, llevada por la prueba con lo que la cola fue respondiendo. */
  const enPiso = (donde: Record<string, Pasillo | 'bodega' | null>) => {
    const c: Record<Pasillo, number> = { A: 0, B: 0, C: 0 };
    for (const p of Object.values(donde)) if (p && p !== 'bodega') c[p]++;
    return c;
  };
  const amontonamiento = (c: Record<Pasillo, number>) => Math.max(...Object.values(c)) - Math.min(...Object.values(c));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Las piezas que la cola 13+13 necesita. Si falta una, la prueba no se salta: falla diciendo cuál.
    const faltan: string[] = [];
    if (!(await existe('commercial.v_warehouse_racks'))) faltan.push('commercial.v_warehouse_racks');
    if (!(await existe('commercial.inventory_count_level_owner'))) faltan.push('commercial.inventory_count_level_owner (ayuda por niveles)');
    if (!(await tieneColumna('inventory_counts', 'method'))) faltan.push('inventory_counts.method (13+13)');
    if (!(await tieneColumna('warehouse_bins', 'inventory_class'))) faltan.push('warehouse_bins.inventory_class');
    if (!(await tieneColumna('inventory_count_assignments', 'reserved_classes'))) faltan.push('inventory_count_assignments.reserved_classes');
    if (faltan.length) throw new Error(`[ICR.Z1.28] La base de prueba no tiene: ${faltan.join(', ')}. Aplica sus migraciones.`);
    sup = await persona('sup');
    for (const q of Object.keys(U) as Quien[]) U[q] = await persona(q);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────
  it('⭐ 3 pasillos y 6 personas una tras otra: nunca un pasillo le lleva 2+ a otro, y quedan 2, 2 y 2', async () => {
    const e = await escenario();
    const donde: Record<string, Pasillo | 'bodega' | null> = {};
    const tomados: Record<Pasillo, string[]> = { A: [], B: [], C: [] };
    const historia: string[] = [];
    for (const q of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] as Quien[]) {
      const r = await cola(q).takeNext(e.folio);
      const p = pasilloDeLaRespuesta(e, r, q);
      donde[q] = p;
      if (p !== 'bodega') tomados[p].push(r.rack!.aisle_id as string);
      const c = enPiso(donde);
      historia.push(`${q}→${p} (A${c.A} B${c.B} C${c.C})`);
      // ⭐ Después de CADA asignación: ningún pasillo le lleva más de una persona a otro.
      expect(amontonamiento(c), `amontonados tras ${historia.join(', ')}`).toBeLessThanOrEqual(1);
    }
    expect(enPiso(donde), historia.join(', ')).toEqual({ A: 2, B: 2, C: 2 });
    // Dentro de cada pasillo, el orden del recorrido: sus dos primeros anaqueles.
    expect(tomados).toEqual({
      A: [e.rack['TA01'], e.rack['TA02']],
      B: [e.rack['TB01'], e.rack['TB02']],
      C: [e.rack['TC01'], e.rack['TC02']],
    });
    // Y la base dice lo mismo: seis anaqueles tomados, seis dueños distintos.
    const filas = (await trx('commercial.inventory_count_rack_state').where({ count_id: e.folio, status: 'taken' }).select('holder_id')) as { holder_id: string }[];
    expect(new Set(filas.map((f) => f.holder_id)).size).toBe(6);
  });

  it('⭐ quien termina la bodega va al pasillo con MENOS gente (C con 1, contra A y B con 2), no al siguiente del recorrido', async () => {
    const e = await escenario({ reservaBodega: 'bodeguero' });
    const donde: Record<string, Pasillo | 'bodega' | null> = {};
    // La bodega reservada le llega primero a su dueño, aunque en el recorrido va al final.
    const b = await cola('bodeguero').takeNext(e.folio);
    expect(pasilloDeLaRespuesta(e, b, 'bodeguero')).toBe('bodega');
    expect(b.rack!.aisle_id).toBe(e.rack['BA01']);
    donde['bodeguero'] = 'bodega';
    // Cinco personas al piso: quedan A 2, B 2, C 1.
    for (const q of ['p1', 'p2', 'p3', 'p4', 'p5'] as Quien[]) donde[q] = pasilloDeLaRespuesta(e, await cola(q).takeNext(e.folio), q);
    expect(enPiso(donde)).toEqual({ A: 2, B: 2, C: 1 });

    // Termina la bodega (sin nada: vacía a propósito, con nombre) y la cola le entrega el siguiente.
    const fin = await cola('bodeguero').finish(e.folio, { aisle_id: e.rack['BA01'], vacio: true, por_subir: 0 } as never);
    expect(fin.cerrado.aisle_id).toBe(e.rack['BA01']);
    const sig = pasilloDeLaRespuesta(e, fin.siguiente, 'bodeguero al terminar la bodega');
    // ⭐ El pasillo con menos gente; el recorrido solo habría dado TA03.
    expect(sig).toBe('C');
    expect(fin.siguiente.rack!.aisle_id).toBe(e.rack['TC02']);
    donde['bodeguero'] = sig;
    expect(enPiso(donde)).toEqual({ A: 2, B: 2, C: 2 });
  });

  it('quien termina un anaquel del piso y pide otro va al pasillo que quedó con menos gente, no al primero del recorrido', async () => {
    const e = await escenario();
    const donde: Record<string, Pasillo | 'bodega' | null> = {};
    const suyo: Record<string, string> = {};
    for (const q of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'] as Quien[]) {
      const r = await cola(q).takeNext(e.folio);
      donde[q] = pasilloDeLaRespuesta(e, r, q);
      suyo[q] = r.rack!.aisle_id as string;
    }
    expect(enPiso(donde)).toEqual({ A: 2, B: 2, C: 2 });
    // Quien tiene TB01 lo termina: B baja a 1 mientras A y C siguen con 2.
    const enB = (Object.keys(suyo) as Quien[]).find((q) => suyo[q] === e.rack['TB01'])!;
    expect(enB, 'nadie recibió TB01: el caso 1 ya debería estar en rojo').toBeDefined();
    const fin = await cola(enB).finish(e.folio, { aisle_id: e.rack['TB01'], vacio: true, por_subir: 0 } as never);
    const sig = pasilloDeLaRespuesta(e, fin.siguiente, `${enB} al terminar TB01`);
    // ⭐ Vuelve a B (el que quedó con menos gente), al siguiente libre de su recorrido; el recorrido solo daría TA03.
    expect(sig).toBe('B');
    expect(fin.siguiente.rack!.aisle_id).toBe(e.rack['TB03']);
  });
});
