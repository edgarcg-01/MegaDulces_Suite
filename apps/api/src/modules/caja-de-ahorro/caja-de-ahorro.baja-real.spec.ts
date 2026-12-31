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
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';

/**
 * `[CAH.1.1c]` — **La liquidación de quien se da de baja, contra Postgres** (Edgar, 2026-12-29).
 *
 * Lo que se prueba acá y no puede probar una doble: que la baja abra su liquidación en la misma
 * transacción; que la liquidación lea el ahorro del libro y lo pendiente del préstamo contra el
 * recibo; que frene mientras falta registrar una semana; que su ahorro pague primero su préstamo
 * (y lo salde, aunque sea antes del primer abono); que lo transferido quede como deuda del fondo;
 * que quien registró la baja no la entregue; que repetir no duplique; y que la base no deje editar
 * lo entregado. Los tres controles del libro siguen cuadrando después.
 *
 * Semanas de noviembre de 2022: las de las otras pruebas del frente no se tocan. Tenant al azar.
 */
const APP = baseRealDisponible('la liquidación de una baja no se ejerce contra base real', '[CAH.1.1c]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y la liquidación de una baja no se ejerce contra base real', '[CAH.1.1c]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2022-11-05';
const W2 = '2022-11-12';
const W3 = '2022-11-19';   // la última semana que se le paga como socio (el viernes 25)
const BAJA = '2022-11-26';
const SELLO = String(Date.now()).slice(-7);
const S1 = `CAH1cA${SELLO}`;  // ahorró $1,000 y debe $412.80: salda y se le transfieren $587.20
const S2 = `CAH1cB${SELLO}`;  // ahorró $100 y debe $412.80: no se le entrega nada y faltan $312.80
const S3 = `CAH1cC${SELLO}`;  // ahorró $350 sin préstamo; su última semana llega sin registrar
const S4 = `CAH1cD${SELLO}`;  // su liquidación se cancela
const AV = `CAH1cV${SELLO}`;  // aval
const PERSONAS = [S1, S2, S3, S4, AV];
const AUTORIDAD = 'Dirección (prueba CAH.1.1c)';
const SP = { id: randomUUID(), username: `cah1c_sp_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah1c_aut_${SELLO}` };
const TES = { id: randomUUID(), username: `cah1c_tes_${SELLO}` };
const DOCS: string[] = [];
const tenant = randomUUID();
const CTA = randomUUID();
const ALIAS = `PRUEBA BBVA ${SELLO}`;

const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

// Testigo independiente del código: $400.00 a 4 semanas al 0.8 % semanal son $12.80 de interés, $412.80.
const PRINCIPAL = '40000';
const TOTAL = '41280';

const diaMas = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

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

describe.skipIf(!HAY_BASE)('[CAH.1.1c] la liquidación de quien se da de baja, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let abonos: CajaDeAhorroPrestamoAbonosService;
  let svc: CajaDeAhorroBajaService;
  const folios: Record<string, string> = {};
  const bajas: Record<string, string> = {};

  const enTenant = <T>(f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      return f(trx);
    });
  /** El saldo de una cuenta fija por su código, o la de ahorro de una persona por su número. */
  const saldo = (code: string) => enTenant(async (trx) => {
    const persona = code.startsWith('AHORRO:') ? code.slice(7) : null;
    const r = (await trx.raw(
      `SELECT coalesce(b.balance_minor, 0)::text AS s FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE ${persona ? 'a.holder_ref = ? AND a.code LIKE \'AHORRO:%\'' : 'a.code = ?'}`, [persona ?? code])).rows;
    if (!r.length) throw new Error(`no existe la cuenta ${code}`);
    return String(r[0].s);
  });
  const recibo = async (empleado: string, sabado: string, importe: string): Promise<void> => {
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: empleado, fechapago: diaMas(sabado, 6), fechainicialpago: sabado,
      fechafinalpago: diaMas(sabado, 6), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave: '056',
      concepto: 'Caja de ahorro', importe, importegravado: 0, importeexento: importe, _synced_at: new Date().toISOString(),
    });
  };
  const porFolio = async (folio: string) => (await svc.bandeja(TES)).porEntregar.find((b) => b.folio === folio);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_withdrawals') IS NOT NULL AS baja,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.baja || !piezas.libro) {
      throw new Error(`[CAH.1.1c] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    const pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    const autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    const entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    abonos = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    svc = new CajaDeAhorroBajaService(ctx, tk, abonos, entregar);
    const hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(S1, W1, '500.000000');
    await recibo(S1, W2, '500.000000');
    await recibo(S2, W1, '100.000000');
    await recibo(S3, W1, '300.000000');
    await recibo(S4, W1, '200.000000');
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert({
      id: CTA, tenant_id: tenant, bank: 'BBVA', account_label: '0001', alias: ALIAS, kind: 'bank', active: true, created_at: ahora, updated_at: ahora,
    });
    await enTenant(async (trx) => {
      for (const u of [SP, AUT, TES]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', SP.id]);
    });
    for (const s of [S1, S2, S3, S4]) await caja.inscribir({ empleado: s, desde: '2022-11-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(W1);
    await caja.asentarSemana(W2);
    await caja.fijarTasaDelPrestamo({ condicion: 'socio', semanas: 4, tasaPct: '0.8', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, SP);
    await caja.fijarTopeDelPrestamo({ maximoMinor: '1000000', desde: hoy, autoridad: AUTORIDAD }, SP);
    const c = cierreDelAnioQueEntra();
    await caja.fijarCierreDelCiclo({ year: c.year, ultimoSabado: c.ultimoSabado, autoridad: 'Finanzas (prueba)' }, SP);
    const P1 = (await pedir.paraPedir(SP)).primerAbonoPropuesto;
    for (const [k, e] of [['S1', S1], ['S2', S2]] as const) {
      folios[k] = (await pedir.pedir({
        clientUuid: randomUUID(), empleado: e, aval: AV, importeMinor: PRINCIPAL, semanas: 4, primerAbono: P1, firmaAval: FIRMA, totalAceptadoMinor: TOTAL,
      }, SP)).prestamo.folio;
      await autorizar.autorizar(folios[k], AUT);
      await entregar.entregar(folios[k], { cuentaId: CTA, referencia: `SPEI ${k}` }, TES);
    }
    // La baja la registra Servicios al Personal; su última semana (W3) todavía no llega al recibo.
    for (const [k, e] of [['S1', S1], ['S2', S2], ['S3', S3], ['S4', S4]] as const) {
      const r = await caja.darDeBajaSocio(e, { el: BAJA, motivo: 'renuncia (prueba)' }, undefined, SP);
      bajas[k] = /BCA-\d{4}-\d+/.exec(r.hecho)?.[0] ?? '';
    }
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
    // Lo demás queda en su tenant de un solo uso: lo asentado no se borra.
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('⭐ la baja abre su liquidación por entregar, con folio, y lo dice', async () => {
    expect(Object.values(bajas).every((f) => /^BCA-\d{4}-\d{4}$/.test(f))).toBe(true);
    expect(new Set(Object.values(bajas)).size).toBe(4);
    const b = await svc.bandeja(TES);
    expect(b.porEntregar.map((x) => x.folio).sort()).toEqual(Object.values(bajas).sort());
  });

  it('⛔ mientras la nómina de su última semana no llega, no se entrega', async () => {
    // El recibo de este tenant llega hasta W2; la baja es en W3. (Otras pruebas pueden traer semanas
    // posteriores a la base: por eso sólo se afirma si de verdad no llegó.)
    const x = await porFolio(bajas['S3']);
    if (x?.bloqueo?.motivo === 'nomina_sin_su_ultima_semana') {
      expect(await rechazo(svc.entregar(bajas['S3'], {}, TES))).toMatchObject({ status: 422, codigo: 'nomina_sin_su_ultima_semana' });
    }
    await recibo(S3, W3, '50.000000');
  });

  it('⛔ con su última semana en el recibo pero sin registrar, no se entrega y dice cuál registrar', async () => {
    const x = await porFolio(bajas['S3']);
    expect(x?.bloqueo).toMatchObject({ motivo: 'semanas_sin_registrar' });
    expect(x?.bloqueo?.razon).toContain(W3);
    expect(await rechazo(svc.entregar(bajas['S3'], { cuentaId: CTA, referencia: 'SPEI S3' }, TES)))
      .toMatchObject({ status: 422, codigo: 'semanas_sin_registrar' });
    await caja.asentarSemana(W3);
  });

  it('⭐ en vivo: sólo lo ahorrado; su ahorro paga primero su préstamo y lo que falta va al finiquito y al aval', async () => {
    const [a, b, c] = [await porFolio(bajas['S1']), await porFolio(bajas['S2']), await porFolio(bajas['S3'])];
    expect(a?.liquidacion).toEqual({ ahorroMinor: '100000', pendienteMinor: TOTAL, compensadoMinor: TOTAL, aEntregarMinor: '58720', faltaMinor: '0' });
    expect(b?.liquidacion).toEqual({ ahorroMinor: '10000', pendienteMinor: TOTAL, compensadoMinor: '10000', aEntregarMinor: '0', faltaMinor: '31280' });
    expect(c?.liquidacion).toEqual({ ahorroMinor: '35000', pendienteMinor: '0', compensadoMinor: '0', aEntregarMinor: '35000', faltaMinor: '0' });
    expect(b?.prestamo).toEqual({ folio: folios['S2'], avalCodigo: AV, avalNombre: `PERSONA DE PRUEBA ${AV}` });
    expect([a?.bloqueo, b?.bloqueo, c?.bloqueo]).toEqual([null, null, null]);
  });

  it('⛔ quien registró la baja no la entrega', async () => {
    expect((await svc.bandeja(SP)).porEntregar.every((x) => !x.puedoEntregar)).toBe(true);
    expect(await rechazo(svc.entregar(bajas['S1'], { cuentaId: CTA, referencia: 'SPEI B1' }, SP))).toMatchObject({ status: 422, codigo: 'misma_persona' });
  });

  it('⛔ si sale dinero, pide la cuenta y la referencia', async () => {
    expect(await rechazo(svc.entregar(bajas['S1'], { referencia: 'SPEI B1' }, TES))).toMatchObject({ status: 400, codigo: 'sin_cuenta' });
    expect(await rechazo(svc.entregar(bajas['S1'], { cuentaId: CTA, referencia: '  ' }, TES))).toMatchObject({ status: 400, codigo: 'sin_referencia' });
  });

  it('⭐ entregar: un asiento; su préstamo queda saldado por la baja aunque no llegue su primer abono; el fondo debe lo transferido', async () => {
    const deudaAntes = BigInt(await saldo('FONDO_CAJA_AHORRO_DEBE'));
    const r = await svc.entregar(bajas['S1'], { cuentaId: CTA, referencia: 'spei b1' }, TES);
    expect(r.hecho).toContain('$587.20');
    expect(r.hecho).toContain('quedó saldado');
    expect(await saldo(`AHORRO:${S1}`)).toBe('0');
    expect(BigInt(await saldo('FONDO_CAJA_AHORRO_DEBE')) - deudaAntes).toBe(58720n);
    const fila = await enTenant(async (trx) => (await trx.raw(
      `SELECT w.status, w.payout_minor::text AS payout, w.offset_minor::text AS offset, w.transfer_reference AS ref, w.delivered_by::text AS por,
              l.status AS prestamo, l.settled_week::text AS semana, (l.settled_withdrawal_id = w.id) AS por_la_baja
         FROM hr.savings_withdrawals w JOIN hr.savings_loans l ON l.id = w.loan_id WHERE w.folio = ?`, [bajas['S1']])).rows[0]);
    expect(fila).toMatchObject({ status: 'entregado', payout: '58720', offset: TOTAL, ref: 'SPEI B1', por: TES.id, prestamo: 'saldado', por_la_baja: true });
    const n = await enTenant(async (trx) => (await trx.raw(
      `SELECT count(*)::int AS n FROM cashbook.entries WHERE event_ref = ?`, [`cah:retiro:${bajas['S1']}`])).rows[0].n);
    expect(n).toBe(1);
  });

  it('repetir no duplica', async () => {
    const r = await svc.entregar(bajas['S1'], { cuentaId: CTA, referencia: 'SPEI B1' }, TES);
    expect(r.hecho).toContain('ya estaba entregada');
    const n = await enTenant(async (trx) => (await trx.raw(
      `SELECT count(*)::int AS n FROM cashbook.entries WHERE event_ref = ?`, [`cah:retiro:${bajas['S1']}`])).rows[0].n);
    expect(n).toBe(1);
  });

  it('⭐ si su ahorro no alcanza: no sale dinero, su préstamo sigue vivo con lo cobrado, y lo que falta lo dice con el aval', async () => {
    const r = await svc.entregar(bajas['S2'], {}, TES);
    expect(r.hecho).toContain('No se le transfirió nada');
    expect(r.hecho).toContain('Faltan $312.80');
    expect(r.hecho).toContain(AV);
    const cobro = (await abonos.bandeja(undefined, TES)).enCobro.find((p) => p.folio === folios['S2']);
    expect(cobro?.pendienteMinor).toBe('31280');
    expect(cobro?.compensadoConAhorro?.importeMinor).toBe('10000');
    expect(cobro?.estado).toBe('entregado');
  });

  it('sin préstamo se le transfiere todo lo ahorrado', async () => {
    await svc.entregar(bajas['S3'], { cuentaId: CTA, referencia: 'SPEI B3' }, TES);
    expect(await saldo(`AHORRO:${S3}`)).toBe('0');
  });

  it('cancelar pide motivo; cancelada ya no se entrega', async () => {
    expect(await rechazo(svc.cancelar(bajas['S4'], { motivo: ' ' }, TES))).toMatchObject({ status: 400, codigo: 'sin_motivo' });
    await svc.cancelar(bajas['S4'], { motivo: 'se reincorporó (prueba)' }, TES);
    expect(await rechazo(svc.entregar(bajas['S4'], { cuentaId: CTA, referencia: 'X' }, TES))).toMatchObject({ status: 409, codigo: 'no_esta_por_entregar' });
    expect(await saldo(`AHORRO:${S4}`)).toBe('20000');
  });

  it('⭐ después de las bajas, los tres controles del libro siguen cuadrando, y el libro de la persona dice su liquidación', async () => {
    const l = await caja.verLibro();
    expect(l.controles.cuentasContraAsientos.cuadra).toBe(true);
    expect(l.controles.sumaCero.cuadra).toBe(true);
    expect(l.controles.reciboContraLibro.cuadra).toBe(true);
    expect(l.pagadoEnBajasMinor).toBe(String(58720 + 35000));
    expect(l.retenidoNoEnviadoMinor).toBe(String(100000 + 10000 + 35000 + 20000));
    const p = await caja.verLibroDelAhorrador(S1);
    expect(p.movimientos.filter((m) => m.tipo === 'baja').map((m) => [m.cuenta, m.centavos, m.folioDeBaja]))
      .toEqual(expect.arrayContaining([['ahorro', '-100000', bajas['S1']], ['prestamo', TOTAL, bajas['S1']]]));
  });

  it('⛔ la base no deja editar ni borrar lo entregado, ni entregar con cuentas que no cierran', async () => {
    const intento = (sql: string, p: unknown[]) => enTenant((trx) => trx.raw(sql, p)).then(() => 'aceptó', (e: { message: string }) => e.message);
    expect(await intento(`UPDATE hr.savings_withdrawals SET payout_minor = 1 WHERE folio = ?`, [bajas['S1']])).toContain('ya no cambia');
    expect(await intento(`DELETE FROM hr.savings_withdrawals WHERE folio = ?`, [bajas['S3']])).toMatch(/no se borra|permission denied/);
    const nueva = await enTenant(async (trx) => (await trx.raw(
      `SELECT member_id::text AS m FROM hr.savings_withdrawals WHERE folio = ?`, [bajas['S4']])).rows[0].m);
    expect(await intento(
      `INSERT INTO hr.savings_withdrawals (tenant_id, folio, member_id, employee_code, employee_name, left_on, status)
       VALUES (?::uuid, 'BCA-PRUEBA-1', ?::uuid, 'X', 'X', '2022-11-19', 'entregado')`, [tenant, nueva])).toMatch(/nace por entregar|violates check/);
    // Entregar con importes que no cierran: lo frena el candado, no el servicio.
    expect(await intento(`INSERT INTO hr.savings_withdrawals (tenant_id, folio, member_id, employee_code, employee_name, left_on)
       VALUES (?::uuid, 'BCA-PRUEBA-2', ?::uuid, ?, 'X', '2022-11-26')`, [tenant, nueva, S4])).toBe('aceptó');
    expect(await intento(
      `UPDATE hr.savings_withdrawals SET status = 'entregado', savings_minor = 100, loan_pending_minor = 0, offset_minor = 0,
              payout_minor = 90, shortfall_minor = 0, delivery_method = 'transferencia', transfer_account_id = ?::uuid,
              transfer_reference = 'X', delivered_by = ?::uuid, delivered_at = now(), cashbook_entry_id = gen_random_uuid()
        WHERE folio = 'BCA-PRUEBA-2' RETURNING folio`, [CTA, TES.id])).toMatch(/importes_ck/);
  });

  it('otro tenant no ve nada', async () => {
    const ctx = { requireTenantId: () => randomUUID(), run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    const otro = new CajaDeAhorroBajaService(ctx, tk, new CajaDeAhorroPrestamoAbonosService(ctx, tk), new CajaDeAhorroPrestamoEntregarService(ctx, tk));
    const b = await otro.bandeja(TES);
    expect(b.porEntregar.filter((x) => x.employeeCode.includes(SELLO))).toEqual([]);
    expect(await rechazo(otro.entregar(bajas['S3'], {}, TES))).toMatchObject({ status: 404, codigo: 'sin_baja' });
  });
});
