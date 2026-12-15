/**
 * ⭐⭐ `[ICR.T0.RS]` **La red de seguridad del conteo**: prueba de INTEGRACIÓN de los cinco caminos
 * que ESCRIBEN en `InventoryCountService`, contra Postgres real, ANTES de cambiar su lógica (plan
 * `FASE_ICR_PLAN_CUADRE_A_CERO.md` §14.1, principio 1; reglas 13 y 14 del repo).
 *
 * ## Qué fija, y por qué hace falta una base de verdad
 *
 * Esta suite **fija el comportamiento ACTUAL** —no el deseado— de:
 *
 *  1. **Abrir folio** (`openCount`): qué renglones siembra (existencia > 0 ∪ productos ubicados),
 *     con qué teórico y qué factor, y la guarda de UN folio vivo por (almacén, ritmo).
 *  2. **Capturar** (`submitCount`): suma por rack, corrección del mismo rack y persona,
 *     idempotencia por `scan_uuid`, y la negación de ser tu propio segundo (o tercer) conteo.
 *  3. **Calcular diferencias** (`computeDiscrepancies`): dos vueltas iguales, distintas, tercera,
 *     tolerancia y no pisar lo resuelto a mano.
 *  4. **Resolver** un renglón (`resolveItem`).
 *  5. **Reconciliar** (`reconcile`): los bloqueos vigentes (no contado, sin valor final,
 *     discrepancia, movimientos con folio congelado, segregación) y el ajuste.
 *
 * La siembra es un `INSERT … SELECT` sobre `analytics.v_erp_stock_on_hand` (la vista del ODS) y
 * `warehouse_bins`/`bin_assignments`; la suma por rack se recompone RELEYENDO la bitácora; la
 * segregación mira la bitácora append-only. Nada de eso lo ejerce un doble en memoria: un `trx`
 * falso daría verde con un `if` en JavaScript. Por eso el teórico se siembra donde lo siembra
 * Kepler —`kepler_ods.kdil`— y lo lee la vista de verdad.
 *
 * ## ⛔ Lo que cambia a propósito en T2 (cuadre a cero)
 *
 * Donde una prueba fija «un no-contado NO es cero» lleva el comentario
 * `// REGLA VIGENTE — cambia en T2 (cuadre a cero) sólo para folios full`. Esas aserciones se
 * reescriben A PROPÓSITO en T2; si se ponen rojas por otro motivo, es un accidente.
 *
 * Las que llevaban `⚠️ DEFECTO VIGENTE` fijaban cinco defectos encontrados al escribir la suite.
 * `[ICR.T1]` los cerró y esas pruebas se reescribieron como su negativa, con la etiqueta del
 * defecto (`D1`…`D5`): calcular diferencias reabría un folio reconciliado y se ajustaba dos veces
 * (D1), el avance no veía `sin_equivalencia` (D2), «calcular» comparaba cajas contra piezas (D3),
 * fijar a mano no destrababa la equivalencia (D4) y una asignación dada de baja sembraba el
 * producto (D5). Cada una conserva su control.
 *
 * ## El arnés
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE.
 *
 * TODO dentro de UNA transacción que se revierte en `afterAll`: lo que la suite crea (almacenes,
 * productos, filas de `kdil`, personas, folios) desaparece entero, sin limpieza a mano. Cada
 * `tk.run` del servicio es un SAVEPOINT —como en la vida real cada llamada es su propia
 * transacción—, así que un rechazo (409, 400, una violación de llave) revierte SÓLO esa llamada y
 * no envenena a las siguientes. Por la misma razón, «no quedó nada escrito» se puede afirmar.
 *
 * ⚠️ Corre como el usuario de la conexión (superusuario en el CI), igual que la cola de racks: el
 * tenant se fija con `app.tenant_id`, pero **RLS y los GRANT de `app_runtime` NO se ejercen acá**.
 *
 * ⚠️ `analytics.v_erp_unit_cost` no existe en la base del CI (su migración se salta: aserta sobre
 * datos del ERP). Si falta, se crea VACÍA dentro de la transacción —y se revierte con ella— porque
 * `reconcile` y `getProgress` la leen; con una vista vacía el costo es «no se pudo valuar», que es
 * justo lo que el servicio ya sabe declarar (`items_sin_costo`).
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService, type OpenCountDto, type SubmitCountDto } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';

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
if (!URL) console.log('[ICR.T0.RS] NO MEDIDO: sin TP_IT_DB los caminos que escriben del conteo no se ejercen contra base real.');

/** Un producto del escenario. `erp` = lo que dice Kepler (`undefined`/`null` = sin fila en `kdil`). */
interface ProdDef {
  key: string;
  erp?: number | null;
  /** `vivo` = asignado a una ubicación activa · `borrado` = asignación dada de baja (`deleted_at`). */
  ubicado?: 'vivo' | 'borrado';
}

/** Un almacén con sus productos (por clave corta), sus racks reales y su clave de Kepler. */
interface Esc {
  wh: string;
  kc: string;
  p: Record<string, string>;
  sku: Record<string, string>;
  /** Un `warehouse_bins.id` por rack: es el `id` que publica `v_warehouse_racks`. */
  racks: string[];
}

/** Lo que devuelve una llamada rechazada: el status HTTP de Nest, su mensaje y su `code` (si trae). */
interface Rechazo {
  status: number;
  message: string;
  /** `[ICR.T1]` El código estable del cuerpo del error (`FOLIO_NO_ADMITE_CONTEOS`…), o `null`. */
  code: string | null;
  /** El cuerpo tal como Nest lo manda a la pantalla. */
  body: unknown;
}

