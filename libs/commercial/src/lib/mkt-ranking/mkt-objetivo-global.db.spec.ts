/**
 * `[MKT.71]` El objetivo GLOBAL contra Postgres: la migración (idempotente), el CHECK, y `guardarObjetivoGlobal`
 * escribiendo y quitando el valor en `commercial.mkt_ranking_promos` — leyendo la fila, no la respuesta.
 *
 *   MKT_DB_TEST_URL=postgres://…/platform_local npx vitest run -c libs/commercial/vitest.config.ts mkt-objetivo-global.db
 *
 * Todo dentro de una transacción que se deshace. Sin `MKT_DB_TEST_URL` se declara NO MEDIDO; nunca contra prod.
 */
import path from 'path';
import knexLib, { Knex } from 'knex';
import { describe, expect, it } from 'vitest';

const URL = process.env['MKT_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const MIG = require(path.resolve(__dirname, '../../../../../database/migrations-newdb', '20261204124625_mkt71_objetivo_global_promo.js'));

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[MKT.71] NO MEDIDO: sin MKT_DB_TEST_URL no se prueba el objetivo global contra la base.');

suite('[MKT.71] objetivo global contra la base', () => {
  it('migración idempotente; guarda, valida con el CHECK y quita el global leyendo la fila', async () => {
    const { MktRankingService } = await import('./mkt-ranking.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    try {
      await knex.transaction(async (trx) => {
        await MIG.up(trx);
        await MIG.up(trx); // dos veces: idempotente
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        const code = `T${Date.now() % 1e8}`;
        const [row] = await trx('commercial.mkt_ranking_promos')
          .insert({ tenant_id: TENANT, code, mecanica: 'PRUEBA MKT.71', vigencia_desde: '2026-12-01' }).returning('id');
        const id = typeof row === 'object' ? (row as { id: string }).id : String(row);
        const svc = new MktRankingService({ run: (fn: (t: Knex.Transaction) => unknown) => fn(trx) } as never, { requireTenantId: () => TENANT } as never);
        const leer = async () => (await trx('commercial.mkt_ranking_promos').where({ id }).first('objetivo_global_semanal', 'updated_by_username'));

        // Guardar: lo que se lee de la fila, no la respuesta.
        expect(await svc.guardarObjetivoGlobal(id, 750.456, { username: 'prueba_mkt' })).toEqual({ promo_id: id, objetivo_global_semanal: 750.46 });
        expect(await leer()).toMatchObject({ objetivo_global_semanal: '750.46', updated_by_username: 'prueba_mkt' });

        // El CHECK de la base, por si alguien escribe por fuera del servicio (en un savepoint).
        for (const malo of [0, -1, 1_000_001]) {
          await expect(trx.transaction((sp) => sp('commercial.mkt_ranking_promos').where({ id }).update({ objetivo_global_semanal: malo })))
            .rejects.toThrow(/mkt_ranking_promos_objetivo_global_ck/);
        }
        expect((await leer())?.objetivo_global_semanal).toBe('750.46');

        // Quitar: null, no 0.
        expect(await svc.guardarObjetivoGlobal(id, null, { username: 'prueba_mkt' })).toEqual({ promo_id: id, objetivo_global_semanal: null });
        expect((await leer())?.objetivo_global_semanal).toBeNull();
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }
  }, 60_000);
});
