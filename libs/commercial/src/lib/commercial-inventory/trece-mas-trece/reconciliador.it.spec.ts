/**
 * `[ICR.13+13.O6.C1]` El reconciliador contra una base REAL: lo que el modelo pide se escribe en
 * `inventory_count_recounts` (y la pausa en el folio), y correrlo otra vez no cambia nada.
 *
 * El folio se arma escribiendo directo en las tablas del conteo, con HORAS EXPLÍCITAS y distintas: así se
 * prueba el reconciliador solo, con el orden real de los hechos. (El flujo con los servicios del piso es O4.)
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`; todo en UNA transacción que se revierte.
 * ⚠️ No se ejerce RLS: la conexión de pruebas es superusuario y lo salta (declarado, no probado aquí).
 */
import knexFactory, { type Knex } from 'knex';
import { randomUUID } from 'node:crypto';
import { parametrosParaAbrir } from './metodo';

/** `[ICR.13+13.RC]` Los parámetros de un folio nuevo, con la regla vieja: quien contó poco se recuenta completo solo. */
const conReglaVieja = (m: ReturnType<typeof parametrosParaAbrir>) => ({ ...m, parametros: { ...m.parametros, recuento_completo_automatico: 1 } });
import { reconciliar13 } from './reconciliador';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const suite = baseRealDisponible('el reconciliador no se ejerce contra base real: lo que el modelo pide, nadie comprueba que se escriba', '[ICR.13+13.O6.C1]').medir ? describe : describe.skip;
const T0 = Date.parse('2026-12-08T14:00:00Z');
const t = (min: number) => new Date(T0 + min * 60000);

/** Arma lo común: personas, almacén, anaqueles con niveles, el folio 13+13 y su cola. */
async function armarFolio(trx: Knex.Transaction, o: { personas: string[]; anaqueles: number; niveles: number; roles: Record<string, string> }) {
  const s = randomUUID().slice(0, 6);
  const U: Record<string, string> = {};
  for (const p of o.personas) {
    const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r13_${p}_${s}`, nombre: `R13 ${p}`, password_hash: 'x', role_name: 'admin', activo: true }).returning('id');
    U[p] = u.id;
  }
  const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R13-${s}`, name: `R13 ${s}` }).returning('id');
  const nivel: Record<string, string> = {}; // 'A1' → bin_id
  const rack: Record<string, string> = {}; // 'A' → aisle_id (el bin de su nivel más bajo)
  for (let a = 0; a < o.anaqueles; a++) {
    const letra = String.fromCharCode(65 + a);
    for (let n = 1; n <= o.niveles; n++) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: w.id, code: `TA${String(a + 1).padStart(2, '0')}${n}`, familia: 'ubicacion', zona: 'T', pasillo: 'A', rack: a + 1, nivel: n, estado: 'activa', pick_sequence: a * 10 + n })
        .returning('id');
      nivel[`${letra}${n}`] = b.id;
      if (n === 1) rack[letra] = b.id;
    }
  }
  const [f] = await trx('commercial.inventory_counts')
    .insert({
      tenant_id: M, warehouse_id: w.id, folio: `R13-${s}`, type: 'full', status: 'counting', method: 'trece_mas_trece',
      // `[ICR.13+13.RC]` Este reconciliador se escribió con la regla vieja (quien contó poco se recuenta completo solo).
      method_params: JSON.stringify(conReglaVieja(parametrosParaAbrir(U['edgar'] ?? null))), sample_seed: `semilla-${s}`, blind_double_count: false, started_at: t(0),
    })
    .returning('id');
  for (const [p, rol] of Object.entries(o.roles)) await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: f.id, user_id: U[p], assignment_role: rol });
  for (const aisle of Object.values(rack)) await trx('commercial.inventory_count_rack_state').insert({ tenant_id: M, count_id: f.id, aisle_id: aisle, pass: 1, status: 'free', held_by: [] });
  return { U, nivel, rack, folio: f.id as string };
}

