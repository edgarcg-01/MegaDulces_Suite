/**
 * ⭐⭐ `[ICR.Z0.2]` Prueba de INTEGRACIÓN de la revisión del mapa contra el piso, contra Postgres real.
 *
 * Con el código real del servicio y el payload de la pantalla (regla 13):
 *  1. Empezar es idempotente y hay UNA abierta por almacén (lo exige la base: se rompe a propósito).
 *  2. Veredicto por anaquel: existe · faltan etiquetas (cuáles) · no existe, con quién y cuándo.
 *  3. ⛔ NEGATIVAS del veredicto: sin niveles, niveles que no existen, anaquel fuera del mapa, otro valor.
 *  4. ⛔ Dar de baja: sin confirmación no · sin decir «no existe» no · con un producto asignado CON
 *     existencia NO (y nada cambia) · si la existencia no se puede leer, tampoco · con existencia 0 sí,
 *     y se quitan las asignaciones sin existencia.
 *  5. ⛔ Terminar con anaqueles pendientes no; con todos, el resumen «N de N, x con etiquetas por
 *     imprimir, y que no existen» queda con quién y cuándo, y después ya no se cambia nada.
 *  6. ⛔ Sin la migración: la lectura dice `medido: false` y empezar da 409, nunca 500.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod. Transacción revertida.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { WarehouseMapReviewService } from './warehouse-map-review.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIGRACION = '../../../../../database/migrations-newdb/20261202080009_icr_z0_2_revision_del_mapa_contra_el_piso.js';
type Migracion = { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };
const migracion = (): Migracion => createRequire(__filename)(resolvePath(__dirname, MIGRACION)) as Migracion;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z0.2] NO MEDIDO: sin TP_IT_DB la revisión del mapa no se ejerce contra base real.');

/** El servicio real, con la existencia controlada por la prueba (el resto es Postgres). */
class ServicioDePrueba extends WarehouseMapReviewService {
  existenciaFija: Map<string, number> | 'falla' | 'real' = new Map();
  protected override async existencia(trx: Knex, wh: string, ids: string[]): Promise<Map<string, number>> {
    if (this.existenciaFija === 'falla') throw new Error('vista caída');
    if (this.existenciaFija === 'real') return super.existencia(trx, wh, ids);
    return this.existenciaFija;
  }
  leerExistenciaReal(trx: Knex, wh: string, ids: string[]) { return super.existencia(trx, wh, ids); }
}

