/**
 * `[RH.27.1]` (RH, 2026-12-04: «No dejar filtrar sin CV») contra Postgres, con el payload de la pantalla
 * (`POST …/candidates/:id/stage` con `{ stage }` y, al confirmar, `{ stage, confirm: true }`):
 *
 *   · ⛔ Avanzar sin CV sin confirmar → 409 `AVANCE_SIN_MINIMOS` con sus motivos, y NO se mueve ni deja nota.
 *   · Confirmado → se mueve y queda una nota con quién lo decidió y qué faltaba, en la misma transacción.
 *   · Con CV, regresar o rechazar → se mueve sin preguntar y sin nota.
 *   · «Hoy» trae `faltan_para_avanzar` con la MISMA regla (con CV, vacío).
 *
 *   HR_DB_TEST_URL=postgres://…/platform_local npx vitest run -c libs/hr/vitest.config.ts talent-rh27
 *
 * Todo dentro de una transacción que se deshace. Sin `HR_DB_TEST_URL` se declara NO MEDIDO.
 */
import path from 'path';
import { randomUUID } from 'crypto';
import knexLib, { Knex } from 'knex';
import { HR_AVANCE_SIN_MINIMOS } from '@megadulces/contracts';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const RAIZ = path.resolve(__dirname, '../../../../..');

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.27.1] NO MEDIDO: sin HR_DB_TEST_URL no se prueba «avanzar sin lo mínimo» contra la base.');

suite('[RH.27.1] Avanzar sin lo mínimo: se avisa y se confirma, contra la base', () => {
  it('sin CV frena con 409 y sus motivos; confirmado pasa y deja nota; con CV, regresar o rechazar no preguntan', async () => {
    const { HrTalentCandidatesService } = await import('./talent-candidates.service');
    const { HrTalentHoyService } = await import('./talent-hoy.service');
    const { MIGRACIONES_TALENT } = require(path.join(RAIZ, 'database/scripts/rh/carga-reclutamiento-mega-talento.js'));
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        const aplicadas = new Set((await trx.raw('SELECT name FROM public.knex_migrations')).rows.map((x: { name: string }) => x.name.replace(/\.js$/, '')));
        for (const m of MIGRACIONES_TALENT) if (!aplicadas.has(m)) await require(path.join(RAIZ, 'database/migrations-newdb', `${m}.js`)).up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        let n = 0;
        /** Corre en un savepoint y devuelve el status y el cuerpo del error (o «sin error»). */
        const fallo = async (fn: () => Promise<unknown>): Promise<{ status: string; body: Record<string, unknown> | null }> => {
          const sp = `sp${++n}`;
          await trx.raw(`SAVEPOINT ${sp}`);
          try { await fn(); await trx.raw(`RELEASE SAVEPOINT ${sp}`); return { status: 'sin error', body: null }; } catch (e) {
            await trx.raw(`ROLLBACK TO SAVEPOINT ${sp}`);
            const x = e as { getStatus?: () => number; getResponse?: () => unknown; code?: string };
            const body = x.getResponse?.();
            return { status: String(x.getStatus?.() ?? x.code ?? 'error'), body: typeof body === 'object' ? body as Record<string, unknown> : null };
          }
        };
        const ctx = { get: () => ({ tenantId: TENANT, userId: null, username: 'rh_prueba' }), requireTenantId: () => TENANT };
        const tk = { run: async (_t: string, cb: (t: Knex.Transaction) => Promise<unknown>) => cb(trx) };
        const storage = { signedUrl: async (k: string) => `https://firmada/${k}`, putBuffer: async () => ({ key: 'x' }), remove: async () => undefined };
        const svc = new HrTalentCandidatesService(tk as never, ctx as never, storage as never);
        const hoySvc = new HrTalentHoyService(tk as never, ctx as never);

        const hace = (h: number) => trx.raw(`now() - make_interval(hours => ?)`, [h]);
        const cand = async (o: Record<string, unknown>): Promise<string> => {
          const id = randomUUID();
          await trx('talent.candidates').insert({ id, tenant_id: TENANT, full_name: `Prueba rh27 ${id.slice(0, 6)}`, created_at: hace(3), last_activity_at: hace(3), ...o });
          return id;
        };
        const etapa = async (id: string) => (await trx('talent.candidates').where({ id }).first('stage')).stage as string | null;
        const notas = async (id: string) => (await trx('talent.candidate_events').where({ candidate_id: id, event_type: 'nota' }).pluck('note')) as string[];

        const sinCv = await cand({ stage: 'filtro_inicial', cv_url: null });
        const conCv = await cand({ stage: 'filtro_inicial', cv_url: 'https://x/cv.pdf' });
        const sinCvAdelante = await cand({ stage: 'aptitudes', cv_url: null });

        // «Hoy» antes de mover: la misma regla que frena.
        const hoy = (await hoySvc.hoy()).pendientes.flatMap((p) => p.candidatos);
        r['hoySinCv'] = hoy.find((c) => c.id === sinCv)?.faltan_para_avanzar;
        r['hoyConCv'] = hoy.find((c) => c.id === conCv)?.faltan_para_avanzar;

        // ⛔ Sin confirmar: 409 con motivos, no se mueve, sin nota.
        const f = await fallo(() => svc.moverEtapa(sinCv, 'entrevista_rh'));
        r['frena'] = [f.status, f.body?.['code'], f.body?.['motivos']];
        r['noSeMovio'] = [await etapa(sinCv), (await notas(sinCv)).length];
        // ⛔ `confirm` que no es true (la pantalla manda booleano): el controller pasa `b.confirm === true`, aquí false.
        r['confirmFalso'] = (await fallo(() => svc.moverEtapa(sinCv, 'entrevista_rh', false))).status;

        // Confirmado: se mueve y queda la nota, con quién y qué faltaba.
        const ficha = await svc.moverEtapa(sinCv, 'entrevista_rh', true);
        r['confirmado'] = [ficha.stage, await etapa(sinCv)];
        r['nota'] = (await notas(sinCv)).find((t) => t.startsWith('Avanzó de etapa sin cumplir lo mínimo'));

        // Con CV: pasa sin preguntar y sin nota. Regresar y rechazar sin CV: tampoco preguntan.
        r['conCv'] = [(await fallo(() => svc.moverEtapa(conCv, 'entrevista_rh'))).status, (await notas(conCv)).length];
        r['regresar'] = (await fallo(() => svc.moverEtapa(sinCvAdelante, 'entrevista_rh'))).status;
        r['rechazar'] = (await fallo(() => svc.moverEtapa(sinCvAdelante, 'rechazado'))).status;
        r['notasSinCvAdelante'] = (await notas(sinCvAdelante)).length;
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }
    expect(r['hoySinCv']).toEqual(['No tiene CV en el expediente.']);
    expect(r['hoyConCv']).toEqual([]);
    expect(r['frena']).toEqual(['409', HR_AVANCE_SIN_MINIMOS, ['No tiene CV en el expediente.']]);
    expect(r['noSeMovio']).toEqual(['filtro_inicial', 0]);
    expect(r['confirmFalso']).toBe('409');
    expect(r['confirmado']).toEqual(['entrevista_rh', 'entrevista_rh']);
    expect(r['nota']).toBe('Avanzó de etapa sin cumplir lo mínimo (lo decidió rh_prueba): No tiene CV en el expediente.');
    expect(r['conCv']).toEqual(['sin error', 0]);
    expect(r['regresar']).toBe('sin error');
    expect(r['rechazar']).toBe('sin error');
    expect(r['notasSinCvAdelante']).toBe(0);
  }, 60_000);
});
