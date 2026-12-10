/**
 * ⭐⭐ `[ICR.Z0.3]` + `[ICR.Z1.4]` — **Fijar a mano una caja sin equivalencia la deja VERIFICADA**, contra
 * Postgres real, en una transacción que se revierte (mismo arnés que `inventory-count.suma-por-defecto.it.spec.ts`).
 *
 *  1. Fijar a mano (motivo de unidad) crea la presentación `verificado_en_conteo` y `factorVerificado`
 *     la devuelve; con «la caja trae N» explícito, igual (`declarado`).
 *  2. ⛔ Conflicto: una distinta NO pisa a la vigente; la unidad deja de tener factor verificado.
 *  3. ⛔ Un factor del ERP no resuelto (relleno 1, sin testigo de costo) NO cuenta como verificado, y la
 *     tabla rechaza el 1 y el `erp_resuelto` sin testigo (CHECK).
 *  4. El ERP resuelto con testigo sí cuenta; un fijado que lo contradice queda en conflicto con Kepler.
 *  5. ⛔ Lo que no es una conversión no se guarda: otro motivo, total no múltiplo, unidad no pendiente.
 *  6. Granel: la clase de peso sale de la ficha de Kepler; sin ficha, NO MEDIDO.
 *  7. Sin la migración, el renglón se resuelve igual y la respuesta lo DICE (`migracion_pendiente`).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod. Sin la variable se salta
 * y lo DICE. La migración `20261202072439` se aplica DENTRO de la transacción si la base no la trae.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type ResolucionDeRenglon, type SubmitCountDto } from '../inventory-count.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { claseDePeso, factorVerificado, olvidarVocabularioDeKepler, resolverFactorVerificado } from './presentaciones.lectura';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../../database/migrations-newdb/${f}`;
const MIG_Z03 = '20261202072439_icr_z0_3_presentaciones_verificadas_y_desglose_mixto.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z0.3] NO MEDIDO: sin TP_IT_DB las presentaciones verificadas no se ejercen contra base real.');

interface Rechazo { status: number; code: string | null; message: string }

suite('[ICR.Z0.3] presentaciones verificadas al fijar a mano (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let sup = '';
  let ana = '';
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z03' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tk as never, ctx as never, monitor as never);
  };
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string; code?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code : (typeof x.code === 'string' ? x.code : null);
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? err) };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz03_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z03 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** Un almacén con un producto (Kepler dice 300 piezas) y, si se pide, su ficha de Kepler (`kdii`). */
  async function escenario(ficha?: Record<string, unknown>): Promise<{ wh: string; p: string; sku: string }> {
    const s = sufijo();
    const kc = `IP${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRP-${s}`, name: `ICR.Z03 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const sku = `P${s}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z03 p ${s}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 300, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    if (ficha) await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', ...ficha });
    return { wh: w.id as string, p: p.id as string, sku };
  }
  /** Otro almacén con el MISMO producto (Kepler dice 300). */
  async function otroAlmacen(productId: string): Promise<string> {
    const s = sufijo();
    const kc = `IQ${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRQ-${s}`, name: `ICR.Z03 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const { sku } = await trx('catalog.products').where({ id: productId }).first();
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 300, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    return w.id as string;
  }
  /** Abre un folio cíclico sin doble conteo y cuenta `capturas` con la persona `ana`. */
  async function contado(wh: string, p: string, capturas: Partial<SubmitCountDto>[], tipo: 'full' | 'cycle' = 'full'): Promise<{ folio: string; item: string }> {
    const folio = (await svc(sup).openCount({ warehouse_id: wh, type: tipo, ...(tipo === 'cycle' ? { product_ids: [p] } : {}), blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true })).id as string;
    for (const c of capturas) await svc(ana).submitCount(folio, { product_id: p, quantity: 0, capture_kind: 'add', ...c });
    const r = await trx('commercial.inventory_count_items').where({ count_id: folio, product_id: p }).first();
    return { folio, item: r.id as string };
  }
  const fijar = (folio: string, item: string, final_qty: number, extra: Record<string, unknown> = {}) =>
    svc(sup).resolveItem(folio, item, { final_qty, reason_code: 'unidad_costo', ...extra }) as Promise<ResolucionDeRenglon>;
  const presentaciones = (p: string) =>
    trx('commercial.product_presentations').where({ product_id: p }).orderBy('created_at').select('id', 'unit', 'factor', 'origin', 'status', 'method', 'conflicts_with', 'erp_factor', 'verified_by', 'evidence_count_id');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    if (!(await tieneColumna('inventory_counts', 'cut_at'))) await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'capture_kind'))) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    sup = await persona('sup');
    ana = await persona('ana');
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z03 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('7 · ⛔ sin la migración el renglón se resuelve igual y la respuesta dice «migracion_pendiente»', async () => {
    if (await existe('commercial.product_presentations')) {
      console.log('[ICR.Z0.3] la base local ya trae la tabla: el caso «sin migración» NO MEDIDO en esta corrida.');
      return;
    }
    const { wh, p } = await escenario();
    const { folio, item } = await contado(wh, p, [{ quantity: 10, unit: 'CJA' }]);
    const r = await fijar(folio, item, 240);
    expect(r.final_qty).toBe(240);
    expect(r.presentacion).toMatchObject({ guardada: false, estado: 'no_aplica', motivo: 'migracion_pendiente', unidad: 'CJA', factor: 24 });
    expect((await trx('commercial.inventory_count_items').where({ id: item }).first()).status).toBe('resolved');
    await migUp(MIG(MIG_Z03), trx);
  });

  it('(arnés) la migración está aplicada e idempotente', async () => {
    if (!(await existe('commercial.product_presentations'))) await migUp(MIG(MIG_Z03), trx);
    await migUp(MIG(MIG_Z03), trx); // segunda vez: no falla
    expect(await tieneColumna('inventory_count_scan_log', 'presentation_breakdown')).toBe(true);
  });

  it('1 · 10 CJA sin equivalencia, el supervisor fija 240 → presentación verificada en conteo de 24', async () => {
    const { wh, p } = await escenario();
    // CONTROL: antes de fijar no hay factor verificado de la caja.
    expect(await resolverFactorVerificado(trx, p, 'CJA')).toEqual({ verificado: false, motivo: 'sin_dato' });
    const { folio, item } = await contado(wh, p, [{ quantity: 10, unit: 'CJA' }]);
    const r = await fijar(folio, item, 240);
    expect(r.presentacion).toMatchObject({ guardada: true, estado: 'vigente', unidad: 'CJA', factor: 24, metodo: 'derivado_del_total' });
    const filas = await presentaciones(p);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ unit: 'CJA', origin: 'verificado_en_conteo', status: 'vigente', method: 'derivado_del_total', verified_by: sup, evidence_count_id: folio });
    expect(Number(filas[0].factor)).toBe(24);
    expect(await factorVerificado(trx, p, 'cja')).toEqual({ factor: 24, origen: 'verificado_en_conteo', presentacion_id: filas[0].id });
    // Fijar otra vez lo mismo no duplica.
    const r2 = await fijar(folio, item, 240);
    expect(r2.presentacion).toMatchObject({ guardada: false, estado: 'ya_verificada', presentacion_id: filas[0].id });
    expect(await presentaciones(p)).toHaveLength(1);
  });

  it('1b · «la caja trae 18» explícito (con piezas sueltas) → declarado, aunque el total no sea múltiplo', async () => {
    const { wh, p } = await escenario();
    const { folio, item } = await contado(wh, p, [{ quantity: 4, unit: 'CJA' }, { quantity: 5 }]);
    const r = await fijar(folio, item, 4 * 18 + 5 + 3, { presentacion: { unidad: 'cja', factor: 18 }, notes: 'abrí una caja' });
    expect(r.presentacion).toMatchObject({ guardada: true, estado: 'vigente', factor: 18, metodo: 'declarado' });
    expect(await factorVerificado(trx, p, 'CJA')).toMatchObject({ factor: 18, origen: 'verificado_en_conteo' });
  });

  it('2 · ⛔ CONFLICTO: una distinta no pisa a la vigente, y la unidad deja de estar verificada', async () => {
    const { wh, p } = await escenario();
    const a = await contado(wh, p, [{ quantity: 10, unit: 'CJA' }]);
    // Otro folio en OTRO almacén, el MISMO producto, contado ANTES de que se fijara la primera (si se
    // contara después, `submitCount` ya convertiría con la caja verificada —enganche de L— y no
    // quedaría nada sin equivalencia que fijar).
    const b = await contado(await otroAlmacen(p), p, [{ quantity: 10, unit: 'CJA' }]);
    await fijar(a.folio, a.item, 240);
    // Alguien fija 120 por 10 cajas → 12.
    const r = await fijar(b.folio, b.item, 120);
    expect(r.presentacion).toMatchObject({ guardada: true, estado: 'conflicto', factor: 12, factor_que_contradice: 24 });
    const filas = await presentaciones(p);
    expect(filas.map((f) => [f.status, Number(f.factor)])).toEqual([['vigente', 24], ['conflicto', 12]]);
    expect(filas[1].conflicts_with).toBe(filas[0].id);
    expect(await resolverFactorVerificado(trx, p, 'CJA')).toEqual({ verificado: false, motivo: 'en_conflicto' });
    // ⛔ El índice único no deja dos vigentes aunque alguien lo intente por fuera.
    const dup = await rechazo(trx.transaction((sp) => sp('commercial.product_presentations').insert({
      tenant_id: M, product_id: p, unit: 'CJA', factor: 12, origin: 'verificado_por_compras', method: 'declarado', verified_by: sup, status: 'vigente',
    })));
    expect(dup.code).toBe('23505');
  });

  it('3 · ⛔ un factor ERP NO resuelto no es verificado: relleno 1, sin costo, o contradicho; y la tabla lo rechaza', async () => {
    const relleno = await escenario({ c83: 'CJA', c84: 1, c77: '10', c79: 10 });
    expect(await resolverFactorVerificado(trx, relleno.p, 'CJA')).toEqual({ verificado: false, motivo: 'erp_sin_testigo' });
    const sinCosto = await escenario({ c83: 'CJA', c84: 24 });
    expect(await resolverFactorVerificado(trx, sinCosto.p, 'CJA')).toEqual({ verificado: false, motivo: 'erp_sin_testigo' });
    const contradicho = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 120 });
    expect(await resolverFactorVerificado(trx, contradicho.p, 'CJA')).toEqual({ verificado: false, motivo: 'erp_en_disputa' });
    // La tabla: el 1 no entra; `erp_resuelto` sin el método y la nota de su testigo no entra.
    const uno = await rechazo(trx.transaction((sp) => sp('commercial.product_presentations').insert({
      tenant_id: M, product_id: relleno.p, unit: 'CJA', factor: 1, origin: 'verificado_en_conteo', method: 'declarado', verified_by: sup,
    })));
    expect(uno.code).toBe('23514');
    const erpComoVerificado = await rechazo(trx.transaction((sp) => sp('commercial.product_presentations').insert({
      tenant_id: M, product_id: relleno.p, unit: 'CJA', factor: 24, origin: 'erp_resuelto', method: 'declarado', verified_by: sup,
    })));
    expect(erpComoVerificado.code).toBe('23514');
    const sinQuien = await rechazo(trx.transaction((sp) => sp('commercial.product_presentations').insert({
      tenant_id: M, product_id: relleno.p, unit: 'CJA', factor: 24, origin: 'verificado_en_conteo', method: 'declarado',
    })));
    expect(sinQuien.code).toBe('23514');
    expect(await presentaciones(relleno.p)).toHaveLength(0);
  });

  it('4 · el ERP resuelto con testigo de costo cuenta; un fijado que lo contradice queda en conflicto con Kepler', async () => {
    const { wh, p } = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    expect(await factorVerificado(trx, p, 'CJA')).toEqual({ factor: 24, origen: 'erp_resuelto', presentacion_id: null });
    expect(await factorVerificado(trx, p, 'PZA')).toEqual({ factor: 1, origen: 'nativa', presentacion_id: null });
    // ⛔ CONTROL: nada se copió a la tabla (se LEE de la vista).
    expect(await presentaciones(p)).toHaveLength(0);
    // Unidad que el catálogo del PRODUCTO no conoce → el conteo la guarda sin equivalencia y el supervisor fija 12 por paquete.
    // `[ICR.R1.1]` Era «BULTO», que no es un rótulo de Kepler: desde la lista cerrada se rechaza (`unidad-de-la-lista.it.spec.ts`).
    // PAQ sí es de Kepler —otra ficha lo trae— y este producto no lo tiene: sigue probando lo mismo.
    await escenario({ c83: 'PAQ', c84: 6 });
    olvidarVocabularioDeKepler();
    const { folio, item } = await contado(wh, p, [{ quantity: 10, unit: 'PAQ' }]);
    expect((await fijar(folio, item, 120)).presentacion).toMatchObject({ estado: 'vigente', unidad: 'PAQ', factor: 12 });
    // Ahora contra Kepler: otro producto con caja 24 resuelta y alguien la fija en 12.
    // (Hoy `submitCount` no consulta la escalera: la caja queda sin equivalencia. Cuando se enchufe
    //  `factorVerificado`, este renglón ya no quedará sin equivalencia y el caso lo dirá abajo.)
    const k = await escenario({ c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    const c = await contado(k.wh, k.p, [{ quantity: 10, unit: 'CJA' }]);
    const renglon = await trx('commercial.inventory_count_items').where({ id: c.item }).first();
    if (renglon.count_1_factor != null) {
      // El conteo ya convirtió la caja con un factor (catálogo/ERP): no hay renglón sin equivalencia que fijar.
      console.log(`[ICR.Z0.3] caso «contra Kepler» por resolveItem NO MEDIDO: el conteo convirtió la caja con ${renglon.count_1_factor}.`);
      return;
    }
    const r = await fijar(c.folio, c.item, 120);
    expect(r.presentacion).toMatchObject({ guardada: true, estado: 'conflicto_con_kepler', factor: 12, factor_que_contradice: 24 });
    expect(await resolverFactorVerificado(trx, k.p, 'CJA')).toEqual({ verificado: false, motivo: 'en_conflicto' });
  });

  it('5 · ⛔ lo que no es una conversión no se guarda', async () => {
    const { wh, p } = await escenario();
    const { folio, item } = await contado(wh, p, [{ quantity: 10, unit: 'CJA' }]);
    // Otro motivo: el total es una decisión, no una equivalencia.
    expect((await svc(sup).resolveItem(folio, item, { final_qty: 240, reason_code: 'dañado' })).presentacion)
      .toMatchObject({ guardada: false, estado: 'no_aplica', motivo: 'motivo_no_es_de_unidad' });
    // Total que no es múltiplo.
    expect((await fijar(folio, item, 237)).presentacion).toMatchObject({ guardada: false, motivo: 'factor_no_entero' });
    // Factor 1 (el total igual a las cajas).
    expect((await fijar(folio, item, 10)).presentacion).toMatchObject({ guardada: false, motivo: 'factor_no_mayor_a_1' });
    // Unidad explícita que nadie contó sin equivalencia → 400.
    const noPend = await rechazo(fijar(folio, item, 240, { presentacion: { unidad: 'PAQ', factor: 24 } }));
    expect(noPend).toMatchObject({ status: 400, code: 'PRESENTACION_NO_PENDIENTE' });
    // Factor 1 explícito → 400 antes de tocar nada.
    const uno = await rechazo(fijar(folio, item, 240, { presentacion: { unidad: 'CJA', factor: 1 } }));
    expect(uno).toMatchObject({ status: 400, code: 'PRESENTACION_INVALIDA' });
    expect(await presentaciones(p)).toHaveLength(0);
  });

  it('5b · ⛔ un renglón CON equivalencia no crea presentación (y lo dice si se la mandan)', async () => {
    const { wh, p } = await escenario();
    const { folio, item } = await contado(wh, p, [{ quantity: 250 }], 'cycle');
    await svc(sup).computeDiscrepancies(folio);
    const st = (await trx('commercial.inventory_count_items').where({ id: item }).first()).status;
    if (st !== 'discrepancy' && st !== 'resolved') {
      console.log(`[ICR.Z0.3] caso 5b NO MEDIDO: el renglón quedó en '${st}' (no se pudo calcular la discrepancia en la base local).`);
      return;
    }
    const r = await fijar(folio, item, 250, { presentacion: { unidad: 'CJA', factor: 24 } });
    expect(r.presentacion).toMatchObject({ guardada: false, motivo: 'renglon_con_equivalencia' });
    expect(await presentaciones(p)).toHaveLength(0);
  });

  it('6 · granel: la clase de peso sale de la ficha de Kepler; sin ficha, NO MEDIDO', async () => {
    const kilo = await escenario({ c11: 'KG' });
    expect(await claseDePeso(trx, kilo.p)).toEqual({ medido: true, clase: 'peso_kilo', unidad_base: 'KG' });
    expect(await factorVerificado(trx, kilo.p, 'KGS')).toEqual({ factor: 1, origen: 'nativa', presentacion_id: null });
    const bolsa = await escenario({ c11: '500', c80: 'KG', c81: 2, c77: '8.30', c78: 16.6 });
    expect(await claseDePeso(trx, bolsa.p)).toEqual({ medido: true, clase: 'peso_gramaje', unidad_base: '500' });
    expect(await factorVerificado(trx, bolsa.p, 'KG')).toEqual({ factor: 2, origen: 'erp_resuelto', presentacion_id: null });
    const sinFicha = await escenario();
    expect(await claseDePeso(trx, sinFicha.p)).toEqual({ medido: false, motivo: 'sin_ficha_en_kepler' });
  });
});
