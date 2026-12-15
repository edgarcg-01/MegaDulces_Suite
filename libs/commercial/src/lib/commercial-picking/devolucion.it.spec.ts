/**
 * `[GP.16]` Prueba de INTEGRACIÓN de la devolución de un pedido cancelado a medio camino: el servicio real contra
 * Postgres real, con el cuerpo que manda la pantalla (`almacen-devolucion.service.ts`), como el rol de la app
 * (`app_runtime`, con RLS) y no como superusuario (ley 8). Incluye las guardas que la devolución le pone a la carga
 * (GP.15) y lo que la BASE garantiza aunque el servicio se equivoque (ley 16: cada regla, rota una vez a propósito).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin
 * la variable se salta y lo DICE. TODO dentro de una transacción que se revierte: migraciones, almacén, olas,
 * checados y las cabeceras de Kepler (`kepler_ods.kdm1`, sucursal de prueba `97`) no quedan en la base.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { codigoDeBulto } from '@megadulces/contracts';
import { DevolucionService } from './devolucion.service';
import { EmbarqueCargaService } from './embarque-carga.service';
import { keplerOrderId } from './kepler-origen';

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
  gp16: MIG('20261214235859_gp16_devolucion_de_pedido_cancelado.js'),
};
async function migUp(rel: string, trx: Knex.Transaction): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(trx);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.16] NO MEDIDO: sin TP_IT_DB la prueba de integración de la devolución no corre.');

async function falla(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string | null> {
  try {
    await trx.transaction(async (sp) => { await fn(sp); });
    return null;
  } catch (e) {
    return (e as { code?: string; status?: number }).code ?? String((e as { status?: number }).status ?? 'sin-codigo');
  }
}
async function error(p: Promise<unknown>): Promise<{ status: number; mensaje: string } | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return { status: (e as { getStatus?: () => number }).getStatus?.() ?? -1, mensaje: String((e as Error).message) };
  }
}

suite('[GP.16] Devolución de pedido cancelado, servicio real contra Postgres real como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let dev: DevolucionService;
  let carga: EmbarqueCargaService;
  const ids: Record<string, string> = {};
  // P1: cancelado, surtido, checado (1 caja cerrada), carreta C08, en posición E05, subido a la unidad.
  const P1 = { suc: '97', serie: 1, folio: '0099201' };
  // P2: cancelado, la ola sigue en surtido con algo levantado.
  const P2 = { suc: '97', serie: 1, folio: '0099202' };
  // P3: VIVO (SURTIDO) y checado: no se regresa.
  const P3 = { suc: '97', serie: 1, folio: '0099203' };
  // P4: cancelado, checado (1 caja) y con todo arriba de OTRA unidad: la guarda de «Terminar carga».
  const P4 = { suc: '97', serie: 1, folio: '0099204' };
  const code = (k: { serie: number; folio: string }) => `UD40${String(k.serie).padStart(2, '0')}-${k.folio}`;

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
    await migUp(MIGS.gp16, trx);
    // Idempotente: correrla dos veces no truena ni duplica.
    await migUp(MIGS.gp16, trx);

    const users = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1`, [M])).rows as Array<{ id: string }>;
    if (!users.length) throw new Error('NO MEDIDO: la base local necesita un usuario del tenant.');
    ids['yo'] = users[0].id;

    // Kepler: P1 y P2 cancelados (c43 = C, c11 se queda como estaba), P3 vivo en SURTIDO.
    for (const [k, c11, c43] of [[P1, 'SURTIDO', 'C'], [P2, 'AUTORIZADO', 'C'], [P3, 'SURTIDO', 'N'], [P4, 'SURTIDO', 'C']] as const) {
      await trx('kepler_ods.kdm1').insert({ sucursal: k.suc, c1: k.suc, c2: 'U', c3: 'D', c4: 40, c5: k.serie, c6: k.folio, c9: trx.fn.now(), c11, c43, c32: 'GPIT destino' });
    }

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: '97', name: 'GPIT sucursal', kepler_code: '97' }).returning('id');
    ids['w'] = w.id;
    const [v1, v2] = await trx('logistics.vehicles').insert([
      { tenant_id: M, plate: 'GPIT016', economic_number: '916', estibas: 4, status: 'disponible' },
      { tenant_id: M, plate: 'GPIT017', economic_number: '917', estibas: 2, status: 'disponible' },
    ]).returning('id');
    ids['v1'] = v1.id;
    ids['v2'] = v2.id;
    const prod = async () => (await trx.raw('SELECT gen_random_uuid() AS u')).rows[0].u as string;
    ids['prodA'] = await prod();
    ids['prodB'] = await prod();

    // Ola surtida de P1 (un pedido) con su reparto; ola en surtido de P2 con algo levantado; ola surtida de P3.
    const ola = async (codeW: string, status: string, k: typeof P1, lineas: Array<{ p: string; pedido: number; levantado: number | null; asignado: number | null; lugar: string }>) => {
      const [wave] = await trx('commercial.picking_waves').insert({ tenant_id: M, code: codeW, warehouse_id: ids['w'], status, finished_at: status === 'surtida' ? trx.fn.now() : null }).returning('id');
      const orderId = keplerOrderId({ sucursal: k.suc, serie: k.serie, folio: k.folio });
      await trx('commercial.wave_orders').insert({ tenant_id: M, wave_id: wave.id, order_id: orderId, source: 'kepler', kepler_sucursal: k.suc, kepler_serie: k.serie, kepler_folio: k.folio, destino_nombre: 'GPIT destino' });
      for (const l of lineas) {
        await trx('commercial.wave_order_lines').insert({ tenant_id: M, wave_id: wave.id, order_id: orderId, order_code: code(k), product_id: l.p, qty_requested: l.pedido, qty_unit: 'PZA' });
        await trx('commercial.wave_lines').insert({ tenant_id: M, wave_id: wave.id, product_id: l.p, qty_requested: l.pedido, qty_unit: 'PZA', qty_picked: l.levantado, bin_code: l.lugar });
        if (l.asignado != null) await trx('commercial.wave_allocations').insert({ tenant_id: M, wave_id: wave.id, order_id: orderId, product_id: l.p, qty_requested: l.pedido, qty_allocated: l.asignado, rule_applied: 'completo' });
      }
      return { wave: wave.id as string, order: orderId };
    };
    const o1 = await ola('GPIT-16-1', 'surtida', P1, [
      { p: ids['prodA'], pedido: 24, levantado: 24, asignado: 24, lugar: 'BA01' },
      { p: ids['prodB'], pedido: 10, levantado: 6, asignado: 6, lugar: 'BB02' },
    ]);
    const o2 = await ola('GPIT-16-2', 'en_surtido', P2, [{ p: ids['prodA'], pedido: 5, levantado: 2, asignado: null, lugar: 'BA01' }]);
    const o3 = await ola('GPIT-16-3', 'surtida', P3, [{ p: ids['prodA'], pedido: 24, levantado: 24, asignado: 24, lugar: 'BA01' }]);
    const o4 = await ola('GPIT-16-4', 'surtida', P4, [{ p: ids['prodA'], pedido: 24, levantado: 24, asignado: 24, lugar: 'BA01' }]);
    Object.assign(ids, { w1: o1.wave, o1: o1.order, o2: o2.order, w3: o3.wave, o3: o3.order, o4: o4.order });

    // Checado de P1 (24 de A en una caja cerrada; 6 de B en la caja P1 cerrada) y de P3 (1 caja).
    const checado = async (k: typeof P1, wave: string, order: string, lineas: Array<{ p: string; esperado: number; checado: number }>) => {
      const [c] = await trx('commercial.order_checks').insert({
        tenant_id: M, warehouse_id: ids['w'], wave_id: wave, order_id: order, order_code: code(k), kepler_sucursal: k.suc, kepler_serie: k.serie,
        kepler_folio: k.folio, destino_nombre: 'GPIT destino', status: 'checado', assigned_to: ids['yo'], finished_at: trx.fn.now(),
      }).returning('id');
      const ls: string[] = [];
      for (const l of lineas) {
        const [x] = await trx('commercial.order_check_lines').insert({ tenant_id: M, check_id: c.id, product_id: l.p, sku: l.p === ids['prodA'] ? 'GPA' : 'GPB', product_name: l.p === ids['prodA'] ? 'GPIT chicle' : 'GPIT paleta', qty_expected: l.esperado, qty_checked: l.checado }).returning('id');
        ls.push(x.id);
      }
      return { check: c.id as string, lines: ls };
    };
    const c1 = await checado(P1, o1.wave, o1.order, [{ p: ids['prodA'], esperado: 24, checado: 24 }, { p: ids['prodB'], esperado: 6, checado: 6 }]);
    const c3 = await checado(P3, o3.wave, o3.order, [{ p: ids['prodA'], esperado: 24, checado: 24 }]);
    const c4 = await checado(P4, o4.wave, o4.order, [{ p: ids['prodA'], esperado: 24, checado: 24 }]);
    Object.assign(ids, { c1: c1.check, c3: c3.check, c4: c4.check });
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c4.check, line_id: c4.lines[0], code: 'X', unidad: 'CJA', factor: 24, qty_units: 1, qty_base: 24, kind: 'mayor' });
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c1.check, line_id: c1.lines[0], code: 'X', unidad: 'CJA', factor: 24, qty_units: 1, qty_base: 24, kind: 'mayor' });
    const [pk] = await trx('commercial.check_packages').insert({ tenant_id: M, check_id: c1.check, numero: 1, status: 'cerrada', closed_at: trx.fn.now() }).returning('id');
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c1.check, line_id: c1.lines[1], package_id: pk.id, code: 'Y', unidad: 'PZA', factor: 1, qty_units: 6, qty_base: 6, kind: 'menor' });
    await trx('commercial.check_scans').insert({ tenant_id: M, check_id: c3.check, line_id: c3.lines[0], code: 'X', unidad: 'CJA', factor: 24, qty_units: 1, qty_base: 24, kind: 'mayor' });

    // La carreta C08 trae P1 (GP.11.2).
    const [cart] = await trx('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: ids['w'], code: 'C08', familia: 'carreta', tipo: 'carreta', estado: 'activa' }).returning('id');
    ids['C08'] = cart.id;
    await trx('commercial.cart_occupations').insert({
      tenant_id: M, warehouse_id: ids['w'], bin_id: cart.id, source: 'kepler', order_id: o1.order, kepler_sucursal: P1.suc, kepler_serie: P1.serie, kepler_folio: P1.folio,
      wave_id: o1.wave, occupied_by: ids['yo'], occupied_by_name: 'GPIT Surtidor', created_by: ids['yo'], updated_by: ids['yo'],
    });

    await trx.raw('SET LOCAL ROLE app_runtime');
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: ids['yo'] }) };
    const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined };
    dev = new DevolucionService(tk as never, tenantCtx as never, scope as never);
    carga = new EmbarqueCargaService(tk as never, tenantCtx as never, scope as never, { almacenes: async () => [] } as never);
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const bulto = (k: typeof P1, tipo: 'C' | 'P', n: number) => codigoDeBulto(code(k), tipo, n);

  /** Asigna por la base, como quedaría un pedido que se canceló en Kepler DESPUÉS de asignarlo a la unidad. */
  const asignarPorBase = (load: string, check: string, order: string, k: typeof P1) => trx('commercial.vehicle_load_orders').insert({
    tenant_id: M, load_id: load, check_id: check, order_id: order, order_code: code(k),
    assigned_by: ids['yo'], assigned_by_name: 'GPIT', created_by: ids['yo'], updated_by: ids['yo'],
  });

  it('preparación: P1 con su caja cerrada en E05 y la caja P arriba de la unidad (1 de 2)', async () => {
    await carga.altaPosiciones({ warehouse_id: ids['w'], desde: 5, hasta: 5 });
    expect((await carga.acomodar({ warehouse_id: ids['w'], posicion: 'E05', codigo: bulto(P1, 'C', 1) })).resultado).toBe('acomodado');
    const l = await carga.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v1'] });
    ids['L'] = l.id;
    await asignarPorBase(l.id, ids['c1'], ids['o1'], P1);
    const r = await carga.escanear(l.id, { codigo: bulto(P1, 'P', 1), estiba: 1 });
    expect(r.resultado).toBe('cargado');
    expect(r.pedido_completo).toBeNull();
  });

  it('⭐ GUARDA (GP.15): la carga no se termina con un pedido cancelado en Kepler, aunque tenga todo arriba', async () => {
    const l2 = await carga.abrirCarga({ warehouse_id: ids['w'], vehicle_id: ids['v2'] });
    ids['L2'] = l2.id;
    await asignarPorBase(l2.id, ids['c4'], ids['o4'], P4);
    const r = await carga.escanear(l2.id, { codigo: bulto(P4, 'C', 1), estiba: 1 });
    expect(r).toMatchObject({ resultado: 'cargado', pedido_completo: code(P4) });
    expect(r.carga.puede_terminar).toBe(true);
    const e = await error(carga.terminar(l2.id));
    expect(e?.status).toBe(409);
    expect(e?.mensaje).toContain(`${code(P4)} está cancelado en Kepler`);
    const { rows } = await trx.raw(`SELECT status FROM commercial.vehicle_loads WHERE id = ?`, [l2.id]);
    expect(rows[0].status).toBe('abierta');
  });

  it('«Por regresar»: P1 con todo su piso; P2 bloqueado por la ola en surtido; P4 en su unidad; P3 (vivo) no sale', async () => {
    const r = await dev.porRegresar(ids['w']);
    expect(r.dias).toBe(14);
    const codes = r.pendientes.map((p) => p.order_code);
    expect(codes).toContain(code(P1));
    expect(codes).toContain(code(P2));
    expect(codes).toContain(code(P4));
    expect(codes).not.toContain(code(P3));
    const p1 = r.pendientes.find((p) => p.order_code === code(P1))!;
    expect(p1.bloqueo).toBeNull();
    expect(p1.en_piso).toMatchObject({
      ola: { code: 'GPIT-16-1', status: 'surtida' }, carretas: ['C08'], checado: { status: 'checado', bultos: 2 },
      posiciones: ['E05'], unidad: { load_id: ids['L'], etiqueta: '916 · GPIT016', arriba: 1 },
    });
    const p2 = r.pendientes.find((p) => p.order_code === code(P2))!;
    expect(p2.bloqueo).toBe('ola_en_surtido');
    expect(r.abiertas).toEqual([]);
  });

  it('NEGATIVA: no se abre la de un pedido vivo, ni la de uno con la ola en surtido; un id raro es 400', async () => {
    expect((await error(dev.abrir({ warehouse_id: ids['w'], order_id: ids['o3'] })))?.status).toBe(409);
    const e2 = await error(dev.abrir({ warehouse_id: ids['w'], order_id: ids['o2'] }));
    expect(e2?.status).toBe(409);
    expect(e2?.mensaje).toContain('Fila de surtido');
    expect((await error(dev.abrir({ warehouse_id: ids['w'], order_id: 'x' })))?.status).toBe(400);
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.order_returns`);
    expect(rows[0].n).toBe(0);
  });

  it('⭐ abrir: los renglones salen de lo checado (Kepler los borró); abrir otra vez da la MISMA (ley 6)', async () => {
    const d = await dev.abrir({ warehouse_id: ids['w'], order_id: ids['o1'] });
    ids['R'] = d.id;
    expect(d).toMatchObject({ status: 'abierta', order_code: code(P1), puede_cerrar: false });
    expect(d.renglones.map((r) => [r.sku, r.cantidad, r.lugar, r.origen, r.resultado])).toEqual([
      ['GPA', 24, 'BA01', 'checado', null],
      ['GPB', 6, 'BB02', 'checado', null],
    ]);
    expect(d.etiquetas.map((e) => [e.etiqueta, e.posicion])).toEqual([['1/2', 'E05'], ['2/2 · P1', null]]);
    const otra = await dev.abrir({ warehouse_id: ids['w'], order_id: ids['o1'] });
    expect(otra.id).toBe(d.id);
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.order_returns WHERE order_id = ?`, [ids['o1']]);
    expect(rows[0].n).toBe(1);
    // Ya no está «por regresar»: está «en devolución».
    const r = await dev.porRegresar(ids['w']);
    expect(r.pendientes.map((p) => p.order_code)).not.toContain(code(P1));
    expect(r.abiertas.map((a) => [a.order_code, a.renglones, a.resueltos])).toEqual([[code(P1), 2, 0]]);
  });

  it('⭐ las colas la sueltan: no se acomoda, no se ofrece para cargar', async () => {
    const a = await carga.acomodar({ warehouse_id: ids['w'], posicion: 'E05', codigo: bulto(P1, 'P', 1) });
    expect(a.resultado).toBe('no_encontrado');
    const s = await carga.pedidosSinUnidad(ids['L']);
    expect(s.pedidos.map((p) => p.order_code)).not.toContain(code(P1));
  });

  it('NEGATIVA ⭐: no cierra con renglones pendientes ni etiquetas puestas, y dice qué falta', async () => {
    const e = await error(dev.cerrar(ids['R']));
    expect(e?.status).toBe(409);
    expect(e?.mensaje).toContain('Faltan regresar 2 productos');
    expect(e?.mensaje).toContain('etiquetas');
  });

  it('resolver, deshacer y «todo regresado»; un faltante sin nota es 400', async () => {
    const d0 = await dev.detalle(ids['R']);
    const [a, b] = d0.renglones;
    expect((await error(dev.resolver(ids['R'], b.id, { resultado: 'faltante', nota: '' })))?.status).toBe(400);
    let d = await dev.resolver(ids['R'], a.id, { resultado: 'regresado' });
    expect(d.renglones[0]).toMatchObject({ resultado: 'regresado', resuelto_por: expect.any(String) });
    d = await dev.resolver(ids['R'], a.id, { resultado: 'regresado' }); // otra vez: igual
    d = await dev.deshacer(ids['R'], a.id);
    expect(d.renglones[0].resultado).toBeNull();
    d = await dev.todoRegresado(ids['R']);
    expect(d.renglones.map((r) => r.resultado)).toEqual(['regresado', 'regresado']);
    expect(d.faltan).toEqual(['Falta retirar las 2 etiquetas de los bultos.']);
  });

  it('⭐ cerrar: libera la carreta y la posición, baja el bulto de la unidad y lo quita de la carga, en UNA transacción', async () => {
    const e = await dev.retirarEtiquetas(ids['R']);
    expect(e.puede_cerrar).toBe(true);
    const r = await dev.cerrar(ids['R']);
    expect(r).toMatchObject({ carretas_liberadas: ['C08'], posiciones_liberadas: 1, bajado_de: '916 · GPIT016' });
    expect(r.devolucion).toMatchObject({ status: 'cerrada', puede_cerrar: false, faltan: [] });
    const db = await trx.raw(`
      SELECT (SELECT release_reason FROM commercial.cart_occupations WHERE bin_id = ?) AS carreta,
             (SELECT string_agg(coalesce(moved_reason, 'viva'), ',') FROM commercial.staging_placements WHERE check_id = ?) AS posicion,
             (SELECT count(*)::int FROM commercial.vehicle_load_scans WHERE check_id = ? AND undone_at IS NULL) AS arriba,
             (SELECT count(*)::int FROM commercial.vehicle_load_orders WHERE check_id = ? AND removed_at IS NULL) AS en_carga`,
    [ids['C08'], ids['c1'], ids['c1'], ids['c1']]);
    expect(db.rows[0]).toEqual({ carreta: 'devuelto', posicion: 'devuelto', arriba: 0, en_carga: 0 });
    // Cerrarla otra vez no hace nada; la carga ya se puede terminar con lo que queda (P3).
    expect((await dev.cerrar(ids['R'])).carretas_liberadas).toEqual([]);
    const r2 = await dev.porRegresar(ids['w']);
    expect(r2.cerradas_hoy.map((c) => c.order_code)).toEqual([code(P1)]);
  });

  it('⭐ GUARDA (GP.15): un pedido cancelado (P1, ya fuera de la unidad) no se vuelve a asignar; uno vivo (P3), sí', async () => {
    const e = await error(carga.asignar(ids['L'], { check_id: ids['c1'] }));
    expect(e?.status).toBe(409);
    expect(e?.mensaje).toContain('cancelado en Kepler');
    const ok = await carga.asignar(ids['L'], { check_id: ids['c3'] });
    expect(ok.pedidos.map((p) => p.order_code)).toEqual([code(P3)]);
  });

  it('NEGATIVA (base): cerrada no se edita (ni sus renglones); la app no borra; una por pedido; faltante sin nota no entra', async () => {
    expect(await falla(trx, (sp) => sp('commercial.order_returns').where({ id: ids['R'] }).update({ destino_nombre: 'x' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_return_lines').where({ return_id: ids['R'] }).update({ note: 'x' }))).toBe('23514');
    expect(await falla(trx, (sp) => sp('commercial.order_returns').where({ id: ids['R'] }).del())).toBe('42501');
    const base = {
      tenant_id: M, warehouse_id: ids['w'], order_id: ids['o1'], order_code: code(P1), kepler_sucursal: P1.suc, kepler_serie: P1.serie,
      kepler_folio: P1.folio, opened_by: ids['yo'], opened_by_name: 'x', created_by: ids['yo'], updated_by: ids['yo'],
    };
    expect(await falla(trx, (sp) => sp('commercial.order_returns').insert(base))).toBe('23505');
    // El order_id tiene que salir de la llave de Kepler.
    expect(await falla(trx, (sp) => sp('commercial.order_returns').insert({ ...base, order_id: ids['o3'] }))).toBe('23514');
    // Cerrada sin firma no entra.
    expect(await falla(trx, (sp) => sp('commercial.order_returns').insert({ ...base, order_id: ids['o2'], kepler_folio: P2.folio, status: 'cerrada' }))).toBe('23514');
  });

  it('NEGATIVA (RLS): con otro tenant no se ve ninguna devolución', async () => {
    const n = await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO_TENANT]);
      const { rows } = await sp.raw(`SELECT (SELECT count(*) FROM commercial.order_returns)::int + (SELECT count(*) FROM commercial.order_return_lines)::int AS n`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      return rows[0].n;
    });
    expect(n).toBe(0);
  });
});
