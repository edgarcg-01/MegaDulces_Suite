/**
 * `[PDV.SEG]` S16 — La factura por QR y la bandeja ven el ticket que la cajera devolvió, contra Postgres real, como
 * `app_runtime`. Transacción revertida. El CFDI del testigo se siembra ANTES de bajar al rol de la app.
 *
 * Lo esperado, a mano (todos de RFC AAA010101AA1, todos en el equipo A salvo donde se dice):
 *   ticket T1: pedido, luego devuelto en el equipo A          → la liga dice devuelto; la bandeja, «devuelto».
 *   ticket T2: pedido, folio de un CFDI vigente a su RFC, luego devuelto → «facturado» y devuelto (falta nota de crédito).
 *   ticket T3: pedido; en el equipo B hay una devolución con el MISMO ticket_id → NO es suyo: sigue «por facturar».
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { huellaDeCodigo, insertarPedido, ticketPorHuella, venceDe } from './pos-factura-publica';
import { darFolioFiscal, pedidosDeLaSucursal } from './pos-factura-pedidos';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const RFC = 'AAA010101AA1';
const COD = [0, 1, 2].map(() => randomBytes(16).toString('base64url'));
const TK = [0, 1, 2].map(() => randomUUID());
const UUID_T2 = randomUUID().toUpperCase();

const suite = baseRealDisponible('la factura de un ticket devuelto no corre contra la base', '[PDV.SEG]').medir ? describe : describe.skip;

suite('[PDV.SEG] S16 la factura de un ticket devuelto (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  async function subir(deviceId: string, actos: Array<{ kind: TipoEventoCaja; payload: Record<string, unknown> }>) {
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    actos.forEach((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: a.kind,
        occurred_at: new Date().toISOString(), warehouse_code: SUC, actor: 'CAJERA', authorized_by: null, payload: a.payload, prev_hash: prev,
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);
  }

  const devuelto = (ticket_id: string) => ({
    kind: 'ticket_devuelto' as const,
    payload: { practica: true, moneda: 'MXN', ticket_id, folio: 'P-X', motivo: 'El cliente lo regresa', autorizacion: 'pin_sin_validar',
      total_con_impuestos: 10, efectivo: 10, reembolsos: [{ forma: 'efectivo', importe: 10, referencia: null }] },
  });
  const ids: string[] = [];
  const A = randomUUID();
  const B = randomUUID();

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw(
      `INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, tipo_comprobante, fecha, emisor_rfc, receptor_rfc, total, estatus_sat, metodo_pago, forma_pago, receptor_uso_cfdi, receptor_regimen)
       VALUES (?, ?, 'emitidas', 'I', ?, 'EMI010101AA1', ?, 10, 'vigente', 'PUE', '01', 'G03', '601')`,
      [M, UUID_T2, new Date(Date.now() + 60_000).toISOString(), RFC]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    // Equipo A: los tres tickets, cerrados; las devoluciones de T1 y T2 se suben DESPUÉS de los pedidos.
    await subir(A, COD.map((c, i) => ({
      kind: 'ticket_cerrado' as const,
      payload: { practica: true, moneda: 'MXN', total_con_impuestos: 10, renglones: [], pagos: [], ticket_id: TK[i], folio: `P-00008${i}`, factura_token_sha256: huellaDeCodigo(c) },
    })));
    for (const c of COD) {
      const tk = (await ticketPorHuella(trx, M, huellaDeCodigo(c)))!;
      expect(tk.devuelto).toBe(false);
      await insertarPedido(trx, M, { rfc: RFC, razon_social: 'X', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000', tokenSha: huellaDeCodigo(c), ticket: tk, correo: null, origen: 'capturado', vence: venceDe(tk.fecha) });
      ids.push((await trx.raw('SELECT id FROM commercial.pos_factura_pedidos WHERE ticket_event_id = ?', [tk.event_id])).rows[0].id);
    }
    expect(await darFolioFiscal(trx, M, ids[1], UUID_T2, 'ANA', [SUC])).toBe('asentado');
    // El equipo B es otro libro: su devolución con el ticket_id de T3 no es de T3 (los ticket_id son de cada equipo).
    await subir(B, [devuelto(TK[2])]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const bandeja = async () => (await pedidosDeLaSucursal(trx, M, [SUC])).pedidos;

  it('antes de devolver: ninguno está devuelto (la devolución del equipo B no cuenta)', async () => {
    const ps = await bandeja();
    expect(ps.map((p) => [p.id === ids[0] ? 'T1' : p.id === ids[1] ? 'T2' : 'T3', p.estado, p.devuelto]).sort())
      .toEqual([['T1', 'por_facturar', false], ['T2', 'facturado', false], ['T3', 'por_facturar', false]]);
  });

  it('devueltos T1 y T2 en el equipo A: la liga lo sabe y la bandeja lo dice; T3 sigue igual', async () => {
    // El equipo A sigue su cadena: se suben como un lote nuevo con su propio seq.
    const { rows: [u] } = await trx.raw('SELECT max(seq) AS s, (array_agg(hash ORDER BY seq DESC))[1] AS h FROM commercial.pos_events WHERE tenant_id = ? AND device_id = ?', [M, A]);
    const eventos: EventoCaja[] = [];
    let prev: string | null = String(u.h);
    [devuelto(TK[0]), devuelto(TK[1])].forEach((a, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: A, seq: Number(u.s) + i + 1, kind: a.kind,
        occurred_at: new Date().toISOString(), warehouse_code: SUC, actor: 'CAJERA', authorized_by: 'SUPER', payload: a.payload, prev_hash: prev,
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId: A, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);

    expect((await ticketPorHuella(trx, M, huellaDeCodigo(COD[0])))!.devuelto).toBe(true);
    expect((await ticketPorHuella(trx, M, huellaDeCodigo(COD[2])))!.devuelto).toBe(false);
    const ps = await bandeja();
    const de = (id: string) => ps.find((p) => p.id === id)!;
    expect([de(ids[0]).estado, de(ids[0]).devuelto]).toEqual(['devuelto', true]);
    expect([de(ids[1]).estado, de(ids[1]).devuelto]).toEqual(['facturado', true]);
    expect([de(ids[2]).estado, de(ids[2]).devuelto]).toEqual(['por_facturar', false]);
  });
});
