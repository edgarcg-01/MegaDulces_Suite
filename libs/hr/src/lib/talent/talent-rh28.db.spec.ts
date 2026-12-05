/**
 * `[RH.28]` Lo que RH pidió para Reclutamiento el 2026-11-24, contra Postgres y con el payload de la pantalla:
 *
 *   · `[RH.28.6]` «No apto para el puesto»: Rechazado + no vuelve a entrar + nota, en una transacción; ⛔ sin motivo no.
 *   · `[RH.28.5]` Psicométricas en `portal_data.psicoTests` sin pisar el resto de `portal_data`; ⛔ valores fuera de lista.
 *   · `[RH.28.1]` La conversación con el bot por los últimos 10 dígitos del teléfono (WhatsApp guarda 521…), sólo del
 *     flujo de reclutamiento, en orden; ⛔ los de otro teléfono o de otro flujo no salen; sin teléfono se dice.
 *   · `[RH.28.2]` y `[RH.28.4]` Filtros «sin CV», «ya trabajó aquí» y «familiar»: la regla SQL da lo mismo que la de
 *     la fila (`hrDeclaroQueSi`), con negaciones («no», «ninguno», «N/A»).
 *
 *   HR_DB_TEST_URL=postgres://…/platform_local JWT_SECRET=… npx vitest run -c libs/hr/vitest.config.ts
 *
 * Todo dentro de una transacción que se deshace. Sin `HR_DB_TEST_URL` se declara NO MEDIDO.
 */
import path from 'path';
import knexLib, { Knex } from 'knex';
import { hrDeclaroQueSi } from '@megadulces/contracts';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const MIGS = ['20261012155411_talent_reclutamiento_datos', '20261012172246_talent_fusion_y_motivo_papelera', '20261013144148_whatsapp_flujo_por_numero']
  .map((n) => require(path.resolve(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)));

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.28] NO MEDIDO: sin HR_DB_TEST_URL no se prueba Reclutamiento (RH.28) contra la base.');

