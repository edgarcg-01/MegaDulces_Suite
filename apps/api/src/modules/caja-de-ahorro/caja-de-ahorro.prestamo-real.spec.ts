import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';

/**
 * `[CAH.1.4p]` — **Pedir un préstamo, con el servicio REAL contra Postgres** (ley 6): el rol de la app,
 * RLS de verdad, los candados de `cah17` y lo que manda la pantalla (la firma del aval como PNG).
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que el rol de la app puede pedir y cancelar, y que lo que la base rechaza sale con su frase;
 *   · que la persona y el aval se leen de la nómina y del padrón como están hoy;
 *   · que repetir la misma solicitud no duplica, y que dos pedidos a la vez de la misma persona no
 *     pasan los dos (uno a la vez, V7);
 *   · que otro tenant no ve nada.
 *
 * Mismas dos conexiones que las otras pruebas de caja de ahorro, las dos LOCALES o la prueba se niega:
 * `CAJA_TEST_DB_URL` (`app_runtime`) y `CAJA_TEST_ADMIN_URL` (sólo para sembrar la nómina del ODS).
 */
const APP = baseRealDisponible('pedir un préstamo de caja de ahorro no se ejerce contra base real', '[CAH.1.4p]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina del ODS, y pedir un préstamo no se ejerce contra base real', '[CAH.1.4p]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const SELLO = String(Date.now()).slice(-7);
const D = `CAH14D${SELLO}`;   // pide, y es socio
const N = `CAH14N${SELLO}`;   // pide, y no es socio
const A = `CAH14A${SELLO}`;   // aval
const B = `CAH14B${SELLO}`;   // dado de baja en la nómina
const AUTORIDAD = 'Dirección (prueba CAH.1.4p)';
const PIDE = { id: randomUUID() };

let tenant = randomUUID();
const TENANT_DE_LA_PRUEBA = tenant;
const OTRO_TENANT = randomUUID();

/** Un PNG de verdad (1×1) con relleno: los bytes dicen PNG y el largo pasa el candado de la base. */
const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

/** El segundo sábado de diciembre del año siguiente: un cierre que no ha pasado, corra cuando corra. */
function cierreDelAnioQueEntra(): { year: number; ultimoSabado: string } {
  const year = Number(todayMx().slice(0, 4)) + 1;
  const d = new Date(Date.UTC(year, 11, 1));
  const primero = 1 + ((6 - d.getUTCDay() + 7) % 7);
  return { year, ultimoSabado: `${year}-12-${String(primero + 7).padStart(2, '0')}` };
}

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

describe.skipIf(!HAY_BASE)('[CAH.1.4p] pedir un préstamo de caja de ahorro, contra Postgres', () => {
  let db: Knex;      // app_runtime
  let admin: Knex;   // sólo la nómina del ODS
  let reglas: CajaDeAhorroService;
  let svc: CajaDeAhorroPrestamoService;
  let primerAbono: string;

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  // El total que firmó el aval: $5,000 a 10 semanas son $5,200 para el socio (4 %) y $5,400 para quien no lo es (8 %).
  const pedido = (x: Record<string, unknown> = {}) => ({
    clientUuid: randomUUID(), empleado: D, aval: A, importeMinor: '500000', semanas: 10, primerAbono, firmaAval: FIRMA,
    totalAceptadoMinor: (x['empleado'] ?? D) === D ? '520000' : '540000', ...x,
  });
  const filas = (t = tenant) => enTenant(t, async (trx) => (await trx.raw(
    `SELECT folio, status, employee_code, applicant_kind, guarantor_employee_code, requested_by::text AS requested_by,
            principal_minor::text AS principal, interest_minor::text AS interest, total_minor::text AS total,
            left(guarantor_signature_png, 22) AS firma
       FROM hr.savings_loans ORDER BY requested_at`)).rows);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_loans') IS NOT NULL AS prestamo,
        to_regclass('hr.savings_cycles') IS NOT NULL AS ciclo, to_regclass('contpaqi_ods.v_nomina_empleado') IS NOT NULL AS nomina`)).rows[0];
    if (!piezas.prestamo || !piezas.ciclo || !piezas.nomina) {
      throw new Error(`[CAH.1.4p] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    reglas = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));
    svc = new CajaDeAhorroPrestamoService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert([
      { codigoempleado: D, nombrelargo: `DEUDOR SOCIO ${D}`, estadoempleado: 'A' },
      { codigoempleado: N, nombrelargo: `DEUDOR NO SOCIO ${N}`, estadoempleado: 'A' },
      { codigoempleado: A, nombrelargo: `AVAL ${A}`, estadoempleado: 'R' },
      { codigoempleado: B, nombrelargo: `DE BAJA ${B}`, estadoempleado: 'B' },
    ]);
    // El socio se siembra en el padrón tal cual: inscribir abre su cuenta en el libro, y eso ya lo prueba `padron-real`.
    await admin('hr.savings_members').insert({ tenant_id: tenant, employee_code: D, member_no: 1, joined_on: '2025-01-04', authority: AUTORIDAD });
  });

  afterAll(async () => {
    if (admin) await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [D, N, A, B]).del();
    // Los préstamos y el padrón de prueba quedan en su tenant de un solo uso: lo asentado no se borra (cah17).
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario, y ese rol NO puede borrar un préstamo', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
    await expect(enTenant(tenant, (trx) => trx.raw(`DELETE FROM hr.savings_loans`))).rejects.toThrow(/permission denied/i);
  });

  it('sin reglas no se pide: dice qué falta, y pedir se rechaza con su frase', async () => {
    const p = await svc.paraPedir(PIDE);
    expect(p.faltaParaPedir).toEqual(expect.arrayContaining(['el tope por persona', 'al menos una tasa para socios', 'el cierre del ciclo']));
    expect(p.topeMinor).toBeNull();
    expect(p.cierreDelCiclo).toBeNull();
    primerAbono = p.primerAbonoPropuesto;
    expect(await rechazo(svc.pedir(pedido(), PIDE))).toMatchObject({ status: 422, codigo: 'sin_tope' });
  });

  it('con tasas, tope y cierre, la pantalla recibe los plazos, el tope y a las personas como están hoy', async () => {
    const hoy = todayMx();
    await reglas.fijarTasaDelPrestamo({ condicion: 'socio', semanas: 10, tasaPct: '0.4', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    await reglas.fijarTasaDelPrestamo({ condicion: 'no_socio', semanas: 10, tasaPct: '0.8', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    await reglas.fijarTopeDelPrestamo({ maximoMinor: '1000000', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    const c = cierreDelAnioQueEntra();
    await reglas.fijarCierreDelCiclo({ year: c.year, ultimoSabado: c.ultimoSabado, autoridad: 'Finanzas (prueba)' }, PIDE);

    const p = await svc.paraPedir(PIDE);
    expect(p.faltaParaPedir).toEqual([]);
    expect(p.topeMinor).toBe('1000000');
    expect(p.cierreDelCiclo).toEqual(c);
    expect(p.plazos).toEqual([
      { condicion: 'socio', semanas: 10, tasaDelPlazoPct: '4.0000' },
      { condicion: 'no_socio', semanas: 10, tasaDelPlazoPct: '8.0000' },
    ]);
    const quien = (code: string) => p.personas.find((x) => x.employeeCode === code);
    expect(quien(D)).toMatchObject({ socio: true, suspendido: false, prestamoVivo: null });
    expect(quien(N)).toMatchObject({ socio: false });
    expect(quien(A)).toBeTruthy();           // reingreso (R) cuenta como vigente
    expect(quien(B)).toBeUndefined();        // de baja no aparece
  });

  it('cotizar no escribe: dice cuánto costaría, con la tasa de su condición', async () => {
    const socio = await svc.cotizar(pedido());
    expect(socio).toMatchObject({ ok: true, condicion: 'socio', tasaDelPlazoPct: '4.0000', interesMinor: '20000', totalMinor: '520000', abonoMinor: '52000', abonosConCentavo: 0 });
    const noSocio = await svc.cotizar(pedido({ empleado: N }));
    expect(noSocio).toMatchObject({ ok: true, condicion: 'no_socio', interesMinor: '40000' });
    expect(await svc.cotizar(pedido({ aval: B }))).toMatchObject({ ok: false, motivo: 'aval_inactivo' });
    expect(await filas()).toEqual([]);
  });

  it('⭐ pedir deja el préstamo por autorizar, con su folio, el aval firmado y quién lo pidió', async () => {
    const r = await svc.pedir(pedido(), PIDE);
    expect(r.prestamo).toMatchObject({ estado: 'por_autorizar', employeeCode: D, condicion: 'socio', avalCode: A, importeMinor: '500000', totalMinor: '520000', pedidoPorMi: true });
    expect(r.prestamo.folio).toMatch(/^PCA-\d{4}-0001$/);
    expect(r.paraPedir.prestamos.map((x) => x.folio)).toEqual([r.prestamo.folio]);
    expect(r.paraPedir.personas.find((x) => x.employeeCode === D)?.prestamoVivo).toBe(r.prestamo.folio);
    expect(await filas()).toEqual([expect.objectContaining({
      status: 'por_autorizar', requested_by: PIDE.id, interest: '20000', firma: 'data:image/png;base64,',
    })]);
    const ev = await enTenant(tenant, async (trx) => (await trx.raw(`SELECT to_status, actor::text AS actor FROM hr.savings_loan_events`)).rows);
    expect(ev).toEqual([{ to_status: 'por_autorizar', actor: PIDE.id }]);
  });

  it('⛔ repetir la misma solicitud no duplica: devuelve el mismo préstamo', async () => {
    const x = pedido({ empleado: N });
    const a = await svc.pedir(x, PIDE);
    const b = await svc.pedir(x, PIDE);
    expect(b.prestamo.folio).toBe(a.prestamo.folio);
    expect((await filas()).filter((f: { employee_code: string }) => f.employee_code === N)).toHaveLength(1);
  });

  it('⛔ lo que frena sale con su frase, no como un 500', async () => {
    expect(await rechazo(svc.pedir(pedido(), PIDE))).toMatchObject({ status: 422, codigo: 'ya_tiene_prestamo' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: A }), PIDE))).toMatchObject({ status: 422, codigo: 'aval_es_deudor' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: B }), PIDE))).toMatchObject({ status: 422, codigo: 'aval_inactivo' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, importeMinor: '1000001' }), PIDE))).toMatchObject({ status: 422, codigo: 'pasa_del_tope' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, firmaAval: 'data:image/png;base64,QUJD' }), PIDE))).toMatchObject({ status: 400, codigo: 'firma_invalida' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, firmaAval: 'data:text/html,<b>x</b>' }), PIDE))).toMatchObject({ status: 400, codigo: 'firma_invalida' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, clientUuid: 'x' }), PIDE))).toMatchObject({ status: 400, codigo: 'sin_client_uuid' });
  });

  it('⛔ la firma del aval ampara UN total: sin aval se cotiza, pero no se pide; con otro total, tampoco', async () => {
    expect(await svc.cotizar(pedido({ empleado: A, aval: '' }))).toMatchObject({ ok: true, totalMinor: '540000' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: '' }), PIDE))).toMatchObject({ status: 422, codigo: 'sin_aval' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, totalAceptadoMinor: '520000' }), PIDE))).toMatchObject({ status: 422, codigo: 'total_distinto' });
    expect(await rechazo(svc.pedir(pedido({ empleado: A, aval: D, totalAceptadoMinor: undefined }), PIDE))).toMatchObject({ status: 422, codigo: 'total_distinto' });
    expect((await filas()).filter((f: { employee_code: string }) => f.employee_code === A)).toEqual([]);
  });

  it('⛔ dos pedidos a la vez de la misma persona: pasa uno, el otro dice que ya tiene préstamo', async () => {
    // La carrera forzada: otra transacción retiene el candado de la persona hasta que los DOS esperan.
    const retiene = await db.transaction();
    await retiene.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
    await retiene.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_loans:persona'), hashtext(current_tenant_id()::text || ?))`, [A]);
    const ambos = Promise.all([
      rechazo(svc.pedir(pedido({ empleado: A, aval: N }), PIDE)),
      rechazo(svc.pedir(pedido({ empleado: A, aval: N }), PIDE)),
    ]);
    let esperando = 0;
    for (let i = 0; i < 100 && esperando < 2; i++) {
      await new Promise((r) => setTimeout(r, 50));
      // Sólo los que esperan EL candado de esta persona en este tenant: contar toda espera de la base
      // también contaba las de otras pruebas que corren a la vez (medido: falló 1 de 3 corridas juntas).
      esperando = Number((await admin.raw(`SELECT count(*)::int n FROM pg_locks
         WHERE locktype = 'advisory' AND NOT granted AND objsubid = 2 AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
           AND classid = (hashtext('hr.savings_loans:persona')::bigint & 4294967295)::oid
           AND objid = (hashtext(?::text || ?)::bigint & 4294967295)::oid`, [tenant, A])).rows[0].n);
    }
    await retiene.commit();
    expect(esperando).toBe(2);
    const [a, b] = await ambos;
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    expect([a, b].find((x) => x.status === 422)?.codigo).toBe('ya_tiene_prestamo');
    expect((await filas()).filter((f: { employee_code: string }) => f.employee_code === A)).toHaveLength(1);
  });

  it('cancelar pide motivo, deja el préstamo cancelado y libera a la persona para pedir otro', async () => {
    const folio = (await svc.paraPedir(PIDE)).prestamos.find((x) => x.employeeCode === D)!.folio;
    expect(await rechazo(svc.cancelar(folio, '  ', PIDE))).toMatchObject({ status: 400, codigo: 'sin_motivo' });
    const r = await svc.cancelar(folio, 'Se equivocó de plazo', PIDE);
    expect(r.prestamo).toMatchObject({ estado: 'cancelado', motivoDeCancelacion: 'Se equivocó de plazo' });
    expect(await rechazo(svc.cancelar(folio, 'otra vez', PIDE))).toMatchObject({ status: 422, codigo: 'no_por_autorizar' });
    const otro = await svc.pedir(pedido(), PIDE);
    expect(otro.prestamo.estado).toBe('por_autorizar');
    expect(otro.prestamo.folio).not.toBe(folio);
  });

  it('⛔ el cierre del ciclo que ya usa un préstamo no se mueve', async () => {
    const c = cierreDelAnioQueEntra();
    const antes = new Date(`${c.ultimoSabado}T12:00:00Z`); antes.setUTCDate(antes.getUTCDate() - 7);
    const r = await rechazo(reglas.fijarCierreDelCiclo({ year: c.year, ultimoSabado: antes.toISOString().slice(0, 10), autoridad: 'Finanzas (prueba)' }, PIDE));
    expect(r).toMatchObject({ status: 422, codigo: 'cierre_en_uso' });
  });

  it('otro tenant no ve nada', async () => {
    tenant = OTRO_TENANT;
    try {
      const p = await svc.paraPedir(PIDE);
      expect(p.prestamos).toEqual([]);
      expect(p.topeMinor).toBeNull();
      expect(await filas(OTRO_TENANT)).toEqual([]);
    } finally {
      tenant = TENANT_DE_LA_PRUEBA;
    }
  });
});