suite('[ICR.13+13.O6.C1] El reconciliador contra la base: lo que el modelo pide, se escribe', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let U: Record<string, string> = {};
  let nivel: Record<string, string> = {};
  let rack: Record<string, string> = {};
  let folio = '';
  const item: Record<string, string> = {};
  let scan = 0;

  const captura = (por: string, nv: string, it: string, q: number, min: number) =>
    trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: item[it], slot: 'count_1', applied_by: U[por], applied_at: new Date(t(min).getTime() + ++scan),
      quantity_native: q, quantity: q, aisle_id: rack[nv[0]], bin_id: nivel[nv], capture_kind: 'add',
    });
  const cerrar = (a: string, por: string, min: number) =>
    trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[a], pass: 1 }).update({ status: 'done', finished_by: U[por], finished_at: t(min), held_by: [U[por]] });
  const vacio = (nv: string, por: string, min: number) =>
    trx('commercial.inventory_count_level_state').insert({ tenant_id: M, count_id: folio, aisle_id: rack[nv[0]], pass: 1, bin_id: nivel[nv], empty: true, declared_by: U[por], declared_at: t(min) });
  const vivas = async () =>
    (await trx('commercial.inventory_count_recounts').where({ count_id: folio }).whereIn('status', ['pendiente', 'tomada']).select('*')) as any[];
  const fila = async (list: string, it: string) => (await trx('commercial.inventory_count_recounts').where({ count_id: folio, list, item_id: item[it] }).whereIn('status', ['pendiente', 'tomada']).first()) as any;
  const tomar = (id: string, por: string, min: number) => trx('commercial.inventory_count_recounts').where({ id }).update({ status: 'tomada', taken_by: U[por], taken_at: t(min) });
  const hacer = (id: string, por: string, min: number, q: number) =>
    trx('commercial.inventory_count_recounts').where({ id }).update({ status: 'hecha', quantity: q, recounted_by: U[por], recounted_at: t(min) });
  const reconciliar = () => reconciliar13(trx, folio, U['sup']);
  const resumen = (xs: any[]) => xs.map((x) => `${x.list}:${Object.entries(item).find(([, v]) => v === x.item_id)?.[0] ?? (x.item_id ? '?' : '∅')}`).sort();

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    ({ U, nivel, rack, folio } = await armarFolio(trx, {
      personas: ['c1', 'c2', 'r1', 'r2', 'sup', 'edgar'],
      anaqueles: 2,
      niveles: 2,
      roles: { c1: 'counter', c2: 'counter', r1: 'recounter', r2: 'recounter', sup: 'supervisor' },
    }));
    // X: se cuenta de más · Y: de menos · Z: Kepler lo tiene y nadie lo encuentra · W: Kepler 0 y aparece.
    for (const [k, q] of Object.entries({ X: 10, Y: 5, Z: 7, W: 0 })) {
      const [i] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: q, product_sku: `R13${k}` }).returning('id');
      item[k] = i.id;
    }
  }, 60_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('sin nada cerrado no pide nada, y el acta no está medida', async () => {
    const r = await reconciliar();
    expect(r.insertadas).toBe(0);
    expect(r.acta.condiciones[0].cumple).toBe(false);
    expect(r.inconsistencias).toEqual([]);
  });

  it('c1 cierra A: lo de MÁS se recuenta ya (dirigido, sin c1); lo de menos espera a que todo cierre', async () => {
    await captura('c1', 'A1', 'X', 14, 1);
    await captura('c1', 'A2', 'Y', 3, 2);
    await cerrar('A', 'c1', 5);
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([]);
    expect(r.insertadas).toBe(1);
    const [d] = await vivas();
    expect([d.list, d.item_id, d.status, d.excluded_user_ids]).toEqual(['dirigido', item.X, 'pendiente', [U.c1]]);
  });

  it('⭐ correrlo otra vez no cambia nada (estado deseado contra estado real)', async () => {
    const r = await reconciliar();
    expect([r.insertadas, r.canceladas]).toEqual([0, 0]);
  });

  it('c2 cierra B (el último): búsqueda de lo que nadie encontró, dirigidos, barrido, y la muestra de los dos —incluido el nivel VACÍO—', async () => {
    await captura('c2', 'B1', 'W', 2, 6);
    await vacio('B2', 'c2', 8);
    await cerrar('B', 'c2', 9);
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([]);
    expect(r.insertadas).toBe(8);
    expect(resumen(await vivas())).toEqual(
      ['barrido:∅', 'busqueda:Z', 'dirigido:W', 'dirigido:X', 'dirigido:Y', 'recuento_completo:W', 'recuento_completo:X', 'recuento_completo:Y', 'recuento_completo:∅'].sort(),
    );
    // El nivel vacío es un renglón de c2: su recuento va sin producto y con el nivel.
    const enVacio = (await vivas()).find((x) => x.list === 'recuento_completo' && x.item_id === null);
    expect([enVacio.bin_id, enVacio.aisle_id, enVacio.reviewed_user_id]).toEqual([nivel.B2, rack.B, U.c2]);
    expect(r.veredictos.map((v) => v.veredicto)).toEqual(['recuento_completo', 'recuento_completo']);
  });

  it('⛔ `[ICR.13+13.O4]` las tareas de una tanda nacen cada una en SU instante: la fila no se ordena por el identificador', async () => {
    // Una tanda se inserta en una sola instrucción. Si todas llevaran la misma hora, el desempate sería el id —al
    // azar—, y la misma jornada repartiría las tareas en otro orden cada vez. Medido con el simulador de piso: la misma
    // semilla dio dos órdenes distintos en dos bases.
    const { rows } = await trx.raw(
      `SELECT count(*)::int AS n, count(DISTINCT created_at)::int AS instantes,
              (extract(epoch FROM max(created_at) - min(created_at)) * 1000000)::int AS micros
         FROM commercial.inventory_count_recounts
        WHERE count_id = ? AND status IN ('pendiente', 'tomada') AND NOT (list = 'dirigido' AND item_id = ?)`,
      [folio, item.X],
    );
    // CONTROL: son las 8 de la tanda (el dirigido de X nació antes, en otra tanda).
    expect(rows[0].n).toBe(8);
    expect(rows[0].instantes).toBe(8);
    expect(rows[0].micros).toBe(7);
  });

  it('⭐ segundo testigo: si el count_1 del servicio no cuadra con lo que reconstruyó el modelo, se declara', async () => {
    let r = await reconciliar();
    expect(r.capturas_vs_count_1.no_cuadran.map((x) => x.item_id).sort()).toEqual([item.W, item.X, item.Y].sort()); // nadie escribió count_1 todavía
    for (const [k, q] of Object.entries({ X: 14, Y: 3, W: 2 })) await trx('commercial.inventory_count_items').where({ id: item[k] }).update({ count_1: q });
    r = await reconciliar();
    expect(r.capturas_vs_count_1.no_cuadran).toEqual([]);
    await trx('commercial.inventory_count_items').where({ id: item.X }).update({ count_1: 13 });
    r = await reconciliar();
    expect(r.capturas_vs_count_1.no_cuadran).toEqual([{ item_id: item.X, modelo: 14, servicio: 13 }]);
    await trx('commercial.inventory_count_items').where({ id: item.X }).update({ count_1: 14 });
  });

  it('el dirigido de X coincide con el primer conteo: decidido; nada nuevo y nada cancelado', async () => {
    const d = await fila('dirigido', 'X');
    await tomar(d.id, 'r1', 10);
    await hacer(d.id, 'r1', 11, 14);
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([]);
    expect([r.insertadas, r.canceladas]).toEqual([0, 0]);
  });

  it('el dirigido de Y no coincide con nada: nace el TERCER conteo, sin quien contó ni quien recontó', async () => {
    const d = await fila('dirigido', 'Y');
    await tomar(d.id, 'r2', 12);
    await hacer(d.id, 'r2', 13, 8); // primero 3, Kepler 5, recuento 8: tres testigos distintos
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([]);
    expect(r.insertadas).toBe(1);
    const tc = await fila('tercer_conteo', 'Y');
    expect([...tc.excluded_user_ids].sort()).toEqual([U.c1, U.r2].sort());
  });

  it('⛔ si la base dice que tomó la búsqueda alguien que no es recontador, la reconstrucción lo DECLARA y no lo aplica', async () => {
    const b = await fila('busqueda', 'Z');
    await tomar(b.id, 'sup', 14);
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([expect.objectContaining({ codigo: 'NO_ES_RECONTADOR', entrada: 'tomar', ref: b.id })]);
    expect([r.insertadas, r.canceladas]).toEqual([0, 0]); // la tarea sigue viva en los dos lados
    await trx('commercial.inventory_count_recounts').where({ id: b.id }).update({ status: 'pendiente', taken_by: null, taken_at: null });
  });

  it('la búsqueda no encuentra Z: pasa a cero CON su búsqueda (G4), y la condición 2 sigue esperando lo demás', async () => {
    const b = await fila('busqueda', 'Z');
    await tomar(b.id, 'r1', 15);
    await hacer(b.id, 'r1', 16, 0);
    const r = await reconciliar();
    expect(r.inconsistencias).toEqual([]);
    expect([r.insertadas, r.canceladas]).toEqual([0, 0]);
    expect(r.acta.condiciones[1].cumple).toBe(false); // quedan W y el tercer conteo de Y
  });
});

