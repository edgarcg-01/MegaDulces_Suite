/**
 * `[PGP.227]` La norma fiscal del CFDI (anexo NF) en Compras, contra Postgres real como `app_runtime` (RLS), dentro de
 * una transacción que se revierte: los métodos REALES `validate`, `validateBulk` y `ligarFacturaCompartida` del
 * servicio, con el expediente REAL (`calcularLote`) que liga cada entrada con su CFDI y el lector compartido de la
 * norma con las decisiones de Administración o Contabilidad.
 *
 * El caso que se cierra: una entrada cuya factura viene con uso S01 (sin efectos fiscales) se daba por buena igual —
 * a mano sin mirar la factura, y en lote por «cuadra al peso», la puerta que tampoco la miraba.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`), con la
 * migración `20261126215436` (`[PGP.224]`, la tabla de decisiones) aplicada. Folios, RFC e importes SINTÉTICOS.
 */
import knexFactory, { type Knex } from 'knex';
import { GoodsReceiptProofsService } from './goods-receipt-proofs.service';
import { GoodsReceiptExpedienteService } from './goods-receipt-expediente.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const T = '00000000-0000-0000-0000-00000000d01c';
const RFC = 'NFC900115AB1';
// En MAYÚSCULAS, como guarda fiscal.cfdis las recibidas en prod.
const UUID_S01 = '0C227AAA-0000-4000-8000-000000000001';
const UUID_G01 = '0C227AAA-0000-4000-8000-000000000002';
const UUID_G01B = '0C227AAA-0000-4000-8000-000000000004';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PGP.227] NO MEDIDO: sin TP_IT_DB la prueba de la norma fiscal en Compras no corre.');

