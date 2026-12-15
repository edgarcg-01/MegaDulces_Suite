/**
 * `[CPAG.3]` **Maat marca las mismas recibidas vencidas que ve Contabilidad**, contra Postgres real: el escaneo REAL
 * (`ConciliacionService.scanForTenant`) con la lectura REAL de `[PGP.259]` (`RepPorReclamarService`), sobre
 * `fiscal.cfdis`, `fiscal.cfdi_payment_links` y `kepler_ods.kdxf/kdm1`, como `app_runtime` (ley 8) y en una transacción
 * revertida. Cada caso con su control.
 *
 * ⛔ Sólo corre con `TP_IT_DB` LOCAL que no sea prod. `fiscal.rep_claims` sale de su migración real (que corre aquí sus
 * pruebas negativas y las deshace). Las vistas que nacen de datos reales del ERP y de ContPAQi
 * (`analytics.mv_supplier_invoice_application`, `analytics.v_rep_de_factura`, `contpaqi_ods.add_pagos_doc_rel`) se
 * apartan si existen y se ponen unas de prueba con las columnas que lee la lista. RFC, claves, folios e importes
 * SINTÉTICOS, con fechas de 2030 para no cruzarse con datos de la base.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import knexFactory, { type Knex } from 'knex';
import type { FinanceFindingInput } from '@megadulces/contracts';
import { ConciliacionService } from './conciliacion.service';
import { RepPorReclamarService } from './rep-por-reclamar.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000ff';
const PROV = 'RPIT01';
const RFC = 'RPI010101AA1';
const MIGRACION = path.resolve(__dirname, '../../../../../database/migrations-newdb/20261214154134_pgp259_reclamos_de_rep.js');

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[CPAG.3] NO MEDIDO: sin TP_IT_DB la prueba del escaneo de Maat no corre.');
else if (!local) console.log('[CPAG.3] NO MEDIDO: TP_IT_DB no es una base local; me niego a escribir ahí.');

const U = (n: number) => `C0A70000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const HOY = new Date('2030-06-10T18:00:00Z'); // 2030-06-10 en México

type Tk = { run: (a: unknown, b?: unknown) => unknown };
const tkSobre = (t: Knex.Transaction): Tk => ({
  run: (a, b) => (typeof a === 'function' ? (a as (x: Knex.Transaction) => unknown)(t) : (b as (x: Knex.Transaction) => unknown)(t)),
});
const escanear = async (t: Knex.Transaction): Promise<FinanceFindingInput[]> => {
  let empujados: FinanceFindingInput[] = [];
  const tk = tkSobre(t);
  const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M }) };
  const sink = { pushFindings: async (_t: string, f: FinanceFindingInput[]) => { empujados = f; return { inserted: f.length, skipped: 0 }; } };
  const rep = new RepPorReclamarService(...([tk, ctx] as unknown as ConstructorParameters<typeof RepPorReclamarService>));
  const svc = new ConciliacionService(...([tk, ctx, rep, sink] as unknown as ConstructorParameters<typeof ConciliacionService>));
  await svc.scanForTenant(M);
  return empujados;
};

suite('[CPAG.3] Maat y «REP por reclamar» con la misma regla, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let empujados: FinanceFindingInput[] = [];

  const cfdi = (uuid: string, total: number, fecha: string, o: Record<string, unknown> = {}) => trx('fiscal.cfdis').insert({
    tenant_id: M, uuid, rol: 'recibidas', tipo_comprobante: 'I', source: 'descarga_masiva', estatus_sat: 'vigente',
    emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR RPIT', serie: 'RP', folio: uuid.slice(-4), total, fecha: `${fecha} 12:00:00-06`,
    metodo_pago: 'PPD', forma_pago: '99', moneda: 'MXN', impuestos: JSON.stringify({ iva_trasladado: Math.round(total / 1.16 * 16) / 100 }), ...o,
  });
  const ligas: string[] = [];
  /** Una PPD recibida ligada a su entrada de Kepler (`X-A-20`, folio `F<n>`) y los pagos que Kepler le aplicó. */
  const ligada = async (n: number, total: number, fecha: string, pagos: string[] = []) => {
    await cfdi(U(n), total, fecha);
    ligas.push(`('${U(n)}', '00', '00', '${PROV}', 1, 'F${n}')`);
    for (let i = 0; i < pagos.length; i++) {
      await trx('kepler_ods.kdxf').insert({
        sucursal: '00', c1: '00', c2: PROV, c3: `${pagos[i]} 00:00:00`, c4: 26, c5: 1, c6: `P${n}-${i}`, c7: 20, c8: 1, c9: `F${n}`, c10: total, c11: total,
      });
    }
  };
  const repSat = async (factura: string, rep: string, imp = 1) => {
    await trx('fiscal.cfdis').insert({
      tenant_id: M, uuid: rep, rol: 'recibidas', tipo_comprobante: 'P', source: 'descarga_masiva', estatus_sat: 'vigente',
      emisor_rfc: RFC, total: 0, fecha: '2030-05-01 12:00:00-06', moneda: 'XXX',
    });
    await trx('fiscal.cfdi_payment_links').insert({ tenant_id: M, rep_uuid: rep, docto_uuid: factura, num_parcialidad: 1, imp_pagado: imp });
  };
  const apartar = async (objeto: string) => {
    const [esquema, nombre] = objeto.split('.');
    const { rows: [r] } = await trx.raw(`SELECT c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relname = ?`, [esquema, nombre]);
    if (!r) return;
    const real = r.relkind === 'm' ? 'MATERIALIZED VIEW' : r.relkind === 'v' ? 'VIEW' : 'TABLE';
    await trx.raw(`ALTER ${real} ${objeto} RENAME TO ${nombre}__aparte_cpag3`);
  };
  const del = (n: number) => empujados.filter((f) => (f.entity as { uuid?: string }).uuid === U(n));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // La tabla de reclamos, con su migración real (corre sus negativas en un savepoint y las deshace).
    if (!(await trx.raw(`SELECT to_regclass('fiscal.rep_claims') AS r`)).rows[0].r) {
      await createRequire(__filename)(MIGRACION).up(trx);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    }

    await cfdi(U(1), 1160, '2030-03-10'); ligas.push(`('${U(1)}', '00', '00', '${PROV}', 1, 'F1')`);
    await trx('kepler_ods.kdxf').insert({ sucursal: '00', c1: '00', c2: PROV, c3: '2030-04-20 00:00:00', c4: 26, c5: 1, c6: 'P1-0', c7: 20, c8: 1, c9: 'F1', c10: 1160, c11: 1160 }); // vence 5-may
    await ligada(2, 2320, '2030-05-01', ['2030-06-01']);    // pagada en junio: en plazo hasta el 5-jul
    await ligada(3, 3480, '2030-04-01');                    // ligada y sin pagar: no debe REP
    await cfdi(U(4), 4640, '2030-04-02');                   // sin liga a Kepler: no se sabe si se pagó
    await ligada(5, 5800, '2030-03-11', ['2030-03-20']);    // con REP de la descarga del SAT
    await repSat(U(5), U(105));
    await ligada(6, 6960, '2030-03-12', ['2030-03-21']);    // con REP de ContPAQi (abajo, en la vista)
    await ligada(7, 8120, '2030-03-13', ['2030-03-22']);    // su único pago se cancela
    await trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: 'P7-0', c10: PROV, c43: 'C' });
    await ligada(8, 9280, '2030-03-14', ['2030-03-23']);    // pagada, pero el SAT la tiene cancelada
    await trx('fiscal.cfdis').where({ tenant_id: M, uuid: U(8) }).update({ estatus_sat: 'cancelado' });
    await ligada(12, 13920, '2030-02-14', ['2030-02-20']);  // pagada en febrero: vence 5-mar
    // Las dos que la regla vieja de 40 días marcaba: una recibida y una emitida PPD viejas, sin ningún REP.
    await cfdi(U(9), 10440, '2026-01-15');
    await cfdi(U(10), 11600, '2026-01-16', { rol: 'emitidas', emisor_rfc: 'MDU010101AA1', receptor_rfc: RFC });
    // Una recibida con REP parcial: sigue por «saldo insoluto», como antes (D9).
    await cfdi(U(11), 12760, '2026-01-17');
    await repSat(U(11), U(111), 100);
    // Otro tenant: su factura pagada y vencida no aparece.
    await trx('fiscal.cfdis').insert({
      tenant_id: OTRO, uuid: U(13), rol: 'recibidas', tipo_comprobante: 'I', source: 'descarga_masiva', estatus_sat: 'vigente',
      emisor_rfc: RFC, total: 15080, fecha: '2030-03-15 12:00:00-06', metodo_pago: 'PPD', forma_pago: '99', moneda: 'MXN',
    });
    ligas.push(`('${U(13)}', '00', '00', '${PROV}', 1, 'F13')`);
    await trx('kepler_ods.kdxf').insert({ sucursal: '00', c1: '00', c2: PROV, c3: '2030-03-25 00:00:00', c4: 26, c5: 1, c6: 'P13-0', c7: 20, c8: 1, c9: 'F13', c10: 15080, c11: 15080 });

    await apartar('analytics.mv_supplier_invoice_application');
    await trx.raw(`CREATE VIEW analytics.mv_supplier_invoice_application AS SELECT * FROM (VALUES ${ligas.join(', ')})
      v(cfdi_uuid, sucursal, almacen, proveedor_code, subtipo, folio)`);
    await apartar('analytics.v_rep_de_factura');
    await trx.raw(`CREATE VIEW analytics.v_rep_de_factura AS SELECT * FROM (VALUES
      ('${U(6)}'::text, NULL::timestamp, '${RFC}'::text, '2030-03-30 10:00:00'::timestamp)) v(factura_uuid, cancelado_en, emisor_rfc, rep_timbrado)`);
    await trx.raw('CREATE SCHEMA IF NOT EXISTS contpaqi_ods');
    await apartar('contpaqi_ods.add_pagos_doc_rel');
    await trx.raw('CREATE TABLE contpaqi_ods.add_pagos_doc_rel (iddocumento text, _synced_at timestamptz)');
    await trx.raw(`INSERT INTO contpaqi_ods.add_pagos_doc_rel VALUES ('x', '2030-06-09 10:00:00-06')`);
    await trx.raw('GRANT USAGE ON SCHEMA contpaqi_ods TO app_runtime');
    await trx.raw('GRANT SELECT ON analytics.mv_supplier_invoice_application, analytics.v_rep_de_factura, contpaqi_ods.add_pagos_doc_rel TO app_runtime');

    await trx.raw('SET LOCAL ROLE app_runtime');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(HOY);
    empujados = await escanear(trx);
  }, 120_000);

  afterAll(async () => {
    vi.useRealTimers();
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('⭐ la recibida pagada y vencida sale con la misma llave de antes (no se duplica en Maat)', () => {
    expect(del(1).map((f) => f.dedup_key)).toEqual([`ppd_sin_rep|${U(1)}`]);
    expect(del(1)[0]).toMatchObject({
      rule_key: 'ppd_sin_rep', severity: 'warn', importe: 1160, periodo: '2030-03',
      entity: { uuid: U(1), emisor_rfc: RFC, rol: 'recibidas', documentos: '00-1-F1' },
      evidencia: { regla: 'PGP.259', primer_pago: '2030-04-20', limite_rep: '2030-05-05' },
    });
    expect(del(12).map((f) => f.dedup_key)).toEqual([`ppd_sin_rep|${U(12)}`]);
  });

  it('⛔ ni en plazo, ni sin pagar, ni sin liga, ni con REP de alguna fuente, ni con el pago cancelado, ni cancelada en el SAT', () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8]) expect(del(n)).toEqual([]);
  });

  it('⛔ la recibida vieja sin REP ya no sale por la regla de 40 días; la emitida sí, como antes (D8)', () => {
    expect(del(9)).toEqual([]);
    expect(del(10).map((f) => f.rule_key)).toEqual(['ppd_sin_rep']);
  });

  it('el REP parcial de una recibida sigue como saldo insoluto (D9)', () => {
    expect(del(11).map((f) => f.rule_key)).toEqual(['ppd_saldo_insoluto']);
  });

  it('⛔ la de otro tenant no aparece', () => {
    expect(del(13)).toEqual([]);
  });

  it('⭐ Maat marca exactamente las vencidas que ve la pantalla «REP por reclamar»', async () => {
    const rep = new RepPorReclamarService(...([tkSobre(trx), { get: () => ({ tenantId: M }) }] as unknown as ConstructorParameters<typeof RepPorReclamarService>));
    const pantalla = (await rep.lista()).proveedores.flatMap((p) => p.facturas.map((f) => f.uuid)).sort();
    const maat = empujados.filter((f) => f.rule_key === 'ppd_sin_rep' && (f.entity as { rol?: string }).rol === 'recibidas')
      .map((f) => (f.entity as { uuid: string }).uuid).sort();
    expect(pantalla).toEqual([U(1), U(12)]);
    expect(maat).toEqual(pantalla);
  });

  describe('si la lista de las recibidas falla, el escaneo no se cae', () => {
    let tras: FinanceFindingInput[] = [];
    let error: unknown = null;
    beforeAll(async () => {
      // En un savepoint: sin la vista de los REP de ContPAQi la lista se niega a medir; al revertirlo todo vuelve.
      const sp = await trx.transaction();
      try {
        await sp.raw('RESET ROLE');
        await sp.raw('ALTER VIEW analytics.v_rep_de_factura RENAME TO v_rep_de_factura__sin_ella_cpag3');
        await sp.raw('SET LOCAL ROLE app_runtime');
        tras = await escanear(sp);
      } catch (e) {
        error = e;
      } finally {
        await sp.rollback().catch(() => undefined);
      }
    }, 120_000);

    it('⭐ la emitida se empuja igual y ninguna recibida sale por la regla vieja', () => {
      expect(error).toBeNull();
      expect(tras.filter((f) => (f.entity as { uuid?: string }).uuid === U(10)).map((f) => f.rule_key)).toEqual(['ppd_sin_rep']);
      expect(tras.some((f) => f.rule_key === 'ppd_sin_rep' && (f.entity as { rol?: string }).rol === 'recibidas')).toBe(false);
    });
    it('control: al revertir el savepoint la vista vuelve y la recibida vencida sale otra vez', async () => {
      expect((await escanear(trx)).some((f) => (f.entity as { uuid?: string }).uuid === U(1))).toBe(true);
    });
  });
});
