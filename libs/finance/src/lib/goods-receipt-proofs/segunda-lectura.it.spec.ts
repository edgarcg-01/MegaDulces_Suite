/**
 * `[RE.95]` Prueba de INTEGRACIÓN de la segunda lectura: la pasada REAL del servicio (`run`) contra Postgres real,
 * como `app_runtime` (RLS forzado en `finance.goods_receipt_proofs`), dentro de una transacción que se revierte. El
 * bucket y el modelo son dobles: lo que esta prueba mide es la PLOMERÍA que un doble de base no ve — el filtro de
 * candidatas (`sqlEvidenciaCuadra`, `status`, `ocr_raw -> 'segunda_lectura'`), el UPDATE (jsonb, `numeric`, `date`,
 * el CHECK de `discrepancy_kind`), la guarda contra pisar una segunda lectura, el conteo del tope del día (cast a
 * `timestamptz` en hora de México) y el latido en `analytics.cron_runs`. Importes SINTÉTICOS (el repo es público).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';
import { runWithTenant } from '@megadulces/platform-core';
import { SegundaLecturaFacturasService } from './segunda-lectura.service';
import { leerConfigSegundaLectura } from './segunda-lectura';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const T = '00000000-0000-0000-0000-00000000d01c';
const KEPLER = 100000.5;
const PRIMERA = 839700.25;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[RE.95] NO MEDIDO: sin TP_IT_DB la prueba de la segunda lectura contra Postgres no corre.');

/** La respuesta del modelo con la forma de structured outputs; `total` impreso. */
const respuesta = (total: string) => ({
  model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 9000, output_tokens: 700 },
  content: [{ type: 'text', text: JSON.stringify({
    legible: 'si', origen_del_total: 'factura', total, renglon_del_total: `TOTAL ${total}`, subtotal: '', iva: '',
    uuid: 'CE15A2DD-0000-4000-8000-00000000A095', serie: 'AA', folio: '4200095', rfc_emisor: 'PRB930120AB1',
    nombre_emisor: 'PROVEEDOR DE PRUEBA SA DE CV', fecha: '23/11/2026',
  }) }],
});

