/**
 * `[GP.12.4]` `[GP.12.5]` `[GP.13]` `[GP.14]` `[GP.15]` `[GP.ST.11]` — **SIMULACIÓN por papeles, de punta a punta.**
 *
 * Diez escenarios encadenados, cada uno con los ojos de un papel: el surtidor, Facturación (Kepler), el checador, la
 * pasada a Kepler, quien acomoda en posiciones (embarque), quien carga la unidad y quien consulta un bulto. Corren los
 * SERVICIOS REALES (`PickingService`, `WarehouseCartsService`, `ChecadoService`, `EmbarqueCargaService`,
 * `BultoContenidoService`, las bandejas y los escritores de Kepler) contra Postgres real, como `app_runtime` (RLS), con
 * el cuerpo que manda cada pantalla.
 *
 * ── Dos bases, las dos LOCALES ─────────────────────────────────────────────────────────────────────────────
 *  · La Suite: `TP_IT_DB`, todo dentro de UNA transacción que se revierte (no queda nada).
 *  · «Kepler»: una base desechable `gp_sim_kepler` en el mismo servidor local con `md.kdm1`/`md.kdm2`, a la que los
 *    escritores entran por SU pool (como en prod, por `KEPLER_PUSH_URL_01`) con un rol que sólo tiene los GRANT de
 *    columna de `ops/prod/kepler-grants/gp120e_estatus_pedido.sql` para CHECADO y EMBARCADO. Se borra al terminar.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`). Sin la variable
 * se salta y lo DICE. Nunca toca un Kepler real.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:5432/<base local migrada> npx vitest run src/lib/commercial-picking/gp-embarque.simulacion.it.spec.ts
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { codigoDeBulto } from '@megadulces/contracts';

import { PickingService } from './picking.service';
import { PickingCapturaService } from './picking-captura.service';
import { ChecadoService } from './checado.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { EmbarqueCargaService } from './embarque-carga.service';
import { EmbarcadoKeplerService } from './embarcado-kepler.service';
import { BultoContenidoService } from './bulto-contenido.service';
import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';
import { KeplerPedidoEmbarcadoAdapter } from './kepler-pedido-embarcado.adapter';
import { WarehouseCartsService } from '../warehouse-locations/warehouse-carts.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '01';
const SERIE = 9;
const FA = '0990001';
const FB = '0990002';
const FC = '0990003';
const code = (f: string) => `UD40${String(SERIE).padStart(2, '0')}-${f}`;
const BD_KEPLER = 'gp_sim_kepler';
const ROL_KEPLER = 'gp_sim_push';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const MIGS = [
  '20261008012049_ub1_ubicaciones_catalogo.js', '20261008040747_ub2_ubicaciones_captura_masiva.js', '20261010030108_ub3_ubicaciones_asignaciones.js',
  '20261120112959_gp11_1_carretas_en_catalogo.js', '20261120113241_gp11_2_ocupacion_de_carretas.js',
  '20261209110108_gp_st2_motivo_del_renglon_surtido.js',
  '20261214155907_gp14_posiciones_de_embarque.js', '20261214155908_gp15_1_estibas_de_la_unidad.js', '20261214155909_gp15_carga_de_la_unidad.js',
  '20261028092626_pq20_interruptor_escritura_kepler.js',
  '20261214161838_gp12_4_checado_a_kepler.js', '20261214163941_gp12_5_embarcado_a_kepler.js',
];

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP] NO MEDIDO: sin TP_IT_DB la simulación por papeles no corre.');

/** El status HTTP de una excepción de Nest; `null` si no falló. */
async function status(p: Promise<unknown>): Promise<number | null> {
  try { await p; return null; } catch (e) { return (e as { getStatus?: () => number }).getStatus?.() ?? -1; }
}

/** La bandeja real, sin la pasada automática de después del commit: la pasada la corre el escenario, como el cron. */
class ChecadoKeplerSim extends ChecadoKeplerService {
  override pasada() { return Promise.resolve({ candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] }); }
  pasadaReal(tenantId: string) { return super.pasada(tenantId); }
}
class EmbarcadoKeplerSim extends EmbarcadoKeplerService {
  override pasada() { return Promise.resolve({ candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] }); }
  pasadaReal(tenantId: string) { return super.pasada(tenantId); }
}