suite('[ICR.Z0.2] la revisión del mapa contra el piso, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: ServicioDePrueba;
  let puedeEscribir = true;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await trx.schema.withSchema('commercial').hasTable('warehouse_map_review_racks'))) await migracion().up(trx);

    const rol = (await trx('identity.users').first('role_name')) as { role_name: string } | undefined;
    const [u] = await trx('identity.users').insert({ tenant_id: M, username: `iz02-${Date.now()}`, role_name: rol?.role_name ?? 'supervisor', nombre: 'Laura Capitana', status: 'invited' }).returning('id');
    ids['u'] = u.id;

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['u'] }) };
    const scope = { warehouseIds: async () => null, current: async () => ({}), canWrite: () => puedeEscribir };
    svc = new ServicioDePrueba(tk as never, tenantCtx as never, scope as never);

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IZ02', name: 'ICR.Z0.2 prueba', kepler_code: '91' }).returning('id');
    ids['w'] = w.id;
    const bin = (code: string, seq: number) => ({
      tenant_id: M, warehouse_id: w.id, code, familia: 'ubicacion', zona: code[0], pasillo: code[1],
      rack: Number(code.slice(2, 4)), nivel: Number(code[4]), estado: 'activa', pick_sequence: seq,
    });
    const b = (await trx('commercial.warehouse_bins')
      .insert([bin('TA011', 11), bin('TA012', 12), bin('TA021', 21), bin('TA022', 22), bin('TA031', 31), bin('TA032', 32), bin('BA011', 1011)])
      .returning(['id', 'code'])) as Array<{ id: string; code: string }>;
    for (const x of b) ids[x.code] = x.id;
    // Un producto asignado en TA03 (el anaquel que «no existe»).
    const [marca] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'IZ02 MARCA' }).returning('id');
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca.id, nombre: 'IZ02 PALETA DE PRUEBA', sku: `IZ02${Date.now()}`.slice(0, 20) }).returning('id');
    ids['p'] = p.id;
    const [a] = await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: w.id, product_id: p.id, bin_id: ids['TA031'], presentacion: 1, papel: 'exhibicion_tienda' }).returning('id');
    ids['asig'] = a.id;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('empezar: abre la revisión con los 4 anaqueles del mapa en orden de recorrido; empezar otra vez devuelve la MISMA', async () => {
    const r = await svc.start(ids['w']);
    if (!r.medido) throw new Error(r.motivo);
    expect(r.revision).toMatchObject({ status: 'abierta', started_by_name: 'Laura Capitana' });
    expect(r.anaqueles.map((x) => [x.code, x.niveles.length])).toEqual([['TA01', 2], ['TA02', 2], ['TA03', 2], ['BA01', 1]]);
    ids['rev'] = r.revision!.id;
    const otra = await svc.start(ids['w']);
    expect(otra.medido && otra.revision?.id).toBe(ids['rev']);
  });

  it('⛔ la base no deja DOS revisiones abiertas del mismo almacén (índice único, roto a propósito)', async () => {
    await expect(trx.transaction((sp) => sp('commercial.warehouse_map_reviews').insert({ tenant_id: M, warehouse_id: ids['w'], status: 'abierta', started_by: ids['u'] })))
      .rejects.toMatchObject({ code: '23505' });
  });

  it('veredictos con quién y cuándo: TA01 completo, TA02 le falta la etiqueta del nivel 2', async () => {
    const a = await svc.setVerdict(ids['rev'], 'ta01', { verdict: 'ok' });
    expect(a.veredicto).toMatchObject({ verdict: 'ok', niveles_sin_etiqueta: [], checked_by_name: 'Laura Capitana', dado_de_baja: false });
    const b = await svc.setVerdict(ids['rev'], 'TA02', { verdict: 'faltan_etiquetas', niveles_sin_etiqueta: [2, 2] });
    expect(b.veredicto).toMatchObject({ verdict: 'faltan_etiquetas', niveles_sin_etiqueta: [2] });
  });

  it('⛔ NEGATIVAS del veredicto: faltan sin niveles · ok con niveles · nivel que no existe · anaquel fuera del mapa · otro valor', async () => {
    await expect(svc.setVerdict(ids['rev'], 'TA02', { verdict: 'faltan_etiquetas', niveles_sin_etiqueta: [] })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setVerdict(ids['rev'], 'TA02', { verdict: 'ok', niveles_sin_etiqueta: [1] })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setVerdict(ids['rev'], 'TA02', { verdict: 'faltan_etiquetas', niveles_sin_etiqueta: [7] })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setVerdict(ids['rev'], 'TA09', { verdict: 'ok' })).rejects.toMatchObject({ status: 404 });
    await expect(svc.setVerdict(ids['rev'], 'TA0', { verdict: 'ok' })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setVerdict(ids['rev'], 'TA01', { verdict: 'quizas' as never })).rejects.toMatchObject({ status: 400 });
    // El CHECK de la base también lo exige, aunque alguien salte el servicio.
    await expect(trx.transaction((sp) => sp('commercial.warehouse_map_review_racks').insert({ tenant_id: M, review_id: ids['rev'], rack_code: 'BA01', zona: 'B', pasillo: 'A', rack: 1, verdict: 'faltan_etiquetas', checked_by: ids['u'] })))
      .rejects.toMatchObject({ code: '23514' });
  });

  it('⛔ terminar con anaqueles sin revisar no: dice cuáles faltan', async () => {
    await expect(svc.finish(ids['rev'], { fuera_del_mapa: 0 })).rejects.toMatchObject({ status: 409, response: { code: 'FALTAN_ANAQUELES', pendientes: ['TA03', 'BA01'] } });
  });

  it('⛔ dar de baja: sin confirmación no · sin decir «no existe» no', async () => {
    await expect(svc.deactivate(ids['rev'], 'TA03', {})).rejects.toMatchObject({ status: 400, response: { code: 'CONFIRMACION_REQUERIDA' } });
    await expect(svc.deactivate(ids['rev'], 'TA03', { confirmo: true })).rejects.toMatchObject({ status: 409, response: { code: 'PRIMERO_DI_QUE_NO_EXISTE' } });
  });

  it('⛔⛔ NUNCA se da de baja si un producto asignado ahí tiene existencia, ni si la existencia no se pudo leer; nada cambia', async () => {
    await svc.setVerdict(ids['rev'], 'TA03', { verdict: 'no_existe' });
    svc.existenciaFija = new Map([[ids['p'], 5]]);
    await expect(svc.deactivate(ids['rev'], 'TA03', { confirmo: true })).rejects.toMatchObject({ status: 409, response: { code: 'RACK_CON_EXISTENCIA', productos: ['IZ02 PALETA DE PRUEBA'] } });
    svc.existenciaFija = 'falla';
    await expect(svc.deactivate(ids['rev'], 'TA03', { confirmo: true })).rejects.toMatchObject({ status: 409, response: { code: 'EXISTENCIA_NO_MEDIDA' } });
    const b = await trx('commercial.warehouse_bins').whereIn('code', ['TA031', 'TA032']).where({ warehouse_id: ids['w'] }).select('estado');
    expect(b.map((x: { estado: string }) => x.estado)).toEqual(['activa', 'activa']);
    const a = await trx('commercial.bin_assignments').where({ id: ids['asig'] }).first('deleted_at');
    expect(a.deleted_at).toBeNull();
  });

  it('la existencia REAL se lee de la vista del ODS sin fallar (el producto de prueba no tiene: 0 filas)', async () => {
    const m = await trx.transaction((sp) => svc.leerExistenciaReal(sp, ids['w'], [ids['p']]));
    expect(m.get(ids['p']) ?? 0).toBe(0);
  });

  it('con existencia 0 se da de baja: niveles en baja con su motivo, y la asignación sin existencia se quita (no se borra)', async () => {
    svc.existenciaFija = 'real';
    const r = await svc.deactivate(ids['rev'], 'TA03', { confirmo: true });
    expect(r).toEqual({ rack: 'TA03', dadas_de_baja: 2, asignaciones_quitadas: 1 });
    const b = await trx('commercial.warehouse_bins').whereIn('code', ['TA031', 'TA032']).where({ warehouse_id: ids['w'] }).select('estado', 'active', 'motivo_estado');
    expect(b.every((x: { estado: string; active: boolean; motivo_estado: string }) => x.estado === 'baja' && !x.active && /no existe/.test(x.motivo_estado))).toBe(true);
    const a = await trx('commercial.bin_assignments').where({ id: ids['asig'] }).first('deleted_at', 'deleted_by');
    expect(a.deleted_at).not.toBeNull();
    expect(a.deleted_by).toBe(ids['u']);
    // Ya no se puede cambiar su veredicto, y sigue en la lista de la revisión.
    await expect(svc.setVerdict(ids['rev'], 'TA03', { verdict: 'ok' })).rejects.toMatchObject({ status: 409, response: { code: 'RACK_DADO_DE_BAJA' } });
    const g = await svc.get(ids['w']);
    if (!g.medido) throw new Error(g.motivo);
    expect(g.anaqueles.find((x) => x.code === 'TA03')).toMatchObject({ niveles: [], veredicto: { verdict: 'no_existe', dado_de_baja: true } });
  });

  it('⛔ terminar: anaqueles fuera del mapa sin decir dónde no · número negativo no', async () => {
    await svc.setVerdict(ids['rev'], 'BA01', { verdict: 'ok' });
    await expect(svc.finish(ids['rev'], { fuera_del_mapa: -1 })).rejects.toMatchObject({ status: 400 });
    await expect(svc.finish(ids['rev'], { fuera_del_mapa: 1 })).rejects.toMatchObject({ status: 400 });
  });

  it('terminar: «4 de 4, 1 con etiquetas por imprimir, 1 que no existe (dado de baja)», con quién y cuándo; después ya no se cambia', async () => {
    const r = await svc.finish(ids['rev'], { fuera_del_mapa: 1, nota: 'Isla de dulce a granel junto a la caja 2' });
    if (!r.medido) throw new Error(r.motivo);
    expect(r.revision).toMatchObject({
      status: 'terminada', finished_by_name: 'Laura Capitana',
      resumen: { racks_total: 4, racks_ok: 2, racks_faltan_etiquetas: 1, racks_no_existe: 1, racks_dados_de_baja: 1, fuera_del_mapa: 1, fuera_del_mapa_nota: 'Isla de dulce a granel junto a la caja 2' },
    });
    expect(r.revision?.finished_at).toBeTruthy();
    await expect(svc.setVerdict(ids['rev'], 'TA01', { verdict: 'no_existe' })).rejects.toMatchObject({ status: 409, response: { code: 'REVISION_TERMINADA' } });
  });

  it('⛔ sin alcance de escritura en el almacén: 403', async () => {
    puedeEscribir = false;
    try {
      await expect(svc.start(ids['w'])).rejects.toMatchObject({ status: 403 });
    } finally {
      puedeEscribir = true;
    }
  });

  it('⛔ SIN la migración: la lectura dice medido false y empezar da 409, nunca 500', async () => {
    await trx.transaction(async (sp) => {
      await migracion().down(sp);
      const sinTablas = new ServicioDePrueba(
        { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => sp.transaction((x) => fn(x)) } as never,
        { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['u'] }) } as never,
        { warehouseIds: async () => null, current: async () => ({}), canWrite: () => true } as never,
      );
      expect(await sinTablas.get(ids['w'])).toMatchObject({ medido: false, motivo: expect.stringMatching(/20261202080009/) });
      await expect(sinTablas.start(ids['w'])).rejects.toMatchObject({ status: 409, response: { code: 'REVISION_SIN_MIGRACION' } });
      await sp.rollback(new Error('fin del caso sin migración')).catch(() => undefined);
    }).catch((e: Error) => {
      if (!/fin del caso sin migración/.test(e.message)) throw e;
    });
    expect(await trx.schema.withSchema('commercial').hasTable('warehouse_map_reviews')).toBe(true);
  });
});