suite('[ICR.T0.RS] Los caminos que ESCRIBEN del conteo, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let marca = '';
  /** Las personas de la prueba. `sup` abre, calcula y resuelve; `rec` sólo reconcilia. */
  const U: Record<'ana' | 'beto' | 'cata' | 'eli' | 'sup' | 'rec', string> = {
    ana: '', beto: '', cata: '', eli: '', sup: '', rec: '',
  };
  let n = 0;
  const sufijo = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();

  /**
   * El servicio REAL actuando COMO esa persona. Los únicos dobles: el `tk` (apunta a la transacción
   * de la prueba, un SAVEPOINT por llamada), el contexto de sesión y el gateway del monitor en vivo
   * (un socket: no escribe nada). Todo lo demás es Postgres.
   */
  const svc = (uid: string | null) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-it' }) };
    const monitor = { emitFolioEvent: () => undefined };
    return new InventoryCountService(tk as never, ctx as never, monitor as never);
  };

  const existe = async (obj: string) => !!(await trx.raw(`SELECT to_regclass(?) AS r`, [obj])).rows[0].r;
  const tieneColumna = async (schema: string, tabla: string, col: string) =>
    (
      await trx.raw(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
        [schema, tabla, col],
      )
    ).rows.length > 0;

  /** Espera un rechazo y devuelve su status y mensaje. Si la llamada PASA, la prueba falla. */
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
    const code = body && typeof body === 'object' && typeof (body as { code?: unknown }).code === 'string'
      ? (body as { code: string }).code
      : null;
    return { status: typeof x.getStatus === 'function' ? x.getStatus() : -1, message: String(x.message ?? err), code, body };
  }

  async function persona(corto: string): Promise<string> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `icrrs_${corto}_${sufijo().toLowerCase()}`, nombre: `ICR.RS ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    return u.id as string;
  }

  /**
   * Arma un almacén entero: su clave de Kepler, sus productos, lo que Kepler dice de cada uno (en
   * `kdil`, que es de donde lo lee la vista) y, si se piden, racks reales en `warehouse_bins`.
   */
  async function escenario(prods: ProdDef[], opts: { racks?: number } = {}): Promise<Esc> {
    const s = sufijo();
    const kc = `IC${s}`;
    const [w] = await trx('commercial.warehouses')
      .insert({ tenant_id: M, code: `ICRS-${s}`, name: `ICR.RS almacén ${s}`, kepler_code: kc })
      .returning('id');
    const e: Esc = { wh: w.id as string, kc, p: {}, sku: {}, racks: [] };

    // Racks reales: una ubicación por rack (`BA011`, `BA021`…). El id del rack en la vista es el de
    // su ubicación de menor nivel, o sea éste.
    for (let r = 1; r <= (opts.racks ?? 0); r++) {
      const code = `BA${String(r).padStart(2, '0')}1`;
      const [b] = await trx('commercial.warehouse_bins')
        .insert({ tenant_id: M, warehouse_id: e.wh, code, familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: r, nivel: 1, estado: 'activa' })
        .returning('id');
      e.racks.push(b.id as string);
    }

    let binDeUbicados: string | null = null;
    for (const [i, def] of prods.entries()) {
      const sku = `R${s}${i}`.slice(0, 20);
      const [p] = await trx('catalog.products')
        .insert({ tenant_id: M, brand_id: marca, nombre: `ICR.RS ${def.key} ${s}`, sku })
        .returning('id');
      e.p[def.key] = p.id as string;
      e.sku[def.key] = sku;
      if (def.erp !== undefined && def.erp !== null) {
        await trx('kepler_ods.kdil').insert({
          sucursal: kc, c1: kc, c2: 0, c3: sku, c4: def.erp, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now(),
        });
      }
      if (def.ubicado) {
        if (!binDeUbicados) {
          const [b] = await trx('commercial.warehouse_bins')
            .insert({ tenant_id: M, warehouse_id: e.wh, code: 'BA991', familia: 'ubicacion', zona: 'B', pasillo: 'A', rack: 99, nivel: 1, estado: 'activa' })
            .returning('id');
          binDeUbicados = b.id as string;
        }
        await trx('commercial.bin_assignments').insert({
          tenant_id: M, warehouse_id: e.wh, product_id: p.id, bin_id: binDeUbicados, presentacion: 1, papel: 'exhibicion_tienda',
          ...(def.ubicado === 'borrado' ? { deleted_at: trx.fn.now(), deleted_by: U.sup } : {}),
        });
      }
    }
    return e;
  }

  /** Abre el folio como lo hace la pantalla del supervisor. Umbral 0 declarado salvo que se pida otro. */
  const abrir = (e: Esc, extra: Partial<OpenCountDto> = {}) =>
    svc(U.sup).openCount({ warehouse_id: e.wh, recount_threshold_pct: 0, recount_threshold_ack: true, ...extra });

  /**
   * ⛔ `[ICR.Z1.1]` Desde el 2-dic (decisión del PM) TODO folio `full` cierra con cuadre a cero: sin
   * acta no reconcilia y lo no contado pasa a 0 tras ella (lo fija `inventory-count.cuadre-a-cero.it.spec.ts`).
   * La regla de SIEMPRE —«un no contado NO es cero», el ajuste en `commercial.stock`— vive ahora sólo
   * en los CÍCLICOS, así que las secciones 3 a 6 que la fijan abren un cíclico con TODOS los productos
   * del escenario. Las marcas «REGLA VIGENTE — cambia en T2…» de abajo ya cambiaron: siguen ciertas
   * para el cíclico, que es lo que ejercen.
   */
  const abrirCiclo = (e: Esc, extra: Partial<OpenCountDto> = {}) =>
    abrir(e, { type: 'cycle', product_ids: Object.values(e.p), ...extra });

  /** El payload de la pantalla del contador: producto + cantidad (+ rack, unidad, uuid…). */
  const contar = (folio: string, uid: string, productId: string, quantity: number, extra: Partial<SubmitCountDto> = {}) =>
    svc(uid).submitCount(folio, { product_id: productId, quantity, ...extra });

  /** El folio pasa a la segunda vuelta, como lo deja `advancePass` (que no es de esta suite). */
  /** `[ICR.R3b]` El supervisor terminó de contar: el folio pasa a revisión. Desde R3b (D25) sólo de ahí se concilia. */
  const aRevision = (folio: string) => trx('commercial.inventory_counts').where({ id: folio, status: 'counting' }).update({ status: 'review' });

  const segundaVuelta = (folio: string) => trx('commercial.inventory_counts').where({ id: folio }).update({ current_pass: 2 });

  /** Los renglones del folio, por `product_id`. */
  async function renglones(folio: string): Promise<Record<string, Record<string, unknown>>> {
    const filas = await trx('commercial.inventory_count_items').where({ count_id: folio }).select('*');
    return Object.fromEntries(filas.map((f: Record<string, unknown>) => [String(f['product_id']), f]));
  }
  const folioRow = (folio: string) => trx('commercial.inventory_counts').where({ id: folio }).first();
  const num = (v: unknown) => (v == null ? null : Number(v));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === PROD_SYSTEM_ID) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Dos piezas recientes que una base local atrasada puede no traer: se aplican DENTRO de la
    // transacción (son DDL idempotente) y desaparecen al revertir, como en `[UB.3]`.
    if (!(await existe('commercial.v_product_bin_location'))) await migUp(MIG('20261127150434_icr_c0_v_product_bin_location.js'), trx);
    if (!(await tieneColumna('commercial', 'inventory_count_scan_log', 'unit_source')))
      await migUp(MIG('20261201134131_icr_m44_procedencia_del_factor_declarado.js'), trx);
    // `[ICR.Z0.1]` El folio TOTAL guarda su hora de corte y se siembra del libro con negativos.
    if (!(await tieneColumna('commercial', 'inventory_counts', 'cut_at')))
      await migUp(MIG('20261202000453_icr_z0_corte_y_capitan_del_folio_total.js'), trx);
    await asegurarVistasDelCorte(trx);

    // La estructura que estos caminos necesitan. Si falta, la base está atrasada: se DICE qué falta
    // en vez de ponerse roja por un error de SQL que nadie va a saber leer.
    const faltan: string[] = [];
    for (const rel of [
      'analytics.v_erp_stock_on_hand', 'commercial.v_warehouse_racks', 'commercial.v_product_bin_location',
      'commercial.bin_assignments', 'commercial.inventory_count_scan_log', 'kepler_ods.kdil',
    ]) if (!(await existe(rel))) faltan.push(rel);
    for (const [s, t, c] of [
      ['commercial', 'inventory_counts', 'ritmo'],
      ['commercial', 'inventory_count_items', 'count_1_factor'],
      ['commercial', 'inventory_count_scan_log', 'quantity_native'],
      ['commercial', 'inventory_count_scan_log', 'unit_source'],
    ] as const) if (!(await tieneColumna(s, t, c))) faltan.push(`${s}.${t}.${c}`);
    if (faltan.length) throw new Error(`NO MEDIDO: a la base le falta estructura del conteo (${faltan.join(', ')}). Migrá la base local.`);

    if (!(await existe('analytics.v_erp_unit_cost'))) {
      await trx.raw(
        `CREATE VIEW analytics.v_erp_unit_cost AS
           SELECT NULL::uuid AS tenant_id, NULL::uuid AS warehouse_id, NULL::uuid AS product_id,
                  NULL::numeric AS costo_unitario
            WHERE false`,
      );
      console.log('[ICR.T0.RS] analytics.v_erp_unit_cost no existe en esta base: se crea VACÍA dentro de la transacción (se revierte).');
    }

    for (const k of Object.keys(U) as (keyof typeof U)[]) U[k] = await persona(k);
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.RS marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 1 · ABRIR FOLIO
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('1 · abrir folio (openCount)', () => {
    it('⭐ siembra existencia > 0 ∪ ubicados, con el teórico y el factor del ERP; lo demás NO entra', async () => {
      const e = await escenario([
        { key: 'conStock', erp: 10 },
        { key: 'ceroUbicado', erp: 0, ubicado: 'vivo' },
        { key: 'sinErpUbicado', erp: null, ubicado: 'vivo' },
        { key: 'cero', erp: 0 },
        { key: 'negativo', erp: -5 },
        { key: 'nada', erp: null },
      ]);
      const r = await abrir(e);

      // `[ICR.Z0.1]` Folio TOTAL: el negativo entra (eran 3 con la hermana, que lo aplastaba).
      expect(r.expected_items).toBe(4);
      expect(r.folio).toMatch(/^INV-\d{4}-\d{5}$/);
      expect(r.status).toBe('counting');
      expect(r.recount_threshold_off).toBe(true);

      const f = await folioRow(r.id);
      expect(f).toMatchObject({ status: 'counting', type: 'full', ritmo: 'adhoc', stock_source: 'erp_libro', freeze_movements: true, blind_double_count: true, created_by: U.sup });
      expect(num(f.recount_threshold_pct)).toBe(0);

      const it = await renglones(r.id);
      expect(Object.keys(it).sort()).toEqual([e.p['conStock'], e.p['ceroUbicado'], e.p['sinErpUbicado'], e.p['negativo']].sort());

      // Con existencia: el teórico es el del ERP, y el factor viaja en la MISMA fila.
      expect(num(it[e.p['conStock']].expected_qty)).toBe(10);
      expect(num(it[e.p['conStock']].unit_factor)).toBe(1);
      expect(it[e.p['conStock']].unit_source).toBe('kepler');
      // `[ICR.M26]` Ubicado aunque el ERP lo dé en cero: entra con teórico 0.
      expect(num(it[e.p['ceroUbicado']].expected_qty)).toBe(0);
      // Ubicado y el ERP ni lo conoce: teórico 0 y SIN factor inventado.
      expect(num(it[e.p['sinErpUbicado']].expected_qty)).toBe(0);
      expect(it[e.p['sinErpUbicado']].unit_factor).toBeNull();
      expect(it[e.p['sinErpUbicado']].unit_source).toBeNull();
      // Nacen sin contar.
      for (const row of Object.values(it)) {
        expect(row.status).toBe('pending');
        expect(row.count_1).toBeNull();
        expect(row.final_qty).toBeNull();
      }

      // ⛔ NEGATIVA: en cero y sin ubicación, NO entra (no hay anaquel al que mandar a nadie).
      expect(it[e.p['cero']]).toBeUndefined();
      expect(it[e.p['nada']]).toBeUndefined();
      // `[ICR.Z0.1]` CAMBIÓ en la etapa 3 (foto del corte con negativos, K1): el folio TOTAL lee
      // `v_inventory_count_book`, sin piso, y el negativo sin ubicación ENTRA con su signo. El
      // cíclico sigue en la hermana (lo fija `inventory-count.corte.it.spec.ts`).
      expect(num(it[e.p['negativo']].expected_qty)).toBe(-5);
    });

    it('⛔ NEGATIVA: UN folio vivo por (almacén, ritmo), y un SKU no puede estar en dos folios vivos', async () => {
      const e = await escenario([{ key: 'a', erp: 7 }, { key: 'b', erp: 3 }]);
      const primero = await abrir(e);

      const otro = await rechazo(abrir(e));
      expect(otro.status).toBe(409);
      expect(otro.message).toMatch(/Ya existe un folio adhoc abierto/);
      expect(otro.message).toContain(primero.folio);

      // Otro ritmo sí tiene su lugar en el índice… pero sus SKUs ya están en el folio vivo.
      const otroRitmo = await rechazo(abrir(e, { ritmo: 'mensual' }));
      expect(otroRitmo.status).toBe(409);
      expect(otroRitmo.message).toMatch(/ya están en el folio vivo/);

      // Y no quedó nada a medias: un solo folio, con sus dos renglones.
      const folios = await trx('commercial.inventory_counts').where({ warehouse_id: e.wh }).select('id');
      expect(folios).toHaveLength(1);
      expect(Object.keys(await renglones(primero.id))).toHaveLength(2);

      // CONTROL: lo que frena es el estado VIVO — con el primero cancelado, se vuelve a abrir.
      await trx('commercial.inventory_counts').where({ id: primero.id }).update({ status: 'cancelled' });
      const nuevo = await abrir(e);
      expect(nuevo.expected_items).toBe(2);
    });

    it('⛔ NEGATIVA: sin umbral decidido, cíclico sin subconjunto, almacén inexistente o vacío → no se abre NADA', async () => {
      const e = await escenario([{ key: 'a', erp: 4 }]);
      const vacio = await escenario([{ key: 'z', erp: 0 }]);

      const sinUmbral = await rechazo(svc(U.sup).openCount({ warehouse_id: e.wh }));
      expect(sinUmbral.status).toBe(400);
      expect(sinUmbral.message).toMatch(/Falta decidir el umbral/);

      const ceroSinAck = await rechazo(svc(U.sup).openCount({ warehouse_id: e.wh, recount_threshold_pct: 0 }));
      expect(ceroSinAck.status).toBe(400);
      expect(ceroSinAck.message).toMatch(/Umbral 0 = sin red/);

      const cicloSinLista = await rechazo(abrir(e, { type: 'cycle' }));
      expect(cicloSinLista.status).toBe(400);
      expect(cicloSinLista.message).toMatch(/necesita el subconjunto/);

      expect((await rechazo(abrir({ ...e, wh: 'no-soy-uuid' }))).status).toBe(400);
      expect((await rechazo(abrir({ ...e, wh: '00000000-0000-0000-0000-0000000000ff' }))).status).toBe(404);

      // Un almacén cuyo ERP da todo en cero y nada ubicado: no hay qué contar.
      const sinNada = await rechazo(abrir(vacio));
      expect(sinNada.status).toBe(400);
      expect(sinNada.message).toMatch(/no tiene productos con stock/);

      // ⭐ El testigo: ningún folio quedó escrito en ninguno de los dos almacenes.
      expect(await trx('commercial.inventory_counts').whereIn('warehouse_id', [e.wh, vacio.wh]).select('id')).toHaveLength(0);
    });

    it('⛔ NEGATIVA `[ICR.T1.D5]`: una asignación DADA DE BAJA no siembra el producto (la viva sí: control)', async () => {
      // La siembra lee «ubicado» de `v_product_bin_location`, que filtra `deleted_at`. Antes unía
      // `bin_assignments` a mano sin mirarlo, y un producto desasignado y en cero en el ERP entraba
      // al folio: un renglón que nadie sabría dónde buscar y que no dejaría cerrar el folio.
      const e = await escenario([
        { key: 'conStock', erp: 2 },
        { key: 'dadoDeBaja', erp: 0, ubicado: 'borrado' },
        { key: 'vivo', erp: 0, ubicado: 'vivo' },
      ]);
      const r = await abrir(e);
      const it = await renglones(r.id);
      expect(it[e.p['dadoDeBaja']]).toBeUndefined();
      // CONTROL: el mismo caso con la asignación VIVA sí entra, con teórico 0 — lo que deja fuera
      // al otro es el `deleted_at`, no que el ERP lo dé en cero.
      expect(it[e.p['vivo']]).toBeDefined();
      expect(num(it[e.p['vivo']].expected_qty)).toBe(0);
      expect(r.expected_items).toBe(2);
    });
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 2 · CAPTURAR
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('2 · capturar (submitCount)', () => {
    it('⭐ el mismo producto en dos racks SUMA, otra persona SUMA, y el aviso dice DÓNDE pero no CUÁNTO', async () => {
      const e = await escenario([{ key: 'p', erp: 20 }], { racks: 2 });
      const { id: folio } = await abrir(e);
      const [r1, r2] = e.racks;
      const P = e.p['p'];

      const a = await contar(folio, U.ana, P, 4, { aisle_id: r1 });
      expect(a).toMatchObject({ slot: 'count_1', capture_mode: 'first', aisle_id: r1, aisle_code: 'BA01', previous_own_qty: null });
      expect(a.other_captures).toEqual([]);
      expect(num((await renglones(folio))[P].count_1)).toBe(4);

      const b = await contar(folio, U.ana, P, 3, { aisle_id: r2 });
      expect(b.capture_mode).toBe('added');
      expect(b.other_captures).toHaveLength(1);
      expect(b.other_captures[0]).toMatchObject({ aisle_code: 'BA01', counted_by: U.ana });
      // ⛔ Ciego: la captura ajena no trae cantidad.
      expect(Object.keys(b.other_captures[0])).not.toContain('quantity');
      expect(Object.keys(b.other_captures[0])).not.toContain('quantity_native');
      expect(num((await renglones(folio))[P].count_1)).toBe(7);

      const c = await contar(folio, U.beto, P, 2); // sin rack: el montón
      expect(c.capture_mode).toBe('added');
      expect(c.aisle_id).toBeNull();
      expect(c.other_captures).toHaveLength(2);
      const row = (await renglones(folio))[P];
      expect(num(row.count_1)).toBe(9);
      expect(row.status).toBe('counted');
      // `counted_by_1` guarda a quien capturó ÚLTIMO, no a todos (por eso la bitácora manda).
      expect(row.counted_by_1).toBe(U.beto);
    });

    it('⭐ recapturar en el MISMO rack la MISMA persona CORRIGE (no suma), y la bitácora conserva las dos', async () => {
      const e = await escenario([{ key: 'p', erp: 20 }], { racks: 2 });
      const { id: folio } = await abrir(e);
      const [r1, r2] = e.racks;
      const P = e.p['p'];
      await contar(folio, U.ana, P, 4, { aisle_id: r1 });
      await contar(folio, U.ana, P, 3, { aisle_id: r2 });
      await contar(folio, U.beto, P, 2);

      const corr = await contar(folio, U.ana, P, 6, { aisle_id: r1 });
      expect(corr.capture_mode).toBe('correction');
      expect(corr.previous_own_qty).toBe(4);
      // 6 (corrige al 4) + 3 + 2. ⛔ NEGATIVA: si sumara, serían 15.
      const row = (await renglones(folio))[P];
      expect(num(row.count_1)).toBe(11);
      expect(row.counted_by_1).toBe(U.ana);

      // Append-only: la corrección es OTRA fila, la anterior sigue ahí.
      const log = await trx('commercial.inventory_count_scan_log').where({ count_id: folio, item_id: row.id }).select('quantity_native', 'aisle_id', 'applied_by');
      expect(log).toHaveLength(4);
      expect(log.filter((l: { aisle_id: string; applied_by: string }) => l.aisle_id === r1 && l.applied_by === U.ana).map((l: { quantity_native: unknown }) => Number(l.quantity_native)).sort()).toEqual([4, 6]);
    });

    it('⭐ idempotencia: el mismo scan_uuid repetido es un no-op; un uuid nuevo SÍ escribe (control)', async () => {
      const e = await escenario([{ key: 'p', erp: 9 }]);
      const { id: folio } = await abrir(e);
      const P = e.p['p'];
      const uuid = '0f0f0f0f-1111-4222-8333-444455556666';

      const uno = await contar(folio, U.ana, P, 5, { scan_uuid: uuid });
      expect(uno.capture_uuid).toBe(uuid);
      expect((uno as { duplicate?: boolean }).duplicate).toBeUndefined();

      // La cola sin conexión reenvía el MISMO escaneo (con otra cantidad, para que se note).
      const replay = await contar(folio, U.ana, P, 99, { scan_uuid: uuid });
      expect((replay as { duplicate?: boolean }).duplicate).toBe(true);
      expect(num((await renglones(folio))[P].count_1)).toBe(5);
      const filas = await trx('commercial.inventory_count_scan_log').where({ count_id: folio, scan_uuid: uuid }).select('quantity_native');
      expect(filas).toHaveLength(1);
      expect(Number(filas[0].quantity_native)).toBe(5);

      // CONTROL: con un uuid distinto la misma captura SÍ entra (corrige: misma persona, mismo rack).
      const nuevo = await contar(folio, U.ana, P, 7, { scan_uuid: '0f0f0f0f-1111-4222-8333-444455556667' });
      expect(nuevo.capture_mode).toBe('correction');
      expect(num((await renglones(folio))[P].count_1)).toBe(7);
    });

    it('⛔ NEGATIVA: nadie es su propio 2.º conteo —ni el «desplazado» de counted_by_1— ni su propio desempate', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }, { key: 'q', erp: 10 }]);
      const { id: folio } = await abrir(e);
      const P = e.p['p'];
      const Q = e.p['q'];
      await contar(folio, U.ana, P, 10);
      // Eli cuenta Q y después Ana suma: `counted_by_1` queda en Ana, Eli sólo está en la bitácora.
      await contar(folio, U.eli, Q, 4);
      await contar(folio, U.ana, Q, 5);
      expect((await renglones(folio))[Q].counted_by_1).toBe(U.ana);

      await segundaVuelta(folio);

      const propia = await rechazo(contar(folio, U.ana, P, 10));
      expect(propia.status).toBe(409);
      expect(propia.message).toMatch(/segundo conteo de un SKU que tú mismo contaste/);
      // `[ICR.T1]` El código estable que la pantalla del contador lee en vez del texto.
      expect(propia.code).toBe('SEGREGACION_POR_VUELTA');
      expect(propia.body).toMatchObject({ statusCode: 409, error: 'Conflict', message: propia.message });
      // ⭐ El desplazado tampoco: lo atrapa la bitácora, no la columna.
      const desplazada = await rechazo(contar(folio, U.eli, Q, 9));
      expect(desplazada.status).toBe(409);
      expect(desplazada.code).toBe('SEGREGACION_POR_VUELTA');
      // Y la negación no dejó rastro.
      const antes = await renglones(folio);
      expect(antes[P].count_2).toBeNull();
      expect(antes[Q].count_2).toBeNull();
      expect(await trx('commercial.inventory_count_scan_log').where({ count_id: folio, slot: 'count_2' }).select('scan_uuid')).toHaveLength(0);

      // CONTROL: otra persona sí hace la segunda vuelta.
      const b = await contar(folio, U.beto, P, 10);
      expect(b.slot).toBe('count_2');
      expect(num((await renglones(folio))[P].count_2)).toBe(10);

      // El desempate (3.º) tampoco lo hace quien contó en la 1.ª o la 2.ª.
      const terceroAna = await rechazo(contar(folio, U.ana, P, 10, { recount: true }));
      expect(terceroAna.message).toMatch(/tercer conteo/);
      expect(terceroAna.code).toBe('SEGREGACION_POR_VUELTA');
      expect((await rechazo(contar(folio, U.beto, P, 10, { recount: true }))).message).toMatch(/tercer conteo/);
      const c = await contar(folio, U.cata, P, 10, { recount: true });
      expect(c.slot).toBe('count_3');
    });

    it('⛔ NEGATIVA: cantidad inválida, rack de otro almacén, sin sesión o folio cerrado → 4xx y NADA escrito', async () => {
      const e = await escenario([{ key: 'p', erp: 3 }]);
      const ajeno = await escenario([], { racks: 1 });
      const { id: folio } = await abrir(e);
      const P = e.p['p'];

      const neg = await rechazo(contar(folio, U.ana, P, -1));
      expect(neg.status).toBe(400);
      const tope = await rechazo(contar(folio, U.ana, P, 1_000_001));
      expect(tope.status).toBe(400);
      expect(tope.message).toMatch(/supera el tope/);
      expect((await rechazo(svc(U.ana).submitCount(folio, { quantity: 1 }))).status).toBe(400);
      expect((await rechazo(svc(U.ana).submitCount('no-soy-uuid', { product_id: P, quantity: 1 }))).status).toBe(400);
      const rack = await rechazo(contar(folio, U.ana, P, 1, { aisle_id: ajeno.racks[0] }));
      expect(rack.status).toBe(404);
      expect(rack.message).toMatch(/Ese rack no existe en este almacén/);
      // CONTROL del código: un 404 que NO es «código desconocido» no lo trae.
      expect(rack.code).toBeNull();
      // `[ICR.T1]` Un código que no casa con nada: el texto de siempre y el código estable.
      const desconocido = await rechazo(svc(U.ana).submitCount(folio, { barcode: 'ZZ-NO-EXISTE-9', quantity: 1 }));
      expect(desconocido.status).toBe(404);
      expect(desconocido.message).toBe("Sin producto para el código 'ZZ-NO-EXISTE-9'");
      expect(desconocido.code).toBe('CODIGO_DESCONOCIDO');
      const sinSesion = await rechazo(contar(folio, null as unknown as string, P, 1));
      expect(sinSesion.status).toBe(403);

      await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' });
      const cerrado = await rechazo(contar(folio, U.ana, P, 1));
      expect(cerrado.status).toBe(409);
      expect(cerrado.message).toBe("El folio está en estado 'cancelled'; no admite conteos.");
      expect(cerrado.code).toBe('FOLIO_NO_ADMITE_CONTEOS');

      expect(await trx('commercial.inventory_count_scan_log').where({ count_id: folio }).select('scan_uuid')).toHaveLength(0);
      expect((await renglones(folio))[P].count_1).toBeNull();
    });

    it('⭐ folio cíclico: siembra SÓLO su lista, y lo encontrado fuera de ella entra con el teórico del ERP', async () => {
      const e = await escenario([{ key: 'enLista', erp: 6 }, { key: 'fuera', erp: 5 }, { key: 'sinErp', erp: null }]);
      const r = await abrir(e, { type: 'cycle', product_ids: [e.p['enLista']] });
      expect(r.expected_items).toBe(1);
      expect(Object.keys(await renglones(r.id))).toEqual([e.p['enLista']]);

      // `[ICR.M45]` El sobrante legítimo: teórico = lo que dice el ERP (5), no un cero inventado.
      await contar(r.id, U.ana, e.p['fuera'], 3);
      // Y sólo es 0 cuando el ERP de verdad no lo conoce.
      await contar(r.id, U.ana, e.p['sinErp'], 2);
      const it = await renglones(r.id);
      expect(num(it[e.p['fuera']].expected_qty)).toBe(5);
      expect(num(it[e.p['fuera']].count_1)).toBe(3);
      expect(num(it[e.p['sinErp']].expected_qty)).toBe(0);
      expect(Object.keys(it)).toHaveLength(3);
    });
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 3 · CALCULAR DIFERENCIAS
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('3 · calcular diferencias (computeDiscrepancies)', () => {
    it('⭐ la aritmética: iguales resuelven, distintas discrepan, la 3.ª desempata, la tolerancia frena, lo no contado no se toca', async () => {
      const e = await escenario(['iguales', 'distintas', 'tercera', 'sinSegunda', 'sinContar', 'fueraTol'].map((key) => ({ key, erp: 10 })));
      const { id: folio } = await abrirCiclo(e, { recount_threshold_pct: 10 });
      // Los conteos se fijan directo en el renglón para aislar la ARITMÉTICA de `compute` de la
      // calificación automática que corre al capturar (esa va en la prueba siguiente).
      const fija = (k: string, c: Record<string, number>) =>
        trx('commercial.inventory_count_items').where({ count_id: folio, product_id: e.p[k] }).update({ ...c, status: 'counted' });
      await fija('iguales', { count_1: 10, count_2: 10 });
      await fija('distintas', { count_1: 8, count_2: 9 });
      await fija('tercera', { count_1: 8, count_2: 9, count_3: 9 });
      await fija('sinSegunda', { count_1: 7 });
      await fija('fueraTol', { count_1: 5, count_2: 5 });

      const r = await svc(U.sup).computeDiscrepancies(folio);
      expect(r).toEqual({ status: 'review', resolved: 2, discrepancies: 2, sin_equivalencia: 0 });
      expect((await folioRow(folio)).status).toBe('review');

      const it = await renglones(folio);
      const ver = (k: string) => ({ status: it[e.p[k]].status, final: num(it[e.p[k]].final_qty), variance: num(it[e.p[k]].variance) });
      expect(ver('iguales')).toEqual({ status: 'resolved', final: 10, variance: 0 });
      expect(ver('distintas')).toEqual({ status: 'discrepancy', final: null, variance: null });
      expect(ver('tercera')).toEqual({ status: 'resolved', final: 9, variance: -1 });
      expect(ver('sinSegunda')).toEqual({ status: 'counted', final: null, variance: null });
      // Coinciden, pero −50 % contra el teórico pasa el 10 %: count-back, no se auto-resuelve.
      expect(ver('fueraTol')).toEqual({ status: 'discrepancy', final: null, variance: -5 });
      expect(String(it[e.p['fueraTol']].notes)).toMatch(/Fuera de tolerancia/);
      // REGLA VIGENTE — cambia en T2 (cuadre a cero) sólo para folios full
      // Un no-contado NO es cero: sigue pendiente, sin valor final ni varianza.
      expect(ver('sinContar')).toEqual({ status: 'pending', final: null, variance: null });
    });

    it('⭐ la cadena real: capturar califica solo, compute pasa a revisión y la 3.ª vuelta (de otra persona) desempata', async () => {
      const e = await escenario([{ key: 'ok', erp: 10 }, { key: 'mal', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['ok'], 10);
      await contar(folio, U.ana, e.p['mal'], 8);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['ok'], 10);
      await contar(folio, U.beto, e.p['mal'], 9);

      // `[ICR.M53]` Con las dos vueltas, el renglón se califica al capturar.
      let it = await renglones(folio);
      expect(it[e.p['ok']]).toMatchObject({ status: 'resolved' });
      expect(num(it[e.p['ok']].final_qty)).toBe(10);
      expect(it[e.p['mal']].status).toBe('discrepancy');

      expect(await svc(U.sup).computeDiscrepancies(folio)).toEqual({ status: 'review', resolved: 0, discrepancies: 1, sin_equivalencia: 0 });

      // En revisión, capturar ES el tercer conteo. Ana ya contó: no puede desempatar.
      expect((await rechazo(contar(folio, U.ana, e.p['mal'], 9))).status).toBe(409);
      const c = await contar(folio, U.cata, e.p['mal'], 9);
      expect(c.slot).toBe('count_3');
      it = await renglones(folio);
      expect(it[e.p['mal']].status).toBe('resolved');
      expect(num(it[e.p['mal']].final_qty)).toBe(9);
    });

    it('⛔ NEGATIVA: re-calcular NO pisa lo que el supervisor resolvió a mano', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['p'], 8);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 9);
      await svc(U.sup).computeDiscrepancies(folio);
      await svc(U.sup).resolveItem(folio, String((await renglones(folio))[e.p['p']].id), { final_qty: 12, reason_code: 'encontrado' });

      const r = await svc(U.sup).computeDiscrepancies(folio);
      expect(r).toEqual({ status: 'review', resolved: 0, discrepancies: 0, sin_equivalencia: 0 });
      const row = (await renglones(folio))[e.p['p']];
      expect(row.status).toBe('resolved');
      expect(num(row.final_qty)).toBe(12);
      expect(row.resolved_by).toBe(U.sup);
    });

    it('folio NO ciego: una sola vuelta alcanza, y capturar NO califica sola (lo hace compute)', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e, { blind_double_count: false });
      await contar(folio, U.ana, e.p['p'], 7);
      expect((await renglones(folio))[e.p['p']].status).toBe('counted');

      expect(await svc(U.sup).computeDiscrepancies(folio)).toEqual({ status: 'review', resolved: 1, discrepancies: 0, sin_equivalencia: 0 });
      const row = (await renglones(folio))[e.p['p']];
      expect(num(row.final_qty)).toBe(7);
      expect(num(row.variance)).toBe(-3);
    });
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 4 · RESOLVER UN RENGLÓN
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('4 · resolver (resolveItem)', () => {
    /** Un folio ciego con: discrepancia, resuelto, sólo 1.ª vuelta y sin contar. */
    async function folioParaResolver() {
      const e = await escenario(['disc', 'resuelto', 'unaVuelta', 'sinContar'].map((key) => ({ key, erp: 10 })));
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['disc'], 8);
      await contar(folio, U.ana, e.p['resuelto'], 10);
      await contar(folio, U.ana, e.p['unaVuelta'], 5);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['disc'], 9);
      await contar(folio, U.beto, e.p['resuelto'], 10);
      const it = await renglones(folio);
      const id = (k: string) => String(it[e.p[k]].id);
      return { e, folio, id };
    }

    it('⭐ fija la cantidad final de una discrepancia, con motivo, y deja quién lo hizo; corregir lo resuelto también se puede', async () => {
      const { e, folio, id } = await folioParaResolver();
      const r = await svc(U.sup).resolveItem(folio, id('disc'), { final_qty: 9, reason_code: 'merma', notes: 'se revisó el anaquel' });
      expect(r).toMatchObject({ ok: true, final_qty: 9, variance: -1, reason_code: 'merma' });
      const row = (await renglones(folio))[e.p['disc']];
      expect(row).toMatchObject({ status: 'resolved', reason_code: 'merma', notes: 'se revisó el anaquel', resolved_by: U.sup });
      expect(num(row.final_qty)).toBe(9);
      expect(num(row.variance)).toBe(-1);

      const corr = await svc(U.sup).resolveItem(folio, id('resuelto'), { final_qty: 11 });
      expect(corr.variance).toBe(1);
      expect(num((await renglones(folio))[e.p['resuelto']].final_qty)).toBe(11);
    });

    it('⛔ NEGATIVA: sin contar, sin 2.ª vuelta, motivo inventado, cantidad negativa, renglón ajeno o folio cerrado → NADA cambia', async () => {
      const { e, folio, id } = await folioParaResolver();
      const otro = await folioParaResolver();

      // REGLA VIGENTE — cambia en T2 (cuadre a cero) sólo para folios full
      // A un no-contado no se le pone un número a mano para esquivar el «no es cero».
      const sinContar = await rechazo(svc(U.sup).resolveItem(folio, id('sinContar'), { final_qty: 0 }));
      expect(sinContar.status).toBe(409);
      expect(sinContar.message).toMatch(/Nadie contó este artículo/);

      const unaVuelta = await rechazo(svc(U.sup).resolveItem(folio, id('unaVuelta'), { final_qty: 5 }));
      expect(unaVuelta.status).toBe(409);
      expect(unaVuelta.message).toMatch(/Falta el segundo conteo/);

      const motivo = await rechazo(svc(U.sup).resolveItem(folio, id('disc'), { final_qty: 9, reason_code: 'se_lo_comio_el_perro' }));
      expect(motivo.status).toBe(400);
      expect((await rechazo(svc(U.sup).resolveItem(folio, id('disc'), { final_qty: -1 }))).status).toBe(400);
      expect((await rechazo(svc(U.sup).resolveItem(folio, otro.id('disc'), { final_qty: 9 }))).status).toBe(404);

      const it = await renglones(folio);
      expect(it[e.p['sinContar']].final_qty).toBeNull();
      expect(it[e.p['unaVuelta']].final_qty).toBeNull();
      expect(it[e.p['disc']].final_qty).toBeNull();
      expect(it[e.p['disc']].status).toBe('discrepancy');

      await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'cancelled' });
      const cerrado = await rechazo(svc(U.sup).resolveItem(folio, id('disc'), { final_qty: 9 }));
      expect(cerrado.status).toBe(409);
      expect(cerrado.message).toMatch(/ya no se toca/);
      expect((await renglones(folio))[e.p['disc']].final_qty).toBeNull();
    });
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 5 · RECONCILIAR
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('5 · reconciliar (reconcile)', () => {
    /** Ana y Beto cuentan las dos vueltas; los renglones se califican solos. Devuelve el folio. */
    async function folioListo(prods: ProdDef[], cuentas: Record<string, number>, dto: Partial<OpenCountDto> = {}) {
      const e = await escenario(prods);
      const { id: folio } = await abrirCiclo(e, dto);
      for (const [k, q] of Object.entries(cuentas)) await contar(folio, U.ana, e.p[k], q);
      await segundaVuelta(folio);
      for (const [k, q] of Object.entries(cuentas)) await contar(folio, U.beto, e.p[k], q);
      return { e, folio };
    }
    const sinTocarElSaldo = async (e: Esc, folio: string) => {
      expect(await trx('commercial.stock').where({ warehouse_id: e.wh }).select('id')).toHaveLength(0);
      expect(await trx('commercial.stock_movements').where({ reference_id: folio }).select('id')).toHaveLength(0);
      expect((await folioRow(folio)).status).not.toBe('reconciled');
    };

    it('⛔ NEGATIVA: con un renglón sin contar NO se reconcilia', async () => {
      const { e, folio } = await folioListo([{ key: 'p', erp: 10 }, { key: 'nadie', erp: 4 }], { p: 10 });
      // [ICR.R3c] (D25) Desde revisión: lo que se prueba es ESTE freno, no el de estado.
      await aRevision(folio);
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      // REGLA VIGENTE — cambia en T2 (cuadre a cero) sólo para folios full
      // El no-contado bloquea el cierre: no se ajusta a cero ni se conserva en silencio.
      expect(r.message).toMatch(/1 SKU\(s\) sin ningún conteo/);
      expect(r.message).toMatch(/un no-contado NO se trata como cero/);
      await sinTocarElSaldo(e, folio);
    });

    it('⛔ NEGATIVA: contado pero sin valor final (falta la 2.ª vuelta) NO se reconcilia', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['p'], 10);
      // [ICR.R3c] (D25) Desde revisión: lo que se prueba es ESTE freno, no el de estado.
      await aRevision(folio);
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      expect(r.message).toMatch(/sin valor final/);
      await sinTocarElSaldo(e, folio);
    });

    it('⛔ NEGATIVA: con una discrepancia abierta NO se reconcilia', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['p'], 8);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 9);
      // [ICR.R3c] (D25) Desde revisión: lo que se prueba es ESTE freno, no el de estado.
      await aRevision(folio);
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      expect(r.message).toMatch(/discrepancia\(s\) sin resolver/);
      await sinTocarElSaldo(e, folio);
    });

    it('⛔ NEGATIVA: folio congelado con un movimiento de stock desde que se abrió → no se reconcilia', async () => {
      const { e, folio } = await folioListo([{ key: 'p', erp: 10 }], { p: 10 });
      await trx('commercial.stock_movements').insert({
        tenant_id: M, warehouse_id: e.wh, product_id: e.p['p'], movement_type: 'out', quantity: 1, reference_type: 'sale',
      });
      // [ICR.R3c] (D25) Desde revisión: lo que se prueba es ESTE freno, no el de estado.
      await aRevision(folio);
      const r = await rechazo(svc(U.rec).reconcile(folio));
      expect(r.status).toBe(409);
      expect(r.message).toMatch(/movimiento\(s\) de stock/);
      expect((await folioRow(folio)).status).not.toBe('reconciled');
    });

    it('⛔ NEGATIVA — segregación: quien contó (aun desplazado) o resolvió NO reconcilia; un tercero sí', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }, { key: 'q', erp: 10 }, { key: 'd', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      // Eli cuenta Q primero y Ana después: Eli queda SÓLO en la bitácora.
      await contar(folio, U.eli, e.p['q'], 4);
      await contar(folio, U.ana, e.p['q'], 6);
      await contar(folio, U.ana, e.p['p'], 10);
      await contar(folio, U.ana, e.p['d'], 8);
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 10);
      await contar(folio, U.beto, e.p['q'], 10);
      await contar(folio, U.beto, e.p['d'], 9);
      await svc(U.sup).resolveItem(folio, String((await renglones(folio))[e.p['d']].id), { final_qty: 9 });
      expect((await renglones(folio))[e.p['q']].counted_by_1).toBe(U.ana);

      for (const quien of [U.ana, U.beto, U.eli, U.sup]) {
        await aRevision(folio);
        const r = await rechazo(svc(quien).reconcile(folio));
        expect(r.status).toBe(403);
        expect(r.message).toMatch(/Segregación de funciones/);
      }
      expect((await rechazo(svc(null).reconcile(folio))).status).toBe(403);
      await sinTocarElSaldo(e, folio);

      // CONTROL: alguien que no participó, sí.
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
    });

    it('⭐ reconcilia: fija el saldo al físico, deja un movimiento por renglón, declara lo que no pudo valuar; dos veces no', async () => {
      const { e, folio } = await folioListo([{ key: 'p', erp: 10 }, { key: 'q', erp: 4 }], { p: 10, q: 3 });
      const it = await renglones(folio);
      expect(it[e.p['p']].status).toBe('resolved');
      expect(it[e.p['q']].status).toBe('resolved');

      await aRevision(folio);
      const r = await svc(U.rec).reconcile(folio);
      expect(r).toMatchObject({ status: 'reconciled', items_adjusted: 2, items_sin_costo: 2, net_variance_value: 0, costo_resolver: 'analytics.v_erp_unit_cost' });

      const f = await folioRow(folio);
      expect(f).toMatchObject({ status: 'reconciled', reconciled_by: U.rec });
      expect(f.reconciled_at).not.toBeNull();

      // ⚠️ Fija lo VIGENTE (brecha backend, etapa 7): el ajuste cae en `commercial.stock`, no en
      // Kepler, y con el saldo local vacío escribe el físico ENTERO aunque la varianza sea 0.
      const saldo = await trx('commercial.stock').where({ warehouse_id: e.wh }).select('product_id', 'quantity');
      expect(Object.fromEntries(saldo.map((s: { product_id: string; quantity: unknown }) => [s.product_id, Number(s.quantity)]))).toEqual({
        [e.p['p']]: 10, [e.p['q']]: 3,
      });
      const movs = await trx('commercial.stock_movements').where({ reference_id: folio }).select('reference_type', 'movement_type');
      expect(movs).toHaveLength(2);
      expect(movs.every((m: { reference_type: string }) => m.reference_type === 'inventory_count')).toBe(true);
      // Sin costo en ningún ERP: `unit_cost` NULL, no 0 (ADR-056).
      const it2 = await renglones(folio);
      expect(it2[e.p['p']].unit_cost).toBeNull();

      const otra = await rechazo(svc(U.rec).reconcile(folio));
      expect(otra.status).toBe(409);
      expect(otra.message).toMatch(/ya fue reconciliado/);
      expect(await trx('commercial.stock_movements').where({ reference_id: folio }).select('id')).toHaveLength(2);
    });

    /** Los códigos de los bloqueos que publica el avance. */
    const codigos = (bs: { code: string }[]) => bs.map((b) => b.code);

    it('⛔ NEGATIVA `[ICR.T1.D2][ICR.T1.D3][ICR.T1.D4]` unidad sin equivalencia: no se califica, el avance la nombra igual que el cierre, y fijarla a mano CON motivo la destraba', async () => {
      // Ana y Beto cuentan «10 CJA» de un producto cuyo catálogo no sabe cuántas piezas trae la caja.
      const e = await escenario([{ key: 'p', erp: 10 }]);
      const { id: folio } = await abrirCiclo(e);
      const a = await contar(folio, U.ana, e.p['p'], 10, { unit: 'CJA' });
      expect(a).toMatchObject({ unit: 'CJA', unit_factor: null, conversion_pendiente: true });
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['p'], 10, { unit: 'CJA' });
      // CONTROL: la calificación automática NO compara cajas contra piezas.
      expect((await renglones(folio))[e.p['p']].status).toBe('counted');

      // D3 — «calcular» tampoco: no la da por buena (10 CJA ≠ 10 piezas) ni la declara
      // discrepancia; queda pendiente de equivalencia, y lo DICE.
      expect(await svc(U.sup).computeDiscrepancies(folio)).toEqual({ status: 'review', resolved: 0, discrepancies: 0, sin_equivalencia: 1 });
      const row = (await renglones(folio))[e.p['p']];
      expect(row.status).toBe('counted');
      expect(row.final_qty).toBeNull();
      expect(row.variance).toBeNull();

      // D2 — el avance ve el MISMO bloqueo que el cierre, con el mismo texto.
      const prog = await svc(U.sup).getProgress(folio);
      expect(codigos(prog.bloqueos)).toContain('sin_equivalencia');
      expect(prog.puede_reconciliar).toBe(false);
      const r1 = await rechazo(svc(U.rec).reconcile(folio));
      expect(r1.status).toBe(409);
      expect(r1.message).toMatch(/sin saber cuántas piezas/);
      const delAvance = prog.bloqueos.find((b: { code: string }) => b.code === 'sin_equivalencia')!.mensaje;
      expect(r1.message).toBe(`No se puede reconciliar: ${delAvance}`);
      // D4 — el mensaje ofrece las DOS salidas que existen, y ya no la que no destrababa nada.
      expect(delAvance).toMatch(/vuelva a capturar/);
      expect(delAvance).toMatch(/fija la cantidad final a mano con su motivo/);
      expect(delAvance).not.toMatch(/Declara la equivalencia del producto/);

      // D4 — fijarla a mano sin motivo no pasa (y no deja nada escrito)…
      const sinMotivo = await rechazo(svc(U.sup).resolveItem(folio, String(row.id), { final_qty: 120 }));
      expect(sinMotivo.status).toBe(400);
      expect(sinMotivo.message).toMatch(/indica el motivo/);
      expect((await renglones(folio))[e.p['p']].final_qty).toBeNull();
      // …con motivo sí, y el renglón deja de bloquear: el valor final ES la decisión.
      const res = await svc(U.sup).resolveItem(folio, String(row.id), { final_qty: 120, reason_code: 'error_conteo' });
      expect(res).toMatchObject({ ok: true, final_qty: 120, variance: 110 });
      const despues = await svc(U.sup).getProgress(folio);
      expect(despues.bloqueos).toEqual([]);
      expect(despues.puede_reconciliar).toBe(true);

      // Y el avance no mintió: el cierre pasa y fija el físico decidido.
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
      const saldo = await trx('commercial.stock').where({ warehouse_id: e.wh, product_id: e.p['p'] }).first('quantity');
      expect(Number(saldo.quantity)).toBe(120);
    });

    it('⭐ `[ICR.T1.D3]` con la equivalencia DECLARADA compara la cantidad NORMALIZADA, no la tecleada', async () => {
      // Folio no ciego: una vuelta, y «calcular» es quien califica. 10 cajas × 12 = 120 piezas.
      const e = await escenario([{ key: 'p', erp: 120 }]);
      const { id: folio } = await abrirCiclo(e, { blind_double_count: false });
      const a = await contar(folio, U.ana, e.p['p'], 10, { unit: 'CJA', unit_factor: 12 });
      expect(a).toMatchObject({ unit: 'CJA', unit_factor: 12, conversion_pendiente: false });
      expect(num((await renglones(folio))[e.p['p']].count_1)).toBe(120);

      expect(await svc(U.sup).computeDiscrepancies(folio)).toEqual({ status: 'review', resolved: 1, discrepancies: 0, sin_equivalencia: 0 });
      const row = (await renglones(folio))[e.p['p']];
      // ⛔ NEGATIVA: comparado crudo serían 10 contra 120 (varianza −110).
      expect(num(row.final_qty)).toBe(120);
      expect(num(row.variance)).toBe(0);
    });

    it('⛔ NEGATIVA `[ICR.T1.D2]` la bitácora manda: una captura VIVA sin equivalencia bloquea aunque la última del renglón sí la tenga; recapturar con la equivalencia lo destraba', async () => {
      const e = await escenario([{ key: 'p', erp: 125 }], { racks: 2 });
      const { id: folio } = await abrirCiclo(e);
      const [r1, r2] = e.racks;
      const P = e.p['p'];
      // Cada quien: 10 CJA sin equivalencia en BA01 y 5 piezas en BA02 (ésta queda ÚLTIMA).
      await contar(folio, U.ana, P, 10, { aisle_id: r1, unit: 'CJA' });
      await contar(folio, U.ana, P, 5, { aisle_id: r2 });
      await segundaVuelta(folio);
      await contar(folio, U.beto, P, 10, { aisle_id: r1, unit: 'CJA' });
      await contar(folio, U.beto, P, 5, { aisle_id: r2 });

      // El renglón, por sí solo, dice «factor conocido» y c1 = c2 = 15: mirando sólo sus columnas
      // se resolvería con 15, mezclando cajas con piezas.
      let row = (await renglones(folio))[P];
      expect(row.count_1_factor).not.toBeNull();
      expect(num(row.count_1)).toBe(15);
      expect(row.status).toBe('counted');
      expect(codigos((await svc(U.sup).getProgress(folio)).bloqueos)).toContain('sin_equivalencia');

      // Salida 1: cada quien recaptura SU rack declarando la caja. La captura nueva de la misma
      // persona en el mismo rack REEMPLAZA a la anterior (no suma).
      const corrAna = await contar(folio, U.ana, P, 10, { aisle_id: r1, unit: 'CJA', unit_factor: 12, capture_pass: 1 });
      expect(corrAna.capture_mode).toBe('correction');
      await contar(folio, U.beto, P, 10, { aisle_id: r1, unit: 'CJA', unit_factor: 12 });

      row = (await renglones(folio))[P];
      expect(num(row.count_1)).toBe(125);
      expect(num(row.count_2)).toBe(125);
      expect(row.status).toBe('resolved');
      expect(num(row.final_qty)).toBe(125);
      // [ICR.R3c] (D25) Recapturar destraba el renglón: lo único que queda es cerrar el conteo.
      expect(codigos((await svc(U.sup).getProgress(folio)).bloqueos)).toEqual(['estado']);
    });

    it('⛔ NEGATIVA `[ICR.T1.D1]`: calcular diferencias NO reabre un folio reconciliado ni cancelado, y un folio se ajusta UNA sola vez', async () => {
      // Folio NO congelado: el ajuste es relativo (saldo + (final − libro al contar)), así que un
      // segundo reconciliar SUMARÍA otra vez — antes el saldo pasaba de 10 a 20.
      const { e, folio } = await folioListo([{ key: 'p', erp: 10 }], { p: 10 }, { freeze_movements: false });
      // CONTROL: el primer reconciliar sí ajusta.
      await aRevision(folio);
      expect((await svc(U.rec).reconcile(folio)).status).toBe('reconciled');
      const saldo = async () => Number((await trx('commercial.stock').where({ warehouse_id: e.wh, product_id: e.p['p'] }).first('quantity')).quantity);
      const movs = async () => (await trx('commercial.stock_movements').where({ reference_id: folio }).select('id')).length;
      expect(await saldo()).toBe(10);
      expect(await movs()).toBe(1);
      const antes = await renglones(folio);

      const re = await rechazo(svc(U.sup).computeDiscrepancies(folio));
      expect(re.status).toBe(409);
      expect(re.message).toMatch(/estado 'reconciled'; ya no se calculan diferencias/);
      expect((await folioRow(folio)).status).toBe('reconciled');
      expect(await renglones(folio)).toEqual(antes);

      // Lo mismo para uno cancelado.
      const otro = await folioListo([{ key: 'q', erp: 3 }], { q: 3 });
      await trx('commercial.inventory_counts').where({ id: otro.folio }).update({ status: 'cancelled' });
      expect((await rechazo(svc(U.sup).computeDiscrepancies(otro.folio))).status).toBe(409);
      expect((await folioRow(otro.folio)).status).toBe('cancelled');

      // ⭐ `[ICR.R3b]` La primera barrera: la base ya no deja regresar un folio conciliado (FUERA_DEL_MAPA).
      const regreso = await trx.transaction((sp) => sp('commercial.inventory_counts').where({ id: folio }).update({ status: 'review' })).then(() => null, (x) => x);
      expect(regreso?.code).toBe('23514');
      // ⭐ La segunda barrera: aunque OTRO camino regresara el estado a `review` (aquí, con el candado de la base
      // apagado; la transacción de la prueba se revierte al final), el ajuste ya aplicado impide aplicarlo de nuevo.
      await trx.raw(`ALTER TABLE commercial.inventory_counts DISABLE TRIGGER trg_state_transitions`);
      let dos: Rechazo;
      try {
        await trx('commercial.inventory_counts').where({ id: folio }).update({ status: 'review' });
        dos = await rechazo(svc(U.rec).reconcile(folio));
      } finally {
        await trx.raw(`ALTER TABLE commercial.inventory_counts ENABLE TRIGGER trg_state_transitions`);
      }
      expect(dos.status).toBe(409);
      expect(dos.message).toMatch(/ya tiene su ajuste aplicado/);
      expect(await saldo()).toBe(10);
      expect(await movs()).toBe(1);
    });
  });

  // ═════════════════════════════════════════════════════════════════════════════════════════
  // 6 · CIERRE DE LA T0: lo que la pantalla del supervisor necesita para no buscar a ciegas
  // ═════════════════════════════════════════════════════════════════════════════════════════
  describe('6 · cierre de la T0 (lista, notas, motivo en cualquier estado, la llave vacía)', () => {
    /** Ciego: `aaa` discrepa (8/9), `mmm` cuadra (10/10) y `zzz` se cuenta en CJA sin equivalencia. */
    async function folioConSinEquivalencia() {
      const e = await escenario(['aaa', 'mmm', 'zzz'].map((key) => ({ key, erp: 10 })));
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['aaa'], 8);
      await contar(folio, U.ana, e.p['mmm'], 10);
      await contar(folio, U.ana, e.p['zzz'], 10, { unit: 'CJA' });
      await segundaVuelta(folio);
      await contar(folio, U.beto, e.p['aaa'], 9);
      await contar(folio, U.beto, e.p['mmm'], 10);
      await contar(folio, U.beto, e.p['zzz'], 10, { unit: 'CJA' });
      const it = await renglones(folio);
      const id = (k: string) => String(it[e.p[k]].id);
      return { e, folio, id };
    }

    it('⭐ `listItems` publica `sin_equivalencia` y sube ARRIBA los que bloquean; `status=sin_equivalencia` los filtra; resuelto a mano, baja', async () => {
      const { e, folio, id } = await folioConSinEquivalencia();
      const est = await renglones(folio);
      // CONTROL del escenario: con el orden viejo (estado y nombre) `zzz` quedaría ÚLTIMO.
      expect([est[e.p['aaa']].status, est[e.p['mmm']].status, est[e.p['zzz']].status]).toEqual(['discrepancy', 'resolved', 'counted']);

      const lista = await svc(U.sup).listItems(folio);
      expect(lista.map((r) => r.product_id)).toEqual([e.p['zzz'], e.p['aaa'], e.p['mmm']]);
      const por = Object.fromEntries(lista.map((r) => [String(r.product_id), r]));
      expect(por[e.p['zzz']]).toMatchObject({ sin_equivalencia: true, sin_equivalencia_pendiente: true, count_1_unit: 'CJA' });
      // ⛔ NEGATIVA: los contados en piezas NO llevan la bandera (y es booleano, no `null`).
      expect(por[e.p['aaa']]).toMatchObject({ sin_equivalencia: false, sin_equivalencia_pendiente: false });
      expect(por[e.p['mmm']]).toMatchObject({ sin_equivalencia: false, sin_equivalencia_pendiente: false });

      // El filtro propio trae EXACTAMENTE los que cuenta el bloqueo del avance: una sola definición.
      const filtrados = await svc(U.sup).listItems(folio, 'sin_equivalencia');
      expect(filtrados.map((r) => r.product_id)).toEqual([e.p['zzz']]);
      const bloqueo = (await svc(U.sup).getProgress(folio)).bloqueos.find((b: { code: string }) => b.code === 'sin_equivalencia');
      expect(bloqueo?.items).toBe(filtrados.length);
      // Un estado real sigue filtrando como antes (control del `else`).
      expect((await svc(U.sup).listItems(folio, 'discrepancy')).map((r) => r.product_id)).toEqual([e.p['aaa']]);

      // Fijada a mano con motivo: sigue «sin equivalencia» (el testigo), pero ya no bloquea ni va arriba.
      await svc(U.sup).resolveItem(folio, id('zzz'), { final_qty: 120, reason_code: 'error_conteo' });
      const despues = await svc(U.sup).listItems(folio);
      expect(despues.map((r) => r.product_id)).toEqual([e.p['aaa'], e.p['mmm'], e.p['zzz']]);
      expect(despues[2]).toMatchObject({ sin_equivalencia: true, sin_equivalencia_pendiente: false });
      expect(await svc(U.sup).listItems(folio, 'sin_equivalencia')).toEqual([]);
    });

    it('⛔ NEGATIVA `resolveItem`: el motivo se pide en CUALQUIER estado de un renglón sin equivalencia (discrepancia, resuelto por el sistema, resuelto por una persona)', async () => {
      const { e, folio, id } = await folioConSinEquivalencia();
      const Z = e.p['zzz'];
      const sinMotivo = async () => {
        const r = await rechazo(svc(U.sup).resolveItem(folio, id('zzz'), { final_qty: 120 }));
        expect(r.status).toBe(400);
        expect(r.message).toMatch(/indica el motivo/);
      };

      // `discrepancy`: antes pasaba sin motivo (la puerta sólo miraba `counted`).
      await trx('commercial.inventory_count_items').where({ id: id('zzz') }).update({ status: 'discrepancy' });
      await sinMotivo();
      expect((await renglones(folio))[Z]).toMatchObject({ status: 'discrepancy', final_qty: null, resolved_by: null });

      // `resolved` SIN `resolved_by` (lo resolvió el sistema, con el número crudo).
      await trx('commercial.inventory_count_items').where({ id: id('zzz') }).update({ status: 'resolved', final_qty: 10 });
      await sinMotivo();
      let row = (await renglones(folio))[Z];
      expect(num(row.final_qty)).toBe(10);
      expect(row.resolved_by).toBeNull();
      // …y para el cierre sigue pendiente: ese 10 no lo decidió nadie.
      expect((await svc(U.sup).getProgress(folio)).bloqueos.map((b: { code: string }) => b.code)).toContain('sin_equivalencia');

      // CONTROL: con motivo, sí; y queda firmado.
      await svc(U.sup).resolveItem(folio, id('zzz'), { final_qty: 120, reason_code: 'error_conteo' });
      row = (await renglones(folio))[Z];
      expect(row).toMatchObject({ status: 'resolved', reason_code: 'error_conteo', resolved_by: U.sup });

      // `resolved` POR UNA PERSONA: corregirlo también pide motivo (el viejo no justifica el número nuevo).
      await sinMotivo();
      expect(num((await renglones(folio))[Z].final_qty)).toBe(120);

      // CONTROL: un renglón contado en piezas se corrige sin motivo, como siempre.
      const corr = await svc(U.sup).resolveItem(folio, id('mmm'), { final_qty: 11 });
      expect(corr.variance).toBe(1);
    });

    // `[ICR.R3d]` (D26, firmado por Edgar el 2026-12-15): el motivo de cancelar ya no se pega a las notas; vive en
    // el historial de estados con quién y cuándo. Las notas conservan la descripción y el avance forzado.
    it('⭐ `getProgress` devuelve las notas; `cancel` deja su motivo en el historial, no en las notas', async () => {
      const e = await escenario([{ key: 'a', erp: 3 }, { key: 'b', erp: 4 }]);
      // `[ICR.13+13.O5]` Cíclico: la línea «[Avance forzado]» de producto por producto ya no la escribe un
      // folio total (desde `[ICR.Z1.24]` su vuelta termina por anaqueles cerrados).
      const { id: folio } = await abrirCiclo(e, { notes: 'Conteo total de prueba' });
      expect((await svc(U.sup).getProgress(folio)).notes).toBe('Conteo total de prueba');

      await contar(folio, U.ana, e.p['a'], 3);
      await svc(U.sup).advancePass(folio, { forzar: true, motivo: 'se acabó el turno de hoy', desde_fase: 1 });
      await svc(U.sup).cancel(folio, ' se abrió sobre el almacén equivocado ');

      const notas = String((await folioRow(folio)).notes);
      const lineas = notas.split('\n');
      expect(lineas).toHaveLength(2);
      expect(lineas[0]).toBe('Conteo total de prueba');
      expect(lineas[1].startsWith('[Avance forzado] ')).toBe(true);
      // ⛔ NEGATIVA: ni la línea de antes ni el formato viejo («Cancelado: …» pegado al principio).
      expect(notas).not.toContain('Cancelado');
      // El avance lo sigue publicando con el folio cancelado, y el motivo sale del historial, con quién.
      const p = await svc(U.sup).getProgress(folio);
      expect(p.notes).toBe(notas);
      expect(p.historial.at(-1)).toMatchObject({ a: 'cancelled', motivo: 'se abrió sobre el almacén equivocado' });
      expect(p.historial.at(-1)?.quien).toBeTruthy();

      // Sin notas previas: cancelar no inventa una nota; el motivo está en el historial.
      const otro = await escenario([{ key: 'c', erp: 2 }]);
      const { id: f2 } = await abrir(otro);
      expect((await svc(U.sup).getProgress(f2)).notes).toBeNull();
      await svc(U.sup).cancel(f2, 'no se va a contar');
      expect((await folioRow(f2)).notes).toBeNull();
      expect((await svc(U.sup).getProgress(f2)).historial.at(-1)).toMatchObject({ a: 'cancelled', motivo: 'no se va a contar' });
    });

    it('⛔ el log del avance a revisión DICE cuántos no se compararon por la unidad (un cero redondo no se publica)', async () => {
      const e = await escenario([{ key: 'p', erp: 10 }]);
      // `[ICR.13+13.O5]` Cíclico: un folio total ya no avanza por productos contados sino por anaqueles
      // cerrados (`[ICR.Z1.24]`), y aquí no se reparte ninguno. Lo que se mide —la línea del log— es la misma.
      const { id: folio } = await abrirCiclo(e);
      await contar(folio, U.ana, e.p['p'], 10, { unit: 'CJA' });
      expect(await svc(U.sup).advancePass(folio, { desde_fase: 1 })).toMatchObject({ current_pass: 2 });
      await contar(folio, U.beto, e.p['p'], 10, { unit: 'CJA' });
      // (Un cíclico pasa a revisión sin acta de cobertura: ésa es del folio total, `[ICR.UI.1]`.)

      const s = svc(U.sup);
      const logs: string[] = [];
      const logger = (s as unknown as { logger: { log: (m: string) => void } }).logger;
      const spy = vi.spyOn(logger, 'log').mockImplementation((m: string) => {
        logs.push(String(m));
      });
      try {
        expect(await s.advancePass(folio, { desde_fase: 2 })).toMatchObject({ status: 'review', next: 'review' });
      } finally {
        spy.mockRestore();
      }
      const linea = logs.find((l) => l.includes('[ICR.M15]'));
      expect(linea, 'el avance a revisión no dejó su línea').toBeDefined();
      expect(linea).toContain('0 discrepancia(s), 0 resuelta(s) sola(s)');
      expect(linea).toContain('1 sin comparar por unidad sin equivalencia');
    });

    it('⛔ NEGATIVA `renglonesConEquivalencia`: pedir UN renglón con la llave vacía lanza, nunca devuelve el folio entero', async () => {
      const e = await escenario([{ key: 'a', erp: 1 }, { key: 'b', erp: 2 }]);
      const { id: folio } = await abrir(e);
      type Uno = { productId?: string | null; itemId?: string | null };
      const s = svc(U.sup) as unknown as {
        renglonesConEquivalencia: (t: Knex.Transaction, c: string, u?: Uno) => Promise<{ id: string }[]>;
      };
      // CONTROL: sin llave, el folio entero; con llave, uno.
      expect(await s.renglonesConEquivalencia(trx, folio)).toHaveLength(2);
      const unoSolo = await s.renglonesConEquivalencia(trx, folio, { productId: e.p['a'] });
      expect(unoSolo).toHaveLength(1);
      expect((await s.renglonesConEquivalencia(trx, folio, { itemId: unoSolo[0].id })).map((r) => r.id)).toEqual([unoSolo[0].id]);

      const vacias: Uno[] = [{ itemId: '' }, { productId: '' }, { itemId: null }, { productId: null }, { itemId: undefined }];
      for (const vacia of vacias) {
        await expect(s.renglonesConEquivalencia(trx, folio, vacia), JSON.stringify(vacia)).rejects.toThrow(/llave vacía/);
      }
    });
  });
});
