import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.2.1]` — **Cambiar la cuota, suspender, reanudar, dar de baja y contrastar el recibo, con el
 * servicio REAL contra Postgres** (ley 6). El alta ya la ejerce `caja-de-ahorro.servicio-real.spec.ts`
 * (`[CAH.2.2]`); aquí van los otros cuatro actos del padrón y el contraste.
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que el rol de la app puede cerrar una vigencia y abrir otra sin chocar con el `EXCLUDE` ni con
 *     el `CHECK` de la base, y que no puede borrar;
 *   · que un cambio con fecha atrasada, o una baja antes del último cambio, se rechaza con su frase
 *     y no como un 500 de la base que deja la historia a medias;
 *   · que el doble clic no duplica ni revienta;
 *   · que el contraste encuentra el recibo, que en la nómina real se PAGA en viernes.
 *
 * Mismas dos conexiones que `[CAH.2.2]`, las dos LOCALES o la prueba se niega: `CAJA_TEST_DB_URL`
 * (`app_runtime`, con ella corre el servicio) y `CAJA_TEST_ADMIN_URL` (sólo para sembrar la nómina del
 * ODS, que en prod escribe el sincronizador). Tenant al azar por corrida; la nómina sembrada se borra.
 */
const APP = baseRealDisponible('los cambios del padrón de caja de ahorro no se ejercen contra base real', '[CAH.2.1]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina del ODS, y el padrón no se ejerce contra base real', '[CAH.2.1]', 'CAJA_TEST_ADMIN_URL');
const URL = APP.URL;
const ADMIN = SIEMBRA.URL;
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';           // el repositorio de nómina vigente (`REPO_NOMINA_VIGENTE`)
// ⛔ Semanas de 2024: el recibo del ODS no se separa por tenant, y `[CAH.2.2]` corre junto con ésta sobre 2025.
const SELLO = String(Date.now()).slice(-7);
const D = `CAH21D${SELLO}`;
const DOCS: string[] = [];
const AUTORIDAD = 'Comité de caja de ahorro (prueba CAH.2.1)';

let tenant = randomUUID();
const OTRO_TENANT = randomUUID();

/** El viernes en que se paga la semana que empieza el sábado `s` (así viene en prod: todos los de 2026). */
const viernesDe = (s: string): string => new Date(Date.parse(`${s}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);

async function rechazo(p: Promise<unknown>): Promise<{ status: number; codigo: string; mensaje: string }> {
  try { await p; } catch (e) {
    if (e instanceof HttpException) {
      const r = e.getResponse() as { codigo?: string; mensaje?: string };
      return { status: e.getStatus(), codigo: String(r.codigo), mensaje: String(r.mensaje ?? '') };
    }
    return { status: 500, codigo: String((e as { code?: string }).code ?? 'sin código'), mensaje: String((e as Error).message) };
  }
  return { status: 200, codigo: 'sin error', mensaje: '' };
}

