/**
 * ⭐ `[ICR.Z.PRUEBA]` **Folio de prueba por anaqueles, de punta a punta** (Postgres LOCAL, transacción revertida).
 *
 * El ensayo que se corre en Yurécuaro con 1–3 anaqueles: corte, conteo, segunda vuelta, compuerta,
 * acta, cierre y documentos de ajuste — por los SERVICIOS reales, con el payload de la pantalla
 * («Abrir folio» con la casilla de prueba). Y lo que NO debe pasar:
 *  · `aisle_ids` con `type: 'cycle'` → 400.
 *  · La salida a Kepler (archivo nuevo, archivo viejo, acuse, escritor) → 409 FOLIO_DE_PRUEBA.
 *  · Los reportes REALES no lo ven: exactitud (IRA), «último conteo» del ritmo ABC y el dictamen de
 *    existencia. Con su CONTROL: el mismo folio marcado real SÍ los mueve (el instrumento mide).
 *
 * ⛔ Nunca prod: URL local y `system_identifier` distinto del de pg-prod. Todo en UNA transacción
 * que se revierte. Los guards de los controladores no se ejercen (se llama al servicio con la sesión).
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { InventoryGateService } from './compuerta/compuerta.service';
import { AjusteKeplerService } from './ajuste-kepler/ajuste-kepler.service';
import { InventoryAbcService } from './inventory-abc.service';
import { InventoryInformeService } from './informe/informe.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

/* eslint-disable @typescript-eslint/no-explicit-any, no-console */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z.PRUEBA] NO MEDIDO: sin TP_IT_DB la prueba no corre.');

interface Rechazo { status: number; code: string | null; message: string }
async function rechazo(p: Promise<unknown>): Promise<Rechazo | null> {
  try { await p; return null; } catch (e) {
    const x = e as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const code = body && typeof body === 'object' && typeof (body as any).code === 'string' ? (body as any).code : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? e) };
  }
}

type Persona = 'CAP' | 'S1' | 'C1' | 'C2' | 'C3' | 'C4' | 'AP' | 'AP2';
type Prod = 'P1' | 'P2' | 'P3' | 'P4' | 'P5';
type Rack = 'TA01' | 'TA02' | 'TB01' | 'BA01';
const RACKS: Record<Rack, { zona: string; pasillo: string; rack: number; seq: number }> = {
  TA01: { zona: 'T', pasillo: 'A', rack: 1, seq: 10 }, TA02: { zona: 'T', pasillo: 'A', rack: 2, seq: 20 },
  TB01: { zona: 'T', pasillo: 'B', rack: 1, seq: 30 }, BA01: { zona: 'B', pasillo: 'A', rack: 1, seq: 40 },
};
/** Libro de Kepler al corte y costo. */
const LIBRO: Record<Prod, number> = { P1: 10, P2: 5, P3: 7, P4: 3, P5: 4 };
const COSTO: Record<Prod, number> = { P1: 100, P2: 50, P3: 20, P4: 10, P5: 5 };
/** El mapa. P5 vive en TA02 Y en TB01 (fuera de la prueba): entra por TA02. P3 y P4 quedan fuera. */
const MAPA: [Prod, Rack, number][] = [['P1', 'TA01', 1], ['P2', 'TA02', 1], ['P5', 'TA02', 2], ['P3', 'TB01', 1], ['P5', 'TB01', 2], ['P4', 'BA01', 1]];
/** Lo que hay en los anaqueles de la prueba (igual en las dos vueltas). P1: faltan 2. */
const FISICO: Record<string, { p: Prod; nivel: number; q: number }[]> = {
  TA01: [{ p: 'P1', nivel: 1, q: 8 }],
  TA02: [{ p: 'P2', nivel: 1, q: 5 }, { p: 'P5', nivel: 2, q: 4 }],
};

