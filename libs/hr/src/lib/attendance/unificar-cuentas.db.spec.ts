/**
 * `[AU.42]` «Se queda» en Personas › Por revisar, contra una base REAL (regla 13: lo que escribe no está
 * probado hasta ejercerse contra la base). Es exactamente la secuencia que manda la pantalla
 * (`personas-duplicados.component.ts`): pasar el reloj de la cuenta que se va con el `ligar` de RH Relojes
 * (`reemplazar: true`) y DESPUÉS suspenderla con el `PUT /users/:id` (`{ status: 'suspended' }`).
 *
 * Lo que se mide:
 *   · el reloj (los dos relojes de la plaza) pasa a la cuenta que se queda, con sus asientos;
 *   · la asistencia sigue contando a la persona: el padrón de la plaza la ve con su código, en la cuenta nueva;
 *   · sus checadas pasadas siguen ahí (se leen por enrolamiento, no por cuenta);
 *   · suspender deja `estado_cambiado` en la Historia (antes no dejaba rastro);
 *   · ⛔ nadie se suspende a sí mismo por `status` (antes sólo se miraba `activo`);
 *   · `duplicados()` agrupa a las dos cuentas y sugiere la que entró.
 *
 * Todo corre en UNA transacción que se revierte: no deja nada en la base. Sin `HR_DB_TEST_URL` (o si apunta a
 * producción) se salta y lo dice.
 */
import path from 'path';
import knexLib, { Knex } from 'knex';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const RAIZ = path.resolve(__dirname, '../../../../..');
const mig = (n: string) => require(path.join(RAIZ, 'database/migrations-newdb', `${n}.js`));
const FASE = [
  '20261007100000_hr_relojes_y_checadas', '20261007110000_hr_horarios_y_alertas', '20261007304401_hr_incidencias_y_cierres',
  '20261008094812_hr_agente_corridas', '20261008094813_hr_ordenes_quien',
];

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[AU.42] NO MEDIDO: sin HR_DB_TEST_URL no se prueba «Se queda» contra la base.');

async function prepararEsquema(trx: Knex.Transaction) {
  const aplicadas = new Set((await trx.raw('SELECT name FROM public.knex_migrations')).rows.map((r: { name: string }) => r.name.replace(/\.js$/, '')));
  const hashNullable = (await trx.raw(`SELECT is_nullable FROM information_schema.columns
     WHERE table_schema='identity' AND table_name='users' AND column_name='password_hash'`)).rows[0]?.is_nullable === 'YES';
  for (const m of FASE) if (!aplicadas.has(m)) await mig(m).up(trx);
  if (!hashNullable) await mig('20260910120000_kind_dispositivo_y_hash_nullable').up(trx);
  for (const m of ['20261012094356_rh_personas_bajas_y_sin_acceso', '20261012151620_hr_secciones_por_ficha']) if (!aplicadas.has(m)) await mig(m).up(trx);
}

