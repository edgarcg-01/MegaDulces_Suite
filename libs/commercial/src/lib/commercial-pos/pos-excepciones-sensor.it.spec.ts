/**
 * `[PDV.SEG]` G3 — El sensor de la gaveta que deja de avisar llega a las excepciones de la encargada, contra Postgres real,
 * como `app_runtime`, en una transacción que se revierte. Los eventos entran por `ingerirLoteCaja`, como los sube la caja.
 *
 * Lo esperado, a mano, en orden de la caja:
 *   1 el sensor no avisó al conectar (caido, calibracion) → 2 volvió (restablecido) → 3 dos cobros sin confirmar
 *   (caido, no_confirma) → 4 la abrieron con la llave y el sensor la vio (gaveta_abierta sin_orden)
 *   → gaveta_sensor_caido 2 (el «restablecido» no es excepción); gaveta_sin_orden 1; en la lista, las dos caídas con su
 *   causa, de la más nueva a la más vieja.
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
const ANA = `PDVG3_${randomBytes(3).toString('hex')}`.toUpperCase();

const suite = baseRealDisponible('el sensor de la gaveta no corre contra la base', '[PDV.SEG]').medir ? describe : describe.skip;

suite('[PDV.SEG] G3 el sensor de la gaveta que deja de avisar, en las excepciones (transacción revertida)', () => {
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
    const s = (estado: string, causa?: string) => ({ practica: true, estado, ...(causa ? { causa } : {}) });
    await subir([
      { kind: 'gaveta_sensor', payload: s('caido', 'calibracion'), at: '2026-12-18T09:00:00-06:00' },
      { kind: 'gaveta_sensor', payload: s('restablecido'), at: '2026-12-18T09:05:00-06:00' },
      { kind: 'gaveta_sensor', payload: s('caido', 'no_confirma'), at: '2026-12-18T12:00:00-06:00' },
      { kind: 'gaveta_abierta', payload: { practica: true, motivo: 'sin_orden' }, at: '2026-12-18T12:30:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('cuenta las dos veces que el sensor dejó de avisar; el «restablecido» no es excepción', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, { desde: '2026-12-18', hasta: '2026-12-18', warehouse_codes: [SUC] });
    expect(cajeras).toHaveLength(1);
    expect(cajeras[0]).toMatchObject({ gaveta_sensor_caido: 2, gaveta_sin_orden: 1, gaveta_aperturas: 1 });
  });

  it('las lista con su hora y su causa, para que la encargada las recorra', async () => {
    const { excepciones } = await actosDeExcepcion(trx, M, { desde: '2026-12-18', hasta: '2026-12-18', warehouse_codes: [SUC] }, 100);
    const sensor = excepciones.filter((x) => x.kind === 'gaveta_sensor');
    expect(sensor.map((x) => x.motivo)).toEqual(['no_confirma', 'calibracion']);
    expect(excepciones.filter((x) => x.kind === 'gaveta_abierta')).toHaveLength(1);
  });

  it('control: sin caídas, la cifra no aparece (ausente = ninguna, no un cero pintado)', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, { desde: '2026-12-17', hasta: '2026-12-17', warehouse_codes: [SUC] });
    expect(cajeras).toHaveLength(0);
  });
});