suite('[ICR.13+13.O6.C1] El reconciliador: el contador que la cola da por TERMINADO recibe su muestra sin esperar a los demás', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
  }, 60_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('c1 cierra A y la cola lo termina; B sigue abierto: su muestra sale ya, la de nadie más', async () => {
    const { U, nivel, rack, folio } = await armarFolio(trx, {
      personas: ['c1', 'c2', 'r1', 'sup', 'edgar'],
      anaqueles: 2,
      niveles: 2,
      roles: { c1: 'counter', c2: 'counter', r1: 'recounter', sup: 'supervisor' },
    });
    for (let k = 0; k < 3; k++) {
      const [i] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: 4, count_1: 4, product_sku: `T${k}` }).returning('id');
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: i.id, slot: 'count_1', applied_by: U.c1, applied_at: t(1 + k),
        quantity_native: 4, quantity: 4, aisle_id: rack.A, bin_id: nivel[k ? 'A2' : 'A1'], capture_kind: 'add',
      });
    }
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack.A }).update({ status: 'done', finished_by: U.c1, finished_at: t(5), held_by: [U.c1] });
    const deC1 = () => trx('commercial.inventory_count_recounts').where({ count_id: folio, reviewed_user_id: U.c1 }).whereIn('status', ['pendiente', 'tomada']).select('list');
    let r = await reconciliar13(trx, folio, U.sup);
    expect(r.insertadas).toBe(0); // cerrar no es terminar: la cola todavía podría darle otro anaquel
    expect(await deC1()).toEqual([]);
    await trx('commercial.inventory_count_assignments').where({ count_id: folio, user_id: U.c1 }).update({ work_finished_at: t(6) });
    r = await reconciliar13(trx, folio, U.sup);
    expect(r.inconsistencias).toEqual([]);
    // 3 renglones: no alcanza para una muestra de 13, se recuenta todo lo suyo.
    expect((await deC1()).map((x: any) => x.list)).toEqual(['recuento_completo', 'recuento_completo', 'recuento_completo']);
    expect(r.insertadas).toBe(3);
    expect(r.veredictos.map((v) => [v.persona, v.veredicto])).toEqual([[U.c1, 'recuento_completo']]);
  });

  it('⛔ `[ICR.13+13.O8]` la cantidad de una captura es la CONVERTIDA a la unidad de Kepler, no la tecleada: «10 cajas de 12» contra 120 no se recuenta; sin equivalencia, se declara', async () => {
    const { U, nivel, rack, folio } = await armarFolio(trx, { personas: ['c1', 'r1', 'sup', 'edgar'], anaqueles: 2, niveles: 2, roles: { c1: 'counter', r1: 'recounter', sup: 'supervisor' } });
    // Los tres se teclean «10»: en piezas (bien), en cajas de 12 (son 120) y en cajas de las que nadie sabe cuántas trae.
    const casos = { PZA: { kepler: 10, unit: 'PZA', unit_factor: 1, native: 10 }, CJA: { kepler: 120, unit: 'CJA', unit_factor: 12, native: 120 }, SIN: { kepler: 120, unit: 'CJA', unit_factor: null, native: 10 } };
    const item: Record<string, string> = {};
    const scan: Record<string, string> = {};
    let k = 0;
    for (const [nombre, c] of Object.entries(casos)) {
      const [i] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: c.kepler, count_1: c.native, product_sku: `U${nombre}` }).returning('id');
      item[nombre] = i.id;
      scan[nombre] = randomUUID();
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: scan[nombre], item_id: i.id, slot: 'count_1', applied_by: U.c1, applied_at: t(1 + k++),
        quantity: 10, quantity_native: c.native, unit: c.unit, unit_factor: c.unit_factor, aisle_id: rack.A, bin_id: nivel.A1, capture_kind: 'add',
      });
    }
    for (const a of ['A', 'B']) await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[a] }).update({ status: 'done', finished_by: U.c1, finished_at: t(5), held_by: [U.c1] });
    for (const nv of ['A2', 'B1', 'B2']) await trx('commercial.inventory_count_level_state').insert({ tenant_id: M, count_id: folio, aisle_id: rack[nv[0]], pass: 1, bin_id: nivel[nv], empty: true, declared_by: U.c1, declared_at: t(4) });
    const r = await reconciliar13(trx, folio, U.sup);
    expect(r.inconsistencias).toEqual([]);
    // Lo que el modelo reconstruyó es lo que el servicio tiene en count_1: los tres cuadran.
    expect(r.capturas_vs_count_1.no_cuadran).toEqual([]);
    const dirigidos = ((await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'dirigido' }).whereIn('status', ['pendiente', 'tomada']).select('item_id')) as { item_id: string }[]).map((x) => x.item_id);
    // CONTROL: el que quedó sin equivalencia (10 contra 120) sí se recuenta; los otros dos coinciden con Kepler.
    expect(dirigidos).toEqual([item.SIN]);
    expect(r.no_modelado).toEqual([`captura ${scan.SIN} sin equivalencia a la unidad de Kepler: entra con el número tal como se tecleó`]);
  });
});

