/**
 * `[PDV.AUT]` AUT.3 R1 — Prueba de INTEGRACIÓN del límite de gaveta vigente. Contra Postgres real, en una transacción
 * que se revierte. Las reglas se siembran con el rol de la migración (R1 no le da INSERT a la app); la lectura corre
 * como `app_runtime`, con RLS.
 *
 * Los valores esperados son los sembrados, escritos a mano. La sucursal es inventada por corrida.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { registrarDispositivo } from './pos-libro';
import { limiteVigente } from './pos-limites';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const VACIA = `IT${randomBytes(3).toString('hex')}`;
const CAJA_1 = randomUUID();
const CAJA_2 = randomUUID();
const CAJA_VACIA = randomUUID();

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.AUT] NO MEDIDO: sin TP_IT_DB el límite de gaveta no corre contra la base.');

suite('[PDV.AUT] límite de gaveta contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  const ids: Record<string, string> = {};

  const regla = async (nombre: string, r: { device?: string; aviso: number; maximo: number; desde: string; hasta?: string }) => {
    const { rows } = await trx.raw(
      `INSERT INTO commercial.pos_cash_limits (tenant_id, warehouse_code, device_id, warn_at, max_at, valid_from, valid_to, set_by, reason)
       VALUES (?, ?, ?, ?, ?, ?::date, ?::date, 'SUPERVISOR', 'prueba') RETURNING id`,
      [M, SUC, r.device ?? null, r.aviso, r.maximo, r.desde, r.hasta ?? null]);
    ids[nombre] = rows[0].id;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const [id, suc, label] of [[CAJA_1, SUC, 'Caja 1'], [CAJA_2, SUC, 'Caja 2'], [CAJA_VACIA, VACIA, 'Caja 1']]) {
      await registrarDispositivo(trx, { tenantId: M, deviceId: id, warehouseCode: suc, label, registradoPor: 'ENCARGADA' });
    }
    // La sucursal: una regla que termina el 20 (exclusivo) y la que la sigue desde el 20.
    await regla('suc_vieja', { aviso: 1000, maximo: 1500, desde: '2026-12-01', hasta: '2026-12-20' });
    await regla('suc_nueva', { aviso: 2000, maximo: 2500, desde: '2026-12-20' });
    // La caja 1 tiene la suya, más alta, desde el 10: gana sobre la de la sucursal.
    await regla('caja_1', { device: CAJA_1, aviso: 3000, maximo: 3500, desde: '2026-12-10' });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const par = async (device: string, fecha: string) => {
    const r = await limiteVigente(trx, M, device, fecha);
    return r && r.limite ? [r.warehouse_code, r.limite.alcance, r.limite.aviso, r.limite.maximo, r.limite.id] : r;
  };

  it('rige la regla de la sucursal; valid_to es exclusivo: el 19 la vieja, el 20 la nueva', async () => {
    expect(await par(CAJA_2, '2026-12-19')).toEqual([SUC, 'sucursal', 1000, 1500, ids['suc_vieja']]);
    expect(await par(CAJA_2, '2026-12-20')).toEqual([SUC, 'sucursal', 2000, 2500, ids['suc_nueva']]);
  });

  it('la regla del equipo gana sobre la de la sucursal, y sólo para ese equipo', async () => {
    expect(await par(CAJA_1, '2026-12-09')).toEqual([SUC, 'sucursal', 1000, 1500, ids['suc_vieja']]);
    expect(await par(CAJA_1, '2026-12-10')).toEqual([SUC, 'caja', 3000, 3500, ids['caja_1']]);
    expect(await par(CAJA_1, '2026-12-25')).toEqual([SUC, 'caja', 3000, 3500, ids['caja_1']]);
    expect(await par(CAJA_2, '2026-12-25')).toEqual([SUC, 'sucursal', 2000, 2500, ids['suc_nueva']]);
  });

  it('la respuesta completa dice su vigencia en fechas de México', async () => {
    expect(await limiteVigente(trx, M, CAJA_2, '2026-12-15')).toEqual({
      warehouse_code: SUC,
      limite: { id: ids['suc_vieja'], aviso: 1000, maximo: 1500, moneda: 'MXN', alcance: 'sucursal', vigente_desde: '2026-12-01', vigente_hasta: '2026-12-20' },
    });
  });

  it('sin regla: limite null (no un número inventado); antes de la primera regla, tampoco', async () => {
    expect(await limiteVigente(trx, M, CAJA_VACIA, '2026-12-15')).toEqual({ warehouse_code: VACIA, limite: null });
    expect(await limiteVigente(trx, M, CAJA_2, '2026-11-30')).toEqual({ warehouse_code: SUC, limite: null });
  });

  it('una caja que no está registrada: null', async () => {
    expect(await limiteVigente(trx, M, randomUUID(), '2026-12-15')).toBeNull();
  });

  it('NEGATIVA: con la sesión de otro tenant no se ve ni la caja ni su regla', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect(await limiteVigente(sp, M, CAJA_2, '2026-12-15')).toBeNull();
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect((await limiteVigente(sp, M, CAJA_2, '2026-12-15'))?.limite?.aviso).toBe(1000); // el control
    });
  });

  it('NEGATIVA: en R1 la app sólo lee — no puede dar de alta, cambiar ni borrar una regla', async () => {
    const intento = (sql: string, b: unknown[]) => trx.transaction(async (sp) => { await sp.raw(sql, b as never); });
    await expect(intento(
      `INSERT INTO commercial.pos_cash_limits (tenant_id, warehouse_code, warn_at, max_at, valid_from, set_by, reason)
       VALUES (?, ?, 1, 2, '2030-01-01', 'X', 'X')`, [M, SUC])).rejects.toMatchObject({ code: '42501' });
    await expect(intento(`UPDATE commercial.pos_cash_limits SET warn_at = 1 WHERE id = ?`, [ids['suc_nueva']])).rejects.toMatchObject({ code: '42501' });
    await expect(intento(`DELETE FROM commercial.pos_cash_limits WHERE id = ?`, [ids['suc_nueva']])).rejects.toMatchObject({ code: '42501' });
    expect(await par(CAJA_2, '2026-12-25')).toEqual([SUC, 'sucursal', 2000, 2500, ids['suc_nueva']]); // el control: sigue ahí
  });

  it('NEGATIVA: dos reglas encimadas para la misma sucursal no entran (EXCLUDE); una de equipo sí convive', async () => {
    await trx.transaction(async (sp) => {
      await sp.raw('RESET ROLE');
      await expect(sp.transaction(async (s2) => {
        await s2.raw(
          `INSERT INTO commercial.pos_cash_limits (tenant_id, warehouse_code, warn_at, max_at, valid_from, set_by, reason)
           VALUES (?, ?, 5, 6, '2026-12-25', 'X', 'X')`, [M, SUC]);
      })).rejects.toMatchObject({ code: '23P01' });
      // El control: la misma fecha para la caja 2 (otro alcance) sí entra.
      await sp.raw(
        `INSERT INTO commercial.pos_cash_limits (tenant_id, warehouse_code, device_id, warn_at, max_at, valid_from, set_by, reason)
         VALUES (?, ?, ?, 5, 6, '2026-12-25', 'X', 'X')`, [M, SUC, CAJA_2]);
      expect((await limiteVigente(sp, M, CAJA_2, '2026-12-25'))?.limite?.aviso).toBe(5);
      await sp.raw('SET LOCAL ROLE app_runtime');
      throw new Error('revertir');
    }).catch((e) => { if (String(e?.message) !== 'revertir') throw e; });
    expect(await par(CAJA_2, '2026-12-25')).toEqual([SUC, 'sucursal', 2000, 2500, ids['suc_nueva']]);
  });
});
