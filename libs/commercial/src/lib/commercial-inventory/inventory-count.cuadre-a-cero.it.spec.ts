/**
 * ⭐⭐ `[ICR.Z1.1]` `[ICR.Z1.8]` `[ICR.Z1.9]` `[ICR.Z1.10]` **El cierre del inventario TOTAL con cuadre a
 * cero**, contra Postgres real (transacción revertida). Mismo arnés que
 * `inventory-count.escrituras.it.spec.ts` (léelo ahí): `TP_IT_DB` LOCAL, nunca prod (se compara el
 * `system_identifier`), un SAVEPOINT por llamada del servicio, todo se revierte en `afterAll`.
 *
 * Qué fija (plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`, etapas 0, 6 y 7; decisión del PM del 2-dic):
 *  1. Todo folio `full` (cualquier ritmo, decisión del PM del 2-dic). Un cíclico conserva «un no contado NO es cero».
 *  2. Sin acta de cobertura firmada → no se reconcilia y NADA pasa a cero.
 *  3. Con acta: lo no contado pasa a 0 con causa; el ajuste es `final − foto` (negativos incluidos:
 *     contado en 5 con foto −3 → +8).
 *  4. Toda diferencia lleva causa del catálogo cerrado (400 al resolver, 409 al cerrar).
 *  5. Segregación y segunda firma por monto; lo aprobado no se edita; contraajuste ligado.
 *  6. ⛔ El cierre NO escribe existencia (`commercial.stock` ni su libro), y no se aplica dos veces.
 *
 * El acta de cobertura es contrato del agente C: acá se STUBEA `actaDeCoberturaFirmada` (un `Set` de
 * folios firmados), salvo en el bloque que prueba el lector real.
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type OpenCountDto, type SubmitCountDto } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { CAUSAS_DE_DIFERENCIA, CAUSAS_RAIZ, TABLA_ACTA_DE_COBERTURA, type LecturaDelActa } from './cuadre-a-cero';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
const MIG_Z1 = '20261202000700_icr_z1_causas_aprobacion_y_contraajuste.js';

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1] NO MEDIDO: sin TP_IT_DB el cierre del inventario total no se ejerce contra base real.');

interface ProdDef { key: string; erp?: number | null; ubicado?: boolean }
interface Esc { wh: string; kc: string; p: Record<string, string>; sku: Record<string, string> }
interface Rechazo { status: number; message: string; code: string | null }
/** Lo que devuelve el cierre de un inventario total (la rama `cuadre_a_cero` de `reconcile`). */
type CierreTotal = Extract<Awaited<ReturnType<InventoryCountService['reconcile']>>, { regla: 'cuadre_a_cero' }>;

