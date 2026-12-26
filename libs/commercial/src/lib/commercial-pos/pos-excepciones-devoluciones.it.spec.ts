/**
 * `[PDV.SEG]` S15 — Las devoluciones (D9) y las copias impresas (PDV.25) llegan a las excepciones de la encargada, contra
 * Postgres real, como `app_runtime`, en una transacción que se revierte. Los eventos entran por `ingerirLoteCaja`, como los
 * sube la caja.
 *
 * Lo esperado, a mano, en orden de la caja:
 *   1 ticket P-000001 $22.50 en efectivo → 2 su impresión original (copia 0) → 3 su copia 1 → 4 su devolución ($22.50)
 *   → tickets 1, vendido $22.50; tickets_devueltos 1 por $22.50; reimpresiones 1 (la original no es excepción);
 *   en la lista, la devolución y la copia, de la más nueva a la más vieja.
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
const ANA = `PDVS15_${randomBytes(3).toString('hex')}`.toUpperCase();

const suite = baseRealDisponible('las devoluciones de la caja no corren contra la base', '[PDV.SEG]').medir ? describe : describe.skip;

suite('[PDV.SEG] S15 devoluciones y copias impresas en las excepciones (transacción revertida)', () => {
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
    const t = { practica: true, moneda: 'MXN', ticket_id: 't1', folio: 'P-000001' };
    await subir([
      { kind: 'ticket_cerrado', payload: { ...t, cliente: null, total_con_impuestos: 22.5, renglones: [], pagos: [{ forma: 'efectivo', aplicado: 22.5 }] }, at: '2026-12-21T09:00:00-06:00' },
      { kind: 'ticket_impreso', payload: { practica: true, ticket_id: 't1', folio: 'P-000001', copia: 0 }, at: '2026-12-21T09:01:00-06:00' },
      { kind: 'ticket_impreso', payload: { practica: true, ticket_id: 't1', folio: 'P-000001', copia: 1 }, at: '2026-12-21T09:30:00-06:00' },
      { kind: 'ticket_devuelto', payload: { ...t, motivo: 'El cliente lo regresa', autorizacion: 'pin_sin_validar', total_con_impuestos: 22.5, efectivo: 22.5, reembolsos: [{ forma: 'efectivo', importe: 22.5, referencia: null }] }, at: '2026-12-21T10:00:00-06:00' },
    ]);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('cuenta la devolución con su importe y la copia; la impresión original no es excepción', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, { desde: '2026-12-21', hasta: '2026-12-21', warehouse_codes: [SUC] });
    expect(cajeras).toHaveLength(1);
    expect(cajeras[0]).toMatchObject({ tickets: 1, vendido_con_impuestos: 22.5, tickets_devueltos: 1, devuelto_con_impuestos: 22.5, reimpresiones: 1 });
  });

  it('las lista con su folio, su motivo y su número de copia, de la más nueva a la más vieja', async () => {
    const { excepciones } = await actosDeExcepcion(trx, M, { desde: '2026-12-21', hasta: '2026-12-21', warehouse_codes: [SUC] }, 100);
    expect(excepciones.map((x) => [x.kind, x.folio, x.motivo, x.importe_con_impuestos, x.copia ?? null])).toEqual([
      ['ticket_devuelto', 'P-000001', 'El cliente lo regresa', 22.5, null],
      ['ticket_impreso', 'P-000001', null, null, 1],
    ]);
  });

  it('control: otro día no trae nada (ausente = ninguna, no un cero pintado)', async () => {
    const { cajeras } = await excepcionesDeCaja(trx, M, { desde: '2026-12-20', hasta: '2026-12-20', warehouse_codes: [SUC] });
    expect(cajeras).toHaveLength(0);
  });
});
