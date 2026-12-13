/**
 * `[RE.101.2]` El RFC de ContPAQi en el motor del expediente, contra Postgres real como `app_runtime`, dentro de una
 * transacción que se revierte: la consulta nueva a `analytics.v_supplier_rfc` corre (columnas, tipos, permiso), su RFC
 * llega a `calcularLote` y a `identificar`, sólo cuenta lo resuelto por nombre (`fuente = 'nombre'`), y sin la vista el
 * motor queda como antes, sin error. RFC, folios e importes SINTÉTICOS (el repo es público).
 *
 * La vista real se arma de `kepler_ods.kdxd` y de ContPAQi; aquí se aparta (se renombra dentro de la transacción) y se
 * pone una con las mismas columnas que el motor lee, para que la prueba sea la misma en cualquier base.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';
import { GoodsReceiptExpedienteService } from './goods-receipt-expediente.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const T = '00000000-0000-0000-0000-00000000d01c';
const RFC_BUENO = 'CTP990101AB2';   // con el que factura: el de ContPAQi
const RFC_OTRO = 'KEP000101AA1';    // el que Kepler tiene capturado
const MONTO = 1234.56;
const FECHA = '2026-12-10';
const UUID_A = 'CE15A2DD-0000-4000-8000-0000001012A1';
const UUID_B = 'CE15A2DD-0000-4000-8000-0000001012B1';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[RE.101.2] NO MEDIDO: sin TP_IT_DB la prueba del RFC de ContPAQi contra Postgres no corre.');

suite('[RE.101.2] el RFC de ContPAQi en el expediente, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  type Deps = ConstructorParameters<typeof GoodsReceiptExpedienteService>;
  // Un servicio nuevo en cada llamada: el caché de «¿existe la vista?» es por instancia.
  const svc = () => new GoodsReceiptExpedienteService(...([
    { run: (fn: (t: Knex.Transaction) => Promise<unknown>) => trx.transaction((sp) => fn(sp)) },
    { requireTenantId: () => T },
    { current: async () => ({}), intersect: () => null, canWrite: () => true },
  ] as unknown as Deps));
  const lote = async (folio: string) => (await svc().calcularLote(trx, T, [{ sucursal: '00', folio }])).get(`00/${folio}`);
  // Sin folio: así no entra la búsqueda de respaldo por el folio del proveedor (lee `referencia`, que una base armada
  // desde cero puede no tener) y lo que se prueba es la comparación del RFC de las entradas que cuadran por importe.
  const identificar = async () => (await svc().identificar({
    rfc: RFC_BUENO, total: MONTO, fecha: FECHA, proveedor: 'ALIMENTOS SINTETICOS',
  } as Parameters<GoodsReceiptExpedienteService['identificar']>[0])).candidatas.filter((c) => c.folio.startsWith('RE1012'));

  /** Pone (o quita) la vista de prueba. El DDL va como el dueño de la base; las consultas, como `app_runtime`. */
  const vista = async (filas: Array<[string, string, string, string]> | null) => {
    await trx.raw('RESET ROLE');
    await trx.raw('DROP VIEW IF EXISTS analytics.v_supplier_rfc');
    if (filas) {
      const valores = filas.map(() => '(?, ?, ?, ?)').join(', ');
      // Un CREATE VIEW no admite parámetros: knex escapa los valores (constantes de la prueba) en el texto.
      await trx.raw(knex.raw(`CREATE VIEW analytics.v_supplier_rfc AS SELECT * FROM (VALUES ${valores})
                       AS v(sucursal, proveedor_code, rfc, fuente)`, filas.flat()).toQuery());
      await trx.raw('GRANT SELECT ON analytics.v_supplier_rfc TO app_runtime');
    }
    await trx.raw('SET LOCAL ROLE app_runtime');
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    if ((await trx.raw(`SELECT to_regclass('analytics.v_supplier_rfc') IS NOT NULL AS e`)).rows[0].e) {
      await trx.raw('ALTER VIEW analytics.v_supplier_rfc RENAME TO v_supplier_rfc_re1012_aparte');
    }
    // Dos entradas con papel «factura» cuyo folio se leyó y el RFC y el total no. Kepler trae OTRO RFC y un nombre
    // que no se parece al del emisor: sólo el RFC de ContPAQi puede ligarlas.
    const ap = (folio: string, prov: string) =>
      trx.raw(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c9, c10, c16, c22, c24, c32, c43)
               VALUES ('00', '00', 'X', 'A', 20, 1, ?, ?::timestamp, ?, ?, ?, 'COMPRA', 'DULCES DE PRUEBA', 'N')`,
        [folio, FECHA, prov, MONTO, RFC_OTRO]);
    await ap('RE1012A', ' RE1012PA ');   // su RFC de ContPAQi viene resuelto por nombre
    await ap('RE1012B', 'RE1012PB');     // el de éste viene de Kepler mismo: no es tercera llave
    const papel = (folio: string, ocrFolio: string) => trx('finance.goods_receipt_proofs').insert({
      tenant_id: T, sucursal: '00', folio, status: 'recibido', ocr_status: 'ok', ocr_folio: ocrFolio,
      ocr_raw: JSON.stringify({ documents_present: [{ type: 'factura' }], folio: ocrFolio }),
      files: JSON.stringify([{ role: 'factura', url: 'https://ejemplo.invalid/re1012.pdf', kind: 'pdf' }]),
    });
    await papel('RE1012A', '7001');
    await papel('RE1012B', '7002');
    const cfdi = (uuid: string, folio: string) => trx('fiscal.cfdis').insert({
      tenant_id: T, uuid, serie: 'A', folio, fecha: FECHA, emisor_rfc: RFC_BUENO, emisor_nombre: 'ALIMENTOS SINTETICOS',
      total: MONTO, subtotal: MONTO, rol: 'recibidas', tipo_comprobante: 'I', estatus_sat: 'vigente',
    });
    await cfdi(UUID_A, '7001');
    await cfdi(UUID_B, '7002');
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('CONTROL: sin la vista no hay tercera llave, no truena, y la factura no liga', async () => {
    await vista(null);
    const x = await lote('RE1012A');
    expect(x?.docTipo).toBe('factura');
    expect(x?.cfdi).toBeNull();
    expect(await identificar()).toEqual([]);
  });

  it('con el RFC de ContPAQi resuelto por nombre, liga EXACTO por RFC + folio y lleva la marca «ligada»', async () => {
    await vista([['00', 'RE1012PA', RFC_BUENO, 'nombre'], ['00', 'RE1012PB', RFC_BUENO, 'kepler']]);
    const x = await lote('RE1012A');
    expect(x?.cfdi?.uuid).toBe(UUID_A);
    expect(x?.liga).toEqual({ metodo: 'rfc_folio', exacta: true, candidatos: 1 });
    expect(x?.sat).toBe('ligada');
  });

  it('NEGATIVA: un RFC que la vista no resolvió por nombre (fuente «kepler») no es tercera llave', async () => {
    await vista([['00', 'RE1012PA', RFC_BUENO, 'nombre'], ['00', 'RE1012PB', RFC_BUENO, 'kepler']]);
    expect((await lote('RE1012B'))?.cfdi).toBeNull();
  });

  it('NEGATIVA: el RFC de otra sucursal no se cruza', async () => {
    await vista([['01', 'RE1012PA', RFC_BUENO, 'nombre']]);
    expect((await lote('RE1012A'))?.cfdi).toBeNull();
  });

  it('identificar un papel suelto propone la entrada cuyo proveedor factura con ese RFC en ContPAQi', async () => {
    await vista([['00', 'RE1012PA', RFC_BUENO, 'nombre']]);
    const c = await identificar();
    expect(c.map((e) => e.folio)).toEqual(['RE1012A']);
    expect(c[0].proveedor_ok).toBe(true);
    // La clave del proveedor no se cuela en la respuesta.
    expect(Object.keys(c[0])).not.toContain('proveedor_code');
  });
});
