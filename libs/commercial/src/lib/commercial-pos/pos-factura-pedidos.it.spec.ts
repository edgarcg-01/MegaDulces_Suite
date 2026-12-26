/**
 * `[PDV.VAL]` R2 — La bandeja de la sucursal contra Postgres real: el estado lo deriva el testigo (`fiscal.cfdis`), el
 * folio se asienta como `app_runtime` y no se duplica. Transacción revertida. Los CFDI del testigo se siembran ANTES de
 * bajar al rol de la app (app_runtime no escribe en fiscal).
 *
 * Lo esperado, a mano (RFC del pedido AAA010101AA1, salvo donde se dice):
 *   pedido A: hay un CFDI vigente a su RFC emitido después del pedido → es candidato; al dar su folio → facturado.
 *   pedido B: se da un folio que todavía no llega al testigo → por confirmar.
 *   pedido C: se da el folio de un CFDI a OTRO RFC → no cuadra.
 *   el folio de A otra vez en A → no duplica (ya_estaba); en B → es de otro pedido.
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
const folio = () => randomUUID().toUpperCase();
const UUID_A = folio();
const UUID_OTRO_RFC = folio();
const UUID_NO_LLEGA = folio();

const suite = baseRealDisponible('la bandeja de pedidos de factura no corre contra la base', '[PDV.VAL]').medir ? describe : describe.skip;

suite('[PDV.VAL] R2 la bandeja de la sucursal (transacción revertida)', () => {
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

  const ids: string[] = [];

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    // El testigo del SAT, sembrado con el rol de la prueba (la app no escribe en fiscal): un CFDI al RFC del pedido y otro
    // a otro RFC, vigentes, de ingreso, emitidos después de los pedidos.
    const fecha = new Date(Date.now() + 60_000).toISOString();
    for (const [uuid, rfc] of [[UUID_A, RFC], [UUID_OTRO_RFC, 'BBB010101BB1']]) {
      await trx.raw(
        `INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, tipo_comprobante, fecha, emisor_rfc, receptor_rfc, total, estatus_sat, metodo_pago, forma_pago, receptor_uso_cfdi, receptor_regimen)
         VALUES (?, ?, 'emitidas', 'I', ?, 'EMI010101AA1', ?, 10, 'vigente', 'PUE', '01', 'G03', '601')`,
        [M, uuid, fecha, rfc]);
    }
    await trx.raw('SET LOCAL ROLE app_runtime');
    const t = (total: number, extra: Record<string, unknown>) => ({ practica: true, moneda: 'MXN', total_con_impuestos: total, renglones: [], pagos: [], ...extra });
    await subir(COD.map((c, i) => ({ kind: 'ticket_cerrado' as const, payload: t(10, { folio: `P-00009${i}`, factura_token_sha256: huellaDeCodigo(c) }), at: new Date().toISOString() })));
    for (const c of COD) {
      const tk = (await ticketPorHuella(trx, M, huellaDeCodigo(c)))!;
      await insertarPedido(trx, M, { rfc: RFC, razon_social: 'X', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000', tokenSha: huellaDeCodigo(c), ticket: tk, correo: null, origen: 'capturado', vence: venceDe(tk.fecha) });
      ids.push((await trx.raw('SELECT id FROM commercial.pos_factura_pedidos WHERE ticket_event_id = ?', [tk.event_id])).rows[0].id);
    }
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const bandeja = async () => (await pedidosDeLaSucursal(trx, M, [SUC])).pedidos;
  const de = async (id: string) => (await bandeja()).find((p) => p.id === id)!;

  it('los tres pedidos llegan por facturar, y el CFDI vigente a su RFC se propone (el de otro RFC no)', async () => {
    const ps = await bandeja();
    expect(ps.map((p) => p.estado)).toEqual(['por_facturar', 'por_facturar', 'por_facturar']);
    // La fecha es la del TICKET en México (no la del CFDI, que se llama igual en la consulta): sin CFDI, no sale nula.
    const hoyMx = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    expect(ps.map((p) => p.fecha)).toEqual([hoyMx, hoyMx, hoyMx]);
    expect((await de(ids[0])).candidatos.map((c) => c.uuid)).toEqual([UUID_A]);
  });

  it('con el folio del CFDI a su RFC → facturado; uno que no ha llegado → por confirmar; uno de otro RFC → no cuadra', async () => {
    expect(await darFolioFiscal(trx, M, ids[0], UUID_A, 'ANA', [SUC])).toBe('asentado');
    expect(await darFolioFiscal(trx, M, ids[1], UUID_NO_LLEGA, 'ANA', [SUC])).toBe('asentado');
    expect(await darFolioFiscal(trx, M, ids[2], UUID_OTRO_RFC, 'ANA', [SUC])).toBe('asentado');
    expect((await de(ids[0])).estado).toBe('facturado');
    expect((await de(ids[1])).estado).toBe('por_confirmar');
    expect((await de(ids[2])).estado).toBe('no_cuadra');
    // Ya tomado, el CFDI de A deja de proponerse.
    expect((await bandeja()).flatMap((p) => p.candidatos)).toEqual([]);
  });

  it('NEGATIVA: el mismo folio no duplica en su pedido y no sirve para otro; un pedido de otra sucursal no se toca', async () => {
    expect(await darFolioFiscal(trx, M, ids[0], UUID_A, 'ANA', [SUC])).toBe('ya_estaba');
    expect(await darFolioFiscal(trx, M, ids[1], UUID_A, 'ANA', [SUC])).toBe('de_otro_pedido');
    expect(await darFolioFiscal(trx, M, ids[1], folio(), 'ANA', ['XX'])).toBe('sin_pedido');
    const { rows } = await trx.raw('SELECT count(*)::int AS n FROM commercial.pos_factura_pedido_cfdis WHERE pedido_id = ANY(?::uuid[])', [ids]);
    expect(rows[0].n).toBe(3);
  });

  it('NEGATIVA: la app no puede cambiar un folio asentado (sólo inserta)', async () => {
    await trx.raw('SAVEPOINT r2');
    await expect(trx.raw('UPDATE commercial.pos_factura_pedido_cfdis SET uuid = uuid WHERE pedido_id = ?', [ids[0]])).rejects.toThrow(/permission denied|permiso denegado/);
    await trx.raw('ROLLBACK TO SAVEPOINT r2');
  });
});