suite('[AU.42] «Se queda»: pasar el reloj y suspender, contra la base', () => {
  it('pasa el reloj, la asistencia la sigue contando, suspende con evento y no deja suspenderse a uno mismo', async () => {
    const { HrAttendanceEnrollmentsService } = await import('./attendance-enrollments.service');
    const reader = await import('./attendance-reader');
    const { UsersService } = await import('../../../../trade/src/lib/users/users.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        await prepararEsquema(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        // `UsersService` escribe `users` sin esquema: en la API lo resuelve el search_path de la conexión.
        await trx.raw('SET LOCAL search_path TO identity, public');
        let n = 0;
        const fallo = async (fn: () => Promise<unknown>): Promise<string> => {
          const sp = `sp${++n}`;
          await trx.raw(`SAVEPOINT ${sp}`);
          try { await fn(); await trx.raw(`RELEASE SAVEPOINT ${sp}`); return 'sin error'; } catch (e) {
            await trx.raw(`ROLLBACK TO SAVEPOINT ${sp}`);
            return (e as { constructor?: { name?: string } }).constructor?.name ?? 'error';
          }
        };
        const sello = String(Date.now()).slice(-7);
        const SITIO = `au42-${sello}`;
        await trx('hr.attendance_sites').insert({ tenant_id: TENANT, code: SITIO, name: 'Plaza AU42', warehouse_code: '03' });
        const reloj = async (s: string) => String((await trx('hr.attendance_devices').insert({ tenant_id: TENANT, serial_number: `AU42${s}${sello}`, site_code: SITIO, label: `Reloj ${s}` }).returning('id'))[0].id);
        const A = await reloj('A');
        const B = await reloj('B');
        const usuario = async (u: string, nombre: string, o: Record<string, unknown> = {}) => String((await trx('identity.users').insert({
          tenant_id: TENANT, username: `au42.${u}.${sello}`, password_hash: 'x', nombre, role_name: 'sin_acceso', kind: 'interno',
          status: 'invited', warehouse_code: '03', ...o,
        }).returning('id'))[0].id);
        // La cuenta que entró a la Suite (se queda) y la del reloj (se va), con el nombre en otro orden.
        const QUEDA = await usuario('queda', 'Jorge Ruiz Saldaña Prueba', { status: 'active', last_login_at: new Date() });
        const VA = await usuario('va', 'Ruiz Saldaña Jorge Prueba');
        const ADMIN = await usuario('admin', 'Admin De Prueba Au', { status: 'active', role_name: 'superadmin', last_login_at: new Date() });
        const enr = async (dev: string, code: string, o: Record<string, unknown> = {}) =>
          String((await trx('hr.device_enrollments').insert({ tenant_id: TENANT, device_id: dev, device_user_id: code, device_name: 'JORGE', ...o }).returning('id'))[0].id);
        const e1 = await enr(A, '214', { user_id: VA, match_status: 'confirmado' });
        await enr(B, '214', { user_id: VA, match_status: 'confirmado' });
        const t = new Date(Date.now() - 3600_000);
        await trx('hr.attendance_logs').insert({ tenant_id: TENANT, device_id: A, device_user_id: '214', punched_at: t, punched_local: t });

        const tk = { run: async (tt: string, cb: (x: Knex.Transaction) => Promise<unknown>) => { await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tt]); return cb(trx); } };
        const tenantCtx = { requireTenantId: () => TENANT, get: () => ({ userId: ADMIN, username: 'admin.prueba' }) };
        const rh = new HrAttendanceEnrollmentsService(tk as never, tenantCtx as never);
        const users = new UsersService(trx as never, tenantCtx as never);
        const yo = { sub: ADMIN, username: 'admin.prueba', role_name: 'superadmin', permissions: {} };

        // ── duplicados(): las dos cuentas, sugerida la que entró ─────────────────────────────────────────────
        const d = await users.duplicados();
        const g = d.grupos.find((x) => x.cuentas.some((c) => c.id === VA));
        r['grupo'] = [g?.tipo, g?.sugerida === QUEDA, g?.cuentas.length, g?.cuentas.find((c) => c.id === VA)?.relojes.length];

        // ── 1. Pasar el reloj (la pantalla manda reemplazar: true) ───────────────────────────────────────────
        r['ligar'] = (await rh.ligar(e1, { user_id: QUEDA, reemplazar: true })).enrolamientos;
        r['relojesDeQueda'] = Number((await trx('hr.device_enrollments').where({ tenant_id: TENANT, user_id: QUEDA }).count('* as n'))[0]['n']);
        r['relojesDeVa'] = Number((await trx('hr.device_enrollments').where({ tenant_id: TENANT, user_id: VA }).count('* as n'))[0]['n']);
        r['evDesligado'] = Number((await trx('identity.user_events').where({ user_id: VA, event: 'reloj_desligado' }).count('* as n'))[0]['n']);

        // ── 2. Suspender la que se va ────────────────────────────────────────────────────────────────────────
        await users.update(VA, { status: 'suspended' } as never, yo);
        r['estadoVa'] = (await trx('identity.users').where({ id: VA }).first('status', 'activo'));
        const ev = await trx('identity.user_events').where({ user_id: VA, event: 'estado_cambiado' }).select('detalle', 'actor_user_id');
        const det = (x: { detalle: unknown }) => (typeof x.detalle === 'string' ? JSON.parse(x.detalle) : x.detalle) as Record<string, unknown>;
        r['evEstado'] = ev.map((x) => [det(x)['antes'], det(x)['despues'], x.actor_user_id === ADMIN]);
        // Repetirlo no duplica el asiento (no cambió nada).
        await users.update(VA, { status: 'suspended' } as never, yo);
        r['evEstado2'] = Number((await trx('identity.user_events').where({ user_id: VA, event: 'estado_cambiado' }).count('* as n'))[0]['n']);

        // ── 3. La asistencia la sigue contando, en la cuenta que se queda, con su checada ────────────────────
        const p = await reader.padron(trx, SITIO);
        r['padron'] = [p.fichas.get('214')?.userId === QUEDA, p.fichas.get('214')?.activo];
        const desde = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
        const hasta = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
        const chec = await reader.checaronEnSemana(trx, SITIO, desde, hasta);
        r['checada'] = chec.filter((c) => c.codigo === '214').map((c) => [c.checadas, c.ligado, c.nombre]);

        // ── 5. Huella: cuenta lo que menciona a cada cuenta, sin su propia bitácora; rechaza lo que no debe ─────
        const h = await users.huella([QUEDA, VA].join(','));
        r['huella'] = [h.cuentas.length, h.tablas_revisadas > 0, h.sin_medir.length,
          h.cuentas.every((c) => c.tablas.every((tb) => tb.tabla !== 'identity.user_events'))];
        r['huellaMala'] = await fallo(() => users.huella('no-es-uuid'));
        r['huellaSiete'] = await fallo(() => users.huella(Array.from({ length: 7 }, () => QUEDA.replace(/.$/, '0')).map((x, i) => x.slice(0, -1) + i).join(',')));
        r['huellaAjena'] = await fallo(() => users.huella('00000000-0000-4000-8000-000000000000'));

        // ── ⛔ 4. Nadie se suspende a sí mismo por `status` ───────────────────────────────────────────────────
        r['autoSuspender'] = await fallo(() => users.update(ADMIN, { status: 'suspended' } as never, yo));
        r['autoBaja'] = await fallo(() => users.update(ADMIN, { status: 'terminated' } as never, yo));
        r['adminSigue'] = (await trx('identity.users').where({ id: ADMIN }).first('status')).status;

        throw ROLLBACK;
      }).catch((e) => { if (e !== ROLLBACK) throw e; });
    } finally {
      await knex.destroy();
    }

    expect(r['grupo']).toEqual(['una_entro', true, 2, 1]);
    expect(r['ligar']).toBe(2);
    expect(r['relojesDeQueda']).toBe(2);
    expect(r['relojesDeVa']).toBe(0);
    expect(r['evDesligado']).toBe(1);
    expect(r['estadoVa']).toEqual({ status: 'suspended', activo: false });
    expect(r['evEstado']).toEqual([['invited', 'suspended', true]]);
    expect(r['evEstado2']).toBe(1);
    expect(r['padron']).toEqual([true, true]);
    expect(r['checada']).toEqual([[1, true, 'Jorge Ruiz Saldaña Prueba']]);
    expect(r['huella']).toEqual([2, true, 0, true]);
    expect(r['huellaMala']).toBe('BadRequestException');
    expect(r['huellaSiete']).toBe('BadRequestException');
    expect(r['huellaAjena']).toBe('BadRequestException');
    expect(r['autoSuspender']).toBe('ForbiddenException');
    expect(r['autoBaja']).toBe('ForbiddenException');
    expect(r['adminSigue']).toBe('active');
  }, 120_000);
});
