/**
 * `[GP.12.1]` `[GP.12.2]` `[GP.12.3]` — **SIMULACIÓN por papeles: la Suite escribe SURTIDO en Kepler.**
 *
 * Lo que en `gp-embarque.simulacion.it.spec.ts` (escenario 2) hace Facturación a mano —pasar el pedido a SURTIDO en
 * Kepler— aquí lo hace la Suite al cerrar la ola. Corren los SERVICIOS REALES (`PickingService`, `ChecadoService`, las
 * bandejas y los escritores de Kepler, `KeplerNoEscritoService`) contra Postgres real, como `app_runtime` (RLS).
 *
 * ── Dos bases, las dos LOCALES (misma mecánica que la simulación de embarque) ─────────────────────────────
 *  · La Suite: `TP_IT_DB`, todo dentro de UNA transacción que se revierte (no queda nada).
 *  · «Kepler»: una base desechable `gp_sim_surtido_kepler` con `md.kdm1`/`md.kdm2`, a la que los escritores entran por
 *    SU pool (`KEPLER_PUSH_URL_01`) con un rol que sólo tiene los GRANT de columna de GP.12.0e (+ DELETE en kdm2, D40).
 *    Nombre propio para no chocar con la otra simulación si corren a la vez. Se borra al terminar.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`). Sin la variable
 * se salta y lo DICE. Nunca toca un Kepler real.
 *
 *   TP_IT_DB=postgresql://…@127.0.0.1:5432/<base local> npx vitest run src/lib/commercial-picking/gp-surtido-kepler.simulacion.it.spec.ts
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { totalesCotizacion } from '@megadulces/contracts';

import { PickingService } from './picking.service';
import { PickingCapturaService } from './picking-captura.service';
import { ChecadoService } from './checado.service';
import { ChecadoKeplerService } from './checado-kepler.service';
import { SurtidoKeplerService } from './surtido-kepler.service';
import { KeplerNoEscritoService } from './kepler-no-escrito.service';
import { KeplerPedidoChecadoAdapter } from './kepler-pedido-checado.adapter';
import { KeplerPedidoSurtidoAdapter } from './kepler-pedido-surtido.adapter';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '01';
const SERIE = 9;
const FA = '0991001'; // completo → R1 → luego CHECADO
const FB = '0991002'; // una clave sin surtir, R2 apagado → no va a Kepler
const FC = '0991003'; // una clave sin surtir, R2 encendido → borra, renumera y recalcula
const FD = '0991004'; // completo, pero Kepler cambia antes de la pasada → rechazado → bandeja → reintentar
const FE = '0991005'; // completo con el interruptor APAGADO → no se pide nada (prueba negativa)
const BD_KEPLER = 'gp_sim_surtido_kepler';
const ROL_KEPLER = 'gp_sim_push_surtido';
const MIG = (f: string) => resolvePath(__dirname, `../../../../../database/migrations-newdb/${f}`);
const MIGS = [
  '20261008012049_ub1_ubicaciones_catalogo.js', '20261008040747_ub2_ubicaciones_captura_masiva.js', '20261010030108_ub3_ubicaciones_asignaciones.js',
  '20261120112959_gp11_1_carretas_en_catalogo.js', '20261120113241_gp11_2_ocupacion_de_carretas.js',
  '20261209110108_gp_st2_motivo_del_renglon_surtido.js',
  '20261028092626_pq20_interruptor_escritura_kepler.js',
  '20261214161838_gp12_4_checado_a_kepler.js', '20261214163941_gp12_5_embarcado_a_kepler.js',
  '20261215000107_gp12_1_surtido_a_kepler.js',
];

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.12.1] NO MEDIDO: sin TP_IT_DB la simulación de SURTIDO → Kepler no corre.');

const VACIA = { candidatos: 0, escritos: 0, reintentos: 0, rechazados: 0, en_duda: 0, detenidas: [] as string[] };
/** Las bandejas reales, sin la pasada automática de después del commit: la corre el escenario, como el cron. */
class SurtidoKeplerSim extends SurtidoKeplerService {
  override pasada() { return Promise.resolve(VACIA); }
  pasadaReal(tenantId: string) { return super.pasada(tenantId); }
}
class ChecadoKeplerSim extends ChecadoKeplerService {
  override pasada() { return Promise.resolve(VACIA); }
  pasadaReal(tenantId: string) { return super.pasada(tenantId); }
}

