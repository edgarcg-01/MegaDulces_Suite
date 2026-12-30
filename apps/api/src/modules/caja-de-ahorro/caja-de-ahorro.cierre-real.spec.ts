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
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';

/**
 * `[CAH.1.5]` — **El cierre del ciclo, contra Postgres** (Edgar, 2026-12-29).
 *
 * El caso, en centavos, calculado a mano (testigo independiente del código):
 *  · Ciclo 2021, última semana el sábado 2021-12-04. A ahorró 1,000.00; B 400.00 y debe un préstamo de
 *    412.80 (400.00 a 4 semanas al 0.8 % semanal); C 300.00 + 100.00 de su última semana = 400.00.
 *    Nada se envió al fondo: la empresa retuvo 180,000. El préstamo de B lo adelantó la empresa: el
 *    fondo le debe 40,000. El estado de cuenta del fondo dice 3,000 (sus intereses).
 *  · Primer cierre: tiene = 3,000 + 180,000 − 40,000 + min(41,280, 40,000) = 183,000; rinde 3,000.
 *    Reparto a prorrata, residuo mayor (empate → número menor): A 1,667 · B 667 · C 666.
 *  · Antes de autorizar llega tarde otra semana de A (100.00): ya no es lo que se abrió. Se cancela y se
 *    abre otro: ahorrado 190,000, retenido 190,000, rinde 3,000. A 1,737 · B 632 · C 631.
 *    A recibe 111,737; a B se le cobran 40,632 de su préstamo y le faltan 648; C recibe 40,631.
 *    El fondo regresa 152,368 + 40,000 − 190,000 = 2,368.
 *  · Al terminar no queda nada retenido sin enviar y los tres controles del libro cuadran.
 *
 * El ciclo de 2021 se siembra como superusuario: el servicio sólo deja registrar cierres de hoy en
 * adelante, y este caso necesita uno que ya terminó. Tenant al azar.
 */
