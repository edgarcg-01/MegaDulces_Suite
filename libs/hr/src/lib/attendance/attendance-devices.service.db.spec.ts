/**
 * `[RH.1.2]` Administrar los relojes contra Postgres: alta, semáforo, lotes guardados y su
 * reproceso, y el ciclo completo de una orden (RH la pide → el agente la recoge → reporta).
 *
 *   HR_DB_TEST_URL=postgres://…/platform_local JWT_SECRET=… npx vitest run -c libs/hr/vitest.config.ts
 *
 * Todo dentro de una transacción que se deshace. Sin `HR_DB_TEST_URL` se declara NO MEDIDO.
 */
import path from 'path';
import knexLib, { Knex } from 'knex';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const migs = [
  '20261007100000_hr_relojes_y_checadas',
  '20261007110000_hr_horarios_y_alertas',
  '20261007304401_hr_incidencias_y_cierres',
  '20261008094812_hr_agente_corridas',
  '20261008094813_hr_ordenes_quien',
  '20261012151620_hr_secciones_por_ficha',
].map((n) => require(path.resolve(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)));

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.1.2] NO MEDIDO: sin HR_DB_TEST_URL no se prueba la administración de relojes contra la base.');

suite('administración de relojes contra la base', () => {
  it('alta, semáforo, reproceso y el ciclo de una orden', async () => {
    const { HrAttendanceIngestService } = await import('./attendance-ingest.service');
    const { HrAttendanceDevicesService } = await import('./attendance-devices.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    const fallo = async (fn: () => Promise<unknown>): Promise<string> => {
      try { await fn(); return 'sin error'; } catch (e) {
        const x = e as { getStatus?: () => number; code?: string };
        return String(x.getStatus?.() ?? x.code ?? 'error');
      }
    };
    try {
      await knex.transaction(async (trx) => {
        for (const m of migs) await m.up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        const ctx = { get: () => ({ tenantId: TENANT, userId: '11111111-0000-0000-0000-00000000000a', username: 'rh_a' }), requireTenantId: () => TENANT };
        const tk = { run: async (_t: string, cb: (t: Knex.Transaction) => Promise<unknown>) => cb(trx), global: trx };
        const ingest = new HrAttendanceIngestService(tk as never);
        const devices = new HrAttendanceDevicesService(tk as never, ctx as never, ingest);
        const site = 'rh-relojes-prueba';
        const sello = Date.now();
        const A = `RH-DEV-A-${sello}`, B = `RH-DEV-B-${sello}`;
        await trx('hr.attendance_sites').insert({ tenant_id: TENANT, code: site, name: 'Prueba relojes', warehouse_code: '00' });

        // ── Un lote de un reloj que todavía no existe: se guarda, no se pierde ─────────────
        const l0 = await ingest.ingest({ serie: B, checadas: [{ codigo: '7', fechaHora: '2026-10-01T08:00:00' }, { codigo: '7', fechaHora: '2026-10-01T18:00:00' }] });
        r['sinRegistrar'] = l0.estado;
        r['pendientes'] = (await devices.lotesPendientes() as Array<{ serial_number: string; registros: number }>)
          .filter((x) => x.serial_number === B).map((x) => x.registros);

        // ── Alta de los dos relojes; el reloj desconocido de la carga no se puede dar de alta ──
        await devices.guardar(A, { site_code: site, label: 'Entrada', ip_address: '10.0.0.1' });
        await devices.guardar(B, { site_code: site, label: 'Comida', ip_address: '10.0.0.2' });
        r['altaMala'] = [
          await fallo(() => devices.guardar(`MT-SIN-RELOJ-${site}`, { site_code: site })),
          await fallo(() => devices.guardar('X1', { site_code: 'no-existe' })),
          await fallo(() => devices.guardar('X2', { site_code: site, port: 70000 })),
        ];
        r['listado'] = (await devices.listar() as Array<{ serial_number: string }>).filter((d) => [A, B].includes(d.serial_number)).length;

        // ── Reproceso: el lote guardado se aplica ahora que el reloj existe ───────────────
        const rep = await devices.reprocesar(B);
        r['reproceso'] = [rep.lotes, rep.aplicados, rep.aceptadas];
        const lote = await trx('hr.ingest_batches').where({ serial_number: B }).first('status', 'raw', 'reprocessed_at');
        r['loteReprocesado'] = [lote.status, lote.raw, !!lote.reprocessed_at];
        r['repetirReproceso'] = (await devices.reprocesar(B)).lotes;

        // ── Semáforo: A no ha dado señal (mudo); B tampoco (el reproceso no es señal de vida) ──
        await ingest.heartbeat({ serie: A });
        const estado = await devices.estado() as Array<{ serie: string; semaforo: string }>;
        r['semaforo'] = [estado.find((e) => e.serie === A)?.semaforo, estado.find((e) => e.serie === B)?.semaforo];

        // ── `[RH.13.1]` El caso de PH: el lector sigue latiendo, pero CON error; la última lectura buena fue
        //    hace 4 h 30 m. Antes salía verde (sólo se medía el latido). Al volver a leer bien, vuelve el verde.
        type Est = { serie: string; semaforo: string; ultimoError: string; segundosSinSenal: number; segundosSinLectura: number | null };
        await ingest.heartbeat({ serie: A, error: 'no responde en 10.0.0.1:4370' });
        await trx('hr.attendance_devices').where({ serial_number: A }).update({ last_sync_at: trx.raw(`now() - interval '4 hours 30 minutes'`) });
        const caido = (await devices.estado() as Est[]).find((e) => e.serie === A)!;
        r['caido'] = [caido.semaforo, caido.ultimoError, caido.segundosSinSenal, caido.segundosSinLectura];
        await ingest.heartbeat({ serie: A });
        const vuelve = (await devices.estado() as Est[]).find((e) => e.serie === A)!;
        r['vuelve'] = [vuelve.semaforo, vuelve.ultimoError, vuelve.segundosSinLectura];

        // ── `[RH.26.1]` La fecha corrida, medida por la LLEGADA. A repite Zamora Catedral (nov-2026): anteayer llegó todo
        //    con 24 h (+2 min) de atraso, ayer y hoy con 48 h. B es el control de CEDIS: 22.82 h no es fecha corrida.
        //    Tres checadas por día, a las 06:0g de cada día (México), para no depender de la hora a la que corre la prueba.
        const insertarLlegadas = async (serie: string, filas: Array<[number, number]>): Promise<void> => {
          const [dev] = await trx('hr.attendance_devices').where({ serial_number: serie }).select('id');
          for (const [n, atraso] of filas) {
            await trx.raw(`
              INSERT INTO hr.attendance_logs (tenant_id, device_id, device_user_id, punched_at, punched_local, source, imported_at)
              SELECT ?, ?, 'f' || ? || '-' || g, imp - make_interval(secs => ?),
                     (imp - make_interval(secs => ?)) AT TIME ZONE 'America/Mexico_City', 'agente', imp
                FROM generate_series(1, 3) g,
                     LATERAL (SELECT ((date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') - make_interval(days => ?)
                                      + interval '6 hours' + make_interval(mins => g)) AT TIME ZONE 'America/Mexico_City') AS imp) x`,
            [TENANT, dev.id, n, atraso, atraso, n]);
          }
        };
        await insertarLlegadas(A, [[2, 86_520], [1, 172_830], [0, 172_830]]);
        await insertarLlegadas(B, [[1, 82_152]]);
        const fecha = async (n: number): Promise<string> =>
          (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date - ?::int, 'YYYY-MM-DD') AS d`, [n])).rows[0].d;
        type ConFecha = { serie: string; fechaCorrida?: { medido: boolean; periodos: unknown[] } };
        const conFecha = await devices.estado() as ConFecha[];
        r['fechaCorridaA'] = conFecha.find((e) => e.serie === A)?.fechaCorrida;
        r['fechaCorridaB'] = conFecha.find((e) => e.serie === B)?.fechaCorrida;
        r['fechaCorridaEsperada'] = { medido: true, periodos: [
          { dias: 1, desde: await fecha(2), hasta: await fecha(2), vigente: false },
          { dias: 2, desde: await fecha(1), hasta: await fecha(0), vigente: true },
        ] };

        // ── Enrolamientos: en A la persona es «15»; en B (otra numeración) es el «915» crudo ──
        const [devA] = await trx('hr.attendance_devices').where({ serial_number: A }).select('id');
        const [devB] = await trx('hr.attendance_devices').where({ serial_number: B }).select('id');
        await trx('hr.device_enrollments').insert([
          { tenant_id: TENANT, device_id: devA.id, device_user_id: '15', device_name: 'Uno' },
          { tenant_id: TENANT, device_id: devB.id, device_user_id: '915', person_code: '15', device_name: 'Uno' },
          { tenant_id: TENANT, device_id: devB.id, device_user_id: '15', person_code: '40', device_name: 'Otra persona' },
        ]);

        // ── Renombrar: una orden por reloj, CADA UNA con el código crudo de ese reloj ──────
        const ren = await devices.renombrar({ site_code: site, person_code: '15', name: 'Pérez Ñúñez' });
        r['renombrar'] = [ren.nombre, ren.relojes];
        const pendA = await ingest.ordenesPendientes(A);
        const pendB = await ingest.ordenesPendientes(B);
        r['ordenA'] = pendA.map((o) => [o.empleadoCodigo, o.tipo, (o.payload as { nombre: string }).nombre]);
        r['ordenB'] = pendB.map((o) => o.empleadoCodigo);
        r['otraIntacta'] = (await trx('hr.device_enrollments').where({ device_id: devB.id, device_user_id: '15' }).first('device_name')).device_name;
        // Renombrar otra vez reemplaza la pendiente (no dos escrituras compitiendo en el equipo).
        await devices.renombrar({ site_code: site, person_code: '15', name: 'Perez Nunez II' });
        r['reemplazo'] = [(await ingest.ordenesPendientes(A)).length,
          (await trx('hr.device_commands').where({ device_id: devA.id, status: 'cancelado' }).count<{ n: string }[]>('* as n'))[0].n];

        // ── El agente reporta: error, error, error → se queda en error; el otro sale bien ──
        const [oa] = await ingest.ordenesPendientes(A);
        for (let i = 0; i < 3; i++) await ingest.reportarOrden(oa.id, { estado: 'error', detalle: `intento ${i + 1}` });
        const [ob] = await ingest.ordenesPendientes(B);
        await ingest.reportarOrden(ob.id, { estado: 'hecho', detalle: 'renombrado y verificado', respaldo: { uid: 9, nombre: 'Uno' } });
        const fa = await trx('hr.device_commands').where({ id: oa.id }).first('status', 'attempts', 'completed_at');
        const fb = await trx('hr.device_commands').where({ id: ob.id }).first('status', 'backup', 'requested_by_name');
        r['tresErrores'] = [fa.status, fa.attempts, !!fa.completed_at];
        r['hecho'] = [fb.status, fb.backup, fb.requested_by_name];
        r['reportarOtraVez'] = await fallo(() => ingest.reportarOrden(oa.id, { estado: 'hecho' }));
        r['estadoInvalido'] = await fallo(() => ingest.reportarOrden(oa.id, { estado: 'quien-sabe' }));

        // ── Cancelar sólo lo pendiente ──────────────────────────────────────────────────
        await devices.renombrar({ site_code: site, person_code: '15', name: 'Tres' });
        const [oc] = await ingest.ordenesPendientes(A);
        await devices.cancelar(oc.id);
        r['cancelar'] = [(await ingest.ordenesPendientes(A)).length, await fallo(() => devices.cancelar(oc.id))];

        // ── Restaurar: con el respaldo de un borrado hecho; sin respaldo, 404 ───────────
        r['restaurarSinRespaldo'] = await fallo(() => devices.restaurar({ site_code: site, person_code: '15' }));
        await trx('hr.device_commands').insert({
          tenant_id: TENANT, device_id: devB.id, device_user_id: '915', command: 'borrar', status: 'hecho',
          attempts: 1, backup: JSON.stringify({ crudo: 'AAEC', uid: 9 }), completed_at: trx.fn.now(),
        });
        const res = await devices.restaurar({ site_code: site, person_code: '15' });
        const orest = (await ingest.ordenesPendientes(B)).find((o) => o.tipo === 'restaurar_usuario');
        r['restaurar'] = [res.relojes, orest?.tipo, orest?.empleadoCodigo, !!(orest?.payload as { respaldo?: unknown })?.respaldo];

        // ── Lo que ve RH ────────────────────────────────────────────────────────────────
        const vista = await devices.ordenes({ site_code: site, person_code: '15' });
        r['vista'] = [(vista.relojes as unknown[]).length, (vista.ordenes as unknown[]).length > 0];
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }

    expect(r['sinRegistrar']).toBe('serie_desconocida');
    expect(r['pendientes']).toEqual([2]);
    expect(r['altaMala']).toEqual(['400', '404', '400']);
    expect(r['listado']).toBe(2);
    expect(r['reproceso']).toEqual([1, 1, 2]);
    expect(r['loteReprocesado']).toEqual(['aplicado', null, true]);
    expect(r['repetirReproceso']).toBe(0);
    expect(r['semaforo']).toEqual(['ok', 'mudo']);
    // `now()` es la hora de la transacción: el latido queda en 0 s y la lectura, en 4 h 30 m exactas.
    expect(r['caido']).toEqual(['mudo', 'no responde en 10.0.0.1:4370', 0, 16200]);
    expect(r['vuelve']).toEqual(['ok', '', 0]);
    // `[RH.26.1]` A: 1 día anteayer, 2 días desde ayer y sigue. B (22.82 h, el caso CEDIS): medido y sin aviso.
    expect(r['fechaCorridaA']).toEqual(r['fechaCorridaEsperada']);
    expect(r['fechaCorridaB']).toEqual({ medido: true, periodos: [] });
    expect(r['renombrar']).toEqual(['Perez Nunez', 2]);
    expect(r['ordenA']).toEqual([['15', 'renombrar_usuario', 'Perez Nunez']]);
    // En el reloj B la persona es el «915»: el «15» de B es OTRA persona y no se toca.
    expect(r['ordenB']).toEqual(['915']);
    expect(r['otraIntacta']).toBe('Otra persona');
    expect(r['reemplazo']).toEqual([1, '1']);
    expect(r['tresErrores']).toEqual(['error', 3, true]);
    expect(r['hecho']).toEqual(['hecho', { uid: 9, nombre: 'Uno' }, 'rh_a']);
    expect(r['reportarOtraVez']).toBe('sin error');
    expect(r['estadoInvalido']).toBe('400');
    expect(r['cancelar']).toEqual([0, '409']);
    expect(r['restaurarSinRespaldo']).toBe('404');
    expect(r['restaurar']).toEqual([1, 'restaurar_usuario', '915', true]);
    expect(r['vista']).toEqual([2, true]);
  }, 120000);
});
