/**
 * `[RH.17.1]` R1 · B1 — «Lo último con esta persona» de «Hoy», contra Postgres: la base corta a 3 por candidato, en orden
 * del más reciente al más viejo, mezclando eventos y cambios de etapa; quien no tiene historia recibe `[]`; el 4.º más
 * reciente nunca aparece (control).
 *
 *   HR_DB_TEST_URL=postgres://…/platform_local npx vitest run -c libs/hr/vitest.config.ts talent-hoy-ultimos
 *
 * Todo dentro de una transacción que se deshace. Sin `HR_DB_TEST_URL` se declara NO MEDIDO.
 * Los valores esperados se escriben a mano desde las horas sembradas (no se copian de una corrida).
 */
import path from 'path';
import { randomUUID } from 'crypto';
import knexLib, { Knex } from 'knex';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const RAIZ = path.resolve(__dirname, '../../../../..');

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.17.1] NO MEDIDO: sin HR_DB_TEST_URL no se prueba «Lo último» de Hoy contra la base.');

suite('[RH.17.1] R1 · B1: lo último de cada candidato, contra la base', () => {
  it('3 por candidato, en orden, eventos y etapas juntos; sin historia = []', async () => {
    const { HrTalentHoyService } = await import('./talent-hoy.service');
    const { MIGRACIONES_TALENT } = require(path.join(RAIZ, 'database/scripts/rh/carga-reclutamiento-mega-talento.js'));
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    let conHistoria: Array<{ texto: string; quien: string | null }> | undefined;
    let sinHistoria: unknown;
    try {
      await knex.transaction(async (trx) => {
        const aplicadas = new Set((await trx.raw('SELECT name FROM public.knex_migrations')).rows.map((x: { name: string }) => x.name.replace(/\.js$/, '')));
        for (const m of MIGRACIONES_TALENT) if (!aplicadas.has(m)) await require(path.join(RAIZ, 'database/migrations-newdb', `${m}.js`)).up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        const tk = { run: async (_t: string, cb: (x: Knex.Transaction) => Promise<unknown>) => cb(trx) };
        const svc = new HrTalentHoyService(tk as never, { requireTenantId: () => TENANT, get: () => null } as never);
        const hace = (h: number) => trx.raw(`now() - make_interval(hours => ?)`, [h]);

        // Los dos caen en «seguimiento»: en Filtro desde hace 30 h y ya contactados por RH.
        const a = randomUUID();
        const b = randomUUID();
        for (const id of [a, b]) {
          await trx('talent.candidates').insert({ id, tenant_id: TENANT, full_name: `Prueba ultimos ${id.slice(0, 6)}`, cv_url: 'https://x/cv.pdf',
            stage: 'filtro_inicial', created_at: hace(30), last_activity_at: hace(20) });
        }
        const ev = (candidate_id: string, h: number, note: string) => trx('talent.candidate_events').insert({ tenant_id: TENANT, candidate_id,
          event_type: 'contacto', channel: 'llamada', note, actor_id: randomUUID(), actor_name: 'RH', occurred_at: hace(h) });
        const paso = (candidate_id: string, h: number, de: string | null, a2: string) => trx('talent.candidate_stage_transitions')
          .insert({ tenant_id: TENANT, candidate_id, stage_from: de, stage_to: a2, changed_by_name: 'RH', changed_at: hace(h) });
        // a: 5 eventos y 2 cambios de etapa intercalados. Los 3 más recientes: e1 (h=21), paso2 (h=22), e2 (h=23).
        await ev(a, 29, 'e5'); await paso(a, 28, null, 'filtro_inicial'); await ev(a, 27, 'e4'); await ev(a, 24, 'e3');
        await ev(a, 23, 'e2'); await paso(a, 22, 'entrevista_rh', 'filtro_inicial'); await ev(a, 21, 'e1');
        // b: sólo un contacto (para que caiga en seguimiento) — el control de «sin historia» va con un id que no existe.
        await ev(b, 25, 'solo');

        const svcAny = svc as unknown as { ultimos: (t: Knex.Transaction, ids: string[]) => Promise<Map<string, Array<{ texto: string; quien: string | null }>>> };
        const fantasma = randomUUID();
        const m = await svcAny.ultimos(trx, [a, b, fantasma]);
        conHistoria = m.get(a);
        sinHistoria = m.get(fantasma) ?? [];
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }
    expect(conHistoria?.map((x) => x.texto)).toEqual([
      'contacto · llamada · e1',
      'Cambio de etapa: entrevista_rh → filtro_inicial',
      'contacto · llamada · e2',
    ]);
    expect(conHistoria?.some((x) => x.texto.endsWith('e3'))).toBe(false);   // ⛔ el 4.º más reciente nunca sale
    expect(sinHistoria).toEqual([]);
  }, 60_000);
});
