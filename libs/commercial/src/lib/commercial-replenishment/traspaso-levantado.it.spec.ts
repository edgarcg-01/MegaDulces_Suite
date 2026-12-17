/**
 * `[PQ.197]` El traspaso en la unidad en que se levantó, contra Postgres REAL y como `app_runtime`: lo que se guarda
 * en `purchase_requisition_lines` y lo que se le mandaría a Kepler, por los dos caminos que crean traspasos (el
 * pedido a mano de Autoabasto y el lote de la mesa). Ley 6: un endpoint que escribe no está probado hasta que corrió
 * contra base real, con el rol de la app y con lo que manda la pantalla.
 *
 * ⛔ A Kepler NO se le escribe: el puerto es uno de mentira que guarda lo que recibió. Que Kepler acepte el documento
 * es `kepler-requisition-sink.ensayo.spec.ts`, que corre desde `md`.
 * TODO va en una transacción que se revierte (cada `tk.run` es un SAVEPOINT de la de la prueba).
 */
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import type { KeplerRequisitionEntrada, KeplerRequisitionSinkPort } from '@megadulces/contracts';
import { AutoabastoPedidoService } from './autoabasto-pedido.service';
import { CommercialReplenishmentService, type CreateRequisitionDto } from './commercial-replenishment.service';

const { medir, URL } = baseRealDisponible('el traspaso en su unidad no se ejerce contra base real', '[PQ.197]');
// Con las demás suites de base real corriendo a la vez, un caso en frío pasa de los 5 s de fábrica.
vi.setConfig({ testTimeout: 30_000 });
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const ORIGEN = '96';
const PIDE = '97';

