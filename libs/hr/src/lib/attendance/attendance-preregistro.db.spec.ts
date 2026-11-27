/**
 * `[RH.23]` Pre-registro desde la sucursal, contra Postgres. El encargado (o auxiliar) de una sucursal completa el
 * registro de quien se dio de alta en el checador de SU sucursal:
 *
 *   · La lista trae sólo los códigos sin persona que CHECARON en 14 días, de las plazas de SU sucursal, una vez por
 *     código (aunque esté en dos relojes). Ni los viejos que ya no checan ni los de otra sucursal.
 *   · Completar (el payload de la pantalla: nombre, sección, puesto, horario) crea a la persona SIN acceso, con el
 *     puesto y el departamento del puesto, la liga en todos los relojes de la plaza, le pone su horario y deja el
 *     asiento `preregistro_sucursal` («por validar RH»). Todo en una transacción.
 *   · «Es esta persona» (`user_id`) liga a la que ya existe y no crea otra.
 *   · ⛔ Rojos: código de otra sucursal (404), ya registrado (409), horario inválido o sin puesto (400, sin crear
 *     nada), cuenta sin sucursal (se declara, no se adivina).
 *
 *   HR_DB_TEST_URL=postgres://…/platform_local JWT_SECRET=… npx vitest run -c libs/hr/vitest.config.ts attendance-preregistro
 *
 * Todo dentro de una transacción que se deshace. Sin `HR_DB_TEST_URL` se declara NO MEDIDO.
 */
import knexLib, { Knex } from 'knex';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.23] NO MEDIDO: sin HR_DB_TEST_URL no se prueba el pre-registro de sucursal contra la base.');

