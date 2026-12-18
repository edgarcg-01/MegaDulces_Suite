/**
 * `[PDV.SEG]` S2 — La gaveta abierta para un retiro o un corte que no se hizo, contra Postgres real, como `app_runtime`, en
 * una transacción que se revierte. Los eventos entran por `ingerirLoteCaja`, como los sube la caja.
 *
 * Lo esperado, a mano, en orden de la caja:
 *   1 orden retiro → 2 el sensor la ve (sin orden) → 3 retiro              : con su acto
 *   4 orden retiro → 5 ticket (Esc y siguió vendiendo)                      : SIN su acto
 *   6 orden corte  → 7 corte                                                : con su acto
 *   8 orden retiro (recargó a medio conteo y no volvió)                     : SIN su acto
 *   → gaveta_sin_acto 2; gaveta_aperturas 1 (sólo la del sensor; las órdenes no cuentan como sensor).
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
const ANA = `PDVSEG_${randomBytes(3).toString('hex')}`.toUpperCase();

const suite = baseRealDisponible('la gaveta sin su acto no corre contra la base', '[PDV.SEG]').medir ? describe : describe.skip;

suite('[PDV.SEG] S2 la gaveta abierta para un retiro o un corte que no se hizo (transacción revertida)', () => {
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
    const p = { practica: true, moneda: 'MXN' };
    const g = (motivo: string, orden: boolean) => ({ practica: true, motivo, ...(orden ? { orden: true } : {}) });
    await subir([
      { kind: 'gaveta_abierta', payload: g('retiro', true), at: '2026-12-15T10:00:00-06:00' },
      { kind: 'gaveta_abierta', payload: g('retiro', false), at: '2026-12-15T10:00:01-06:00' },
      { kind: 'retiro', payload: { ...p, folio: 'R-1', monto: 500, denominations: { '500': 1 } }, at: '2026-12-15T10:01:00-06:00' },
      { kind: 'gaveta_abierta', payload: g('retiro', true), at: '2026-12-15T11:00:00-06:00' },
      { kind: 'ticket_cerrado', payload: { ...p, total_con_impuestos: 20, renglones: [], pagos: [] }, at: '2026-12-15T11:05:00-06:00' },
      { kind: 'gaveta_abierta', payload: g('arqueo', true), at: '2026-12-15T18:00:00-06:00' },
      { kind: 'corte', payload: { ...p, contado: 900, esperado: 900, diferencia: 0, denominations: { '500': 1 } }, at: '2026-12-15T18:05:00-06:00' },
      { kind: 'gaveta_abierta', payload: g('retiro', true), at: '2026-12-15T19:00:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const filtro = { desde: '2026-12-15', hasta: '2026-12-15', warehouse_codes: [SUC] };

  it('cuenta las dos aperturas por orden sin su retiro o su corte, y la del sensor no cuenta como orden', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, filtro);
    expect(cajeras).toHaveLength(1);
    expect(cajeras[0]).toMatchObject({ gaveta_sin_acto: 2, gaveta_aperturas: 1, gaveta_sin_orden: 0, retiros: 1 });
  });

  it('las lista con su hora y su motivo (retiro), para que la encargada las recorra', async () => {
    const { excepciones } = await actosDeExcepcion(trx, M, filtro, 50);
    const gaveta = excepciones.filter((x) => x.kind === 'gaveta_abierta');
    expect(gaveta.map((x) => [x.occurred_at, x.motivo])).toEqual([
      [new Date('2026-12-15T19:00:00-06:00').toISOString(), 'retiro'],
      [new Date('2026-12-15T11:00:00-06:00').toISOString(), 'retiro'],
    ]);
  });
});
