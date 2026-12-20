/**
 * `[PDV.VAL]` R1d — «Guardar mis datos para mis próximas compras» con el celular, contra Postgres real, como `app_runtime`,
 * en una transacción que se revierte (cada caso en su SAVEPOINT). Los tickets entran por `ingerirLoteCaja`, como los
 * sube la caja.
 *
 * Lo esperado, a mano: con registro, el pedido guarda registrar = true y el celular de 10 dígitos; sin registro, false y
 * sin celular; la base rechaza un registro sin celular y un celular que no son 10 dígitos (las restricciones de la
 * migración 20261219114247), aunque el código no los mande así.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { huellaDeCodigo, insertarPedido, ticketPorHuella, venceDe, type TicketDelCodigo } from './pos-factura-publica';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const A = randomBytes(16).toString('base64url');
const B = randomBytes(16).toString('base64url');
const C = randomBytes(16).toString('base64url');

const suite = baseRealDisponible('el registro del pedido de factura no corre contra la base', '[PDV.VAL]').medir ? describe : describe.skip;

suite('[PDV.VAL] R1d el pedido guarda el registro y el celular (transacción revertida)', () => {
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

  const datos = { rfc: 'AAA010101AA1', razon_social: 'ABARROTES DE PRUEBA', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000' };
  const pedido = (t: TicketDelCodigo, codigo: string, extra: { registrar?: boolean; celular?: string | null }) => ({
    ...datos, tokenSha: huellaDeCodigo(codigo), ticket: t, correo: null, origen: 'capturado' as const, vence: venceDe(t.fecha), ...extra,
  });
  const fila = async (t: TicketDelCodigo) =>
    (await trx.raw('SELECT registrar, celular FROM commercial.pos_factura_pedidos WHERE ticket_event_id = ?', [t.event_id])).rows[0];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const t = (total: number, extra: Record<string, unknown>) => ({ practica: true, moneda: 'MXN', total_con_impuestos: total, renglones: [], pagos: [], ...extra });
    await subir([
      { kind: 'ticket_cerrado', payload: t(10, { folio: 'P-000011', factura_token_sha256: huellaDeCodigo(A) }), at: '2026-12-19T10:00:00-06:00' },
      { kind: 'ticket_cerrado', payload: t(20, { folio: 'P-000012', factura_token_sha256: huellaDeCodigo(B) }), at: '2026-12-19T10:05:00-06:00' },
      { kind: 'ticket_cerrado', payload: t(30, { folio: 'P-000013', factura_token_sha256: huellaDeCodigo(C) }), at: '2026-12-19T10:10:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('con registro: guarda registrar y el celular de 10 dígitos', async () => {
    const t = (await ticketPorHuella(trx, M, huellaDeCodigo(A)))!;
    expect(await insertarPedido(trx, M, pedido(t, A, { registrar: true, celular: '3531234567' }))).toBe(true);
    expect(await fila(t)).toEqual({ registrar: true, celular: '3531234567' });
  });

  it('sin registro (el camino de antes, sin los campos nuevos): registrar false y sin celular', async () => {
    const t = (await ticketPorHuella(trx, M, huellaDeCodigo(B)))!;
    expect(await insertarPedido(trx, M, pedido(t, B, {}))).toBe(true);
    expect(await fila(t)).toEqual({ registrar: false, celular: null });
  });

  it('NEGATIVA: la base rechaza un registro sin celular y un celular que no son 10 dígitos', async () => {
    const t = (await ticketPorHuella(trx, M, huellaDeCodigo(C)))!;
    for (const [extra, regla] of [
      [{ registrar: true, celular: null }, 'pos_factura_pedidos_registrar_chk'],
      [{ registrar: true, celular: '35312345' }, 'pos_factura_pedidos_celular_chk'],
    ] as const) {
      await trx.raw('SAVEPOINT r1d');
      await expect(insertarPedido(trx, M, pedido(t, C, extra))).rejects.toThrow(regla);
      await trx.raw('ROLLBACK TO SAVEPOINT r1d');
    }
    expect(await fila(t)).toBeUndefined();
  });
});
