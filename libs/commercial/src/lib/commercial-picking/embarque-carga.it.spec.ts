/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` Prueba de INTEGRACIÓN de la carga por escaneo: el servicio real contra Postgres
 * real, con el cuerpo que manda la pantalla (`almacen-embarque.service.ts`), como el rol de la app (`app_runtime`,
 * con RLS) y no como superusuario (ley 8), y lo que la BASE garantiza aunque el servicio se equivoque (ley 16:
 * cada regla, rota una vez a propósito).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin
 * la variable se salta y lo DICE. TODO dentro de una transacción que se revierte: las migraciones, el almacén, las
 * unidades y los pedidos son de prueba y no quedan en la base.
 *
 * ⚠️ Atajo declarado: si la base local no trae `logistics.vehicles.economic_number`/`kepler_code` (migraciones de
 * flotilla de sep-2026 que piden vistas del ODS), se agregan como columnas sueltas dentro de la transacción.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { codigoDeBulto, type ParadaDePedido } from '@megadulces/contracts';
import { EmbarqueCargaService } from './embarque-carga.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '00000000-0000-0000-0000-0000000e0e0e';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MIGS = {
  ub1: MIG('20261008012049_ub1_ubicaciones_catalogo.js'),
  ub2: MIG('20261008040747_ub2_ubicaciones_captura_masiva.js'),
  ub3: MIG('20261010030108_ub3_ubicaciones_asignaciones.js'),
  gp111: MIG('20261120112959_gp11_1_carretas_en_catalogo.js'),
  gp112: MIG('20261120113241_gp11_2_ocupacion_de_carretas.js'),
  waves: MIG('20260917140000_picking_waves.js'),
  gp4: MIG('20261008143820_gp4_checado.js'),
  gp14: MIG('20261214155907_gp14_posiciones_de_embarque.js'),
  gp151: MIG('20261214155908_gp15_1_estibas_de_la_unidad.js'),
  gp15: MIG('20261214155909_gp15_carga_de_la_unidad.js'),
};
async function migUp(rel: string, trx: Knex.Transaction): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(trx);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.15] NO MEDIDO: sin TP_IT_DB la prueba de integración de la carga por escaneo no corre.');

/** El código SQLSTATE de lo que falló dentro de un SAVEPOINT; `null` si NO falló. */
async function falla(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string | null> {
  try {
    await trx.transaction(async (sp) => { await fn(sp); });
    return null;
  } catch (e) {
    return (e as { code?: string; status?: number }).code ?? String((e as { status?: number }).status ?? 'sin-codigo');
  }
}
/** El status HTTP de una excepción de Nest; `null` si no falló. */
async function status(p: Promise<unknown>): Promise<number | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { getStatus?: () => number }).getStatus?.() ?? -1;
  }
}

suite('[GP.15] Carga por escaneo, servicio real contra Postgres real como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: EmbarqueCargaService;
  const ids: Record<string, string> = {};
  const P1 = 'UD4001-0099101';
  const P2 = 'UD4001-0099102';
  const P3 = 'UD4001-0099103';
  const paradasPedidas: string[][] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const existe = async (obj: string) => !!(await trx.raw('SELECT to_regclass(?) AS r', [obj])).rows[0].r;
    if (!(await trx.schema.withSchema('commercial').hasColumn('warehouse_bins', 'familia'))) await migUp(MIGS.ub1, trx);
    if (!(await existe('commercial.location_capture_batches'))) await migUp(MIGS.ub2, trx);
    if (!(await existe('commercial.bin_assignments'))) await migUp(MIGS.ub3, trx);
    await migUp(MIGS.gp111, trx);
    await migUp(MIGS.gp112, trx);
    if (!(await existe('commercial.picking_waves'))) await migUp(MIGS.waves, trx);
    if (!(await existe('commercial.order_checks'))) await migUp(MIGS.gp4, trx);
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS economic_number varchar(30)`);
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS kepler_code varchar(20)`);
    await migUp(MIGS.gp14, trx);
    await migUp(MIGS.gp151, trx);
    await migUp(MIGS.gp15, trx);
    // Idempotentes: correrlas dos veces no truena ni duplica.
    await migUp(MIGS.gp14, trx);
    await migUp(MIGS.gp151, trx);
    await migUp(MIGS.gp15, trx);

    const users = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [M])).rows as Array<{ id: string }>;
    if (!users.length) throw new Error('NO MEDIDO: la base local necesita un usuario del tenant.');
    ids['yo'] = users[0].id;

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: '97', name: 'GPIT sucursal', kepler_code: '97' }).returning('id');
    ids['w'] = w.id;
    const [v1, v2] = await trx('logistics.vehicles')
      .insert([
        { tenant_id: M, plate: 'GPIT001', economic_number: '901', kepler_code: '00901', estibas: 4, status: 'disponible' },
        { tenant_id: M, plate: 'GPIT002', economic_number: '902', status: 'disponible' },
      ])
      .returning('id');
    ids['v1'] = v1.id;
    ids['v2'] = v2.id;
    const [wave] = await trx('commercial.picking_waves').insert({ tenant_id: M, code: 'GPIT-W1', warehouse_id: ids['w'], status: 'surtida' }).returning('id');
    const checado = async (code: string, st: 'checado' | 'en_checado') => {
      const orderId = (await trx.raw('SELECT gen_random_uuid() AS u')).rows[0].u as string;
      const [c] = await trx('commercial.order_checks')
        .insert({
          tenant_id: M, warehouse_id: ids['w'], wave_id: wave.id, order_id: orderId, order_code: code, kepler_sucursal: '97', kepler_serie: 1,
          kepler_folio: code.slice(-7), destino_nombre: 'GPIT destino', status: st, assigned_to: ids['yo'],
          finished_at: st === 'checado' ? trx.fn.now() : null,
        })
        .returning('id');
      const [l] = await trx('commercial.order_check_lines')
        .insert({ tenant_id: M, check_id: c.id, product_id: orderId, sku: 'GPIT1', product_name: 'GPIT producto', qty_expected: 48 })
        .returning('id');
      return { check: c.id as string, order: orderId, line: l.id as string };
    };
    const c1 = await checado(P1, 'checado');
    const c2 = await checado(P2, 'checado');
    const c3 = await checado(P3, 'en_checado');
    Object.assign(ids, { c1: c1.check, o1: c1.order, c2: c2.check, c3: c3.check });
    // P1: 2 cajas cerradas (un escaneo de 2) + la caja P1 cerrada con paquetería → 3 bultos: 1/3, 2/3, 3/3 · P1.
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c1.check, line_id: c1.line, code: 'X', unidad: 'CJA', factor: 24, qty_units: 2, qty_base: 48, kind: 'mayor' });
    const [pk] = await trx('commercial.check_packages').insert({ tenant_id: M, check_id: c1.check, numero: 1, status: 'cerrada', closed_at: trx.fn.now() }).returning('id');
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c1.check, line_id: c1.line, package_id: pk.id, code: 'Y', unidad: 'PZA', factor: 1, qty_units: 5, qty_base: 5, kind: 'menor' });
    // P2: 1 caja cerrada → 1 bulto.
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c2.check, line_id: c2.line, code: 'X', unidad: 'CJA', factor: 24, qty_units: 1, qty_base: 24, kind: 'mayor' });
    // La carreta C07 trae P1 (GP.11.2).
    const [cart] = await trx('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: ids['w'], code: 'C07', familia: 'carreta', tipo: 'carreta', estado: 'activa' }).returning('id');
    ids['C07'] = cart.id;
    await trx('commercial.cart_occupations').insert({
      tenant_id: M, warehouse_id: ids['w'], bin_id: cart.id, source: 'suite', order_id: c1.order,
      occupied_by: ids['yo'], occupied_by_name: 'GPIT Surtidor', created_by: ids['yo'], updated_by: ids['yo'],
    });

    // De aquí en adelante, como la app: RLS vigente (FORCE) y sin privilegios de superusuario.
    await trx.raw('SET LOCAL ROLE app_runtime');

    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['yo'] }) };
    const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined };
    const consola = { almacenes: async () => [] };
    const paradas = {
      paradasDePedidos: async (codes: string[]): Promise<ParadaDePedido[]> => {
        paradasPedidas.push(codes);
        return codes.map((c) => ({ order_code: c, sucursal: '97', unidad: c === P2 ? '901' : null, parada: c === P1 ? 2 : null, ruta: 'R1', fuente: 'kepler_pedido' as const }));
      },
    };
    svc = new EmbarqueCargaService(tk as never, tenantCtx as never, scope as never, consola as never, paradas);
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const codigo = (orderCode: string, tipo: 'C' | 'P', n: number) => codigoDeBulto(orderCode, tipo, n);

  // ── GP.14 · posiciones ────────────────────────────────────────────────────────────────────

  it('[GP.14.1] alta por rango E01–E03; repetirla no duplica', async () => {
    expect(await svc.altaPosiciones({ warehouse_id: ids['w'], desde: 1, hasta: 3 })).toEqual({ creadas: ['E01', 'E02', 'E03'], ya_existian: [] });
    expect(await svc.altaPosiciones({ warehouse_id: ids['w'], desde: 2, hasta: 4 })).toEqual({ creadas: ['E04'], ya_existian: ['E02', 'E03'] });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.warehouse_bins WHERE warehouse_id = ? AND familia = 'espera'`, [ids['w']]);
    expect(rows[0].n).toBe(4);
  });

  it('[GP.14.2] ⭐ acomodar: posición + bulto; otra vez = ya estaba; a otra posición = se mueve (una fila viva por bulto)', async () => {
    const a = await svc.acomodar({ warehouse_id: ids['w'], posicion: 'E01', codigo: codigo(P1, 'C', 1) });
    expect(a.resultado).toBe('acomodado');
    expect(a.posicion).toMatchObject({ code: 'E01', bultos: 1, pedidos: [P1] });
    expect((await svc.acomodar({ warehouse_id: ids['w'], posicion: 'e1', codigo: codigo(P1, 'C', 1) })).resultado).toBe('ya_estaba');
    expect((await svc.acomodar({ warehouse_id: ids['w'], posicion: 'E02', codigo: codigo(P1, 'C', 1) })).resultado).toBe('movido');
    // D16: varios pedidos por posición.
    expect((await svc.acomodar({ warehouse_id: ids['w'], posicion: 'E02', codigo: codigo(P2, 'C', 1) })).posicion).toMatchObject({ bultos: 2, pedidos: [P1, P2] });
    const { rows } = await trx.raw(`SELECT moved_reason FROM commercial.staging_placements WHERE check_id = ? AND bulto_tipo = 'C' AND bulto_numero = 1 ORDER BY placed_at, moved_at NULLS LAST`, [ids['c1']]);
    expect(rows.map((r: { moved_reason: string | null }) => r.moved_reason)).toEqual(['movido', null]);
    expect((await svc.acomodar({ warehouse_id: ids['w'], posicion: 'E02', codigo: codigo(P3, 'C', 1) })).resultado).toBe('sin_checar');
  });

  // ── GP.15 · la carga ──────────────────────────────────────────────────────────────────────

  it('[GP.15.1] las unidades dicen sus estibas; la que no tiene, null (nunca 0)', async () => {
    const r = await svc.unidades(ids['w']);
    const u1 = r.unidades.find((u) => u.id === ids['v1']);
    const u2 = r.unidades.find((u) => u.id === ids['v2']);
    expect(u1).toMatchObject({ etiqueta: '901 · GPIT001', estibas: 4, carga_abierta: null });
    expect(u2?.estibas).toBeNull();
  });

  it('abrir la carga dos veces da la misma (dos toques no abren dos)', async () => {
    const a = await svc.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v1'] });
    const b = await svc.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v1'] });
    expect(a.id).toBe(b.id);
    expect(a.status).toBe('abierta');
    ids['L1'] = a.id;
  });

  it('[GP.15.2] NEGATIVA (D19): un bulto de un pedido sin unidad no sube', async () => {
    const r = await svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 1), estiba: 1 });
    expect(r.resultado).toBe('sin_unidad');
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.vehicle_load_scans`);
    expect(rows[0].n).toBe(0);
  });

  it('[GP.15.2] asignar; repetirlo no duplica; lo no checado no se asigna', async () => {
    const c = await svc.asignar(ids['L1'], { check_id: ids['c1'] });
    expect(c.pedidos.map((p) => p.order_code)).toEqual([P1]);
    expect(c.pedidos[0]).toMatchObject({ total: 3, cargados: 0, parada: 2, parada_fuente: 'medido' });
    expect(c.pedidos[0].bultos.map((b) => [b.etiqueta, b.posicion])).toEqual([['1/3', 'E02'], ['2/3', null], ['3/3 · P1', null]]);
    await svc.asignar(ids['L1'], { check_id: ids['c1'] });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.vehicle_load_orders WHERE check_id = ?`, [ids['c1']]);
    expect(rows[0].n).toBe(1);
    expect(await status(svc.asignar(ids['L1'], { check_id: ids['c3'] }))).toBe(409);
  });

  it('[GP.ST.6] ⭐ NEGATIVA: el bulto de un pedido asignado a OTRA unidad se avisa y no se cuenta', async () => {
    const l2 = await svc.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v2'] });
    ids['L2'] = l2.id;
    await svc.asignar(ids['L2'], { check_id: ids['c2'] });
    expect(await status(svc.asignar(ids['L1'], { check_id: ids['c2'] }))).toBe(409);
    const r = await svc.escanear(ids['L1'], { codigo: codigo(P2, 'C', 1), estiba: 1 });
    expect(r.resultado).toBe('otra_unidad');
    expect(r.mensaje).toContain('902 · GPIT002');
    expect(r.carga.cargados).toBe(0);
  });

  it('[GP.15.3] ⭐ sube un bulto a su estiba; el mismo bulto otra vez NO cuenta doble; deja de esperar en su posición', async () => {
    const r = await svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 1), estiba: 2 });
    expect(r.resultado).toBe('cargado');
    expect(r.carga.cargados).toBe(1);
    const again = await svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 1), estiba: 3 });
    expect(again.resultado).toBe('ya_cargado');
    const { rows } = await trx.raw(`SELECT estiba FROM commercial.vehicle_load_scans WHERE check_id = ? AND undone_at IS NULL`, [ids['c1']]);
    expect(rows).toEqual([{ estiba: 2 }]);
    // (now() es la hora de la transacción: en esta prueba todas las filas comparten hora, así que se cuenta por motivo.)
    const pos = await trx.raw(
      `SELECT count(*) FILTER (WHERE moved_reason = 'cargado')::int AS cargado, count(*) FILTER (WHERE moved_at IS NULL)::int AS vivas
         FROM commercial.staging_placements WHERE check_id = ? AND bulto_numero = 1 AND bulto_tipo = 'C'`, [ids['c1']]);
    expect(pos.rows[0]).toEqual({ cargado: 1, vivas: 0 });
    expect(await status(svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 2), estiba: 9 }))).toBeNull();
    expect((await svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 2), estiba: 9 })).resultado).toBe('estiba_invalida');
  });

  it('[GP.ST.6] ⭐ NEGATIVA: «Terminar carga» con bultos pendientes no se deja y dice cuáles', async () => {
    const c = await svc.carga(ids['L1']);
    expect(c.puede_terminar).toBe(false);
    expect(c.faltan).toEqual([`${P1}: 2/3, 3/3 · P1`]);
    expect(await status(svc.terminar(ids['L1']))).toBe(409);
    expect(await status(svc.cargaCompleta(ids['L1']))).toBe(409);
  });

  it('[GP.15.3] ⭐ D22: al subir el último bulto del pedido, su carreta se libera sola', async () => {
    await svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 2), estiba: 2 });
    const r = await svc.escanear(ids['L1'], { codigo: codigo(P1, 'P', 1), estiba: 4 });
    expect(r).toMatchObject({ resultado: 'cargado', pedido_completo: P1, carretas_liberadas: ['C07'] });
    expect(r.carga.puede_terminar).toBe(true);
    const { rows } = await trx.raw(`SELECT release_reason FROM commercial.cart_occupations WHERE bin_id = ?`, [ids['C07']]);
    expect(rows).toEqual([{ release_reason: 'cargado' }]);
  });

  it('terminar; luego `cargaCompleta` entrega lo que necesita EMBARCADO (estibas, posiciones, bultos)', async () => {
    const t = await svc.terminar(ids['L1']);
    expect(t.status).toBe('terminada');
    const cc = await svc.cargaCompleta(ids['L1']);
    expect(cc.unidad).toMatchObject({ vehicle_id: ids['v1'], kepler_code: '00901' });
    expect(cc.pedidos).toEqual([expect.objectContaining({ order_code: P1, kepler_sucursal: '97', bultos: 3, estibas: [2, 4], posiciones: ['E02'] })]);
    expect(cc).toEqual(await svc.cargaCompleta(ids['L1']));
    expect(await status(svc.escanear(ids['L1'], { codigo: codigo(P1, 'C', 1), estiba: 1 }))).toBe(409);
  });

  it('[GP.15.1] sin estibas dadas de alta no se carga; dichas las estibas, sí. Deshacer lo baja', async () => {
    expect((await svc.escanear(ids['L2'], { codigo: codigo(P2, 'C', 1), estiba: 1 })).resultado).toBe('estiba_invalida');
    expect(await status(svc.definirEstibas(ids['v2'], { estibas: 0 }))).toBe(400);
    await svc.definirEstibas(ids['v2'], { estibas: 3 });
    const r = await svc.escanear(ids['L2'], { codigo: codigo(P2, 'C', 1), estiba: 3 });
    expect(r).toMatchObject({ resultado: 'cargado', pedido_completo: P2, carretas_liberadas: [] });
    expect(r.carga.pedidos[0].parada_fuente).toBe('medido');
    const scanId = r.carga.recientes[0].id;
    const d = await svc.deshacer(ids['L2'], scanId);
    expect(d.cargados).toBe(0);
    expect(d.pedidos[0].cargado_at).toBeNull();
    expect(await status(svc.quitar(ids['L2'], d.pedidos[0].load_order_id))).toBeNull();
  });

  it('[GP.15.2] sugerencia por la unidad de Kepler (con paradas): P2 sugerido a la unidad 902 sólo si su clave coincide', async () => {
    const r = await svc.pedidosSinUnidad(ids['L2']);
    expect(r.parada_fuente).toBe('medido');
    expect(r.pedidos.map((p) => p.order_code)).toEqual([P2]);
    expect(r.pedidos[0].sugerido).toBe(false); // la 902 no tiene kepler_code: no se adivina
  });

  // ── Lo que la base garantiza aunque el servicio se equivoque ──────────────────────────────

  it('NEGATIVA (base): un bulto vivo dos veces choca (23505); la estiba fuera de 1–60 y el código raro, 23514', async () => {
    const [o] = await trx('commercial.vehicle_load_orders').where({ check_id: ids['c1'] }).select('id', 'load_id');
    const fila = { tenant_id: M, load_id: o.load_id, load_order_id: o.id, check_id: ids['c1'], bulto_tipo: 'C', bulto_numero: 1, codigo: codigo(P1, 'C', 1), estiba: 1, scanned_by: ids['yo'], scanned_by_name: 'x' };
    expect(await falla(trx, (sp) => sp('commercial.vehicle_load_scans').insert(fila))).toBe('23505');
    expect(await falla(trx, (sp) => sp('commercial.vehicle_load_scans').insert({ ...fila, bulto_numero: 77, estiba: 61 }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.vehicle_load_scans').insert({ ...fila, bulto_numero: 78, codigo: 'ABC' }))).toBe('23514');
  });

  it('NEGATIVA (base): una posición sólo es E01–E99 sin partes; un bulto no espera en una carreta; dos cargas abiertas por unidad chocan', async () => {
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: ids['w'], code: 'X1', familia: 'espera', estado: 'activa' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: ids['w'], code: 'E50', familia: 'espera', estado: 'activa', zona: 'B' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.staging_placements').insert({
      tenant_id: M, warehouse_id: ids['w'], bin_id: ids['C07'], check_id: ids['c2'], order_code: P2, bulto_tipo: 'C', bulto_numero: 1,
      codigo: codigo(P2, 'C', 1), placed_by: ids['yo'], placed_by_name: 'x', created_by: ids['yo'], updated_by: ids['yo'],
    }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.vehicle_loads').insert({
      tenant_id: M, warehouse_id: ids['w'], vehicle_id: ids['v2'], vehicle_label: 'x', opened_by: ids['yo'], opened_by_name: 'x', created_by: ids['yo'], updated_by: ids['yo'],
    }))).toBe('23505');
  });

  it('NEGATIVA (base): la app no puede borrar la historia de la carga (sin DELETE)', async () => {
    expect(await falla(trx, (sp) => sp('commercial.vehicle_load_scans').where({ check_id: ids['c1'] }).del())).toBe('42501');
    expect(await falla(trx, (sp) => sp('commercial.staging_placements').where({ check_id: ids['c1'] }).del())).toBe('42501');
  });

  it('NEGATIVA (RLS): con otro tenant no se ve ninguna carga', async () => {
    const n = await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO_TENANT]);
      const { rows } = await sp.raw(`SELECT (SELECT count(*) FROM commercial.vehicle_loads)::int + (SELECT count(*) FROM commercial.vehicle_load_scans)::int + (SELECT count(*) FROM commercial.staging_placements)::int AS n`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      return rows[0].n;
    });
    expect(n).toBe(0);
    expect(paradasPedidas.length).toBeGreaterThan(0);
  });
});