const APP = baseRealDisponible('el cierre del ciclo no se ejerce contra base real', '[CAH.1.5]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y el cierre del ciclo no se ejerce contra base real', '[CAH.1.5]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2021-11-20';
const W2 = '2021-11-27';
const W3 = '2021-12-04';   // la última semana del ciclo
const SELLO = String(Date.now()).slice(-7);
const A = `CAH15A${SELLO}`;
const B = `CAH15B${SELLO}`;
const C = `CAH15C${SELLO}`;
const AV = `CAH15V${SELLO}`;
const PERSONAS = [A, B, C, AV];
const AUTORIDAD = 'Dirección (prueba CAH.1.5)';
const SP = { id: randomUUID(), username: `cah15_sp_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah15_aut_${SELLO}` };
const TES = { id: randomUUID(), username: `cah15_tes_${SELLO}` };
const DOCS: string[] = [];
const tenant = randomUUID();
const CTA = randomUUID();
const ALIAS = `PRUEBA STDR ${SELLO}`;
const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');
const PRINCIPAL = '40000';
const TOTAL = '41280';
const BANCO = '3000';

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

describe.skipIf(!HAY_BASE)('[CAH.1.5] el cierre del ciclo, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let abonos: CajaDeAhorroPrestamoAbonosService;
  let svc: CajaDeAhorroCierreService;
  let prestamoB = '';
  let primero = '';
  let folio = '';

  const enTenant = <T>(f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      return f(trx);
    });
  const saldo = (code: string) => enTenant(async (trx) => {
    const persona = code.startsWith('AHORRO:') ? code.slice(7) : null;
    const r = (await trx.raw(
      `SELECT coalesce(b.balance_minor, 0)::text AS s FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
        WHERE ${persona ? 'a.holder_ref = ? AND a.code LIKE \'AHORRO:%\'' : 'a.code = ?'}`, [persona ?? code])).rows;
    return r.length ? String(r[0].s) : 'sin cuenta';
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
  const renglones = (x: { renglones: readonly { employeeCode: string; parteMinor: string; compensadoMinor: string; aEntregarMinor: string; faltaMinor: string }[] } | null) =>
    Object.fromEntries((x?.renglones ?? []).map((r) => [r.employeeCode, [r.parteMinor, r.compensadoMinor, r.aEntregarMinor, r.faltaMinor]]));

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_closings') IS NOT NULL AS cierre,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.cierre || !piezas.libro) {
      throw new Error(`[CAH.1.5] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    const pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    const autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    const entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    abonos = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    svc = new CajaDeAhorroCierreService(ctx, tk, abonos, entregar);
    const hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(A, W1, '500.000000');
    await recibo(A, W2, '500.000000');
    await recibo(B, W1, '200.000000');
    await recibo(B, W2, '200.000000');
    await recibo(C, W1, '300.000000');
    await recibo(C, W3, '100.000000');   // su última semana llega sin registrar
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert({
      id: CTA, tenant_id: tenant, bank: 'Santander', account_label: '0002', alias: ALIAS, kind: 'bank', active: true, created_at: ahora, updated_at: ahora,
    });
    await admin('hr.savings_cycles').insert({ tenant_id: tenant, year: 2021, last_deduction_on: W3, authority: AUTORIDAD });
    await enTenant(async (trx) => {
      for (const u of [SP, AUT, TES]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', SP.id]);
    });
    for (const s of [A, B, C]) await caja.inscribir({ empleado: s, desde: '2021-11-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(W1);
    await caja.asentarSemana(W2);
    await caja.fijarTasaDelPrestamo({ condicion: 'socio', semanas: 4, tasaPct: '0.8', base: 'semanal', desde: hoy, autoridad: AUTORIDAD }, SP);
    await caja.fijarTopeDelPrestamo({ maximoMinor: '1000000', desde: hoy, autoridad: AUTORIDAD }, SP);
    const c = cierreDelAnioQueEntra();
    await caja.fijarCierreDelCiclo({ year: c.year, ultimoSabado: c.ultimoSabado, autoridad: 'Finanzas (prueba)' }, SP);
    const P1 = (await pedir.paraPedir(SP)).primerAbonoPropuesto;
    prestamoB = (await pedir.pedir({
      clientUuid: randomUUID(), empleado: B, aval: AV, importeMinor: PRINCIPAL, semanas: 4, primerAbono: P1, firmaAval: FIRMA, totalAceptadoMinor: TOTAL,
    }, SP)).prestamo.folio;
    await autorizar.autorizar(prestamoB, AUT);
    await entregar.entregar(prestamoB, { cuentaId: CTA, referencia: 'SPEI PB' }, TES);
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
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('⛔ con una semana del ciclo sin registrar no se abre, y dice cuál', async () => {
    const v = await svc.ver(TES);
    expect(v.ciclo).toMatchObject({ anio: 2021, ultimaSemana: W3, pagoDeLaUltima: '2021-12-10' });
    expect(v.bloqueo).toMatchObject({ motivo: 'semanas_sin_registrar' });
    expect(v.bloqueo?.razon).toContain(W3);
    expect(await rechazo(svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-12-31', referencia: 'EDO CTA DIC' }, TES)))
      .toMatchObject({ status: 422, codigo: 'semanas_sin_registrar' });
    await caja.asentarSemana(W3);
  });

  it('antes del banco dice lo que ya sabe: ahorrado, retenido, la deuda del fondo y lo cobrable', async () => {
    const v = await svc.ver(TES);
    expect(v.bloqueo).toBeNull();
    expect(v.antesDelBanco).toEqual({
      socios: 3, ahorradoMinor: '180000', retenidoMinor: '180000', deudaDelFondoMinor: PRINCIPAL,
      cobrableMinor: '40000', noRepartibleMinor: '1280', explicadoMinor: '0',
    });
  });

  it('⛔ abrir pide el saldo, la fecha (después del corte) y de qué estado de cuenta sale', async () => {
    expect(await rechazo(svc.abrir({ fecha: '2021-12-31', referencia: 'X' }, TES))).toMatchObject({ status: 400, codigo: 'sin_saldo' });
    expect(await rechazo(svc.abrir({ saldoDelBancoMinor: '30.00', fecha: '2021-12-31', referencia: 'X' }, TES))).toMatchObject({ status: 400, codigo: 'sin_saldo' });
    expect(await rechazo(svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-11-30', referencia: 'X' }, TES))).toMatchObject({ status: 400, codigo: 'fecha_antes_del_corte' });
    expect(await rechazo(svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-12-31', referencia: ' ' }, TES))).toMatchObject({ status: 400, codigo: 'sin_referencia' });
  });

  it('⭐ abrir fija el rendimiento y lo de cada socio, a prorrata y al centavo', async () => {
    const r = await svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-12-31', referencia: 'edo cta dic 2021' }, TES);
    primero = r.vista.cierre?.folio ?? '';
    expect(primero).toMatch(/^CCA-\d{4}-\d{4}$/);
    expect(r.hecho).toContain('$30.00');
    const c = r.vista.cierre;
    expect(c?.estado).toBe('por_autorizar');
    expect(c?.rendimiento).toMatchObject({ tieneMinor: '183000', ahorradoMinor: '180000', rendimientoMinor: BANCO, noRepartibleMinor: '1280', diferenciaMinor: '4280' });
    expect(renglones(c)).toEqual({ [A]: ['1667', '0', '101667', '0'], [B]: ['667', '40667', '0', '613'], [C]: ['666', '0', '40666', '0'] });
    expect([c?.aEntregarMinor, c?.compensadoMinor, c?.regresoMinor]).toEqual(['142333', '40667', '2333']);
    expect(c?.puedoAutorizar).toBe(false);
    expect(await rechazo(svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-12-31', referencia: 'X' }, TES))).toMatchObject({ status: 409, codigo: 'ya_abierto' });
  });

  it('⛔ quien lo abrió no lo autoriza', async () => {
    expect(await rechazo(svc.autorizar(primero, TES))).toMatchObject({ status: 422, codigo: 'misma_persona' });
  });

  it('⛔ si algo cambió desde que se abrió, no se autoriza: se cancela (con motivo) y se abre otro', async () => {
    await recibo(A, W3, '100.000000');
    await caja.asentarSemana(W3);
    expect((await svc.ver(AUT)).cierre?.cambioDesdeQueSeAbrio).toBe(true);
    expect(await rechazo(svc.autorizar(primero, AUT))).toMatchObject({ status: 409, codigo: 'cambio_desde_que_se_abrio' });
    expect(await rechazo(svc.cancelar(primero, { motivo: ' ' }, TES))).toMatchObject({ status: 400, codigo: 'sin_motivo' });
    await svc.cancelar(primero, { motivo: 'llegó tarde una semana (prueba)' }, TES);
    const r = await svc.abrir({ saldoDelBancoMinor: BANCO, fecha: '2021-12-31', referencia: 'EDO CTA DIC 2021' }, TES);
    folio = r.vista.cierre?.folio ?? '';
    expect(folio).not.toBe(primero);
    expect(r.vista.cancelados.map((x) => x.folio)).toEqual([primero]);
    expect(renglones(r.vista.cierre)).toEqual({ [A]: ['1737', '0', '111737', '0'], [B]: ['632', '40632', '0', '648'], [C]: ['631', '0', '40631', '0'] });
    expect([r.vista.cierre?.aEntregarMinor, r.vista.cierre?.regresoMinor]).toEqual(['152368', '2368']);
  });

  it('⭐ autorizar asienta el reparto y fija lo de cada socio', async () => {
    const r = await svc.autorizar(folio, AUT);
    expect(r.vista.cierre?.estado).toBe('autorizado');
    expect(r.hecho).toContain('$23.68');
    expect([await saldo(`AHORRO:${A}`), await saldo(`AHORRO:${B}`), await saldo(`AHORRO:${C}`)]).toEqual(['111737', '40632', '40631']);
    expect(renglones(r.vista.cierre)).toEqual({ [A]: ['1737', '0', '111737', '0'], [B]: ['632', '40632', '0', '648'], [C]: ['631', '0', '40631', '0'] });
    expect(r.vista.cierre?.renglones.every((x) => x.estado === 'por_entregar')).toBe(true);
    expect((await svc.autorizar(folio, AUT)).hecho).toContain('ya estaba autorizado');
    const n = await enTenant(async (trx) => (await trx.raw(`SELECT count(*)::int AS n FROM cashbook.entries WHERE event_ref = ?`, [`cah:cierre:${folio}`])).rows[0].n);
    expect(n).toBe(1);
  });

  it('⛔ con el cierre autorizado no entra un envío, y no se entrega antes del regreso del fondo', async () => {
    expect(await rechazo(caja.registrarEnvioSinTransferencia(W1, SP))).toMatchObject({ status: 409, codigo: 'cierre_autorizado' });
    expect(await rechazo(svc.entregar(folio, A, { cuentaId: CTA, referencia: 'SPEI A' }, TES))).toMatchObject({ status: 409, codigo: 'sin_regreso' });
    expect(await rechazo(svc.cancelar(folio, { motivo: 'X' }, TES))).toMatchObject({ status: 409, codigo: 'ya_autorizado' });
  });

  it('⛔ el regreso del fondo tiene que ser exactamente lo que hace falta, con cuenta y referencia', async () => {
    expect(await rechazo(svc.registrarRegreso(folio, { cuentaId: CTA, referencia: 'SPEI R', centavos: '2369' }, TES)))
      .toMatchObject({ status: 422, codigo: 'regreso_distinto' });
    expect(await rechazo(svc.registrarRegreso(folio, { referencia: 'SPEI R', centavos: '2368' }, TES))).toMatchObject({ status: 400, codigo: 'sin_cuenta' });
  });

  it('⭐ el regreso entra al banco de la empresa y salda la deuda del fondo', async () => {
    const r = await svc.registrarRegreso(folio, { cuentaId: CTA, referencia: 'spei regreso', centavos: '2368' }, TES);
    expect(r.vista.cierre?.estado).toBe('regresado');
    expect(r.hecho).toContain('$400.00');
    expect(await saldo('FONDO_CAJA_AHORRO_DEBE')).toBe('0');
    expect(await saldo('FONDO_CAJA_AHORRO_REGRESO')).toBe('37632');
  });

  it('⛔ quien autorizó no entrega; si sale dinero, pide cuenta y referencia', async () => {
    expect(await rechazo(svc.entregar(folio, A, { cuentaId: CTA, referencia: 'SPEI A' }, AUT))).toMatchObject({ status: 422, codigo: 'misma_persona' });
    expect(await rechazo(svc.entregar(folio, A, { referencia: 'SPEI A' }, TES))).toMatchObject({ status: 400, codigo: 'sin_cuenta' });
    expect(await rechazo(svc.entregar(folio, 'NADIE', {}, TES))).toMatchObject({ status: 404, codigo: 'sin_socio' });
  });

  it('⭐ entregar: su cuenta de ahorro queda en cero; repetir no duplica', async () => {
    const r = await svc.entregar(folio, A, { cuentaId: CTA, referencia: 'spei a' }, TES);
    expect(r.hecho).toContain('$1,117.37');
    expect(await saldo(`AHORRO:${A}`)).toBe('0');
    expect((await svc.entregar(folio, A, { cuentaId: CTA, referencia: 'SPEI A' }, TES)).hecho).toContain('ya estaba entregado');
    const n = await enTenant(async (trx) => (await trx.raw(`SELECT count(*)::int AS n FROM cashbook.entries WHERE event_ref = ?`, [`cah:cierre:${folio}:${A}`])).rows[0].n);
    expect(n).toBe(1);
  });

  it('`[CAH.1.6]` su libro dice el reparto y la entrega del cierre con su folio, no como semanas', async () => {
    const m = (await caja.verLibroDelAhorrador(A)).movimientos.filter((x) => x.cuenta === 'ahorro' && x.tipo !== 'semana');
    expect(m.map((x) => [x.tipo, x.folioDeCierre, x.semana, x.recibos])).toEqual([
      ['reparto', folio, null, []], ['cierre', folio, null, []],
    ]);
  });

  it('⭐ si su ahorro y su parte no alcanzan: no sale dinero, se cobra lo que hay y lo que falta lo dice con el aval', async () => {
    const r = await svc.entregar(folio, B, {}, TES);
    expect(r.hecho).toContain('no se le transfirió nada');
    expect(r.hecho).toContain('Faltan $6.48');
    expect(r.hecho).toContain(AV);
    expect(await saldo(`AHORRO:${B}`)).toBe('0');
    const cobro = (await abonos.bandeja(undefined, TES)).enCobro.find((p) => p.folio === prestamoB);
    expect(cobro?.pendienteMinor).toBe('648');
    expect(cobro?.estado).toBe('entregado');
  });

  it('⭐ con el último socio el cierre queda entregado', async () => {
    const r = await svc.entregar(folio, C, { cuentaId: CTA, referencia: 'SPEI C' }, TES);
    expect(r.hecho).toContain('quedó entregado');
    expect(await saldo(`AHORRO:${C}`)).toBe('0');
    const v = await svc.ver(TES);
    // El ciclo de 2021 ya está cerrado: ahora toca el que entra.
    expect(v.ciclo?.anio).toBe(cierreDelAnioQueEntra().year);
    expect(v.cierre).toBeNull();
    const estado = await enTenant(async (trx) => (await trx.raw(`SELECT status, finished_at IS NOT NULL AS fin FROM hr.savings_closings WHERE folio = ?`, [folio])).rows[0]);
    expect(estado).toEqual({ status: 'entregado', fin: true });
  });

  it('⭐ al terminar, los tres controles del libro cuadran y no queda nada retenido sin enviar', async () => {
    const l = await caja.verLibro();
    expect(l.controles.cuentasContraAsientos.cuadra).toBe(true);
    expect(l.controles.sumaCero.cuadra).toBe(true);
    expect(l.controles.reciboContraLibro.cuadra).toBe(true);
    expect(l.retenidoNoEnviadoMinor).toBe('0');
    expect(l.ahorradoMinor).toBe('0');
    expect(await saldo('FONDO_CAJA_AHORRO_REGRESO')).toBe('190000');
  });

  it('⛔ la base no deja editar lo autorizado ni lo entregado, ni borrar un renglón', async () => {
    const intento = (sql: string, p: unknown[]) => enTenant((trx) => trx.raw(sql, p)).then(() => 'aceptó', (e: { message: string }) => e.message);
    expect(await intento(`UPDATE hr.savings_closings SET payout_minor = 1 WHERE folio = ?`, [folio])).toContain('ya no cambia');
    expect(await intento(`UPDATE hr.savings_closing_lines SET payout_minor = 1 WHERE employee_code = ?`, [A])).toContain('ya se entregó');
    expect(await intento(`DELETE FROM hr.savings_closing_lines WHERE employee_code = ?`, [C])).toMatch(/no se borra|permission denied/);
    expect(await intento(
      `INSERT INTO hr.savings_closings (tenant_id, folio, cycle_id, status, bank_balance_minor, bank_statement_on, bank_statement_ref,
              savings_minor, retained_minor, fund_debt_minor, not_distributable_minor, yield_minor, explained_minor, payout_minor,
              offset_minor, return_minor, members)
       SELECT tenant_id, 'CCA-PRUEBA-1', cycle_id, 'autorizado', 0, bank_statement_on, 'X', 0, 0, 0, 0, 0, 0, 0, 0, 0, 1
         FROM hr.savings_closings WHERE folio = ?`, [folio])).toMatch(/nace por autorizar|violates check/);
  });

  it('otro tenant no ve nada', async () => {
    const ctx = { requireTenantId: () => randomUUID(), run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    const otro = new CajaDeAhorroCierreService(ctx, tk, new CajaDeAhorroPrestamoAbonosService(ctx, tk), new CajaDeAhorroPrestamoEntregarService(ctx, tk));
    const v = await otro.ver(TES);
    expect(v.cierre).toBeNull();
    expect(await rechazo(otro.autorizar(folio, AUT))).toMatchObject({ status: 404, codigo: 'sin_cierre' });
  });
});
