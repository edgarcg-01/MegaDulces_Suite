/**
 * `[ICR.Z1.6]` + `[ICR.Z1.5]` + `[ICR.UI.1]` **La compuerta en el sistema, contra Postgres real**
 * (transacción revertida): el endpoint de la compuerta, los recuentos, la muestra por zona, lo fuera
 * de recorrido, la firma del acta y el candado de `advancePass` en un folio total.
 *
 * Arnés de `inventory-count.escrituras.it.spec.ts`: sólo con `TP_IT_DB` LOCAL (compara el
 * `system_identifier` contra prod), el servicio REAL con su `tk` apuntando a la transacción de la
 * prueba (un SAVEPOINT por llamada). Si a la base le faltan las migraciones de esta fase, se aplican
 * DENTRO de la transacción (se revierten con ella).
 * ⚠️ Corre como el usuario de la conexión: RLS y los GRANT de `app_runtime` NO se ejercen acá.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryGateService, CODIGOS_COMPUERTA, type CompuertaDelFolio } from './compuerta.service';
import { InventoryCountService } from '../inventory-count.service';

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
if (!URL) console.log('[ICR.Z1.6] NO MEDIDO: sin TP_IT_DB la compuerta, los recuentos y la firma del acta no se ejercen contra base real.');

interface Rechazo {
  status: number;
  code: string | null;
  message: string;
  body: unknown;
}

async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
  let err: unknown = null;
  try {
    await p;
  } catch (e) {
    err = e ?? new Error('rechazo sin error');
  }
  if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
  const x = err as { getStatus?: () => number; getResponse?: () => unknown; message?: string };
  const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
  const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : null;
  return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code, message: String(x.message ?? err), body };
}

suite('[ICR.Z1.6] La compuerta en el sistema (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const s = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<'sup' | 'otro_sup' | 'ana' | 'beto' | 'cata' | 'eli', string> = { sup: '', otro_sup: '', ana: '', beto: '', cata: '', eli: '' };
  const R: Record<'TA01' | 'TA02' | 'BA01', string> = { TA01: '', TA02: '', BA01: '' };
  const P: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
  const I: Record<'A' | 'B' | 'C' | 'D', string> = { A: '', B: '', C: '', D: '' };
  let wh = '';
  let folio = '';

  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-gate-it' }) });
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const gateSvc = (uid: string) => new InventoryGateService(tk as never, ctx(uid) as never);
  const conteo = (uid: string) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const existe = async (obj: string): Promise<boolean> => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrgate_${corto}_${s.toLowerCase()}`, nombre: `Gate ${corto}`, password_hash: 'x', role_name: 'admin', activo: true })
      .returning('id');
    return u.id as string;
  }
  async function bin(code: string, extra: Record<string, unknown>): Promise<string> {
    const [b] = await trx('commercial.warehouse_bins').insert({ tenant_id: M, warehouse_id: wh, code, ...extra }).returning('id');
    return b.id as string;
  }
  async function captura(f: string, item: string, rack: string, por: string, q: number, seg: number, slot = 'count_1'): Promise<void> {
    await trx('commercial.inventory_count_scan_log').insert({
      tenant_id: M, count_id: f, scan_uuid: trx.raw('gen_random_uuid()'), item_id: item, slot, applied_by: por,
      applied_at: trx.raw(`now() + make_interval(secs => ?)`, [seg]), quantity: q, quantity_native: q, aisle_id: rack,
    });
  }
  async function cerrar(f: string, rack: string, quien: string, vacio: boolean | null = false): Promise<void> {
    await trx('commercial.inventory_count_rack_state').insert({
      tenant_id: M, count_id: f, aisle_id: rack, pass: 1, status: 'done', finished_at: trx.fn.now(), finished_by: quien,
      held_by: trx.raw('ARRAY[?]::uuid[]', [quien]), closed_empty: vacio,
      closed_empty_by: vacio ? quien : null, closed_empty_at: vacio ? trx.fn.now() : null,
    });
  }
  // `ritmo` distinto por folio: un almacén admite UN folio vivo por ritmo (commercial_inv_counts_one_open_per_wh_ritmo).
  async function folioTotal(etiqueta: string, ritmo: 'adhoc' | 'diario' | 'mensual' | 'trimestral' = 'adhoc'): Promise<string> {
    const [f] = await trx('commercial.inventory_counts')
      .insert({ tenant_id: M, warehouse_id: wh, folio: `INV-GT-${etiqueta}-${s}`.slice(0, 30), type: 'full', ritmo, status: 'counting', stock_source: 'erp', blind_double_count: false })
      .returning('id');
    await trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: f.id, user_id: U.sup, assignment_role: 'supervisor', assigned_by: U.sup });
    return f.id as string;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Las migraciones de esta fase, dentro de la transacción si la base no las tiene (idempotentes).
    const tieneVacio = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_rack_state' AND column_name='closed_empty'`)).rows.length > 0;
    if (!tieneVacio) await migUp(MIG('20261202000315_icr_z1_2_rack_cerrado_vacio.js'), trx);
    const tienePliegue = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_count_scan_log' AND column_name='undoes_scan_uuid'`)).rows.length > 0;
    if (!tienePliegue) await migUp(MIG('20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js'), trx);
    if (!(await existe('commercial.inventory_count_coverage_acts'))) await migUp(MIG('20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js'), trx);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    // `[ICR.Z1.17]` Sin la tabla de «sin nombre» la compuerta bloquea (no medido, nunca cero).
    if (!(await existe('commercial.inventory_count_unidentified_scans'))) await migUp(MIG('20261202085730_icr_z1_17_productos_sin_nombre.js'), trx);

    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z1.6 marca' }).returning('id');
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRG-${s}`, name: `ICR.Z1.6 ${s}` }).returning('id');
    wh = w.id as string;
    const ub = (zona: string, rack: number, seq: number): Record<string, unknown> => ({ familia: 'ubicacion', zona, pasillo: 'A', rack, nivel: 1, estado: 'activa', pick_sequence: seq });
    R.TA01 = await bin('TA011', ub('T', 1, 10));
    R.TA02 = await bin('TA021', ub('T', 2, 20));
    R.BA01 = await bin('BA011', ub('B', 1, 30));

    // A: foto 10, en TA01, contado completo · B: foto 5, en TA02, NADIE lo capturó → pasa a cero
    // C: foto 0, capturado 3 en TA02 → sobrante · D: foto 4, en TA01 y BA01, capturado 2 en TA01 → faltó en BA01.
    const defs: { k: keyof typeof P; foto: number; en: string[]; precio: number }[] = [
      { k: 'A', foto: 10, en: [R.TA01], precio: 5 },
      { k: 'B', foto: 5, en: [R.TA02], precio: 7 },
      { k: 'C', foto: 0, en: [], precio: 9 },
      { k: 'D', foto: 4, en: [R.TA01, R.BA01], precio: 11 },
    ];
    for (const d of defs) {
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `Gate ${d.k} ${s}`, sku: `G${s}${d.k}`.slice(0, 20) }).returning('id');
      P[d.k] = p.id as string;
      for (const bid of d.en) await trx('commercial.bin_assignments').insert({ tenant_id: M, warehouse_id: wh, product_id: p.id, bin_id: bid, presentacion: 1, papel: 'exhibicion_tienda' });
    }

    folio = await folioTotal('A');
    const contado: Record<keyof typeof P, { q: number | null; por: string | null }> = {
      A: { q: 10, por: U.ana }, B: { q: null, por: null }, C: { q: 3, por: U.beto }, D: { q: 2, por: U.ana },
    };
    for (const d of defs) {
      const [it] = await trx('commercial.inventory_count_items')
        .insert({ tenant_id: M, count_id: folio, product_id: P[d.k], expected_qty: d.foto, unit_cost: d.precio, count_1: contado[d.k].q, counted_by_1: contado[d.k].por })
        .returning('id');
      I[d.k] = it.id as string;
    }
    await trx('commercial.inventory_count_assignments').insert([
      { tenant_id: M, count_id: folio, user_id: U.ana, assignment_role: 'counter', assigned_by: U.sup },
      { tenant_id: M, count_id: folio, user_id: U.beto, assignment_role: 'counter', assigned_by: U.sup },
    ]);
    await captura(folio, I.A, R.TA01, U.ana, 10, 1);
    await captura(folio, I.D, R.TA01, U.ana, 2, 2);
    await captura(folio, I.C, R.TA02, U.beto, 3, 3);
    await cerrar(folio, R.TA01, U.ana);
    await cerrar(folio, R.TA02, U.beto);
    // BA01 cerrada VACÍA a propósito por cata.
    await cerrar(folio, R.BA01, U.cata, true);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const cond = (c: CompuertaDelFolio, n: number) => {
    const x = c.condiciones.find((y) => y.numero === n);
    if (!x) throw new Error(`sin condición ${n}`);
    return x;
  };

  it('⛔ sólo el supervisor DEL FOLIO: otro supervisor y un folio sin supervisor → 403 con su código', async () => {
    const r = await rechazo(gateSvc(U.otro_sup).gate(folio));
    expect([r.status, r.code]).toEqual([403, CODIGOS_COMPUERTA.noEresSupervisor]);
    const [f] = await trx('commercial.inventory_counts')
      .insert({ tenant_id: M, warehouse_id: wh, folio: `INV-GT-SS-${s}`.slice(0, 30), type: 'full', ritmo: 'diario', status: 'counting' })
      .returning('id');
    const r2 = await rechazo(gateSvc(U.sup).gate(f.id as string));
    expect(r2.status).toBe(403);
    expect(r2.message).toContain('no tiene supervisor asignado');
  });

  it('⭐ la compuerta medida en el servidor: las 5 condiciones con su estado, listas ciegas con dónde buscar y quién NO recuenta', async () => {
    const c = await gateSvc(U.sup).gate(folio);
    expect(c.frescura.estado).toBe('fresca');
    expect(c.no_medido).toEqual([]);
    expect(c.puede_aplicar_cero).toBe(false);
    // 1: las tres cerradas (BA01 vacía a propósito cuenta).
    expect(cond(c, 1)).toMatchObject({ estado: 'cumplida', cifra: { hechas: 3, de: 3 } });
    // 2: B pasa a cero y D faltó en BA01. Ninguna sin medir: la pieza existe.
    const c2 = cond(c, 2);
    expect(c2.estado).toBe('falta');
    const b = c2.faltan.items.find((x) => x.lista === 'pasan_a_cero');
    expect(b).toMatchObject({ product_id: P.B, item_id: I.B, donde_buscar: [{ ubicacion_id: R.TA02, codigo: 'TA02' }], no_debe_recontar: ['Gate beto'] });
    const d = c2.faltan.items.find((x) => x.lista === 'falto_en_una_ubicacion');
    expect(d).toMatchObject({ product_id: P.D, ubicacion_id: R.BA01, donde_buscar: [{ ubicacion_id: R.BA01, codigo: 'BA01' }] });
    expect(d?.no_debe_recontar?.sort()).toEqual(['Gate ana', 'Gate cata']);
    // 3, 4, 5: medidas y pendientes.
    expect([cond(c, 3).estado, cond(c, 4).estado, cond(c, 5).estado]).toEqual(['falta', 'falta', 'falta']);
    // ⛔ Ciega: ni la foto ni lo contado viajan a la pantalla.
    const json = JSON.stringify(c);
    expect(json).not.toMatch(/"(foto|contado|expected_qty|count_1|valor)"/);
    expect(c.acta).toEqual({ firmada: false, firmas: [] });
  });

  it('⛔ NEGATIVA: con la compuerta roja NO se firma (409 con la compuerta) y no queda acta', async () => {
    const r = await rechazo(gateSvc(U.sup).sign(folio));
    expect([r.status, r.code]).toEqual([409, CODIGOS_COMPUERTA.noVerde]);
    expect((r.body as { compuerta: CompuertaDelFolio }).compuerta.puede_aplicar_cero).toBe(false);
    expect(await trx('commercial.inventory_count_coverage_acts').where({ count_id: folio })).toHaveLength(0);
  });

  it('⛔ forzar sin motivo → 400; forzando CON motivo un folio total sin acta → 409, y el folio sigue contando', async () => {
    expect((await rechazo(conteo(U.sup).advancePass(folio, { forzar: true }))).status).toBe(400);
    const r = await rechazo(conteo(U.sup).advancePass(folio, { forzar: true, motivo: 'ya es tarde, se cierra así' }));
    expect([r.status, r.code]).toEqual([409, 'ACTA_DE_COBERTURA_SIN_FIRMAR']);
    expect((await trx('commercial.inventory_counts').where({ id: folio }).first('status')).status).toBe('counting');
  });

  it('⛔ un recuento de quien SÍ contó el producto se rechaza; de otra persona cuenta para la compuerta', async () => {
    // beto recorrió TA02: no puede recontar B.
    const r = await rechazo(gateSvc(U.sup).registrarRecuento(folio, { item_id: I.B, lista: 'pasan_a_cero', resultado: 'no_esta', recontado_por: U.beto }));
    expect([r.status, r.code]).toEqual([409, CODIGOS_COMPUERTA.yaLoConto]);
    // «Faltó en una ubicación» sin ubicación → 400.
    expect((await rechazo(gateSvc(U.sup).registrarRecuento(folio, { item_id: I.D, lista: 'falto_en_una_ubicacion', resultado: 'no_esta', recontado_por: U.eli }))).status).toBe(400);

    await gateSvc(U.sup).registrarRecuento(folio, { item_id: I.B, ubicacion_id: R.TA02, lista: 'pasan_a_cero', resultado: 'no_esta', recontado_por: U.eli });
    await gateSvc(U.sup).registrarRecuento(folio, { item_id: I.D, ubicacion_id: R.BA01, lista: 'falto_en_una_ubicacion', resultado: 'no_esta', recontado_por: U.eli });
    await gateSvc(U.sup).registrarRecuento(folio, { item_id: I.C, lista: 'sobrante', resultado: 'encontrado', recontado_por: U.eli, nota: 'sí estaba' });
    const c = await gateSvc(U.sup).gate(folio);
    expect(cond(c, 2)).toMatchObject({ estado: 'cumplida', cifra: { hechas: 2, de: 2 } });
    expect(cond(c, 3)).toMatchObject({ estado: 'cumplida', cifra: { hechas: 1, de: 1 } });
    expect(c.recuentos).toHaveLength(3);
    expect(c.recuentos.every((x) => x.valido && x.recontado_por === 'Gate eli' && x.registrado_por === 'Gate sup')).toBe(true);
  });

  it('fuera de recorrido: nota corta → 400; los tres declarados cumplen la condición 4', async () => {
    expect((await rechazo(gateSvc(U.sup).declararFuera(folio, { tipo: 'terceros', nota: 'x' }))).status).toBe(400);
    for (const tipo of ['transito', 'camionetas', 'terceros'] as const) await gateSvc(U.sup).declararFuera(folio, { tipo, nota: 'no hay', evidencia: [] });
    // Volver a declarar CORRIGE, no duplica.
    await gateSvc(U.sup).declararFuera(folio, { tipo: 'transito', nota: 'T-1180 en camino', evidencia: ['T-1180'] });
    const c = await gateSvc(U.sup).gate(folio);
    expect(cond(c, 4).estado).toBe('cumplida');
    expect(c.fuera_de_recorrido.find((x) => x.tipo === 'transito')).toMatchObject({ nota: 'T-1180 en camino', evidencia: ['T-1180'] });
    expect(await trx('commercial.inventory_count_out_of_route').where({ count_id: folio })).toHaveLength(3);
  });

  it('⭐ [ICR.Z1.5] la muestra: ciega y estable; coincide lo calcula el servidor; > 2 diferencias = falla y ronda nueva', async () => {
    const m1 = await gateSvc(U.sup).proponerMuestra(folio, 'TA');
    const m1b = await gateSvc(U.sup).proponerMuestra(folio, 'TA');
    expect(m1.renglones).toEqual(m1b.renglones); // estable al recargar
    expect(m1.ronda).toBe(1);
    expect(m1.renglones.length).toBeGreaterThan(0);
    expect(JSON.stringify(m1)).not.toMatch(/capturado|contado|foto/);

    // Una persona dice que TODO falta del anaquel: captura→anaquel no coincide, anaquel→captura sí si no se capturó.
    const todoNo = await gateSvc(U.sup).guardarMuestra(folio, {
      zona: 'TA', ronda: 1, renglones: m1.renglones.map((x) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: false })),
    });
    const capturados = m1.renglones.filter((x) => x.direccion === 'captura_a_anaquel').length;
    expect(capturados).toBeGreaterThan(2);
    // La ronda 1 falló: lo que vuelve ya es la ronda 2, vacía, avisando que la anterior falló.
    expect(todoNo).toMatchObject({ ronda: 2, ronda_anterior_fallo: true, revisadas: 0, fallas: 0, resultado: 'pendiente' });
    let c = await gateSvc(U.sup).gate(folio);
    expect(c.muestras.find((x) => x.zona === 'TA')).toMatchObject({ ronda: 1, resultado: 'fallo', fallas: capturados });
    expect(cond(c, 5).faltan.items.find((x) => x.clave === 'TA')?.estado).toBe('fallo');

    // Ronda 2: lo capturado está; B (no capturado) no está → todo coincide.
    const m2 = await gateSvc(U.sup).guardarMuestra(folio, {
      zona: 'TA', ronda: 2, renglones: todoNo.renglones.map((x) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: x.direccion === 'captura_a_anaquel' })),
    });
    expect(m2).toMatchObject({ ronda: 2, fallas: 0, resultado: 'aprobada' });
    // Ronda vieja → 409.
    expect((await rechazo(gateSvc(U.sup).guardarMuestra(folio, { zona: 'TA', ronda: 1, renglones: [] }))).status).toBe(400);

    const mb = await gateSvc(U.sup).proponerMuestra(folio, 'BA');
    await gateSvc(U.sup).guardarMuestra(folio, {
      zona: 'BA', ronda: mb.ronda, renglones: mb.renglones.map((x) => ({ direccion: x.direccion, elegido: x.elegido, ubicacion_id: x.ubicacion_id, item_id: x.item_id, en_anaquel: false })),
    });
    c = await gateSvc(U.sup).gate(folio);
    expect(cond(c, 5).estado).toBe('cumplida');
  });

  it('⭐ CONTROL: con las cinco en verde se firma, con la sesión de quien firma y la vuelta; y el folio total pasa a revisión', async () => {
    const c = await gateSvc(U.sup).gate(folio);
    expect(c.condiciones.map((x) => x.estado)).toEqual(['cumplida', 'cumplida', 'cumplida', 'cumplida', 'cumplida']);
    expect(c.puede_aplicar_cero).toBe(true);
    // Otro supervisor no firma este folio.
    expect((await rechazo(gateSvc(U.otro_sup).sign(folio))).status).toBe(403);

    const f = await gateSvc(U.sup).sign(folio);
    expect(f.firmado_por).toBe('Gate sup');
    const filas = await trx('commercial.inventory_count_coverage_acts').where({ count_id: folio });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ signed_by: U.sup, pass: 1, created_by: U.sup });
    expect(filas[0].gate.veredicto.titular).toBe('5 de 5');
    expect(f.compuerta.acta).toMatchObject({ firmada: true, firmas: [{ vuelta: 1, firmado_por: 'Gate sup' }] });

    // Con el acta, advancePass sí pasa a revisión (B y C no se capturaron por esta vuelta: B sin contar → forzar con motivo).
    const r = await conteo(U.sup).advancePass(folio, { forzar: true, motivo: 'B se recontó y no está: pasa a cero', desde_fase: 1 });
    expect(r).toMatchObject({ status: 'review', next: 'review' });
  });

  it('⛔ [ICR.Z1.2] contradicción: una ubicación cerrada «vacía» con capturas en esa vuelta NO cuenta como cerrada (nunca verde)', async () => {
    const f2 = await folioTotal('CT', 'mensual');
    const [it] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: f2, product_id: P.A, expected_qty: 10, count_1: 10, counted_by_1: U.ana }).returning('id');
    await captura(f2, it.id as string, R.TA01, U.ana, 10, 1);
    await cerrar(f2, R.TA01, U.ana, true); // «vacía» pero con captura
    await cerrar(f2, R.TA02, U.beto, true);
    await cerrar(f2, R.BA01, U.cata, true);
    const c = await gateSvc(U.sup).gate(f2);
    const c1 = cond(c, 1);
    expect(c1.estado).toBe('falta');
    expect(c1.faltan.items.map((x) => [x.ubicacion_id, x.estado])).toEqual([[R.TA01, 'contradiccion']]);
    expect(c1.trabajo).toBe('1 ubicación cerrada vacía con capturas');
    // CONTROL: el mismo rack cerrado normal sí cuenta.
    await trx('commercial.inventory_count_rack_state').where({ count_id: f2, aisle_id: R.TA01 }).update({ closed_empty: false, closed_empty_by: null, closed_empty_at: null });
    expect(cond(await gateSvc(U.sup).gate(f2), 1).estado).toBe('cumplida');
  });

  it('⭐ detalle del anaquel: con la vuelta ABIERTA, ciego (sin cantidades); CERRADA, cantidad por producto y unidad; lo que el mapa pone ahí sin capturar', async () => {
    // El folio de la contradicción (ritmo mensual) ya cumplió: se cancela para abrir otro del mismo ritmo.
    await trx('commercial.inventory_counts').where({ warehouse_id: wh, ritmo: 'mensual' }).update({ status: 'cancelled' });
    const f4 = await folioTotal('RK', 'mensual');
    const [ia] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: f4, product_id: P.A, expected_qty: 10 }).returning('id');
    await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: f4, product_id: P.D, expected_qty: 4 });
    await captura(f4, ia.id as string, R.TA01, U.ana, 7, 1);
    await trx('commercial.inventory_count_rack_state').insert({
      tenant_id: M, count_id: f4, aisle_id: R.TA01, pass: 1, status: 'taken', holder_id: U.ana, taken_at: trx.fn.now(), held_by: trx.raw('ARRAY[?]::uuid[]', [U.ana]),
    });
    const abierto = await gateSvc(U.sup).rackDetail(f4, R.TA01);
    expect(abierto.anaquel).toMatchObject({ codigo: 'TA01', zona: 'TA' });
    const v1 = abierto.vueltas[0];
    expect(v1).toMatchObject({ vuelta: 1, estado: 'tomada', ciega: true, tiene: 'Gate ana', capturas: 1 });
    expect(v1.capturados).toHaveLength(1);
    expect(v1.capturados[0]).toMatchObject({ producto: `Gate A ${s}`, cantidades: null });
    // ⛔ Ciego: ni un número capturado en la respuesta de una vuelta abierta.
    expect(JSON.stringify(v1)).not.toMatch(/"(cantidad|quantity|quantity_native|count_1|expected_qty)"/);
    // D vive en TA01 según el mapa y nadie lo capturó ahí.
    expect(v1.sin_capturar.map((x) => x.producto)).toEqual([`Gate D ${s}`]);

    await trx('commercial.inventory_count_rack_state').where({ count_id: f4, aisle_id: R.TA01 }).update({ status: 'done', holder_id: null, finished_at: trx.fn.now(), finished_by: U.ana });
    const cerrado = await gateSvc(U.sup).rackDetail(f4, R.TA01);
    expect(cerrado.vueltas[0]).toMatchObject({ estado: 'cerrada', ciega: false, cerro: 'Gate ana' });
    expect(cerrado.vueltas[0].capturados[0].cantidades).toEqual([{ cantidad: 7, unidad: 'sin unidad' }]);
    // Quien no supervisa el folio, no lo ve.
    expect((await rechazo(gateSvc(U.otro_sup).rackDetail(f4, R.TA01))).status).toBe(403);
  });

  it('⭐ zonas: el capitán ve todo y reparte; el supervisor con zona ve sólo la suya; sin zona, todo con aviso', async () => {
    const tieneCapitan = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial' AND table_name='inventory_counts' AND column_name='captain_user_id'`)).rows.length > 0;
    let c = await gateSvc(U.sup).gate(folio);
    expect(c.alcance).toEqual({ rol: 'supervisor', zonas: null, aviso: expect.stringContaining('Sin zona asignada') });
    expect(c.mapa.map((x) => x.zona).sort()).toEqual(['BA', 'TA', 'TA']);

    // Zona fuera del mapa → 400; quien no es supervisor del folio → 400.
    expect((await rechazo(gateSvc(U.sup).asignarZonas(folio, { user_id: U.sup, zonas: ['X'] }))).status).toBe(400);
    expect((await rechazo(gateSvc(U.sup).asignarZonas(folio, { user_id: U.otro_sup, zonas: ['TA'] }))).status).toBe(400);
    const z = await gateSvc(U.sup).asignarZonas(folio, { user_id: U.sup, zonas: ['TA'] });
    expect(z.supervisores).toEqual([{ user_id: U.sup, nombre: 'Gate sup', zonas: ['TA'] }]);
    expect(z.zonas_del_mapa).toEqual(['BA', 'TA']);
    c = await gateSvc(U.sup).gate(folio);
    expect(c.alcance).toEqual({ rol: 'supervisor', zonas: ['TA'], aviso: null });

    if (tieneCapitan) {
      await trx('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: U.otro_sup });
      const cap = await gateSvc(U.otro_sup).gate(folio);
      expect(cap.alcance).toEqual({ rol: 'capitan', zonas: null, aviso: null });
      await trx('commercial.inventory_counts').where({ id: folio }).update({ captain_user_id: null });
    }
  });

  it('⭐ [ICR.Z1.14] el pliegue de F: «add» SUMA, «undo» saca la deshecha (sólo de la misma persona) — en la compuerta y en el detalle', async () => {
    await trx('commercial.inventory_counts').where({ warehouse_id: wh, ritmo: 'mensual' }).whereNot({ status: 'cancelled' }).update({ status: 'cancelled' });
    const f5 = await folioTotal('PL', 'mensual');
    const [ia] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: f5, product_id: P.A, expected_qty: 10, count_1: 7, counted_by_1: U.ana }).returning('id');
    const [ib] = await trx('commercial.inventory_count_items').insert({ tenant_id: M, count_id: f5, product_id: P.B, expected_qty: 5 }).returning('id');
    const log = async (item: string, rack: string, por: string, q: number | null, seg: number, kind: string | null, deshace: string | null = null): Promise<string> => {
      const [r] = await trx('commercial.inventory_count_scan_log')
        .insert({
          tenant_id: M, count_id: f5, scan_uuid: trx.raw('gen_random_uuid()'), item_id: item, slot: 'count_1', applied_by: por,
          applied_at: trx.raw(`now() + make_interval(secs => ?)`, [seg]), quantity: q, quantity_native: q, aisle_id: rack,
          capture_kind: kind, undoes_scan_uuid: deshace,
        })
        .returning('scan_uuid');
      return r.scan_uuid as string;
    };
    const a1 = await log(ia.id as string, R.TA01, U.ana, 3, 1, 'add');
    await log(ia.id as string, R.TA01, U.ana, 4, 2, 'add');
    // Otra persona «deshace» la de ana: no vale (nadie deshace lo de otro).
    await log(ia.id as string, R.TA01, U.cata, null, 3, 'undo', a1);
    const b1 = await log(ib.id as string, R.TA02, U.beto, 5, 4, 'replace');
    await log(ib.id as string, R.TA02, U.beto, null, 5, 'undo', b1);
    await cerrar(f5, R.TA01, U.ana);
    // TA02 se cerró «vacía»: su única captura se deshizo, así que NO es contradicción.
    await cerrar(f5, R.TA02, U.beto, true);
    await cerrar(f5, R.BA01, U.cata, true);

    const c = await gateSvc(U.sup).gate(f5);
    expect(cond(c, 1)).toMatchObject({ estado: 'cumplida', cifra: { hechas: 3, de: 3 } });
    // B se deshizo → nadie lo capturó → pasa a cero.
    expect(cond(c, 2).faltan.items.filter((x) => x.lista === 'pasan_a_cero').map((x) => x.item_id)).toEqual([ib.id]);

    const ta01 = await gateSvc(U.sup).rackDetail(f5, R.TA01);
    expect(ta01.vueltas[0]).toMatchObject({ capturas: 2, estado: 'cerrada' });
    expect(ta01.vueltas[0].capturados[0].cantidades).toEqual([{ cantidad: 7, unidad: 'sin unidad' }]);
    const ta02 = await gateSvc(U.sup).rackDetail(f5, R.TA02);
    expect(ta02.vueltas[0]).toMatchObject({ capturas: 0, estado: 'vacio_confirmado', capturados: [] });
    expect(ta02.vueltas[0].sin_capturar.map((x) => x.item_id)).toEqual([ib.id]);
  });

  it('⛔ sin las tablas (migración no aplicada): las piezas salen NO MEDIDAS, nunca verde, y no se firma', async () => {
    const sp = await trx.transaction();
    try {
      await sp.raw(`DROP TABLE commercial.inventory_count_recounts, commercial.inventory_count_samples, commercial.inventory_count_out_of_route, commercial.inventory_count_coverage_acts, commercial.inventory_count_supervisor_zones`);
      const tkSp = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => sp.transaction((x) => fn(x)) };
      const g = new InventoryGateService(tkSp as never, ctx(U.sup) as never);
      const c = await g.gate(folio);
      expect(c.puede_aplicar_cero).toBe(false);
      expect([cond(c, 2).estado, cond(c, 3).estado, cond(c, 4).estado, cond(c, 5).estado]).toEqual(['no_medida', 'no_medida', 'no_medida', 'no_medida']);
      expect(c.no_medido).toHaveLength(4);
      expect(c.acta).toMatchObject({ firmada: false });
      const f3 = await sp('commercial.inventory_counts').insert({ tenant_id: M, warehouse_id: wh, folio: `INV-GT-NM-${s}`.slice(0, 30), type: 'full', ritmo: 'trimestral', status: 'counting', blind_double_count: false }).returning('id');
      await sp('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: f3[0].id, user_id: U.sup, assignment_role: 'supervisor', assigned_by: U.sup });
      expect((await rechazo(g.sign(f3[0].id as string))).code).toBe(CODIGOS_COMPUERTA.sinMigracion);
      const cs = new InventoryCountService(tkSp as never, ctx(U.sup) as never, { emitFolioEvent: () => undefined } as never);
      const r = await rechazo(cs.advancePass(f3[0].id as string, { forzar: true, motivo: 'sin la tabla no hay acta' }));
      expect([r.status, r.code]).toEqual([409, 'ACTA_DE_COBERTURA_SIN_FIRMAR']);
    } finally {
      await sp.rollback();
    }
  });
});
