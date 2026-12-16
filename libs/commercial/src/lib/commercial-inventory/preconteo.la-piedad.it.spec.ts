/**
 * `[ICR.PB.4]` **El preconteo sobre el almacén REAL de La Piedad Abastos** (código 02), con su mapa y su libro de
 * Kepler de hoy. Lo que la prueba sintética (`preconteo.it.spec.ts`) no puede ver: cuántos anaqueles de ESA tienda
 * son bodega pura, que la cola los reparta a quien tiene la bodega reservada y a nadie más, y cuánto tarda y cuántos
 * renglones toma la foto del corte sobre el libro real.
 *
 * ⛔ Sólo corre contra PRODUCCIÓN y sólo con `TP_IT_PROD_ROLLBACK=revertir` (autorizado por Edgar el 2026-12-07,
 * «yo apruebo que se use prod»). TODO va en UNA transacción que se revierte: el folio, sus personas de prueba, sus
 * capturas y el contador de folios desaparecen; nada sale de la base (el aviso del folio es un doble). Si la tienda
 * ya tiene un folio vivo, la prueba se salta (no se abre un segundo folio encima de uno real). Fuera de horario.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { InventoryCountService } from './inventory-count.service';
import { InventoryRackQueueService } from './inventory-rack-queue.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

/* eslint-disable @typescript-eslint/no-explicit-any */

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const KEPLER = '02';
const MIG = (f: string) => `../../../../../database/migrations-newdb/${f}`;
/**
 * ⛔ Antes, sin la bandera esta suite se saltaba SIN DECIRLO: ni un renglón en la corrida. Ahora declara por
 * stderr qué queda sin medir, y cuando la bandera sí está dice contra qué host va a escribir.
 */
const suite = baseRealDisponible('el preconteo sobre La Piedad real no corre', '[ICR.PB.4]', {
  exigeProdRevertida: true,
}).medir
  ? describe
  : describe.skip;

