/**
 * `[ICR.Z.K]` — **El informe final contra Postgres real** (transacción revertida).
 *
 * El servicio REAL (`InventoryInformeService`, con el `AjusteKeplerService` real de E y la lectura real de
 * G) contra la base LOCAL de `TP_IT_DB`. Los únicos dobles: el `tk` (un SAVEPOINT por llamada), el
 * contexto de sesión y el escritor a Kepler (un espía que NUNCA escribe).
 *
 * Qué prueba:
 *  · ⭐ El CONTROL de la simulación: el folio de la hoja del PM (10 productos, cerrado) da neta −$304 en el
 *    informe y −$304 en los documentos de E, y el informe lo dice cruzado.
 *  · Venta del periodo, inventario anterior y categoría salen del ODS (kdm1/kdm2/kdii sembrados).
 *  · Hallazgos: crear, editar, cerrar sin dueño (400), y ⛔ «firmado no se edita» (409 del servicio Y del
 *    trigger de la base, ejercido con SQL directo: la negativa).
 *  · Firmas: folio abierto no se firma; capitán sólo el capitán; un papel una vez; una persona un papel;
 *    versión nueva exige «qué cambió» y reabre los hallazgos.
 *  · El espejo en código de la clase de merma = la tabla.
 * ⚠️ Los guards (RolesGuard, NoContadorDelFolioGuard) NO se ejercen: se llama al servicio (como las demás IT).
 *
 * ⛔ Sólo con `TP_IT_DB` LOCAL (se compara el `system_identifier` contra el de prod). Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import type { KeplerInventarioResultado, KeplerInventoryAdjustmentSinkPort } from '@megadulces/contracts';
import { AjusteKeplerService } from '../ajuste-kepler/ajuste-kepler.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { InventoryInformeService } from './informe.service';
import { InventoryInformeController } from './inventory-informe.controller';
import { CLASE_DE_MERMA_POR_CAUSA, ROTULO_DE_CLASE } from './clase-de-merma';
import { folioEnEstado } from '../folio-en-estado.arnes-it';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z.K] NO MEDIDO: sin TP_IT_DB el informe no se ejerce contra base real.');

interface Rechazo { status: number; code: string | null; message: string }
async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
  let err: unknown = null;
  try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
  if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
  const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
  const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : null;
  return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? err) };
}

// La hoja de la simulación: [producto, libro, final, costo, causa, ajuste del cierre, acción]
const HOJA: [string, number, number, number, string | null, number, string][] = [
  ['P1', 20, 12, 100, 'merma', -8, 'ajusta_e_investiga'],
  ['P2', -5, 0, 50, 'negativo_kepler', 5, 'ajusta'],
  ['P3', -3, 4, 50, 'negativo_kepler', 7, 'ajusta'],
  ['P4', 2, 10, 40, 'transferencia', 0, 'capturar_documento'],
  ['P5', 30, 18, 10, 'unidad_costo', -12, 'ajusta_y_corrige_factor'],
  ['P6', 12, 0, 8, 'merma', -12, 'ajusta_e_investiga'],
  ['P7', 15, 15, 20, null, 0, 'ajusta'],
  ['P8', 100, 102, 1, 'dentro_tolerancia', 2, 'ajusta'],
  ['P9', 0, 4, 30, 'encontrado', 4, 'ajusta'],
  ['P11', 50, 48, 5, 'merma', -2, 'ajusta_e_investiga'],
];

suite('[ICR.Z.K] Informe final contra Postgres real', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const U = { cap: '', sup: '', ap: '', prev: '', cont: '', dg: '', enc: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const espia: KeplerInventoryAdjustmentSinkPort = {
    disponible: async () => false,
    entregar: async (): Promise<KeplerInventarioResultado> => ({ estado: 'rechazada', motivo: 'espía: no escribe' }),
  };
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-k-it' }) });
  const svc = (uid: string) => new InventoryInformeService(tk as never, ctx(uid) as never, new AjusteKeplerService(tk as never, ctx(uid) as never, espia));
  const ctl = (uid: string) => new InventoryInformeController(svc(uid));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const columna = async (s: string, t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?`, [s, t, c])).rows.length > 0;

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrk_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.K ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** El folio de la hoja, CERRADO (o abierto con `status`), con Kepler sembrado para su sucursal. */
  async function folioDeLaHoja(status = 'reconciled', costoEnRenglon = true) {
    const s = sufijo();
    const kc = `K${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRK-${s}`, name: `ICR.K ${s}`, kepler_code: kc }).returning('id');
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ICR.K marca ${s}` }).returning('id');
    // `[ICR.R3b]` Nace contando y llega a `status` por el mapa: un folio que nace conciliado lo rechaza la base.
    const c = { id: await folioEnEstado(trx, {
      tenant_id: M, warehouse_id: w.id, folio: `INV-K-${s}`, type: 'full', status, ritmo: 'trimestral', stock_source: 'erp_libro',
      created_by: U.sup, captain_user_id: U.cap, cut_at: '2026-12-02T13:00:00Z', recount_threshold_pct: 5,
      ...(status === 'reconciled' ? { reconciled_by: U.ap, reconciled_at: trx.fn.now() } : {}),
    }) };
    const sku: Record<string, string> = {};
    const item: Record<string, string> = {};
    for (const [p, libro, fin, costo, causa, aj, accion] of HOJA) {
      const code = `K${s}${p}`.slice(0, 20);
      sku[p] = code;
      const [pr] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `ICR.K ${p}`, sku: code, cost_base: costo }).returning('id');
      await trx('kepler_ods.kdik').insert({ sucursal: kc, c1: kc, c2: code, c16: costo });
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: code, c2: `ICR.K ${p}`, c11: 'PZA', c77: String(costo), c4: p === 'P1' || p === 'P6' ? '002' : '003', c5: p === 'P1' ? '010' : '00001' });
      const [it] = await trx('commercial.inventory_count_items').insert({
        tenant_id: M, count_id: c.id, product_id: pr.id, product_sku: code, expected_qty: libro, count_1: fin, count_2: fin, counted_by_1: U.sup,
        final_qty: fin, unit_cost: costoEnRenglon ? costo : null, unit_label: 'PZA', status: 'resolved', reason_code: causa, variance: fin - libro,
        adjustment_qty: aj, adjustment_action: accion,
      }).returning('id');
      item[p] = it.id as string;
    }
    // Catálogos de Kepler de la sucursal: categoría (kdie) y familia (kdif).
    await trx('kepler_ods.kdie').insert([{ sucursal: kc, c1: '002', c2: 'DULCES' }, { sucursal: kc, c1: '003', c2: 'BOTANAS' }]);
    await trx('kepler_ods.kdif').insert([{ sucursal: kc, c1: '010', c2: 'PALETA CARAMELO' }, { sucursal: kc, c1: '00001', c2: 'NO APLICA' }]);
    // Un código de promoción con existencia en el libro: va a la lista de «se corrigen en Kepler».
    await trx('kepler_ods.kdig').insert({ sucursal: kc, c1: '341', c2: 'PROMOCIONES MKT' });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: `K${s}PRM`.slice(0, 20), c2: '2 PROD = GRATIS 1', c3: '341', c4: '00001', c5: '00001' });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: `K${s}PRM`.slice(0, 20), c4: 5, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    // El inventario TOTAL anterior en Kepler (17-sep): acta N-A-45 de P1 y P5, salida N-D-30 de P1, entrada N-A-30 de P5.
    const doc = async (nat: string, td: number, folio: string, lineas: [string, number, number][]) => {
      await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'N', c3: nat, c4: td, c5: 1, c6: folio, c9: '2026-09-17', c43: 'N' });
      for (const [k, [p, q, cu]] of lineas.entries())
        await trx('kepler_ods.kdm2').insert({ sucursal: kc, c1: kc, c2: 'N', c3: nat, c4: td, c5: 1, c6: folio, c7: k + 1, c8: sku[p], c9: q, c11: 'PZA', c12: cu, c13: q * cu, c26: q * cu });
    };
    await doc('A', 45, 'ACT1', [['P1', 18, 100], ['P5', 30, 10]]);
    await doc('D', 30, 'SAL1', [['P1', 2, 100]]);
    await doc('A', 30, 'ENT1', [['P5', 1, 10]]);
    // Venta del periodo: un ticket U-D-10 de $116 con $16 de IVA (P5: costo $70) y uno CANCELADO que no cuenta.
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'T1', c9: '2026-10-10', c43: 'N', c16: 116, c14: 16, c15: 0 });
    await trx('kepler_ods.kdm2').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'T1', c7: 1, c8: sku.P5, c9: 7, c11: 'PZA', c12: 16.57, c13: 116, c26: 70 });
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'T2', c9: '2026-10-11', c43: 'C', c16: 999, c14: 0, c15: 0 });
    return { countId: c.id as string, wh: w.id as string, kc, sku, item };
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const asegura = async (falta: boolean, f: string) => { if (falta) await migUp(MIG(f), trx); };
    await asegura(!(await existe('commercial.inventory_count_coverage_acts')), '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js');
    await asegura(!(await columna('commercial', 'inventory_counts', 'captain_user_id')), '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js');
    await asegura(!(await existe('commercial.inventory_adjustment_batches')), '20261202000601_icr_z7_lotes_de_ajuste_a_kepler.js');
    await asegura(!(await columna('commercial', 'inventory_count_scan_log', 'capture_kind')), '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js');
    await asegura(!(await existe('commercial.inventory_variance_causes')), '20261202000700_icr_z1_causas_aprobacion_y_contraajuste.js');
    await asegura(!(await existe('analytics.v_erp_product_lines')), '20261122232136_pq144_v_erp_product_lines.js');
    await asegura(!(await existe('analytics.v_product_family')), '20261202073241_icr_z0_6_familias_de_productos_parecidos.js');
    await asegura(!(await existe('analytics.v_inventory_unit_cost')), '20261202073239_icr_z0_5_costo_coherente_con_la_unidad_del_conteo.js');
    await asegura(!(await existe('commercial.inventory_count_unidentified_scans')), '20261202085730_icr_z1_17_productos_sin_nombre.js');
    // ⭐ La migración de esta entrega, SIEMPRE (idempotente): es lo que se prueba.
    await migUp(MIG('20261202071306_icr_k_informe_final_hallazgos_versiones_y_clase_de_merma.js'), trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('la migración es idempotente (segunda corrida sin error) y el espejo de la clase de merma = la tabla', async () => {
    await migUp(MIG('20261202071306_icr_k_informe_final_hallazgos_versiones_y_clase_de_merma.js'), trx);
    const rows = (await trx('commercial.inventory_variance_causes').where({ tenant_id: M }).select('code', 'clase_de_merma')) as { code: string; clase_de_merma: string | null }[];
    expect(rows.length).toBe(19);
    expect(Object.fromEntries(rows.map((r) => [r.code, r.clase_de_merma]))).toEqual(CLASE_DE_MERMA_POR_CAUSA);
  });

  it('⭐ CONTROL: neta del informe = neto de E = −$304, cruzada; P4 (+$320) aparte; venta, anterior y categoría del ODS', async () => {
    const f = await folioDeLaHoja();
    const ajuste = await new AjusteKeplerService(tk as never, ctx(U.sup) as never, espia).resumen(f.countId);
    expect(ajuste.neto_sin_iva).toBe(-304);
    const i = await ctl(U.sup).informe(f.countId);
    expect(i.resumen.neta).toMatchObject({ medido: true, valor: { sin_iva: -304, base: 'ajuste_del_cierre', aparte_sin_iva: 320 } });
    if (i.resumen.neta.medido) expect(i.resumen.neta.universo).toContain('cuadra');
    expect(i.resumen.bruta).toMatchObject({ valor: { sin_iva: 1748 } });
    expect(i.registro.neto_sin_iva).toMatchObject({ medido: true, valor: -304 });
    // Inventario anterior (Kepler 17-sep): contado 18×100 + 30×10 = 2,100; entradas 10; salidas 200.
    expect(i.comparativo.anterior).toMatchObject({ medido: true, valor: { fecha: '2026-09-17', contado_sin_iva: 2100, entradas_sin_iva: 10, salidas_sin_iva: 200, neta_sin_iva: -190, bruta_sin_iva: 210 } });
    // Venta del 18-sep al 2-dic: $100 sin impuestos (116 − 16), costo $70; el cancelado no cuenta.
    expect(i.resumen.pct_de_la_venta).toMatchObject({ medido: true, valor: { base: 'costo_de_lo_vendido', venta: { desde: '2026-09-18', hasta: '2026-12-02', documentos: 1, venta_sin_impuestos: 100, costo_de_venta_sin_iva: 70 } } });
    if (i.resumen.pct_de_la_venta.medido) expect(i.resumen.pct_de_la_venta.valor.pct).toBe(-434.29);
    // P1 faltó también en el inventario anterior; P1, P6 y P11 faltan sin venta (sólo se vendió P5).
    expect(i.merma.riesgo_faltante_repetido.medido && i.merma.riesgo_faltante_repetido.valor.map((r) => r.sku)).toEqual([f.sku.P1]);
    // «¿Se vendió?» sale de la matvista de margen: en la base local no trae los tickets sembrados aquí (es matvista),
    // así que P5 puede aparecer como «sin venta». Lo que sí se afirma: P1, P6 y P11 están.
    if (i.merma.riesgo_sin_venta.medido) expect(i.merma.riesgo_sin_venta.valor.map((r) => r.sku)).toEqual(expect.arrayContaining([f.sku.P1, f.sku.P11, f.sku.P6]));
    else expect(i.merma.riesgo_sin_venta.motivo).toMatch(/mv_erp_margin_daily|venta por producto/);
    // Departamento: todos los productos lo tienen en Kepler → medido; P1 y P6 son DULCES.
    expect(i.libro_al_conteo.por_departamento.medido).toBe(true);
    expect(i.merma.promociones_con_existencia).toMatchObject({ medido: true, valor: [{ sku: `K${f.kc.slice(1)}PRM`.slice(0, 20), existencia: 5 }] });
    const cat = i.anexos.diferencias.medido ? i.anexos.diferencias.valor.find((d) => d.sku === f.sku.P1) : undefined;
    expect(cat).toMatchObject({ departamento: 'DULCES', categoria: 'PALETA CARAMELO', clase: 'desconocida' });
    // Merma por clase: desconocida −784, administrativa +800 (de la base, no del espejo).
    const pc = i.merma.por_clase.medido ? i.merma.por_clase.valor : [];
    expect(pc.find((x) => x.grupo === ROTULO_DE_CLASE.desconocida)?.neta_sin_iva).toBe(-784);
    expect(pc.find((x) => x.grupo === ROTULO_DE_CLASE.administrativa)?.neta_sin_iva).toBe(800);
    expect(i.version).toMatchObject({ medido: true, valor: { version: 1, estado: 'sin_guardar' } });
  }, 60_000);

  it('⭐ CONTROL por la vista de costo de O (renglones SIN unit_cost): G y E toman el costo de v_inventory_unit_cost (sólo usable) y la neta sigue en −$304', async () => {
    const f = await folioDeLaHoja('reconciled', false);
    const uc = (await trx('analytics.v_inventory_unit_cost').where({ warehouse_id: f.wh }).whereIn('sku', Object.values(f.sku)).select('sku', 'costo_unitario', 'usable', 'motivo')) as { sku: string; costo_unitario: string | null; usable: boolean; motivo: string | null }[];
    expect(uc.length).toBe(HOJA.length);
    expect(uc.filter((x) => !x.usable).map((x) => `${x.sku}:${x.costo_unitario}:${x.motivo}`)).toEqual([]);
    const i = await ctl(U.sup).informe(f.countId);
    expect(i.resumen.neta).toMatchObject({ medido: true, valor: { sin_iva: -304, aparte_sin_iva: 320 } });
    expect(i.registro.neto_sin_iva).toMatchObject({ medido: true, valor: -304 });
  }, 60_000);

  it('[ICR.Z1.17] códigos por corregir: el código de P1 marcó P3 en el catálogo, y uno que no existe; ninguno se omite', async () => {
    const f = await folioDeLaHoja();
    const prod = async (p: string) => (await trx('commercial.inventory_count_items').where({ id: f.item[p] }).first('product_id')) as { product_id: string };
    // El catálogo dice que el código X es P3; quien contaba lo escaneó con P1 en la mano (cruzado). El código Y no existe.
    const X = `75X${f.kc}`;
    const Y = `75Y${f.kc}`;
    await trx('catalog.products').where({ id: (await prod('P3')).product_id }).update({ barcode: X });
    const log = (item: string, barcode: string) =>
      trx('commercial.inventory_count_scan_log').insert({ tenant_id: M, count_id: f.countId, scan_uuid: randomUUID(), item_id: f.item[item], applied_by: U.sup, scanned_barcode: barcode });
    await log('P1', X); await log('P1', X); await log('P5', Y);
    const i = await ctl(U.sup).informe(f.countId);
    const cod = i.merma.codigos_por_corregir;
    expect(cod.medido).toBe(true);
    if (cod.medido) {
      expect(cod.valor.responsable).toContain('Compras');
      const x = cod.valor.codigos.find((k) => k.barcode === X);
      expect(x).toMatchObject({ tipo: 'cruzado', veces: 2, era: { sku: f.sku.P1 }, reconoce_como: [{ sku: f.sku.P3 }] });
      expect(x?.quienes[0]?.veces).toBe(2);
      expect(cod.valor.codigos.find((k) => k.barcode === Y)).toMatchObject({ tipo: 'sin_ficha', veces: 1, reconoce_como: [] });
    }
  }, 60_000);

  it('[ICR.Z1.17] ⛔ renglón vacío: con códigos escaneados y ninguno cruzado → lista vacía MEDIDA; sin ningún código escaneado → NO MEDIDO', async () => {
    const f = await folioDeLaHoja();
    const sinCodigos = await ctl(U.sup).informe(f.countId);
    expect(sinCodigos.merma.codigos_por_corregir.medido).toBe(false);
    if (!sinCodigos.merma.codigos_por_corregir.medido) expect(sinCodigos.merma.codigos_por_corregir.motivo).toContain('ningún código de barras escaneado');
    // Ahora un escaneo cuyo código el catálogo reconoce como ESE mismo producto: no es un cruce.
    const { product_id } = (await trx('commercial.inventory_count_items').where({ id: f.item.P1 }).first('product_id')) as { product_id: string };
    const B = `75B${f.kc}`;
    await trx('catalog.products').where({ id: product_id }).update({ barcode: B });
    await trx('commercial.inventory_count_scan_log').insert({ tenant_id: M, count_id: f.countId, scan_uuid: randomUUID(), item_id: f.item.P1, applied_by: U.sup, scanned_barcode: B });
    const i = await ctl(U.sup).informe(f.countId);
    expect(i.merma.codigos_por_corregir).toMatchObject({ medido: true, valor: { codigos: [] } });
  }, 60_000);

  it('hallazgos: crear, editar, cerrar sin dueño (400) y numerar en orden', async () => {
    const f = await folioDeLaHoja();
    const c = ctl(U.prev);
    const h1 = await c.crearHallazgo(f.countId, { hallazgo: 'P1 falta dos inventarios seguidos', impacto_sin_iva: -800, item_id: f.item.P1, evidencia: 'Rastro de P1; N-D-30 del 17-sep' });
    const h2 = await c.crearHallazgo(f.countId, { hallazgo: 'Traspaso SIMTR1 sin capturar' });
    expect([h1.numero, h2.numero]).toEqual([1, 2]);
    expect(h2.impacto_sin_iva).toBeNull(); // no medido: vacío, nunca 0
    expect((await rechazo(c.editarHallazgo(f.countId, h1.id, { estado: 'cerrado' }))).code).toBe('HALLAZGO_CIERRE_INCOMPLETO');
    const e = await c.editarHallazgo(f.countId, h1.id, { accion: 'Recuento semanal de P1 y revisión de cámaras', dueno: 'Prevención', fecha_compromiso: '2026-12-15', estado: 'en_proceso' });
    expect(e).toMatchObject({ estado: 'en_proceso', fecha_compromiso: '2026-12-15', dueno: 'Prevención' });
    expect((await rechazo(c.crearHallazgo(f.countId, { hallazgo: '  ' }))).code).toBe('CAMPO_OBLIGATORIO');
    expect((await rechazo(c.crearHallazgo(f.countId, { hallazgo: 'x', fecha_compromiso: '15/12/2026' }))).code).toBe('CAMPO_INVALIDO');
    const i = await c.informe(f.countId);
    expect(i.resumen.acciones_principales).toMatchObject({ medido: true });
    if (i.resumen.acciones_principales.medido) expect(i.resumen.acciones_principales.valor[0].numero).toBe(1);
  }, 60_000);

  it('⛔ firmas: folio abierto no se firma; capitán sólo el capitán; un papel una vez; una persona un papel', async () => {
    const abierto = await folioDeLaHoja('review');
    expect((await rechazo(ctl(U.cap).firmar(abierto.countId, { papel: 'capitan' }))).code).toBe('INFORME_FOLIO_ABIERTO');
    const f = await folioDeLaHoja();
    expect((await rechazo(ctl(U.prev).firmar(f.countId, { papel: 'capitan' }))).code).toBe('CAPITAN_NO_ES_USTED');
    expect((await rechazo(ctl(U.prev).firmar(f.countId, { papel: 'jefe' as never }))).code).toBe('PAPEL_INVALIDO');
    const i = await ctl(U.cap).firmar(f.countId, { papel: 'capitan', nota: 'Revisado contra el acta' });
    expect(i.version).toMatchObject({ medido: true, valor: { version: 1, estado: 'firmado', difiere_de_lo_firmado: false } });
    expect((await rechazo(ctl(U.cap).firmar(f.countId, { papel: 'encargado' }))).code).toBe('PERSONA_YA_FIRMO');
    await ctl(U.prev).firmar(f.countId, { papel: 'prevencion' });
    expect((await rechazo(ctl(U.cont).firmar(f.countId, { papel: 'prevencion' }))).code).toBe('PAPEL_YA_FIRMADO');
    const final = await ctl(U.dg).firmar(f.countId, { papel: 'direccion_general' });
    if (final.version.medido) {
      expect(final.version.valor.firmas.map((x) => x.papel)).toEqual(['capitan', 'prevencion', 'direccion_general']);
      expect([...final.version.valor.faltan].sort()).toEqual(['contraloria', 'encargado']);
    }
  }, 90_000);

  it('⛔ firmado no se edita: hallazgos 409, el trigger de la base rechaza el UPDATE directo; versión nueva con «qué cambió» los reabre', async () => {
    const f = await folioDeLaHoja();
    const h = await ctl(U.prev).crearHallazgo(f.countId, { hallazgo: 'Merma desconocida en P6' });
    await ctl(U.cap).firmar(f.countId, { papel: 'capitan' });
    // El servicio:
    const r = await rechazo(ctl(U.prev).editarHallazgo(f.countId, h.id, { accion: 'otra' }));
    expect(r.code).toBe('INFORME_FIRMADO');
    expect(r.message).toContain('abra la versión 2'); // lo frenó el SERVICIO (el trigger es el respaldo, probado abajo)
    expect((await rechazo(ctl(U.prev).crearHallazgo(f.countId, { hallazgo: 'nuevo' }))).code).toBe('INFORME_FIRMADO');
    // La base (negativa: alguien que se salta el servicio):
    const directo = async (sql: string, b: unknown[]) => {
      try { await trx.transaction(async (sp) => { await sp.raw(sql, b as never); }); return 'PASÓ'; } catch (e) { return String((e as Error).message); }
    };
    expect(await directo(`UPDATE commercial.inventory_count_findings SET hallazgo = 'cambiado' WHERE id = ?`, [h.id])).toContain('INFORME_FIRMADO');
    expect(await directo(`UPDATE commercial.inventory_count_reports SET contenido = '{}'::jsonb WHERE count_id = ?`, [f.countId])).toContain('INFORME_FIRMADO');
    expect(await directo(`UPDATE commercial.inventory_count_reports SET estado = 'borrador' WHERE count_id = ?`, [f.countId])).toContain('INFORME_FIRMADO');
    expect(await directo(`DELETE FROM commercial.inventory_count_reports WHERE count_id = ?`, [f.countId])).toContain('INFORME_FIRMADO');
    // Versión nueva: «qué cambió» obligatorio.
    expect((await rechazo(ctl(U.prev).nuevaVersion(f.countId, { cambios: 'corto' }))).code).toBe('CAMBIOS_INSUFICIENTES');
    const v2 = await ctl(U.prev).nuevaVersion(f.countId, { cambios: 'Se agrega el plan de acción de P6 acordado con Prevención' });
    expect(v2.version).toMatchObject({ medido: true, valor: { version: 2, estado: 'borrador' } });
    expect(v2.hallazgos.editable).toBe(true);
    const e = await ctl(U.prev).editarHallazgo(f.countId, h.id, { accion: 'Recuento dirigido semanal', dueno: 'Prevención', estado: 'cerrado' });
    expect(e.estado).toBe('cerrado');
    // La versión 2 es borrador: no hace falta una tercera.
    expect((await rechazo(ctl(U.prev).nuevaVersion(f.countId, { cambios: 'Otra versión sin firmar la anterior' }))).code).toBe('INFORME_NO_FIRMADO');
    // Lo firmado de la v1 sigue intacto en la base.
    const v1 = (await trx('commercial.inventory_count_reports').where({ count_id: f.countId, version: 1 }).first()) as { estado: string; huella: string };
    expect(v1.estado).toBe('firmado');
    expect(v1.huella).toMatch(/^[0-9a-f]{64}$/);
  }, 90_000);

  it('firmado: el GET devuelve lo firmado aunque el folio cambie después, y dice que difiere', async () => {
    const f = await folioDeLaHoja();
    await ctl(U.cap).firmar(f.countId, { papel: 'capitan' });
    // Después de firmar, alguien cambia el costo de P1 (el contenido vivo ya no es el firmado).
    await trx('commercial.inventory_count_items').where({ id: f.item.P1 }).update({ unit_cost: 101 });
    const i = await ctl(U.sup).informe(f.countId);
    expect(i.resumen.neta).toMatchObject({ valor: { sin_iva: -304 } }); // lo firmado
    expect(i.version).toMatchObject({ medido: true, valor: { estado: 'firmado', difiere_de_lo_firmado: true } });
  }, 60_000);
});