suite('[GP] SIMULACIÓN por papeles: surtir → checar → Kepler → acomodar → cargar → Kepler → ver un bulto', () => {
  let knex: Knex;
  let admin: Knex;
  let kepler: Knex;
  let trx: Knex.Transaction;
  const u: Record<'surtidor' | 'checador' | 'cargador', string> = { surtidor: '', checador: '', cargador: '' };
  let wh = '';
  let sku: [string, string] = ['', ''];
  let urlKepler = '';
  const ids: Record<string, string> = {};
  const urlAntes = process.env['KEPLER_PUSH_URL_01'];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  /** Alcance de un puesto con todas las sucursales (las reglas de alcance tienen sus propias pruebas). */
  const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined, warehouseIds: async () => null, canWrite: () => true };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  /** Los escritores abren su propio pool a «Kepler»: se cierran antes de borrar la base desechable. */
  const escritores: Array<{ onModuleDestroy: () => Promise<void> }> = [];
  const conPool = <T extends { onModuleDestroy: () => Promise<void> }>(a: T): T => { escritores.push(a); return a; };
  const checadoKepler = () => new ChecadoKeplerSim(tk as never, conPool(new KeplerPedidoChecadoAdapter()));
  const embarcadoKepler = () => new EmbarcadoKeplerSim(tk as never, conPool(new KeplerPedidoEmbarcadoAdapter()));
  const surtido = (userId: string) => new PickingService(tk as never, ctx(userId) as never, scope as never);
  const carretas = (userId: string) => new WarehouseCartsService(tk as never, ctx(userId) as never, scope as never);
  const checado = (userId: string) => new ChecadoService(tk as never, ctx(userId) as never, scope as never,
    new PickingCapturaService(tk as never, scope as never), { almacenes: async () => [] } as never, checadoKepler());
  const carga = (userId: string) => new EmbarqueCargaService(tk as never, ctx(userId) as never, scope as never,
    { almacenes: async () => [] } as never, undefined, embarcadoKepler());
  const bultos = () => new BultoContenidoService(tk as never, scope as never);

  /** Kepler (la base desechable), con privilegios de dueño: para sembrar y para mirar lo que quedó. */
  const enKepler = (sql: string, params: unknown[] = []) => kepler.raw(sql, params).then((r) => r.rows as Array<Record<string, string | null>>);
  /** Lo que hace Facturación en Kepler (y el ODS lo copia): pasar el pedido a SURTIDO con lo surtido. */
  async function facturacionPasaASurtido(folio: string) {
    await trx.raw('RESET ROLE');
    await trx.raw(`UPDATE kepler_ods.kdm1 SET c11 = 'SURTIDO' WHERE btrim(sucursal) = ? AND btrim(c5::text) = ? AND btrim(c6) = ?`, [SUC, String(SERIE), folio]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await enKepler(`UPDATE md.kdm1 SET c11 = 'SURTIDO' WHERE c6 = ?`, [folio]);
    await enKepler(`UPDATE md.kdm2 SET c52 = c9 WHERE c6 = ?`, [folio]);
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');

    // ── «Kepler»: base desechable con el rol de permisos mínimos ──────────────────────────────────────
    const clave = randomUUID();
    admin = knexFactory({ client: 'pg', connection: URL.replace(/\/[^/?]+(\?|$)/, '/postgres$1'), pool: { min: 0, max: 1 } });
    await admin.raw(`DROP DATABASE IF EXISTS ${BD_KEPLER}`);
    await admin.raw(`CREATE DATABASE ${BD_KEPLER}`);
    await admin.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROL_KEPLER}') THEN EXECUTE 'DROP OWNED BY ${ROL_KEPLER}'; DROP ROLE ${ROL_KEPLER}; END IF; END $$`).catch(() => undefined);
    await admin.raw(`CREATE ROLE ${ROL_KEPLER} LOGIN PASSWORD '${clave}'`);
    const urlK = URL.replace(/\/[^/?]+(\?|$)/, `/${BD_KEPLER}$1`);
    kepler = knexFactory({ client: 'pg', connection: urlK, pool: { min: 0, max: 1 } });
    const cols = Array.from({ length: 110 }, (_, i) => `c${i + 1} text`).join(', ');
    await kepler.raw(`CREATE SCHEMA md; CREATE TABLE md.kdm1 (${cols}); CREATE TABLE md.kdm2 (${cols});`);
    await kepler.raw(`GRANT USAGE ON SCHEMA md TO ${ROL_KEPLER}; GRANT SELECT ON md.kdm1, md.kdm2 TO ${ROL_KEPLER};
      GRANT UPDATE (c11, c69, c43) ON md.kdm1 TO ${ROL_KEPLER}; GRANT UPDATE (c53, c54) ON md.kdm2 TO ${ROL_KEPLER};`);
    urlKepler = urlK.replace(/\/\/[^@]+@/, `//${ROL_KEPLER}:${clave}@`);
    process.env['KEPLER_PUSH_URL_01'] = urlKepler;

    // ── La Suite, en una transacción que se revierte ───────────────────────────────────────────────────
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const m of MIGS) await (createRequire(__filename)(MIG(m)) as { up: (k: Knex) => Promise<void> }).up(trx);
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS economic_number varchar(30)`);
    await trx.raw(`ALTER TABLE logistics.vehicles ADD COLUMN IF NOT EXISTS kepler_code varchar(20)`);

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 3`, [M])).rows as Array<{ id: string }>;
    if (us.length < 3) throw new Error('NO MEDIDO: la base local necesita tres usuarios del tenant.');
    [u.surtidor, u.checador, u.cargador] = us.map((x) => x.id) as [string, string, string];
    wh = (await trx('commercial.warehouses').where({ tenant_id: M, code: SUC }).whereNull('deleted_at').first('id')).id;
    const s = (await trx.raw(
      `SELECT p.sku FROM catalog.products p WHERE p.tenant_id = ? AND p.deleted_at IS NULL AND p.sku ~ '^[0-9]{5}$'
          AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdii k WHERE btrim(k.c1) = p.sku) ORDER BY p.sku LIMIT 2`, [M])).rows as Array<{ sku: string }>;
    if (s.length < 2) throw new Error('NO MEDIDO: faltan dos productos sin ficha kdii en la base local.');
    sku = [s[0].sku, s[1].sku];

    // Las fichas de los dos productos en el catálogo de Kepler (kdii): pieza y caja con sus códigos de barras.
    await trx('kepler_ods.kdii').insert([
      { sucursal: SUC, c1: sku[0], c2: 'SIM Paleta (caja 24)', c11: 'PZA', c80: 'CJA', c81: '24', c7: 'SIMP0001', c82: 'SIMC0001' },
      { sucursal: SUC, c1: sku[1], c2: 'SIM Chicle (caja 12)', c11: 'PZA', c80: 'CJA', c81: '12', c7: 'SIMP0002', c82: 'SIMC0002' },
      { sucursal: SUC, c1: 'SIMAJENO', c2: 'SIM Producto ajeno', c11: 'PZA', c7: 'SIMP9999' },
    ]);

    // Tres pedidos de Telemarketing AUTORIZADOS, en el ODS y en «Kepler».
    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    const cab = (folio: string, cliente: string) => ({ c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c9: hoy, c10: 'SIMCLI', c11: 'AUTORIZADO', c16: '100.00', c27: 'TELEMARK', c32: cliente, c43: 'N' });
    const ren = (folio: string, n: number, s: string, base: number, u: 'CJA' | 'PZA', pres: number, factor: number) =>
      ({ c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c7: String(n), c8: s, c9: String(base), c10: `SIM ${s}`, c11: 'PZA', c12: '1.000000', c13: String(base), c55: u, c56: String(pres), c57: String(base), c58: String(factor) });
    const cabs = [cab(FA, 'SIM Abarrotes A'), cab(FB, 'SIM Abarrotes B'), cab(FC, 'SIM Abarrotes C')];
    const rens = [
      ren(FA, 1, sku[0], 48, 'CJA', 2, 24), ren(FA, 2, sku[1], 5, 'PZA', 5, 1),   // A: 2 cajas + 5 piezas sueltas
      ren(FB, 1, sku[0], 48, 'CJA', 2, 24),                                         // B: 2 cajas (llegará una)
      ren(FC, 1, sku[1], 12, 'CJA', 1, 12),                                         // C: 1 caja
    ];
    await trx('kepler_ods.kdm1').insert(cabs.map((c) => ({ sucursal: SUC, ...c })));
    await trx('kepler_ods.kdm2').insert(rens.map((r) => ({ sucursal: SUC, ...r })));
    await kepler('md.kdm1').insert(cabs);
    await kepler('md.kdm2').insert(rens);

    // Las carretas y una unidad de 4 estibas.
    const [v] = await trx('logistics.vehicles').insert({ tenant_id: M, plate: 'SIM-001', economic_number: 'S01', kepler_code: '0S01', estibas: 4, status: 'disponible' }).returning('id');
    ids['unidad'] = v.id;
    // Los interruptores (los siembran APAGADOS las migraciones): Edgar los enciende para el piloto, con el canario (tope 1).
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: SUC }).whereIn('tipo', ['checado_pedido', 'embarcado_pedido']).update({ encendida: true, tope_dia: 1 });

    // De aquí en adelante, como la app: RLS vigente (FORCE) y sin privilegios de superusuario.
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 240_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    await knex?.destroy();
    await Promise.all(escritores.map((a) => a.onModuleDestroy()));
    await kepler?.destroy();
    if (admin) {
      await admin.raw(`DROP DATABASE IF EXISTS ${BD_KEPLER} WITH (FORCE)`).catch(() => undefined);
      await admin.raw(`DROP ROLE IF EXISTS ${ROL_KEPLER}`).catch(() => undefined);
      await admin.destroy();
    }
    if (urlAntes === undefined) delete process.env['KEPLER_PUSH_URL_01'];
    else process.env['KEPLER_PUSH_URL_01'] = urlAntes;
  });

  // ── 1 · SURTIDOR ──────────────────────────────────────────────────────────────────────────────────────
  it('1 · [surtidor] toma el pedido A, lo surte completo y lo deja en la carreta C95 (escanearla otra vez no hace nada)', async () => {
    await trx.raw('RESET ROLE');
    await carretas(u.surtidor).bulk({ warehouse_id: wh, tipo: 'carreta', desde: 95, hasta: 96 });
    await trx.raw('SET LOCAL ROLE app_runtime');
    const s = surtido(u.surtidor);
    const r = await s.tomarPedido({ warehouse_id: wh, sucursal: SUC, serie: SERIE, folio: FA, origen: 'TELEMARK' });
    if (r.estado !== 'asignada') throw new Error(`no se asignó: ${JSON.stringify(r)}`);
    expect(r.ola.lines).toHaveLength(2);
    const c = carretas(u.surtidor);
    const oc = await c.occupy({ warehouse_id: wh, carreta: 'C95', pedido: { source: 'kepler', sucursal: SUC, serie: SERIE, folio: FA } });
    expect(oc.ya_estaba).toBe(false);
    expect((await c.occupy({ warehouse_id: wh, carreta: '95', pedido: { source: 'kepler', sucursal: SUC, serie: SERIE, folio: FA } })).ya_estaba).toBe(true);
    for (const l of r.ola.lines) await s.pickLine(r.ola.id, l.id, { qty_picked: Number(l.qty_requested) });
    await s.finishPicking(r.ola.id);
    const ola = await trx('commercial.picking_waves').where({ id: r.ola.id }).first('status');
    expect(ola.status).toBe('surtida');
  });

  // ── 2 · SURTIDOR + FACTURACIÓN ────────────────────────────────────────────────────────────────────────
  it('2 · [surtidor] surte B (en la C96) y C; [Facturación] pasa A, B y C a SURTIDO en Kepler', async () => {
    const s = surtido(u.surtidor);
    for (const [folio, carreta] of [[FB, 'C96'], [FC, null]] as const) {
      const r = await s.tomarPedido({ warehouse_id: wh, sucursal: SUC, serie: SERIE, folio, origen: 'TELEMARK' });
      if (r.estado !== 'asignada') throw new Error(`no se asignó ${folio}`);
      if (carreta) await carretas(u.surtidor).occupy({ warehouse_id: wh, carreta, pedido: { source: 'kepler', sucursal: SUC, serie: SERIE, folio } });
      for (const l of r.ola.lines) await s.pickLine(r.ola.id, l.id, { qty_picked: Number(l.qty_requested) });
      await s.finishPicking(r.ola.id);
    }
    for (const f of [FA, FB, FC]) await facturacionPasaASurtido(f);
    const k = await enKepler(`SELECT c6, c11 FROM md.kdm1 ORDER BY c6`);
    expect(k.map((x) => x['c11'])).toEqual(['SURTIDO', 'SURTIDO', 'SURTIDO']);
  });

  // ── 3 · CHECADOR ──────────────────────────────────────────────────────────────────────────────────────
  it('3 · [checador] la carreta abre su pedido; lo ajeno y lo que sobra no cuentan; 2 cajas + 5 piezas → 3 bultos, sin diferencias', async () => {
    const ch = checado(u.checador);
    // Una carreta que no existe y una vacía dicen por qué, sin abrir nada.
    expect(await ch.tomarSiguiente({ warehouse_id: wh, carreta: 'C99' })).toMatchObject({ estado: 'sin_trabajo' });
    // El surtidor no checa lo que surtió (P4): para él, la C95 no abre nada.
    expect((await checado(u.surtidor).tomarSiguiente({ warehouse_id: wh, carreta: 'C95' })).estado).toBe('sin_trabajo');
    const t = await ch.tomarSiguiente({ warehouse_id: wh, carreta: 'C95' });
    if (t.estado !== 'asignado') throw new Error(`la carreta no abrió A: ${JSON.stringify(t)}`);
    expect(t.pedido.order_code).toBe(code(FA));
    const id = t.pedido.id;
    ids['chkA'] = id;
    expect((await ch.escanear(id, { code: 'SIMP9999' })).resultado).toBe('ajeno');
    expect((await ch.escanear(id, { code: 'SIMC0001', cantidad: 2 })).resultado).toBe('ok');
    expect((await ch.escanear(id, { code: 'SIMC0001' })).resultado).toBe('sobra');
    expect((await ch.escanear(id, { code: 'SIMP0002', cantidad: 5 })).resultado).toBe('ok');
    const fin = await ch.terminar(id, {});
    expect(fin.diferencias).toEqual([]);
    expect(fin.etiquetas_cj.length + fin.etiquetas_p.length).toBe(3);
    const b = await trx('commercial.order_check_kepler_writes').where({ check_id: id }).first('status', 'lines');
    expect(b).toEqual({ status: 'pendiente', lines: 2 });
  });

  // ── 4 · LA PASADA A KEPLER (CHECADO) ──────────────────────────────────────────────────────────────────
  it('4 · [pasada] A queda CHECADO en Kepler con el rol de permisos mínimos; repetirla no escribe otra vez', async () => {
    const svc = checadoKepler();
    const r = await svc.pasadaReal(M);
    expect(r).toMatchObject({ escritos: 1, rechazados: 0 });
    const [h] = await enKepler(`SELECT c11, c43, c69 FROM md.kdm1 WHERE c6 = ?`, [FA]);
    expect(h['c11']).toBe('CHECADO');
    expect(h['c43']).toBe('N');
    expect(h['c69']).toMatch(/^\d{2}:\d{2}$/);
    const l = await enKepler(`SELECT c52, c53 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FA]);
    expect(l.every((x) => x['c53'] === x['c52'])).toBe(true);
    expect((await svc.pasadaReal(M)).escritos).toBe(0);
    expect((await trx('commercial.order_check_kepler_writes').where({ check_id: ids['chkA'] }).first('status')).status).toBe('escrito');
  });

  // ── 5 · CHECADOR: con faltante, y el canario ──────────────────────────────────────────────────────────
  it('5 · [checador] B llega con una caja de dos: termina con diferencia y NO va a Kepler; C completo espera por el tope del día (canario)', async () => {
    const ch = checado(u.checador);
    const tB = await ch.tomarSiguiente({ warehouse_id: wh, carreta: 'C96' });
    if (tB.estado !== 'asignado') throw new Error(`no abrió B: ${JSON.stringify(tB)}`);
    ids['chkB'] = tB.pedido.id;
    await ch.escanear(tB.pedido.id, { code: 'SIMC0001' });
    const finB = await ch.terminar(tB.pedido.id, {});
    expect(finB.diferencias).toHaveLength(1);
    expect(await trx('commercial.order_check_kepler_writes').where({ check_id: tB.pedido.id }).first()).toBeUndefined();

    const tC = await ch.tomarSiguiente({ warehouse_id: wh });
    if (tC.estado !== 'asignado' || tC.pedido.order_code !== code(FC)) throw new Error(`no abrió C: ${JSON.stringify(tC)}`);
    ids['chkC'] = tC.pedido.id;
    await ch.escanear(tC.pedido.id, { code: 'SIMC0002' });
    expect((await ch.terminar(tC.pedido.id, {})).diferencias).toEqual([]);
    const r = await checadoKepler().pasadaReal(M);
    expect(r.escritos).toBe(0);
    expect(r.detenidas.join(' ')).toContain('tope');
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FC]))[0]['c11']).toBe('SURTIDO');
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FB]))[0]['c11']).toBe('SURTIDO');
  });

  // ── 6 · KEPLER CAMBIA ENTRE EL CHECADO Y LA PASADA ────────────────────────────────────────────────────
  it('6 · [Kepler] alguien le agrega un renglón a C en Kepler; Edgar sube el tope; la pasada NO escribe nada y dice por qué', async () => {
    await enKepler(`INSERT INTO md.kdm2 (c1, c2, c3, c4, c5, c6, c7, c8, c9, c52) VALUES ('01','U','D','40',?, ?, '2', ?, '1', '1')`, [String(SERIE), FC, sku[0]]);
    await trx.raw('RESET ROLE');
    await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: SUC, tipo: 'checado_pedido' }).update({ tope_dia: 5 });
    await trx.raw('SET LOCAL ROLE app_runtime');
    const r = await checadoKepler().pasadaReal(M);
    expect(r).toMatchObject({ escritos: 0, rechazados: 1 });
    const b = await trx('commercial.order_check_kepler_writes').where({ check_id: ids['chkC'] }).first('status', 'note');
    expect(b.status).toBe('rechazado');
    expect(b.note).toContain('cambió');
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FC]))[0]['c11']).toBe('SURTIDO');
    expect((await enKepler(`SELECT count(*)::int n FROM md.kdm2 WHERE c6 = ? AND c53 IS NOT NULL`, [FC]))[0]['n']).toBe(0);
  });

  // ── 7 · EMBARQUE: ACOMODAR EN POSICIONES ──────────────────────────────────────────────────────────────
  it('7 · [embarque] da de alta E01–E02 y acomoda los bultos de A; un código que no es bulto no acomoda nada', async () => {
    const e = carga(u.cargador);
    await trx.raw('RESET ROLE');
    await e.altaPosiciones({ warehouse_id: wh, desde: 1, hasta: 2 });
    await trx.raw('SET LOCAL ROLE app_runtime');
    expect((await e.acomodar({ warehouse_id: wh, posicion: 'E01', codigo: codigoDeBulto(code(FA), 'C', 1) })).resultado).toBe('acomodado');
    expect((await e.acomodar({ warehouse_id: wh, posicion: 'E01', codigo: codigoDeBulto(code(FA), 'C', 2) })).resultado).toBe('acomodado');
    expect((await e.acomodar({ warehouse_id: wh, posicion: 'E02', codigo: codigoDeBulto(code(FA), 'P', 1) })).resultado).toBe('acomodado');
    expect((await e.acomodar({ warehouse_id: wh, posicion: 'E01', codigo: 'SIMP0001' })).resultado).toBe('invalido');
  });

  // ── 8 · CARGADOR ──────────────────────────────────────────────────────────────────────────────────────
  it('8 · [cargador] abre la unidad, asigna A, B y C; lo de otro pedido no sube; repetir no cuenta doble; no termina con pendientes; al subir el último de A se libera la C95', async () => {
    const e = carga(u.cargador);
    const l = await e.abrirCarga({ warehouse_id: wh, vehicle_id: ids['unidad'] });
    ids['carga'] = l.id;
    await e.asignar(l.id, { check_id: ids['chkA'] });
    // C no se asigna: su escaneo dice «sin unidad».
    expect((await e.escanear(l.id, { codigo: codigoDeBulto(code(FC), 'C', 1), estiba: 1 })).resultado).toBe('sin_unidad');
    await e.asignar(l.id, { check_id: ids['chkB'] });
    await e.asignar(l.id, { check_id: ids['chkC'] });
    expect((await e.escanear(l.id, { codigo: codigoDeBulto(code(FA), 'C', 1), estiba: 4 })).resultado).toBe('cargado');
    expect((await e.escanear(l.id, { codigo: codigoDeBulto(code(FA), 'C', 1), estiba: 3 })).resultado).toBe('ya_cargado');
    expect(await status(e.terminar(l.id))).toBe(409);
    await e.escanear(l.id, { codigo: codigoDeBulto(code(FA), 'C', 2), estiba: 4 });
    const ult = await e.escanear(l.id, { codigo: codigoDeBulto(code(FA), 'P', 1), estiba: 3 });
    expect(ult).toMatchObject({ resultado: 'cargado', pedido_completo: code(FA), carretas_liberadas: ['C95'] });
    expect((await e.escanear(l.id, { codigo: codigoDeBulto(code(FB), 'C', 1), estiba: 1 })).resultado).toBe('cargado');
    const rC = await e.escanear(l.id, { codigo: codigoDeBulto(code(FC), 'C', 1), estiba: 1 });
    expect(rC.resultado).toBe('cargado');
    expect(rC.carga.puede_terminar).toBe(true);
    const t = await e.terminar(l.id);
    expect(t.status).toBe('terminada');
  });

  // ── 9 · LA PASADA A KEPLER (EMBARCADO) ────────────────────────────────────────────────────────────────
  it('9 · [pasada] A queda EMBARCADO (c43 A, embarcada = checada); B y C NO (el CHECADO de B no lo escribió la Suite y el de C se rechazó); terminar otra vez = 409', async () => {
    const enBandeja = await trx('commercial.order_ship_kepler_writes').where({ load_id: ids['carga'] }).select('check_id', 'status');
    expect(enBandeja).toEqual([{ check_id: ids['chkA'], status: 'pendiente' }]);
    const r = await embarcadoKepler().pasadaReal(M);
    expect(r).toMatchObject({ escritos: 1, rechazados: 0 });
    const [h] = await enKepler(`SELECT c11, c43 FROM md.kdm1 WHERE c6 = ?`, [FA]);
    expect(h).toEqual({ c11: 'EMBARCADO', c43: 'A' });
    const l = await enKepler(`SELECT c53, c54 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FA]);
    expect(l.every((x) => x['c54'] === x['c53'] && x['c54'] != null)).toBe(true);
    expect((await enKepler(`SELECT c11, c43 FROM md.kdm1 WHERE c6 = ?`, [FB]))[0]).toEqual({ c11: 'SURTIDO', c43: 'N' });
    expect((await enKepler(`SELECT c11, c43 FROM md.kdm1 WHERE c6 = ?`, [FC]))[0]).toEqual({ c11: 'SURTIDO', c43: 'N' });
    expect(await status(carga(u.cargador).terminar(ids['carga']))).toBe(409);
    expect((await embarcadoKepler().pasadaReal(M)).escritos).toBe(0);
  });

  // ── 10 · VER UN BULTO ─────────────────────────────────────────────────────────────────────────────────
  it('10 · [cualquiera] escanea la caja P de A: de qué pedido es, en qué unidad y estiba va y qué lleva; un bulto que no existe lo dice', async () => {
    const r = await bultos().contenido(wh, codigoDeBulto(code(FA), 'P', 1));
    if (!r.encontrado) throw new Error(r.motivo);
    expect(r.pedidos).toHaveLength(1);
    expect(r.pedidos[0]).toMatchObject({ order_code: code(FA), etiqueta: '3/3 · P1', estiba: 3 });
    expect(r.pedidos[0].subido_a).toContain('S01');
    expect(r.pedidos[0].renglones.map((x) => x.sku)).toEqual([sku[1]]);
    expect((await bultos().contenido(wh, codigoDeBulto(code(FA), 'P', 7))).encontrado).toBe(false);
  });
});
