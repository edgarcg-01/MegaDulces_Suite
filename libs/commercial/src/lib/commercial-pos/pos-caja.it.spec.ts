/**
 * `[PDV.R0b]` Prueba de INTEGRACIÓN de los actos de la caja que R0 no tenía: darla de baja, leer su sucursal y listar
 * las cajas de una sucursal. Contra Postgres real, como `app_runtime`, en una transacción que se revierte.
 *
 * Los valores esperados salen de lo que la prueba registra y sube, no del código que se prueba. La sucursal es un código
 * inventado por corrida, para que la lista no cuente cajas de nadie más.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { PROTOCOLO_CAJA_VERSION, textoParaHuella, type EventoCaja, type EventoSinHuella } from '@megadulces/contracts/pos/protocolo-caja';
import { darDeBajaDispositivo, huellaDe, ingerirLoteCaja, listarDispositivos, registrarDispositivo, sucursalDeCaja } from './pos-libro';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.R0b] NO MEDIDO: sin TP_IT_DB la prueba de la baja y la lista de cajas no corre.');

async function status(trx: Knex.Transaction, fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<number | string> {
  try {
    await trx.transaction(async (sp) => { await fn(sp); });
    return 200;
  } catch (e) {
    const x = e as { getStatus?: () => number; code?: string; message: string };
    return typeof x.getStatus === 'function' ? x.getStatus() : (x.code ?? x.message);
  }
}

function evento(deviceId: string, seq: number, prev: string | null): EventoCaja {
  const e: EventoSinHuella = {
    v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq, kind: 'renglon_agregado',
    occurred_at: `2026-12-01T11:0${seq}:00-06:00`, warehouse_code: SUC, actor: 'CAJERA1', authorized_by: null,
    payload: { n: seq }, prev_hash: prev,
  };
  return { ...e, hash: huellaDe(textoParaHuella(e)) };
}

suite('[PDV.R0b] baja y lista de cajas contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const viva = randomUUID();
  const otra = randomUUID();
  const fuera = randomUUID();
  const reg = (deviceId: string, label: string, suc = SUC) =>
    registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: suc, label, registradoPor: 'ENCARGADA' });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await reg(viva, 'Caja B');
    await reg(otra, 'Caja A');
    await reg(fuera, 'Caja de otra sucursal', 'IT-otra');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('control: una sucursal sin cajas da lista vacía', async () => {
    expect(await listarDispositivos(trx, M, 'IT-nada')).toEqual([]);
  });

  it('la lista trae sólo las cajas de esa sucursal, ordenadas por nombre, con lo que llevan subido', async () => {
    const e1 = evento(viva, 1, null);
    const e2 = evento(viva, 2, e1.hash);
    const r = await ingerirLoteCaja(trx, { tenantId: M, deviceId: viva, eventos: [e1, e2], subidoPor: 'CAJERA1' });
    expect(r.resultados.map((x) => x.estado)).toEqual(['nuevo', 'nuevo']);
    const l = await listarDispositivos(trx, M, SUC);
    expect(l.map((c) => [c.label, c.eventos, c.max])).toEqual([['Caja A', 0, 0], ['Caja B', 2, 2]]);
    expect(l[1].ultimo_evento_at).toBe(new Date('2026-12-01T11:02:00-06:00').toISOString());
    expect(l[1].ultima_llegada_at).not.toBeNull();
    expect(l[0]).toMatchObject({ ultimo_evento_at: null, ultima_llegada_at: null, retired_at: null });
  });

  it('la sucursal de una caja sale de la base; una caja que no existe da null', async () => {
    expect(await sucursalDeCaja(trx, M, viva)).toBe(SUC);
    expect(await sucursalDeCaja(trx, M, randomUUID())).toBeNull();
    expect(await status(trx, (sp) => sucursalDeCaja(sp, M, 'no-es-uuid'))).toBe(400);
  });

  it('dar de baja: sin motivo 400; una caja que no existe 404; la baja guarda quién y por qué; repetirla 409', async () => {
    expect(await status(trx, (sp) => darDeBajaDispositivo(sp, { tenantId: M, deviceId: otra, motivo: '  ', porQuien: 'ENCARGADA' }))).toBe(400);
    expect(await status(trx, (sp) => darDeBajaDispositivo(sp, { tenantId: M, deviceId: randomUUID(), motivo: 'x', porQuien: 'ENCARGADA' }))).toBe(404);
    const b = await darDeBajaDispositivo(trx, { tenantId: M, deviceId: otra, motivo: 'se quemó la fuente', porQuien: 'ENCARGADA' });
    expect(Number.isNaN(Date.parse(b.retired_at))).toBe(false);
    expect(await status(trx, (sp) => darDeBajaDispositivo(sp, { tenantId: M, deviceId: otra, motivo: 'otra vez', porQuien: 'ENCARGADA' }))).toBe(409);
    const fila = await trx('commercial.pos_devices').where({ id: otra }).first('retired_by', 'retired_reason');
    expect(fila).toEqual({ retired_by: 'ENCARGADA', retired_reason: 'se quemó la fuente' });
  });

  it('la caja dada de baja sigue en la lista, al final, con su baja', async () => {
    const l = await listarDispositivos(trx, M, SUC);
    expect(l.map((c) => [c.label, c.retired_at !== null])).toEqual([['Caja B', false], ['Caja A', true]]);
    expect(l[1]).toMatchObject({ retired_by: 'ENCARGADA', retired_reason: 'se quemó la fuente' });
  });

  it('NEGATIVA: la app no cambia la sucursal de una caja ni la borra (42501); sí marca su baja (el control)', async () => {
    // El endpoint verifica el alcance con la sucursal GUARDADA: si la app pudiera reescribirla, el alcance no valdría.
    expect(await status(trx, (sp) => sp('commercial.pos_devices').where({ id: viva }).update({ warehouse_code: 'IT-otra' }))).toBe('42501');
    expect(await status(trx, (sp) => sp('commercial.pos_devices').where({ id: viva }).update({ label: 'otro nombre' }))).toBe('42501');
    expect(await status(trx, (sp) => sp('commercial.pos_devices').where({ id: viva }).del())).toBe('42501');
    expect(await status(trx, (sp) => sp('commercial.pos_events').where({ device_id: viva }).update({ actor: 'OTRA' }))).toBe('42501');
    expect(await status(trx, (sp) => sp('commercial.pos_devices').where({ id: fuera })
      .update({ retired_at: sp.raw('now()'), retired_by: 'ENCARGADA', retired_reason: 'control' }))).toBe(200);
    expect(await sucursalDeCaja(trx, M, viva)).toBe(SUC);
  });

  it('una caja dada de baja no se revive registrándola (409), ni cambia de sucursal', async () => {
    expect(await status(trx, (sp) => registrarDispositivo(sp, { tenantId: M, deviceId: otra, warehouseCode: SUC, label: 'Caja A', registradoPor: 'ENCARGADA' }))).toBe(409);
  });
});