suite('[ICR.PB.4] preconteo sobre La Piedad REAL (prod, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let wh = '';
  let folio = '';
  let vivo = false;
  const U: Record<'cap' | 'b1' | 'c1', string> = { cap: '', b1: '', c1: '' };
  const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
  const ctx = (uid: string) => ({ requireTenantId: () => M, get: () => ({ tenantId: M, userId: uid, username: 'icr-pb4-lp' }) });
  const svc = (uid: string) => new InventoryCountService(tk as never, ctx(uid) as never, { emitFolioEvent: () => undefined } as never);
  const cola = (uid: string) => new InventoryRackQueueService(tk as never, ctx(uid) as never);
  const medir = async <T>(fn: () => Promise<T>): Promise<[T, number]> => {
    const t0 = Date.now();
    const r = await fn();
    return [r, Date.now() - t0];
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS sid FROM pg_control_system()');
    if (rows[0].sid !== PROD_SYSTEM_ID) throw new Error('Esta prueba es de la tienda REAL: sólo contra producción.');
    trx = await knex.transaction();
    await trx.raw(`SET LOCAL lock_timeout = '3s'`);
    await trx.raw(`SET LOCAL statement_timeout = '90s'`);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    console.log('[ICR.PB.4] contra PRODUCCIÓN (La Piedad real), en una transacción que se REVIERTE al final.');
    const m = createRequire(__filename)(resolvePath(__dirname, MIG('20261207155641_icr_pb4_sello_del_anaquel_preconteo.js'))) as {
      up: (k: Knex) => Promise<void>;
    };
    await m.up(trx);

    wh = (await trx('commercial.warehouses').where({ tenant_id: M, kepler_code: KEPLER }).first('id')).id;
    vivo = !!(await trx('commercial.inventory_counts').where({ warehouse_id: wh }).whereIn('status', ['open', 'counting', 'review']).first('id'));
    const s = Math.random().toString(36).slice(2, 7);
    for (const q of ['cap', 'b1', 'c1'] as const) {
      const [u] = await trx('identity.users')
        .insert({ tenant_id: M, username: `icrpb4lp_${q}_${s}`, nombre: `PB4 LP ${q}`, password_hash: 'x', role_name: 'admin' })
        .returning('id');
      U[q] = u.id;
    }
  }, 180_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('abre en preconteo, reparte SÓLO bodega pura a la reserva, y el corte toma la foto del libro real', async () => {
    if (vivo) {
      console.log('[ICR.PB.4] La Piedad ya tiene un folio vivo: NO MEDIDO (no se abre otro encima).');
      return;
    }
    const mapa = (await trx.raw(
      `WITH n AS (
         SELECT zona, pasillo, rack, bool_and(inventory_class = 'bodega') AS pura, bool_or(inventory_class = 'bodega') AS alguna
           FROM commercial.warehouse_bins
          WHERE warehouse_id = ? AND familia = 'ubicacion' AND active AND COALESCE(estado, 'activa') <> 'baja'
          GROUP BY 1, 2, 3)
       SELECT count(*)::int AS anaqueles, count(*) FILTER (WHERE pura)::int AS bodega_pura,
              count(*) FILTER (WHERE alguna AND NOT pura)::int AS mixtos FROM n`,
      [wh],
    )).rows[0];
    console.log('[ICR.PB.4] mapa de La Piedad:', JSON.stringify(mapa));

    const [abierto, tAbrir] = await medir(() =>
      svc(U.cap).openCount({
        warehouse_id: wh, type: 'full', freeze_movements: true, recount_threshold_pct: 5, captain_user_id: U.cap, method: 'trece_mas_trece', precount: true,
      } as never),
    );
    folio = (abierto as any).id;
    expect(abierto).toMatchObject({ status: 'open', precount: true, expected_items: 0 });
    await svc(U.cap).setAssignments(folio, 'counter', [U.b1, U.c1]);
    await svc(U.cap).setReservation(folio, U.b1, ['bodega']);

    // Quien no tiene reserva no cuenta en preconteo.
    expect(((await cola(U.c1).takeNext(folio)) as any).estado).toBe('preconteo');
    // Quien tiene la bodega toma un anaquel cuyos niveles activos son TODOS de bodega.
    const t: any = await cola(U.b1).takeNext(folio);
    if (mapa.bodega_pura === 0) {
      expect(t.rack ?? null).toBeNull();
    } else {
      expect(t.rack?.aisle_id).toBeTruthy();
      const clases = (await trx.raw(
        `SELECT DISTINCT b.inventory_class FROM commercial.warehouse_bins b JOIN commercial.warehouse_bins r
            ON r.id = ? AND b.warehouse_id = r.warehouse_id AND b.zona IS NOT DISTINCT FROM r.zona
           AND b.pasillo IS NOT DISTINCT FROM r.pasillo AND b.rack = r.rack
         WHERE b.active AND COALESCE(b.estado, 'activa') <> 'baja' AND b.familia = 'ubicacion'`,
        [t.rack.aisle_id],
      )).rows.map((r: any) => r.inventory_class);
      expect(clases).toEqual(['bodega']);
    }

    const [corte, tCorte] = await medir(() => svc(U.cap).cortarPreconteo(folio, {}));
    expect(corte).toMatchObject({ status: 'counting' });
    const renglones = Number((await trx('commercial.inventory_count_items').where({ count_id: folio }).count('* as n'))[0].n);
    // CONTROL: la foto del corte es la misma que abriría un folio total normal (mismo libro, misma tienda).
    const libro = Number((await trx.raw(`SELECT count(*)::int n FROM analytics.v_inventory_count_book WHERE warehouse_id = ? AND tenant_id = ?`, [wh, M])).rows[0].n);
    expect(renglones).toBeGreaterThanOrEqual(libro);
    console.log(`[ICR.PB.4] La Piedad: abrir ${tAbrir} ms · cortar ${tCorte} ms · ${renglones} renglones en la foto (libro: ${libro}) · ` +
      `${mapa.bodega_pura} anaqueles de bodega pura y ${mapa.mixtos} mixtos de ${mapa.anaqueles}.`);
  }, 180_000);
});