suite('[RH.23] pre-registro desde la sucursal, contra la base', () => {
  it('lista acotada a mi sucursal → completar (crea sin acceso, puesto, liga, horario, asiento) → ligar a existente → rojos', async () => {
    const { HrAttendanceEnrollmentsService } = await import('./attendance-enrollments.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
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
        const MIA = `rh23a-${sello}`;
        const AJENA = `rh23b-${sello}`;
        // Sucursales que no existan en la base de pruebas: así ninguna plaza real cae en el alcance.
        const SUC = `X${sello.slice(-2)}`;
        const SUC2 = `Y${sello.slice(-2)}`;
        await trx('hr.attendance_sites').insert([
          { tenant_id: TENANT, code: MIA, name: 'Plaza de prueba', warehouse_code: SUC },
          { tenant_id: TENANT, code: AJENA, name: 'Plaza ajena', warehouse_code: SUC2 },
        ]);
        const reloj = async (s: string, site: string) => String((await trx('hr.attendance_devices')
          .insert({ tenant_id: TENANT, serial_number: `RH23${s}${sello}`, site_code: site, label: `Reloj ${s}` }).returning('id'))[0].id);
        const A = await reloj('A', MIA);
        const B = await reloj('B', MIA);
        const Z = await reloj('Z', AJENA);
        const usuario = async (nombre: string, suc: string | null) => String((await trx('identity.users').insert({
          tenant_id: TENANT, username: `rh23.${nombre.split(' ')[0].toLowerCase()}.${sello}`, password_hash: 'x', nombre,
          role_name: 'sin_acceso', kind: 'interno', status: 'active', warehouse_code: suc,
        }).returning('id'))[0].id);
        const ENCARGADO = await usuario('Encargada Prueba Uno', SUC);
        const SIN_SUC = await usuario('Sinsucursal Prueba Dos', null);
        const ANA = await usuario('Ana Existente Prueba', SUC);
        const enr = async (dev: string, code: string, nombre: string | null) =>
          String((await trx('hr.device_enrollments').insert({ tenant_id: TENANT, device_id: dev, device_user_id: code, device_name: nombre }).returning('id'))[0].id);
        const checo = async (dev: string, code: string, horas: number) => {
          const t = new Date(Date.now() - horas * 3600_000);
          await trx('hr.attendance_logs').insert({ tenant_id: TENANT, device_id: dev, device_user_id: code, punched_at: t, punched_local: t });
        };
        const e21 = await enr(A, '21', 'JUAN NUEVO');
        await checo(A, '21', 2);
        const e22 = await enr(A, '22', 'YA NO CHECA'); // sin checadas en 14 días: no es trabajo de la sucursal
        const t40 = new Date(Date.now() - 40 * 86400_000);
        await trx('hr.attendance_logs').insert({ tenant_id: TENANT, device_id: A, device_user_id: '22', punched_at: t40, punched_local: t40 });
        const e24A = await enr(A, '24', 'ANA EXISTENTE PRUEBA');
        const e24B = await enr(B, '24', 'ANA E');
        await checo(A, '24', 5);
        await checo(B, '24', 4);
        const e23 = await enr(Z, '23', 'DE OTRA SUCURSAL');
        await checo(Z, '23', 1);
        await trx('hr.person_site_profiles').insert({ tenant_id: TENANT, site_code: MIA, person_code: '99', report_section: 'PISO DE VENTA', is_active: true, source: 'suite' });
        const puesto = (await trx('identity.positions').where({ tenant_id: TENANT }).whereNotNull('department_code').whereNull('deleted_at')
          .orderBy('code').first('code', 'department_code')) as { code: string; department_code: string };

        let actor = ENCARGADO;
        const tk = { run: async (t: string, cb: (x: Knex.Transaction) => Promise<unknown>) => { await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]); return cb(trx); } };
        const tenantCtx = { requireTenantId: () => TENANT, get: () => ({ userId: actor, username: 'encargada.prueba' }) };
        const svc = new HrAttendanceEnrollmentsService(tk as never, tenantCtx as never);

        // ── La lista: sólo mi sucursal, sólo los que checan, una vez por código ─────────────────────────────────────
        const lista = await svc.preregistroPendientes();
        r['lista'] = [lista.sucursal === SUC, lista.motivo, lista.filas.map((f) => f.codigo).sort(), lista.total];
        r['ni22ni23'] = lista.filas.some((f) => f.enrollment_id === e22 || f.enrollment_id === e23);
        r['secciones'] = lista.secciones[MIA];
        r['puestos'] = lista.puestos.some((p) => p.code === puesto.code && p.department_code === puesto.department_code);
        r['candidatoAna'] = lista.filas.find((f) => f.codigo === '24')?.candidatos.some((c) => c.user_id === ANA);

        // ── Rojos que no crean nada ───────────────────────────────────────────────────────────────────────────────
        const horario = { starts_at: '08:00', ends_at: '17:00', lunch_minutes: 60 };
        const cuerpo = { nombre: '  juan   PÉREZ nuevo ', seccion: 'piso de venta', puesto_code: puesto.code, horario };
        const personasAntes = Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']);
        r['horarioMalo'] = await fallo(() => svc.preregistrar(e21, { ...cuerpo, horario: { starts_at: '17:00', ends_at: '08:00', lunch_minutes: 60 } }));
        r['sinPuesto'] = await fallo(() => svc.preregistrar(e21, { ...cuerpo, puesto_code: '' }));
        r['puestoInventado'] = await fallo(() => svc.preregistrar(e21, { ...cuerpo, puesto_code: `no-existe-${sello}` }));
        r['otraSucursal'] = await fallo(() => svc.preregistrar(e23, cuerpo));
        r['nadaCreado'] = Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']) === personasAntes;

        // ── Completar el registro (payload de la pantalla) ───────────────────────────────────────────────────────
        const res = await svc.preregistrar(e21, cuerpo);
        r['res'] = [res.nombre, res.enrolamientos, res.nueva];
        const u = await trx('identity.users').where({ id: res.user_id }).first('role_name', 'status', 'password_hash', 'position_code', 'department_code', 'warehouse_code');
        r['persona'] = [u.role_name, u.status, u.password_hash, u.position_code === puesto.code, u.department_code === puesto.department_code, u.warehouse_code === SUC];
        r['ficha'] = (await trx('hr.person_site_profiles').where({ tenant_id: TENANT, site_code: MIA, person_code: '21' }).first('report_section'))?.report_section;
        r['liga'] = (await trx('hr.device_enrollments').where({ id: e21 }).first('user_id', 'match_status'));
        const hs = await trx('hr.person_schedules').where({ tenant_id: TENANT, site_code: MIA, person_code: '21' }).first('ends_at', 'lunch_minutes', 'confirmed_by');
        r['horario'] = [String(hs?.ends_at).slice(0, 5), hs?.lunch_minutes, hs?.confirmed_by === ENCARGADO];
        const ev = await trx('identity.user_events').where({ user_id: res.user_id, event: 'preregistro_sucursal' }).first('actor_user_id');
        r['asiento'] = ev?.actor_user_id === ENCARGADO;
        r['yaNoEnLista'] = (await svc.preregistroPendientes()).filas.some((f) => f.enrollment_id === e21);
        r['dosVeces'] = await fallo(() => svc.preregistrar(e21, cuerpo));

        // ── «Es esta persona»: liga a la que ya existe, en los dos relojes, y no crea otra ─────────────────────────
        const antes = Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']);
        const res2 = await svc.preregistrar(e24A, { user_id: ANA, horario });
        r['existente'] = [res2.user_id === ANA, res2.nueva, res2.enrolamientos,
          Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']) === antes];
        r['ligaDos'] = (await trx('hr.device_enrollments').whereIn('id', [e24A, e24B]).select('user_id')).every((x) => x.user_id === ANA);

        // ── Cuenta sin sucursal: se declara, no se adivina ────────────────────────────────────────────────────────
        actor = SIN_SUC;
        const sin = await svc.preregistroPendientes();
        r['sinSucursal'] = [sin.sucursal, !!sin.motivo, sin.total];
        r['sinSucursalEscribe'] = await fallo(() => svc.preregistrar(e23, cuerpo));

        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }

    expect(r['lista']).toEqual([true, null, ['21', '24'], 2]);
    expect(r['ni22ni23']).toBe(false);
    expect(r['secciones']).toEqual(['PISO DE VENTA']);
    expect(r['puestos']).toBe(true);
    expect(r['candidatoAna']).toBe(true);
    expect(r['horarioMalo']).toBe('BadRequestException');
    expect(r['sinPuesto']).toBe('BadRequestException');
    expect(r['puestoInventado']).toBe('BadRequestException');
    expect(r['otraSucursal']).toBe('NotFoundException');
    expect(r['nadaCreado']).toBe(true);
    expect(r['res']).toEqual(['Juan Pérez Nuevo', 1, true]);
    expect(r['persona']).toEqual(['sin_acceso', 'invited', null, true, true, true]);
    expect(r['ficha']).toBe('PISO DE VENTA');
    expect(r['liga']).toMatchObject({ match_status: 'confirmado' });
    expect(r['horario']).toEqual(['17:00', 60, true]);
    expect(r['asiento']).toBe(true);
    expect(r['yaNoEnLista']).toBe(false);
    expect(r['dosVeces']).toBe('ConflictException');
    expect(r['existente']).toEqual([true, false, 2, true]);
    expect(r['ligaDos']).toBe(true);
    expect(r['sinSucursal']).toEqual([null, true, 0]);
    expect(r['sinSucursalEscribe']).toBe('NotFoundException');
  }, 60_000);
});
