/**
 * `[RE.93]` Prueba de INTEGRACIÓN del descuento al pago en el expediente: el `calcularLote` REAL lee la decisión
 * `payment_discount` de «Costo contra la OC» (`commercial.application_cost_decisions`) y, con ella, la factura a precio
 * de lista cuadra contra la entrada neta de Kepler y deja de pedir «cobrar nota de crédito». Contra Postgres real como
 * `app_runtime` (RLS), dentro de una transacción que se revierte. Importes SINTÉTICOS (el repo es público).
 *
 * Lo que un doble no ve: que la consulta nueva del lote corra (columnas, tipos, RLS) — si fallara, se caería la lista
 * entera de Revisión de facturas, no sólo este renglón.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`), con las
 * migraciones `20261126001925` ([PQ.157]) y `20261201165800` ([RE.93]) aplicadas.
 */
import knexFactory, { type Knex } from 'knex';
import { GoodsReceiptExpedienteService } from './goods-receipt-expediente.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const T = '00000000-0000-0000-0000-00000000d01c';
const RFC = 'PRB930120AB1';
const PRV = 'RE93IT';
const UUID = 'CE15A2DD-0000-4000-8000-00000000A093';
// La entrada de Kepler va NETA (lista × 0.9506: 3 % y 2 % en cascada); la factura, a LISTA.
const LISTA = 50000;
const NETO = 47530;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[RE.93] NO MEDIDO: sin TP_IT_DB la prueba del descuento al pago en el expediente no corre.');

suite('[RE.93] el descuento al pago en el expediente, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  type Deps = ConstructorParameters<typeof GoodsReceiptExpedienteService>;
  // `calcularLote` recibe su transacción: no usa ni la conexión, ni el tenant, ni el alcance del servicio.
  const svc = () => new GoodsReceiptExpedienteService(...([null, null, null] as unknown as Deps));
  const lote = async () => (await svc().calcularLote(trx, T, [{ sucursal: '00', folio: 'RE93001' }])).get('00/RE93001');
  const e1 = (x: Awaited<ReturnType<typeof lote>>) => x?.veredicto.checks.find((c) => c.clave === 'E1_cuadre');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    const falta = (await knex.raw(`SELECT to_regclass('commercial.application_cost_decisions') IS NULL AS f`)).rows[0].f;
    if (falta) throw new Error('Falta la migración 20261126001925 ([PQ.157]) en esta base.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    // La aplicación de Kepler (X-A-20), NETA, y su factura del SAT, a LISTA, ligada de forma exacta.
    await trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c22, c24, c32, c43)
                   VALUES ('00', '00', 'X', 'A', 20, 1, 'RE93001', '2026-11-30'::timestamp, ?, ?, ?, 'COMPRA', 'PROVEEDOR DE PRUEBA', 'N')`, [PRV, NETO, RFC]);
    const [c] = await trx('fiscal.cfdis').insert({
      tenant_id: T, uuid: UUID, serie: 'A', folio: '93', fecha: '2026-11-29', emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR DE PRUEBA',
      total: LISTA, subtotal: LISTA, rol: 'recibidas', tipo_comprobante: 'I', estatus_sat: 'vigente',
    }).returning('id');
    await trx('fiscal.cfdi_assignments').insert({ tenant_id: T, cfdi_id: c.id, cfdi_uuid: UUID, rfc: RFC, sucursal: '00', doc_tipo: 'XA2001', doc_folio: 'RE93001', status: 'confirmed', match_source: 'uuid' });
    // El papel subido en Captura de facturas: el expediente sólo liga CFDI a una entrada con documento «factura».
    await trx('finance.goods_receipt_proofs').insert({
      tenant_id: T, sucursal: '00', folio: 'RE93001', status: 'recibido', ocr_status: 'ok', ocr_monto: LISTA,
      files: JSON.stringify([{ role: 'factura', url: 'https://ejemplo.invalid/re93.pdf', kind: 'pdf' }]),
    });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('CONTROL: sin descuento declarado, la factura MAYOR pide cobrar nota de crédito', async () => {
    const x = await lote();
    expect(x?.cfdi?.uuid).toBe(UUID);
    expect(x?.veredicto.diferencia).toBe(LISTA - NETO);
    expect(e1(x)?.estado).toBe('falla');
    expect(x?.hallazgos).toContain('cobrar_nc');
  });

  it('declarado en «Costo contra la OC» (como app_runtime, por la API), la factura cuadra y deja de pedir la nota', async () => {
    // La decisión tal como la escribe `guardarDecision` (la foto de un renglón que baja 4.94 %).
    await trx('commercial.application_cost_decisions').insert({
      tenant_id: T, sucursal: '00', subtipo: '1', folio: 'RE93001', renglon: 1, supplier_code: PRV, sku: 'RE93-SKU', unit: 'CJA',
      quantity: 10, applied_price: 38.024, oc_price: 40, cost_state: 'baja', decision: 'payment_discount',
      reason: 'Descuentos tomados al pagar: 3 % pronto pago, 2 % comercial', created_by: 'prueba', updated_by: 'prueba',
    });
    const x = await lote();
    expect(e1(x)?.estado).toBe('ok');
    expect(e1(x)?.nota).toMatch(/descuento que el proveedor toma al pagar \(4\.94%\)/);
    expect(x?.hallazgos).not.toContain('cobrar_nc');
    // La diferencia cruda se sigue publicando: es un hecho.
    expect(x?.veredicto.diferencia).toBe(LISTA - NETO);
  });

  it('CONTROL: el descuento de OTRO proveedor no explica esta factura', async () => {
    await trx.raw(`UPDATE commercial.application_cost_decisions SET supplier_code = 'OTRO93' WHERE folio = 'RE93001'`);
    const x = await lote();
    expect(e1(x)?.estado).toBe('falla');
    expect(x?.hallazgos).toContain('cobrar_nc');
  });
});
