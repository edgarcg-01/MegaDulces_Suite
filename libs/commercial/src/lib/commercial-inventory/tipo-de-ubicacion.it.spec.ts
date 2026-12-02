/**
 * ⭐⭐ `[ICR.Z0.2]` + `[ICR.Z1.7]` Prueba de INTEGRACIÓN del tipo de ubicación, contra Postgres real.
 *
 * Lo que se ejerce, con el código real de los servicios y el payload de la pantalla:
 *  1. La migración: una ubicación de bodega NACE `bodega`, una de tienda `venta` (disparador).
 *  2. ESCRIBE (regla 13): cambiar el tipo de un rack entero, de un nivel suelto y de varios racks a
 *     la vez (`PATCH warehouse/locations/inventory-class`); queda quién y cuándo; lo que ya tenía el
 *     tipo no se re-firma; un nivel dado de baja no se toca.
 *  3. ⛔ NEGATIVAS de la escritura: tipo inventado 400 · rack de otro almacén 404 · sin alcance 403.
 *  4. LEE: el tipo por rack y nivel (`location-classes`), con `mixto` cuando el rack mezcla.
 *  5. LEE: qué parte de lo contado vino de cada tipo (`counted-by-class`), con el pliegue de
 *     `[ICR.Z1.14]` (un «Deshacer» saca la captura) y el nivel de `[ICR.Z1.3]`.
 *  6. ⛔ NEGATIVA del efecto: lo contado en un anaquel AJENO no entra al ajuste; CONTROL: el mismo
 *     conteo en un anaquel de venta entra entero.
 *  7. ⛔ Sin la migración: la lectura dice `medido: false`, la lista publica `null` (no «venta») y
 *     guardar da 409 `TIPO_DE_UBICACION_SIN_MIGRACION`, nunca 500.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE. TODO en una transacción revertida; cada
 * `tk.run` del servicio es un SAVEPOINT.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import type { CountedByClassPart } from '@megadulces/contracts';
import { WarehouseLocationsService } from '../warehouse-locations/warehouse-locations.service';
import { leerLoContadoPorTipo, leerTiposDelAlmacen } from './tipo-de-ubicacion.lectura';
import { separarLoContado } from './efecto-de-ubicacion';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const USER = '00000000-0000-0000-0000-00000000b317';
const SUC = '93';
const MIGRACION = '../../../../../database/migrations-newdb/20261202072156_icr_z1_7_tipo_de_ubicacion_para_el_inventario.js';

type Migracion = { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };
const migracion = (): Migracion => createRequire(__filename)(resolvePath(__dirname, MIGRACION)) as Migracion;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1.7] NO MEDIDO: sin TP_IT_DB el tipo de ubicación no se ejerce contra base real.');

suite('[ICR.Z1.7] el tipo de ubicación y su efecto, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: WarehouseLocationsService;
  const ids: Record<string, string> = {};
  let puedeEscribir = true;

  const partesDe = (partes: CountedByClassPart[], item: string) => partes.filter((p) => p.item_id === item);

  async function captura(item: string, slot: string, aisle: string | null, bin: string | null, q: number, kind: 'add' | 'replace' | 'undo' = 'add', deshace: string | null = null): Promise<string> {
    const uuid = randomUUID();
    await trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M, count_id: ids['folio'], scan_uuid: uuid, item_id: item, slot, applied_by: USER,
      applied_at: trx.raw(`now() + (? || ' milliseconds')::interval`, [String(Math.floor(Math.random() * 1000))]),
      quantity: kind === 'undo' ? null : q, quantity_native: kind === 'undo' ? null : q,
      aisle_id: aisle, bin_id: bin, capture_kind: kind, undoes_scan_uuid: deshace,
    });
    return uuid;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // Lo que le falte a la base local se aplica DENTRO de la transacción y desaparece al revertir.
    if (!(await trx.schema.withSchema('commercial').hasColumn('warehouse_bins', 'inventory_class'))) await migracion().up(trx);
    for (const [t, c] of [['inventory_count_scan_log', 'capture_kind'], ['inventory_count_scan_log', 'bin_id']]) {
      if (!(await trx.schema.withSchema('commercial').hasColumn(t, c))) throw new Error(`NO MEDIDO: la base local no trae commercial.${t}.${c}`);
    }

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: USER }) };
    const scope = { warehouseIds: async () => null, current: async () => ({}), canWrite: () => puedeEscribir };
    svc = new WarehouseLocationsService(tk as never, tenantCtx as never, scope as never);

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IZ17', name: 'ICR.Z1.7 prueba', kepler_code: SUC }).returning('id');
    const [otro] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'IZ17B', name: 'ICR.Z1.7 otra', kepler_code: '92' }).returning('id');
    ids['w'] = w.id;
    ids['otro'] = otro.id;
    const bin = (wh: string, code: string, extra: Record<string, unknown> = {}) => ({
      tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona: code[0], pasillo: code[1],
      rack: Number(code.slice(2, 4)), nivel: Number(code[4]), estado: 'activa', pick_sequence: Number(code.slice(2, 5)), ...extra,
    });
    const filas = (await trx('commercial.warehouse_bins')
      .insert([
        bin(w.id, 'TA011'), bin(w.id, 'TA012'),
        bin(w.id, 'TA021'), bin(w.id, 'TA022'),
        bin(w.id, 'TA023', { estado: 'baja', active: false, motivo_estado: 'ICR.Z1.7 nivel retirado' }),
        bin(w.id, 'BA011'),
        bin(otro.id, 'TA031'),
      ])
      .returning(['id', 'code', 'warehouse_id'])) as Array<{ id: string; code: string; warehouse_id: string }>;
    for (const f of filas) ids[f.warehouse_id === otro.id ? `otro:${f.code}` : f.code] = f.id;

    // El id de cada rack es el que publica la cola (`v_warehouse_racks`): el del nivel más bajo vivo.
    const racks = (await trx('commercial.v_warehouse_racks').where({ warehouse_id: w.id }).select('id', 'code')) as Array<{ id: string; code: string }>;
    for (const r of racks) ids[`rack:${r.code}`] = r.id;

    const [f] = await trx('commercial.inventory_counts')
      .insert({ tenant_id: M, warehouse_id: w.id, folio: `IZ17-${Date.now()}`, type: 'full', status: 'counting', blind_double_count: true })
      .returning('id');
    ids['folio'] = f.id;
    const items = (await trx('commercial.inventory_count_items')
      .insert([
        { tenant_id: M, count_id: f.id, product_id: randomUUID(), expected_qty: 8, status: 'pending' },
        { tenant_id: M, count_id: f.id, product_id: randomUUID(), expected_qty: 4, status: 'pending' },
      ])
      .returning('id')) as Array<{ id: string }>;
    ids['i1'] = items[0].id;
    ids['i2'] = items[1].id;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('una ubicación de bodega NACE «bodega» y una de tienda «venta» (sin que el alta lo mande)', async () => {
    const t = await trx('commercial.warehouse_bins').whereIn('id', [ids['TA011'], ids['BA011']]).select('code', 'inventory_class', 'inventory_class_set_by');
    expect(Object.fromEntries(t.map((x: { code: string; inventory_class: string }) => [x.code, x.inventory_class]))).toEqual({ TA011: 'venta', BA011: 'bodega' });
    expect(t.every((x: { inventory_class_set_by: string | null }) => x.inventory_class_set_by === null)).toBe(true);
    // La lista del mapa lo publica.
    const l = await svc.list(ids['w']);
    expect(l.ubicaciones.find((u) => u.code === 'BA011')?.inventory_class).toBe('bodega');
  });

  it('ESCRIBE: un rack entero pasa a «ajeno» con un toque (payload de la pantalla); queda quién y cuándo', async () => {
    const r = await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['ta02'] });
    expect(r).toMatchObject({ inventory_class: 'ajeno', cambiadas: 2, ya_estaban: 0 });
    expect(r.ubicaciones.map((u) => u.code).sort()).toEqual(['TA021', 'TA022']);
    const b = await trx('commercial.warehouse_bins').whereIn('code', ['TA021', 'TA022', 'TA023']).where({ warehouse_id: ids['w'] }).orderBy('code')
      .select('code', 'inventory_class', 'inventory_class_set_by', 'inventory_class_set_at');
    expect(b.map((x: { inventory_class: string }) => x.inventory_class)).toEqual(['ajeno', 'ajeno', 'venta']); // la de baja no se toca
    expect(b[0].inventory_class_set_by).toBe(USER);
    expect(b[0].inventory_class_set_at).not.toBeNull();
  });

  it('lo que ya tenía el tipo no se re-firma; un nivel suelto cambia solo', async () => {
    const otra = await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA02'] });
    expect(otra).toMatchObject({ cambiadas: 0, ya_estaban: 2 });
    const nivel = await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'danado', bin_ids: [ids['TA012']] });
    expect(nivel).toMatchObject({ cambiadas: 1, ya_estaban: 0 });
  });

  it('en lote: varios racks a la vez', async () => {
    const r = await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'bodega', racks: ['BA01', 'TA02'] });
    expect(r).toMatchObject({ cambiadas: 2, ya_estaban: 1 });
    // se regresa para lo que sigue
    await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA02'] });
  });

  it('⛔ NEGATIVAS: tipo inventado 400 · rack de otro almacén 404 · nivel de otro almacén 404 · sin alcance 403', async () => {
    await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'cuarentena' as never, racks: ['TA01'] })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA03'] })).rejects.toMatchObject({ status: 404 });
    await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', bin_ids: [ids['otro:TA031']] })).rejects.toMatchObject({ status: 404 });
    await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA0'] })).rejects.toMatchObject({ status: 400 });
    await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno' })).rejects.toMatchObject({ status: 400 });
    puedeEscribir = false;
    try {
      await expect(svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA01'] })).rejects.toMatchObject({ status: 403 });
    } finally {
      puedeEscribir = true;
    }
    // Nada de lo rechazado escribió.
    const t = await trx('commercial.warehouse_bins').where({ id: ids['TA011'] }).first('inventory_class');
    expect(t.inventory_class).toBe('venta');
  });

  it('LEE el tipo por rack y nivel: TA01 mixto (venta + dañado), TA02 ajeno, BA01 bodega', async () => {
    const r = await trx.transaction((sp) => leerTiposDelAlmacen(sp, ids['folio']));
    if (!r.medido) throw new Error(r.motivo);
    const porCodigo = Object.fromEntries(r.racks.map((x) => [x.code, x]));
    expect(porCodigo['TA01'].inventory_class).toBe('mixto');
    expect(porCodigo['TA01'].niveles.map((n) => [n.code, n.inventory_class, n.efecto])).toEqual([['TA011', 'venta', 'vendible'], ['TA012', 'danado', 'merma_conocida']]);
    expect(porCodigo['TA02']).toMatchObject({ aisle_id: ids['rack:TA02'], inventory_class: 'ajeno' });
    expect(porCodigo['TA02'].niveles).toHaveLength(2); // el nivel dado de baja no está
    expect(porCodigo['BA01'].inventory_class).toBe('bodega');
    expect(r.resumen).toMatchObject({ venta: 1, danado: 1, ajeno: 2, bodega: 1, transito: 0 });
  });

  it('LEE lo contado por tipo con el pliegue: nivel manda, rack uniforme da el tipo, rack mixto sin nivel NO se adivina, un «Deshacer» saca', async () => {
    await captura(ids['i1'], 'count_1', ids['rack:TA01'], ids['TA011'], 3); // nivel 1 de TA01: venta
    const ajena = await captura(ids['i1'], 'count_1', ids['rack:TA02'], null, 5); // TA02 entero es ajeno
    await captura(ids['i2'], 'count_1', ids['rack:TA01'], null, 4); // TA01 es mixto y no dijo nivel
    const deshecha = await captura(ids['i2'], 'count_1', ids['rack:TA02'], null, 9);
    await captura(ids['i2'], 'count_1', ids['rack:TA02'], null, 0, 'undo', deshecha);

    const d = await trx.transaction((sp) => leerLoContadoPorTipo(sp, ids['folio']));
    if (!d.medido) throw new Error(d.motivo);
    expect(partesDe(d.partes, ids['i1']).map((p) => [p.inventory_class, p.origen, p.cantidad]).sort()).toEqual([['ajeno', 'rack', 5], ['venta', 'nivel', 3]]);
    expect(partesDe(d.partes, ids['i2']).map((p) => [p.inventory_class, p.origen, p.cantidad])).toEqual([[null, 'rack_mixto_sin_nivel', 4]]);
    expect(d.totales).toEqual([{ slot: 'count_1', vendible: 3, merma_conocida: 0, ajeno: 5, transito: 0, sin_tipo: 4 }]);
    ids['ajena'] = ajena;
  });

  it('⛔ NEGATIVA: lo contado en el anaquel ajeno NO entra al ajuste (8 contados, entran 3)', async () => {
    const d = await trx.transaction((sp) => leerLoContadoPorTipo(sp, ids['folio']));
    if (!d.medido) throw new Error(d.motivo);
    const s = separarLoContado(8, partesDe(d.partes, ids['i1']));
    expect(s).toMatchObject({ medido: true, vuelta: 'count_1', entra_al_cuadre: 3, fuera_del_ajuste: { ajeno: 5, transito: 0 } });
    // Lo que no se sabe de dónde vino entra entero (lado seguro): nunca sale del ajuste sin evidencia.
    expect(separarLoContado(4, partesDe(d.partes, ids['i2']))).toMatchObject({ medido: true, entra_al_cuadre: 4, sin_tipo: 4 });
  });

  it('CONTROL: el MISMO conteo, con TA02 de venta, entra entero (8)', async () => {
    await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'venta', racks: ['TA02'] });
    const d = await trx.transaction((sp) => leerLoContadoPorTipo(sp, ids['folio']));
    if (!d.medido) throw new Error(d.motivo);
    expect(separarLoContado(8, partesDe(d.partes, ids['i1']))).toMatchObject({ medido: true, entra_al_cuadre: 8, fuera_del_ajuste: { ajeno: 0 } });
    await svc.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA02'] });
  });

  it('el tipo cambiado DESPUÉS del corte se avisa (el capitán lo revisa antes de firmar)', async () => {
    await trx('commercial.inventory_counts').where({ id: ids['folio'] }).update({ started_at: trx.raw(`now() - interval '1 hour'`) });
    const d = await trx.transaction((sp) => leerLoContadoPorTipo(sp, ids['folio']));
    if (!d.medido) throw new Error(d.motivo);
    expect(d.cambiados_despues_del_corte.map((c) => c.code).sort()).toEqual(expect.arrayContaining(['TA012', 'TA021', 'TA022']));
    expect(d.cambiados_despues_del_corte.map((c) => c.code)).not.toContain('TA011');
  });

  it('⛔ SIN la migración: medido false, la lista publica null (no «venta») y guardar da 409, nunca 500', async () => {
    await trx.transaction(async (sp) => {
      await migracion().down(sp);
      const t = await leerTiposDelAlmacen(sp, ids['folio']);
      expect(t).toMatchObject({ medido: false, motivo: expect.stringMatching(/20261202072156/) });
      const d = await leerLoContadoPorTipo(sp, ids['folio']);
      expect(d.medido).toBe(false);
      const svcSin = new WarehouseLocationsService(
        { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => sp.transaction((x) => fn(x)) } as never,
        { requireTenantId: () => M, get: () => ({ tenantId: M, userId: USER }) } as never,
        { warehouseIds: async () => null, current: async () => ({}), canWrite: () => true } as never,
      );
      const l = await svcSin.list(ids['w']);
      expect(l.ubicaciones.find((u) => u.code === 'TA011')?.inventory_class).toBeNull();
      await expect(svcSin.setInventoryClass({ warehouse_id: ids['w'], inventory_class: 'ajeno', racks: ['TA01'] }))
        .rejects.toMatchObject({ status: 409, response: { code: 'TIPO_DE_UBICACION_SIN_MIGRACION' } });
      await sp.rollback(new Error('fin del caso sin migración')).catch(() => undefined);
    }).catch((e: Error) => {
      if (!/fin del caso sin migración/.test(e.message)) throw e;
    });
    // Al revertir el savepoint la columna vuelve.
    expect(await trx.schema.withSchema('commercial').hasColumn('warehouse_bins', 'inventory_class')).toBe(true);
  });
});
