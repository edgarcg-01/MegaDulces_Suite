import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.0e]` — **Inscribirse parte de la lista de nómina**, con el servicio REAL contra Postgres
 * (ley 6). Decisión de Edgar del 2026-12-23: Servicios al Personal recaba las inscripciones y
 * escoge a la persona de la nómina, no sólo de quien ya trae descuento en el recibo.
 *
 * Lo que se ejerce aquí y ningún doble puede decir:
 *   · que la lista sale de `contpaqi_ods.v_nomina_empleado` por su `status` (A y R), y no por
 *     `terminated_at`, que en prod viene lleno en TODAS las filas;
 *   · que deja fuera a la persona de baja y a la que ya es socia;
 *   · que el alta de alguien de baja en la nómina se rechaza con su frase (422) y no escribe nada.
 *
 * Mismas dos conexiones que `[CAH.2.1]`, las dos LOCALES o la prueba se niega: `CAJA_TEST_DB_URL`
 * (`app_runtime`, con ella corre el servicio) y `CAJA_TEST_ADMIN_URL` (sólo para sembrar la nómina,
 * que en prod escribe el sincronizador). Tenant al azar; la nómina sembrada se borra.
 */
const APP = baseRealDisponible('la lista de nómina para inscribir no se ejerce contra base real', '[CAH.1.0e]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina, y la lista para inscribir no se ejerce contra base real', '[CAH.1.0e]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const SELLO = String(Date.now()).slice(-7);
const ACTIVA = `CAH10eA${SELLO}`;      // status A, se inscribe en la prueba
const REINGRESO = `CAH10eR${SELLO}`;   // status R, vigente y nunca inscrita
const BAJA = `CAH10eB${SELLO}`;        // status B
const AUTORIDAD = 'Servicios al Personal (prueba CAH.1.0e)';
const tenant = randomUUID();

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

describe.skipIf(!HAY_BASE)('[CAH.1.0e] inscribirse parte de la lista de nómina, contra Postgres', () => {
  let db: Knex;      // app_runtime
  let admin: Knex;   // sólo la nómina
  let svc: CajaDeAhorroService;

  const sociosDe = (clave: string): Promise<number> => db.transaction(async (trx) => {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
    return Number((await trx.raw(`SELECT count(*)::int AS n FROM hr.savings_members WHERE employee_code = ?`, [clave])).rows[0].n);
  });
  const claves = async (): Promise<string[]> =>
    ((await svc.verPadronDelFondo()).nominaSinInscribir ?? []).map((p) => p.employeeCode);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 2 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 1 } });

    // ⛔ Con las dos URL puestas, lo que falte en la base es un ROJO, no un «no medido».
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_members') IS NOT NULL AS padron,
        to_regclass('contpaqi_ods.v_nomina_empleado') IS NOT NULL AS nomina`)).rows[0];
    if (!piezas.padron || !piezas.nomina) {
      throw new Error(`[CAH.1.0e] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }

    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    // ⭐ Como en prod: las tres con fecha de baja llena. Lo que separa a la vigente es el estado.
    await admin('contpaqi_nom.nom_nom10001').insert([
      { codigoempleado: ACTIVA, nombrelargo: `PERSONA DE PRUEBA ${ACTIVA}`, estadoempleado: 'A', fechabaja: '2020-01-01' },
      { codigoempleado: REINGRESO, nombrelargo: `PERSONA DE PRUEBA ${REINGRESO}`, estadoempleado: 'R', fechabaja: '2020-01-01' },
      { codigoempleado: BAJA, nombrelargo: `PERSONA DE PRUEBA ${BAJA}`, estadoempleado: 'B', fechabaja: '2020-01-01' },
    ]);
  });

  afterAll(async () => {
    await admin?.('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [ACTIVA, REINGRESO, BAJA]).del();
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('⭐⭐ la lista trae a quien trabaja aquí (activa y de reingreso) por su nombre, y deja fuera a la baja', async () => {
    const lista = (await svc.verPadronDelFondo()).nominaSinInscribir ?? [];
    expect(lista.find((p) => p.employeeCode === REINGRESO)).toEqual({ employeeCode: REINGRESO, nombre: `PERSONA DE PRUEBA ${REINGRESO}` });
    expect(lista.map((p) => p.employeeCode)).toContain(ACTIVA);
    expect(lista.map((p) => p.employeeCode)).not.toContain(BAJA);
  });

  it('⛔ no se inscribe a quien la nómina tiene de baja, y no queda nada escrito', async () => {
    const r = await rechazo(svc.inscribir({ empleado: BAJA, desde: '2027-01-02', cuotaMinor: '20000', autoridad: AUTORIDAD }));
    expect(r).toMatchObject({ status: 422, codigo: 'baja_en_nomina' });
    expect(r.mensaje).toMatch(/dada de baja en la nómina/);
    expect(await sociosDe(BAJA)).toBe(0);
  });

  it('⭐ al inscribirla, la persona sale de la lista; y la de reingreso también se puede inscribir', async () => {
    await svc.inscribir({ empleado: ACTIVA, desde: '2027-01-02', cuotaMinor: '20000', autoridad: AUTORIDAD });
    expect(await claves()).not.toContain(ACTIVA);
    expect(await claves()).toContain(REINGRESO);
    const r = await svc.inscribir({ empleado: REINGRESO, desde: '2027-01-02', cuotaMinor: '15000', autoridad: AUTORIDAD });
    expect(r.socio.cuotaMinor).toBe('15000');
    expect(await claves()).not.toContain(REINGRESO);
    // Inscrita hoy para entrar el 2 de enero: el padrón muestra la cuota con la que entra, no «—».
    const enPadron = (await svc.verPadronDelFondo()).socios.find((s) => s.employeeCode === REINGRESO);
    expect(enPadron).toMatchObject({ cuotaMinor: '15000', cuotaDesde: '2027-01-02', estado: 'activo' });
  });
});
