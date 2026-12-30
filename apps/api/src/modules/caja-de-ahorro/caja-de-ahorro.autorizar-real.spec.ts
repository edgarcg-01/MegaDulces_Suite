import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';
import { CajaDeAhorroPrestamoAutorizarService } from './caja-de-ahorro-prestamo-autorizar.service';

/**
 * `[CAH.1.4a]` — **Autorizar un préstamo, con el servicio REAL contra Postgres** (ley 6): el rol de la
 * app, RLS de verdad, los candados de `cah17` y el fondo contado en el libro de verdad.
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que el fondo sale del libro: lo ahorrado (una semana asentada desde el recibo del ODS), más lo
 *     abonado a préstamos, menos lo autorizado;
 *   · que quien pidió no autoriza, y que lo que no cabe en el fondo no se autoriza;
 *   · que dos autorizaciones a la vez que juntas pasan del fondo no pasan las dos;
 *   · que no autorizar pide motivo y deja el préstamo cancelado, con quién;
 *   · que otro tenant no ve nada.
 *
 * Mismas dos conexiones que las otras pruebas de caja de ahorro, las dos LOCALES o la prueba se niega.
 * Semanas de 2022: el recibo del ODS no se separa por tenant, y las otras pruebas usan 2023 a 2025.
 */
