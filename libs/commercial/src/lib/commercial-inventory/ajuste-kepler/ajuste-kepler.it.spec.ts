/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — **Ajuste y exportación contra Postgres real** (transacción revertida).
 *
 * El servicio REAL contra la base LOCAL de `TP_IT_DB`. Los únicos dobles: el `tk` (un SAVEPOINT de la
 * transacción de la prueba por llamada), el contexto de sesión y el escritor a Kepler (un espía que
 * NUNCA escribe: se prueba que la compuerta lo deja fuera, no su escritura).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE. Todo —incluida la migración de los lotes
 * y las vistas que a una base local atrasada le faltan— se crea DENTRO de la transacción y se revierte.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import type { KeplerInventarioEntrada, KeplerInventarioResultado, KeplerInventoryAdjustmentSinkPort } from '@megadulces/contracts';
import { AjusteKeplerService, ENV_ESCRITURA } from './ajuste-kepler.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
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
if (!URL) console.log('[ICR.Z7] NO MEDIDO: sin TP_IT_DB el ajuste a Kepler no se ejerce contra base real.');

interface Rechazo { status: number; message: string; code: string | null }
async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
  let err: unknown = null;
  try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
  if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
  const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
  const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : null;
  return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, message: String(x.message ?? err), code };
}

/** Un producto del folio. `foto` = expected_qty; `contado` = final_qty; `libro` = lo que dice kdil HOY. */
interface P { aq?: number | null; accion?: string; key: string; foto?: number | null; contado?: number | null; libro?: number; costo?: number | null; fuera?: boolean; causa?: string; sinEquivalencia?: boolean }

