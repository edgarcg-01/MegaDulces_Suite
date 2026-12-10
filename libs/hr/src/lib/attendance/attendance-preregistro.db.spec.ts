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
    const { UsersService } = await import('../../../../trade/src/lib/users/users.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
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
        // `[AU.48]` Tu personal: sólo la gente vigente de MI sucursal (Ana y la encargada), nunca la que no tiene sucursal.
        const ids = lista.personal.map((p) => p.user_id);
        r['personal'] = [ids.includes(ANA), ids.includes(ENCARGADO), ids.includes(SIN_SUC), lista.personal.find((p) => p.user_id === ANA)?.tiene_usuario];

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

        // ── `[AU.46]` Alta a mano: aún no está en el checador ─────────────────────────────────────────────────────
        const antesNueva = Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']);
        r['nuevaSinNombre'] = await fallo(() => svc.preregistroNueva({ nombre: 'Maria', puesto_code: puesto.code }));
        r['nuevaSinPuesto'] = await fallo(() => svc.preregistroNueva({ nombre: 'Maria Nueva Mano', puesto_code: '' }));
        r['nuevaDoble'] = await fallo(() => svc.preregistroNueva({ nombre: 'ana  EXISTENTE prueba', puesto_code: puesto.code }));
        r['nuevaNadaCreado'] = Number((await trx('identity.users').where({ tenant_id: TENANT }).count('* as n'))[0]['n']) === antesNueva;
        // Letras y no dígitos: un nombre con números no se trata como nombre de persona (`nombrePropio`).
        const nombreMano = `Maria Mano${sello.replace(/\d/g, (d) => 'abcdefghij'[Number(d)])} Prueba`;
        const nueva = await svc.preregistroNueva({ nombre: nombreMano.toLowerCase(), puesto_code: puesto.code });
        const un = await trx('identity.users').where({ id: nueva.user_id })
          .first('username', 'role_name', 'status', 'password_hash', 'position_code', 'department_code', 'warehouse_code', 'nombre');
        r['nueva'] = [nueva.nueva, nueva.enrolamientos, un.nombre === nombreMano, String(un.username).startsWith(`suc.${SUC.toLowerCase()}.`),
          un.role_name, un.status, un.password_hash, un.position_code === puesto.code, un.department_code === puesto.department_code, un.warehouse_code === SUC];
        const evN = await trx('identity.user_events').where({ user_id: nueva.user_id, event: 'preregistro_sucursal' }).first('detalle', 'actor_user_id');
        const detN = typeof evN?.detalle === 'string' ? JSON.parse(evN.detalle) : evN?.detalle;
        r['nuevaAsiento'] = [detN?.sin_checador, evN?.actor_user_id === ENCARGADO];
        r['nuevaDosVeces'] = await fallo(() => svc.preregistroNueva({ nombre: nombreMano, puesto_code: puesto.code }));
        const conMano = await svc.preregistroPendientes();
        r['enSinChecador'] = conMano.sin_checador.some((p) => p.user_id === nueva.user_id && p.nombre === nombreMano);
        // «Completar usuarios» de Administración: las tres (la del checador, la de a mano y Ana, que ya existía sin acceso y la
        // sucursal la ligó: con «todas terminan con usuario» también le toca), cada una con su checador.
        const users = new UsersService(trx as never, tenantCtx as never);
        const pc = await users.porCompletar();
        const fila = (id: string) => pc.filas.find((f) => f.id === id);
        r['porCompletar'] = [fila(res.user_id)?.con_checador, fila(nueva.user_id)?.con_checador, fila(nueva.user_id)?.warehouse_code === SUC,
          fila(nueva.user_id)?.registrado_por, fila(ANA) !== undefined];
        // `[AU.50]` También quien sólo está en el checador (ligado a un reloj, sin usuario, sin registro de sucursal); y
        // NO quien no tiene reloj ni registro (la encargada de prueba es sin_acceso pero no checa ni la registraron).
        const SOLO = await usuario('Reloj Solo Prueba', SUC);
        await trx('hr.device_enrollments').insert({ tenant_id: TENANT, device_id: B, device_user_id: '77', device_name: 'RELOJ SOLO', user_id: SOLO, match_status: 'confirmado' });
        await checo(B, '77', 3);
        const pc2 = await users.porCompletar();
        const solo = pc2.filas.find((x) => x.id === SOLO);
        r['soloChecador'] = [!!solo, solo?.registrado_por ?? null, !!solo?.ultima_checada, pc2.filas.some((x) => x.id === ENCARGADO), pc2.truncado];
        // El perfil que propone el puesto viaja en la fila: el mismo default_role del puesto.
        const prop = (await trx('identity.positions').where({ tenant_id: TENANT, code: puesto.code }).first('default_role'))?.default_role ?? null;
        r['perfilPropuesto'] = pc2.filas.find((x) => x.id === nueva.user_id)?.perfil_propuesto === prop;
        // Aparece en el checador: se elige «es alguien que ya diste de alta» con su sección y su horario.
        const e25 = await enr(A, '25', 'MARIA M');
        await checo(A, '25', 1);
        const liga = await svc.preregistrar(e25, { user_id: nueva.user_id, seccion: 'bodega', horario });
        r['manoLigada'] = [liga.nueva, liga.enrolamientos,
          (await trx('hr.person_site_profiles').where({ tenant_id: TENANT, site_code: MIA, person_code: '25' }).first('report_section'))?.report_section,
          String((await trx('hr.person_schedules').where({ tenant_id: TENANT, site_code: MIA, person_code: '25' }).first('ends_at'))?.ends_at).slice(0, 5)];
        r['yaNoSinChecador'] = (await svc.preregistroPendientes()).sin_checador.some((p) => p.user_id === nueva.user_id);
        r['ahoraConChecador'] = (await users.porCompletar()).filas.find((f) => f.id === nueva.user_id)?.con_checador;
        // Darle usuario = ponerle rol en su ficha: sale de la lista.
        // El que propone su puesto (apartarse pide motivo, `[ID.15]`); si el puesto no propone, cualquiera real.
        const rolReal = ((await trx('identity.positions').where({ tenant_id: TENANT, code: puesto.code }).first('default_role'))?.default_role
          ?? (await trx('identity.role_permissions').where({ tenant_id: TENANT }).whereNull('deleted_at')
            .whereNotIn('role_name', ['sin_acceso', 'superadmin', 'admin']).orderBy('role_name').first('role_name')).role_name) as string;
        await users.update(nueva.user_id, { role_name: rolReal, password: 'Prueba-Segura-2026!' } as never, { sub: ENCARGADO, username: 'admin.prueba', role_name: 'superadmin', permissions: {} } as never);
        r['saleConRol'] = (await users.porCompletar()).filas.some((f) => f.id === nueva.user_id);
        // Con contraseña puede ENTRAR: invited → active (el login filtra activo) y queda en su Historia.
        const dada = await trx('identity.users').where({ id: nueva.user_id }).first('status', 'activo', 'role_name');
        r['puedeEntrar'] = [dada.status, dada.activo, dada.role_name === rolReal,
          !!(await trx('identity.user_events').where({ user_id: nueva.user_id, event: 'estado_cambiado' }).first('id'))];

        // ── `[AU.51]` Corregir nombre completo y puesto de mi personal sin usuario ──────────────────────────────────
        const sufijo = sello.replace(/\d/g, (d) => 'abcdefghij'[Number(d)]);
        const ZORAIDA = await usuario('Zoraida', SUC); // el apodo del reloj, sin puesto: lo que dejó la carga de RH
        const OTRA = await usuario(`Otra Sucursal${sufijo} Prueba`, SUC2);
        const corregir = (id: string, nombre: string, p: string = puesto.code) => svc.preregistroCorregir(id, { nombre, puesto_code: p });
        const completo = `Zoraida Quintanar${sufijo} Prueba`;
        r['corrSinNombre'] = await fallo(() => corregir(ZORAIDA, 'Zoraida'));
        r['corrSinPuesto'] = await fallo(() => corregir(ZORAIDA, completo, ''));
        r['corrOtraSucursal'] = await fallo(() => corregir(OTRA, `Otra Sucursal${sufijo} Cambiada`));
        r['corrConUsuario'] = await fallo(() => corregir(nueva.user_id, `${nombreMano} Segundo`)); // ya se le dio usuario arriba
        // Mismo nombre que otra persona vigente, con las palabras en otro orden (como las escribe el reloj): 409.
        r['corrDoble'] = await fallo(() => corregir(ZORAIDA, 'prueba existente ANA'));
        r['nuevaDobleOtroOrden'] = await fallo(() => svc.preregistroNueva({ nombre: 'Prueba Existente Ana', puesto_code: puesto.code }));
        r['corrNadaCambio'] = (await trx('identity.users').where({ id: ZORAIDA }).first('nombre', 'position_code'));
        const corr = await corregir(ZORAIDA, completo.toLowerCase());
        const ul = await trx('identity.users').where({ id: ZORAIDA }).first('nombre', 'position_code', 'department_code', 'role_name');
        const evC = await trx('identity.user_events').where({ user_id: ZORAIDA, event: 'preregistro_sucursal_corrige' }).select('detalle', 'actor_user_id');
        const detC = typeof evC[0]?.detalle === 'string' ? JSON.parse(evC[0].detalle) : evC[0]?.detalle;
        r['corregido'] = [corr.nombre === completo, ul.nombre === completo, ul.position_code === puesto.code,
          ul.department_code === puesto.department_code, ul.role_name, evC.length, detC?.antes?.nombre, evC[0]?.actor_user_id === ENCARGADO];
        await corregir(ZORAIDA, completo); // lo mismo otra vez: no deja otro asiento
        r['corrSinRuido'] = Number((await trx('identity.user_events').where({ user_id: ZORAIDA, event: 'preregistro_sucursal_corrige' }).count('* as n'))[0]['n']);
        const enLista = (await svc.preregistroPendientes()).personal.find((p) => p.user_id === ZORAIDA);
        r['corrEnLista'] = [enLista?.nombre === completo, enLista?.puesto_code === puesto.code, enLista?.tiene_usuario];

        // ── Cuenta sin sucursal: se declara, no se adivina ────────────────────────────────────────────────────────
        actor = SIN_SUC;
        r['nuevaSinSucursal'] = await fallo(() => svc.preregistroNueva({ nombre: 'Pedro Sinsuc Prueba', puesto_code: puesto.code }));
        const sin = await svc.preregistroPendientes();
        r['sinSucursal'] = [sin.sucursal, !!sin.motivo, sin.total];
        r['sinSucursalEscribe'] = await fallo(() => svc.preregistrar(e23, cuerpo));
        r['corrSinSucursal'] = await fallo(() => svc.preregistroCorregir(ZORAIDA, { nombre: completo, puesto_code: puesto.code }));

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
    expect(r['personal']).toEqual([true, true, false, false]);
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
    expect(r['nuevaSinNombre']).toBe('BadRequestException');
    expect(r['nuevaSinPuesto']).toBe('BadRequestException');
    expect(r['nuevaDoble']).toBe('ConflictException');
    expect(r['nuevaNadaCreado']).toBe(true);
    expect(r['nueva']).toEqual([true, 0, true, true, 'sin_acceso', 'invited', null, true, true, true]);
    expect(r['nuevaAsiento']).toEqual([true, true]);
    expect(r['nuevaDosVeces']).toBe('ConflictException');
    expect(r['enSinChecador']).toBe(true);
    expect(r['porCompletar']).toEqual([true, false, true, 'encargada.prueba', true]);
    expect(r['ahoraConChecador']).toBe(true);
    expect(r['soloChecador']).toEqual([true, null, true, false, false]);
    expect(r['perfilPropuesto']).toBe(true);
    expect(r['saleConRol']).toBe(false);
    expect(r['puedeEntrar']).toEqual(['active', true, true, true]);
    expect(r['manoLigada']).toEqual([false, 1, 'BODEGA', '17:00']);
    expect(r['yaNoSinChecador']).toBe(false);
    expect(r['nuevaSinSucursal']).toBe('BadRequestException');
    expect(r['sinSucursal']).toEqual([null, true, 0]);
    expect(r['sinSucursalEscribe']).toBe('NotFoundException');
    // `[AU.51]`
    expect(r['corrSinNombre']).toBe('BadRequestException');
    expect(r['corrSinPuesto']).toBe('BadRequestException');
    expect(r['corrOtraSucursal']).toBe('NotFoundException');
    expect(r['corrConUsuario']).toBe('ConflictException');
    expect(r['corrDoble']).toBe('ConflictException');
    expect(r['nuevaDobleOtroOrden']).toBe('ConflictException');
    expect(r['corrNadaCambio']).toEqual({ nombre: 'Zoraida', position_code: null });
    expect(r['corregido']).toEqual([true, true, true, true, 'sin_acceso', 1, 'Zoraida', true]);
    expect(r['corrSinRuido']).toBe(1);
    expect(r['corrEnLista']).toEqual([true, true, false]);
    expect(r['corrSinSucursal']).toBe('BadRequestException');
  }, 60_000);
});