const APP = baseRealDisponible('autorizar un préstamo de caja de ahorro no se ejerce contra base real', '[CAH.1.4a]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina del ODS, y autorizar un préstamo no se ejerce contra base real', '[CAH.1.4a]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W = '2022-03-05';
const SELLO = String(Date.now()).slice(-7);
const S = `CAH4aS${SELLO}`;   // socia que ahorra: pone el dinero del fondo
const D = `CAH4aD${SELLO}`;   // socia que pide
const P = `CAH4aP${SELLO}`;   // socio que abona a un préstamo de antes: por eso no pide (uno a la vez, CAH.1.4d)
const A = `CAH4aA${SELLO}`;   // aval
const N1 = `CAH4aN${SELLO}1`; // no socios que piden
const N2 = `CAH4aN${SELLO}2`;
const N3 = `CAH4aN${SELLO}3`;
const AUTORIDAD = 'Dirección (prueba CAH.1.4a)';
const PIDE = { id: randomUUID(), username: `cah4a_pide_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah4a_autoriza_${SELLO}` };
const DOCS: string[] = [];

let tenant = randomUUID();
const TENANT_DE_LA_PRUEBA = tenant;
const OTRO_TENANT = randomUUID();

const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

function cierreDelAnioQueEntra(): { year: number; ultimoSabado: string } {
  const year = Number(todayMx().slice(0, 4)) + 1;
  const d = new Date(Date.UTC(year, 11, 1));
  const primero = 1 + ((6 - d.getUTCDay() + 7) % 7);
  return { year, ultimoSabado: `${year}-12-${String(primero + 7).padStart(2, '0')}` };
}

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

describe.skipIf(!HAY_BASE)('[CAH.1.4a] autorizar un préstamo de caja de ahorro, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let pedir: CajaDeAhorroPrestamoService;
  let svc: CajaDeAhorroPrestamoAutorizarService;
  let primerAbono: string;
  const folios: Record<string, string> = {};

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  const estado = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT status, authorized_by::text AS authorized_by, cancelled_by::text AS cancelled_by, cancel_reason
       FROM hr.savings_loans WHERE folio = ?`, [folio])).rows[0]);
  const pide = async (empleado: string, importeMinor: string, total: string): Promise<string> => {
    const r = await pedir.pedir({
      clientUuid: randomUUID(), empleado, aval: A, importeMinor, semanas: 10, primerAbono, firmaAval: FIRMA, totalAceptadoMinor: total,
    }, PIDE);
    return r.prestamo.folio;
  };

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_loans') IS NOT NULL AS prestamo,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.prestamo || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.1.4a] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    caja = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));
    pedir = new CajaDeAhorroPrestamoService(ctx, new TenantKnexService(db, ctx));
    svc = new CajaDeAhorroPrestamoAutorizarService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert([S, D, P, A, N1, N2, N3].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    // La semana del recibo: la socia S ahorró $3,000 y P abonó $20 a un préstamo de antes.
    for (const [empleado, clave, importe] of [[S, '056', '3000.000000'], [P, '057', '20.000000']] as const) {
      const doc = randomUUID();
      DOCS.push(doc);
      await admin('contpaqi_nom.add_nomina').insert({
        _repo: REPO, guiddocument: doc, numempleadorec: empleado, fechapago: viernesDe(W), fechainicialpago: W,
        fechafinalpago: viernesDe(W), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
      });
      await admin('contpaqi_nom.add_nomina_detalle').insert({
        _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave,
        concepto: clave === '056' ? 'Caja de ahorro' : 'Préstamo caja de ahorro', importe, importegravado: 0, importeexento: importe,
        _synced_at: new Date().toISOString(),
      });
    }
    await enTenant(tenant, async (trx) => {
      for (const u of [PIDE, AUT]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
    });
    for (const e of [S, D, P]) await caja.inscribir({ empleado: e, desde: '2022-01-01', cuotaMinor: '20000', autoridad: AUTORIDAD });
    await caja.asentarSemana(W);

    const hoy = todayMx();
    await caja.fijarTasaDelPrestamo({ condicion: 'socio', semanas: 10, tasaPct: '0.4', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    await caja.fijarTasaDelPrestamo({ condicion: 'no_socio', semanas: 10, tasaPct: '0.8', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    await caja.fijarTopeDelPrestamo({ maximoMinor: '1000000', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    const c = cierreDelAnioQueEntra();
    await caja.fijarCierreDelCiclo({ year: c.year, ultimoSabado: c.ultimoSabado, autoridad: 'Finanzas (prueba)' }, PIDE);
    primerAbono = (await pedir.paraPedir(PIDE)).primerAbonoPropuesto;
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [S, D, P, A, N1, N2, N3]).del();
    }
    // Lo demás queda en su tenant de un solo uso: lo asentado no se borra (cah17).
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('⭐ el fondo sale del libro: lo ahorrado más lo abonado, sin préstamos todavía', async () => {
    const b = await svc.bandeja(AUT);
    expect(b.fondo).toEqual({ ahorradoMinor: '300000', abonadoMinor: '2000', prestadoMinor: '0', disponibleMinor: '302000', desde: null });
    expect([b.porAutorizar, b.autorizados, b.vigenciaDias]).toEqual([[], [], 7]);
  });

  it('lo pedido espera en la bandeja, el más viejo primero, con quién lo pidió', async () => {
    folios['D'] = await pide(D, '200000', '208000');
    folios['N1'] = await pide(N1, '200000', '216000');
    const b = await svc.bandeja(AUT);
    expect(b.porAutorizar.map((p) => [p.folio, p.pedidoPor, p.pedidoPorMi, p.autorizadoEl])).toEqual([
      [folios['D'], PIDE.username, false, null], [folios['N1'], PIDE.username, false, null],
    ]);
  });

  it('quien pidió no autoriza, y no cambia nada', async () => {
    expect(await rechazo(svc.autorizar(folios['D'], PIDE))).toMatchObject({ status: 422, codigo: 'autoriza_quien_pidio' });
    expect(await estado(folios['D'])).toMatchObject({ status: 'por_autorizar', authorized_by: null });
  });

  it('⭐ otra persona autoriza: el préstamo queda autorizado, con quién y hasta cuándo, y compromete el fondo', async () => {
    const antes = Date.now();
    const r = await svc.autorizar(folios['D'], AUT);
    expect(r.prestamo).toMatchObject({ folio: folios['D'], estado: 'autorizado', autorizadoPor: AUT.username, pedidoPor: PIDE.username });
    const vence = Date.parse(r.prestamo.autorizacionVence as string);
    expect(vence).toBeLessThanOrEqual(antes + 7 * 86_400_000 + 60_000);
    expect(vence).toBeLessThanOrEqual(Date.parse(`${primerAbono}T06:00:00Z`));
    expect(vence).toBeGreaterThan(antes);
    expect(r.bandeja.fondo).toMatchObject({ prestadoMinor: '200000', disponibleMinor: '102000' });
    expect(r.bandeja.autorizados.map((p) => p.folio)).toEqual([folios['D']]);
    expect(r.hecho).toContain('Todavía no sale dinero');
    expect(await estado(folios['D'])).toMatchObject({ status: 'autorizado', authorized_by: AUT.id });
    const ev = await enTenant(tenant, async (trx) => (await trx.raw(
      `SELECT e.from_status, e.to_status, e.actor::text AS actor FROM hr.savings_loan_events e
         JOIN hr.savings_loans l ON l.id = e.loan_id WHERE l.folio = ? ORDER BY e.at, e.from_status NULLS FIRST`, [folios['D']])).rows);
    expect(ev).toEqual([
      { from_status: null, to_status: 'por_autorizar', actor: PIDE.id },
      { from_status: 'por_autorizar', to_status: 'autorizado', actor: AUT.id },
    ]);
  });

  it('autorizar dos veces no hace nada: ya no está por autorizar', async () => {
    expect(await rechazo(svc.autorizar(folios['D'], AUT))).toMatchObject({ status: 422, codigo: 'no_por_autorizar' });
  });

  it('⭐ lo que no cabe en el fondo no se autoriza, y la razón dice cuánto hay', async () => {
    const r = await rechazo(svc.autorizar(folios['N1'], AUT));
    expect(r).toMatchObject({ status: 422, codigo: 'pasa_del_fondo' });
    expect(r.mensaje).toBe('En el fondo hay $1,020.00, y el préstamo es de $2,000.00.');
    expect(await estado(folios['N1'])).toMatchObject({ status: 'por_autorizar', authorized_by: null });
  });

  it('no autorizar pide motivo; con motivo queda cancelado por quien autoriza', async () => {
    expect(await rechazo(svc.rechazar(folios['N1'], ' no ', AUT))).toMatchObject({ status: 400, codigo: 'sin_motivo' });
    const r = await svc.rechazar(folios['N1'], 'No alcanza el fondo este mes', AUT);
    expect(r.prestamo).toMatchObject({ estado: 'cancelado', motivoDeCancelacion: 'No alcanza el fondo este mes' });
    expect(r.bandeja.porAutorizar).toEqual([]);
    expect(await estado(folios['N1'])).toMatchObject({ status: 'cancelado', cancelled_by: AUT.id });
    expect(await rechazo(svc.rechazar(folios['N1'], 'otra vez el motivo', AUT))).toMatchObject({ status: 422, codigo: 'no_por_autorizar' });
  });

  it('⭐ dos autorizaciones a la vez que juntas pasan del fondo: pasa una sola', async () => {
    // Quedan $1,020. Cada uno pide $1,000: cabe uno, no los dos.
    folios['N2'] = await pide(N2, '100000', '108000');
    folios['N3'] = await pide(N3, '100000', '108000');
    // Sin forzarla, la carrera casi nunca ocurre y la prueba pasaría aunque no hubiera candado
    // (medido: quitar el candado seguía en verde). Así se fuerza: alguien más tiene el candado del
    // fondo, las dos autorizaciones tienen que esperarlo, y al soltarlo pasan de una en una.
    const candado = await admin.transaction();
    await candado.raw(`SELECT pg_advisory_xact_lock(hashtext('hr.savings_loans:fondo'), hashtext(?::text))`, [tenant]);
    let terminadas = 0;
    const dos = [svc.autorizar(folios['N2'], AUT), svc.autorizar(folios['N3'], AUT)]
      .map((p) => p.finally(() => { terminadas += 1; }));
    await new Promise((listo) => setTimeout(listo, 500));
    expect(terminadas).toBe(0);
    await candado.commit();
    const r = await Promise.allSettled(dos);
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
    const motivo = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect((motivo.reason as HttpException).getResponse()).toMatchObject({ codigo: 'pasa_del_fondo' });
    expect((await svc.bandeja(AUT)).fondo).toMatchObject({ prestadoMinor: '300000', disponibleMinor: '2000' });
  });

  it('otro tenant no ve nada: ni préstamos ni fondo', async () => {
    tenant = OTRO_TENANT;
    try {
      const b = await svc.bandeja(AUT);
      expect([b.porAutorizar, b.autorizados, b.fondo.disponibleMinor]).toEqual([[], [], '0']);
      expect(await rechazo(svc.autorizar(folios['N2'], AUT))).toMatchObject({ status: 404, codigo: 'sin_prestamo' });
    } finally {
      tenant = TENANT_DE_LA_PRUEBA;
    }
  });
});