describe.skipIf(!HAY_BASE)('[CAH.2.1] cuota, estado, baja y contraste del padrón de caja de ahorro, contra Postgres', () => {
  let db: Knex;      // app_runtime
  let admin: Knex;   // sólo la nómina del ODS
  let svc: CajaDeAhorroService;

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  /** Las vigencias como quedaron en la base, no como las devolvió el servicio. */
  const cuotas = (t = tenant): Promise<string[]> => enTenant(t, async (trx) => (await trx.raw(
    `SELECT q.weekly_amount_minor || ' ' || q.valid_from || ' ' || coalesce(q.valid_to::text, '…') AS v
       FROM hr.savings_member_quotas q JOIN hr.savings_members m ON m.id = q.member_id
      WHERE m.employee_code = ? AND q.deleted_at IS NULL ORDER BY q.valid_from`, [D])).rows.map((r: { v: string }) => r.v));
  const tramos = (t = tenant): Promise<string[]> => enTenant(t, async (trx) => (await trx.raw(
    `SELECT p.status || ' ' || p.valid_from || ' ' || coalesce(p.valid_to::text, '…') AS v
       FROM hr.savings_member_periods p JOIN hr.savings_members m ON m.id = p.member_id
      WHERE m.employee_code = ? AND p.deleted_at IS NULL ORDER BY m.joined_on, p.valid_from`, [D])).rows.map((r: { v: string }) => r.v));

  /** El recibo de una semana como lo deja el sincronizador: empieza en sábado y se paga el viernes. */
  async function recibo(sabado: string, pesos: string): Promise<void> {
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: D, fechapago: viernesDe(sabado), fechainicialpago: sabado,
      fechafinalpago: viernesDe(sabado), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave: '056',
      concepto: 'Caja de ahorro', importe: pesos, importegravado: 0, importeexento: pesos, _synced_at: new Date().toISOString(),
    });
  }
  const marcaDe = async (sabado: string): Promise<string> => {
    const c = await svc.contrastarSemana(sabado);
    return c.marcas.find((m) => m.employeeCode === D)?.marca ?? (c.cuadran > 0 ? 'cuadra' : 'sin fila');
  };

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });

    // ⛔ Con las dos URL puestas, lo que falte en la base es un ROJO, no un «no medido».
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_members') IS NOT NULL AS padron,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo`)).rows[0];
    if (!piezas.padron || !piezas.recibo) {
      throw new Error(`[CAH.2.1] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }

    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert({
      codigoempleado: D, nombrelargo: `PERSONA DE PRUEBA ${D}`, estadoempleado: 'A',
    });
    // Las semanas que el contraste va a leer, con lo que el recibo descontó.
    await recibo('2024-02-24', '200.000000');   // cuota 200 vigente → cuadra
    await recibo('2024-03-09', '200.000000');   // ya rige la cuota de 300 → importe distinto
    await recibo('2024-05-11', '400.000000');   // suspendido → descuento en suspensión
    await recibo('2024-07-13', '400.000000');   // dado de baja → no es socio

    await svc.inscribir({ empleado: D, desde: '2024-01-06', cuotaMinor: '20000', autoridad: AUTORIDAD });
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').where({ codigoempleado: D }).del();
    }
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario, y ese rol NO puede borrar el padrón', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
    await expect(enTenant(tenant, (trx) => trx.raw(`DELETE FROM hr.savings_member_quotas`))).rejects.toThrow(/permission denied/i);
  });

  it('⭐ cambiar la cuota cierra la vigente el día antes y abre la nueva, sin hueco y sin solape', async () => {
    const r = await svc.cambiarCuotaDeSocio(D, { desde: '2024-03-02', cuotaMinor: '30000', autoridad: AUTORIDAD });
    expect(r.socio.cuotaMinor).toBe('30000');
    expect(await cuotas()).toEqual(['20000 2024-01-06 2024-03-01', '30000 2024-03-02 …']);
  });

  it('⭐⭐ el contraste encuentra el recibo que se paga en viernes, y lo compara con la cuota de ESA semana', async () => {
    expect(await marcaDe('2024-02-24')).toBe('cuadra');
    const c = await svc.contrastarSemana('2024-03-09');
    expect(c.marcas.find((m) => m.employeeCode === D)).toMatchObject({ marca: 'importe_distinto', dictado: '30000', descontado: '20000' });
  });

  it('⛔ el doble clic no duplica ni revienta: una cuota nueva, y el segundo intento dice que ya está', async () => {
    const pedido = { desde: '2024-04-06', cuotaMinor: '40000', autoridad: AUTORIDAD };
    // ⭐ La carrera, forzada y no por suerte de tiempos: una transacción aparte retiene la cuota abierta
    //    hasta que los DOS intentos están esperando un candado; recién entonces la suelta. Sin esto, el
    //    primero terminaba antes de que el segundo leyera, y la prueba salía verde sin medir el choque.
    const retiene = await db.transaction();
    await retiene.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
    await retiene.raw(`SELECT q.id FROM hr.savings_member_quotas q JOIN hr.savings_members m ON m.id = q.member_id
                        WHERE m.employee_code = ? AND q.valid_to IS NULL FOR UPDATE OF q`, [D]);
    const ambos = Promise.all([rechazo(svc.cambiarCuotaDeSocio(D, pedido)), rechazo(svc.cambiarCuotaDeSocio(D, pedido))]);
    let esperando = 0;
    for (let i = 0; i < 100 && esperando < 2; i++) {
      await new Promise((r) => setTimeout(r, 50));
      esperando = Number((await admin.raw(`SELECT count(*)::int n FROM pg_stat_activity
         WHERE wait_event_type = 'Lock' AND usename = 'app_runtime' AND datname = current_database()`)).rows[0].n);
    }
    await retiene.commit();
    expect(esperando).toBe(2);
    const [a, b] = await ambos;
    expect([a, b].map((x) => x.status).sort()).toEqual([200, 422]);
    expect([a, b].find((x) => x.status === 422)?.codigo).toBe('misma_cuota');
    expect(await cuotas()).toEqual(['20000 2024-01-06 2024-03-01', '30000 2024-03-02 2024-04-05', '40000 2024-04-06 …']);
  });

  it('⛔ una cuota con fecha ANTERIOR al último cambio se rechaza con su frase, y la historia no se toca', async () => {
    const antes = await cuotas();
    const r = await rechazo(svc.cambiarCuotaDeSocio(D, { desde: '2024-02-03', cuotaMinor: '25000', autoridad: AUTORIDAD }));
    expect(r).toMatchObject({ status: 422, codigo: 'fecha_no_posterior' });
    expect(r.mensaje).toMatch(/2024-04-06/);
    expect(await cuotas()).toEqual(antes);
  });

  it('suspender: el contraste marca el descuento en suspensión; reanudar lo devuelve a activo', async () => {
    expect(await rechazo(svc.cambiarEstadoDeSocio(D, { desde: '2024-05-04', estado: 'suspendido', autoridad: AUTORIDAD })))
      .toMatchObject({ status: 422, codigo: 'motivo_vacio' });
    const s = await svc.cambiarEstadoDeSocio(D, { desde: '2024-05-04', estado: 'suspendido', motivo: 'incapacidad', autoridad: AUTORIDAD });
    expect(s.hecho).toMatch(/Suspendido desde el 2024-05-04/);
    expect(await marcaDe('2024-05-11')).toBe('descuento_en_suspension');
    const a = await svc.cambiarEstadoDeSocio(D, { desde: '2024-06-08', estado: 'activo', autoridad: AUTORIDAD });
    expect(a.socio.estado).toBe('activo');
    expect(await tramos()).toEqual(['activo 2024-01-06 2024-05-03', 'suspendido 2024-05-04 2024-06-07', 'activo 2024-06-08 …']);
  });

  it('⛔ un estado con fecha ANTERIOR al último cambio se rechaza con su frase, y la historia no se toca', async () => {
    const antes = await tramos();
    const r = await rechazo(svc.cambiarEstadoDeSocio(D, { desde: '2024-05-18', estado: 'activo', autoridad: AUTORIDAD }));
    expect(r).toMatchObject({ status: 422, codigo: 'fecha_no_posterior' });
    expect(r.mensaje).toMatch(/2024-06-08/);
    expect(await tramos()).toEqual(antes);
  });

  it('⛔ una baja ANTES del último cambio se rechaza con su frase, y la persona sigue inscrita', async () => {
    const r = await rechazo(svc.darDeBajaSocio(D, { el: '2024-05-11', motivo: 'renuncia' }));
    expect(r).toMatchObject({ status: 422, codigo: 'baja_antes_del_ultimo_cambio' });
    expect(r.mensaje).toMatch(/2024-06-08/);
    expect(await tramos()).toEqual(['activo 2024-01-06 2024-05-03', 'suspendido 2024-05-04 2024-06-07', 'activo 2024-06-08 …']);
    expect((await svc.verPadronDelFondo()).socios.find((x) => x.employeeCode === D)?.leftOn ?? null).toBeNull();
  });

  it('⭐ la baja cierra la membresía, su estado y su cuota el mismo día; después nada la cambia', async () => {
    const r = await svc.darDeBajaSocio(D, { el: '2024-07-06', motivo: 'renuncia' });
    expect(r.socio.leftOn).toBe('2024-07-06');
    expect((await cuotas()).at(-1)).toBe('40000 2024-04-06 2024-07-06');
    expect((await tramos()).at(-1)).toBe('activo 2024-06-08 2024-07-06');
    expect(await rechazo(svc.cambiarCuotaDeSocio(D, { desde: '2024-08-03', cuotaMinor: '50000', autoridad: AUTORIDAD })))
      .toMatchObject({ status: 422, codigo: 'ya_dado_de_baja' });
    expect(await rechazo(svc.darDeBajaSocio(D, { el: '2024-07-06', motivo: 'renuncia' }))).toMatchObject({ status: 422, codigo: 'ya_dado_de_baja' });
    expect(await marcaDe('2024-07-13')).toBe('no_es_socio');
  });

  it('reingresar después de la baja: fila nueva con número nuevo, y la historia anterior intacta', async () => {
    const r = await svc.inscribir({ empleado: D, desde: '2024-08-03', cuotaMinor: '20000', autoridad: AUTORIDAD });
    expect(r.socio.leftOn).toBeNull();
    expect(r.socio.memberNo).toBe(2);
    const filas = await enTenant(tenant, async (trx) => (await trx.raw(
      `SELECT member_no, left_on::text FROM hr.savings_members WHERE employee_code = ? ORDER BY member_no`, [D])).rows);
    expect(filas).toEqual([{ member_no: 1, left_on: '2024-07-06' }, { member_no: 2, left_on: null }]);
  });

  it('⛔ otro tenant no ve ni cambia al socio del primero', async () => {
    tenant = OTRO_TENANT;   // la última prueba: el tenant no se devuelve
    expect(await rechazo(svc.cambiarCuotaDeSocio(D, { desde: '2024-09-07', cuotaMinor: '50000', autoridad: AUTORIDAD })))
      .toMatchObject({ status: 422, codigo: 'no_es_socio' });
    expect((await svc.verPadronDelFondo()).socios.find((x) => x.employeeCode === D)).toBeUndefined();
  });
});
