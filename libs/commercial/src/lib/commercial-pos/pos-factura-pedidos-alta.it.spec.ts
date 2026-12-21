/**
 * `[PDV.VAL]` R3 — La bandeja liga cada pedido con la solicitud de Alta de clientes de su RFC, contra Postgres real y como
 * `app_runtime`. Transacción revertida. Las solicitudes de alta se siembran ANTES de bajar al rol de la app.
 *
 * Lo esperado, a mano:
 *   RFC 1: una solicitud ligada (vieja, clave 77001) y una cancelada (nueva) → la bandeja trae la ligada, con su clave:
 *          la cancelada no cuenta aunque sea la más nueva.
 *   RFC 2: sólo una cancelada → sin alta (`null`): la bandeja ofrece registrar.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { huellaDeCodigo, insertarPedido, ticketPorHuella, venceDe } from './pos-factura-publica';
import { pedidosDeLaSucursal } from './pos-factura-pedidos';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
/** RFC de persona moral con forma válida y aleatorio en su homoclave, para no chocar con otra fila de la base. */
const rfc = () => `ZZZ010101${randomBytes(2).toString('hex').toUpperCase().slice(0, 3)}`;
const RFC_1 = rfc();
const RFC_2 = rfc();
const COD = [0, 1].map(() => randomBytes(16).toString('base64url'));
/** El folio de la solicitud ligada lo genera la base (`folio_num` es GENERATED ALWAYS): se lee al sembrarla. */
let folioLigada = 0;

const suite = baseRealDisponible('la bandeja no liga el pedido con su alta contra la base', '[PDV.VAL]').medir ? describe : describe.skip;

suite('[PDV.VAL] R3 la bandeja liga el pedido con su solicitud de alta (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const alta = async (r: string, status: string, creada: string, clave: string | null): Promise<number> => (await trx.raw(
      `INSERT INTO commercial.customer_onboarding_requests
         (tenant_id, status, origin, branch, person_type, rfc, fiscal_name, tax_regime, fiscal_zip, kepler_sheet,
          erp_customer_code, created_at)
       VALUES (?, ?, 'manual', ?, 'moral', ?, 'PRUEBA IT', '601', '59000', '{}'::jsonb, ?, ?)
       RETURNING folio_num`,
      [M, status, '04', r, clave, creada])).rows[0].folio_num; // branch es varchar(4): no cabe la sucursal inventada de la prueba
    folioLigada = Number(await alta(RFC_1, 'ligada', '2026-01-01T12:00:00Z', '77001'));
    await alta(RFC_1, 'cancelada', '2026-06-01T12:00:00Z', null);
    await alta(RFC_2, 'cancelada', '2026-06-01T12:00:00Z', null);

    await trx.raw('SET LOCAL ROLE app_runtime');
    const deviceId = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    COD.forEach((c, i) => {
      const e: EventoSinHuella = {
        v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: 'ticket_cerrado',
        occurred_at: new Date().toISOString(), warehouse_code: SUC, actor: 'CAJERA', authorized_by: null, prev_hash: prev,
        payload: { practica: true, moneda: 'MXN', total_con_impuestos: 10, renglones: [], pagos: [], folio: `P-00008${i}`, factura_token_sha256: huellaDeCodigo(c) },
      };
      const h = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: h });
      prev = h;
    });
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' });
    expect(r.resultados.every((x) => x.estado === 'nuevo')).toBe(true);
    for (const [i, c] of COD.entries()) {
      const tk = (await ticketPorHuella(trx, M, huellaDeCodigo(c)))!;
      await insertarPedido(trx, M, {
        rfc: i === 0 ? RFC_1 : RFC_2, razon_social: 'PRUEBA IT', regimen_fiscal: '601', uso_cfdi: 'G03', codigo_postal: '59000',
        tokenSha: huellaDeCodigo(c), ticket: tk, correo: null, origen: 'capturado', vence: venceDe(tk.fecha), registrar: true, celular: '5500000000',
      });
    }
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('el RFC con alta ligada trae su folio y su clave de Kepler; la cancelada no cuenta aunque sea la más nueva', async () => {
    const ps = (await pedidosDeLaSucursal(trx, M, [SUC])).pedidos;
    expect(ps).toHaveLength(2);
    const p1 = ps.find((p) => p.rfc === RFC_1)!;
    // El folio se escribe como lo muestra Alta de clientes: ALC- y cinco dígitos con ceros a la izquierda.
    expect(folioLigada).toBeGreaterThan(0);
    expect(p1.alta).toEqual({ folio: `ALC-${String(folioLigada).padStart(5, '0')}`, estado: 'ligada', kepler_clave: '77001' });
    expect(p1.registrar).toBe(true);
  });

  it('el RFC con sólo una alta cancelada queda sin alta: la bandeja ofrece registrar', async () => {
    const p2 = (await pedidosDeLaSucursal(trx, M, [SUC])).pedidos.find((p) => p.rfc === RFC_2)!;
    expect(p2.alta).toBeNull();
  });
});
