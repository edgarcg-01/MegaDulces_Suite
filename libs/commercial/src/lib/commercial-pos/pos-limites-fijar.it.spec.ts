/**
 * `[PDV.AUT]` AUT.3 R2 — Prueba de INTEGRACIÓN de fijar y quitar el límite de gaveta. Contra Postgres real, en una
 * transacción que se revierte, y como `app_runtime` (con RLS y con los permisos de columna de la migración R2): lo que la
 * app de verdad puede hacer, no lo que puede el dueño de la tabla.
 *
 * Los valores esperados son los que se fijan aquí, escritos a mano. Las sucursales son inventadas por corrida y los días
 * son futuros (`hoy` es un parámetro), así que no chocan con nada de la base.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { darDeBajaDispositivo, registrarDispositivo } from './pos-libro';
import { fijarLimite, limiteVigente, quitarLimite, reglasDeSucursales, sucursalDeRegla } from './pos-limites';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = `IT${randomBytes(3).toString('hex')}`;
const OTRA = `IT${randomBytes(3).toString('hex')}`;
const CAJA_1 = randomUUID();
const CAJA_2 = randomUUID();
const CAJA_BAJA = randomUUID();
const CAJA_OTRA = randomUUID();
const D1 = '2027-03-01';
const D2 = '2027-03-02';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[PDV.AUT] NO MEDIDO: sin TP_IT_DB fijar el límite de gaveta no corre contra la base.');

suite('[PDV.AUT] AUT.3 R2 fijar y quitar el límite de gaveta, como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  const fijar = (over: Record<string, unknown>, hoy = D1) => fijarLimite(trx, {
    tenantId: M, id: randomUUID(), warehouseCode: SUC, deviceId: null, aviso: 1000, maximo: 1500,
    motivo: 'prueba', quien: 'SUPERVISOR', hoy, ...over,
  });
  /** El error de un intento, en un savepoint: un error de Postgres aborta la transacción entera si no. */
  const falla = async (fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<{ status?: number; code?: string; message?: string } | null> => {
    try { await trx.transaction(async (sp) => { await fn(sp); }); } catch (e) {
      const x = e as { getStatus?: () => number; code?: string; message?: string };
      return { status: x.getStatus?.(), code: x.code, message: x.message };
    }
    return null;
  };
  const rige = async (device: string, fecha: string) => {
    const r = await limiteVigente(trx, M, device, fecha);
    return r?.limite ? [r.limite.alcance, r.limite.aviso, r.limite.maximo] : null;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const [id, suc, label] of [[CAJA_1, SUC, 'Caja 1'], [CAJA_2, SUC, 'Caja 2'], [CAJA_BAJA, SUC, 'Caja 3'], [CAJA_OTRA, OTRA, 'Caja 1']]) {
      await registrarDispositivo(trx, { tenantId: M, deviceId: id, warehouseCode: suc, label, registradoPor: 'ENCARGADA' });
    }
    await darDeBajaDispositivo(trx, { tenantId: M, deviceId: CAJA_BAJA, motivo: 'prueba', porQuien: 'ENCARGADA' });
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('sin regla, la caja no tiene límite; al fijar la de la sucursal, rige para sus cajas desde hoy', async () => {
    expect(await rige(CAJA_1, D1)).toBeNull();
    const r = await fijar({ aviso: 1000, maximo: 1500 });
    expect(r).toMatchObject({ nuevo: true, reemplazo: null, regla: { aviso: 1000, maximo: 1500, estado: 'rige', vigente_desde: D1, vigente_hasta: null, device_id: null, caja: null, fijada_por: 'SUPERVISOR' } });
    expect(await rige(CAJA_1, D1)).toEqual(['sucursal', 1000, 1500]);
    expect(await rige(CAJA_2, D1)).toEqual(['sucursal', 1000, 1500]);
    expect(await rige(CAJA_OTRA, D1)).toBeNull(); // el control: otra sucursal no la toma
  });

  it('el mismo envío dos veces guarda una sola regla; el mismo id con otros datos se rechaza', async () => {
    const id = randomUUID();
    const a = await fijar({ id, deviceId: CAJA_2, aviso: 500, maximo: 900 });
    const b = await fijar({ id, deviceId: CAJA_2, aviso: 500, maximo: 900 });
    expect(a.nuevo).toBe(true);
    expect(b).toMatchObject({ nuevo: false, regla: { id } });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.pos_cash_limits WHERE id = ?`, [id]);
    expect(rows[0].n).toBe(1);
    expect(await falla(() => fijar({ id, deviceId: CAJA_2, aviso: 600, maximo: 900 }))).toMatchObject({ status: 409 });
  });

  it('cambiarla el mismo día ANULA la anterior (nunca rigió sola); fijar lo mismo que rige se rechaza', async () => {
    expect(await falla(() => fijar({ aviso: 1000, maximo: 1500 }))).toMatchObject({ status: 409 });
    const antes = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D1)).sucursales[0].reglas
      .find((r) => !r.device_id && r.estado === 'rige');
    const r = await fijar({ aviso: 1100, maximo: 1600, motivo: 'error de dedo' });
    expect(r.reemplazo).toEqual({ id: antes?.id, estado: 'anulada' });
    expect(await rige(CAJA_1, D1)).toEqual(['sucursal', 1100, 1600]);
    const anulada = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D1)).sucursales[0].reglas
      .find((x) => x.id === antes?.id);
    expect(anulada).toMatchObject({ estado: 'anulada', anulada_por: 'SUPERVISOR', motivo_anulacion: 'Se cambió el mismo día: error de dedo', vigente_hasta: null });
  });

  it('cambiarla otro día TERMINA la anterior ese día: el día anterior rige la vieja, desde ese día la nueva', async () => {
    const r = await fijar({ aviso: 2000, maximo: 3000 }, D2);
    expect(r.reemplazo?.estado).toBe('termino');
    expect(await rige(CAJA_1, D1)).toEqual(['sucursal', 1100, 1600]);
    expect(await rige(CAJA_1, D2)).toEqual(['sucursal', 2000, 3000]);
    const vieja = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D2)).sucursales[0].reglas
      .find((x) => x.id === r.reemplazo?.id);
    expect(vieja).toMatchObject({ estado: 'termino', vigente_hasta: D2, terminada_por: 'SUPERVISOR' });
  });

  it('la regla de una caja gana sólo para esa caja; quitarla la regresa a la de su sucursal', async () => {
    // CAJA_2 trae la suya desde la prueba del envío repetido (500/900, del día 1).
    expect(await rige(CAJA_2, D2)).toEqual(['caja', 500, 900]);
    expect(await rige(CAJA_1, D2)).toEqual(['sucursal', 2000, 3000]);
    const suya = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D2)).sucursales[0].reglas
      .find((x) => x.device_id === CAJA_2 && x.estado === 'rige');
    expect(suya?.caja).toBe('Caja 2');
    const q = await quitarLimite(trx, { tenantId: M, id: suya!.id, motivo: 'ya no hace falta', quien: 'DIRECCION', hoy: D2 });
    expect(q).toEqual({ regla: null, reemplazo: { id: suya!.id, estado: 'termino' }, nuevo: true });
    expect(await rige(CAJA_2, D2)).toEqual(['sucursal', 2000, 3000]);
    expect(await rige(CAJA_2, D1)).toEqual(['caja', 500, 900]); // el día anterior sigue siendo el que fue
    expect(await falla(() => quitarLimite(trx, { tenantId: M, id: suya!.id, motivo: 'otra vez', quien: 'DIRECCION', hoy: D2 })))
      .toMatchObject({ status: 409 });
  });

  it('NEGATIVA: una caja de otra sucursal, una dada de baja o una que no existe no reciben regla', async () => {
    expect(await falla(() => fijar({ deviceId: CAJA_OTRA }))).toMatchObject({ status: 400 });
    expect(await falla(() => fijar({ deviceId: CAJA_BAJA }))).toMatchObject({ status: 409 });
    expect(await falla(() => fijar({ deviceId: randomUUID() }))).toMatchObject({ status: 400 });
  });

  it('NEGATIVA: montos imposibles se rechazan antes de llegar a la base', async () => {
    expect(await falla(() => fijar({ aviso: 1500, maximo: 1500 }))).toMatchObject({ status: 400 });
    expect(await falla(() => fijar({ aviso: 0, maximo: 10 }))).toMatchObject({ status: 400 });
    expect(await falla(() => fijar({ aviso: 10.005, maximo: 20 }))).toMatchObject({ status: 400 });
    expect(await falla(() => fijar({ aviso: 10, maximo: 20, motivo: '  ' }))).toMatchObject({ status: 400 });
    // Postel: «1,250.50» con coma y signo se entiende.
    const r = await fijar({ deviceId: CAJA_1, aviso: '$1,250.50', maximo: '2,000' });
    expect(r.regla).toMatchObject({ aviso: 1250.5, maximo: 2000 });
  });

  it('la lista trae sólo las cajas vivas y las reglas de la sucursal pedida, la más nueva primero', async () => {
    const r = await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }, { value: OTRA, label: 'Otra' }], D2);
    expect(r.fecha).toBe(D2);
    const [suc, otra] = r.sucursales;
    expect(suc.cajas.map((c) => c.label)).toEqual(['Caja 1', 'Caja 2']);
    expect(otra).toEqual({ warehouse_code: OTRA, nombre: 'Otra', cajas: [{ device_id: CAJA_OTRA, label: 'Caja 1' }], reglas: [] });
    const fechas = suc.reglas.map((x) => x.fijada_el);
    expect([...fechas].sort().reverse()).toEqual(fechas);
    expect(suc.reglas.filter((x) => x.estado === 'rige').length).toBe(2); // la de la sucursal y la de la caja 1
  });

  it('NEGATIVA: la app no puede reabrir una regla terminada (la base lo frena aunque tenga la columna)', async () => {
    const terminada = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D2)).sucursales[0].reglas
      .find((x) => x.estado === 'termino');
    expect(await falla((sp) => sp.raw(`UPDATE commercial.pos_cash_limits SET valid_to = NULL WHERE id = ?`, [terminada!.id])))
      .toMatchObject({ code: '55000' });
    expect(await falla((sp) => sp.raw(`UPDATE commercial.pos_cash_limits SET max_at = 1 WHERE id = ?`, [terminada!.id])))
      .toMatchObject({ code: '42501' });
  });

  it('NEGATIVA: con la sesión de otro tenant no se ve la regla, no se quita y no se puede fijar', async () => {
    const una = (await reglasDeSucursales(trx, M, [{ value: SUC, label: 'Prueba' }], D2)).sucursales[0].reglas[0];
    await trx.transaction(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect(await sucursalDeRegla(sp, M, una.id)).toBeNull();
      expect((await reglasDeSucursales(sp, M, [{ value: SUC, label: 'Prueba' }], D2)).sucursales[0].reglas).toEqual([]);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      expect(await sucursalDeRegla(sp, M, una.id)).toBe(SUC); // el control
      throw new Error('revertir');
    }).catch((e) => { if (String(e?.message) !== 'revertir') throw e; });
    const ajeno = await falla(async (sp) => {
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      await fijarLimite(sp, { tenantId: M, id: randomUUID(), warehouseCode: OTRA, deviceId: null, aviso: 1, maximo: 2, motivo: 'x', quien: 'X', hoy: D1 });
    });
    expect(ajeno?.code).toBe('42501'); // RLS: el WITH CHECK de la política
  });
});
