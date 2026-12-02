/**
 * `[ICR.Z.A3]` **Los indicadores y el rastro contra Postgres real** (transacción revertida).
 *
 * Siembra un folio TOTAL trimestral con respuesta conocida —mapa de 3 ubicaciones, 6 renglones con
 * costo y causa, capturas de dos personas a ritmo fijo, una liberación, un recuento, un acta de
 * Kepler anterior y una venta del día del corte— y verifica que `leerIndicadores` +
 * `calcularIndicadores` dan las cifras hechas a mano, y que `leerRastro` arma el rastro.
 *
 * ⭐ CONTROL entre dos implementaciones: el ritmo que calcula TypeScript (`percentil`) tiene que dar
 * lo mismo que la C2 del script en SQL (`percentile_cont`) sobre las mismas capturas.
 *
 * El arnés es el de `compuerta.it.spec.ts`: sólo con `TP_IT_DB` LOCAL, se niega si el
 * `system_identifier` es el de prod, y todo vive en UNA transacción que se revierte.
 * ⚠️ Corre como el usuario de la conexión: RLS y los GRANT de `app_runtime` NO se ejercen acá.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { calcularIndicadores } from './indicadores';
import { leerIndicadores } from './indicadores.lectura';
import { CONSULTAS_CUADRILLA } from './indicadores.consultas';
import { leerRastro } from './rastro.lectura';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string): string => resolvePath(__dirname, `../../../../../../database/migrations-newdb/${f}`);

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z.A3] NO MEDIDO: sin TP_IT_DB los indicadores no se ejercen contra base real.');

suite('[ICR.Z.A3] Indicadores y rastro del folio (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const s = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const CORTE = '2027-02-28T15:00:00.000Z'; // 09:00 hora de México
  const U: Record<'ana' | 'beto' | 'cata', string> = { ana: '', beto: '', cata: '' };
  const I: Record<string, string> = {};
  let wh = '';
  let folio = '';
  let kc = '';
  let conVistaDeCorte = false;

  const existe = async (obj: string): Promise<boolean> => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const faltan: string[] = [];
    for (const rel of ['commercial.v_warehouse_racks', 'commercial.inventory_count_rack_state', 'commercial.inventory_count_scan_log', 'kepler_ods.kdm1', 'kepler_ods.kdm2', 'kepler_ods.kdil'])
      if (!(await existe(rel))) faltan.push(rel);
    if (faltan.length) throw new Error(`NO MEDIDO: a la base le falta estructura (${faltan.join(', ')}). Migrá la base local.`);

    // La vista del acta de corte: si la base local no la tiene, se crea DENTRO de la transacción con
    // la definición de su migración (se revierte con todo lo demás).
    if (!(await existe('analytics.v_inventory_cut_documents')) && (await existe('analytics.transfer_dest_map'))) {
      const mig = createRequire(__filename)(MIG('20261201213233_icr_z_c0_documentos_del_corte_y_transito.js')) as { SELECT_SQL: string };
      await trx.raw(`CREATE VIEW analytics.v_inventory_cut_documents AS ${mig.SELECT_SQL}`);
    }
    conVistaDeCorte = await existe('analytics.v_inventory_cut_documents');

    for (const k of Object.keys(U) as (keyof typeof U)[]) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrza3_${k}_${s.toLowerCase()}`, nombre: `Persona ${k}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[k] = u.id as string;
    }
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z.A3 marca' }).returning('id');
    kc = `Y${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRA3-${s}`, name: `ICR.Z.A3 ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;

    // ── El mapa: 3 ubicaciones ──
    const rack: Record<string, string> = {};
    for (const [code, zona, n, seq] of [['TA011', 'T', 1, 10], ['TA021', 'T', 2, 20], ['BA011', 'B', 1, 30]] as const) {
      const [r] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: wh, code, familia: 'ubicacion', zona, pasillo: 'A', rack: n, nivel: 1, estado: 'activa', pick_sequence: seq })
        .returning('id');
      rack[code] = r.id as string;
    }

    // ── El folio: TOTAL trimestral, tolerancia 0, abierto al corte ──
    const conCorte = (await trx.raw(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_counts' AND column_name='cut_at') AS ok`)).rows[0].ok;
    const [f] = await trx('commercial.inventory_counts')
      .insert({
        tenant_id: M, warehouse_id: wh, folio: `INV-A3-${s}`.slice(0, 30), type: 'full', ritmo: 'trimestral', status: 'counting',
        stock_source: 'erp', recount_threshold_pct: 0, created_at: CORTE, started_at: CORTE, ...(conCorte ? { cut_at: CORTE } : {}),
      })
      .returning('id');
    folio = f.id as string;

    // ── Los renglones (libro, contado, costo sin IVA, causa) ──
    //  A: 10 → 8 a $5 (merma)  · B: 0 → 3 a $2 (encontrado) · C: 4 sin contar a $10 · N: −3 sin contar a $1
    //  E: 7 → 7 a $3           · F: 5 → vuelta 1: 5, vuelta 2: 6, a $1
    const defs: { k: string; foto: number; c1: number | null; c2: number | null; costo: number; causa: string | null }[] = [
      { k: 'A', foto: 10, c1: 8, c2: null, costo: 5, causa: 'merma' },
      { k: 'B', foto: 0, c1: 3, c2: null, costo: 2, causa: 'encontrado' },
      { k: 'C', foto: 4, c1: null, c2: null, costo: 10, causa: null },
      { k: 'N', foto: -3, c1: null, c2: null, costo: 1, causa: null },
      { k: 'E', foto: 7, c1: 7, c2: null, costo: 3, causa: null },
      { k: 'F', foto: 5, c1: 5, c2: 6, costo: 1, causa: null },
    ];
    for (const d of defs) {
      const sku = `A3${s}${d.k}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `Producto ${d.k}`, sku }).returning('id');
      const [it] = await trx('commercial.inventory_count_items')
        .insert({
          tenant_id: M, count_id: folio, product_id: p.id, expected_qty: d.foto, count_1: d.c1, count_2: d.c2,
          counted_by_1: d.c1 == null ? null : U.ana, counted_by_2: d.c2 == null ? null : U.beto,
          unit_cost: d.costo, reason_code: d.causa, unit_label: 'PZA', status: d.c1 == null ? 'pending' : 'counted',
        })
        .returning('id');
      I[d.k] = it.id as string;
      I[`sku${d.k}`] = sku;
    }

    // ── Capturas: ana 12 a 1 min (11 min activos → 65.45/h) en TA01; beto 10 a 2 min (18 min → 33.33/h) en TA02 ──
    const cap = async (por: string, rk: string, item: string, q: number, seg: number): Promise<void> => {
      await trx('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: trx.raw('gen_random_uuid()'), item_id: item, slot: 'count_1',
        applied_by: por, applied_at: trx.raw(`?::timestamptz + make_interval(secs => ?)`, [CORTE, seg]), quantity: q, quantity_native: q, aisle_id: rk,
      });
    };
    for (let n = 0; n < 12; n++) await cap(U.ana, rack.TA011, n === 11 ? I.A : I.E, n === 11 ? 8 : 7, 600 + n * 60);
    for (let n = 0; n < 10; n++) await cap(U.beto, rack.TA021, I.B, 3, 600 + n * 120);

    // ── La cola: TA01 y TA02 cerradas en la vuelta 1 (10 y 20 min), TA02 liberada una vez; BA01 libre ──
    const cola = async (rk: string, status: string, min: number | null, liberada: boolean, quien: string): Promise<void> => {
      await trx('commercial.inventory_count_rack_state').insert({
        tenant_id: M, count_id: folio, aisle_id: rk, pass: 1, status,
        taken_at: min == null ? null : trx.raw(`?::timestamptz`, [CORTE]),
        finished_at: min == null ? null : trx.raw(`?::timestamptz + make_interval(mins => ?)`, [CORTE, min]),
        finished_by: min == null ? null : quien,
        released_at: liberada ? trx.raw(`?::timestamptz`, [CORTE]) : null,
        released_by: liberada ? U.cata : null,
        held_by: trx.raw('ARRAY[?]::uuid[]', [quien]),
      });
    };
    await cola(rack.TA011, 'done', 10, false, U.ana);
    await cola(rack.TA021, 'done', 20, true, U.beto);
    await cola(rack.BA011, 'free', null, false, U.cata);

    // ── Recuento: C no está (lo buscó cata, que no lo contó) ──
    if (await existe('commercial.inventory_count_recounts'))
      await trx('commercial.inventory_count_recounts').insert({ tenant_id: M, count_id: folio, item_id: I.C, list: 'pasan_a_cero', result: 'no_esta', recounted_by: U.cata });

    // ── Kepler: el inventario anterior (17-sep-2026): 4 contados, 1 faltante → 75 % ──
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'A', c4: 45, c5: 1, c6: 'A3-45', c9: '2026-09-17', c43: 'N' });
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'D', c4: 30, c5: 1, c6: 'A3-30', c9: '2026-09-17', c43: 'N' });
    for (const [n, k] of ['A', 'B', 'E', 'F'].entries())
      await trx('kepler_ods.kdm2').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'A', c4: 45, c5: 1, c6: 'A3-45', c7: n + 1, c8: I[`sku${k}`], c9: 1 });
    await trx('kepler_ods.kdm2').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'D', c4: 30, c5: 1, c6: 'A3-30', c7: 1, c8: I.skuA, c9: 1 });

    // ── Una venta de A el día del corte, capturada a las 08:30 (antes del corte de las 09:00) ──
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'A3-V1', c9: '2027-02-28', c43: 'N', c68: '2027-02-28', c69: '08:30' });
    await trx('kepler_ods.kdm2').insert({ sucursal: kc, c1: kc, c2: 'U', c3: 'D', c4: 10, c5: 1, c6: 'A3-V1', c7: 1, c8: I.skuA, c9: 2, c11: 'PZA' });
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: I.skuA, c4: 10, c8: 0, c9: 0, c7: '2027-02-28' });
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const leer = async () => calcularIndicadores(await leerIndicadores(trx, folio, () => new Date(CORTE)), { horas_objetivo: 4 });

  it('⭐ las cifras del folio, hechas a mano', async () => {
    const i = await leer();
    expect(i.lectura.ok).toBe(true);
    expect(i.folio).toMatchObject({ tipo: 'full', sucursal: kc, tolerancia_pct: 0 });
    // Comparables contados: A, B, E, F → sólo E sin diferencia.
    expect(i.exactitud).toMatchObject({ medido: true, valor: { contados: 4, dentro: 1, pct: 25, exacta_pct: 25 } });
    expect(i.linea_base).toMatchObject({ medido: true, valor: { pct: 75, fecha: '2026-09-17', contados: 4, sucursal: kc } });
    expect(i.cobertura).toMatchObject({ medido: true, valor: { total: 3, cerradas: 2, libres: 1, pct: 66.7 } });
    expect(i.pasan_a_cero).toMatchObject({ medido: true, valor: { renglones: 1, valor_sin_iva: 40, sin_costo: 0 } });
    // A −10 · B +6 · C −40 · N +3 · F +1 → neta −40, bruta 60; inventario 10×5 + 4×10 + 7×3 + 5×1 = 116.
    expect(i.diferencia).toMatchObject({
      medido: true,
      valor: { neta_sin_iva: -40, bruta_sin_iva: 60, inventario_teorico_sin_iva: 116, bruta_pct_del_inventario: 51.72, renglones_con_diferencia: 5 },
    });
    expect(i.cambio_entre_vueltas).toMatchObject({ medido: true, valor: { con_dos_vueltas: 1, cambiaron: 1, pct: 100 } });
    expect(i.intervenciones).toMatchObject({ medido: true, valor: { liberaciones: 1, cantidades_fijadas_a_mano: 0 } });
    expect(i.tiempo_por_ubicacion).toMatchObject({ medido: true, valor: { mediana_min: 15, ubicaciones: 2 } });
    // La vuelta 1 no terminó (BA01 libre): la cuadrilla sale como MÍNIMO, no como recomendación.
    expect(i.cuadrilla.medido).toBe(false);
  });

  it('⭐ CONTROL: el ritmo de TypeScript = la C2 del script en SQL, sobre las mismas capturas', async () => {
    const i = await leer();
    if (!i.ritmo.medido) throw new Error(i.ritmo.motivo);
    const c2 = CONSULTAS_CUADRILLA.find((q) => q.id === 'C2');
    const { rows } = await trx.raw(c2?.sql ?? '', { count_id: folio });
    expect(Number(rows[0].personas)).toBe(i.ritmo.valor.personas);
    expect(Number(rows[0].ritmo_mediana)).toBe(i.ritmo.valor.mediana);
    expect(Number(rows[0].ritmo_p25)).toBe(i.ritmo.valor.p25);
    expect(Number(rows[0].ritmo_p75)).toBe(i.ritmo.valor.p75);
    expect(Number(rows[0].utilizacion_pct)).toBe(i.ritmo.valor.utilizacion_pct);
    // Y a mano: 65.45 y 33.33 → mediana 49.4.
    expect(i.ritmo.valor.mediana).toBe(49.4);
  });

  it('el reporte: cascada, negativos, recuento y la lista por producto', async () => {
    const r = (await leer()).reporte;
    if (!r) throw new Error('sin reporte');
    expect(r.encabezado).toMatchObject({ sucursal: kc, corte_en: CORTE });
    expect(r.negativos_a_lo_contado).toMatchObject({ medido: true, valor: { renglones: 1 } });
    // Cascada: libro 10×5 + 0×2 + 4×10 − 3×1 + 7×3 + 5×1 = 113; contado = 113 − 40 = 73 = 8×5 + 3×2 + 7×3 + 6×1.
    expect(r.cascada).toMatchObject({ medido: true, valor: { libro_sin_iva: 113, contado_sin_iva: 73 } });
    if (await existe('commercial.inventory_count_recounts'))
      expect(r.pasados_a_cero_tras_recuento).toMatchObject({ medido: true, valor: { renglones: 1 } });
    expect(r.conteo).toMatchObject({ medido: true, valor: { personas: 2, capturas: 22 } });
    const dp = r.diferencias_por_producto;
    if (!dp.medido) throw new Error(dp.motivo);
    expect(dp.valor.renglones.map((x) => [x.que_se_hace.codigo, x.valor_sin_iva])).toEqual([
      ['sin_causa', -40],
      ['salida_e_investigacion', -10],
      ['ajuste', 6],
      ['entrada_negativo', 3],
      ['sin_causa', 1],
    ]);
  });

  it('el rastro de A: vuelta con quién y dónde, documentos alrededor del corte, venta y qué se hace', async () => {
    const r = await leerRastro(trx, folio, I.A, () => new Date(CORTE));
    expect(r.lectura.ok).toBe(true);
    expect(r.item).toMatchObject({ libro_al_corte: 10, contado: 8, diferencia: -2, causa_code: 'merma' });
    expect(r.vueltas).toMatchObject({ medido: true, valor: [{ vuelta: 1, cantidad: 8, persona: 'Persona ana', ubicacion: 'TA01' }] });
    expect(r.fijado_a_mano).toEqual({ medido: true, valor: null, universo: expect.any(String) });
    expect(r.venta_desde_ultimo_conteo).toMatchObject({ medido: true, valor: { vendio: true, ultima_venta: '2027-02-28', ultimo_acta: '2026-09-17' } });
    expect(r.que_se_hace).toMatchObject({ codigo: 'salida_e_investigacion', documento: 'N-D-30' });
    if (conVistaDeCorte)
      expect(r.documentos_kepler).toMatchObject({ medido: true, valor: [{ doc_class: 'venta', cantidad: 2, unidad: 'PZA', lado: 'antes', capturado_en: '2027-02-28 08:30' }] });
    else expect(r.documentos_kepler.medido).toBe(false);
  });

  it('[ICR.Z1.14] el rastro muestra lo que se sumó y se deshizo, y marca qué ya no cuenta', async () => {
    const col = (await trx.raw(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_scan_log' AND column_name='undoes_scan_uuid') AS ok`)).rows[0].ok;
    if (!col) return; // NO MEDIDO en una base sin la migración 20261202000639
    await trx.raw('SAVEPOINT z114');
    try {
      const [{ id: suma }] = (await trx.raw(`SELECT gen_random_uuid() AS id`)).rows;
      await trx('commercial.inventory_count_scan_log').insert({ tenant_id: M, count_id: folio, scan_uuid: suma, item_id: I.E, slot: 'count_1', applied_by: U.cata, applied_at: trx.raw(`?::timestamptz + interval '2 hours'`, [CORTE]), quantity: 2, quantity_native: 2, capture_kind: 'add' });
      await trx('commercial.inventory_count_scan_log').insert({ tenant_id: M, count_id: folio, scan_uuid: trx.raw('gen_random_uuid()'), item_id: I.E, slot: 'count_1', applied_by: U.cata, applied_at: trx.raw(`?::timestamptz + interval '3 hours'`, [CORTE]), capture_kind: 'undo', undoes_scan_uuid: suma });
      const r = await leerRastro(trx, folio, I.E);
      if (!r.vueltas.medido) throw new Error(r.vueltas.motivo);
      const de = r.vueltas.valor.filter((c) => c.persona === 'Persona cata');
      expect(de.map((c) => [c.clase, c.viva, c.cantidad])).toEqual([['add', false, 2], ['undo', false, null]]);
      // Las de ana siguen vivas: el undo de cata no toca la identidad de otra persona.
      expect(r.vueltas.valor.filter((c) => c.persona === 'Persona ana').every((c) => c.clase === 'replace')).toBe(true);
    } finally {
      await trx.raw('ROLLBACK TO SAVEPOINT z114');
    }
  });

  it('⭐ `[ICR.Z1.3]` (integración) la hora del TELÉFONO para el ritmo, el NIVEL en el rastro y los niveles vacíos en la cobertura', async () => {
    const col = (await trx.raw(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_scan_log' AND column_name='client_captured_at') AS ok`)).rows[0].ok;
    if (!col) { console.log('[ICR.Z1.3] NO MEDIDO: falta la migración 20261202005143.'); return; }
    const ana = async () => {
      const e = await leerIndicadores(trx, folio, () => new Date(CORTE));
      if (!e.personas.ok) throw new Error('personas no leídas');
      return e.personas.datos.find((p) => p.capturas === 12);
    };
    // CONTROL: sin hora del teléfono, el ritmo de ana es el de llegada (11 min activos); sin nivel; 0 vacíos.
    expect((await ana())?.min_activos).toBeCloseTo(11, 6);
    expect((await leerRastro(trx, folio, I.A)).vueltas).toMatchObject({ medido: true });
    const r0 = await leerRastro(trx, folio, I.A);
    if (r0.vueltas.medido) expect(r0.vueltas.valor[0].nivel).toBeNull();
    let cob = (await leer()).cobertura;
    if (cob.medido) expect(cob.valor.niveles_declarados_vacios).toBe(0);

    const binDe = async (code: string): Promise<string> => String((await trx('commercial.warehouse_bins').where({ warehouse_id: wh, code }).first('id')).id);
    const rack = { TA011: await binDe('TA011'), TA021: await binDe('TA021') };
    await trx.raw('SAVEPOINT z13');
    try {
      // La cola sin red: las capturas llegaron cuando llegaron, pero en el teléfono iban cada 2 minutos.
      await trx.raw(
        `UPDATE commercial.inventory_count_scan_log l
            SET client_captured_at = ?::timestamptz + make_interval(secs => 600 + 120 * (sub.n - 1))
           FROM (SELECT scan_uuid, row_number() OVER (ORDER BY applied_at) AS n
                   FROM commercial.inventory_count_scan_log WHERE count_id = ? AND applied_by = ?) sub
          WHERE l.scan_uuid = sub.scan_uuid`,
        [CORTE, folio, U.ana]);
      expect((await ana())?.min_activos).toBeCloseTo(22, 6);
      // El nivel de la captura de A (TA011) sale en su rastro.
      await trx('commercial.inventory_count_scan_log').where({ count_id: folio, item_id: I.A }).update({ bin_id: rack.TA011 });
      const r = await leerRastro(trx, folio, I.A);
      if (!r.vueltas.medido) throw new Error(r.vueltas.motivo);
      expect(r.vueltas.valor[0].nivel).toBe('TA011');
      // Un nivel declarado vacío entra a la cobertura.
      await trx('commercial.inventory_count_level_state').insert({ tenant_id: M, count_id: folio, aisle_id: rack.TA021, pass: 1, bin_id: rack.TA021, empty: true, declared_by: U.beto });
      cob = (await leer()).cobertura;
      if (!cob.medido) throw new Error(cob.motivo);
      expect(cob.valor.niveles_declarados_vacios).toBe(1);
      expect(cob.universo).toContain('Niveles declarados vacíos');
    } finally {
      await trx.raw('ROLLBACK TO SAVEPOINT z13');
    }
  });

  it('un renglón de otro folio no se lee: el rastro lo dice, no inventa', async () => {
    const r = await leerRastro(trx, folio, '00000000-0000-0000-0000-000000000000');
    expect(r.lectura.ok).toBe(false);
    expect(r.item).toBeNull();
  });
});
