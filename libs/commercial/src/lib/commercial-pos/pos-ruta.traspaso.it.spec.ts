/**
 * `[RD.CAJA.12]` Con qué carga salió una ruta, contra Postgres real, como `app_runtime` y en una transacción que se revierte.
 * En Padre Hidalgo la carga se cuenta la tarde anterior: el día siguiente no debe decir «vendió sin recibir carga».
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { huellaDe, ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { diasDeRuta } from './pos-ruta';

const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const suite = baseRealDisponible('la carga previa de ruta no corre contra la base', '[RD.CAJA]').medir ? describe : describe.skip;
type ActoIt = [TipoEventoCaja, string, Record<string, unknown>];

const abre = (at: string): ActoIt => ['turno_abierto', at, {}];
const carga = (at: string, ruta: string, folio: string): ActoIt => ['carga_recibida', at, { ruta, serie: '2', folio, renglones: [{ sku: 'A', producto: 'P', unidad: 'CJA', embarque: 7, subio: 7 }] }];
const vende = (at: string): ActoIt => ['ticket_cerrado', at, { ticket_id: randomUUID(), folio: 'P-1', moneda: 'MXN', total_con_impuestos: 10, renglones: [], pagos: [] }];
const corta = (at: string): ActoIt => ['corte', at, { contado: 0, diferencia: 0 }];

suite('[RD.CAJA.12] la carga con la que salió la ruta (transacción revertida)', () => {
  let knex: Knex, trx: Knex.Transaction;

  async function subir(label: string, actos: ActoIt[]) {
    const id = randomUUID();
    await registrarDispositivo(trx, { tenantId: M, deviceId: id, warehouseCode: SUC, label, registradoPor: 'ENCARGADA' });
    const eventos: EventoCaja[] = [];
    let prev: string | null = null;
    for (const [i, [kind, at, payload]] of actos.entries()) {
      const e: EventoSinHuella = { v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: id, seq: i + 1, kind, occurred_at: at, warehouse_code: SUC, actor: 'VENDE', authorized_by: 'SUPER1', payload: { practica: true, ...payload }, prev_hash: prev };
      prev = huellaDe(textoParaHuella(e));
      eventos.push({ ...e, hash: prev });
    }
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId: id, eventos, subidoPor: 'IT' });
    expect(r.resultados.map((x) => x.estado)).toEqual(actos.map(() => 'nuevo'));
  }
  const dia = async (fecha: string, ruta: string) => (await diasDeRuta(trx, M, fecha, [SUC])).find((d) => d.ruta === ruta)!;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: process.env.TP_IT_DB ?? '', pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    // 9931: carga la tarde del 14, después de su corte, y vende el 15.
    await subir('Ruta 9931', [abre('2026-12-14T08:00:00-06:00'), vende('2026-12-14T12:00:00-06:00'), corta('2026-12-14T17:00:00-06:00'), carga('2026-12-14T17:40:00-06:00', '9931', 'F1'),
      abre('2026-12-15T08:00:00-06:00'), vende('2026-12-15T09:00:00-06:00'), corta('2026-12-15T17:00:00-06:00'), abre('2026-12-16T08:00:00-06:00'), vende('2026-12-16T09:00:00-06:00')]);
    // 9932: cargó el 5 y volvió a vender hasta el 15: ya pasaron más días de los que se ofrece un traspaso.
    await subir('Ruta 9932', [carga('2026-12-05T17:40:00-06:00', '9932', 'F2'), abre('2026-12-15T08:00:00-06:00'), vende('2026-12-15T09:00:00-06:00')]);
  }, 120_000);

  afterAll(async () => { if (trx && !trx.isCompleted()) await trx.rollback(); if (knex) await knex.destroy(); });

  it('la contada la tarde anterior, después del corte, es con la que salió', async () => {
    const d = await dia('2026-12-15', '9931');
    expect(d.carga_previa).toEqual({ at: '2026-12-14T23:40:00.000Z', folio: 'F1', renglones: 1 });
    expect(d.por_revisar).toEqual([]);
  });

  it('al día siguiente ya no cuenta: entre medio se vendió', async () => {
    const d = await dia('2026-12-16', '9931');
    expect(d.carga_previa).toBeNull(); expect(d.por_revisar).toEqual(['Vendió sin recibir carga']);
  });

  it('una de hace más días de los que se ofrece un traspaso no tapa nada', async () => {
    const d = await dia('2026-12-15', '9932');
    expect(d.carga_previa).toBeNull(); expect(d.por_revisar).toEqual(['Vendió sin recibir carga']);
  });
});
