/**
 * `[CPAG.2][CPAG.3]` **El complemento de pago de cada PPD recibida, contra Postgres real**: la lectura REAL
 * (`leerComplementos`) y el escaneo REAL de Maat (`ConciliacionService.scanForTenant`) sobre `fiscal.cfdis`,
 * `fiscal.cfdi_payment_links`, `kepler_ods.kdxe/kdxf/kdm1`, como `app_runtime` (ley 8) y en una transacción revertida.
 * Cada caso con su control: pagada o no, día 5/6, diciembre → enero, el primer pago manda, pago cancelado, cada fuente
 * del complemento y su REP cancelado, nota E, factura cancelada, sin liga, otra moneda y otro tenant.
 *
 * ⛔ Sólo corre con `TP_IT_DB` LOCAL que no sea prod. ⚠️ `analytics.v_supplier_rfc` y `analytics.v_rep_de_factura`
 * nacen de migraciones que asertan datos reales del ERP y de ContPAQi: dentro de la transacción se apartan (si
 * existen) y se ponen unas de prueba con las columnas que lee esta lectura. RFC, claves, folios e importes SINTÉTICOS,
 * con fechas de 2030 para no cruzarse con datos de la base.
 */
import knexFactory, { type Knex } from 'knex';
import type { FinanceFindingInput } from '@megadulces/contracts';
import { leerComplementos } from './complementos.sql';
import { ConciliacionService } from './conciliacion.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const PROV = 'CPIT01';
const RFC = 'CPI010101AA1';
const SIN_KEPLER = 'CPI020202BB2';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[CPAG.2] NO MEDIDO: sin TP_IT_DB la prueba de los complementos de pago no corre.');
else if (!local) console.log('[CPAG.2] NO MEDIDO: TP_IT_DB no es una base local; me niego a escribir ahí.');