suite('[ICR.Z.PRUEBA] Folio de prueba por anaqueles, de punta a punta (Postgres local, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const s = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const U = {} as Record<Persona, string>;
  const P = {} as Record<Prod, string>;
  const RACK = {} as Record<Rack, string>;
  const RACK_DE = {} as Record<string, Rack>;
  const NIVEL = {} as Record<string, string>;
  let wh = '';
  let folio = '';
  let niveles = false;
  const notas: string[] = [];

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (p: Persona) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: U[p], username: `zp_${p}` }) });
  const conteo = (p: Persona) => new InventoryCountService(tk as never, ctx(p) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (p: Persona) => new InventoryRackQueueService(tk as never, ctx(p) as never);
  const compuerta = (p: Persona) => new InventoryGateService(tk as never, ctx(p) as never);
  const escritor = { disponible: async () => true, entregar: async () => ({ estado: 'rechazada', motivo: 'prueba: no escribe' }) };
  const ajuste = (p: Persona) => new AjusteKeplerService(tk as never, ctx(p) as never, escritor as never);
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const columna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name=? AND column_name=?`, [t, c])).rows.length > 0;
  const renglon = async (p: Prod) => trx('commercial.inventory_count_items').where({ count_id: folio, product_id: P[p] }).first();

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    notas.push(`base local: system_identifier ${rows[0].sid}`);
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const asegura = async (falta: boolean, f: string) => { if (falta) await migUp(MIG(f), trx); };
    await asegura(!(await existe('commercial.v_product_bin_location')), '20261127150434_icr_c0_v_product_bin_location.js');
    await asegura(!(await columna('inventory_count_scan_log', 'unit_source')), '20261201134131_icr_m44_procedencia_del_factor_declarado.js');
    await asegura(!(await columna('inventory_count_rack_state', 'closed_empty')), '20261202000315_icr_z1_2_rack_cerrado_vacio.js');
    await asegura(!(await existe('commercial.inventory_count_coverage_acts')), '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js');
    await asegura(!(await columna('inventory_counts', 'captain_user_id')), '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js');
    await asegura(!(await existe('commercial.inventory_adjustment_batches')), '20261202000601_icr_z7_lotes_de_ajuste_a_kepler.js');
    await asegura(!(await columna('inventory_count_scan_log', 'capture_kind')), '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js');
    await asegura(!(await existe('commercial.inventory_variance_causes')), '20261202000700_icr_z1_causas_aprobacion_y_contraajuste.js');
    await asegura(!(await columna('inventory_count_scan_log', 'bin_id')), '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js');
    await asegura(!(await columna('inventory_counts', 'es_prueba')), '20261202105205_icr_z_prueba_folio_de_prueba_por_anaqueles.js');
    const dict = await existe('analytics.v_existencia_dictamen')
      ? /es_prueba/.test((await trx.raw(`SELECT pg_get_viewdef('analytics.v_existencia_dictamen'::regclass) AS d`)).rows[0].d) : true;
    await asegura(!dict, '20261202105932_icr_z_prueba_reportes_excluyen_folio_de_prueba.js');
    niveles = await columna('inventory_count_scan_log', 'bin_id');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);

    let kc = '';
    for (let i = 99; i >= 80 && !kc; i--) {
      const c = String(i);
      const o = (await trx.raw(
        `SELECT (EXISTS (SELECT 1 FROM commercial.warehouses WHERE kepler_code = ?)
              OR EXISTS (SELECT 1 FROM kepler_ods.kdil WHERE sucursal = ?)) AS o`, [c, c])).rows[0].o;
      if (!o) kc = c;
    }
    if (!kc) throw new Error('No hay una clave de sucursal libre en la base local.');

    for (const p of ['CAP', 'S1', 'C1', 'C2', 'C3', 'C4', 'AP', 'AP2'] as Persona[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `zp_${p.toLowerCase()}_${s.toLowerCase()}`, nombre: `ZP ${p}`, password_hash: 'x', role_name: 'admin', activo: true })
        .returning('id');
      U[p] = u.id as string;
    }
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ZP-${s}`.slice(0, 20), name: `Prueba ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;
    for (const [code, r] of Object.entries(RACKS) as [Rack, (typeof RACKS)[Rack]][]) {
      for (const nivel of [1, 2]) {
        const [b] = await trx('commercial.warehouse_bins')
          .insert({ tenant_id: M, warehouse_id: wh, code: `${code}${nivel}`, familia: 'ubicacion', zona: r.zona, pasillo: r.pasillo, rack: r.rack, nivel, estado: 'activa', pick_sequence: r.seq + nivel })
          .returning('id');
        NIVEL[`${code}:${nivel}`] = b.id as string;
      }
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: wh }).select('id', 'code')) as { id: string; code: Rack }[]) {
      RACK[r.code] = r.id;
      RACK_DE[r.id] = r.code;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: `ZP marca ${s}` }).returning('id');
    for (const p of Object.keys(LIBRO) as Prod[]) {
      const sku = `ZP${s}${p}`.slice(0, 20);
      const [row] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `ZP ${p}`, sku, unit_sale: 'PZA', cost_base: COSTO[p] }).returning('id');
      P[p] = row.id as string;
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: LIBRO[p], c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdik').insert({ sucursal: kc, c1: kc, c2: sku, c16: COSTO[p] });
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c2: `ZP ${p}`, c11: 'PZA', c77: String(COSTO[p]) });
      await trx('kepler_ods.kdij').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 'X', c5: 'A', c6: 40, c7: 1, c8: `ZPC${p}`, c9: 1, c10: trx.fn.now(), c11: 1, c12: 'PZA', c13: COSTO[p] });
    }
    for (const [p, rack, nivel] of MAPA)
      await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: P[p], bin_id: NIVEL[`${rack}:${nivel}`], presentacion: 1, papel: 'exhibicion_tienda' });
    // El ritmo ABC lee la clasificación: P1 clase A.
    await trx('commercial.abc_classification').insert({ tenant_id: M, warehouse_id: wh, product_id: P.P1, abc_class: 'A', annual_value: 1000 });
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
    process.stdout.write(`\n[ICR.Z.PRUEBA] ═══ NOTAS ═══\n${notas.map((n) => `  · ${n}`).join('\n')}\n`);
  });

  it('1 · Abrir: la pantalla lista los anaqueles; aisle_ids con cycle → 400; el folio de prueba siembra SÓLO sus productos', async () => {
    const lista = await conteo('CAP').anaquelesParaPrueba(wh);
    notas.push(`anaqueles para elegir: ${lista.map((a) => `${a.code}(${a.niveles} niveles, ${a.productos} prod.)`).join(', ')}`);
    expect(lista.map((a) => a.code)).toEqual(['TA01', 'TA02', 'TB01', 'BA01']);
    expect(lista[0].name).toBe('Tienda - Pasillo A - Rack 1');
    expect(lista.find((a) => a.id === RACK.TA02)?.productos).toBe(2);

    // ⛔ Negativa: anaqueles con un cíclico.
    const r400 = await rechazo(conteo('CAP').openCount({ warehouse_id: wh, type: 'cycle', product_ids: [P.P1], recount_threshold_pct: 5, aisle_ids: [RACK.TA01] }));
    expect(r400?.status).toBe(400);
    expect(r400?.message).toMatch(/TOTAL/);
    // ⛔ Negativa: más de 3 anaqueles.
    const r4 = await rechazo(conteo('CAP').openCount({ warehouse_id: wh, type: 'full', recount_threshold_pct: 5, aisle_ids: [RACK.TA01, RACK.TA02, RACK.TB01, RACK.BA01] }));
    expect(r4?.status).toBe(400);

    // El payload de la pantalla «Abrir folio» con la casilla de prueba y dos anaqueles.
    const r: any = await conteo('CAP').openCount({
      warehouse_id: wh, type: 'full', freeze_movements: true, blind_double_count: true, recount_threshold_pct: 5,
      captain_user_id: U.CAP, aisle_ids: [RACK.TA01, RACK.TA02],
    });
    folio = r.id;
    notas.push(`folio ${r.folio}: es_prueba=${r.es_prueba} anaqueles=${r.test_aisles.join(',')} renglones=${r.expected_items} fuente=${r.stock_source} congela=${r.freeze_movements}`);
    expect(r.es_prueba).toBe(true);
    expect(r.freeze_movements).toBe(false); // un ensayo no congela la sucursal
    expect(r.stock_source).toBe('erp_libro');
    const items = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('product_id', 'expected_qty');
    const prods = items.map((i: any) => (Object.keys(P) as Prod[]).find((k) => P[k] === i.product_id)).sort();
    expect(prods).toEqual(['P1', 'P2', 'P5']);
    expect(Number(items.find((i: any) => i.product_id === P.P1).expected_qty)).toBe(10); // la foto REAL del libro
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first();
    expect(f.es_prueba).toBe(true);
    expect(f.notes).toMatch(/Folio de prueba/);

    await conteo('CAP').setAssignments(folio, 'counter', ['C1', 'C2', 'C3', 'C4'].map((p) => U[p as Persona]));
    await conteo('CAP').setAssignments(folio, 'supervisor', [U.S1]);
  });

  it('2 · Cola: sólo los 2 anaqueles elegidos (+ el montón); dos vueltas por personas distintas', async () => {
    await cola('C1').takeNext(folio);
    const v1 = await trx('commercial.inventory_count_rack_state').where({ count_id: folio, pass: 1 }).select('aisle_id');
    const codigos = v1.map((x: any) => (x.aisle_id ? RACK_DE[x.aisle_id] : 'montón')).sort();
    notas.push(`cola vuelta 1: ${codigos.join(', ')}`);
    expect(codigos).toEqual(['TA01', 'TA02', 'montón']);

    // Trabajo en serie (como en piso con 2 personas): quien tiene anaquel lo cuenta (con su nivel), lo
    // cierra y recibe el siguiente; cuando la cola ya no le da nada, entra la siguiente persona.
    const rackDe = (r: any): { aisle: string | null; pass: number } | null => {
      const rack = r?.rack ?? r?.siguiente?.rack;
      return rack ? { aisle: rack.aisle_id ?? null, pass: Number(rack.pass) } : null;
    };
    const quien: Record<string, Persona> = {};
    for (const p of ['C1', 'C2', 'C3', 'C4'] as Persona[]) {
      let h = rackDe(await cola(p).takeNext(folio));
      for (let i = 0; h && i < 10; i++) {
        const rack = h.aisle ? RACK_DE[h.aisle] : null;
        quien[`${rack ?? 'montón'} v${h.pass}`] = p;
        const caps = rack ? FISICO[rack] ?? [] : [];
        for (const c of caps) {
          await conteo(p).submitCount(folio, {
            product_id: P[c.p], quantity: c.q, scan_uuid: randomUUID(), capture_pass: h.pass, aisle_id: h.aisle ?? undefined,
            capture_kind: 'add', ...(niveles && rack ? { bin_id: NIVEL[`${rack}:${c.nivel}`] } : {}),
          } as never);
        }
        const vacios = niveles && rack ? [1, 2].filter((n) => !caps.some((c) => c.nivel === n)).map((n) => NIVEL[`${rack}:${n}`]) : undefined;
        const fin = await cola(p).finish(folio, (caps.length ? { aisle_id: h.aisle, ...(vacios?.length ? { niveles_vacios: vacios } : {}) } : { aisle_id: h.aisle, vacio: true }) as never);
        h = rackDe(fin);
      }
    }
    notas.push(`quién contó: ${Object.entries(quien).map(([k, v]) => `${k}=${v}`).join(' · ')}`);
    expect(quien['TA01 v1']).not.toBe(quien['TA01 v2']);
    expect(quien['TA02 v1']).not.toBe(quien['TA02 v2']);
    const filas = await trx('commercial.inventory_count_rack_state').where({ count_id: folio }).select('aisle_id', 'pass', 'status', 'finished_by');
    notas.push(`cola final: ${filas.map((x: any) => `${x.aisle_id ? RACK_DE[x.aisle_id] : 'montón'} v${x.pass} ${x.status}`).join(' · ')}`);
    expect(filas).toHaveLength(6);
    expect(filas.every((x: any) => x.status === 'done')).toBe(true);
    const p1 = await renglon('P1');
    expect([Number(p1.count_1), Number(p1.count_2)]).toEqual([8, 8]);
  });

  it('3 · Compuerta: la condición 1 mide SÓLO los 2 anaqueles; verde; actas de las dos vueltas', async () => {
    for (const tipo of ['transito', 'camionetas', 'terceros'])
      await compuerta('CAP').declararFuera(folio, { tipo, nota: 'no hay', evidencia: [] } as never);
    const m: any = await compuerta('CAP').proponerMuestra(folio, 'TA');
    await compuerta('CAP').guardarMuestra(folio, { zona: 'TA', ronda: m.ronda, renglones: m.renglones.map((x: any) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: x.direccion === 'captura_a_anaquel' })) } as never);
    const g: any = await compuerta('CAP').gate(folio, 200);
    const c1 = g.condiciones.find((c: any) => c.numero === 1);
    notas.push(`compuerta: ${g.condiciones.map((c: any) => `${c.numero}:${c.estado}(${c.cifra?.texto ?? ''})`).join(' · ')} · bloqueos=${JSON.stringify(g.bloqueos)} · c1.universo=${c1?.universo}`);
    expect(c1?.cifra?.de).toBe(2); // TB01 y BA01 no son del folio
    expect(c1?.cifra?.hechas).toBe(2);
    expect(c1?.universo).toMatch(/PRUEBA/);
    expect(g.condiciones.find((c: any) => c.numero === 5)?.cifra?.de).toBe(1); // sólo la zona TA: desde `[ICR.UI.15]` (2-dic) la zona del supervisor es el pasillo
    expect(g.puede_aplicar_cero).toBe(true);
    const a1 = await rechazo(compuerta('CAP').sign(folio));
    expect(a1).toBeNull();
    const av = await rechazo(conteo('CAP').advancePass(folio, { desde_fase: 1 }));
    if (av) notas.push(`advancePass: ${av.status} ${av.code} ${av.message.slice(0, 160)}`);
    expect(av).toBeNull();
    const a2 = await rechazo(compuerta('CAP').sign(folio));
    if (a2) notas.push(`acta v2: ${a2.status} ${a2.code} ${a2.message.slice(0, 200)}`);
    expect(a2).toBeNull();
  });

  it('4 · Cierre con cuadre a cero y lotes de ajuste marcados PRUEBA', async () => {
    const c = await rechazo(conteo('S1').computeDiscrepancies(folio));
    if (c) notas.push(`compute: ${c.status} ${c.message.slice(0, 160)}`);
    const p1 = await renglon('P1');
    if (p1.final_qty == null || p1.reason_code == null) {
      const r = await rechazo(conteo('S1').resolveItem(folio, p1.id, { final_qty: 8, reason_code: 'merma' }));
      if (r) notas.push(`resolveItem P1: ${r.status} ${r.code} ${r.message.slice(0, 160)}`);
    }
    const ap = await rechazo(conteo('AP2').approveAdjustment(folio, { notes: 'ensayo' }));
    if (ap) notas.push(`segunda firma: ${ap.status} ${ap.code} ${ap.message.slice(0, 160)}`);
    const rec = await rechazo(conteo('AP').reconcile(folio));
    if (rec) notas.push(`reconcile: ${rec.status} ${rec.code} ${rec.message.slice(0, 300)}`);
    expect(rec).toBeNull();
    const f = await trx('commercial.inventory_counts').where({ id: folio }).first();
    expect(f.status).toBe('reconciled');
    const exp = await trx('commercial.inventory_investigations')
      .whereIn('source_item_id', trx('commercial.inventory_count_items').where({ count_id: folio }).select('id'))
      .count<{ n: string }[]>('* as n');
    expect(Number(exp[0].n)).toBe(0); // un ensayo no abre expedientes de Prevención

    const gen = await rechazo(ajuste('AP').generar(folio, {}));
    if (gen) notas.push(`generar: ${gen.status} ${gen.message.slice(0, 200)}`);
    expect(gen).toBeNull();
    const aj: any = await ajuste('CAP').resumen(folio);
    notas.push(`ajuste: es_prueba=${aj.es_prueba} lotes=${aj.lotes.map((l: any) => `${l.documento}/${l.estado}/${l.cantidad_total}`).join(', ')} declarado[0]=${aj.declarado[0]} terminado=${aj.terminado} falta=${JSON.stringify(aj.falta)}`);
    expect(aj.es_prueba).toBe(true);
    expect(aj.declarado[0]).toMatch(/PRUEBA/);
    expect(aj.terminado).toBe(false);
    const nd = aj.lotes.find((l: any) => l.documento === 'N-D-30');
    expect(nd?.estado).toBe('generado');
    expect(Number(nd?.cantidad_total)).toBe(2); // P1: 8 contra 10

    // El informe final lleva el rótulo.
    const inf: any = await new InventoryInformeService(tk as never, ctx('CAP') as never, ajuste('CAP')).informe(folio);
    notas.push(`informe: ${inf.portada?.titulo} · estado=${inf.portada?.estado}`);
    expect(inf.portada.titulo).toMatch(/^FOLIO DE PRUEBA/);
    expect(inf.portada.es_prueba).toBe(true);
  });

  it('5 · ⛔ Negativas: nada sale a Kepler (409 FOLIO_DE_PRUEBA)', async () => {
    const aj: any = await ajuste('CAP').resumen(folio);
    const lote = aj.lotes.find((l: any) => l.id);
    expect(lote).toBeTruthy();
    for (const [que, p] of [
      ['exportar lote', ajuste('AP').exportar(folio, lote.id, {})],
      ['exportar copia', ajuste('AP').exportar(folio, lote.id, { copia: true })],
      ['acusar', ajuste('S1').acusar(folio, lote.id, { kepler_folio: 'X-1' } as never)],
      ['escritor directo', ajuste('AP').escribirEnKepler(folio)],
      ['archivo viejo (kepler-export)', conteo('AP').keplerAdjustmentExport(folio)],
      ['acuse viejo', conteo('S1').keplerExportAck(folio, { kepler_folio: 'X-1' })],
    ] as [string, Promise<unknown>][]) {
      const r = await rechazo(p);
      notas.push(`${que} → ${r ? `${r.status} ${r.code}` : 'PASÓ'}`);
      expect(r?.status, que).toBe(409);
      expect(r?.code, que).toBe('FOLIO_DE_PRUEBA');
    }
    const l = await trx('commercial.inventory_adjustment_batches').where({ id: lote.id }).first();
    expect(l.estado).toBe('generado'); // nada cambió
  });

  it('6 · ⛔ Reportes reales: el folio de prueba no mueve la exactitud, el «último conteo» ni el dictamen — y el CONTROL sí', async () => {
    const medir = async () => {
      const ira: any = await conteo('CAP').iraMetrics({ warehouse_id: wh });
      const due: any = await new InventoryAbcService(tk as never).cycleDue({ warehouse_id: wh, only_due: false });
      const p1 = (due.items ?? []).find((x: any) => x.product_id === P.P1);
      const dic = await trx('analytics.v_existencia_dictamen').where({ warehouse_id: wh, product_id: P.P1 }).first('apoyo');
      return { folios: ira.folios, items: ira.total_items, ultimo: p1?.last_counted_at ?? null, apoyo: dic?.apoyo ?? null };
    };
    const conPrueba = await medir();
    notas.push(`con el folio de PRUEBA reconciliado: ${JSON.stringify(conPrueba)}`);
    expect(conPrueba.folios).toBe(0);
    expect(conPrueba.items).toBe(0);
    expect(conPrueba.ultimo).toBeNull();
    expect(conPrueba.apoyo).not.toBe('conteo_fisico');

    // CONTROL: el mismo folio marcado REAL sí mueve los tres (el instrumento mide; no es un cero de fábrica).
    await trx('commercial.inventory_counts').where({ id: folio }).update({ es_prueba: false, test_aisle_ids: null });
    const real = await medir();
    notas.push(`CONTROL, el mismo folio como real: ${JSON.stringify(real)}`);
    expect(real.folios).toBe(1);
    expect(real.items).toBe(3);
    expect(real.ultimo).not.toBeNull();
    expect(real.apoyo).toBe('conteo_fisico');

    // CONTROL del 409: con la marca quitada, la misma exportación ya NO se niega por ser de prueba
    // (el 409 FOLIO_DE_PRUEBA lo produce la marca, no otra regla).
    const aj: any = await ajuste('CAP').resumen(folio);
    const lote = aj.lotes.find((l: any) => l.id);
    const ex = await rechazo(ajuste('AP').exportar(folio, lote.id, {}));
    notas.push(`CONTROL exportar sin la marca → ${ex ? `${ex.status} ${ex.code}` : 'exportado'}`);
    expect(ex?.code ?? null).not.toBe('FOLIO_DE_PRUEBA');
  });
});
