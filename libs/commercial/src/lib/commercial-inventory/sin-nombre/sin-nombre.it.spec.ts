/**
 * ⭐⭐ `[ICR.Z1.17]` Productos sin nombre y códigos cruzados contra Postgres real, en una transacción
 * que se revierte (arnés de `supervisor-lectura.it.spec.ts`). Las capturas entran por el camino REAL
 * (`submitCount` + el `catch` del controlador), no por inserts a mano.
 *
 *  1. Un código desconocido da el MISMO 404 de antes y queda anotado: el supervisor lo ve con anaquel,
 *     nivel, cantidad, unidad, quién y cuándo; el supervisor de otra zona no lo ve (pero el total sí).
 *  2. ⛔ La compuerta no firma con un pendiente sin nombre; al ponerle nombre, el bloqueo se va.
 *  3. «Ponerle nombre» con el payload de la pantalla (`{ product_id }`): la captura entra a nombre de
 *     quien contó, con el código escaneado; queda quién le puso nombre; repetirlo da 409; el teléfono
 *     que reenvía ese escaneo recibe «repetido»; quien cuenta no puede (403).
 *  4. Códigos cruzados: la captura cruzada (product_id + barcode) deja el código; la lectura dice cómo
 *     lo reconoce el catálogo y qué era. CONTROL: una captura con su propio código no sale.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que no sea prod.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type SubmitCountDto } from '../inventory-count.service';
import { InventoryRackQueueService } from '../inventory-rack-queue.service';
import { asegurarVistasDelCorte } from '../libro-del-corte.arnes-it';
import { evaluarCompuerta } from '../compuerta/compuerta';
import { leerCompuertaConDetalle } from '../compuerta/compuerta.sql';
import { InventorySinNombreService } from './sin-nombre.service';
import { bloqueoSinNombre } from './sin-nombre';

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
if (!URL) console.log('[ICR.Z1.17] NO MEDIDO: sin TP_IT_DB los productos sin nombre no se ejercen contra base real.');

type Quien = 'laura' | 'sup' | 'zsup';
interface Rechazo { status: number; code: string | null }

suite('[ICR.Z1.17] productos sin nombre y códigos cruzados (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  const U: Record<Quien, string> = { laura: '', sup: '', zsup: '' };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  // El contexto es un AsyncLocalStorage de verdad en la API; aquí, uno mínimo con `run` que respeta el userId.
  const ctx = (uid: string) => {
    let actual = { tenantId: M, userId: uid, username: 'icr-z117' };
    return {
      requireTenantId: () => M,
      get: () => actual,
      run: async <T>(c: typeof actual, fn: () => Promise<T>) => {
        const antes = actual;
        actual = c;
        try { return await fn(); } finally { actual = antes; }
      },
    };
  };
  const conteo = (c: ReturnType<typeof ctx>) => new InventoryCountService(tk as never, c as never, { emitFolioEvent: () => undefined } as never);
  const svc = (uid: string) => conteo(ctx(uid));
  const cola = (uid: string) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const sinNombre = (uid: string) => {
    const c = ctx(uid);
    return new InventorySinNombreService(tk as never, c as never, conteo(c));
  };
  /** Lo que hace `InventoryCountController.submit`: la captura y, si falla, el `catch` de ICR.Z1.17. */
  const capturar = (folio: string, uid: string, dto: SubmitCountDto) =>
    svc(uid).submitCount(folio, dto).catch((e: unknown) => sinNombre(uid).anotarSiDesconocido(folio, dto, e));
  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (t: string, c: string) =>
    (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = ? AND column_name = ?`, [t, c])).rows.length > 0;

  async function rechazo(p: Promise<unknown>): Promise<Rechazo> {
    let err: unknown = null;
    try { await p; } catch (e) { err = e ?? new Error('rechazo sin error'); }
    if (!err) throw new Error('Se esperaba un rechazo y la llamada PASÓ.');
    const x = err as { getStatus?: () => number; getResponse?: () => unknown };
    const body = typeof x.getResponse === 'function' ? x.getResponse() : null;
    const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, code: obj && typeof obj['code'] === 'string' ? (obj['code'] as string) : null };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrz117_${corto}_${sufijo().toLowerCase()}`, nombre: corto[0].toUpperCase() + corto.slice(1), password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  interface Esc { wh: string; rack: Record<string, string>; bin: Record<string, string>; p: Record<string, string>; codigo: Record<string, string> }
  async function escenario(): Promise<Esc> {
    const s = sufijo();
    const kc = `IZ${s}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `ICRZ-${s}`, name: `ICR.Z1.17 almacén ${s}`, kepler_code: kc }).returning('id');
    const e: Esc = { wh: w.id as string, rack: {}, bin: {}, p: {}, codigo: {} };
    for (const [code, zona, pasillo, rack, nivel, seq] of [['TC061', 'T', 'C', 6, 1, 1], ['TC062', 'T', 'C', 6, 2, 2]] as [string, string, string, number, number, number][]) {
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona, pasillo, rack, nivel, estado: 'activa', pick_sequence: seq })
        .returning('id');
      e.bin[code] = b.id as string;
    }
    for (const r of (await trx('commercial.v_warehouse_racks').where({ warehouse_id: e.wh }).select('id', 'code')) as { id: string; code: string }[]) e.rack[r.code] = r.id;
    for (const [i, key] of ['a', 'b'].entries()) {
      const sku = `Z${s}${i}`.slice(0, 20);
      const barcode = `75${Date.now().toString().slice(-8)}${n}${i}`.slice(0, 13);
      const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `Kinder ${key} ${s}`, sku, barcode }).returning('id');
      e.p[key] = p.id as string;
      e.codigo[key] = barcode;
      await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 10, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
      await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c80: 'CJA', c81: 12 });
    }
    return e;
  }

  async function abrir(wh: string): Promise<string> {
    const id = (await svc(U.sup).openCount({ warehouse_id: wh, type: 'full', ritmo: 'trimestral', recount_threshold_pct: 0, recount_threshold_ack: true, blind_double_count: true } as never)).id as string;
    await trx('commercial.inventory_count_assignments')
      .insert([
        { tenant_id: M, count_id: id, user_id: U.sup, assignment_role: 'supervisor', assigned_by: U.sup },
        { tenant_id: M, count_id: id, user_id: U.zsup, assignment_role: 'supervisor', assigned_by: U.sup },
        { tenant_id: M, count_id: id, user_id: U.laura, assignment_role: 'counter', assigned_by: U.sup },
      ])
      .onConflict()
      .ignore();
    await trx('commercial.inventory_count_supervisor_zones').insert({ tenant_id: M, count_id: id, user_id: U.zsup, zona: 'BA', created_by: U.sup, updated_by: U.sup });
    return id;
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    // `[ICR.13+13.O3]` Antes exigía UNA base local (la de una laptop): en el CI y en otra máquina abortaba y las
    // pruebas salían SALTADAS, que se leían igual que verdes. La guarda es: host local (arriba) y no-prod (esta línea).
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('inventory_count_scan_log', 'unit_source'))) await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    for (const m of [
      '20261202000315_icr_z1_2_rack_cerrado_vacio.js',
      '20261202000427_icr_z1_6_compuerta_recuentos_muestras_fuera_y_acta.js',
      '20261202000453_icr_z0_corte_y_capitan_del_folio_total.js',
      '20261202000639_icr_z1_14_la_captura_suma_y_se_deshace.js',
      '20261202005143_icr_z1_3_la_captura_lleva_el_nivel_y_el_mapa_se_completa.js',
      '20261202071719_icr_z1_16_ayuda_por_niveles.js',
      '20261202085730_icr_z1_17_productos_sin_nombre.js',
    ])
      await migUp(MIG(m), trx);
    await asegurarVistasDelCorte(trx);
    if (!(await existe('analytics.v_erp_unit_cost')))
      await trx.raw(`CREATE VIEW analytics.v_erp_unit_cost AS SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id, NULL::numeric AS costo_unitario WHERE false`);
    for (const k of Object.keys(U) as Quien[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.Z1.17 marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('código desconocido: el MISMO 404, queda anotado y lo ve el supervisor; la compuerta no firma; «Ponerle nombre» lo mete al folio', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    expect((await cola(U.laura).takeNext(folio)).rack?.code).toBe('TC06');
    const tc06 = e.rack['TC06'];
    const scan = '11111111-2222-4333-8444-' + Date.now().toString().slice(-12).padStart(12, '0');
    const telefono = new Date(Date.now() - 5 * 60_000).toISOString();
    const desconocido = `99${Date.now().toString().slice(-11)}`;
    // El payload de la cola del teléfono: código sin producto, con rack, nivel, unidad y hora.
    const dto: SubmitCountDto = { barcode: desconocido, quantity: 12, unit: 'PZA', capture_kind: 'add', scan_uuid: scan, aisle_id: tc06, bin_id: e.bin['TC062'], captured_at: telefono, capture_pass: 1 };
    const r = await rechazo(capturar(folio, U.laura, dto));
    expect(r).toEqual({ status: 404, code: 'CODIGO_DESCONOCIDO' });

    const vista = await sinNombre(U.sup).pendientes(folio);
    if (!vista.medido) throw new Error(vista.motivo);
    expect(vista.total_folio).toBe(1);
    expect(vista.pendientes[0]).toMatchObject({
      scan_uuid: scan, barcode: desconocido, cantidad: 12, unit: 'PZA', anaquel: 'TC06', nivel: 2, nivel_codigo: 'TC062',
      contado_por: U.laura, contado_por_nombre: 'Laura', cuando: telefono, vuelta: 1,
    });
    // El supervisor de la zona B no ve TC06 (zona T), pero el total del folio sí lo dice.
    const otraZona = await sinNombre(U.zsup).pendientes(folio);
    expect(otraZona.medido && [otraZona.total_folio, otraZona.pendientes.length]).toEqual([1, 0]);

    // ⛔ La compuerta: con el pendiente, bloqueo y no firma.
    const antes = await leerCompuertaConDetalle(trx, folio);
    expect(antes.entrada.sin_nombre).toEqual({ medido: true, datos: 1 });
    const g1 = evaluarCompuerta(antes.entrada);
    expect(g1.bloqueos).toContain(bloqueoSinNombre(1));
    expect(g1.puede_aplicar_cero).toBe(false);

    // Quien cuenta no le pone nombre por el supervisor.
    expect((await rechazo(sinNombre(U.laura).ponerNombre(folio, vista.pendientes[0].id, { product_id: e.p['a'] }))).status).toBe(403);

    // La búsqueda por nombre de la pantalla (ICR.M49) encuentra el producto del folio.
    const hallados = await sinNombre(U.sup).buscar(folio, 'kinder');
    expect(hallados.map((h) => h.product_id)).toEqual(expect.arrayContaining([e.p['a'], e.p['b']]));

    // «Ponerle nombre» con el payload de la pantalla.
    const puesto = await sinNombre(U.sup).ponerNombre(folio, vista.pendientes[0].id, { product_id: e.p['a'] });
    expect(puesto.mensaje).toMatch(/^Le pusiste nombre: 12 piezas de Kinder a .+ en TC06 · nivel 2\.$/);
    const bit = await trx('commercial.inventory_count_scan_log').where({ count_id: folio, scan_uuid: scan }).first();
    expect([bit.applied_by, bit.bin_id, bit.scanned_barcode, Number(bit.quantity_native)]).toEqual([U.laura, e.bin['TC062'], desconocido, 12]);
    const fila = await trx('commercial.inventory_count_unidentified_scans').where({ count_id: folio, scan_uuid: scan }).first();
    expect([fila.resolved_by, fila.resolved_product_id, !!fila.resolved_at]).toEqual([U.sup, e.p['a'], true]);

    // Ya no hay pendiente; la compuerta suelta ese bloqueo.
    const despues = await sinNombre(U.sup).pendientes(folio);
    expect(despues.medido && despues.total_folio).toBe(0);
    const g2 = evaluarCompuerta((await leerCompuertaConDetalle(trx, folio)).entrada);
    expect(g2.bloqueos.some((b) => /sin nombre/.test(b))).toBe(false);
    // Repetirlo: 409. El teléfono que reenvía ese escaneo con el producto: «repetido», sin doble conteo.
    expect((await rechazo(sinNombre(U.sup).ponerNombre(folio, vista.pendientes[0].id, { product_id: e.p['a'] }))).code).toBe('YA_TIENE_NOMBRE');
    const reenvio = (await svc(U.laura).submitCount(folio, { ...dto, barcode: undefined, product_id: e.p['a'] })) as { duplicate?: boolean };
    expect(reenvio.duplicate).toBe(true);
    expect(await trx('commercial.inventory_count_scan_log').where({ count_id: folio, scan_uuid: scan }).count('* as n').first()).toMatchObject({ n: '1' });
  });

  it('código cruzado: la captura con product_id + barcode deja el código, y la lectura dice qué cree el catálogo y qué era; CONTROL: el código propio no sale', async () => {
    const e = await escenario();
    const folio = await abrir(e.wh);
    await cola(U.laura).takeNext(folio);
    const tc06 = e.rack['TC06'];
    // «¿No es este producto?»: escaneó el código de `b` y eligió `a`. La pantalla manda los dos.
    await capturar(folio, U.laura, { product_id: e.p['a'], barcode: e.codigo['b'], quantity: 4, capture_kind: 'add', aisle_id: tc06, bin_id: e.bin['TC061'] });
    // CONTROL: `b` con su propio código.
    await capturar(folio, U.laura, { product_id: e.p['b'], barcode: e.codigo['b'], quantity: 2, capture_kind: 'add', aisle_id: tc06, bin_id: e.bin['TC061'] });

    const guardados = (await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).pluck('scanned_barcode')) as string[];
    expect(guardados).toEqual([e.codigo['b'], e.codigo['b']]);

    const r = await sinNombre(U.sup).codigosCruzados(folio);
    if (!r.medido) throw new Error(r.motivo);
    expect(r.codigos).toHaveLength(1);
    expect(r.codigos[0]).toMatchObject({
      barcode: e.codigo['b'],
      tipo: 'cruzado',
      era: { product_id: e.p['a'] },
      veces: 1,
      quienes: [{ user_id: U.laura, nombre: 'Laura', veces: 1 }],
    });
    expect(r.codigos[0].el_catalogo_dice.map((x) => x.product_id)).toEqual([e.p['b']]);
  });
});
