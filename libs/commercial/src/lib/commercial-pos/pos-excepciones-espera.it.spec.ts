/**
 * `[PDV.ESP]` Los tickets en espera llegan a las excepciones que ve Prevención, contra Postgres real, como `app_runtime`, en
 * una transacción que se revierte. Los eventos entran por `ingerirLoteCaja`, como los sube la caja (así se ejerce el CHECK).
 *
 * Lo esperado, a mano: P-1 esperó, se le quitó un producto ($7.50) y se cobró; P-2 esperó y se canceló ($30); P-3 esperó
 * dos veces y sigue sin cobrarse ($50); P-4 se canceló sin haber esperado ($9); P-5 esperó y se cobró pasada la medianoche.
 *   → incidentes de espera 2 (P-1 y P-2), sin cobrar 1 (P-3, una sola vez).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { actosDeExcepcion, excepcionesDeCaja } from './pos-excepciones';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const ANA = `PDVESP_${randomBytes(3).toString('hex')}`.toUpperCase();

const suite = baseRealDisponible('los tickets en espera de la caja no corren contra la base', '[PDV.ESP]').medir ? describe : describe.skip;

suite('[PDV.ESP] tickets en espera en las excepciones (transacción revertida)', () => {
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
        occurred_at: a.at, warehouse_code: SUC, actor: ANA, authorized_by: null, payload: a.payload, prev_hash: prev,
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
    const t = (n: number, total: number) => ({ practica: true, moneda: 'MXN', ticket_id: 't' + n, folio: 'P-00000' + n, total_con_impuestos: total });
    const at = (hm: string) => '2026-12-23T' + hm + ':00-06:00';
    const renglon = { nombre: 'PALETA', precio_con_impuestos: 7.5, importe_con_impuestos: 7.5 };
    await subir([
      { kind: 'ticket_en_espera', payload: t(1, 22.5), at: at('09:00') },
      { kind: 'ticket_en_espera', payload: t(2, 30), at: at('09:01') },
      { kind: 'ticket_en_espera', payload: t(3, 50), at: at('09:02') },
      { kind: 'ticket_retomado', payload: { ...t(1, 22.5), minutos: 5 }, at: at('09:05') },
      { kind: 'renglon_quitado', payload: { ...t(1, 22.5), accion: 'quitar', motivo: 'Ya no lo quiere', autorizacion: 'pin_sin_validar', renglon, de_espera: true }, at: at('09:06') },
      { kind: 'ticket_cerrado', payload: { ...t(1, 15), cliente: null, renglones: [], pagos: [] }, at: at('09:07') },
      { kind: 'ticket_retomado', payload: { ...t(2, 30), minutos: 8 }, at: at('09:09') },
      { kind: 'ticket_cancelado', payload: { ...t(2, 30), motivo: 'Se fue', autorizacion: 'pin_sin_validar', renglones: [], de_espera: true }, at: at('09:10') },
      { kind: 'ticket_cancelado', payload: { ...t(4, 9), motivo: 'Se fue', autorizacion: 'pin_sin_validar', renglones: [] }, at: at('09:11') },
      { kind: 'ticket_retomado', payload: { ...t(3, 50), minutos: 10 }, at: at('09:12') },
      { kind: 'ticket_en_espera', payload: t(3, 50), at: at('09:13') },
      { kind: 'ticket_en_espera', payload: t(5, 70), at: at('23:59') },
      { kind: 'ticket_cerrado', payload: { ...t(5, 70), cliente: null, renglones: [], pagos: [] }, at: '2026-12-24T00:05:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const dia = (d: string) => ({ desde: d, hasta: d, warehouse_codes: [SUC] });

  it('cuenta los dos incidentes (quitado y cancelado) y el único que sigue sin cobrarse', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, dia('2026-12-23'));
    expect(cajeras).toHaveLength(1);
    expect(cajeras[0]).toMatchObject({ tickets: 1, renglones_quitados: 1, tickets_cancelados: 2, cancelado_con_impuestos: 39, incidentes_de_espera: 2, esperas_sin_cobrar: 1 });
  });

  it('los lista con su marca; el que espera sale una vez, con su última hora', async () => {
    const { excepciones } = await actosDeExcepcion(trx, M, dia('2026-12-23'), 100);
    expect(excepciones.map((x) => [x.kind, x.folio, x.importe_con_impuestos, x.de_espera ?? false])).toEqual([
      ['ticket_en_espera', 'P-000003', 50, false],
      ['ticket_cancelado', 'P-000004', 9, false],
      ['ticket_cancelado', 'P-000002', 30, true],
      ['renglon_quitado', 'P-000001', 7.5, true],
    ]);
  });

  it('control: el que se cobró pasada la medianoche no cuenta como sin cobrar, ni el día 24 trae incidentes', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, dia('2026-12-24'));
    expect(cajeras[0].tickets).toBe(1);
    expect(cajeras[0].incidentes_de_espera).toBeUndefined();
    expect(cajeras[0].esperas_sin_cobrar).toBeUndefined();
  });
});