const U = (n: number) => `C0A60000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const RANGO = { desde: '2029-11-01', hasta: '2030-06-10' };

suite('[CPAG.2] el complemento de cada PPD recibida contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  const cfdi = (uuid: string, total: number, fecha: string, o: Record<string, unknown> = {}) => trx('fiscal.cfdis').insert({
    tenant_id: M, uuid, rol: 'recibidas', tipo_comprobante: 'I', source: 'descarga_masiva', estatus_sat: 'vigente',
    emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR CPIT', serie: 'CP', folio: uuid.slice(-4), total, fecha: `${fecha} 12:00:00-06`,
    metodo_pago: 'PPD', forma_pago: '99', moneda: 'MXN', impuestos: JSON.stringify({ iva_trasladado: Math.round(total / 1.16 * 16) / 100 }), ...o,
  });
  const documento = (suc: string, folio: string, importe: number, fecha: string) => trx('kepler_ods.kdxe').insert({
    sucursal: suc, c1: suc, c2: PROV, c3: 'A', c4: 20, c5: 1, c6: folio, c7: `${fecha} 00:00:00`, c10: `${fecha} 00:00:00`, c11: importe,
  });
  /** Una aplicación de `kdxf`: 26 = transferencia (pago); 55 = nota de crédito (no es pago ni pide complemento). */
  const pago = (suc: string, docFolio: string, pagoFolio: string, monto: number, fecha: string, tipo = 26) => trx('kepler_ods.kdxf').insert({
    sucursal: suc, c1: suc, c2: PROV, c3: `${fecha} 00:00:00`, c4: tipo, c5: 1, c6: pagoFolio, c7: 20, c8: 1, c9: docFolio, c10: monto, c11: monto,
  });
  /** Una factura de Kepler ligada a su CFDI PPD (mismo importe y fecha), y sus pagos. */
  const pagada = async (n: number, total: number, fecha: string, pagos: [string, number][] = [], suc = '00') => {
    await cfdi(U(n), total, fecha);
    await documento(suc, `F${n}`, total, fecha);
    for (let i = 0; i < pagos.length; i++) await pago(suc, `F${n}`, `P${n}-${i}`, pagos[i][1], pagos[i][0]);
  };
  /** Un REP de la descarga del SAT que liga la factura. */
  const repSat = async (factura: string, rep: string, fecha: string, estatus = 'vigente', tenant = M) => {
    await trx('fiscal.cfdis').insert({
      tenant_id: tenant, uuid: rep, rol: 'recibidas', tipo_comprobante: 'P', source: 'descarga_masiva', estatus_sat: estatus,
      emisor_rfc: RFC, total: 0, fecha: `${fecha} 12:00:00-06`, moneda: 'XXX',
    });
    await trx('fiscal.cfdi_payment_links').insert({ tenant_id: tenant, rep_uuid: rep, docto_uuid: factura, num_parcialidad: 1, imp_pagado: 1 });
  };
  const leer = (hoy: string, rango = RANGO) => leerComplementos(trx, M, rango, hoy);
  const de = async (hoy: string, n: number) => (await leer(hoy)).facturas.find((f) => f.uuid === U(n));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Las vistas del RFC y de los REP de ContPAQi: las reales se apartan; quedan unas de prueba.
    if ((await trx.raw(`SELECT to_regclass('analytics.v_supplier_rfc') AS r`)).rows[0].r) await trx.raw('ALTER VIEW analytics.v_supplier_rfc RENAME TO v_supplier_rfc__aparte_cpag2');
    await trx.raw(`CREATE VIEW analytics.v_supplier_rfc AS SELECT * FROM (VALUES
      ('00'::text, '${PROV}'::text, 'PROVEEDOR CPIT'::text, '${RFC}'::text), ('07', '${PROV}', 'PROVEEDOR CPIT', '${RFC}')) v(sucursal, proveedor_code, proveedor_nombre, rfc)`);
    if ((await trx.raw(`SELECT to_regclass('analytics.v_rep_de_factura') AS r`)).rows[0].r) await trx.raw('ALTER VIEW analytics.v_rep_de_factura RENAME TO v_rep_de_factura__aparte_cpag2');
    await trx.raw(`CREATE VIEW analytics.v_rep_de_factura AS SELECT * FROM (VALUES
      ('${U(8)}'::text, 'ADD-REP-8'::text, NULL::timestamp), ('${U(9)}', 'ADD-REP-9', '2030-04-01 10:00:00'::timestamp),
      ('${U(10)}', 'ADD-REP-10', NULL)) v(factura_uuid, rep_uuid, cancelado_en)`);
    await trx.raw('CREATE SCHEMA IF NOT EXISTS contpaqi_ods');
    if ((await trx.raw(`SELECT to_regclass('contpaqi_ods.add_pagos_doc_rel') AS r`)).rows[0].r) await trx.raw('ALTER TABLE contpaqi_ods.add_pagos_doc_rel RENAME TO add_pagos_doc_rel__aparte_cpag2');
    await trx.raw('CREATE TABLE contpaqi_ods.add_pagos_doc_rel (iddocumento text, _synced_at timestamptz)');
    await trx.raw(`INSERT INTO contpaqi_ods.add_pagos_doc_rel VALUES ('x', '2030-06-01 10:00:00-06')`);
    await trx.raw('GRANT USAGE ON SCHEMA contpaqi_ods TO app_runtime');
    await trx.raw('GRANT SELECT ON analytics.v_supplier_rfc, analytics.v_rep_de_factura, contpaqi_ods.add_pagos_doc_rel TO app_runtime');

    await pagada(1, 1160, '2030-03-10', [['2030-04-20', 1160]]);                 // vence 5-may
    await pagada(2, 1276, '2030-03-12', [['2030-04-22', 638]], '07');            // pagada en parte, en la 07
    await pagada(3, 2320, '2030-05-01', [['2030-05-20', 2320]]);                 // vence 5-jun: el borde
    await pagada(4, 3480, '2029-12-01', [['2029-12-15', 3480]]);                 // vence 5-ene de 2030
    await pagada(5, 4640, '2030-04-01');                                        // sin pagar
    await pagada(6, 5800, '2030-04-02', [['2030-04-10', 5800]]);                 // su pago se cancela abajo
    await trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: 'P6-0', c10: PROV, c43: 'C' });
    await pagada(7, 6960, '2030-03-15', [['2030-03-20', 6960]]);                 // REP del SAT vigente
    await repSat(U(7), U(107), '2030-03-25');
    await pagada(11, 8120, '2030-03-16', [['2030-03-21', 8120]]);                // REP del SAT CANCELADO
    await repSat(U(11), U(111), '2030-03-26', 'cancelado');
    await pagada(8, 9280, '2030-03-17', [['2030-03-22', 9280]]);                 // REP de ContPAQi
    await pagada(9, 10440, '2030-03-18', [['2030-03-23', 10440]]);               // REP de ContPAQi CANCELADO
    await pagada(10, 11600, '2030-03-19', [['2030-03-24', 11600]]);              // en las dos fuentes
    await repSat(U(10), U(110), '2030-03-27');
    await cfdi(U(12), 12760, '2030-03-20', { tipo_comprobante: 'E' });           // nota de crédito PPD: no es factura
    await cfdi(U(13), 13920, '2030-03-21', { estatus_sat: 'cancelado' });        // factura cancelada en el SAT
    await pagada(14, 15080, '2030-04-05', [['2030-04-08', 15080]]);              // con una PUE gemela: varios
    await cfdi(U(114), 15080, '2030-04-06', { metodo_pago: 'PUE', forma_pago: '03' });
    await cfdi(U(15), 16240, '2030-04-07', { emisor_rfc: SIN_KEPLER });          // RFC que Kepler no conoce
    await cfdi(U(16), 17400, '2030-04-08', { moneda: 'USD' });                   // otra moneda
    await pagada(17, 19720, '2030-04-24', [['2030-04-25', 9860], ['2030-05-25', 9860]]); // dos pagos: manda el primero
    await pagada(21, 24360, '2030-05-28', [['2030-06-01', 24360]]);              // pagada en junio: en plazo hasta el 5-jul
    await pagada(22, 23200, '2030-04-10');                                       // saldada SÓLO con una nota de crédito
    await pago('00', 'F22', 'NC22', 23200, '2030-04-15', 55);
    // Otro tenant: su factura no aparece y su REP no le da complemento a la nuestra.
    await cfdi(U(18), 18560, '2030-03-22', { tenant_id: OTRO });
    await repSat(U(1), U(101), '2030-04-30', 'vigente', OTRO);
    // Para el escaneo: una recibida y una emitida PPD viejas sin ningún REP (la regla vieja las marcaba a las dos).
    await cfdi(U(19), 20880, '2026-01-15', { emisor_rfc: SIN_KEPLER });
    await cfdi(U(20), 22040, '2026-01-16', { rol: 'emitidas', emisor_rfc: 'MDU010101AA1', receptor_rfc: RFC });
    // El IVA de cada forma de `impuestos` (en 2028: fuera del rango y de la ventana del escaneo).
    const traslado = (impuesto: string, importe: string) => ({ '@_Impuesto': impuesto, '@_TipoFactor': 'Tasa', '@_Importe': importe });
    await cfdi(U(30), 1240, '2028-03-01', { emisor_rfc: SIN_KEPLER, impuestos: JSON.stringify({ Traslados: { Traslado: [traslado('002', '160.00'), traslado('003', '80.00')] } }) });
    await cfdi(U(31), 500, '2028-03-02', { emisor_rfc: SIN_KEPLER, impuestos: JSON.stringify({ Traslados: { Traslado: traslado('002', '0.00') } }) });
    await cfdi(U(32), 700, '2028-03-03', { emisor_rfc: SIN_KEPLER, impuestos: JSON.stringify({ iva_trasladado: 0, ieps_trasladado: 56 }) });
    await cfdi(U(33), 900, '2028-03-04', { emisor_rfc: SIN_KEPLER, impuestos: JSON.stringify({}) });

    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ pagada sin complemento después del día 5 del mes siguiente: vencida, con su documento y lo pagado', async () => {
    expect(await de('2030-06-10', 1)).toMatchObject({
      estado: 'vencido', fuente: null, vence: '2030-05-05', dias_de_atraso: 36, liga: 'ligada',
      sucursal: '00', acreedor: PROV, documento: 'X-A-20-1 F1', pagado: 1160, primer_pago: '2030-04-20', serie_folio: 'CP0001',
    });
  });

  it('⭐ el día 5 todavía está en plazo; el 6, vencida', async () => {
    expect(await de('2030-06-05', 3)).toMatchObject({ estado: 'en_plazo', vence: '2030-06-05', dias_de_atraso: null });
    expect(await de('2030-06-06', 3)).toMatchObject({ estado: 'vencido', dias_de_atraso: 1 });
  });

  it('⭐ un pago de diciembre vence el 5 de enero del año siguiente', async () => {
    expect(await de('2030-01-05', 4)).toMatchObject({ estado: 'en_plazo', vence: '2030-01-05' });
    expect(await de('2030-01-06', 4)).toMatchObject({ estado: 'vencido', dias_de_atraso: 1 });
  });

  it('⭐ con dos pagos manda el primero (control: con el segundo seguiría en plazo)', async () => {
    expect(await de('2030-05-10', 17)).toMatchObject({ estado: 'vencido', vence: '2030-05-05', dias_de_atraso: 5, pagado: 19720, primer_pago: '2030-04-25', ultimo_pago: '2030-05-25' });
  });

  it('⛔ sin pagar no se pide, y el pago cancelado no cuenta como pago', async () => {
    expect(await de('2030-06-10', 5)).toMatchObject({ estado: 'sin_pagar', pagado: 0, vence: null });
    expect(await de('2030-06-10', 6)).toMatchObject({ estado: 'sin_pagar', pagado: 0 });
    // Una nota de crédito (55) baja la deuda pero no es un pago: no pide complemento.
    expect(await de('2030-06-10', 22)).toMatchObject({ estado: 'sin_pagar', pagado: 0 });
  });

  it('⭐ D2: el complemento de la descarga del SAT o de ContPAQi cuenta, y se dice de cuál', async () => {
    expect(await de('2030-06-10', 7)).toMatchObject({ estado: 'con_complemento', fuente: 'sat', liga: null, pagado: null });
    expect(await de('2030-06-10', 8)).toMatchObject({ estado: 'con_complemento', fuente: 'contpaqi' });
    expect(await de('2030-06-10', 10)).toMatchObject({ estado: 'con_complemento', fuente: 'ambas' });
  });

  it('⛔ un complemento cancelado no cuenta, de ninguna de las dos fuentes', async () => {
    expect(await de('2030-06-10', 11)).toMatchObject({ estado: 'vencido', fuente: null });
    expect(await de('2030-06-10', 9)).toMatchObject({ estado: 'vencido', fuente: null });
  });

  it('⛔ la nota E y la factura cancelada no son PPD por complementar; la de otra moneda se dice aparte', async () => {
    const r = await leer('2030-06-10');
    const uuids = new Set(r.facturas.map((f) => f.uuid));
    for (const n of [12, 13, 16, 18]) expect(uuids.has(U(n))).toBe(false);
    expect(r.otra_moneda).toBe(1);
  });

  it('⭐ D6: sin liga a Kepler va aparte y no se pide (una PUE gemela le quita la liga; un RFC que Kepler no conoce)', async () => {
    expect(await de('2030-06-10', 14)).toMatchObject({ estado: 'sin_liga', liga: 'varios', documento: null, pagado: null });
    expect(await de('2030-06-10', 15)).toMatchObject({ estado: 'sin_liga', liga: 'sin_rfc' });
  });

  it('⛔ ley 8: el REP de otro tenant no le da complemento a la nuestra, y su factura no aparece', async () => {
    expect((await de('2030-06-10', 1))?.estado).toBe('vencido');
    expect((await leer('2030-06-10')).facturas.some((f) => f.uuid === U(18))).toBe(false);
  });

  it('⭐ por proveedor y el resumen: siete vencidas de una clave en dos sucursales; las fuentes dicen hasta dónde saben', async () => {
    const r = await leer('2030-06-10');
    const p = r.proveedores.find((x) => x.emisor_rfc === RFC);
    // 1,160 + 638 (en parte) + 2,320 + 3,480 + 8,120 + 10,440 + 19,720
    expect(p).toMatchObject({ acreedores: [PROV], sucursales: ['00', '07'], vencidas: 7, pagado_vencido: 45878, en_plazo: 1, pagado_en_plazo: 24360 });
    expect(r.resumen.por_estado).toMatchObject({
      vencido: { facturas: 7 }, en_plazo: { facturas: 1 }, sin_pagar: { facturas: 3 }, sin_liga: { facturas: 2 }, con_complemento: { facturas: 3 },
    });
    expect(r.fuentes).toEqual({ sat_hasta: '2030-03-27', contpaqi_hasta: '2030-06-01' });
  });

  it('⛔ la copia de un pago en la base de otra sucursal no se cuenta dos veces', async () => {
    const sp = await trx.transaction();
    try {
      await sp.raw('RESET ROLE');
      // El mismo pago de F1 (c1 = '00') replicado en la base de la 07: es de la 00, no de la 07.
      await sp('kepler_ods.kdxf').insert({
        sucursal: '07', c1: '00', c2: PROV, c3: '2030-04-20 00:00:00', c4: 26, c5: 1, c6: 'P1-0', c7: 20, c8: 1, c9: 'F1', c10: 1160, c11: 1160,
      });
      await sp.raw('SET LOCAL ROLE app_runtime');
      const f = (await leerComplementos(sp, M, RANGO, '2030-06-10')).facturas.find((x) => x.uuid === U(1));
      expect(f).toMatchObject({ sucursal: '00', pagado: 1160, primer_pago: '2030-04-20' });
    } finally {
      await sp.rollback().catch(() => undefined);
    }
  });

  it('⭐ hasta dónde sabe el SAT: el día de México del REP más nuevo de la descarga masiva; otra fuente no cuenta; sin ninguno, null', async () => {
    const sp = await trx.transaction();
    try {
      await sp.raw('RESET ROLE');
      const rep = (uuid: string, fecha: string | null, source: string) => sp('fiscal.cfdis').insert({
        tenant_id: M, uuid, rol: 'recibidas', tipo_comprobante: 'P', source, estatus_sat: 'vigente', emisor_rfc: RFC, total: 0, fecha, moneda: 'XXX',
      });
      await rep(U(40), '2030-03-31 23:30:00-06', 'descarga_masiva');  // ya es 1-abr en UTC: cuenta el día de México
      await rep(U(41), '2030-05-20 12:00:00-06', 'contpaqi_add');     // más nuevo, pero no es la descarga del SAT
      await rep(U(42), null, 'descarga_masiva');                     // sin fecha: max() la ignora; el orden DESC la pondría primero
      await sp.raw('SET LOCAL ROLE app_runtime');
      expect((await leerComplementos(sp, M, RANGO, '2030-06-10')).fuentes.sat_hasta).toBe('2030-03-31');
    } finally {
      await sp.rollback().catch(() => undefined);
    }
    // Control: al revertir vuelve el de antes; y un tenant sin ningún REP no inventa fecha.
    expect((await leer('2030-06-10')).fuentes.sat_hasta).toBe('2030-03-27');
    expect((await leerComplementos(trx, '00000000-0000-0000-0000-0000000000ee', RANGO, '2030-06-10')).fuentes.sat_hasta).toBeNull();
  });

  it('el filtro por RFC deja sólo ese proveedor', async () => {
    const r = await leerComplementos(trx, M, { ...RANGO, emisor_rfc: SIN_KEPLER.toLowerCase() }, '2030-06-10');
    expect(r.facturas.map((f) => f.uuid)).toEqual([U(15)]);
  });

  it('⭐ el IVA sale del CFDI con la lectura de Finanzas: el resumen de ContPAQi o los traslados 002 de la descarga masiva', async () => {
    const r = await leerComplementos(trx, M, { desde: '2028-01-01', hasta: '2028-12-31' }, '2030-06-10');
    const iva = Object.fromEntries(r.facturas.map((f) => [f.uuid, f.iva]));
    expect(iva[U(30)]).toBe(160);   // sólo el 002: el IEPS (003) no es IVA
    expect(iva[U(31)]).toBe(0);     // tasa 0 en el nodo crudo: cero medido
    expect(iva[U(32)]).toBe(0);     // tasa 0 en el resumen de ContPAQi: cero medido
    expect(iva[U(33)]).toBeNull();  // sin impuestos: sin dato, nunca 0
  });

  describe('[CPAG.3] el escaneo de Maat usa la misma regla', () => {
    let empujados: FinanceFindingInput[] = [];
    beforeAll(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-06-10T18:00:00Z'));
      const tk = { run: (a: unknown, b?: unknown) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => unknown)(trx) : (b as (t: Knex.Transaction) => unknown)(trx)) };
      const sink = { pushFindings: async (_t: string, f: FinanceFindingInput[]) => { empujados = f; return { inserted: f.length, skipped: 0 }; } };
      type Deps = ConstructorParameters<typeof ConciliacionService>;
      const svc = new ConciliacionService(...([tk, { requireTenantId: () => M }, sink] as unknown as Deps));
      await svc.scanForTenant(M);
    }, 120_000);
    afterAll(() => { vi.useRealTimers(); });

    const del = (n: number) => empujados.filter((f) => (f.entity as { uuid?: string }).uuid === U(n));

    it('⭐ sólo las recibidas pagadas y vencidas, con la misma llave de antes (no se duplican en Maat)', () => {
      for (const n of [1, 2, 3, 4, 9, 11, 17]) expect(del(n).map((f) => f.dedup_key)).toEqual([`ppd_sin_rep|${U(n)}`]);
      expect(del(1)[0]).toMatchObject({ rule_key: 'ppd_sin_rep', severity: 'warn', importe: 1160 });
      expect(del(2)[0].importe).toBe(638);
    });
    it('⛔ ni en plazo, ni sin pagar, ni sin liga, ni con complemento', () => {
      for (const n of [5, 6, 7, 8, 10, 14, 15, 21, 22]) expect(del(n)).toEqual([]);
    });
    it('⛔ la recibida vieja sin REP ya no sale por la regla de 40 días; la emitida sí, como antes (D8)', () => {
      expect(del(19)).toEqual([]);
      expect(del(20).map((f) => f.rule_key)).toEqual(['ppd_sin_rep']);
    });
  });

  describe('[CPAG.3] si la lectura de las recibidas falla, el escaneo no se cae', () => {
    let empujados: FinanceFindingInput[] = [];
    let error: unknown = null;
    beforeAll(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2030-06-10T18:00:00Z'));
      // En un savepoint: sin la vista del RFC la lectura truena (y aborta el savepoint); al revertirlo todo vuelve.
      const sp = await trx.transaction();
      try {
        await sp.raw('RESET ROLE');
        await sp.raw('ALTER VIEW analytics.v_supplier_rfc RENAME TO v_supplier_rfc__sin_ella_cpag3');
        await sp.raw('SET LOCAL ROLE app_runtime');
        const tk = { run: (a: unknown, b?: unknown) => (typeof a === 'function' ? (a as (t: Knex.Transaction) => unknown)(sp) : (b as (t: Knex.Transaction) => unknown)(sp)) };
        const sink = { pushFindings: async (_t: string, f: FinanceFindingInput[]) => { empujados = f; return { inserted: f.length, skipped: 0 }; } };
        type Deps = ConstructorParameters<typeof ConciliacionService>;
        const svc = new ConciliacionService(...([tk, { requireTenantId: () => M }, sink] as unknown as Deps));
        await svc.scanForTenant(M);
      } catch (e) {
        error = e;
      } finally {
        await sp.rollback().catch(() => undefined);
      }
    }, 120_000);
    afterAll(() => { vi.useRealTimers(); });

    it('⭐ la emitida se empuja igual y ninguna recibida sale por la regla vieja', () => {
      expect(error).toBeNull();
      expect(empujados.filter((f) => (f.entity as { uuid?: string }).uuid === U(20)).map((f) => f.rule_key)).toEqual(['ppd_sin_rep']);
      expect(empujados.some((f) => f.rule_key === 'ppd_sin_rep' && (f.entity as { rol?: string }).rol === 'recibidas')).toBe(false);
    });
    it('control: al revertir el savepoint la vista vuelve y la lectura responde', async () => {
      expect((await de('2030-06-10', 1))?.estado).toBe('vencido');
    });
  });
});
