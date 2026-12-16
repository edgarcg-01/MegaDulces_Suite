/**
 * ⭐ `[ICR.R6c]` (D43, Edgar 2026-12-16) — **Un inventario real se abre sólo donde está encendido**, contra Postgres
 * real, con el servicio de verdad y su migración, en una transacción que se revierte.
 *
 *  1. CONTROL: una sucursal que el interruptor no conoce abre un real (el candado no aplica).
 *  2. ⛔ La migración deja la sucursal APAGADA: abrir un real da 409 `INVENTARIO_REAL_APAGADO` y no deja folio.
 *  3. CONTROL: en la misma sucursal apagada, un cíclico sí se abre.
 *  4. ⛔ Encender pide el porqué; con él queda encendido, con quién, y el real se abre.
 *  5. Apagar lo vuelve a frenar.
 *  6. ⛔ Una sucursal conocida SIN renglón de inventario real está apagada (falla cerrada).
 *  7. ⛔ Una sucursal que el interruptor no conoce no se enciende: ahí no hay nada que encender.
 *  8. Con el rol de la app (`app_runtime`), no como superusuario (ley 8): lee el apagado, enciende, y el real se abre.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { asegurarVistasDelCorte } from './libro-del-corte.arnes-it';
import { CODIGO_INVENTARIO_REAL_APAGADO, TIPO_INVENTARIO_REAL } from './inventario-real';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const MIG = '../../../../../database/migrations-newdb/20261216130113_icr_r6c_interruptor_inventario_real.js';
const suite = baseRealDisponible('el interruptor del inventario real no se ejerce contra base real', '[ICR.R6c]').medir ? describe : describe.skip;

suite('[ICR.R6c] el inventario real se abre sólo donde está encendido (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  let uid = '';
  let marca = '';
  /** Tres claves de dos dígitos libres en esta base: conocida (con renglón de escritor), conocida sin él, y desconocida. */
  let CONOCIDA = '';
  let SIN_RENGLON = '';
  let DESCONOCIDA = '';

  const enSavepoint = (comoApp: boolean) => ({
    run: <T>(fn: (t: Knex.Transaction) => Promise<T>) =>
      trx.transaction(async (sp) => {
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        if (comoApp) await sp.raw(`SET LOCAL ROLE app_runtime`);
        try { return await fn(sp); } finally { if (comoApp) await sp.raw(`RESET ROLE`).catch(() => undefined); }
      }),
  });
  const ctx = () => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-r6c' }) });
  const servicio = (comoApp = false) => new InventoryCountService(enSavepoint(comoApp) as never, ctx() as never, { emitFolioEvent: () => undefined } as never);

  /**
   * Un almacén de esa sucursal, con un producto en el libro. `kepler_code` es único por almacén: cada uno lleva la clave
   * de una ruta de esa sucursal (`79-XXXX`), que la regla lee como la 79, igual que `01-002` es de la 01.
   */
  async function almacen(suc: string): Promise<{ id: string; producto: string }> {
    const k = s();
    const kc = `${suc}-${k}`.slice(0, 10);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R6C-${k}`, name: `ICR.R6c ${k}`, kepler_code: kc }).returning('id');
    const sku = `R6${s()}`.slice(0, 20);
    const [p] = await trx('catalog.products').insert({ tenant_id: M, brand_id: marca, nombre: `ICR.R6c ${sku}`, sku }).returning('id');
    await trx('kepler_ods.kdil').insert({ sucursal: kc, c1: kc, c2: 0, c3: sku, c4: 7, c8: 0, c9: 0, c6: trx.fn.now(), c7: trx.fn.now() });
    await trx('kepler_ods.kdii').insert({ sucursal: kc, c1: sku, c11: 'PZA', c83: 'CJA', c84: 24, c77: '10', c79: 240 });
    return { id: w.id as string, producto: p.id as string };
  }
  const abrirReal = (wh: string, comoApp = false) =>
    servicio(comoApp).openCount({ warehouse_id: wh, type: 'full', blind_double_count: false, recount_threshold_pct: 0, recount_threshold_ack: true } as never);
  const rechazo = (p: Promise<unknown>) => p.then(() => null, (e: any) => ({ status: e?.getStatus?.(), code: e?.getResponse?.()?.code, message: String(e?.getResponse?.()?.message ?? e?.message) }));
  const folios = async (wh: string) => Number((await trx('commercial.inventory_counts').where({ warehouse_id: wh }).count<{ n: string }[]>('* as n'))[0].n);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    await asegurarVistasDelCorte(trx);
    const libres: string[] = [];
    for (let i = 79; i >= 40 && libres.length < 3; i--) {
      const c = String(i);
      const o = (await trx.raw(
        `SELECT EXISTS (SELECT 1 FROM commercial.warehouses WHERE kepler_code = ? OR code = ?)
             OR EXISTS (SELECT 1 FROM commercial.kepler_push_switch WHERE sucursal = ?)
             OR EXISTS (SELECT 1 FROM kepler_ods.kdil WHERE sucursal = ?) AS o`, [c, c, c, c])).rows[0].o;
      if (!o) libres.push(c);
    }
    if (libres.length < 3) throw new Error('No hay tres claves de sucursal libres en la base local.');
    [CONOCIDA, SIN_RENGLON, DESCONOCIDA] = libres;
    // La sucursal conocida tiene su renglón del escritor de inventario, como las nueve de prod: la migración la copia.
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: CONOCIDA, tipo: 'inventario_fisico', encendida: false, nota: 'ICR.R6c prueba' });
    const m = createRequire(__filename)(resolvePath(__dirname, MIG)) as { up: (k: Knex) => Promise<void> };
    await m.up(trx);
    // La conocida SIN renglón de inventario real: otro tipo, puesto DESPUÉS de la migración (que no la copia).
    await trx('commercial.kepler_push_switch').insert({ tenant_id: M, sucursal: SIN_RENGLON, tipo: 'inventario_fisico', encendida: false, nota: 'ICR.R6c prueba' });
    const [u] = await trx('identity.users').insert({ tenant_id: M, username: `r6c_${s().toLowerCase()}`, nombre: 'R6c', password_hash: 'x', role_name: 'admin' }).returning('id');
    uid = u.id as string;
    const [b] = await trx('catalog.brands').insert({ tenant_id: M, nombre: 'ICR.R6c marca' }).returning('id');
    marca = b.id as string;
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1 · CONTROL: una sucursal que el interruptor no conoce abre un real', async () => {
    const w = await almacen(DESCONOCIDA);
    expect((await servicio().inventarioReal(w.id)).estado).toBe('no_aplica');
    const f = await abrirReal(w.id);
    expect(f.status).toBe('counting');
  });

  it('2 · ⛔ la migración la deja APAGADA: un real da 409 INVENTARIO_REAL_APAGADO y no deja folio', async () => {
    const fila = await trx('commercial.kepler_push_switch').where({ tenant_id: M, sucursal: CONOCIDA, tipo: TIPO_INVENTARIO_REAL }).first();
    expect(fila).toMatchObject({ encendida: false });
    const w = await almacen(CONOCIDA);
    expect((await servicio().inventarioReal(w.id)).estado).toBe('apagado');
    const e = await rechazo(abrirReal(w.id));
    expect(e).toMatchObject({ status: 409, code: CODIGO_INVENTARIO_REAL_APAGADO });
    expect(e?.message).toContain('folio de prueba');
    expect(await folios(w.id)).toBe(0);
  });

  it('3 · CONTROL: en la sucursal apagada, un cíclico sí se abre', async () => {
    const w = await almacen(CONOCIDA);
    const f = await servicio().openCount({ warehouse_id: w.id, type: 'cycle', product_ids: [w.producto], freeze_movements: false, recount_threshold_pct: 5 } as never);
    expect(f.status).toBe('counting');
  });

  it('4 · ⛔ encender pide el porqué; con él queda encendido, con quién, y el real se abre', async () => {
    const w = await almacen(CONOCIDA);
    expect(await rechazo(servicio().cambiarInventarioReal(w.id, { encendida: true }))).toMatchObject({ status: 400 });
    expect(await rechazo(servicio().cambiarInventarioReal(w.id, { encendida: true, nota: '   ' }))).toMatchObject({ status: 400 });
    const r = await servicio().cambiarInventarioReal(w.id, { encendida: true, nota: 'Simulacro aprobado (prueba)' });
    expect(r).toMatchObject({ sucursal: CONOCIDA, estado: 'encendido', nota: 'Simulacro aprobado (prueba)' });
    expect(r.updated_by).toMatch(/^r6c_/);
    const f = await abrirReal(w.id);
    expect(f.status).toBe('counting');
  });

  it('5 · apagar lo vuelve a frenar', async () => {
    const w = await almacen(CONOCIDA);
    await servicio().cambiarInventarioReal(w.id, { encendida: true, nota: 'Simulacro aprobado (prueba)' });
    const r = await servicio().cambiarInventarioReal(w.id, { encendida: false });
    expect(r.estado).toBe('apagado');
    expect(await rechazo(abrirReal(w.id))).toMatchObject({ status: 409, code: CODIGO_INVENTARIO_REAL_APAGADO });
  });

  it('6 · ⛔ una sucursal conocida SIN renglón de inventario real está apagada (falla cerrada)', async () => {
    const w = await almacen(SIN_RENGLON);
    expect((await servicio().inventarioReal(w.id)).estado).toBe('apagado');
    expect(await rechazo(abrirReal(w.id))).toMatchObject({ status: 409, code: CODIGO_INVENTARIO_REAL_APAGADO });
  });

  it('7 · ⛔ una sucursal que el interruptor no conoce no se enciende', async () => {
    const w = await almacen(DESCONOCIDA);
    expect(await rechazo(servicio().cambiarInventarioReal(w.id, { encendida: true, nota: 'x' }))).toMatchObject({ status: 400 });
    const filas = await trx('commercial.kepler_push_switch').where({ sucursal: DESCONOCIDA });
    expect(filas).toHaveLength(0);
  });

  it('8 · con el rol de la app (app_runtime): lee el apagado, enciende, y el real se abre', async () => {
    const w = await almacen(CONOCIDA);
    await servicio().cambiarInventarioReal(w.id, { encendida: false });
    expect((await servicio(true).inventarioReal(w.id)).estado).toBe('apagado');
    expect(await rechazo(abrirReal(w.id, true))).toMatchObject({ status: 409, code: CODIGO_INVENTARIO_REAL_APAGADO });
    const r = await servicio(true).cambiarInventarioReal(w.id, { encendida: true, nota: 'Simulacro aprobado (como la app)' });
    expect(r.estado).toBe('encendido');
    const f = await abrirReal(w.id, true);
    expect(f.status).toBe('counting');
  });
});
