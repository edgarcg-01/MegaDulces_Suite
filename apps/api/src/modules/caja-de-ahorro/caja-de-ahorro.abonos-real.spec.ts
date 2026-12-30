import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';
import { CajaDeAhorroPrestamoAutorizarService } from './caja-de-ahorro-prestamo-autorizar.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';

/**
 * `[CAH.1.4d]` — **El cobro de un préstamo por nómina y darlo por saldado, con el servicio REAL contra
 * Postgres** (ley 6): el rol de la app, RLS de verdad, los candados de `cah17` y el recibo del ODS.
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que el abono es lo que el RECIBO cobró (`057`), semana por semana, y no lo que dice el calendario;
 *   · que un descuento antes del primer abono no se le cuenta al préstamo;
 *   · que sólo se salda lo que el recibo ya cubrió, con la semana en que lo cubrió, y que repetirlo no cambia nada;
 *   · que no se pide otro préstamo mientras el recibo sigue descontando uno que la Suite no explica;
 *   · que otro tenant no ve nada.
 *
 * ⚠️ El calendario de un préstamo empieza en un sábado POR VENIR (`cah17`), así que el recibo se siembra
 * en semanas futuras, sólo para las personas de esta prueba. Las demás pruebas de caja de ahorro leen
 * sus propias semanas de 2022 y su propio tenant.
 */