suite('[RH.28] Reclutamiento: no apto, psicométricas, conversación y filtros, contra la base', () => {
  it('cada pedido de RH hace lo que dice, y lo que no debe pasar no pasa', async () => {
    const { HrTalentCandidatesService } = await import('./talent-candidates.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        for (const m of MIGS) await m.up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        let n = 0;
        const fallo = async (fn: () => Promise<unknown>): Promise<string> => {
          const sp = `sp${++n}`;
          await trx.raw(`SAVEPOINT ${sp}`);
          try { await fn(); await trx.raw(`RELEASE SAVEPOINT ${sp}`); return 'sin error'; } catch (e) {
            await trx.raw(`ROLLBACK TO SAVEPOINT ${sp}`);
            const x = e as { getStatus?: () => number; code?: string };
            return String(x.getStatus?.() ?? x.code ?? 'error');
          }
        };
        const ctx = { get: () => ({ tenantId: TENANT, userId: null, username: 'rh_prueba' }), requireTenantId: () => TENANT };
        const tk = { run: async (_t: string, cb: (t: Knex.Transaction) => Promise<unknown>) => cb(trx) };
        const storage = { signedUrl: async (k: string) => `https://firmada/${k}`, putBuffer: async () => ({ key: 'x' }), remove: async () => undefined };
        const svc = new HrTalentCandidatesService(tk as never, ctx as never, storage as never);
        const C = 'talent.candidates';
        await trx(C).update({ deleted_at: trx.fn.now(), deletion_reason: 'manual' }).whereNull('deleted_at');

        const sello = String(Date.now()).slice(-7);
        const tel = `352${sello}`;
        const ins = async (x: Record<string, unknown>) => (await trx(C).insert({ tenant_id: TENANT, ...x }).returning('id'))[0].id as string;
        const ana = await ins({ full_name: 'Ana Prueba Uno', phone: tel, cv_url: 'https://c/cv.pdf', stage: 'entrevista_rh',
          rehire_note: 'Sí, en Zamora de cajera 3 meses', relative_in_company: 'ninguno', portal_data: JSON.stringify({ solicitud: { x: 1 } }) });
        const beto = await ins({ full_name: 'Beto Prueba Dos', phone: `353${sello}`, stage: 'filtro_inicial', rehire_note: 'no', relative_in_company: 'Mi primo Juan, almacén' });
        await ins({ full_name: 'Caro Prueba Tres', phone: `354${sello}`, cv_url: 'https://c/c.pdf', rehire_note: 'N/A', relative_in_company: null });
        const sinTel = await ins({ full_name: 'Sin Teléfono Prueba', cv_url: 'https://c/s.pdf' });

        // ── [RH.28.2] / [RH.28.4] Filtros: la regla SQL contra la de la fila, en los mismos datos ─────────────────
        const nombres = async (aviso: string) => (await svc.listar({ view: 'en_proceso', aviso })).filas.map((f) => f.full_name).sort();
        r['sinCv'] = await nombres('sin_cv');
        r['reingreso'] = await nombres('reingreso');
        r['familiar'] = await nombres('familiar');
        const filas = (await svc.listar({ view: 'en_proceso' })).filas;
        r['filaIgualSql'] = filas.filter((f) => f.reingreso).map((f) => f.full_name).sort().join() === (r['reingreso'] as string[]).join()
          && filas.filter((f) => f.familiar).map((f) => f.full_name).sort().join() === (r['familiar'] as string[]).join();
        r['reglaJs'] = [hrDeclaroQueSi('no'), hrDeclaroQueSi('N/A'), hrDeclaroQueSi('ninguno'), hrDeclaroQueSi('Cajera'), hrDeclaroQueSi('')];
        r['avisoMalo'] = await fallo(() => svc.listar({ aviso: 'otro' }));

        // ── [RH.28.6] No apto ──────────────────────────────────────────────────────────────────────────────
        r['noAptoSinMotivo'] = await fallo(() => svc.noApto(beto, { reason: 'no' }));
        const fb = await svc.noApto(beto, { reason: 'No cumple con la experiencia' });
        r['noApto'] = [fb.stage, fb.no_rehire, fb.no_apto, fb.no_rehire_reason];
        r['noAptoPaso'] = (await trx('talent.candidate_stage_transitions').where({ candidate_id: beto }).orderBy('changed_at', 'desc').first('stage_from', 'stage_to'));
        r['noAptoNota'] = (await trx('talent.candidate_events').where({ candidate_id: beto, event_type: 'nota' }).pluck('note')).some((t: string) => t.startsWith('NO APTO PARA EL PUESTO'));
        r['noAptoDoble'] = await fallo(() => svc.noApto(beto, { reason: 'otra vez' }));
        r['noAptoEnNoRecontratables'] = (await svc.listar({ view: 'no_recontratables' })).filas.map((f) => f.full_name);

        // ── [RH.28.5] Psicométricas ───────────────────────────────────────────────────────────────────────────
        r['psicoMalo'] = await fallo(() => svc.guardarPsicometricas(ana, { integritest: 'excelente' as never }));
        r['psicoFuera'] = await fallo(() => svc.guardarPsicometricas(ana, { hr_avatar: 120 }));
        r['psicoVacio'] = await fallo(() => svc.guardarPsicometricas(ana, {}));
        await svc.guardarPsicometricas(ana, { integritest: 'marginal', hr_avatar: 70 });
        const fa = await svc.guardarPsicometricas(ana, { stabilitest: 'riesgo_bajo' });
        const p = fa.portal_data['psicoTests'] as Record<string, unknown>;
        r['psico'] = [p['integritest'], p['stabilitest'], p['hrAvatar'], p['capturadoPor']];
        r['psicoNoPisa'] = (fa.portal_data['solicitud'] as Record<string, unknown> | undefined)?.['x'];
        await svc.guardarPsicometricas(ana, { hr_avatar: null });
        r['psicoBorra'] = ((await svc.ficha(ana)).portal_data['psicoTests'] as Record<string, unknown>)['hrAvatar'];

        // ── [RH.28.1] Conversación ────────────────────────────────────────────────────────────────────────────
        const msg = (phone: string, direction: string, body: string, flow = 'recruitment', min = 0) => trx('whatsapp.messages').insert({
          tenant_id: TENANT, thread_id: null, flow, phone, direction, type: 'text', body, created_at: new Date(Date.now() - (60 - min) * 60_000),
        });
        await msg(`521${tel}`, 'in', 'hola', 'recruitment', 1);
        await msg(`521${tel}`, 'out', '¿En qué ciudad vives?', 'recruitment', 2);
        await msg(`52${tel}`, 'in', 'Zamora', 'recruitment', 3);
        await msg(`521${tel}`, 'in', 'esto es de captura bancaria', 'bank_capture', 4);
        await msg(`521353${sello}`, 'in', 'de otra persona', 'recruitment', 5);
        const cv = await svc.conversacion(ana);
        r['conversacion'] = [cv.total, cv.sin_telefono, cv.mensajes.map((m) => `${m.direction}:${m.body}`)];
        r['sinTelefono'] = (await svc.conversacion(sinTel)).sin_telefono;
        r['noExiste'] = await fallo(() => svc.conversacion('00000000-0000-0000-0000-000000000000'));
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }
    expect(r['sinCv']).toEqual(['Beto Prueba Dos']);
    expect(r['reingreso']).toEqual(['Ana Prueba Uno']);
    expect(r['familiar']).toEqual(['Beto Prueba Dos']);
    expect(r['filaIgualSql']).toBe(true);
    expect(r['reglaJs']).toEqual([false, false, false, true, false]);
    expect(r['avisoMalo']).toBe('400');
    expect(r['noAptoSinMotivo']).toBe('400');
    expect(r['noApto']).toEqual(['rechazado', true, true, 'No apto para el puesto: No cumple con la experiencia']);
    expect(r['noAptoPaso']).toEqual({ stage_from: 'filtro_inicial', stage_to: 'rechazado' });
    expect(r['noAptoNota']).toBe(true);
    expect(r['noAptoDoble']).toBe('409');
    expect(r['noAptoEnNoRecontratables']).toEqual(['Beto Prueba Dos']);
    expect([r['psicoMalo'], r['psicoFuera'], r['psicoVacio']]).toEqual(['400', '400', '400']);
    expect(r['psico']).toEqual(['marginal', 'riesgo_bajo', 70, 'rh_prueba']);
    expect(r['psicoNoPisa']).toBe(1);
    expect(r['psicoBorra']).toBeNull();
    expect(r['conversacion']).toEqual([3, false, ['in:hola', 'out:¿En qué ciudad vives?', 'in:Zamora']]);
    expect(r['sinTelefono']).toBe(true);
    expect(r['noExiste']).toBe('404');
  }, 60_000);
});
