/**
 * `[ICR.Z1.C]` **Las consultas de la compuerta contra Postgres real** (transacción revertida).
 *
 * Arma un folio total completo —mapa de racks con niveles, cola con dos vueltas, capturas con
 * correcciones, asignaciones en tienda y bodega, el libro de Kepler (`kdil`) y el último acta
 * (`kdm1` N-A-45)— y verifica que `leerEntradaCompuerta` lo lee como la compuerta lo necesita y que
 * `evaluarCompuerta` contesta lo que debe. Lo que la lectura RESUELVE en SQL (la captura viva por
 * identidad, «cerrada» con varias vueltas, la asignación por nivel llevada a su rack, «quién lo
 * contó», la venta desde el último acta) no lo puede probar un doble en memoria.
 *
 * El arnés es el de `inventory-count.escrituras.it.spec.ts`: sólo corre con `TP_IT_DB` LOCAL, compara
 * el `system_identifier` contra prod y todo vive en UNA transacción que se revierte.
 * ⚠️ Corre como el usuario de la conexión: RLS y los GRANT de `app_runtime` NO se ejercen acá.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { evaluarCompuerta, type ProductoDeLaFoto, type UbicacionDelMapa } from './compuerta';
import { leerEntradaCompuerta, PIEZAS_QUE_FALTAN } from './compuerta.sql';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = (f: string): string => `../../../../../../database/migrations-newdb/${f}`;

async function migUp(rel: string, k: Knex): Promise<void> {
  const m = createRequire(__filename)(resolvePath(__dirname, rel)) as { up: (k: Knex) => Promise<void> };
  await m.up(k);
}

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[ICR.Z1.C] NO MEDIDO: sin TP_IT_DB las consultas de la compuerta no se ejercen contra base real.');

suite('[ICR.Z1.C] La compuerta lee la base (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const s = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const RELOJ = new Date('2027-02-28T15:00:00.000Z');
  const reloj = (): Date => RELOJ;

  /** Ids del escenario. */
  const U: Record<'ana' | 'beto' | 'cata' | 'eli', string> = { ana: '', beto: '', cata: '', eli: '' };
  const R: Record<'TA01' | 'TA02' | 'BA01', string> = { TA01: '', TA02: '', BA01: '' };
  const P: Record<'A' | 'B' | 'C' | 'D' | 'E', string> = { A: '', B: '', C: '', D: '', E: '' };
  const I: Record<'A' | 'B' | 'C' | 'D' | 'E', string> = { A: '', B: '', C: '', D: '', E: '' };
  let wh = '';
  let folio = '';
  let kc = '';

  const existe = async (obj: string): Promise<boolean> => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz1c_${corto}_${s.toLowerCase()}`, nombre: `Persona ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  async function bin(code: string, extra: Record<string, unknown>): Promise<string> {
    const [b] = await trx('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: wh, code, ...extra }).returning('id');
    return b.id as string;
  }

  /** Una captura en la bitácora, como la escribe `submitCount` (append-only). */
  async function captura(item: string, rack: string | null, por: string, q: number, segundos: number): Promise<void> {
    await trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M,
      count_id: folio,
      scan_uuid: trx.raw('gen_random_uuid()'),
      item_id: item,
      slot: 'count_1',
      applied_by: por,
      applied_at: trx.raw(`now() + make_interval(secs => ?)`, [segundos]),
      quantity: q,
      quantity_native: q,
      aisle_id: rack,
    });
  }

  async function cola(rack: string | null, pass: number, status: 'free' | 'taken' | 'done', quien: string | null): Promise<void> {
    await trx('commercial.inventory_count_rack_state').insert({
      tenant_id: M,
      count_id: folio,
      aisle_id: rack,
      pass,
      status,
      holder_id: status === 'taken' ? quien : null,
      taken_at: status === 'taken' ? trx.fn.now() : null,
      finished_at: status === 'done' ? trx.fn.now() : null,
      finished_by: status === 'done' ? quien : null,
      held_by: quien ? trx.raw('ARRAY[?]::uuid[]', [quien]) : trx.raw(`'{}'::uuid[]`),
    });
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    // `[ICR.Z1.17]` Sin la tabla de «sin nombre» la compuerta bloquea (no medido, nunca cero).
    if (!(await existe('commercial.inventory_count_unidentified_scans'))) await migUp(MIG('20261202085730_icr_z1_17_productos_sin_nombre.js'), trx);
    const faltan: string[] = [];
    for (const rel of [
      'commercial.v_warehouse_racks', 'commercial.v_product_bin_location', 'commercial.inventory_count_rack_state',
      'commercial.inventory_count_scan_log', 'kepler_ods.kdil', 'kepler_ods.kdm1',
    ]) if (!(await existe(rel))) faltan.push(rel);
    if (faltan.length) throw new Error(`NO MEDIDO: a la base le falta estructura del conteo (${faltan.join(', ')}). Migrá la base local.`);

    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z1.C marca' }).returning('id');

    kc = `Z${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRZ-${s}`, name: `ICR.Z1.C ${s}`, kepler_code: kc }).returning('id');
    wh = w.id as string;

    // ── El mapa: TA01 con dos niveles, TA02, BA01 (bodega) y una carreta (sin rack: fuera) ──
    const ub = (zona: string, rack: number, nivel: number, seq: number): Record<string, unknown> => ({
      familia: 'ubicacion', zona, pasillo: 'A', rack, nivel, estado: 'activa', pick_sequence: seq,
    });
    R.TA01 = await bin('TA011', ub('T', 1, 1, 10));
    const ta012 = await bin('TA012', ub('T', 1, 2, 11));
    R.TA02 = await bin('TA021', ub('T', 2, 1, 20));
    R.BA01 = await bin('BA011', ub('B', 1, 1, 30));
    await bin('C01', { familia: 'carreta', tipo: 'carreta', estado: 'activa' });

    // ── Productos, libro de Kepler (`kdil`: c4 existencia, c7 última venta) y su ubicación ──
    // A: en la repisa 2 de TA01 y en la bodega; vendió después del último acta.
    // B: en TA02; no vendió desde el acta. C: sobrante (Kepler 0). D: contado completo. E: capturado en 0, sin kdil.
    const defs: { k: keyof typeof P; foto: number; venta: string | null; en: string[] }[] = [
      { k: 'A', foto: 10, venta: '2027-02-20', en: [ta012, R.BA01] },
      { k: 'B', foto: 5, venta: '2027-01-02', en: [R.TA02] },
      { k: 'C', foto: 0, venta: '2027-02-25', en: [] },
      { k: 'D', foto: 7, venta: '2027-02-26', en: [R.TA01] },
      { k: 'E', foto: 2, venta: null, en: [] },
    ];
    for (const d of defs) {
      const sku = `Z${s}${d.k}`.slice(0, 20);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `Producto ${d.k} ${s}`, sku }).returning('id');
      P[d.k] = p.id as string;
      if (d.venta) {
        await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: d.foto, c8: 0, c9: 0, c6: '2026-12-01', c7: d.venta });
      }
      for (const bid of d.en) {
        await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: p.id, bin_id: bid, presentacion: 1, papel: 'exhibicion_tienda' });
      }
    }
    // El último inventario físico de esa sucursal (acta N-A-45, viva = c43 'N'), y uno CANCELADO más nuevo que NO cuenta.
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'A', c4: 45, c5: 1, c6: '0000001', c9: '2027-02-01', c43: 'N' });
    await trx('kepler_ods.kdm1').insert({ sucursal: kc, c1: kc, c2: 'N', c3: 'A', c4: 45, c5: 1, c6: '0000002', c9: '2027-02-24', c43: 'C' });

    // ── El folio total y sus renglones (foto = expected_qty; contado = count_1) ─────────────
    const [f] = await trx('commercial.inventory_counts')
      .insert({ tenant_id: M, warehouse_id: wh, folio: `INV-Z1C-${s}`.slice(0, 30), type: 'full', status: 'counting', stock_source: 'erp', created_at: '2027-02-28T13:00:00Z' })
      .returning('id');
    folio = f.id as string;
    const contado: Record<keyof typeof P, number | null> = { A: 4, B: null, C: 3, D: 7, E: 0 };
    for (const d of defs) {
      const [it] = await trx('commercial.inventory_count_items')
        .insert({ tenant_id: M, count_id: folio, product_id: P[d.k], expected_qty: d.foto, count_1: contado[d.k], counted_by_1: contado[d.k] === null ? null : U.ana })
        .returning('id');
      I[d.k] = it.id as string;
    }

    // ── Capturas: A en TA01 (repisa 2) por ana; D en TA01, CORREGIDA de 5 a 7; C en TA02 por beto;
    //    E capturado 2 y CORREGIDO a 0 (la viva es 0: no cuenta como captura con cantidad). ─
    await captura(I.A, R.TA01, U.ana, 4, 1);
    await captura(I.D, R.TA01, U.ana, 5, 2);
    await captura(I.D, R.TA01, U.ana, 7, 3);
    await captura(I.C, R.TA02, U.beto, 3, 4);
    await captura(I.E, R.TA02, U.beto, 2, 5);
    await captura(I.E, R.TA02, U.beto, 0, 6);

    // ── La cola: TA01 cerrada en la vuelta 1 y su vuelta 2 LIBRE; TA02 cerrada; BA01 cerrada sin capturas por cata; montón cerrado.
    await cola(R.TA01, 1, 'done', U.ana);
    await cola(R.TA01, 2, 'free', null);
    await cola(R.TA02, 1, 'done', U.beto);
    await cola(R.BA01, 1, 'done', U.cata);
    await cola(null, 1, 'done', U.eli);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const leer = () => leerEntradaCompuerta(trx, folio, reloj);
  const ubicacion = (us: UbicacionDelMapa[], id: string): UbicacionDelMapa => {
    const u = us.find((x) => x.id === id);
    if (!u) throw new Error(`sin ubicación ${id}`);
    return u;
  };
  const producto = (ps: ProductoDeLaFoto[], id: string): ProductoDeLaFoto => {
    const p = ps.find((x) => x.product_id === id);
    if (!p) throw new Error(`sin producto ${id}`);
    return p;
  };

  it('⭐ el mapa: 3 racks (los niveles se juntan en su rack), la carreta fuera, «cerrada» es de la vuelta que se evalúa', async () => {
    const e = await leer();
    expect(e.lectura).toEqual({ ok: true, leida_en: RELOJ.toISOString() });
    if (!e.mapa.medido) throw new Error(e.mapa.motivo);
    const us = e.mapa.datos.ubicaciones;
    expect(us.map((u) => u.id).sort()).toEqual([R.TA01, R.TA02, R.BA01].sort());
    expect(e.mapa.datos.fuera_del_universo).toBe(1);
    // ⭐ (integración, 2-dic) TA01: vuelta 1 cerrada y su vuelta 2 ya nació LIBRE. El folio está en la
    // vuelta 1: para SU acta, TA01 está cerrada (antes miraba todas las vueltas y el acta de la vuelta 1
    // no se podía firmar entre vueltas — lo encontró la simulación).
    expect(ubicacion(us, R.TA01)).toMatchObject({ estado: 'cerrada', zona: 'TA', orden: 10, productos_capturados: 2 });
    // TA02: E se corrigió a 0 → sólo C cuenta como capturado.
    expect(ubicacion(us, R.TA02)).toMatchObject({ estado: 'cerrada', productos_capturados: 1 });
    // ⛔ BA01 cerrada sin capturas, y «vacía a propósito» no se puede saber: NULL, no false.
    expect(ubicacion(us, R.BA01)).toMatchObject({ estado: 'cerrada', productos_capturados: 0, vacia_a_proposito: null, zona: 'BA' });
    expect(e.mapa.datos.sin_rack).toEqual({ estado: 'cerrada', tomada_por: null });
    expect(e.mapa.datos.congelado_en).toBeNull();

    // ⛔ NEGATIVA: el mismo folio en la vuelta 2 mira las filas y capturas de la vuelta 2: TA01 abierta
    // (su vuelta 2 libre, sin capturas de esa vuelta) y TA02 nunca entregada en esa vuelta.
    await trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: 2 });
    try {
      const e2 = await leer();
      if (!e2.mapa.medido) throw new Error(e2.mapa.motivo);
      expect(ubicacion(e2.mapa.datos.ubicaciones, R.TA01)).toMatchObject({ estado: 'libre', productos_capturados: 0 });
      expect(ubicacion(e2.mapa.datos.ubicaciones, R.TA02)).toMatchObject({ estado: 'nunca_entregada' });
    } finally {
      await trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: 1 });
    }
  });

  it('⭐ los productos: foto, contado vivo, ubicación por rack, quién lo contó y la venta desde el último acta', async () => {
    const e = await leer();
    if (!e.productos.medido) throw new Error(e.productos.motivo);
    const ps = e.productos.datos;
    expect(ps).toHaveLength(5);

    const a = producto(ps, P.A);
    expect(a).toMatchObject({ foto: 10, contado: 4, vendio_desde_ultimo_conteo: true });
    // La asignación está en la REPISA 2 (TA012) y se lleva a su rack TA01, donde sí se capturó.
    expect(a.ubicaciones.sort((x, y) => x.codigo.localeCompare(y.codigo))).toEqual([
      { ubicacion_id: R.BA01, codigo: 'BA01', capturado_aqui: false },
      { ubicacion_id: R.TA01, codigo: 'TA01', capturado_aqui: true },
    ]);
    // Contaron A: ana (capturó y tuvo TA01) y cata (cerró BA01, donde vive). Nadie más.
    expect(a.contaron.sort()).toEqual([U.ana, U.cata].sort());

    // B: no lo capturó nadie, pero beto recorrió su rack → beto «lo contó». Vendió ANTES del acta vivo.
    const bb = producto(ps, P.B);
    expect(bb).toMatchObject({ foto: 5, contado: null, vendio_desde_ultimo_conteo: false });
    expect(bb.contaron).toEqual([U.beto]);
    expect(bb.ubicaciones).toEqual([{ ubicacion_id: R.TA02, codigo: 'TA02', capturado_aqui: false }]);

    // ⛔ El acta CANCELADA del 24-feb no cuenta: si contara, la venta de A (20-feb) saldría «no vendió».
    // E: sin fila en kdil → la venta NO se mide (null), no «no vendió».
    expect(producto(ps, P.E)).toMatchObject({ foto: 2, contado: 0, vendio_desde_ultimo_conteo: null });
    expect(producto(ps, P.C)).toMatchObject({ foto: 0, contado: 3 });
  });

  it('⭐ la compuerta sobre lo leído: no puede, y cada condición dice por qué', async () => {
    const r = evaluarCompuerta(await leer(), { ahora: RELOJ });
    expect(r.puede_aplicar_cero).toBe(false);
    const [c1, c2, c3, c4, c5] = r.condiciones;

    // 1: en la vuelta 1, sólo BA01 falta: cerrada sin capturas (no capturar no es cero). TA01 cerró
    //    su vuelta 1; su vuelta 2 libre es trabajo del acta de la vuelta 2, no de ésta.
    expect(c1.estado).toBe('falta');
    expect(c1.cifra).toMatchObject({ hechas: 2, de: 3 });
    expect(c1.faltan.items.map((x) => [x.clave, x.estado])).toEqual([
      [R.BA01, 'cerrada_sin_capturas'],
    ]);
    expect(c1.universo).toContain('1 ubicación sin rack');

    // 2: B y E pasan a cero (A va antes que nada por vender, pero A no pasa a cero);
    //    A faltó en BA01 (ICR.Z1.12). `[ICR.Z1.6]` La pieza de recuentos YA existe (migración
    //    20261202000427): medida y sin ningún recuento → «falta», con la lista visible. Sin la tabla
    //    sería NO MEDIDO (lo prueba compuerta.service.it.spec.ts tirándola en un savepoint).
    const conRecuentos = await existe('commercial.inventory_count_recounts');
    expect(c2.estado).toBe(conRecuentos ? 'falta' : 'no_medida');
    if (!conRecuentos) expect(c2.no_medido).toContain(PIEZAS_QUE_FALTAN.recuentos.motivo);
    expect(c2.faltan.items.map((x) => [x.lista, x.clave])).toEqual([
      ['pasan_a_cero', P.E], // venta sin medir: va antes que la que NO vendió
      ['pasan_a_cero', P.B],
      ['falto_en_una_ubicacion', `${P.A}:${R.BA01}`],
    ]);

    // 3: C es sobrante y nadie lo revisó (o la pieza no existe → sin medir).
    expect(c3.estado).toBe(conRecuentos ? 'falta' : 'no_medida');
    expect(c3.faltan.items.map((x) => x.clave)).toEqual([P.C]);

    // 4 y 5: nada declarado ni muestreado → «falta» (o sin medir sin la tabla); nunca «hecho».
    expect(c4.estado).toBe((await existe('commercial.inventory_count_out_of_route')) ? 'falta' : 'no_medida');
    expect(c5.estado).toBe((await existe('commercial.inventory_count_samples')) ? 'falta' : 'no_medida');
    expect(c5.universo).toBe('2 zonas del mapa: Bodega · pasillo A, Tienda · pasillo A.');
  });

  it('CONTROL: con la cola cerrada y las piezas que faltan provistas, la misma lectura SÍ abre la compuerta', async () => {
    await trx('commercial.inventory_count_rack_state').where({ count_id: folio, aisle_id: R.TA01, pass: 2 })
      .update({ status: 'done', finished_at: trx.fn.now(), finished_by: U.beto, held_by: trx.raw('ARRAY[?]::uuid[]', [U.beto]) });
    const e = await leer();
    if (!e.mapa.medido) throw new Error();
    // La pieza «cerrada vacía a propósito» no existe: se inyecta como la escribiría el modelo nuevo.
    for (const u of e.mapa.datos.ubicaciones) if (u.id === R.BA01) u.vacia_a_proposito = true;
    const ahora = RELOJ;
    const entrada = {
      ...e,
      recuentos: {
        medido: true as const,
        datos: [
          { product_id: P.B, ubicacion_id: null, por: U.eli, resultado: 'no_esta' as const, en: ahora.toISOString() },
          { product_id: P.E, ubicacion_id: null, por: U.eli, resultado: 'no_esta' as const, en: ahora.toISOString() },
          { product_id: P.A, ubicacion_id: R.BA01, por: U.eli, resultado: 'no_esta' as const, en: ahora.toISOString() },
        ],
      },
      revisiones_de_sobrante: { medido: true as const, datos: [{ product_id: P.C, por: U.eli, en: ahora.toISOString() }] },
      fuera_de_recorrido: {
        medido: true as const,
        datos: (['transito', 'camionetas', 'terceros'] as const).map((tipo) => ({ tipo, declarado_por: U.eli, en: ahora.toISOString(), nota: 'no hay', evidencia: [] })),
      },
      muestra_por_zona: {
        medido: true as const,
        datos: [
          { zona: 'TA', resultado: 'aprobada' as const, revisadas: 4, de: 4 },
          { zona: 'BA', resultado: 'aprobada' as const, revisadas: 2, de: 2 },
        ],
      },
    };
    const r = evaluarCompuerta(entrada, { ahora });
    expect(r.condiciones.map((c) => c.estado)).toEqual(['cumplida', 'cumplida', 'cumplida', 'cumplida', 'cumplida']);
    expect(r.puede_aplicar_cero).toBe(true);

    // ⛔ NEGATIVA sobre el mismo dato: el recuento de A en BA01 lo hace cata, que CERRÓ BA01 → no vale.
    entrada.recuentos.datos[2] = { ...entrada.recuentos.datos[2], por: U.cata };
    expect(evaluarCompuerta(entrada, { ahora }).puede_aplicar_cero).toBe(false);
  });

  it('⛔ lectura fallida (id inválido): sale `lectura.ok = false`, nunca verde, y la transacción sigue viva', async () => {
    const e = await leerEntradaCompuerta(trx, 'no-es-un-uuid', reloj);
    expect(e.lectura.ok).toBe(false);
    expect(e.mapa.medido).toBe(false);
    expect(evaluarCompuerta(e, { ahora: RELOJ }).puede_aplicar_cero).toBe(false);
    // El savepoint se revirtió solo: la transacción de la prueba sigue sirviendo.
    expect((await trx.raw('SELECT 1 AS ok')).rows[0].ok).toBe(1);
  });

  it('⛔ folio inexistente: lectura fallida, no «folio vacío»', async () => {
    const e = await leerEntradaCompuerta(trx, '00000000-0000-0000-0000-000000000000', reloj);
    expect(e.lectura.ok).toBe(false);
    expect(evaluarCompuerta(e, { ahora: RELOJ }).puede_aplicar_cero).toBe(false);
  });

  it('⛔ `[ICR.T0]` un renglón contado SIN equivalencia entra NO MEDIDO, nunca con su cantidad cruda; fijado a mano por una persona, vuelve a medirse', async () => {
    // Todo en un savepoint propio que se revierte: las pruebas de arriba no ven este cambio.
    const sp = await trx.transaction();
    try {
      // La lectura con las piezas que el modelo no tiene provistas (como en el CONTROL de arriba,
      // que dejó la cola cerrada): así lo único que puede apagar la compuerta es este renglón.
      const conPiezas = async () => {
        const e = await leerEntradaCompuerta(sp, folio, reloj);
        if (e.mapa.medido) for (const u of e.mapa.datos.ubicaciones) if (u.id === R.BA01) u.vacia_a_proposito = true;
        const en = RELOJ.toISOString();
        return {
          e,
          r: evaluarCompuerta(
            {
              ...e,
              recuentos: {
                medido: true as const,
                datos: [
                  { product_id: P.B, ubicacion_id: null, por: U.eli, resultado: 'no_esta' as const, en },
                  { product_id: P.E, ubicacion_id: null, por: U.eli, resultado: 'no_esta' as const, en },
                  { product_id: P.A, ubicacion_id: R.BA01, por: U.eli, resultado: 'no_esta' as const, en },
                ],
              },
              revisiones_de_sobrante: { medido: true as const, datos: [{ product_id: P.C, por: U.eli, en }] },
              fuera_de_recorrido: {
                medido: true as const,
                datos: (['transito', 'camionetas', 'terceros'] as const).map((tipo) => ({ tipo, declarado_por: U.eli, en, nota: 'no hay', evidencia: [] })),
              },
              muestra_por_zona: {
                medido: true as const,
                datos: [
                  { zona: 'TA', resultado: 'aprobada' as const, revisadas: 4, de: 4 },
                  { zona: 'BA', resultado: 'aprobada' as const, revisadas: 2, de: 2 },
                ],
              },
            },
            { ahora: RELOJ },
          ),
        };
      };

      // CONTROL: tal como está, la compuerta abre y C entra con lo contado (3).
      const antes = await conPiezas();
      expect(antes.r.puede_aplicar_cero).toBe(true);
      if (!antes.e.productos.medido) throw new Error(antes.e.productos.motivo);
      expect(producto(antes.e.productos.datos, P.C).contado).toBe(3);

      // C se contó «3 CJA» y nadie sabe cuántas piezas trae la caja.
      await sp('commercial.inventory_count_items').where({ id: I.C }).update({ count_1_unit: 'CJA', count_1_factor: null });
      const sinEq = await conPiezas();
      expect(sinEq.e.productos.medido).toBe(false);
      const motivo = sinEq.e.productos.medido ? '' : sinEq.e.productos.motivo;
      expect(motivo).toMatch(/^1 producto se contó en caja o paquete sin saber cuántas piezas trae/);
      expect(sinEq.r.puede_aplicar_cero).toBe(false);
      const [, c2, c3] = sinEq.r.condiciones;
      expect([c2.estado, c3.estado]).toEqual(['no_medida', 'no_medida']);
      expect(c2.no_medido).toEqual([motivo]);
      expect(c3.no_medido).toEqual([motivo]);
      // ⛔ Y nunca como cumplida: lo no medido no se pinta verde.
      expect(c2.cumplida || c3.cumplida).toBe(false);

      // Resuelto por el SISTEMA (sin `resolved_by`): el número sigue siendo el crudo → sigue sin medirse.
      await sp('commercial.inventory_count_items').where({ id: I.C }).update({ status: 'resolved', final_qty: 3 });
      expect((await leerEntradaCompuerta(sp, folio, reloj)).productos.medido).toBe(false);

      // CONTROL: fijado a mano POR UNA PERSONA (36 piezas, con motivo): es la decisión, se compara esa.
      await sp('commercial.inventory_count_items').where({ id: I.C }).update({ final_qty: 36, resolved_by: U.eli, reason_code: 'error_conteo' });
      const fijado = await conPiezas();
      if (!fijado.e.productos.medido) throw new Error(fijado.e.productos.motivo);
      expect(producto(fijado.e.productos.datos, P.C).contado).toBe(36);
      expect(fijado.r.puede_aplicar_cero).toBe(true);
    } finally {
      await sp.rollback();
    }
    // El savepoint se fue: C vuelve a ser lo que era.
    const c = await trx('commercial.inventory_count_items').where({ id: I.C }).first('count_1_unit', 'final_qty');
    expect(c).toEqual({ count_1_unit: null, final_qty: null });
  });

  it('⭐ `[ICR.Z1.7]` (integración) lo capturado SÓLO en un anaquel ajeno no cubre un producto con teórico: sigue sin contar', async () => {
    const col = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='warehouse_bins' AND column_name='inventory_class'`)).rows.length > 0;
    if (!col) { console.log('[ICR.Z1.7] NO MEDIDO: falta la migración 20261202072156.'); return; }
    // CONTROL: A (foto 10) se capturó en TA01 (venta): cuenta 4.
    const antes = await leer();
    if (!antes.productos.medido) throw new Error(antes.productos.motivo);
    expect(producto(antes.productos.datos, P.A).contado).toBe(4);
    const sp = await trx.transaction();
    try {
      // TA01 resulta ser consignación (ajeno): lo de A sólo apareció ahí.
      await sp('commercial.warehouse_bins').where({ warehouse_id: wh }).whereIn('code', ['TA011', 'TA012']).update({ inventory_class: 'ajeno' });
      const e = await leerEntradaCompuerta(sp, folio, reloj);
      if (!e.productos.medido) throw new Error(e.productos.motivo);
      expect(producto(e.productos.datos, P.A).contado).toBeNull();
      // C (foto 0, capturado en TA02, venta) no cambia.
      expect(producto(e.productos.datos, P.C).contado).toBe(3);
      // Y va a la lista de recuento («pasan a cero»).
      const c2 = evaluarCompuerta(e, { ahora: RELOJ }).condiciones[1];
      expect(c2.faltan.items.some((x) => x.product_id === P.A)).toBe(true);
    } finally {
      await sp.rollback();
    }
  });

  it('⭐ `[ICR.Z1.3]` (integración) los NIVELES y «lo cuenta otro»: una ubicación sólo cierra con cada nivel cubierto y sin productos dejados para otra persona', async () => {
    if (!(await existe('commercial.inventory_count_level_state'))) {
      console.log('[ICR.Z1.3] NO MEDIDO: falta la migración 20261202005143 en la base local.');
      return;
    }
    const sp = await trx.transaction();
    try {
      const nivel = async (code: string): Promise<string> => String((await sp('commercial.warehouse_bins').where({ warehouse_id: wh, code }).first('id')).id);
      const ta012 = await nivel('TA012');
      const ta021 = await nivel('TA021');
      const leerSp = () => leerEntradaCompuerta(sp, folio, reloj);
      const mapa = async () => { const e = await leerSp(); if (!e.mapa.medido) throw new Error(e.mapa.motivo); return e.mapa.datos.ubicaciones; };
      const c1 = async () => evaluarCompuerta(await leerSp(), { ahora: RELOJ }).condiciones[0];

      // CONTROL: sin información de nivel (capturas viejas, sin bin_id) rige la regla de siempre.
      expect(ubicacion(await mapa(), R.TA01).niveles_sin_cubrir).toBeUndefined();
      expect(ubicacion(await mapa(), R.TA01).estado).toBe('cerrada');

      // ⛔ Una captura CON nivel en TA011: TA01 pasa a medirse por nivel y TA012 queda sin cubrir.
      await sp('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: sp.raw('gen_random_uuid()'), item_id: I.D, slot: 'count_1',
        applied_by: U.ana, applied_at: sp.raw(`now() + interval '1 hour'`), quantity: 7, quantity_native: 7, aisle_id: R.TA01, bin_id: R.TA01,
      });
      expect(ubicacion(await mapa(), R.TA01).niveles_sin_cubrir).toEqual(['TA012']);
      let k = await c1();
      expect(k.faltan.items.find((x) => x.clave === R.TA01)).toMatchObject({ estado: 'niveles_sin_cubrir' });
      expect(k.faltan.items.find((x) => x.clave === R.TA01)?.detalle).toContain('TA012');
      expect(k.trabajo).toContain('niveles sin contar ni declarar vacíos');

      // ⭐ Declarar TA012 vacío en esta vuelta lo cubre: TA01 vuelve a estar cerrada.
      await sp('commercial.inventory_count_level_state').insert({ tenant_id: M, count_id: folio, aisle_id: R.TA01, pass: 1, bin_id: ta012, empty: true, declared_by: U.ana });
      expect(ubicacion(await mapa(), R.TA01).niveles_sin_cubrir).toEqual([]);
      k = await c1();
      expect(k.faltan.items.find((x) => x.clave === R.TA01)).toBeUndefined();

      // ⛔ «Lo cuenta otro» en TA02 (B, nivel TA021) sin contar: TA02 no está cerrada y B es un pendiente con su renglón.
      await sp('commercial.inventory_count_needs_other_counter').insert({ tenant_id: M, count_id: folio, item_id: I.B, product_id: P.B, aisle_id: R.TA02, pass: 1, bin_id: ta021, reported_by: U.beto });
      const ta02 = ubicacion(await mapa(), R.TA02);
      expect(ta02.lo_cuenta_otro?.map((o) => o.item_id)).toEqual([I.B]);
      expect(ta02.niveles_sin_cubrir).toEqual([]); // el nivel se visitó: lo dejó ahí
      k = await c1();
      const otro = k.faltan.items.find((x) => x.estado === 'lo_cuenta_otro');
      expect(otro).toMatchObject({ item_id: I.B, ubicacion_id: R.TA02 });
      expect(otro?.detalle).toContain('nadie lo ha contado');
      const hechasConOtro = k.cifra.hechas;

      // ⭐ Otra persona lo cuenta en TA02 en esta vuelta: deja de estar pendiente y TA02 cierra.
      await sp('commercial.inventory_count_scan_log').insert({
        tenant_id: M, count_id: folio, scan_uuid: sp.raw('gen_random_uuid()'), item_id: I.B, slot: 'count_1',
        applied_by: U.eli, applied_at: sp.raw(`now() + interval '1 hour'`), quantity: 5, quantity_native: 5, aisle_id: R.TA02, bin_id: ta021,
      });
      expect(ubicacion(await mapa(), R.TA02).lo_cuenta_otro).toBeUndefined();
      k = await c1();
      expect(k.faltan.items.find((x) => x.estado === 'lo_cuenta_otro')).toBeUndefined();
      expect(k.cifra.hechas).toBe((hechasConOtro ?? 0) + 1);
    } finally {
      await sp.rollback();
    }
  });
});