suite('[PGP.227] la norma fiscal del CFDI en Compras, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const ids: Record<'s01' | 'g01' | 'g01b', string> = { s01: '', g01: '', g01b: '' };

  // El servicio REAL, con su transacción, su tenant y su alcance sustituidos por los de la prueba.
  const svc = () => {
    type Deps = ConstructorParameters<typeof GoodsReceiptProofsService>;
    type DepsE = ConstructorParameters<typeof GoodsReceiptExpedienteService>;
    const tk = { run: (fn: (t: Knex.Transaction) => Promise<unknown>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => T, get: () => ({ userId: null, username: 'prueba' }) };
    const scope = { assertCanWrite: async () => undefined };
    const expediente = new GoodsReceiptExpedienteService(...([null, null, null] as unknown as DepsE));
    return new GoodsReceiptProofsService(...([tk, tenantCtx, null, null, null, null, scope, expediente] as unknown as Deps));
  };
  const rechazo = async (p: Promise<unknown>) => {
    try { await p; return { code: 200, msg: '' }; } catch (e) {
      const x = e as { getStatus?: () => number; message: string };
      return { code: typeof x.getStatus === 'function' ? x.getStatus() : 500, msg: String(x.message) };
    }
  };
  const estado = async (id: string) => (await trx('finance.goods_receipt_proofs').where({ id }).first('status')).status as string;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    // Las entradas de Kepler (X-A-20): S01, su control G01, otra G01 para el lote y una sin papel para la compartida.
    for (const [folio, total] of [['0022701', 1160], ['0022702', 580], ['0022703', 100], ['0022704', 232]] as const) {
      await trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c22, c24, c32, c43)
                     VALUES ('00', '00', 'X', 'A', 20, 1, ?, '2026-11-20'::timestamp, 'NF227', ?, ?, 'PGP.227', 'PROVEEDOR NF', 'N')`,
      [folio, total, RFC]);
    }
    const cfdi = async (uuid: string, uso: string, total: number) => (await trx('fiscal.cfdis').insert({
      tenant_id: T, uuid, serie: 'NF', folio: uuid.slice(-3), fecha: '2026-11-19', emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR NF',
      total, subtotal: total, rol: 'recibidas', tipo_comprobante: 'I', estatus_sat: 'vigente',
      receptor_uso_cfdi: uso, receptor_regimen: '612', metodo_pago: 'PPD', forma_pago: '99',
    }).returning('id'))[0].id as string;
    const liga = (cfdi_id: string, uuid: string, doc_folio: string) => trx('fiscal.cfdi_assignments').insert({
      tenant_id: T, cfdi_id, cfdi_uuid: uuid, rfc: RFC, sucursal: '00', doc_tipo: 'XA2001', doc_folio, status: 'confirmed', match_source: 'importe_fecha',
    });
    await liga(await cfdi(UUID_S01, 'S01', 1160), UUID_S01, '0022701');
    await liga(await cfdi(UUID_G01, 'G01', 580), UUID_G01, '0022702');
    await liga(await cfdi(UUID_G01B, 'G01', 232), UUID_G01B, '0022704');
    // El papel de cada una: una factura que cuadra al peso (la puerta del lote que no miraba la factura).
    const papel = async (folio: string, monto: number) => (await trx('finance.goods_receipt_proofs').insert({
      tenant_id: T, sucursal: '00', folio, files: JSON.stringify([{ role: 'factura', url: 'https://ejemplo.invalid/f.pdf' }]),
      status: 'recibido', created_by: 'Sucursal de prueba', monto_match: true, receipt_monto: monto, ocr_monto: monto,
    }).returning('id'))[0].id as string;
    ids.s01 = await papel('0022701', 1160);
    ids.g01 = await papel('0022702', 580);
    ids.g01b = await papel('0022704', 232);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('el expediente liga cada entrada con SU factura (si no, lo de abajo no probaría nada)', async () => {
    type DepsE = ConstructorParameters<typeof GoodsReceiptExpedienteService>;
    const lote = await new GoodsReceiptExpedienteService(...([null, null, null] as unknown as DepsE))
      .calcularLote(trx, T, [{ sucursal: '00', folio: '0022701' }, { sucursal: '00', folio: '0022702' }]);
    expect(lote.get('00/0022701')?.cfdi?.uuid).toBe(UUID_S01);
    expect(lote.get('00/0022702')?.cfdi?.uuid).toBe(UUID_G01);
  });

  it('⭐ validar a mano la entrada de la factura S01 se rechaza (400), dice por qué y dónde se decide, y no escribe', async () => {
    const r = await rechazo(svc().validate(ids.s01, 'Revisora de prueba'));
    expect(r.code).toBe(400);
    expect(r.msg).toContain(UUID_S01);
    expect(r.msg).toContain('S01');
    expect(r.msg).toContain('Facturas fuera de norma');
    expect(await estado(ids.s01)).toBe('recibido');
  });

  it('CONTROL: la entrada de la factura G01 se valida', async () => {
    expect((await rechazo(svc().validate(ids.g01, 'Revisora de prueba'))).code).toBe(200);
    expect(await estado(ids.g01)).toBe('validado');
  });

  it('⭐ en lote, aunque cuadre al peso, la S01 se omite con su motivo y la G01 pasa', async () => {
    const r = await svc().validateBulk([ids.s01, ids.g01b], 'Revisora de prueba') as { detalle: { id: string; ok: boolean; motivo?: string }[] };
    const s01 = r.detalle.find((x) => x.id === ids.s01);
    expect(s01?.ok).toBe(false);
    expect(s01?.motivo).toContain('S01');
    expect(r.detalle.find((x) => x.id === ids.g01b)?.ok).toBe(true);
    expect(await estado(ids.s01)).toBe('recibido');
    expect(await estado(ids.g01b)).toBe('validado');
  });

  it('ligar la factura S01 como compartida a otra entrada se rechaza (400) y no escribe', async () => {
    const r = await rechazo(svc().ligarFacturaCompartida('00', '0022703', { cfdi_uuid: UUID_S01, motivo: 'Llegó la caja que faltó de la NF-001' }, 'Revisora de prueba'));
    expect(r.code).toBe(400);
    expect(r.msg).toContain('S01');
    expect(await trx('fiscal.cfdi_assignments').where({ doc_folio: '0022703' }).first()).toBeUndefined();
  });

  it('⭐ decidida «se usa» por Administración o Contabilidad, la misma entrada ya se valida', async () => {
    await trx('finance.cfdi_norm_authorizations').insert({
      tenant_id: T, cfdi_uuid: UUID_S01.toLowerCase(), norm_rule: 'sin_efectos_fiscales', decision: 'se_usa',
      reason: 'decisión de prueba de Compras', created_by: 'conta.prueba', updated_by: 'conta.prueba',
    });
    expect((await rechazo(svc().validate(ids.s01, 'Revisora de prueba'))).code).toBe(200);
    expect(await estado(ids.s01)).toBe('validado');
  });
});