suite('[ICR.Z7] Ajuste y exportación contra Postgres real', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  let tieneCutAt = false;
  const U: Record<'ana' | 'rec' | 'ter' | 'sup', string> = { ana: '', rec: '', ter: '', sup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const llamadas: KeplerInventarioEntrada[] = [];
  const espia: KeplerInventoryAdjustmentSinkPort = {
    disponible: async () => false,
    entregar: async (e: KeplerInventarioEntrada): Promise<KeplerInventarioResultado> => {
      llamadas.push(e);
      return { estado: 'rechazada', motivo: 'espía de prueba: no escribe' };
    },
  };
  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-z7-it' }) };
    return new AjusteKeplerService(tk as never, ctx as never, espia);
  };
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const columna = async (s: string, t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema=? AND table_name=? AND column_name=?`, [s, t, c])).rows.length > 0;

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz7_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.Z7 ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /** Un folio TOTAL reconciliado con sus productos; devuelve ids y skus por clave. */
  async function folio(prods: P[], opts: { type?: string; status?: string; stockSource?: string; ritmo?: string } = {}) {
    const s = sufijo();
    const kc = `Z7${s}`;
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRZ7-${s}`, name: `ICR.Z7 ${s}`, kepler_code: kc }).returning('id');
    const fol = `INV-Z7-${s}`;
    const fila: Record<string, unknown> = {
      tenant_id: M, warehouse_id: w.id, folio: fol, type: opts.type ?? 'full', status: opts.status ?? 'reconciled',
      created_by: U.sup, reconciled_by: U.rec, reconciled_at: trx.fn.now(),
      ...(opts.stockSource ? { stock_source: opts.stockSource } : {}),
      // Folio viejo por omisión (adhoc): la regla del cuadre a cero es sólo full + trimestral.
      ritmo: opts.ritmo ?? 'adhoc',
    };
    if (tieneCutAt) fila.cut_at = '2026-12-02T13:00:00Z'; // 07:00 en México
    // `[ICR.R3b]` Nace contando y llega a su estado por el mapa: un folio que nace conciliado lo rechaza la base.
    const c = { id: await folioEnEstado(trx, fila) };
    const id: Record<string, string> = {};
    const sku: Record<string, string> = {};
    for (const [i, p] of prods.entries()) {
      const code = `Z7${s}${i}`.slice(0, 20);
      const [pr] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.Z7 ${p.key} ${s}`, sku: code }).returning('id');
      id[p.key] = pr.id as string;
      sku[p.key] = code;
      if (p.libro !== undefined) {
        await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: code, c4: p.libro, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      }
      if (p.fuera) continue;
      await trx('commercial.inventory_count_items').insert({
        tenant_id: M, count_id: c.id, product_id: pr.id, product_sku: code, expected_qty: p.foto ?? 0,
        count_1: p.contado ?? null, counted_by_1: p.contado == null ? null : U.ana, final_qty: p.contado ?? null,
        unit_cost: p.costo ?? null, unit_label: 'PZA', status: p.contado == null ? 'pending' : 'counted',
        reason_code: p.causa ?? null,
        ...(p.aq !== undefined ? { adjustment_qty: p.aq, adjustment_action: p.accion ?? 'ajusta' } : {}),
        ...(p.sinEquivalencia ? { count_1_unit: 'CJA', count_1_factor: null } : {}),
      });
    }
    return { countId: c.id as string, wh: w.id as string, kc, folio: fol, id, sku };
  }

  const porSku = (lote: { detalle?: { sku: string; cantidad: number }[] } | undefined) =>
    Object.fromEntries((lote?.detalle ?? []).map((r) => [r.sku, r.cantidad]));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    if (!(await existe('commercial.inventory_adjustment_batches'))) await migUp(MIG('20261202000601_icr_z7_lotes_de_ajuste_a_kepler.js'), trx);
    tieneCutAt = await columna('commercial', 'inventory_counts', 'cut_at');

    // El libro sin piso y los documentos del corte: el arnés compartido los crea con el SELECT de su
    // propia migración (dentro de la transacción). Si aun así falta, la copia mínima de abajo.
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_inventory_count_book'))) {
      await trx.raw(`CREATE VIEW analytics.v_inventory_count_book AS
        SELECT w.tenant_id, w.id AS warehouse_id, w.code AS warehouse_code, pr.id AS product_id, pr.sku,
               sum(k.c4 + k.c8 - k.c9)::numeric AS qty_stock_units
          FROM kepler_ods.kdil k
          JOIN commercial.warehouses w ON w.kepler_code = k.sucursal AND w.deleted_at IS NULL
          JOIN catalog.products pr ON pr.tenant_id = w.tenant_id AND pr.sku::text = btrim(k.c3) AND pr.deleted_at IS NULL
         WHERE k.sucursal = k.c1
         GROUP BY w.tenant_id, w.id, w.code, pr.id, pr.sku
        HAVING sum(k.c4 + k.c8 - k.c9) <> 0`);
      console.log('[ICR.Z7] analytics.v_inventory_count_book no existe en esta base: se crea dentro de la transacción (se revierte).');
    }
    // El catálogo de causas con su ACCIÓN (contrato con el agente D): si falta la tabla o la columna,
    // se crea dentro de la transacción.
    if (!(await existe('commercial.inventory_variance_causes'))) {
      await trx.raw(`CREATE TABLE commercial.inventory_variance_causes (tenant_id uuid NOT NULL, code text NOT NULL, label text NOT NULL, UNIQUE (tenant_id, code))`);
    }
    if (!(await columna('commercial', 'inventory_variance_causes', 'accion'))) {
      await trx.raw(`ALTER TABLE commercial.inventory_variance_causes ADD COLUMN accion text`);
      console.log('[ICR.Z7] el catálogo de causas no trae «accion»: se agrega dentro de la transacción (contrato).');
    }
    const cols = (await trx.raw(`SELECT column_name FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_variance_causes' AND is_nullable='NO' AND column_default IS NULL`)).rows.map((r: { column_name: string }) => r.column_name);
    const causa: Record<string, unknown> = { tenant_id: M, code: 'transferencia', label: 'Traspaso no registrado', accion: 'capturar_documento' };
    if (cols.includes('investigation_order')) causa.investigation_order = 6;
    if (cols.includes('root_cause_code')) causa.root_cause_code = 'TR';
    await trx('commercial.inventory_variance_causes').insert(causa).onConflict(['tenant_id', 'code']).merge({ accion: 'capturar_documento' });

    // Lo que el cierre del cuadre a cero deja en el renglón (agente D, mig 20261202000700): si la base
    // local no lo trae, se agrega dentro de la transacción.
    for (const [col, tipo] of [['adjustment_qty', 'numeric(14,3)'], ['adjustment_action', 'text']] as const) {
      if (!(await columna('commercial', 'inventory_count_items', col))) await trx.raw(`ALTER TABLE commercial.inventory_count_items ADD COLUMN ${col} ${tipo}`);
    }
    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z7 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ calcula contra la FOTO (no el libro vivo): faltante, sobrante, pasa a cero, negativo contado (a5) y a1 aparte', async () => {
    const f = await folio([
      { key: 'F', foto: 10, contado: 7, libro: 100, costo: 2 }, // el libro de hoy dice 100: no cuenta
      { key: 'S', foto: 4, contado: 6, libro: 4, costo: 1.5 },
      { key: 'Z', foto: 5, contado: null, libro: 5, costo: 3 },
      { key: 'I', foto: 3, contado: 3, libro: 3, costo: 1 },
      { key: 'A5', foto: 0, contado: 2, libro: -3, costo: 1 },
      { key: 'A1', libro: -4, fuera: true },
      { key: 'T', foto: 8, contado: 2, libro: 8, costo: 1, causa: 'transferencia' },
    ]);
    const g = await svc(U.rec).generar(f.countId);
    expect(g.creados).toBe(3);
    const r = g.resumen;
    const ent = r.lotes.find((l) => l.seccion === 'folio' && l.documento === 'N-A-30');
    const sal = r.lotes.find((l) => l.seccion === 'folio' && l.documento === 'N-D-30');
    const a1 = r.lotes.find((l) => l.seccion === 'negativos_fuera_del_folio');
    expect(porSku(ent)).toEqual({ [f.sku.S]: 2, [f.sku.A5]: 5 });
    expect(porSku(sal)).toEqual({ [f.sku.F]: 3, [f.sku.Z]: 5 });
    expect(porSku(a1)).toEqual({ [f.sku.A1]: 4 });
    expect(a1!.documento).toBe('N-A-30');
    // ⛔ La causa «traspaso sin capturar» NO se ajusta: sale en su lista.
    expect(r.se_resuelve_capturando.map((x) => [x.sku, x.diferencia, x.causa])).toEqual([[f.sku.T, -6, 'transferencia']]);
    expect(r.filtro_por_accion_medido).toBe(true);
    // A costo SIN IVA: F 3×2 + Z 5×3 = 21; S 2×1.5 + A5 5×1 = 8.
    expect(sal!.importe_sin_iva).toBe(21);
    expect(ent!.importe_sin_iva).toBe(8);
    expect(r.fecha_corte_fuente).toBe(tieneCutAt ? 'cut_at' : 'created_at');
    if (tieneCutAt) expect(r.fecha_documento).toBe('2026-12-02');
    expect(r.terminado).toBe(false);
    expect(r.libro_medido).toBe(true);
  });

  it('⭐ foto CON negativos (stock_source erp_libro): −5 contado en 0 → entrada 5, en 4 → entrada 9; el libro de hoy no cuenta', async () => {
    const f = await folio([
      { key: 'N0', foto: -5, contado: 0, libro: -7, costo: 1 },
      { key: 'N4', foto: -5, contado: 4, libro: -7, costo: 1 },
      { key: 'A1', libro: -4, fuera: true }, // nació después del corte: con foto sin piso NO se ajusta
    ], { stockSource: 'erp_libro' });
    const r = (await svc(U.rec).generar(f.countId)).resumen;
    expect(r.siembra_con_negativos).toBe(true);
    expect(porSku(r.lotes.find((l) => l.seccion === 'folio' && l.documento === 'N-A-30'))).toEqual({ [f.sku.N0]: 5, [f.sku.N4]: 9 });
    expect(r.lotes.find((l) => l.seccion === 'negativos_fuera_del_folio')).toBeUndefined();
  });

  it('⭐ cuadre a cero (full + trimestral): manda adjustment_qty; «no_ajusta_recuento» no se exporta; ⛔ un control distinto bloquea', async () => {
    const f = await folio([
      { key: 'F', foto: 10, contado: 7, libro: 10, costo: 2, aq: -3 },
      { key: 'R', foto: 10, contado: 8, libro: 10, costo: 2, aq: 0, accion: 'no_ajusta_recuento' },
      { key: 'S', foto: 1, contado: 4, libro: 1, costo: 1, aq: 3 },
    ], { stockSource: 'erp_libro', ritmo: 'trimestral' });
    const r = (await svc(U.rec).generar(f.countId)).resumen;
    expect(r.fuente_del_ajuste).toBe('adjustment_qty');
    expect(porSku(r.lotes.find((l) => l.documento === 'N-D-30'))).toEqual({ [f.sku.F]: 3 });
    expect(porSku(r.lotes.find((l) => l.documento === 'N-A-30'))).toEqual({ [f.sku.S]: 3 });
    // Romper el cierre a propósito: el control lo ve y no se genera.
    const g = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10, costo: 2, aq: -5 }], { stockSource: 'erp_libro', ritmo: 'trimestral' });
    expect((await rechazo(svc(U.rec).generar(g.countId))).code).toBe('AJUSTE_CONTROL_DIFIERE');
    expect((await svc(U.sup).resumen(g.countId)).control_difiere).toEqual([{ sku: g.sku.F, ajuste_del_cierre: -5, control: -3 }]);
  });

  it('⛔ sin costo coherente: null y declarado, nunca $0', async () => {
    const f = await folio([{ key: 'N', foto: 5, contado: 1, libro: 5, costo: null }]);
    const r = (await svc(U.rec).generar(f.countId)).resumen;
    const x = r.lotes[0].detalle![0];
    // El resolvedor de la base local no tiene costo de Kepler para este SKU inventado.
    if (x.costo_unitario === null) {
      expect(x.importe_sin_iva).toBeNull();
      expect(r.lotes[0].renglones_sin_costo).toBe(1);
      expect(r.declarado.join(' ')).toMatch(/sin costo/);
    } else {
      expect(x.costo_unitario).toBeGreaterThan(0);
    }
    expect(x.importe_sin_iva).not.toBe(0);
  });

  it('idempotencia: generar dos veces da lo mismo, y el libro de los negativos queda CONGELADO', async () => {
    const f = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10, costo: 2 }, { key: 'A1', libro: -4, fuera: true }]);
    const a = await svc(U.rec).generar(f.countId);
    const b = await svc(U.rec).generar(f.countId);
    expect([b.creados, b.actualizados, b.sin_cambio]).toEqual([0, 0, 2]);
    expect(b.resumen.lotes.map((l) => [l.id, l.huella])).toEqual(a.resumen.lotes.map((l) => [l.id, l.huella]));
    // El libro se mueve después (p. ej. ya se capturó la entrada en Kepler): el lote NO cambia.
    await trx('kepler_ods.kdil').where({ sucursal: f.kc, c3: f.sku.A1 }).update({ c4: -10 });
    const c = await svc(U.rec).generar(f.countId);
    expect(c.sin_cambio).toBe(2);
    expect(porSku(c.resumen.lotes.find((l) => l.seccion === 'negativos_fuera_del_folio'))).toEqual({ [f.sku.A1]: 4 });
  });

  it('exportar una vez; ⛔ la segunda es 409, la copia dice COPIA; un exportado que difiere pide contraajuste', async () => {
    const f = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10, costo: 2 }]);
    const g = await svc(U.rec).generar(f.countId);
    const lote = g.resumen.lotes[0];
    const ex = await svc(U.rec).exportar(f.countId, lote.id!);
    expect(ex.lote.estado).toBe('exportado');
    expect(ex.archivo.contenido).toMatch(/SIN IVA/);
    expect(ex.archivo.contenido).toMatch(new RegExp(`${f.sku.F},ICR\\.Z7 F \\w+,PZA,3\\.0000,2\\.000000,6\\.00,faltante`));
    expect((await rechazo(svc(U.rec).exportar(f.countId, lote.id!))).status).toBe(409);
    const copia = await svc(U.rec).exportar(f.countId, lote.id!, { copia: true });
    expect(copia.archivo.contenido).toMatch(/COPIA/);
    // Cambia el folio después de exportar: el lote no se toca, se informa.
    await trx('commercial.inventory_count_items').where({ count_id: f.countId }).update({ final_qty: 6 });
    const r = await svc(U.rec).generar(f.countId);
    expect(r.requieren_contraajuste).toEqual(['N-D-30 (folio)']);
    expect(r.resumen.lotes[0].difiere_del_calculo).toBe(true);
    // ⛔ Y la base tampoco deja reescribir sus renglones (segunda capa).
    await expect(trx.transaction((sp) => sp('commercial.inventory_adjustment_batch_lines').where({ batch_id: lote.id }).update({ cantidad: 99 })))
      .rejects.toThrow(/no se editan/);
  });

  it('acuse: lo captura un TERCERO, con folio de Kepler; ⛔ contador, reconciliador, sin folio o sin exportar se rechazan', async () => {
    const f = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10, costo: 2 }]);
    const lote = (await svc(U.rec).generar(f.countId)).resumen.lotes[0];
    expect((await rechazo(svc(U.ter).acusar(f.countId, lote.id!, { kepler_folio: 'ND3001-123' }))).status).toBe(409); // no exportado
    await svc(U.rec).exportar(f.countId, lote.id!);
    expect((await rechazo(svc(U.ter).acusar(f.countId, lote.id!, { kepler_folio: '  ' }))).status).toBe(400);
    expect((await rechazo(svc(U.ana).acusar(f.countId, lote.id!, { kepler_folio: 'ND3001-123' }))).code).toBe('ACUSE_NO_TERCERO');
    expect((await rechazo(svc(U.rec).acusar(f.countId, lote.id!, { kepler_folio: 'ND3001-123' }))).code).toBe('ACUSE_NO_TERCERO');
    const ok = await svc(U.ter).acusar(f.countId, lote.id!, { kepler_folio: 'ND3001-123' });
    expect([ok.estado, ok.kepler_folio, ok.acusado_por]).toEqual(['acusado', 'ND3001-123', U.ter]);
    expect((await rechazo(svc(U.ter).acusar(f.countId, lote.id!, { kepler_folio: 'OTRO' }))).status).toBe(409);
    const r = await svc(U.sup).resumen(f.countId);
    expect(r.terminado).toBe(true);
    expect(r.falta).toEqual([]);
  });

  it('contraajuste: documento contrario, mismos renglones, ligado; después se genera el lote nuevo', async () => {
    const f = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10, costo: 2 }]);
    const lote = (await svc(U.rec).generar(f.countId)).resumen.lotes[0];
    await svc(U.rec).exportar(f.countId, lote.id!);
    await svc(U.ter).acusar(f.countId, lote.id!, { kepler_folio: 'ND3001-1' });
    expect((await rechazo(svc(U.rec).contraajustar(f.countId, lote.id!, { motivo: '' }))).status).toBe(400);
    await trx('commercial.inventory_count_items').where({ count_id: f.countId }).update({ final_qty: 9 });
    const ca = await svc(U.rec).contraajustar(f.countId, lote.id!, { motivo: 'El recuento encontró 2 más en bodega' });
    expect([ca.documento, ca.contraajuste_de, ca.estado]).toEqual(['N-A-30', lote.id, 'generado']);
    expect(porSku(ca)).toEqual({ [f.sku.F]: 3 });
    expect((await rechazo(svc(U.rec).contraajustar(f.countId, lote.id!, { motivo: 'otra vez' }))).status).toBe(409);
    const g = await svc(U.rec).generar(f.countId);
    expect(g.creados).toBe(1);
    const nuevo = g.resumen.lotes.find((l) => l.contraajuste_de == null && l.estado === 'generado');
    expect(porSku(nuevo)).toEqual({ [f.sku.F]: 1 });
    expect(g.resumen.terminado).toBe(false);
  });

  it('⛔ PRUEBAS NEGATIVAS: sólo folios TOTALES y reconciliados; un contado sin equivalencia bloquea', async () => {
    const ciclico = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10 }], { type: 'cycle' });
    expect((await rechazo(svc(U.rec).generar(ciclico.countId))).status).toBe(409);
    const abierto = await folio([{ key: 'F', foto: 10, contado: 7, libro: 10 }], { status: 'review' });
    expect((await rechazo(svc(U.rec).generar(abierto.countId))).status).toBe(409);
    const caja = await folio([{ key: 'B', foto: 10, contado: 1, libro: 10, sinEquivalencia: true }]);
    expect((await rechazo(svc(U.rec).generar(caja.countId))).code).toBe('AJUSTE_BLOQUEADO');
    expect((await rechazo(svc(null).generar(caja.countId))).status).toBe(403);
  });

  it('⛔ el escritor directo está APAGADO; sólo con las DOS llaves llega al adapter, con la fecha del corte y la diferencia contra la foto', async () => {
    const f = await folio([{ key: 'F', foto: 10, contado: 7, libro: 100, costo: 2 }]);
    await svc(U.rec).generar(f.countId);
    const antes = process.env[ENV_ESCRITURA];
    try {
      delete process.env[ENV_ESCRITURA];
      expect((await rechazo(svc(U.rec).escribirEnKepler(f.countId))).code).toBe('ESCRITOR_APAGADO');
      process.env[ENV_ESCRITURA] = 'encendida';
      expect((await rechazo(svc(U.rec).escribirEnKepler(f.countId))).code).toBe('ESCRITOR_APAGADO'); // falta la fila
      expect(llamadas).toHaveLength(0);
      // Romper la compuerta a propósito (regla 12): con las dos llaves, llega al adapter (un espía).
      if (await existe('commercial.kepler_push_switch')) {
        // La clave de prueba no es de dos dígitos: se apunta el folio a una sucursal con fila y se enciende SÓLO dentro de la transacción.
        await trx('commercial.warehouses').where({ id: f.wh }).update({ kepler_code: '97' });
        await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: '97', tipo: 'inventario_fisico', encendida: true })
          .onConflict(['tenant_id', 'sucursal', 'tipo']).merge({ encendida: true });
        // La fila sola tampoco basta: sin la variable, apagado.
        delete process.env[ENV_ESCRITURA];
        expect((await rechazo(svc(U.rec).escribirEnKepler(f.countId))).code).toBe('ESCRITOR_APAGADO');
        expect(llamadas).toHaveLength(0);
        process.env[ENV_ESCRITURA] = 'encendida';
        const r = await svc(U.rec).escribirEnKepler(f.countId);
        expect(r.resultado.estado).toBe('rechazada');
        expect(llamadas).toHaveLength(1);
        expect(llamadas[0].lineas).toEqual([{ sku: f.sku.F, nombre: expect.stringMatching(/^ICR.Z7 F /), contado: 7, diferencia_contra_foto: -3 }]);
        expect(llamadas[0].fecha).toBe(r.resumen.fecha_documento);
      }
    } finally {
      if (antes === undefined) delete process.env[ENV_ESCRITURA]; else process.env[ENV_ESCRITURA] = antes;
    }
  });
});