suite('[RE.95] la segunda lectura contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const llamadas: string[] = [];
  let total = '$100,000.50';
  const svc = () => new SegundaLecturaFacturasService(
    trx as unknown as Knex,
    { run: (tenant: string, cb: (t: Knex.Transaction) => Promise<unknown>) => runWithTenant(trx as unknown as Knex, tenant, cb) } as never,
    { getDataUri: async (key: string) => { llamadas.push(`bajar ${key}`); return 'data:application/pdf;base64,JVBERi0xLjQK'; } } as never,
    { hasApiKey: true, messages: async () => { llamadas.push('modelo'); return respuesta(total); } } as never,
  );
  const fila = (folio: string) => trx('finance.goods_receipt_proofs').where({ folio }).first(
    'status', 'ocr_raw', 'monto_match', 'discrepancy_kind', 'ocr_folio', 'ocr_rfc', 'prov_rfc_match',
    trx.raw('ocr_monto::float8 AS ocr_monto'), trx.raw(`to_char(ocr_fecha, 'YYYY-MM-DD') AS ocr_fecha`));
  const prueba = (folio: string, over: Record<string, unknown> = {}) => ({
    tenant_id: T, sucursal: '00', folio, status: 'recibido', ocr_status: 'ok', receipt_monto: KEPLER, ocr_monto: PRIMERA,
    monto_match: false, proveedor_nombre: 'PROVEEDOR DE PRUEBA SA DE CV', proveedor_rfc: 'XAXX010101000',
    files: JSON.stringify([{ role: 'factura', public_id: `docs/re95/${folio}.pdf`, name: `${folio}.pdf`, kind: 'pdf' }]),
    ocr_raw: JSON.stringify({ total: PRIMERA, uuid: '3C123456-7890-ABCD-EF01-234567890ABC', folio: 'NON 2026', lines: [{ descripcion: 'X' }] }),
    ...over,
  });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
    // Cualquier evidencia que ya hubiera en la base deja de ser candidata: la prueba sólo mira las suyas.
    await trx.raw(`UPDATE finance.goods_receipt_proofs SET status = 'validado' WHERE status = 'recibido'`);
    await trx('finance.goods_receipt_proofs').insert([
      prueba('RE95-A'),                                                     // no cuadra: candidata
      prueba('RE95-B', { ocr_monto: KEPLER, monto_match: true }),          // ya cuadra: no
      prueba('RE95-C', { status: 'validado' }),                            // ya la decidió una persona: no
      prueba('RE95-D', { ocr_raw: JSON.stringify({ total: PRIMERA, segunda_lectura: { estado: 'leida' } }) }), // ya releída: no
      prueba('RE95-E', { ocr_monto: KEPLER + 150, monto_match: false }),   // $150: dentro de la tolerancia (RE.79): no
    ]);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('la pasada toma SÓLO la que no cuadra, sin decidir y sin segunda lectura, y la corrige', async () => {
    const r = await svc().run({ ...leerConfigSegundaLectura({}), lote: 5, topeDiario: 60 });
    expect(r).toMatchObject({ revisadas: 1, releidas: 1, cobradas: 1, por_resultado: { corrige: 1 }, errores: [] });
    expect(llamadas).toEqual(['bajar docs/re95/RE95-A.pdf', 'modelo']);
    const a = await fila('RE95-A');
    expect(a).toMatchObject({
      status: 'recibido', ocr_monto: KEPLER, monto_match: true, discrepancy_kind: 'cuadra',
      ocr_folio: 'AA-4200095', ocr_rfc: 'PRB930120AB1', ocr_fecha: '2026-11-23', prov_rfc_match: false,
    });
    expect(a.ocr_raw).toMatchObject({
      total: KEPLER, uuid: 'CE15A2DD-0000-4000-8000-00000000A095', lines: [{ descripcion: 'X' }],
      primera_lectura: { total: PRIMERA, uuid: '3C123456-7890-ABCD-EF01-234567890ABC', folio: 'NON 2026' },
      segunda_lectura: { estado: 'leida', resultado: 'corrige', primera_total: PRIMERA, cobrada: true, modelo: 'claude-opus-5-5' },
    });
    for (const f of ['RE95-B', 'RE95-C', 'RE95-D', 'RE95-E']) expect((await fila(f)).ocr_raw?.segunda_lectura?.resultado).toBeUndefined();
  });

  it('el latido queda en analytics.cron_runs con lo entregado', async () => {
    const l = await trx('analytics.cron_runs').where({ tenant_id: T, job_key: 'facturas_segunda_lectura' }).first('status', 'rows_affected', 'note');
    expect(l.status).toBe('ok');
    expect(Number(l.rows_affected)).toBe(1); // bigint: pg lo devuelve como texto
    expect(l.note).toMatch(/^1\/1 releidas · corrige 1 · hoy 1\/60/);
  });

  it('una segunda pasada no vuelve a leer la misma (la cola quedó vacía)', async () => {
    llamadas.length = 0;
    const r = await svc().run({ ...leerConfigSegundaLectura({}), lote: 5, topeDiario: 60 });
    expect(r).toMatchObject({ revisadas: 0, hoy: 1 });
    expect(llamadas).toEqual([]);
  });

  it('el tope del día cuenta la llamada de hoy (hora de México): con tope 1 ya no llama', async () => {
    await trx.raw('RESET ROLE');
    await trx('finance.goods_receipt_proofs').insert(prueba('RE95-F'));
    await trx.raw('SET LOCAL ROLE app_runtime');
    llamadas.length = 0;
    const conTope = await svc().run({ ...leerConfigSegundaLectura({}), lote: 5, topeDiario: 1 });
    expect(conTope).toMatchObject({ hoy: 1, revisadas: 0 });
    expect(llamadas).toEqual([]);
    // CONTROL: con cupo, la misma fila sí se lee; si el modelo repite a la primera, sólo se anota.
    total = '$839,700.25';
    const conCupo = await svc().run({ ...leerConfigSegundaLectura({}), lote: 5, topeDiario: 60 });
    expect(conCupo).toMatchObject({ revisadas: 1, releidas: 1, por_resultado: { confirma: 1 } });
    const f = await fila('RE95-F');
    expect(f).toMatchObject({ ocr_monto: PRIMERA, monto_match: false });
    expect(f.ocr_raw.segunda_lectura).toMatchObject({ resultado: 'confirma' });
    expect(f.ocr_raw.primera_lectura).toBeUndefined();
  });
});