suite('[ICR.Z1] El cierre del inventario total (cuadre a cero), contra Postgres real', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  /** `sup` abre/calcula/resuelve · `ana`,`beto` cuentan · `rec` reconcilia · `apr` da la segunda firma. */
  const U: Record<'ana' | 'beto' | 'sup' | 'rec' | 'apr', string> = { ana: '', beto: '', sup: '', rec: '', apr: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /** Los folios con acta de cobertura firmada (el stub del contrato con C). */
  const actas = new Set<string>();
  // Sin `import ... from 'vitest'` (check:spec-vivo): el tipo sale del `vi` global.
  let stubActa: ReturnType<typeof vi.spyOn> | null = null;

  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z1' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tk as never, ctx as never, monitor as never);
  };
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, message: String(x.message ?? err), code };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz1_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z1 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** Un almacén con productos; `ubicado` los asegura en la siembra aunque el ERP los dé en ≤ 0. */
  async function escenario(prods: ProdDef[]): Promise<Esc> {
    const s = sufijo();
    const kc = `IZ${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRZ-${s}`, name: `ICR.Z1 almacén ${s}`, kepler_code: kc })
      .returning('id');
    const e: Esc = { wh: w.id as string, kc, p: {}, sku: {} };
    let bin: string | null = null;
    for (const [i, def] of prods.entries()) {
      const sku = `Z${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z1 ${def.key} ${s}`, sku }).returning('id');
      e.p[def.key] = p.id as string;
      e.sku[def.key] = sku;
      if (def.erp != null)
        await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: def.erp, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      if (def.ubicado) {
        if (!bin) {
          const [b] = await trx('commercial.warehouse_bins')
            .insert({ tenant_id: M, warehouse_id: e.wh, code: 'BA991', familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: 99, nivel: 1, estado: 'activa' })
            .returning('id');
          bin = b.id as string;
        }
        await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: e.wh, product_id: p.id, bin_id: bin, presentacion: 1, papel: 'exhibicion_tienda' });
      }
    }
    return e;
  }

  const abrir = (e: Esc, extra: Partial<OpenCountDto> = {}) =>
    svc(U.sup).openCount({ warehouse_id: e.wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, ...extra });
  const contar = (folio: string, uid: string, productId: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    svc(uid).submitCount(folio, { product_id: productId, quantity, ...extra });
  const segundaVuelta = (folio: string) => trx('commercial.inventory_count_items').where({ count_id: folio }).first()
    .then(() => trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: 2 }));
  async function renglones(folio: string): Promise<Record<string, Record<string, unknown>>> {
    const filas = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('*');
    return Object.fromEntries(filas.map((f: Record<string, unknown>) => [String(f['product_id']), f]));
  }
  const folioRow = (folio: string) => trx('commercial.inventory_counts').where({ id: folio }).first();
  const num = (v: unknown) => (v == null ? null : Number(v));

  /**
   * Abre un total trimestral, fija la FOTO de cada producto (la siembra de la foto con negativos es
   * del agente B: acá se escribe directo `expected_qty`, que es lo que su siembra deja) y cuenta las
   * dos vueltas ciegas: Ana la primera, Beto la segunda.
   */
  /** `[ICR.R3b]` El supervisor terminó de contar: el folio pasa a revisión. Desde R3b (D25) sólo de ahí se concilia. */
  const aRevision = (folio: string) => trx('commercial.inventory_counts').where({ id: folio, status: 'counting' }).update({ status: 'review' });
  /** [ICR.R3c] Corre fn con el folio puesto en revisión A MANO y lo deshace: para probar la barrera que va detrás del estado. */
  const enRevision = async <T>(folio: string, fn: () => Promise<T>): Promise<T> => {
    await trx.raw('SAVEPOINT r3c_en_revision');
    await aRevision(folio);
    const r = await fn();
    await trx.raw('ROLLBACK TO SAVEPOINT r3c_en_revision');
    return r;
  };

  async function folioTotal(fotos: Record<string, number>, cuentas: Record<string, number>, extra: Partial<OpenCountDto> = {}) {
    const e = await escenario(Object.entries(fotos).map(([key, erp]) => ({ key, erp, ubicado: true })));
    const r = await abrir(e, extra);
    for (const [k, foto] of Object.entries(fotos))
      await trx('commercial.inventory_count_items').where({ count_id: r.id, product_id: e.p[k] }).update({ expected_qty: foto });
    for (const [k, q] of Object.entries(cuentas)) await contar(r.id, U.ana, e.p[k], q);
    await segundaVuelta(r.id);
    for (const [k, q] of Object.entries(cuentas)) await contar(r.id, U.beto, e.p[k], q);
    return { e, folio: r.id, folioTxt: r.folio };
  }
  const itemId = async (folio: string, productId: string) => String((await renglones(folio))[productId].id);
  const sinTocarExistencia = async (e: Esc, folio: string) => {
    expect(await trx('commercial.stock').where({ warehouse_id: e.wh }).select('id')).toHaveLength(0);
    expect(await trx('commercial.stock_movements').where({ reference_id: folio }).select('id')).toHaveLength(0);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    const tieneUnitSource = (await trx.raw(
      `SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_scan_log' AND column_name='unit_source'`)).rows.length > 0;
    if (!tieneUnitSource) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    // La foto con negativos que siembra el folio total (`[ICR.Z0.1]`): el arnés del agente B crea las
    // vistas del corte con el SELECT de su propia migración, dentro de la transacción.
    const creadas = await asegurarVistasDelCorte(trx);
    if (creadas.length) console.log(`[ICR.Z1] vistas del corte creadas en la transacción: ${creadas.join(', ')}`);
    // La captura que suma y se deshace (agente F, `[ICR.Z1.14]`): la usa el pliegue de SIN_EQUIVALENCIA.
    const tieneKind = (await trx.raw(
      `SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_scan_log' AND column_name='capture_kind'`)).rows.length > 0;
    if (!tieneKind) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    // La migración de esta entrega: se aplica DENTRO de la transacción (DDL idempotente) y se revierte.
    if (!(await existe('commercial.inventory_variance_causes'))) await migUp(MIG(MIG_Z1), trx);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    if (!(await existe('analytics.v_erp_unit_cost'))) {
      await trx.raw(
        `CREATE VIEW analytics.v_erp_unit_cost AS
           SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario
            WHERE false`);
    }
    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z1 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  beforeEach(() => {
    stubActa = vi.spyOn(InventoryCountService.prototype, 'actaDeCoberturaFirmada').mockImplementation(
      async (_t: Knex.Transaction, id: string): Promise<LecturaDelActa> => (actas.has(id)
        ? { firmada: true, firmada_por: U.sup, firmada_en: new Date().toISOString() }
        : { firmada: false, medida: true, motivo: 'El acta de cobertura de este folio no está firmada.' }),
    );
  });
  afterEach(() => { stubActa?.mockRestore(); stubActa = null; });

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('1 · la regla y el acta', () => {
    it('⛔ NEGATIVA: total SIN acta firmada → no reconcilia, NADA pasa a cero y «calcular» NO lo saca de conteo', async () => {
      const { e, folio } = await folioTotal({ p: 10, nadie: 4 }, { p: 10 });
      // `[ICR.Z1.6]` «Calcular» era la puerta lateral de `advancePass`: pasaba el total a revisión
      // sin acta. Ahora el mismo 409 que `advancePass`, y el folio sigue contándose.
      const calc = await rechazo(svc(U.sup).computeDiscrepancies(folio));
      expect(calc.status).toBe(409);
      expect(calc.code).toBe('ACTA_DE_COBERTURA_SIN_FIRMAR');
      expect((await folioRow(folio)).status).toBe('counting');
      expect((await renglones(folio))[e.p['nadie']].final_qty).toBeNull();

      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      expect(r.code).toBe('TRANSICION_NO_PERMITIDA'); // [ICR.R3c] (D25) primero frena el estado: el folio se cuenta
      // …y puesto en revisión a mano, el acta frena igual (la barrera de atrás).
      expect((await enRevision(folio, () => rechazo(svc(U.rec).reconcile(folio)))).code).toBe('ACTA_DE_COBERTURA_FALTA');
      expect((await renglones(folio))[e.p['nadie']].final_qty).toBeNull();
      expect((await folioRow(folio)).status).not.toBe('reconciled');
      await sinTocarExistencia(e, folio);

      // El avance publica el MISMO bloqueo (una definición): sin acta, el sin_contar sigue.
      const prog = await svc(U.sup).getProgress(folio);
      const codigos = (prog.bloqueos as { code: string }[]).map((b) => b.code);
      expect(codigos).toContain('sin_acta_de_cobertura');
      expect(codigos).toContain('sin_contar');
      expect(prog.puede_reconciliar).toBe(false);
    });

    it('⭐ con acta: lo no contado pasa a 0 con su causa; el ajuste es final − foto, negativos incluidos (5 − (−3) = 8)', async () => {
      const { e, folio, folioTxt } = await folioTotal(
        { igual: 7, negContado: -3, negNoContado: -2, posNoContado: 4, ceroNoContado: 0 },
        { igual: 7, negContado: 5 },
      );
      // Antes del acta: el contado con diferencia necesita su causa (sobrante encontrado).
      await svc(U.sup).resolveItem(folio, await itemId(folio, e.p['negContado']), { final_qty: 5, reason_code: 'encontrado' });
      actas.add(folio);

      const c = await svc(U.sup).computeDiscrepancies(folio);
      expect(c.pasan_a_cero).toBe(3);
      const it = await renglones(folio);
      expect(num(it[e.p['negNoContado']].final_qty)).toBe(0);
      expect(it[e.p['negNoContado']].reason_code).toBe('negativo_kepler');
      expect(it[e.p['posNoContado']].reason_code).toBe('no_encontrado_recuento');
      expect(it[e.p['posNoContado']].resolved_by).toBeNull(); // lo resolvió el sistema
      // Foto 0 y no contado: final 0, ajuste 0 — no necesita causa.
      expect(num(it[e.p['ceroNoContado']].final_qty)).toBe(0);
      expect(it[e.p['ceroNoContado']].reason_code).toBeNull();
      // Recalcular no lo vuelve a tocar (idempotente).
      expect((await svc(U.sup).computeDiscrepancies(folio)).pasan_a_cero).toBe(0);

      // Sin costo en la base de prueba ⇒ valor desconocido ⇒ pide segunda firma (lado seguro).
      await svc(U.apr).approveAdjustment(folio, { notes: 'revisado contra el acta' });
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      expect(r).toMatchObject({ status: 'reconciled', folio: folioTxt, regla: 'cuadre_a_cero', pasan_a_cero: 0, escribe_existencia: false });
      expect(r.aprobacion?.approved_by).toBe(U.apr);
      expect(r.umbral_aprobacion?.estado).toBe('sin_definir');

      const fin = await renglones(folio);
      expect(num(fin[e.p['negContado']].variance)).toBe(8);
      expect(num(fin[e.p['negNoContado']].variance)).toBe(2);
      expect(num(fin[e.p['posNoContado']].variance)).toBe(-4);
      expect(num(fin[e.p['ceroNoContado']].variance)).toBe(0);
      expect(num(fin[e.p['igual']].variance)).toBe(0);
      // Todas estas causas AJUSTAN: lo que va a Kepler es la diferencia entera.
      expect(num(fin[e.p['negContado']].adjustment_qty)).toBe(8);
      expect(num(fin[e.p['negNoContado']].adjustment_qty)).toBe(2);
      expect(num(fin[e.p['posNoContado']].adjustment_qty)).toBe(-4);
      expect(r.net_delta).toBe(6); // 8 + 2 − 4
      expect(r.items_adjusted).toBe(3);
      // ⛔ Principio 5: la existencia de la Suite NO se toca.
      await sinTocarExistencia(e, folio);
    });

    it('⭐ un total ADHOC (como lo abre la pantalla, sin ritmo) también cierra con cuadre a cero', async () => {
      const { e, folio } = await folioTotal({ p: 10, nadie: 4 }, { p: 10 }, { ritmo: 'adhoc' });
      // Sin acta, no (y nada pasa a cero)…
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.code).toBe('TRANSICION_NO_PERMITIDA'); // [ICR.R3c] (D25) primero frena el estado: el folio se cuenta
      // …y puesto en revisión a mano, el acta frena igual (la barrera de atrás).
      expect((await enRevision(folio, () => rechazo(svc(U.rec).reconcile(folio)))).code).toBe('ACTA_DE_COBERTURA_FALTA');
      expect((await renglones(folio))[e.p['nadie']].final_qty).toBeNull();
      // …con acta, lo no contado pasa a 0 con su causa.
      actas.add(folio);
      expect((await svc(U.sup).computeDiscrepancies(folio)).pasan_a_cero).toBe(1);
      expect((await renglones(folio))[e.p['nadie']]).toMatchObject({ reason_code: 'no_encontrado_recuento' });
    });

    it('⭐ (integración) lo que nadie contó y pasó a cero admite CORREGIR SU CAUSA, nunca su cantidad', async () => {
      const { e, folio } = await folioTotal({ p: 10, nadie: 6 }, { p: 10 });
      const iNadie = await itemId(folio, e.p['nadie']);
      // ⛔ Antes del acta sigue sin cantidad: «nadie contó» (no se le fija nada, ni la causa).
      const antes = await rechazo(svc(U.sup).resolveItem(folio, iNadie, { final_qty: 0, reason_code: 'merma' }));
      expect(antes.status).toBe(409);
      expect(antes.message).toMatch(/Nadie contó este artículo/);
      actas.add(folio);
      expect((await svc(U.sup).computeDiscrepancies(folio)).pasan_a_cero).toBe(1);
      expect((await renglones(folio))[e.p['nadie']]).toMatchObject({ reason_code: 'no_encontrado_recuento' });
      // ⛔ NEGATIVA: otra cantidad no — habría que contarlo.
      const otra = await rechazo(svc(U.sup).resolveItem(folio, iNadie, { final_qty: 3, reason_code: 'merma' }));
      expect(otra).toMatchObject({ status: 409, code: 'SOLO_CAUSA_EN_NO_CONTADO' });
      // ⛔ NEGATIVA: sin causa tampoco (es lo único que se viene a cambiar).
      expect((await rechazo(svc(U.sup).resolveItem(folio, iNadie, { final_qty: 0 }))).code).toBe('CAUSA_OBLIGATORIA');
      // ⭐ La causa sí: la cantidad se queda en 0 y la diferencia no cambia.
      const ok = await svc(U.sup).resolveItem(folio, iNadie, { final_qty: 0, reason_code: 'merma' });
      expect(ok).toMatchObject({ ok: true, final_qty: 0, variance: -6, reason_code: 'merma' });
      const fila = (await renglones(folio))[e.p['nadie']];
      expect(fila).toMatchObject({ reason_code: 'merma', status: 'resolved' });
      expect(num(fila.final_qty)).toBe(0);
      expect(fila.count_1).toBeNull();
    });

    it('⭐ `[ICR.Z0.8]` (integración) el cierre completa el mapa con lo ENCONTRADO; lo que no se encontró no se quita solo', async () => {
      const { e, folio } = await folioTotal({ p: 10, nadie: 4 }, { p: 10 });
      const conOrigen = (await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.bin_assignments') AND attname = 'origin' AND NOT attisdropped) AS ok`)).rows[0].ok;
      const conNivel = (await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('commercial.inventory_count_scan_log') AND attname = 'bin_id' AND NOT attisdropped) AS ok`)).rows[0].ok;
      const ba991 = String((await trx('commercial.warehouse_bins').where({ warehouse_id: e.wh, code: 'BA991' }).first('id')).id);
      if (conNivel) {
        // «p» se encontró también en otro nivel del mismo rack (BA992), donde no estaba asignado.
        const [b2] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: e.wh, code: 'BA992', familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: 99, nivel: 2, estado: 'activa' })
          .returning('id');
        const it = await itemId(folio, e.p['p']);
        await trx('commercial.inventory_count_scan_log').insert({
          tenant_id: M, count_id: folio, scan_uuid: trx.raw('gen_random_uuid()'), item_id: it, slot: 'count_2', applied_by: U.beto,
          applied_at: trx.raw(`now() + interval '1 hour'`), quantity: 3, quantity_native: 3, aisle_id: ba991, bin_id: b2.id, capture_kind: 'add',
        });
      }
      actas.add(folio);
      await svc(U.sup).computeDiscrepancies(folio);
      await svc(U.apr).approveAdjustment(folio);
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      if (conOrigen) {
        expect(r.mapa).toMatchObject({ medido: true });
        if (r.mapa.medido && conNivel) expect(r.mapa.agregadas + r.mapa.ya_estaban + r.mapa.no_agregables).toBeGreaterThanOrEqual(1);
      } else {
        expect(r.mapa).toMatchObject({ medido: false });
      }
      // ⛔ «nadie» no se encontró: su asignación se PROPONE quitar, pero el cierre no la toca.
      const asig = await trx('commercial.bin_assignments').where({ warehouse_id: e.wh, product_id: e.p['nadie'] }).first('deleted_at');
      expect(asig.deleted_at).toBeNull();
    });

    it('⭐ `[ICR.Z0.5]` (integración) el cierre valúa SÓLO con costo usable; el contradicho queda «sin costo confiable», nunca su $949.25', async () => {
      const { e, folio } = await folioTotal({ bien: 10, caja: 10 }, { bien: 8, caja: 9 });
      // La vista de O, sustituida DENTRO de la transacción por sus dos respuestas conocidas.
      await trx.raw('SAVEPOINT costo_z05');
      try {
        if (await existe('analytics.v_inventory_unit_cost')) await trx.raw('ALTER VIEW analytics.v_inventory_unit_cost RENAME TO v_inventory_unit_cost_real_z05');
        // ⛔ El renglón no usable trae su número crudo (949.25) a propósito: el candado es `usable`, no que venga NULL.
        // DDL no admite parámetros: los uuid van como literales (validados).
        const u = (x: string): string => { if (!/^[0-9a-f-]{36}$/i.test(x)) throw new Error('uuid'); return `'${x}'::uuid`; };
        await trx.raw(
          `CREATE VIEW analytics.v_inventory_unit_cost AS
             SELECT ${u(M)} AS tenant_id, ${u(e.wh)} AS warehouse_id, ${u(e.p['bien'])} AS product_id, 12.49::numeric AS costo_unitario,
                    true AS usable, 'confirmado_por_compra'::text AS veredicto, NULL::text AS motivo, 'kdik.c16'::text AS fuente
             UNION ALL
             SELECT ${u(M)}, ${u(e.wh)}, ${u(e.p['caja'])}, 949.25::numeric, false, 'kepler_incoherente',
                    'Kepler guarda 949.25: no cae en ningún peldaño de la ficha (costo de caja puesto a la pieza).', NULL`);
        const { costosDelInventario } = await import('./costo-del-inventario');
        const c = await costosDelInventario(trx, e.wh, [e.p['bien'], e.p['caja']]);
        expect(c.get(e.p['bien'])).toMatchObject({ usable: true, costo: 12.49 });
        expect(c.get(e.p['caja'])).toMatchObject({ usable: false, costo: null, veredicto: 'kepler_incoherente' });
        // Causas para cerrar (las dos son merma).
        for (const k of ['bien', 'caja'])
          await svc(U.sup).resolveItem(folio, await itemId(folio, e.p[k]), { final_qty: k === 'bien' ? 8 : 9, reason_code: 'merma' });
        actas.add(folio);
        const ap = await svc(U.apr).approveAdjustment(folio);
        // ⛔ NEGATIVA: el contradicho NO suma (ni $949.25 ni $0): sólo 2 × 12.49 = 24.98, y queda 1 sin costo.
        expect(ap.valor_abs).toBeCloseTo(24.98, 2);
        expect(ap.sin_costo_con_ajuste).toBe(1);
        await aRevision(folio);
        const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
        expect(r.items_sin_costo).toBe(1);
        expect(r.costo_resolver).toContain('v_inventory_unit_cost');
        const fin = await renglones(folio);
        expect(num(fin[e.p['bien']].unit_cost)).toBeCloseTo(12.49, 4);
        expect(fin[e.p['caja']].unit_cost).toBeNull();
      } finally {
        await trx.raw('ROLLBACK TO SAVEPOINT costo_z05');
      }
    });

    it('⛔ (integración) un TOTAL no siembra los códigos de promoción (línea «PROMOCIONES MKT», 341): se corrigen en Kepler', async () => {
      const e = await escenario([{ key: 'normal', erp: 7 }, { key: 'promo', erp: 30 }]);
      if (!(await existe('analytics.v_erp_product_lines'))) {
        await migUp(MIG('20261122232136_pq144_v_erp_product_lines.js'), trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      }
      // La ficha de Kepler: «promo» es de la línea 341 (código virtual «2 TIPITIN = GRATIS 1 WAFER»).
      await trx('kepler_ods.kdii').insert({ sucursal: e.kc, c1: e.sku['promo'], c2: '2 TIPITIN = GRATIS 1 WAFER', c3: 341 });
      await trx('kepler_ods.kdii').insert({ sucursal: e.kc, c1: e.sku['normal'], c2: 'Normal', c3: 100 });
      const { id: folio } = await abrir(e, { ritmo: 'adhoc' });
      const filas = await renglones(folio);
      expect(filas[e.p['normal']], 'CONTROL: lo normal sí se siembra').toBeDefined();
      expect(filas[e.p['promo']], 'el código de promoción NO se siembra').toBeUndefined();
      // ⛔ NEGATIVA: un CÍCLICO no se toca (la regla es del total). (Uno abierto por almacén: se cancela el total.)
      await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' });
      const { id: ciclico } = await abrir(e, { type: 'cycle', ritmo: 'adhoc', product_ids: Object.values(e.p) });
      expect((await renglones(ciclico))[e.p['promo']]).toBeDefined();
    });

    it('⭐ `[ICR.Z1.7]` (integración) lo contado en un anaquel AJENO no entra al cuadre: 8 contados, 5 ajenos → el ajuste (y E) usan 3', async () => {
      if (!(await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='warehouse_bins' AND column_name='inventory_class'`)).rows.length) {
        await migUp(MIG('20261202072156_icr_z1_7_tipo_de_ubicacion_para_el_inventario.js'), trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      }
      const { e, folio } = await folioTotal({ p: 0, otro: 4 }, { otro: 4 });
      const venta = String((await trx('commercial.warehouse_bins').where({ warehouse_id: e.wh, code: 'BA991' }).first('id')).id);
      const [aj] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code: 'BA981', familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: 98, nivel: 1, estado: 'activa', inventory_class: 'ajeno' })
        .returning('id');
      const ajeno = String(aj.id);
      const it = await itemId(folio, e.p['p']);
      // Las dos vueltas: 3 en el anaquel de venta + 5 en el ajeno (consignación) = 8, por personas distintas.
      const cap = async (slot: string, por: string, rack: string, q: number, h: number): Promise<void> => {
        await trx('commercial.inventory_count_scan_log').insert({
          tenant_id: M, count_id: folio, scan_uuid: trx.raw('gen_random_uuid()'), item_id: it, slot, applied_by: por,
          applied_at: trx.raw(`now() + make_interval(hours => ?)`, [h]), quantity: q, quantity_native: q, aisle_id: rack, capture_kind: 'add',
        });
      };
      await cap('count_1', U.ana, venta, 3, 1); await cap('count_1', U.ana, ajeno, 5, 1);
      await cap('count_2', U.beto, venta, 3, 2); await cap('count_2', U.beto, ajeno, 5, 2);
      await trx('commercial.inventory_count_items').where({ id: it })
        .update({ count_1: 8, count_2: 8, counted_by_1: U.ana, counted_by_2: U.beto, final_qty: 8, status: 'resolved', reason_code: 'encontrado', resolved_by: U.sup });
      actas.add(folio);
      await svc(U.apr).approveAdjustment(folio);
      await aRevision(folio);
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      const fin = (await renglones(folio))[e.p['p']];
      expect(num(fin.final_qty)).toBe(8); // lo contado se conserva…
      expect(num(fin.variance)).toBe(3); // …pero el ajuste es lo que ENTRA al cuadre: 3 − 0
      expect(num(fin.adjustment_qty)).toBe(3);
      expect(r.tipo_de_ubicacion).toMatchObject({ medido: true });
      if (r.tipo_de_ubicacion.medido) expect(r.tipo_de_ubicacion.fuera_del_ajuste).toEqual([{ item_id: it, product_id: e.p['p'], ajeno: 5, transito: 0 }]);
      // ⭐ E toma adjustment_qty: su lote de entradas lleva 3, no 8.
      const { AjusteKeplerService } = await import('./ajuste-kepler/ajuste-kepler.service');
      const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
      const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: U.rec, username: 'icr-z17' }) };
      const sink = { disponible: async () => false, entregar: async () => ({ estado: 'rechazada' as const, motivo: 'prueba' }) };
      const resumen = await new AjusteKeplerService(tk as never, ctx as never, sink as never).resumen(folio);
      const linea = resumen.lotes.flatMap((l) => (l.detalle ?? []).map((d) => ({ doc: l.documento, ...d }))).find((d) => d.product_id === e.p['p']);
      expect(linea).toMatchObject({ doc: 'N-A-30', cantidad: 3 });
    });

    it('⛔ NEGATIVA: un CÍCLICO conserva «un no contado NO es cero» aunque haya acta', async () => {
      const e = await escenario([{ key: 'p', erp: 10, ubicado: true }, { key: 'nadie', erp: 4, ubicado: true }]);
      const { id: folio } = await abrir(e, { type: 'cycle', ritmo: 'adhoc', product_ids: Object.values(e.p) });
      await contar(folio, U.ana, e.p['p'], 10);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 10);
      actas.add(folio);
      const c = await svc(U.sup).computeDiscrepancies(folio);
      expect(c).not.toHaveProperty('pasan_a_cero');
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      expect(r.message).toMatch(/un no-contado NO se trata como cero/);
      expect((await renglones(folio))[e.p['nadie']].final_qty).toBeNull();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('2 · la causa (catálogo cerrado)', () => {
    it('⛔ NEGATIVA: una diferencia sin causa → 400 al resolver y 409 al cerrar; `otro` no vale; con causa del catálogo pasa', async () => {
      const { e, folio } = await folioTotal({ a: 10, b: 6 }, { a: 8, b: 6 });
      actas.add(folio);
      const ia = await itemId(folio, e.p['a']);
      // c1 = c2 = 8 se resolvió solo, con diferencia −2 y SIN causa: el cierre lo frena.
      expect((await renglones(folio))[e.p['a']].status).toBe('resolved');
      await aRevision(folio); // [ICR.R3c] (D25) desde revisión: lo que se prueba es la causa, no el estado
      const cierre = await rechazo(svc(U.rec).reconcile(folio));
      expect(cierre.status).toBe(409);
      expect(cierre.message).toMatch(/diferencia\(s\) sin causa/);

      const sinCausa = await rechazo(svc(U.sup).resolveItem(folio, ia, { final_qty: 8 }));
      expect(sinCausa.status).toBe(400);
      expect(sinCausa.code).toBe('CAUSA_OBLIGATORIA');
      const otro = await rechazo(svc(U.sup).resolveItem(folio, ia, { final_qty: 8, reason_code: 'otro' }));
      expect(otro.status).toBe(400);
      expect(otro.code).toBe('CAUSA_NO_VALE_EN_TOTAL');
      expect((await renglones(folio))[e.p['a']].reason_code).toBeNull();

      // CONTROL: con causa del catálogo pasa, y el cierre ya no la pide.
      await svc(U.sup).resolveItem(folio, ia, { final_qty: 8, reason_code: 'merma' });
      const prog = await svc(U.sup).getProgress(folio);
      expect((prog.bloqueos as { code: string }[]).map((b) => b.code)).not.toContain('sin_causa');
    });

    it('⭐ el catálogo es UNO: la tabla sembrada = la constante, y Prevención deriva sus causas raíz de él', async () => {
      const filas = await trx('commercial.inventory_variance_causes').where({ tenant_id: M })
        .select('code', 'label', 'investigation_order', 'root_cause_code', 'allowed_in_full', 'assigned_by_system', 'accion');
      const deTabla = Object.fromEntries(filas.map((f: Record<string, unknown>) => [String(f['code']), f]));
      expect(Object.keys(deTabla).sort()).toEqual(CAUSAS_DE_DIFERENCIA.map((x) => x.code).sort());
      for (const k of CAUSAS_DE_DIFERENCIA) expect(deTabla[k.code]).toMatchObject({ ...k });
      expect([...CAUSAS_RAIZ].sort()).toEqual(['DC', 'DP', 'EA', 'EC', 'ER', 'MR', 'PNI', 'TR', 'UB']);
      // Los diez códigos del catálogo anterior del conteo siguen (la pantalla ya los manda).
      for (const viejo of ['merma', 'caducado', 'dañado', 'robo', 'error_conteo', 'error_sistema', 'devolucion', 'transferencia', 'encontrado', 'otro'])
        expect(deTabla[viejo]).toBeDefined();
    });

    it('sospechas: «par en familia» se DECLARA no medido; «sin venta» sin inventario previo en Kepler, también', async () => {
      const { e, folio } = await folioTotal({ a: 10 }, { a: 8 });
      const s = await svc(U.sup).causeSuggestions(folio);
      expect(s.regla).toBe('cuadre_a_cero');
      const r = s.renglones.find((x) => x.product_id === e.p['a']);
      expect(r?.diferencia).toBe(-2);
      expect(r?.sospechas.find((x) => x.code === 'par_en_familia')).toMatchObject({ medido: false });
      expect(r?.sospechas.find((x) => x.code === 'sin_venta_desde_ultimo_inventario')).toMatchObject({ medido: false });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('2a · libro ≤ 0 en un folio full (decisión del PM): sin umbral', () => {
    it('⭐ libro −3 contado 0 se resuelve SOLO como negativo de Kepler; libro ≤ 0 contado > 0 queda «por verificar» y lo confirma OTRA persona', async () => {
      const { e, folio } = await folioTotal({ negCero: -3, ceroSobra: 0, negSobra: -2, normal: 10 }, { negCero: 0, ceroSobra: 4, negSobra: 3, normal: 10 });
      const it = await renglones(folio);
      // Resuelto solo, sin que nadie lo toque: 0 − (−3) = +3, causa del sistema.
      expect(it[e.p['negCero']]).toMatchObject({ status: 'resolved', reason_code: 'negativo_kepler', resolved_by: null });
      expect(num(it[e.p['negCero']].final_qty)).toBe(0);
      expect(num(it[e.p['negCero']].variance)).toBe(3);
      // ⛔ Con umbral 0 la regla vieja los habría resuelto solos: acá NO (sobrante por verificar).
      for (const k of ['ceroSobra', 'negSobra']) {
        expect(it[e.p[k]].status).toBe('discrepancy');
        expect(it[e.p[k]].final_qty).toBeNull();
        expect(String(it[e.p[k]].notes)).toMatch(/Sobrante por verificar/);
      }
      expect(it[e.p['normal']].status).toBe('resolved');
      // «Calcular» aplica la misma regla (no los resuelve por umbral). En un total pide el acta.
      actas.add(folio);
      const c = await svc(U.sup).computeDiscrepancies(folio);
      expect(c.discrepancies).toBe(2);
      // ⛔ Quien lo contó no lo confirma (tampoco el de la 2.ª vuelta)…
      for (const quien of [U.ana, U.beto]) {
        const r = await rechazo(svc(quien).resolveItem(folio, await itemId(folio, e.p['ceroSobra']), { final_qty: 4, reason_code: 'encontrado' }));
        expect(r.status).toBe(403);
        expect(r.code).toBe('SOBRANTE_LO_CONFIRMA_OTRA_PERSONA');
      }
      expect((await renglones(folio))[e.p['ceroSobra']].final_qty).toBeNull();
      // …otra persona sí (CONTROL).
      const ok = await svc(U.sup).resolveItem(folio, await itemId(folio, e.p['ceroSobra']), { final_qty: 4, reason_code: 'encontrado' });
      expect(ok).toMatchObject({ ok: true, variance: 4 });
    });

    it('CONTROL: un CÍCLICO no cambia — libro 0 contado 4 con umbral 0 se resuelve solo', async () => {
      const e = await escenario([{ key: 'p', erp: 1, ubicado: true }]);
      const { id: folio } = await abrir(e, { type: 'cycle', ritmo: 'adhoc', product_ids: [e.p['p']] });
      // El cíclico sólo siembra lo que tiene existencia: la foto se lleva a 0 a mano para el caso.
      await trx('commercial.inventory_count_items').where({ count_id: folio }).update({ expected_qty: 0 });
      await contar(folio, U.ana, e.p['p'], 4);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 4);
      const row = (await renglones(folio))[e.p['p']];
      expect(row.status).toBe('resolved');
      expect(num(row.final_qty)).toBe(4);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('2b · la ACCIÓN de la causa cambia el ajuste (decisión del PM)', () => {
    it('⭐ traspaso/recepción y error de conteo NO ajustan; merma ajusta y abre expediente; unidad ajusta y pide corregir el factor', async () => {
      const { e, folio } = await folioTotal(
        { tras: 10, recep: 10, conteo: 10, merma: 10, unidad: 10, toler: 10 },
        { tras: 6, recep: 13, conteo: 9, merma: 7, unidad: 120, toler: 11 },
      );
      const causas: Record<string, string> = {
        tras: 'transferencia', recep: 'recepcion', conteo: 'error_conteo', merma: 'merma', unidad: 'unidad_costo', toler: 'dentro_tolerancia',
      };
      const cuentas: Record<string, number> = { tras: 6, recep: 13, conteo: 9, merma: 7, unidad: 120, toler: 11 };
      for (const [k, causa] of Object.entries(causas))
        await svc(U.sup).resolveItem(folio, await itemId(folio, e.p[k]), { final_qty: cuentas[k], reason_code: causa });
      actas.add(folio);
      await svc(U.apr).approveAdjustment(folio);
      await aRevision(folio);
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      const fin = await renglones(folio);
      const q = (k: string) => ({ dif: num(fin[e.p[k]].variance), aj: num(fin[e.p[k]].adjustment_qty), acc: fin[e.p[k]].adjustment_action });
      // ⛔ NO ajustan: la diferencia se conserva como dato, el ajuste a Kepler es 0.
      expect(q('tras')).toEqual({ dif: -4, aj: 0, acc: 'capturar_documento' });
      expect(q('recep')).toEqual({ dif: 3, aj: 0, acc: 'capturar_documento' });
      expect(q('conteo')).toEqual({ dif: -1, aj: 0, acc: 'no_ajusta_recuento' });
      // Ajustan.
      expect(q('merma')).toEqual({ dif: -3, aj: -3, acc: 'ajusta_e_investiga' });
      expect(q('unidad')).toEqual({ dif: 110, aj: 110, acc: 'ajusta_y_corrige_factor' });
      expect(q('toler')).toEqual({ dif: 1, aj: 1, acc: 'ajusta' });
      expect(r.items_adjusted).toBe(3);
      expect(r.net_delta).toBe(108);
      expect(r.no_ajustan).toBe(3);
      expect(r.corregir_factor_items).toEqual([String(fin[e.p['unidad']].id)]);
      // La merma abrió SU expediente (y sólo ella).
      expect(r.expedientes_abiertos).toHaveLength(1);
      const exp = await trx('commercial.inventory_investigations').where({ source_count_id: folio }).select('source_item_id', 'difference', 'reason_code');
      expect(exp).toHaveLength(1);
      expect(exp[0]).toMatchObject({ source_item_id: String(fin[e.p['merma']].id), reason_code: 'merma' });
      expect(Number(exp[0].difference)).toBe(-3);
      await sinTocarExistencia(e, folio);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('3 · segregación y segunda firma', () => {
    it('⛔ NEGATIVA: quien contó o resolvió no reconcilia ni aprueba; quien aprobó no reconcilia', async () => {
      const { e, folio } = await folioTotal({ a: 10 }, { a: 9 });
      await svc(U.sup).resolveItem(folio, await itemId(folio, e.p['a']), { final_qty: 9, reason_code: 'merma' });
      actas.add(folio);
      for (const quien of [U.ana, U.beto, U.sup]) {
        await aRevision(folio);
        expect((await rechazo(svc(quien).reconcile(folio))).status).toBe(403);
        expect((await rechazo(svc(quien).approveAdjustment(folio))).status).toBe(403);
      }
      await svc(U.apr).approveAdjustment(folio);
      const mismo = await rechazo(svc(U.apr).reconcile(folio));
      expect(mismo.status).toBe(403);
      expect(mismo.message).toMatch(/quien aprobó el ajuste no lo reconcilia/);
      await sinTocarExistencia(e, folio);
      // CONTROL: un tercero sí.
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
    });

    it('⛔ NEGATIVA: sin aprobación → 409; si el ajuste cambia después de aprobar, la aprobación no corresponde', async () => {
      const { e, folio } = await folioTotal({ a: 10 }, { a: 9 });
      const ia = await itemId(folio, e.p['a']);
      await svc(U.sup).resolveItem(folio, ia, { final_qty: 9, reason_code: 'merma' });
      actas.add(folio);
      await aRevision(folio);
      const sin = await rechazo(svc(U.rec).reconcile(folio));
      expect(sin.status).toBe(409);
      expect(sin.code).toBe('APROBACION_REQUERIDA');
      expect(sin.message).toMatch(/sin definir por Dirección/);

      await svc(U.apr).approveAdjustment(folio);
      await svc(U.sup).resolveItem(folio, ia, { final_qty: 9, reason_code: 'robo' });
      const cambio = await rechazo(svc(U.rec).reconcile(folio));
      expect(cambio.status).toBe(409);
      expect(cambio.code).toBe('APROBACION_NO_CORRESPONDE');
      expect((await folioRow(folio)).status).not.toBe('reconciled');

      // Se aprueba otra vez (revoca la anterior: una viva por folio) y pasa.
      await svc(U.apr).approveAdjustment(folio);
      expect(await trx('commercial.inventory_count_approvals').where({ count_id: folio }).whereNull('revoked_at').select('id')).toHaveLength(1);
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
    });

    it('CONTROL: sin diferencias (ajuste 0) no hace falta la segunda firma, aunque el umbral esté sin definir', async () => {
      const { e, folio } = await folioTotal({ a: 10, b: 0 }, { a: 10 });
      actas.add(folio);
      await aRevision(folio);
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      expect(r).toMatchObject({ status: 'reconciled', items_adjusted: 0, aprobacion: null, pasan_a_cero: 1 });
      await sinTocarExistencia(e, folio);
    });

    it('⭐ el umbral CONTESTADO por Dirección rige (definición de negocio), si existe la tabla', async () => {
      if (!(await existe('platform.business_definitions'))) {
        console.log('[ICR.Z1] NO MEDIDO: la base local no tiene platform.business_definitions.');
        return;
      }
      const def = await trx('platform.business_definitions').where({ tenant_id: M, key: 'inventario.icr.umbral_aprobacion_ajuste' }).first('id');
      expect(def).toBeDefined();
      await trx('platform.business_definition_answers').insert({
        tenant_id: M, definition_id: def.id, value: JSON.stringify(5000), valid_from: '2026-01-01', note: 'prueba', answered_by: U.sup,
      });
      const { e, folio } = await folioTotal({ a: 10 }, { a: 9 });
      await svc(U.sup).resolveItem(folio, await itemId(folio, e.p['a']), { final_qty: 9, reason_code: 'merma' });
      actas.add(folio);
      // Sin costo ⇒ el valor es desconocido ⇒ aun con umbral definido pide la firma (no se afirma «debajo»).
      await aRevision(folio); // [ICR.R3c] (D25) desde revisión: lo que se prueba es la firma, no el estado
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.code).toBe('APROBACION_REQUERIDA');
      expect(r.message).toMatch(/el umbral es \$5000\.00/);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('4 · una sola vez, y lo aprobado no se edita', () => {
    it('⛔ NEGATIVA: reconciliar dos veces, o recalcular después, NO vuelve a aplicar', async () => {
      const { e, folio } = await folioTotal({ a: 10, nadie: 3 }, { a: 10 });
      actas.add(folio);
      await svc(U.apr).approveAdjustment(folio);
      await aRevision(folio);
      const r = (await svc(U.rec).reconcile(folio)) as CierreTotal;
      expect(r.status).toBe('reconciled');
      const antes = await renglones(folio);
      expect(num(antes[e.p['nadie']].variance)).toBe(-3);

      expect((await rechazo(svc(U.rec).reconcile(folio))).message).toMatch(/ya fue reconciliado/);
      expect((await rechazo(svc(U.sup).computeDiscrepancies(folio))).status).toBe(409);
      // ⭐ `[ICR.R3b]` La primera barrera: la base ya no deja regresar un folio conciliado (FUERA_DEL_MAPA).
      const regreso = await trx.transaction((sp) => sp('commercial.inventory_counts').where({ id: folio }).update({ status: 'review' })).then(() => null, (x) => x);
      expect(regreso?.code).toBe('23514');
      // ⭐ La segunda barrera (D1): aunque otro camino regresara el estado (aquí, con el candado de la base apagado; la
      // transacción de la prueba se revierte al final), la marca de cierre frena.
      await trx.raw(`ALTER TABLE commercial.inventory_counts DISABLE TRIGGER trg_state_transitions`);
      let dos: Awaited<ReturnType<typeof rechazo>>;
      try {
        await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'review' });
        dos = await rechazo(svc(U.rec).reconcile(folio));
      } finally {
        await trx.raw(`ALTER TABLE commercial.inventory_counts ENABLE TRIGGER trg_state_transitions`);
      }
      expect(dos.status).toBe(409);
      expect(dos.message).toMatch(/ya tiene su ajuste aplicado/);
      expect(await renglones(folio)).toEqual(antes);
      await sinTocarExistencia(e, folio);
    });

    it('⭐ contraajuste: lo reconciliado no se edita; se corrige ligado, y lo aprueba OTRA persona', async () => {
      const { e, folio } = await folioTotal({ a: 10 }, { a: 10 });
      actas.add(folio);
      await aRevision(folio);
      await svc(U.rec).reconcile(folio);
      const ia = await itemId(folio, e.p['a']);
      expect((await rechazo(svc(U.sup).resolveItem(folio, ia, { final_qty: 9, reason_code: 'merma' }))).status).toBe(409);

      expect((await rechazo(svc(U.rec).counterAdjust(folio, ia, { quantity_delta: -1, reason_code: 'merma', notes: 'corto' }))).status).toBe(400);
      expect((await rechazo(svc(U.rec).counterAdjust(folio, ia, { quantity_delta: -1, reason_code: 'otro', notes: 'se encontró roto en bodega' }))).status).toBe(400);
      const ca = await svc(U.rec).counterAdjust(folio, ia, { quantity_delta: -1, reason_code: 'dañado', notes: 'se encontró roto en bodega' });
      expect(ca).toMatchObject({ ok: true, status: 'pendiente', quantity_delta: -1 });

      expect((await rechazo(svc(U.rec).approveCounterAdjustment(folio, ca.id))).status).toBe(403);
      expect((await rechazo(svc(U.ana).approveCounterAdjustment(folio, ca.id))).status).toBe(403);
      // ⭐ Antes de exportar, la corrección cambia la cantidad final (decisión del PM): E la detecta por su huella.
      expect(await svc(U.apr).approveCounterAdjustment(folio, ca.id)).toMatchObject({ status: 'aprobado', final_qty: 9, variance: -1 });
      expect((await rechazo(svc(U.apr).approveCounterAdjustment(folio, ca.id))).status).toBe(409);
      const fila = (await renglones(folio))[e.p['a']];
      expect(num(fila.final_qty)).toBe(9);
      expect(num(fila.adjustment_qty)).toBe(-1);

      // ⛔ Después de exportar un lote de E que contiene el renglón, ya no se corrige por renglón.
      if (!(await existe('commercial.inventory_adjustment_batch_lines'))) await migUp(MIG('20261202000601_icr_z7_lotes_de_ajuste_a_kepler.js'), trx);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      const ca2 = await svc(U.rec).counterAdjust(folio, ia, { quantity_delta: 1, reason_code: 'encontrado', notes: 'apareció en la bodega' });
      const [lote] = await trx('commercial.inventory_adjustment_batches').insert({
        tenant_id: M, count_id: folio, folio: 'X', warehouse_id: e.wh, seccion: 'folio', documento: 'N-D-30',
        fecha_corte: trx.fn.now(), fecha_corte_fuente: 'created_at', fecha_documento: '2026-12-02', huella: 'h',
        libro_fuente: 'foto', renglones: 1, cantidad_total: 1, importe_sin_iva: 0, renglones_sin_costo: 1,
      }).returning('id');
      await trx('commercial.inventory_adjustment_batch_lines').insert({
        tenant_id: M, batch_id: lote.id, renglon: 1, product_id: e.p['a'], sku: e.sku['a'], unidad: 'PZA',
        caso: 'faltante', fuente_cantidad: 'foto', cantidad: 1,
      });
      // CONTROL: con el lote sólo GENERADO todavía se corrige por renglón (lo valida, no lo aplica).
      expect((await svc(U.rec).counterAdjust(folio, ia, { quantity_delta: 2, reason_code: 'encontrado', notes: 'otra caja en bodega' })).status).toBe('pendiente');
      // E guarda sus renglones con el lote GENERADO; exportarlo es el paso siguiente.
      await trx('commercial.inventory_adjustment_batches').where({ id: lote.id })
        .update({ estado: 'exportado', via: 'archivo', exportado_at: trx.fn.now(), exportado_por: U.rec });
      const nega = await rechazo(svc(U.rec).counterAdjust(folio, ia, { quantity_delta: 1, reason_code: 'encontrado', notes: 'apareció en la bodega' }));
      expect(nega.status).toBe(409);
      expect(nega.code).toBe('RENGLON_YA_EXPORTADO');
      // …y uno propuesto ANTES de exportar tampoco se aprueba después.
      const tarde = await rechazo(svc(U.apr).approveCounterAdjustment(folio, ca2.id));
      expect(tarde.code).toBe('RENGLON_YA_EXPORTADO');
      expect(num((await renglones(folio))[e.p['a']].final_qty)).toBe(9);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('6 · «sin equivalencia» con el MISMO pliegue que capturasVivas (add suma, replace reemplaza, undo saca)', () => {
    const sinEq = async (folio: string, productId: string) =>
      (await svc(U.sup).listItems(folio)).find((r) => r.product_id === productId)?.sin_equivalencia;

    it('⛔ NEGATIVA: deshacer la captura sin factor (la última) ya NO deja un falso «sin equivalencia»', async () => {
      const e = await escenario([{ key: 'p', erp: 10, ubicado: true }]);
      const { id: folio } = await abrir(e, { ritmo: 'adhoc' });
      await contar(folio, U.ana, e.p['p'], 5, { scan_uuid: randomUUID() });
      const b = randomUUID();
      await contar(folio, U.ana, e.p['p'], 10, { unit: 'CJA', scan_uuid: b, capture_kind: 'replace' });
      expect(await sinEq(folio, e.p['p'])).toBe(true); // CONTROL: viva y sin factor
      await svc(U.ana).submitCount(folio, { quantity: 0, undo_of: b, scan_uuid: randomUUID() });
      expect(await sinEq(folio, e.p['p'])).toBe(false);
      const prog = await svc(U.sup).getProgress(folio);
      expect((prog.bloqueos as { code: string }[]).map((x) => x.code)).not.toContain('sin_equivalencia');
    });

    it('⛔ NEGATIVA: una captura sin factor que quedó DEBAJO de un add sigue viva y bloquea', async () => {
      const e = await escenario([{ key: 'p', erp: 10, ubicado: true }]);
      const { id: folio } = await abrir(e, { ritmo: 'adhoc' });
      const a = randomUUID();
      await contar(folio, U.ana, e.p['p'], 10, { unit: 'CJA', scan_uuid: a, capture_kind: 'replace' });
      await contar(folio, U.ana, e.p['p'], 5, { scan_uuid: randomUUID(), capture_kind: 'add' });
      expect(await sinEq(folio, e.p['p'])).toBe(true);
      // Un replace posterior SÍ la saca (control): queda sólo el número nuevo.
      await contar(folio, U.ana, e.p['p'], 125, { scan_uuid: randomUUID(), capture_kind: 'replace' });
      expect(await sinEq(folio, e.p['p'])).toBe(false);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════════════════════════
  describe('5 · el lector REAL del acta (contrato con C)', () => {
    it('⛔ fail-closed: sin la tabla del acta NO está firmada (medida:false); con la de C, la vuelta ACTUAL manda', async () => {
      stubActa?.mockRestore();
      stubActa = null;
      const { folio } = await folioTotal({ a: 1 }, { a: 1 });
      const leer = () => trx.transaction((sp) => svc(U.sup).actaDeCoberturaFirmada(sp, folio));
      if (!(await existe(TABLA_ACTA_DE_COBERTURA))) {
        expect(await leer()).toMatchObject({ firmada: false, medida: false });
        await migUp(MIG('20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js'), trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      }
      expect(await leer()).toMatchObject({ firmada: false, medida: true });
      // El folio va en la vuelta 2: un acta de la vuelta 1 NO alcanza (control negativo).
      await trx(TABLA_ACTA_DE_COBERTURA).insert({ tenant_id: M, count_id: folio, pass: 1, signed_by: U.sup, read_at: trx.fn.now(), gate: '{}' });
      expect(await leer()).toMatchObject({ firmada: false, medida: true });
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.code).toBe('TRANSICION_NO_PERMITIDA'); // [ICR.R3c] (D25) primero frena el estado: el folio se cuenta
      // …y puesto en revisión a mano, el acta frena igual (la barrera de atrás).
      expect((await enRevision(folio, () => rechazo(svc(U.rec).reconcile(folio)))).code).toBe('ACTA_DE_COBERTURA_FALTA');
      // `[ICR.Z1.6]` Tampoco «calcular» lo pasa a revisión con el acta de OTRA vuelta (lector real).
      const calc = await rechazo(svc(U.sup).computeDiscrepancies(folio));
      expect(calc).toMatchObject({ status: 409, code: 'ACTA_DE_COBERTURA_SIN_FIRMAR' });
      expect((await folioRow(folio)).status).toBe('counting');
      await trx(TABLA_ACTA_DE_COBERTURA).insert({ tenant_id: M, count_id: folio, pass: 2, signed_by: U.sup, read_at: trx.fn.now(), gate: '{}' });
      expect(await leer()).toMatchObject({ firmada: true, firmada_por: U.sup });
      // CONTROL: con el acta de la vuelta actual, «calcular» sí lo pasa a revisión.
      expect((await svc(U.sup).computeDiscrepancies(folio)).status).toBe('review');
      // Y con el acta real, el cierre del total pasa (sin stub).
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
    });
  });
});
