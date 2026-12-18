/**
 * `[PDV.VAL]` R1b — El ticket por la huella del código del QR, contra Postgres real, como `app_runtime`, en una
 * transacción que se revierte. Los eventos entran por `ingerirLoteCaja`, como los sube la caja.
 *
 * Lo esperado, a mano: un ticket de práctica de $384.28 del 18-dic con la huella de A, otro real de $10.00 con la de B, y
 * uno sin código. A encuentra el de práctica; B, el real; C (que nadie tiene) no encuentra nada; la huella de A en otro
 * `kind` (un retiro) no cuenta.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { hayPedido, huellaDeCodigo, insertarPedido, rfcProbados, ticketPorHuella, venceDe } from './pos-factura-publica';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const A = randomBytes(16).toString('base64url');
const B = randomBytes(16).toString('base64url');
const C = randomBytes(16).toString('base64url');

const suite = baseRealDisponible('el ticket por el código del QR no corre contra la base', '[PDV.VAL]').medir ? describe : describe.skip;

suite('[PDV.VAL] R1b el ticket por la huella del código (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  async function subir(actos: Array<{ kind: TipoEventoCaja; payload: Record<string, unknown>; at: string }>) {
    const deviceId = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    actos.forEach((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: a.kind,
        occurred_at: a.at, warehouse_code: SUC, actor: 'CAJERA', authorized_by: null, payload: a.payload, prev_hash: prev,
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);
  }

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const t = (total: number, extra: Record<string, unknown>) => ({ moneda: 'MXN', total_con_impuestos: total, renglones: [], pagos: [], ...extra });
    await subir([
      { kind: 'ticket_cerrado', payload: t(384.28, { practica: true, folio: 'P-000001', factura_token_sha256: huellaDeCodigo(A) }), at: '2026-12-18T23:30:00-06:00' },
      { kind: 'ticket_cerrado', payload: t(10, { folio: 'P-000002', factura_token_sha256: huellaDeCodigo(B) }), at: '2026-12-18T11:00:00-06:00' },
      { kind: 'ticket_cerrado', payload: t(5, { practica: true, folio: 'P-000003' }), at: '2026-12-18T11:05:00-06:00' },
      { kind: 'retiro', payload: { practica: true, moneda: 'MXN', folio: 'R-1', monto: 1, factura_token_sha256: huellaDeCodigo(C) }, at: '2026-12-18T11:10:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('el código A encuentra su ticket de práctica, con la fecha de México (23:30 del 18 sigue siendo el 18)', async () => {
    expect(await ticketPorHuella(trx, M, huellaDeCodigo(A))).toMatchObject({ warehouse_code: SUC, folio: 'P-000001', cliente_rfc: null, fecha: '2026-12-18', total_con_impuestos: 384.28, practica: true });
  });

  it('el código B encuentra el ticket real', async () => {
    expect(await ticketPorHuella(trx, M, huellaDeCodigo(B))).toMatchObject({ total_con_impuestos: 10, practica: false });
  });

  it('NEGATIVA: un código que nadie tiene, o la huella en otro acto que no es un ticket, no encuentra nada', async () => {
    expect(await ticketPorHuella(trx, M, huellaDeCodigo(randomBytes(16).toString('base64url')))).toBeNull();
    expect(await ticketPorHuella(trx, M, huellaDeCodigo(C))).toBeNull();
  });

  it('NEGATIVA: el código en claro no sirve como huella', async () => {
    expect(await ticketPorHuella(trx, M, A)).toBeNull();
  });

  it('R1c: un pedido por ticket; el segundo no entra ni duplica (S5)', async () => {
    const t = (await ticketPorHuella(trx, M, huellaDeCodigo(A)))!;
    expect(await hayPedido(trx, M, t.event_id)).toBe(false);
    const p = { rfc: 'AAA010101AA1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
      tokenSha: huellaDeCodigo(A), ticket: t, correo: null, origen: 'capturado' as const, vence: venceDe(t.fecha) };
    expect(await insertarPedido(trx, M, p)).toBe(true);
    expect(await hayPedido(trx, M, t.event_id)).toBe(true);
    expect(await insertarPedido(trx, M, { ...p, rfc: 'AAA010101ABA' })).toBe(false);
    const { rows } = await trx.raw('SELECT count(*)::int AS n, max(rfc) AS rfc FROM commercial.pos_factura_pedidos WHERE ticket_event_id = ?', [t.event_id]);
    expect(rows[0]).toEqual({ n: 1, rfc: 'AAA010101AA1' });
  });

  it('R1c: cada RFC distinto probado con un código cuenta una vez, y se guarda en huella (S3, S11)', async () => {
    const h = huellaDeCodigo(B);
    expect(await rfcProbados(trx, M, h, 'AAA010101AA1')).toBe(1);
    expect(await rfcProbados(trx, M, h, 'AAA010101AA1')).toBe(1);
    expect(await rfcProbados(trx, M, h, 'AAA010101ABA')).toBe(2);
    expect(await rfcProbados(trx, M, h, 'BBB010101AA1')).toBe(3);
    expect(await rfcProbados(trx, M, h, 'CCC010101AA1')).toBe(4);
    const { rows } = await trx.raw('SELECT count(*)::int AS n, bool_and(rfc_sha256 !~ ?) AS sin_rfc FROM commercial.pos_factura_consultas_rfc WHERE token_sha256 = ?', ['[G-Z]', h]);
    expect(rows[0]).toEqual({ n: 3, sin_rfc: true });
  });
});
