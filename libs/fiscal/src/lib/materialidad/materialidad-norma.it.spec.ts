/**
 * `[PGP.227]` Lo que la norma fiscal del CFDI le pide a la evidencia de materialidad, contra Postgres real como
 * `app_runtime`, en una transacción revertida: `confirm` y `confirmarPropuestas` REALES. La factura cancelada ante el
 * SAT o emitida por nosotros no prueba la operación; una S01 sí puede (la materialidad no es la deducción: eso lo
 * frena el expediente, el libro de compras y la póliza). RFC, folios e importes SINTÉTICOS.
 *
 * ⛔ Sólo corre con `TP_IT_DB` LOCAL que no sea prod. ⚠️ El CI corre las `it.spec` de `libs/finance` y `libs/commercial`,
 * no las de `libs/fiscal`: esta se corre a mano (deuda con nombre en el anexo NF §10).
 */
import knexFactory, { type Knex } from 'knex';
import { MaterialidadAssignmentsService } from './materialidad-assignments.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const T = '00000000-0000-0000-0000-00000000d01c';
const RFC = 'NFM900115AB1';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PGP.227] NO MEDIDO: sin TP_IT_DB la prueba de la norma en Materialidad no corre.');

suite('[PGP.227] la norma fiscal en la evidencia de materialidad (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const id: Record<string, string> = {};
  const svc = () => {
    type Deps = ConstructorParameters<typeof MaterialidadAssignmentsService>;
    const tk = { run: (fn: (t: Knex.Transaction) => Promise<unknown>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => T, get: () => ({ userId: null, username: 'prueba' }) };
    return new MaterialidadAssignmentsService(...([tk, tenantCtx] as unknown as Deps));
  };
  const rechazo = async (p: Promise<unknown>) => {
    try { await p; return { code: 200, msg: '' }; } catch (e) {
      const x = e as { getStatus?: () => number; message: string };
      return { code: typeof x.getStatus === 'function' ? x.getStatus() : 500, msg: String(x.message) };
    }
  };
  const ligas = async (folio: string) => (await trx('fiscal.cfdi_assignments').where({ doc_folio: folio }).select('status')).map((r) => r.status as string);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    const cfdi = async (k: string, uuid: string, c: Record<string, unknown>) => {
      id[k] = (await trx('fiscal.cfdis').insert({
        tenant_id: T, uuid, serie: 'NFM', folio: uuid.slice(-3), fecha: '2026-11-19', emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR NFM',
        total: 500, subtotal: 500, rol: 'recibidas', tipo_comprobante: 'I', estatus_sat: 'vigente', receptor_uso_cfdi: 'G01', receptor_regimen: '612', ...c,
      }).returning('id'))[0].id as string;
    };
    await cfdi('vigente', '0C227BBB-0000-4000-8000-000000000001', {});
    await cfdi('cancelada', '0C227BBB-0000-4000-8000-000000000002', { estatus_sat: 'cancelado' });
    await cfdi('emitida', '0C227BBB-0000-4000-8000-000000000003', { rol: 'emitidas' });
    await cfdi('s01', '0C227BBB-0000-4000-8000-000000000004', { receptor_uso_cfdi: 'S01' });
    await cfdi('propuestaOk', '0C227BBB-0000-4000-8000-000000000005', {});
    await cfdi('propuestaCanc', '0C227BBB-0000-4000-8000-000000000006', {});
    // Dos propuestas de la máquina (`auto`) hechas cuando las dos facturas estaban vigentes; después el SAT canceló una.
    const propuesta = async (k: string, folio: string) => {
      id[`p_${k}`] = (await trx('fiscal.cfdi_assignments').insert({
        tenant_id: T, cfdi_id: id[k], cfdi_uuid: '-', rfc: RFC, sucursal: '00', doc_tipo: 'XA2001', doc_folio: folio, status: 'auto', match_source: 'auto_mat5',
      }).returning('id'))[0].id as string;
    };
    await propuesta('propuestaOk', '0022795');
    await propuesta('propuestaCanc', '0022796');
    await trx('fiscal.cfdis').where({ id: id['propuestaCanc'] }).update({ estatus_sat: 'cancelado' });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const confirmar = (k: string, folio: string) => svc().confirm({ cfdi_id: id[k], sucursal: '00', doc_tipo: 'XA2001', doc_folio: folio });

  it('CONTROL: una factura recibida vigente se confirma como evidencia', async () => {
    expect((await rechazo(confirmar('vigente', '0022791'))).code).toBe(200);
    expect(await ligas('0022791')).toEqual(['confirmed']);
  });

  it('⭐ una CANCELADA ante el SAT no prueba la operación: 400 con el motivo y nada escrito', async () => {
    const r = await rechazo(confirmar('cancelada', '0022792'));
    expect(r.code).toBe(400);
    expect(r.msg).toContain('no prueba la operación');
    expect(r.msg).toContain('cancelada');
    expect(await ligas('0022792')).toEqual([]);
  });

  it('una EMITIDA por nosotros tampoco', async () => {
    const r = await rechazo(confirmar('emitida', '0022793'));
    expect(r.code).toBe(400);
    expect(r.msg).toContain('emitida por nosotros');
  });

  it('una S01 SÍ prueba que la operación ocurrió (la deducción la frenan el expediente, el libro y la póliza)', async () => {
    expect((await rechazo(confirmar('s01', '0022794'))).code).toBe(200);
  });

  it('⭐ en lote, la propuesta cuya factura se canceló después se queda propuesta y se dice cuál y por qué', async () => {
    const r = await svc().confirmarPropuestas([id['p_propuestaOk'], id['p_propuestaCanc']]) as {
      confirmadas: number; pedidas: number; detenidas: { id: string; uuid: string; motivo: string }[];
    };
    expect(r.confirmadas).toBe(1);
    expect(r.pedidas).toBe(2);
    expect(r.detenidas).toHaveLength(1);
    expect(r.detenidas[0].id).toBe(id['p_propuestaCanc']);
    expect(r.detenidas[0].motivo).toContain('cancelada');
    expect(await ligas('0022795')).toEqual(['confirmed']);
    expect(await ligas('0022796')).toEqual(['auto']);
  });
});