const APP = baseRealDisponible('el cobro de un préstamo de caja de ahorro no se ejerce contra base real', '[CAH.1.4d]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y el cobro de un préstamo no se ejerce contra base real', '[CAH.1.4d]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W = '2022-04-09';
const SELLO = String(Date.now()).slice(-7);
const S = `CAH4dS${SELLO}`;   // socia que ahorra: pone el dinero del fondo
const A = `CAH4dA${SELLO}`;   // aval
const N1 = `CAH4dN${SELLO}1`; // paga completo
const N2 = `CAH4dN${SELLO}2`; // se atrasa
const N3 = `CAH4dN${SELLO}3`; // le descuentan un préstamo de fuera de la Suite
const N4 = `CAH4dN${SELLO}4`; // pide y nadie autoriza
const PERSONAS = [S, A, N1, N2, N3, N4];
const AUTORIDAD = 'Dirección (prueba CAH.1.4d)';
const PIDE = { id: randomUUID(), username: `cah4d_pide_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah4d_autoriza_${SELLO}` };
const ENT = { id: randomUUID(), username: `cah4d_entrega_${SELLO}` };
const COB = { id: randomUUID(), username: `cah4d_cobra_${SELLO}` };
const DOCS: string[] = [];

let tenant = randomUUID();
const TENANT_DE_LA_PRUEBA = tenant;
const OTRO_TENANT = randomUUID();
const CTA = randomUUID();

const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

// Testigo independiente del código: $400.00 a 4 semanas al 0.8 % semanal son $12.80 de interés,
// $412.80 en total, o sea cuatro abonos de $103.20.
const PRINCIPAL = '40000';
const TOTAL = '41280';
const ABONO = '10320';

function cierreDelAnioQueEntra(): { year: number; ultimoSabado: string } {
  const year = Number(todayMx().slice(0, 4)) + 1;
  const d = new Date(Date.UTC(year, 11, 1));
  const primero = 1 + ((6 - d.getUTCDay() + 7) % 7);
  return { year, ultimoSabado: `${year}-12-${String(primero + 7).padStart(2, '0')}` };
}

const diaMas = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const semanaMas = (s: string, n: number): string => diaMas(s, 7 * n);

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

describe.skipIf(!HAY_BASE)('[CAH.1.4d] el cobro de un préstamo de caja de ahorro por nómina, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let pedir: CajaDeAhorroPrestamoService;
  let autorizar: CajaDeAhorroPrestamoAutorizarService;
  let entregar: CajaDeAhorroPrestamoEntregarService;
  let svc: CajaDeAhorroPrestamoAbonosService;
  let P1: string; // el sábado del primer abono
  const folios: Record<string, string> = {};

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  const fila = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT status, settled_by::text AS settled_by, settled_week::text AS settled_week, updated_by::text AS updated_by
       FROM hr.savings_loans WHERE folio = ?`, [folio])).rows[0]);
  const eventos = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT e.from_status, e.to_status, e.actor::text AS actor FROM hr.savings_loan_events e
       JOIN hr.savings_loans l ON l.id = e.loan_id WHERE l.folio = ? ORDER BY e.at, e.from_status NULLS FIRST, e.to_status`, [folio])).rows);
  const pide = (empleado: string) => pedir.pedir({
    clientUuid: randomUUID(), empleado, aval: A, importeMinor: PRINCIPAL, semanas: 4, primerAbono: P1, firmaAval: FIRMA, totalAceptadoMinor: TOTAL,
  }, PIDE);
  /** Una semana del recibo, sembrada como la deja la carga de ContPAQi: un documento por persona y semana. */
  const recibo = async (empleado: string, sabado: string, clave: '056' | '057', importe: string): Promise<void> => {
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: empleado, fechapago: diaMas(sabado, 6), fechainicialpago: sabado,
      fechafinalpago: diaMas(sabado, 6), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave,
      concepto: clave === '056' ? 'Caja de ahorro' : 'Préstamo caja de ahorro', importe, importegravado: 0, importeexento: importe,
      _synced_at: new Date().toISOString(),
    });
  };

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_loans') IS NOT NULL AS prestamo,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.prestamo || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.1.4d] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    svc = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    const hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    // La socia S ahorró $3,000 una semana de 2022: es lo que hay en el fondo.
    await recibo(S, W, '056', '3000.000000');
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert({
      id: CTA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'BBVA', account_label: '0001', alias: `PRUEBA BBVA ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora,
    });
    await enTenant(tenant, async (trx) => {
      for (const u of [PIDE, AUT, ENT, COB]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
    });
    await caja.inscribir({ empleado: S, desde: '2022-01-01', cuotaMinor: '20000', autoridad: AUTORIDAD });
    await caja.asentarSemana(W);
    await caja.fijarTasaDelPrestamo({ condicion: 'no_socio', semanas: 4, tasaPct: '0.8', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    await caja.fijarTopeDelPrestamo({ maximoMinor: '1000000', desde: hoy, autoridad: AUTORIDAD }, PIDE);
    const c = cierreDelAnioQueEntra();
    await caja.fijarCierreDelCiclo({ year: c.year, ultimoSabado: c.ultimoSabado, autoridad: 'Finanzas (prueba)' }, PIDE);
    P1 = (await pedir.paraPedir(PIDE)).primerAbonoPropuesto;
    // N1 y N2 piden, se autorizan y se entregan; N4 pide y se queda esperando.
    for (const [k, e] of [['N1', N1], ['N2', N2]] as const) {
      folios[k] = (await pide(e)).prestamo.folio;
      await autorizar.autorizar(folios[k], AUT);
      await entregar.entregar(folios[k], { cuentaId: CTA, referencia: `SPEI ${k}` }, ENT);
    }
    folios['N4'] = (await pide(N4)).prestamo.folio;
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', PERSONAS).del();
      await admin('finance.bank_accounts').where('id', CTA).del();
    }
    // Lo demás queda en su tenant de un solo uso: lo asentado no se borra (cah17).
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('⭐ antes de que llegue el recibo: Nóminas ve el primer abono de cada préstamo, y nada se cuenta como cobrado', async () => {
    const b = await svc.bandeja(P1, COB);
    expect(b.semana).toBe(P1);
    expect(b.descuentos.filter((d) => d.employeeCode.includes(SELLO))).toEqual([
      { folio: folios['N1'], employeeCode: N1, nombre: `PERSONA DE PRUEBA ${N1}`, n: 1, de: 4, importeMinor: ABONO },
      { folio: folios['N2'], employeeCode: N2, nombre: `PERSONA DE PRUEBA ${N2}`, n: 1, de: 4, importeMinor: ABONO },
    ]);
    const mios = b.enCobro.filter((p) => p.employeeCode.includes(SELLO));
    expect(mios.map((p) => [p.folio, p.abonadoMinor, p.pendienteMinor])).toEqual([[folios['N1'], '0', TOTAL], [folios['N2'], '0', TOTAL]]);
    // Lo que no se ha entregado no se cobra.
    expect(b.enCobro.some((p) => p.folio === folios['N4'])).toBe(false);
  });

  it('una semana que no es sábado no se acepta', async () => {
    expect(await rechazo(svc.bandeja(diaMas(P1, 1), COB))).toMatchObject({ status: 400, codigo: 'semana_invalida' });
  });

  it('⭐ llega el recibo: el abono es lo que el recibo cobró, semana por semana, y lo anterior al primer abono no cuenta', async () => {
    // N1 paga sus cuatro abonos. N2 paga el primero, nada el segundo, $50 el tercero y nada el cuarto,
    // y además trae un descuento de la semana ANTERIOR al primer abono (de otro préstamo).
    for (let i = 0; i < 4; i++) await recibo(N1, semanaMas(P1, i), '057', '103.200000');
    await recibo(N2, semanaMas(P1, -1), '057', '80.000000');
    await recibo(N2, P1, '057', '103.200000');
    await recibo(N2, semanaMas(P1, 2), '057', '50.000000');
    // El recibo de N3 sigue descontando un préstamo que no es de la Suite.
    await recibo(N3, semanaMas(P1, 3), '057', '100.000000');

    const ultima = semanaMas(P1, 3);
    const b = await svc.bandeja(ultima, COB);
    expect(b.ultimaSemanaConDato).toBe(ultima);
    const mios = b.enCobro.filter((p) => p.employeeCode.includes(SELLO));
    // Primero el que el recibo ya cubrió (se puede saldar), luego el atrasado.
    expect(mios.map((p) => p.folio)).toEqual([folios['N1'], folios['N2']]);
    const [p1, p2] = mios;
    expect([p1.abonadoMinor, p1.pendienteMinor, p1.atrasoMinor, p1.saldadoEnLaSemana]).toEqual([TOTAL, '0', '0', ultima]);
    expect(p1.cobroPorSemana.map((s) => s.senal)).toEqual(['completo', 'completo', 'completo', 'completo']);
    // N2: $103.20 + $50.00 = $153.20 cobrados; el calendario esperaba $412.80 a la última semana con dato.
    expect([p2.abonadoMinor, p2.pendienteMinor, p2.esperadoMinor, p2.atrasoMinor, p2.saldadoEnLaSemana])
      .toEqual(['15320', '25960', TOTAL, '25960', null]);
    expect(p2.cobroPorSemana.map((s) => [s.sabado, s.esperadoMinor, s.cobradoMinor, s.senal])).toEqual([
      [P1, ABONO, ABONO, 'completo'],
      // Semana ya cargada sin descuento: cero cobrado (no «sin dato»).
      [semanaMas(P1, 1), ABONO, '0', 'no_cobrado'],
      [semanaMas(P1, 2), ABONO, '5000', 'de_menos'],
      [ultima, ABONO, '0', 'no_cobrado'],
    ]);
    expect(p2.antesDelPrimerAbono).toEqual([{ sabado: semanaMas(P1, -1), cobradoMinor: '8000' }]);
    // Esa semana Nóminas sólo captura el de N2: el de N1 ya está cubierto.
    expect(b.descuentos.filter((d) => d.employeeCode.includes(SELLO)).map((d) => [d.folio, d.n])).toEqual([[folios['N2'], 4]]);
  });

  it('⛔ lo que el recibo no ha cubierto no se salda, y dice cuánto falta', async () => {
    expect(await rechazo(svc.saldar(folios['N2'], COB))).toEqual({
      status: 422, codigo: 'tiene_pendiente',
      mensaje: `Al préstamo ${folios['N2']} le faltan $259.60 según el recibo: no se da por saldado hasta que el recibo cubra el total.`,
    });
    expect(await fila(folios['N2'])).toMatchObject({ status: 'entregado', settled_by: null, settled_week: null });
  });

  it('⛔ lo que no se entregó no se salda, y lo que no existe tampoco', async () => {
    expect(await rechazo(svc.saldar(folios['N4'], COB))).toMatchObject({ status: 422, codigo: 'no_entregado' });
    expect(await rechazo(svc.saldar('CAH-NO-EXISTE', COB))).toMatchObject({ status: 404, codigo: 'sin_prestamo' });
    expect(await fila(folios['N4'])).toMatchObject({ status: 'por_autorizar' });
  });

  it('⭐ se da por saldado lo que el recibo cubrió: con quién y con la semana del recibo, y la bitácora lo dice', async () => {
    const ultima = semanaMas(P1, 3);
    const r = await svc.saldar(folios['N1'], COB);
    expect(r.hecho).toBe(`Préstamo ${folios['N1']} de PERSONA DE PRUEBA ${N1} saldado: el recibo de la semana del ${ultima} completó el total.`);
    expect(await fila(folios['N1'])).toMatchObject({ status: 'saldado', settled_by: COB.id, settled_week: ultima, updated_by: COB.id });
    expect((await eventos(folios['N1'])).slice(-1)).toEqual([{ from_status: 'entregado', to_status: 'saldado', actor: COB.id }]);
    expect(r.bandeja.enCobro.some((p) => p.folio === folios['N1'])).toBe(false);
    const [s] = r.bandeja.saldados.filter((p) => p.folio === folios['N1']);
    expect([s.saldadoPor, s.semanaSaldada, s.abonadoMinor]).toEqual([COB.username, ultima, TOTAL]);
  });

  it('saldarlo otra vez no cambia nada', async () => {
    const r = await svc.saldar(folios['N1'], COB);
    expect(r.hecho).toBe(`El préstamo ${folios['N1']} ya estaba saldado.`);
    expect((await eventos(folios['N1'])).filter((e) => e.to_status === 'saldado')).toHaveLength(1);
  });

  it('⛔ no se pide otro préstamo mientras el recibo descuenta uno que la Suite no explica', async () => {
    const ultima = semanaMas(P1, 3);
    // N3 nunca pidió en la Suite: el descuento es de un préstamo de antes.
    expect(await rechazo(pide(N3))).toMatchObject({ status: 422, codigo: 'paga_prestamo_de_fuera' });
    expect((await rechazo(pide(N3))).mensaje).toContain(`El recibo de la semana del ${ultima} todavía le descuenta préstamo a`);
    // N1 ya está saldado, pero el recibo de su última semana todavía descuenta: tampoco.
    expect(await rechazo(pide(N1))).toMatchObject({ status: 422, codigo: 'paga_prestamo_de_fuera' });
  });

  it('⭐ cuando Nóminas deja de descontar, pide otro; y el descuento del préstamo nuevo no se le cuenta al saldado', async () => {
    // Dos semanas con dato después del último abono de N1, sin descuento para N1: ya puede pedir.
    await recibo(S, semanaMas(P1, 4), '056', '200.000000');
    await recibo(S, semanaMas(P1, 5), '056', '200.000000');
    const nuevo = await pedir.pedir({
      clientUuid: randomUUID(), empleado: N1, aval: A, importeMinor: PRINCIPAL, semanas: 4, primerAbono: semanaMas(P1, 6), firmaAval: FIRMA, totalAceptadoMinor: TOTAL,
    }, PIDE);
    folios['N1b'] = nuevo.prestamo.folio;
    await autorizar.autorizar(folios['N1b'], AUT);
    await entregar.entregar(folios['N1b'], { cuentaId: CTA, referencia: 'SPEI N1B' }, ENT);
    await recibo(N1, semanaMas(P1, 6), '057', '103.200000');

    const b = await svc.bandeja(semanaMas(P1, 7), COB);
    const [viejo] = b.saldados.filter((p) => p.folio === folios['N1']);
    const [n1b] = b.enCobro.filter((p) => p.folio === folios['N1b']);
    expect([viejo.abonadoMinor, viejo.sobrepagoMinor]).toEqual([TOTAL, '0']);
    expect([n1b.abonadoMinor, n1b.pendienteMinor, n1b.antesDelPrimerAbono.length]).toEqual([ABONO, '30960', 0]);
    expect(b.descuentos.filter((d) => d.employeeCode === N1).map((d) => [d.folio, d.n])).toEqual([[folios['N1b'], 2]]);
  });

  it('otro tenant no ve nada, ni salda', async () => {
    tenant = OTRO_TENANT;
    try {
      const b = await svc.bandeja(undefined, COB);
      expect([b.enCobro.length, b.saldados.length, b.descuentos.length]).toEqual([0, 0, 0]);
      expect(await rechazo(svc.saldar(folios['N2'], COB))).toMatchObject({ status: 404, codigo: 'sin_prestamo' });
    } finally {
      tenant = TENANT_DE_LA_PRUEBA;
    }
  });
});