suite('[ICR.13+13.O6.C1] El reconciliador: la escalada cancela con motivo y el alto temprano pausa el folio', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
  }, 60_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('5 contadores con 27 renglones; 4 de ellos fallan 2 veces en su muestra: se cancela lo que faltaba de su muestra, se recuenta todo lo suyo y se pausa la asignación', async () => {
    const personas = ['c1', 'c2', 'c3', 'c4', 'c5', 'r1', 'sup', 'edgar'];
    const roles: Record<string, string> = { r1: 'recounter', sup: 'supervisor' };
    for (const c of personas.slice(0, 5)) roles[c] = 'counter';
    const { U, nivel, rack, folio } = await armarFolio(trx, { personas, anaqueles: 5, niveles: 3, roles });
    // Cada contador su anaquel: 27 productos, 9 por nivel, contados igual que Kepler.
    let n = 0;
    for (let a = 0; a < 5; a++) {
      const letra = String.fromCharCode(65 + a);
      for (let k = 0; k < 27; k++) {
        const [i] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: folio, expected_qty: 6, count_1: 6, product_sku: `E${a}-${k}` }).returning('id');
        const nv = `${letra}${1 + (k % 3)}`;
        await trx('commercial.inventory_count_scan_log').insert({
          tenant_id: M, count_id: folio, scan_uuid: randomUUID(), item_id: i.id, slot: 'count_1', applied_by: U[`c${a + 1}`], applied_at: new Date(t(1 + a).getTime() + ++n),
          quantity_native: 6, quantity: 6, aisle_id: rack[letra], bin_id: nivel[nv], capture_kind: 'add',
        });
      }
      await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: rack[letra] }).update({ status: 'done', finished_by: U[`c${a + 1}`], finished_at: t(10 + a), held_by: [U[`c${a + 1}`]] });
    }
    let r = await reconciliar13(trx, folio, U.sup);
    expect(r.inconsistencias).toEqual([]);
    const muestras = (await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'muestra', status: 'pendiente' }).select('*')) as any[];
    expect(muestras).toHaveLength(5 * 13);
    // c1…c4: dos errores cada uno (en orden), uno a uno, como en el piso.
    let min = 20;
    for (const c of ['c1', 'c2', 'c3', 'c4']) {
      for (const m of muestras.filter((x) => x.reviewed_user_id === U[c]).slice(0, 2)) {
        await trx('commercial.inventory_count_recounts').where({ id: m.id }).update({ status: 'tomada', taken_by: U.r1, taken_at: t(min++) });
        await trx('commercial.inventory_count_recounts').where({ id: m.id }).update({ status: 'hecha', quantity: 16, recounted_by: U.r1, recounted_at: t(min++) });
        r = await reconciliar13(trx, folio, U.sup);
        expect(r.inconsistencias).toEqual([]);
      }
    }
    const porEstado = async (list: string, status: string) => Number((await trx('commercial.inventory_count_recounts').where({ count_id: folio, list, status }).count('* as n'))[0].n);
    expect(await porEstado('muestra', 'cancelada')).toBe(4 * 11);
    const motivos = await trx('commercial.inventory_count_recounts').where({ count_id: folio, list: 'muestra', status: 'cancelada' }).distinct('cancel_reason');
    expect(motivos.map((x: any) => x.cancel_reason)).toEqual(['segundo error: la persona pasa a recuento completo']);
    expect(await porEstado('escalamiento', 'pendiente')).toBe(4 * 25);
    expect(await porEstado('muestra', 'pendiente')).toBe(13); // la de c5 sigue
    // D-F10: 4 de los primeros 5 escalaron → pausa de 15 minutos desde el recuento que la disparó (minuto 35).
    expect(r.pausa).toEqual({ hasta: t(35 + 15).toISOString(), nueva: true });
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first('paused_until', 'paused_reason');
    expect(new Date(f.paused_until).toISOString()).toBe(t(50).toISOString());
    expect(f.paused_reason).toMatch(/Alto temprano/);
    r = await reconciliar13(trx, folio, U.sup);
    expect([r.insertadas, r.canceladas, r.pausa?.nueva]).toEqual([0, 0, false]);
    expect(r.ms).toBeLessThan(500);
  }, 120_000);
});