(medir ? describe : describe.skip)('[PQ.197] del pedido a lo que se manda a Kepler, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let raiz: Knex.Transaction;
  let trx: Knex.Transaction;
  let recibidos: KeplerRequisitionEntrada[] = [];
  let motor: CommercialReplenishmentService;
  let autoabasto: AutoabastoPedidoService;
  const w: Record<string, string> = {};
  const p: Record<string, string> = {};

  /** sku → [unidad base, 2º peldaño, caja, piezas del 2º, piezas de la caja, kilos?] en la ficha de quien surte. */
  const PRODUCTOS: Array<[string, string, string | null, string | null, number, number]> = [
    ['IT197A', 'PAQ', 'DSP', 'CJA', 6, 24],     // paquete, display de 6, caja de 24
    ['IT197B', 'PZA', null, 'CJA', 0, 12],       // pieza y caja de 12
  ];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    raiz = await knex.transaction();
    await raiz.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // ── Siembra, como el dueño ──────────────────────────────────────────────────────────────────────
    for (const [k, code, kind] of [['origen', ORIGEN, 'central'], ['pide', PIDE, 'branch']] as const) {
      [{ id: w[k] }] = await raiz('commercial.warehouses').insert({ tenant_id: M, code, name: `IT 197 ${k}`, kepler_code: code, kind, active: true }).returning('id');
    }
    const [b] = await raiz('catalog.brands').insert({ tenant_id: M, nombre: 'IT 197 marca' }).returning('id');
    for (const [sku, u1, u2, u3, f2, f3] of PRODUCTOS) {
      [{ id: p[sku] }] = await raiz('catalog.products').insert({ tenant_id: M, brand_id: b.id, nombre: `IT ${sku}`, sku, activo: true }).returning('id');
      await raiz('kepler_ods.kdii').insert({ sucursal: ORIGEN, c1: sku, c2: `IT ${sku}`, c11: u1, c80: u2, c83: u3, c81: f2, c84: f3, c77: 10, c78: f2 ? 10 * f2 : 0, c79: 10 * f3 });
      await raiz('analytics.mv_warehouse_box_factor').insert({ tenant_id: M, warehouse_id: w['pide'], product_id: p[sku], box_factor: f3 });
    }
    await raiz('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: ORIGEN, tipo: 'traspaso', encendida: true });
    await raiz.raw('REFRESH MATERIALIZED VIEW analytics.mv_product_unit_ladder');
    // ── Como la app ─────────────────────────────────────────────────────────────────────────────────
    await raiz.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (raiz && !raiz.isCompleted()) await raiz.rollback();
    if (knex) await knex.destroy();
  });

  // Cada caso en su SAVEPOINT: el renglón de uno no es el «ya lo pediste» del siguiente.
  beforeEach(async () => {
    trx = await raiz.transaction();
    recibidos = [];
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>): Promise<T> => trx.transaction(fn) };
    const ctx = { requireTenantId: () => M, get: () => ({ userId: null, username: 'it197' }) };
    const sink: KeplerRequisitionSinkPort = {
      entregar: async (r) => { recibidos.push(r); return { estado: 'entregada', kepler: { sucursal: r.sucursal, folio: String(9_990_000 + recibidos.length), renglones: r.lineas.length } }; },
    };
    motor = new CommercialReplenishmentService(tk as never, ctx as never, {} as never, {} as never, sink);
    autoabasto = new AutoabastoPedidoService(motor, tk as never, ctx as never);
  });
  afterEach(async () => { if (!trx.isCompleted()) await trx.rollback(); });

  const pide = () => ({ id: w['pide'], code: PIDE, name: 'IT 197 pide' });
  const guardados = async () => (await trx('commercial.purchase_requisition_lines as l')
    .join('commercial.purchase_requisitions as r', 'r.id', 'l.requisition_id').join('catalog.products as c', 'c.id', 'l.product_id')
    .where('r.warehouse_id', w['pide']).orderBy(['c.sku', 'l.order_uom'])
    .select('c.sku', 'l.final_qty', 'l.order_qty', 'l.order_uom', 'l.order_uom_factor', 'r.estado', 'r.kepler_folio', 'r.kepler_error'))
    .map((f) => ({ ...f, final_qty: Number(f.final_qty), order_qty: f.order_qty == null ? null : Number(f.order_qty), order_uom_factor: f.order_uom_factor == null ? null : Number(f.order_uom_factor) }));
  const pedidoDe = (i = 0) => recibidos[i].lineas.map((l) => [l.sku, l.pedido?.cantidad, l.pedido?.unidad, l.pedido?.factor, l.cajas]);

  describe('el pedido a mano de Autoabasto', () => {
    it('⭐ el caso que se quejó: cajas pedidas, cajas escritas', async () => {
      await autoabasto.guardarMano(pide(), { warehouse_id: w['pide'], product_id: p['IT197A'], cantidad: 2, unidad: 'CJA', origen_code: ORIGEN } as never);
      const r = await autoabasto.enviarMano(pide(), { warehouse_id: w['pide'] } as never);
      expect(r.pendientes).toEqual([]);
      expect(r.requisiciones[0].kepler).toMatchObject({ estado: 'entregada', sucursal: ORIGEN });
      expect(await guardados()).toMatchObject([{ sku: 'IT197A', final_qty: 2, order_qty: 2, order_uom: 'CJA', order_uom_factor: 24, estado: 'approved', kepler_error: null }]);
      expect(pedidoDe()).toEqual([['IT197A', 2, 'CJA', 24, 2]]);
      expect(recibidos[0]).toMatchObject({ tipo: 'traspaso', sucursal: ORIGEN, destino_sucursal: PIDE });
    });

    it('⭐ DT31: 24 paquetes completan una caja y salen como 24 paquetes', async () => {
      await autoabasto.guardarMano(pide(), { warehouse_id: w['pide'], product_id: p['IT197A'], cantidad: 24, unidad: 'PAQ', origen_code: ORIGEN } as never);
      await autoabasto.enviarMano(pide(), { warehouse_id: w['pide'] } as never);
      expect(pedidoDe()).toEqual([['IT197A', 24, 'PAQ', 1, 1]]);
    });

    it('en displays: 3 de 6 son 0.75 de caja y salen 3 DSP', async () => {
      await autoabasto.guardarMano(pide(), { warehouse_id: w['pide'], product_id: p['IT197A'], cantidad: 3, unidad: 'DSP', origen_code: ORIGEN } as never);
      await autoabasto.enviarMano(pide(), { warehouse_id: w['pide'] } as never);
      expect(pedidoDe()).toEqual([['IT197A', 3, 'DSP', 6, 0.75]]);
    });

    it('lo que salió deja el borrador', async () => {
      await autoabasto.guardarMano(pide(), { warehouse_id: w['pide'], product_id: p['IT197B'], cantidad: 1, unidad: 'CJA', origen_code: ORIGEN } as never);
      await autoabasto.enviarMano(pide(), { warehouse_id: w['pide'] } as never);
      const quedan = await trx('commercial.autoabasto_pedido_lineas').where({ tenant_id: M, product_id: p['IT197B'] });
      expect(quedan).toEqual([]);
    });
  });

  describe('el lote de la mesa de Compras', () => {
    const traspaso = (lines: Array<Partial<CreateRequisitionDto['lines'][number]>>): CreateRequisitionDto => ({
      warehouse_id: w['pide'], source_type: 'branch', source_warehouse_id: w['origen'], supplier_id: null, target_basis: 'demanda',
      lines: lines.map((l) => ({ source_type: 'branch', source_warehouse_id: w['origen'], supplier_id: null, unit_cost: 240, ...l })) as CreateRequisitionDto['lines'],
    });
    const crear = async (dto: CreateRequisitionDto) => {
      const lote = await motor.createRequisitionBatch({ requisitions: [dto] });
      return (lote as unknown as { requisitions?: Array<{ id: string }>; creadas?: Array<{ id: string }> });
    };
    const idCreada = async () => (await trx('commercial.purchase_requisitions').where({ warehouse_id: w['pide'] }).first('id')).id as string;

    it('una caja y 6 paquetes del mismo producto: dos renglones, como se pidieron', async () => {
      await crear(traspaso([
        { product_id: p['IT197A'], final_qty: 1, order_qty: 1, order_uom: 'CJA', order_uom_factor: 24 },
        { product_id: p['IT197A'], final_qty: 0.25, order_qty: 6, order_uom: 'PAQ', order_uom_factor: 1 },
      ]));
      const r = await motor.soltarPedidoDeSucursal([await idCreada()]);
      expect([...r.values()][0].estado).toBe('entregada');
      expect(pedidoDe()).toEqual([['IT197A', 1, 'CJA', 24, 1], ['IT197A', 6, 'PAQ', 1, 0.25]]);
    });

    it('la mesa rotula con la caja más grande de la red: se guarda la de la sucursal que pide', async () => {
      await crear(traspaso([{ product_id: p['IT197B'], final_qty: 5, order_qty: 5, order_uom: 'CJA', order_uom_factor: 20 }]));
      expect(await guardados()).toMatchObject([{ order_qty: 5, order_uom: 'CJA', order_uom_factor: 12 }]);
    });

    it.each([
      ['una pantalla abierta desde antes no dice la unidad', { final_qty: 5 }, 'recárgala'],
      ['media caja no se escribe (DT32)', { final_qty: 1.5, order_qty: 1.5, order_uom: 'CJA', order_uom_factor: 12 }, 'trae una fracción'],
      ['la cantidad no es la de sus cajas', { final_qty: 5, order_qty: 12, order_uom: 'PZA', order_uom_factor: 1 }, 'no son la misma cantidad'],
    ])('⛔ %s: no se crea nada', async (_q, l, texto) => {
      await expect(crear(traspaso([{ product_id: p['IT197B'], ...l }]))).rejects.toThrow(texto);
      expect(await guardados()).toEqual([]);
    });

    it('⛔ la caja cambió entre guardar y escribir: no sale, y el motivo queda en la requisición', async () => {
      await crear(traspaso([{ product_id: p['IT197B'], final_qty: 5, order_qty: 5, order_uom: 'CJA', order_uom_factor: 12 }]));
      await trx.raw('RESET ROLE');
      await trx('analytics.mv_warehouse_box_factor').where({ warehouse_id: w['pide'], product_id: p['IT197B'] }).update({ box_factor: 20 });
      await trx.raw('SET LOCAL ROLE app_runtime');
      const r = await motor.soltarPedidoDeSucursal([await idCreada()]);
      expect([...r.values()][0]).toMatchObject({ estado: 'no_salio' });
      expect(recibidos).toEqual([]);
      expect((await guardados())[0].kepler_error).toContain('IT197B — 5 CJA ×12 contra 5 cajas de 20');
    });

    it('lo guardado antes de [PQ.197] sale como salía: sin unidad, en cajas', async () => {
      await crear(traspaso([{ product_id: p['IT197B'], final_qty: 5, order_qty: 5, order_uom: 'CJA', order_uom_factor: 12 }]));
      await trx('commercial.purchase_requisition_lines').where({ product_id: p['IT197B'] }).update({ order_qty: null, order_uom: null, order_uom_factor: null });
      await motor.soltarPedidoDeSucursal([await idCreada()]);
      expect(recibidos[0].lineas).toMatchObject([{ sku: 'IT197B', cajas: 5, piezas_por_caja: 12, pedido: null }]);
    });

    it('CONTROL: la compra a proveedor ni la pide ni la guarda', async () => {
      const proveedor = randomUUID();
      await trx.raw('RESET ROLE');
      await trx('catalog.suppliers').insert({ id: proveedor, tenant_id: M, name: 'IT 197 proveedor', code: 'IT197' });
      await trx.raw('SET LOCAL ROLE app_runtime');
      await crear({ warehouse_id: w['pide'], source_type: 'supplier', supplier_id: proveedor, target_basis: 'demanda',
        lines: [{ product_id: p['IT197B'], supplier_id: proveedor, source_type: 'supplier', final_qty: 5, unit_cost: 120 }] as CreateRequisitionDto['lines'] });
      expect(await guardados()).toMatchObject([{ final_qty: 5, order_qty: null, order_uom: null, order_uom_factor: null }]);
    });
  });
});