suite('[GP.12.1] SIMULACIÓN: surtir → la Suite pasa a SURTIDO en Kepler → checar → CHECADO; diferencias; bandeja y reintento', () => {
  let knex: Knex;
  let admin: Knex;
  let kepler: Knex;
  let trx: Knex.Transaction;
  const u: Record<'surtidor' | 'checador' | 'facturacion', string> = { surtidor: '', checador: '', facturacion: '' };
  let wh = '';
  let sku: [string, string, string] = ['', '', ''];
  const urlAntes = process.env['KEPLER_PUSH_URL_01'];

  const tk = { run: <T>(a: unknown, b?: unknown) => trx.transaction((sp) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => Promise<T>) : (b as (t: Knex.Transaction) => Promise<T>))(sp)) };
  const scope = { current: async () => ({}), intersect: () => null, assertCanWrite: async () => undefined, warehouseIds: async () => null, canWrite: () => true };
  const ctx = (userId: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId }) });
  const escritores: Array<{ onModuleDestroy: () => Promise<void> }> = [];
  const conPool = <T extends { onModuleDestroy: () => Promise<void> }>(a: T): T => { escritores.push(a); return a; };
  const surtidoKepler = () => new SurtidoKeplerSim(tk as never, conPool(new KeplerPedidoSurtidoAdapter()));
  const checadoKepler = () => new ChecadoKeplerSim(tk as never, conPool(new KeplerPedidoChecadoAdapter()));
  const surtido = (userId: string) => new PickingService(tk as never, ctx(userId) as never, scope as never, surtidoKepler());
  const checado = (userId: string) => new ChecadoService(tk as never, ctx(userId) as never, scope as never,
    new PickingCapturaService(tk as never, scope as never), { almacenes: async () => [] } as never, checadoKepler());
  const bandeja = (userId: string) => new KeplerNoEscritoService(tk as never, ctx(userId) as never, scope as never, surtidoKepler(), checadoKepler());

  const enKepler = (sql: string, params: unknown[] = []) => kepler.raw(sql, params as never).then((r) => r.rows as Array<Record<string, string | null>>);
  /** Como superusuario dentro de la transacción de la Suite (sembrar, encender interruptores, copiar el ODS). */
  async function comoDueno<T>(fn: () => Promise<T>): Promise<T> {
    await trx.raw('RESET ROLE');
    try { return await fn(); } finally { await trx.raw('SET LOCAL ROLE app_runtime'); }
  }
  /** El ODS copia lo que hay en Kepler (cabecera y surtida): lo que la ingesta hace con minutos de atraso. */
  async function odsCopiaKepler(folio: string) {
    const [h] = await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [folio]);
    await comoDueno(() => trx.raw(`UPDATE kepler_ods.kdm1 SET c11 = ? WHERE btrim(sucursal) = ? AND btrim(c5::text) = ? AND btrim(c6) = ?`, [h['c11'], SUC, String(SERIE), folio]));
  }
  async function surtir(folio: string, cantidades: (sku: string, pedido: number) => number) {
    const s = surtido(u.surtidor);
    const r = await s.tomarPedido({ warehouse_id: wh, sucursal: SUC, serie: SERIE, folio, origen: 'TELEMARK' });
    if (r.estado !== 'asignada') throw new Error(`no se asignó ${folio}: ${JSON.stringify(r)}`);
    for (const l of r.ola.lines) {
      const q = cantidades(String((l as { sku?: string }).sku ?? ''), Number(l.qty_requested));
      await s.pickLine(r.ola.id, l.id, q < Number(l.qty_requested) ? { qty_picked: q, reason_code: 'sin_existencia' } : { qty_picked: q });
    }
    await s.finishPicking(r.ola.id);
    return r.ola.id;
  }
  const fila = (folio: string) => trx('commercial.order_pick_kepler_writes').where({ tenant_id: M, order_folio: folio }).first();
  const interruptor = (tipo: string, encendida: boolean, tope_dia = 10) =>
    comoDueno(() => trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: SUC, tipo }).update({ encendida, tope_dia }));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');

    // ── «Kepler»: base desechable con el rol de permisos mínimos (GP.12.0e + DELETE en kdm2) ───────────────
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
    // c7 como llave única de verdad: si la renumeración chocara, el UPDATE truena aquí.
    await kepler.raw(`CREATE UNIQUE INDEX kdm2_renglon_ux ON md.kdm2 (c1, c2, c3, c4, c5, c6, c7)`);
    await kepler.raw(`GRANT USAGE ON SCHEMA md TO ${ROL_KEPLER}; GRANT SELECT ON md.kdm1, md.kdm2 TO ${ROL_KEPLER};
      GRANT UPDATE (c11, c13, c14, c15, c16, c42, c43, c69) ON md.kdm1 TO ${ROL_KEPLER};
      GRANT UPDATE (c7, c52, c53, c54) ON md.kdm2 TO ${ROL_KEPLER}; GRANT DELETE ON md.kdm2 TO ${ROL_KEPLER};`);
    process.env['KEPLER_PUSH_URL_01'] = urlK.replace(/\/\/[^@]+@/, `//${ROL_KEPLER}:${clave}@`);

    // ── La Suite, en una transacción que se revierte ───────────────────────────────────────────────────
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const m of MIGS) await (createRequire(__filename)(MIG(m)) as { up: (k: Knex) => Promise<void> }).up(trx);

    const us = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 3`, [M])).rows as Array<{ id: string }>;
    if (us.length < 3) throw new Error('NO MEDIDO: la base local necesita tres usuarios del tenant.');
    [u.surtidor, u.checador, u.facturacion] = us.map((x) => x.id) as [string, string, string];
    wh = (await trx('commercial.warehouses').where({ tenant_id: M, code: SUC }).whereNull('deleted_at').first('id')).id;
    const s = (await trx.raw(
      `SELECT p.sku FROM catalog.products p WHERE p.tenant_id = ? AND p.deleted_at IS NULL AND p.sku ~ '^[0-9]{5}$'
          AND NOT EXISTS (SELECT 1 FROM kepler_ods.kdii k WHERE btrim(k.c1) = p.sku) ORDER BY p.sku LIMIT 3`, [M])).rows as Array<{ sku: string }>;
    if (s.length < 3) throw new Error('NO MEDIDO: faltan tres productos sin ficha kdii en la base local.');
    sku = [s[0].sku, s[1].sku, s[2].sku];
    await trx('kepler_ods.kdii').insert([
      { sucursal: SUC, c1: sku[0], c2: 'SIM Paleta (caja 24)', c11: 'PZA', c80: 'CJA', c81: '24', c7: 'SUSP0001', c82: 'SUSC0001' },
      { sucursal: SUC, c1: sku[1], c2: 'SIM Chicle (caja 12)', c11: 'PZA', c80: 'CJA', c81: '12', c7: 'SUSP0002', c82: 'SUSC0002' },
      { sucursal: SUC, c1: sku[2], c2: 'SIM Goma', c11: 'PZA', c7: 'SUSP0003' },
    ]);

    // Cuatro pedidos de Telemarketing AUTORIZADOS, en el ODS y en «Kepler», con importes que cuadran (IVA 16 % incluido;
    // la goma, tasa 0). Las cabeceras están hechas A MANO con la fórmula medida (GP.12.0d), sin descuento del cliente.
    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    const cab = (folio: string, c16: string, c14: string) => ({ c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c9: hoy, c10: 'SIMCLI', c11: 'AUTORIZADO', c13: '0.00', c14, c15: '0.00', c16, c19: '0', c42: c16, c27: 'TELEMARK', c32: `SIM ${folio}`, c43: 'N' });
    const ren = (folio: string, n: number, s: string, pres: number, u: 'CJA' | 'PZA', factor: number, precio: string, iva: string) => {
      const base = pres * factor;
      return { c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: String(SERIE), c6: folio, c7: String(n), c8: s, c9: String(base), c10: `SIM ${s}`, c11: 'PZA',
        c12: precio, c13: (Math.round(base * Number(precio) * 100) / 100).toFixed(2), c17: iva, c18: '0', c51: String(pres), c55: u, c56: String(pres), c58: String(factor) };
    };
    const rens = [
      // A: 2 CJA × 24 @ 10.00 = 480.00 · 5 PZA @ 5.00 = 25.00 → 505.00; IVA 505 × .16/1.16 = 69.66
      ren(FA, 1, sku[0], 2, 'CJA', 24, '10.00', '-16'), ren(FA, 2, sku[1], 5, 'PZA', 1, '5.00', '-16'),
      // B: 1 CJA × 24 @ 10.00 = 240.00 · 2 PZA @ 5.00 = 10.00 → 250.00; IVA 34.48
      ren(FB, 1, sku[0], 1, 'CJA', 24, '10.00', '-16'), ren(FB, 2, sku[1], 2, 'PZA', 1, '5.00', '-16'),
      // C: 240.00 + 10.00 + 3 PZA de goma @ 2.00 (tasa 0) = 6.00 → 256.00; IVA 250 × .16/1.16 = 34.48
      ren(FC, 1, sku[0], 1, 'CJA', 24, '10.00', '-16'), ren(FC, 2, sku[1], 2, 'PZA', 1, '5.00', '-16'), ren(FC, 3, sku[2], 3, 'PZA', 1, '2.00', '0'),
      // D: 1 CJA × 24 @ 10.00 = 240.00; IVA 33.10
      ren(FD, 1, sku[0], 1, 'CJA', 24, '10.00', '-16'),
      // E: 1 PZA de goma @ 2.00, tasa 0
      ren(FE, 1, sku[2], 1, 'PZA', 1, '2.00', '0'),
    ];
    const cabs = [cab(FA, '505.00', '69.66'), cab(FB, '250.00', '34.48'), cab(FC, '256.00', '34.48'), cab(FD, '240.00', '33.10'), cab(FE, '2.00', '0.00')];
    await trx('kepler_ods.kdm1').insert(cabs.map((c) => ({ sucursal: SUC, ...c })));
    await trx('kepler_ods.kdm2').insert(rens.map((r) => ({ sucursal: SUC, ...r })));
    await kepler('md.kdm1').insert(cabs);
    await kepler('md.kdm2').insert(rens);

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

  it('0 · [migración] los dos interruptores de SURTIDO nacen APAGADOS en la 01, con tope 1', async () => {
    const sw = await trx('commercial.kepler_push_switch').where({ tenant_id: M }).whereIn('tipo', ['surtido_pedido', 'surtido_pedido_diferencias']).orderBy('tipo').select('sucursal', 'tipo', 'encendida', 'tope_dia');
    expect(sw).toEqual([
      { sucursal: '01', tipo: 'surtido_pedido', encendida: false, tope_dia: 1 },
      { sucursal: '01', tipo: 'surtido_pedido_diferencias', encendida: false, tope_dia: 1 },
    ]);
  });

  it('1 · [surtidor] surte E completo con el interruptor APAGADO: no se pide nada a Kepler (prueba negativa)', async () => {
    await surtir(FE, (_s, q) => q);
    expect(await fila(FE)).toBeUndefined();
    await surtidoKepler().pasadaReal(M);
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FE]))[0]['c11']).toBe('AUTORIZADO');
  });

  it('2 · [surtidor] surte A completo con surtido_pedido encendido: queda en la bandeja, modo completo, en la misma transacción', async () => {
    await interruptor('surtido_pedido', true);
    await surtir(FA, (_s, q) => q);
    const f = await fila(FA);
    expect(f).toMatchObject({ status: 'pendiente', mode: 'completo', branch: SUC, order_series: SERIE, lines: 2 });
    expect([...f.expected].sort((a: { sku: string }, b: { sku: string }) => a.sku.localeCompare(b.sku)))
      .toEqual([{ sku: sku[0], pedido: 48, surtido: 48 }, { sku: sku[1], pedido: 5, surtido: 5 }]);
  });

  it('3 · [pasada] A queda SURTIDO en Kepler con el rol mínimo: c52 = c56, el importe intacto; repetirla escribe 0', async () => {
    const svc = surtidoKepler();
    expect(await svc.pasadaReal(M)).toMatchObject({ escritos: 1, rechazados: 0 });
    const [h] = await enKepler(`SELECT c11, c43, c69, c16, c42 FROM md.kdm1 WHERE c6 = ?`, [FA]);
    expect(h).toMatchObject({ c11: 'SURTIDO', c43: 'N', c16: '505.00', c42: '505.00' });
    expect(h['c69']).toMatch(/^\d{2}:\d{2}$/);
    const l = await enKepler(`SELECT c7, c52, c56 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FA]);
    expect(l.map((x) => [x['c7'], x['c52']])).toEqual([['1', '2'], ['2', '5']]);
    expect((await svc.pasadaReal(M)).escritos).toBe(0);
    expect((await fila(FA)).status).toBe('escrito');
  });

  it('4 · [checador] con el ODS al día, A se checa sin diferencias y la pasada lo deja CHECADO (checada = surtida)', async () => {
    await odsCopiaKepler(FA);
    await interruptor('checado_pedido', true);
    const ch = checado(u.checador);
    const t = await ch.tomarSiguiente({ warehouse_id: wh });
    if (t.estado !== 'asignado') throw new Error(`no abrió A: ${JSON.stringify(t)}`);
    expect(t.pedido.order_code).toBe(`UD40${String(SERIE).padStart(2, '0')}-${FA}`);
    await ch.escanear(t.pedido.id, { code: 'SUSC0001', cantidad: 2 });
    await ch.escanear(t.pedido.id, { code: 'SUSP0002', cantidad: 5 });
    expect((await ch.terminar(t.pedido.id, {})).diferencias).toEqual([]);
    expect(await checadoKepler().pasadaReal(M)).toMatchObject({ escritos: 1 });
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FA]))[0]['c11']).toBe('CHECADO');
    const l = await enKepler(`SELECT c52, c53 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FA]);
    expect(l.every((x) => x['c53'] === x['c52'])).toBe(true);
  });

  it('5 · [surtidor] B sale sin el chicle y R2 está APAGADO: no va a Kepler y sigue AUTORIZADO', async () => {
    await surtir(FB, (s, q) => (s === sku[1] ? 0 : q));
    expect(await fila(FB)).toBeUndefined();
    await surtidoKepler().pasadaReal(M);
    expect((await enKepler(`SELECT c11, c16 FROM md.kdm1 WHERE c6 = ?`, [FB]))[0]).toEqual({ c11: 'AUTORIZADO', c16: '250.00' });
  });

  it('6 · [surtidor + pasada] C sale sin el chicle con R2 encendido: se borra su renglón, la goma pasa del 3 al 2 y el importe cuadra al centavo', async () => {
    await interruptor('surtido_pedido_diferencias', true);
    await surtir(FC, (s, q) => (s === sku[1] ? 0 : q));
    expect(await fila(FC)).toMatchObject({ status: 'pendiente', mode: 'diferencias' });
    expect(await surtidoKepler().pasadaReal(M)).toMatchObject({ escritos: 1, rechazados: 0 });
    const l = await enKepler(`SELECT c7, c8, c13, c17, c52, c56 FROM md.kdm2 WHERE c6 = ? ORDER BY c7`, [FC]);
    expect(l.map((x) => [x['c7'], x['c8'], x['c52']])).toEqual([['1', sku[0], '1'], ['2', sku[2], '3']]);
    const [h] = await enKepler(`SELECT c11, c13, c14, c15, c16, c42 FROM md.kdm1 WHERE c6 = ?`, [FC]);
    // A mano: 240.00 + 6.00 = 246.00; IVA 240 × .16/1.16 = 33.10; sin IEPS ni descuento.
    expect(h).toEqual({ c11: 'SURTIDO', c13: '0.00', c14: '33.10', c15: '0.00', c16: '246.00', c42: '246.00' });
    // Y contra `totalesCotizacion` (GP.12.0d) sobre los renglones que quedaron en Kepler.
    const t = totalesCotizacion(l.map((x) => Number(x['c13'])), null, l.map((x) => ({ iva: Math.abs(Number(x['c17'])) / 100, ieps: 0 })));
    expect([t.total.toFixed(2), t.iva.toFixed(2), t.ieps.toFixed(2)]).toEqual([h['c16'], h['c14'], h['c15']]);
  });

  it('7 · [Kepler cambia] D surtido completo; alguien le agrega un renglón en Kepler: la pasada NO escribe y la bandeja (GP.12.3) lo lista', async () => {
    await surtir(FD, (_s, q) => q);
    await enKepler(`INSERT INTO md.kdm2 (c1, c2, c3, c4, c5, c6, c7, c8, c9, c12, c13, c17, c18, c56, c58) VALUES ('01','U','D','40',?,?, '2', ?, '1', '2.00', '2.00', '0', '0', '1', '1')`, [String(SERIE), FD, sku[2]]);
    expect(await surtidoKepler().pasadaReal(M)).toMatchObject({ escritos: 0, rechazados: 1 });
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FD]))[0]['c11']).toBe('AUTORIZADO');
    expect((await enKepler(`SELECT count(*)::int n FROM md.kdm2 WHERE c6 = ? AND c52 IS NOT NULL`, [FD]))[0]['n']).toBe(0);
    const b = await bandeja(u.facturacion).listar();
    expect(b.medido).toBe(true);
    const d = b.filas.find((x) => x.code.endsWith(FD));
    expect(d).toMatchObject({ etapa: 'surtido', estado: 'rechazado', puede_reintentar: true });
    expect(d!.motivo).toContain('cambió');
    expect(b.filas.some((x) => x.code.endsWith(FA) || x.code.endsWith(FC))).toBe(false);
    expect(b.interruptores.find((x) => x.tipo === 'surtido_pedido')).toMatchObject({ sucursal: '01', etapa: 'surtido', encendida: true });
  });

  it('8 · [Facturación] reintenta D: vuelve a la fila con quién y cuándo; reintentar otra vez no hace nada; con Kepler corregido se escribe', async () => {
    const svc = bandeja(u.facturacion);
    const d = (await svc.listar()).filas.find((x) => x.code.endsWith(FD))!;
    expect(await svc.reintentar('surtido', d.id)).toEqual({ ya_estaba: false, estado: 'pendiente' });
    const f = await fila(FD);
    expect(f).toMatchObject({ status: 'pendiente', attempts: 0, retried_by: u.facturacion });
    expect(f.retried_at).not.toBeNull();
    expect(await svc.reintentar('surtido', d.id)).toEqual({ ya_estaba: true, estado: 'pendiente' });
    await expect(svc.reintentar('nada', d.id)).rejects.toThrow(/etapa inválida/);
    // Facturación quita en Kepler el renglón que se agregó: el pedido vuelve a ser el que se surtió.
    await enKepler(`DELETE FROM md.kdm2 WHERE c6 = ? AND c7 = '2'`, [FD]);
    expect(await surtidoKepler().pasadaReal(M)).toMatchObject({ escritos: 1 });
    expect((await enKepler(`SELECT c11 FROM md.kdm1 WHERE c6 = ?`, [FD]))[0]['c11']).toBe('SURTIDO');
    expect((await svc.listar()).filas.some((x) => x.code.endsWith(FD))).toBe(false);
  });
});
