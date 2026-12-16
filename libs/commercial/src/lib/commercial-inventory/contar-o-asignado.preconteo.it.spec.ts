/**
 * ⭐ `[ICR.R5a]` (D40, Edgar 2026-12-16) — **En preconteo, estar asignado abre «Contar»**, contra Postgres real.
 *
 * Un 13+13 en preconteo nace `open` y se cuenta (la bodega reservada). `myCountingFolios` lo listaba desde
 * `[ICR.PB.4]`, pero `ContarOAsignadoGuard` sólo aceptaba `counting`/`review`: quien estaba asignado sin la clave
 * CONTAR caía en «Sin acceso», y el supervisor del folio no podía reabrir un anaquel. Aquí, con el SQL real:
 *
 *  1. el contador asignado SIN la clave pasa a su folio en preconteo, con `:id` y sin él (`mine`, `resolve`);
 *  2. el supervisor del folio pasa a `rack/reopen` (el handler REAL, con su marca `@PapelesDelFolio('supervisor')`);
 *  3. ⛔ quien no está en el equipo no pasa;
 *  4. ⛔ un folio `open` que NO es 13+13 no abre (el preconteo es sólo del 13+13);
 *  5. ⛔ la asignación a un folio cancelado no abre, ni la de un folio abre otro (`:id` ajeno);
 *  6. CONTROL: un folio contando sigue abriendo a su contador, como siempre.
 *
 * ⛔ Sólo base LOCAL (`TP_IT_DB`), verificada por `system_identifier`. Sin la variable se salta y lo DICE.
 */
import { ForbiddenException } from '@nestjs/common';
import knexFactory, { type Knex } from 'knex';
import { ContarOAsignadoGuard } from './contar-o-asignado.guard';
import { InventoryRackQueueController } from './inventory-rack-queue.controller';
import { folioEnEstado } from './folio-en-estado.arnes-it';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const SID_PROD = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) process.stderr.write('[ICR.R5a] NO MEDIDO: sin TP_IT_DB la entrada al preconteo no se ejerce contra base real.\n');

suite('[ICR.R5a] la asignación abre «Contar» también en preconteo (Postgres real, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let n = 0;
  const s = () => `${(++n).toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
  const U: Record<string, string> = {};
  const F: Record<string, string> = {};

  /** Una persona SIN la clave CONTAR: el guard no tiene cache, así que lee estos permisos. */
  const usuario = (p: string) => ({ sub: U[p], tenant_id: M, role_name: 'promotor', username: `r5a_${p}`, permissions: {} });
  const http = (user: unknown, o: { id?: string; handler?: () => unknown } = {}) => {
    const request = { user, params: o.id ? { id: o.id } : {}, method: 'POST', url: '/x' };
    return {
      getType: () => 'http',
      getHandler: () => o.handler ?? (() => undefined),
      getClass: () => InventoryRackQueueController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as never;
  };
  const guard = () => new ContarOAsignadoGuard(trx as never, undefined);
  const reopen = (InventoryRackQueueController.prototype as any).reopen as () => unknown;

  async function persona(corto: string): Promise<void> {
    const [u] = await trx('identity.users')
      .insert({ tenant_id: M, username: `r5a_${corto}_${s().toLowerCase()}`, nombre: `ICR.R5a ${corto}`, password_hash: 'x', role_name: 'admin' })
      .returning('id');
    U[corto] = u.id as string;
  }

  async function folio(clave: string, status: string, trece: boolean): Promise<void> {
    const x = s();
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: `R5A-${x}`, name: `ICR.R5a ${x}`, kepler_code: `R5${x}`.slice(0, 10) }).returning('id');
    F[clave] = await folioEnEstado(trx, {
      tenant_id: M, warehouse_id: w.id, folio: `INV-R5A-${x}`, type: 'full', status, freeze_movements: false,
      ...(trece ? { method: 'trece_mas_trece', blind_double_count: false, method_params: {}, sample_seed: `r5a-${x}` } : {}),
    });
  }

  const asignar = (clave: string, p: string, role: 'counter' | 'supervisor') =>
    trx('commercial.inventory_count_assignments').insert({ tenant_id: M, count_id: F[clave], user_id: U[p], assignment_role: role });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid === SID_PROD) throw new Error('⛔ TP_IT_DB apunta a PRODUCCIÓN. Abortado.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    for (const p of ['c1', 'sup', 'ajeno', 'c2', 'c3']) await persona(p);
    await folio('pre', 'open', true); // 13+13 en preconteo
    await folio('dv', 'open', false); // dos vueltas, abierto
    await folio('cancelado', 'cancelled', true);
    await folio('contando', 'counting', false);
    await asignar('pre', 'c1', 'counter');
    await asignar('pre', 'sup', 'supervisor');
    await asignar('dv', 'c2', 'counter');
    await asignar('cancelado', 'c3', 'counter');
    await asignar('contando', 'c3', 'counter');
  });

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('1. el contador asignado SIN la clave entra a su folio en preconteo, con :id y sin él (mine, resolve)', async () => {
    await expect(guard().canActivate(http(usuario('c1'), { id: F.pre }))).resolves.toBe(true);
    await expect(guard().canActivate(http(usuario('c1')))).resolves.toBe(true);
  });

  it('2. el supervisor del folio reabre un anaquel en preconteo (rack/reopen, con su marca real)', async () => {
    await expect(guard().canActivate(http(usuario('sup'), { id: F.pre, handler: reopen }))).resolves.toBe(true);
    // Y un contador no pasa a esa ruta: es del supervisor.
    await expect(guard().canActivate(http(usuario('c1'), { id: F.pre, handler: reopen }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('3. ⛔ quien no está en el equipo no entra al preconteo', async () => {
    await expect(guard().canActivate(http(usuario('ajeno'), { id: F.pre }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard().canActivate(http(usuario('ajeno')))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('4. ⛔ un folio abierto que NO es 13+13 no abre: el preconteo es sólo del 13+13', async () => {
    await expect(guard().canActivate(http(usuario('c2'), { id: F.dv }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard().canActivate(http(usuario('c2')))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('5. ⛔ la asignación de un folio cancelado no abre, ni la de un folio abre otro', async () => {
    await expect(guard().canActivate(http(usuario('c3'), { id: F.cancelado }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard().canActivate(http(usuario('c1'), { id: F.contando }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard().canActivate(http(usuario('c1'), { id: F.dv }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('6. CONTROL: un folio contando sigue abriendo a su contador, como siempre', async () => {
    await expect(guard().canActivate(http(usuario('c3'), { id: F.contando }))).resolves.toBe(true);
  });
});
