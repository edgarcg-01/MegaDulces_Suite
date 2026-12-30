import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { crearToken, huellaToken } from '@megadulces/hr';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoService } from './caja-de-ahorro-prestamo.service';
import { CajaDeAhorroPrestamoAutorizarService } from './caja-de-ahorro-prestamo-autorizar.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroEstadoDeCuentaService } from './caja-de-ahorro-estado-de-cuenta.service';

/**
 * `[CAH.1.6]` — **El estado de cuenta del ahorrador y su liga, contra Postgres** (Edgar, 2026-12-29).
 *
 * Lo que se prueba acá y no puede probar una doble: que el estado de cuenta junte el libro, el préstamo
 * en cobro, el que espera autorización y los préstamos de los que es aval; que la liga abra lo mismo que
 * ve Servicios al Personal y nada de los usuarios de la Suite; que generar otra revoque la anterior; que
 * una vencida o revocada no abra; y que la base no deje borrar, reabrir ni reescribir una liga.
 *
 * Semanas de septiembre de 2021: las de las otras pruebas del frente no se tocan. Tenant al azar.
 */
const APP = baseRealDisponible('el estado de cuenta del ahorrador no se ejerce contra base real', '[CAH.1.6]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y el estado de cuenta no se ejerce contra base real', '[CAH.1.6]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2021-09-04';
const W2 = '2021-09-11';
const SELLO = String(Date.now()).slice(-7);
const S1 = `CAH16A${SELLO}`;  // ahorró $500 en dos semanas y tiene un préstamo en cobro
const S2 = `CAH16B${SELLO}`;  // su préstamo espera autorización
const AV = `CAH16V${SELLO}`;  // aval de los dos, también socio
const NS = `CAH16N${SELLO}`;  // nunca se inscribió
const PERSONAS = [S1, S2, AV, NS];
const AUTORIDAD = 'Dirección (prueba CAH.1.6)';
const SP = { id: randomUUID(), username: `cah16_sp_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah16_aut_${SELLO}` };
const TES = { id: randomUUID(), username: `cah16_tes_${SELLO}` };
const DOCS: string[] = [];
const tenant = randomUUID();
const CTA = randomUUID();
const ALIAS = `PRUEBA BBVA ${SELLO}`;
const ORIGEN = 'https://suite.ejemplo.test';

const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

// Testigo independiente del código: $400.00 a 4 semanas al 0.8 % semanal son $12.80 de interés, $412.80;
// el abono es $103.20.
const PRINCIPAL = '40000';
const TOTAL = '41280';
const ABONO = '10320';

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
      const r = e.getResponse() as { codigo?: string; mensaje?: string; message?: string } | string;
      const o = typeof r === 'string' ? { message: r } : r;
      return { status: e.getStatus(), codigo: String(o.codigo ?? ''), mensaje: String(o.mensaje ?? o.message ?? '') };
    }
    return { status: 500, codigo: String((e as { code?: string }).code ?? 'sin código'), mensaje: String((e as Error).message) };
  }
  return { status: 200, codigo: 'sin error', mensaje: '' };
}

describe.skipIf(!HAY_BASE)('[CAH.1.6] el estado de cuenta del ahorrador y su liga, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let svc: CajaDeAhorroEstadoDeCuentaService;
  const folios: Record<string, string> = {};
  const tokens: string[] = [];

  const enTenant = <T>(f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      return f(trx);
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
  const liga = (code: string) => enTenant(async (trx) => (await trx.raw(
    `SELECT id, revoked_at, revoke_reason, revoked_by::text AS por, opened_count, last_opened_at
       FROM hr.savings_statement_links WHERE employee_code = ? ORDER BY created_at`, [code])).rows);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_statement_links') IS NOT NULL AS liga,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.liga || !piezas.libro) {
      throw new Error(`[CAH.1.6] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    const caja = new CajaDeAhorroService(ctx, tk);
    const pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    const autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    const entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    const abonos = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    svc = new CajaDeAhorroEstadoDeCuentaService(ctx, tk, caja, abonos);
    const hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(S1, W1, '250.000000');
    await recibo(S1, W2, '250.000000');
    await recibo(AV, W1, '100.000000');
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
    for (const s of [S1, S2, AV]) await caja.inscribir({ empleado: s, desde: '2021-09-01', cuotaMinor: '25000', autoridad: AUTORIDAD });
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
    }
    await autorizar.autorizar(folios['S1'], AUT);
    await entregar.entregar(folios['S1'], { cuentaId: CTA, referencia: 'SPEI EC1' }, TES);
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

  it('⭐ su ahorro semana por semana, del más nuevo al más viejo, con su acumulado', async () => {
    const e = await svc.ver(S1);
    expect(e.socio).toMatchObject({ desde: '2021-09-01', bajaEl: null });
    expect(e.ahorradoMinor).toBe('50000');
    expect(e.registradoHasta).toBe(W2);
    expect(e.movimientos.map((m) => [m.tipo, m.semana, m.centavos, m.acumuladoMinor])).toEqual([
      ['ahorro', W2, '25000', '50000'], ['ahorro', W1, '25000', '25000'],
    ]);
    expect(e.liga).toBeNull();
  });

  it('⭐ su préstamo en cobro: lo prestado, el total, el abono y su aval', async () => {
    const p = (await svc.ver(S1)).prestamos;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({
      folio: folios['S1'], estado: 'pagando', prestadoMinor: PRINCIPAL, totalMinor: TOTAL, abonoMinor: ABONO, semanas: 4,
      aval: { codigo: AV, nombre: `PERSONA DE PRUEBA ${AV}` },
    });
    // El primer abono todavía no llega al recibo: no ha pagado nada y le falta todo.
    expect([p[0].pagadoMinor, p[0].faltaMinor]).toEqual(['0', TOTAL]);
  });

  it('⛔ el que espera autorización no tiene «pagado» ni «falta»', async () => {
    const p = (await svc.ver(S2)).prestamos;
    expect(p.map((x) => [x.folio, x.estado, x.pagadoMinor, x.faltaMinor])).toEqual([[folios['S2'], 'por_autorizar', null, null]]);
  });

  it('⭐ el aval ve de quién es aval, sólo del préstamo entregado, y lo que le falta pagar a esa persona', async () => {
    const a = (await svc.ver(AV)).avalDe;
    expect(a).toEqual([{ folio: folios['S1'], deudorCodigo: S1, deudorNombre: `PERSONA DE PRUEBA ${S1}`, totalMinor: TOTAL, faltaMinor: TOTAL, atrasoMinor: '0' }]);
  });

  it('⛔ a quien no se inscribió no se le genera liga', async () => {
    expect(await rechazo(svc.generarLiga(NS, SP, ORIGEN))).toMatchObject({ status: 422, codigo: 'no_es_socio' });
    expect(await rechazo(svc.generarLiga(S1, {}, ORIGEN))).toMatchObject({ status: 403 });
    if (!process.env['APP_PUBLIC_URL']) expect(await rechazo(svc.generarLiga(S1, SP, 'sin-esquema'))).toMatchObject({ status: 400, codigo: 'sin_origen' });
  });

  it('⭐ la liga abre lo mismo que ve Servicios al Personal, cuenta la vez, y no enseña usuarios ni cuentas de la Suite', async () => {
    const g = await svc.generarLiga(S1, SP, ORIGEN);
    tokens.push(g.token);
    expect(g.token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect(g.url).toBe(`${ORIGEN}/mi-caja-de-ahorro/${g.token}`);
    const dias = (Date.parse(g.venceEl) - Date.now()) / 86400000;
    expect(dias).toBeGreaterThan(29.9);
    expect(dias).toBeLessThanOrEqual(30);
    // El token no se guarda: sólo su huella.
    const guardado = await enTenant(async (trx) => (await trx.raw(
      `SELECT count(*)::int AS n FROM hr.savings_statement_links WHERE token_sha256 = ?`, [huellaToken(g.token)])).rows[0].n);
    expect(guardado).toBe(1);

    const rh = await svc.ver(S1);
    const pub = await svc.publico(g.token);
    const { liga: _liga, ...sinLiga } = rh;
    expect(pub).toEqual(sinLiga);
    const texto = JSON.stringify(pub);
    for (const x of [SP.username, AUT.username, TES.username, ALIAS, 'SPEI EC1', g.token]) expect(texto).not.toContain(x);

    await svc.publico(g.token);
    const [l] = await liga(S1);
    expect(l.opened_count).toBe(2);
    expect(l.last_opened_at).not.toBeNull();
    expect((await svc.ver(S1)).liga).toMatchObject({ vecesAbierta: 2 });
  });

  it('⭐ generar otra revoca la anterior como «reemplazada», y la vieja deja de abrir', async () => {
    const g = await svc.generarLiga(S1, SP, ORIGEN);
    tokens.push(g.token);
    const filas = await liga(S1);
    expect(filas.map((f: { revoke_reason: string | null }) => f.revoke_reason)).toEqual(['reemplazada', null]);
    expect(filas[0].por).toBe(SP.id);
    expect(await rechazo(svc.publico(tokens[0]))).toMatchObject({ status: 403, mensaje: 'Esta liga ya no sirve. Pide otra a Servicios al Personal.' });
    expect((await svc.publico(g.token)).employeeCode).toBe(S1);
  });

  it('⛔ revocar pide motivo; revocada no abre; sin liga viva no hay qué revocar', async () => {
    expect(await rechazo(svc.revocarLiga(S1, ' ', SP))).toMatchObject({ status: 422, codigo: 'motivo_vacio' });
    await svc.revocarLiga(S1, 'perdió su teléfono', SP);
    expect(await rechazo(svc.publico(tokens[1]))).toMatchObject({ status: 403 });
    expect(await rechazo(svc.revocarLiga(S1, 'otra vez', SP))).toMatchObject({ status: 422, codigo: 'sin_liga' });
    expect((await svc.ver(S1)).liga).toBeNull();
  });

  it('⛔ una liga vencida no abre, y lo dice', async () => {
    const token = crearToken(tenant);
    await enTenant(async (trx) => {
      const { rows: [m] } = await trx.raw(`SELECT id FROM hr.savings_members WHERE employee_code = ?`, [S2]);
      await trx.raw(`INSERT INTO hr.savings_statement_links (tenant_id, member_id, employee_code, token_sha256, created_at, expires_at, created_by)
        VALUES (?, ?, ?, ?, now() - interval '40 days', now() - interval '10 days', ?)`, [tenant, m.id, S2, huellaToken(token), SP.id]);
    });
    expect(await rechazo(svc.publico(token))).toMatchObject({ status: 403, mensaje: 'Esta liga ya venció. Pide otra a Servicios al Personal.' });
    expect((await svc.ver(S2)).liga).toBeNull();
    // Vencida sigue «viva» para la base: generar otra la reemplaza sin chocar con el índice.
    const g = await svc.generarLiga(S2, SP, ORIGEN);
    expect((await svc.publico(g.token)).employeeCode).toBe(S2);
  });

  it('⛔ un token sin forma, o de otro tenant, no abre nada', async () => {
    expect(await rechazo(svc.publico('no-es-un-token'))).toMatchObject({ status: 403 });
    expect(await rechazo(svc.publico(crearToken(randomUUID())))).toMatchObject({ status: 403 });
  });

  it('⛔ la base no deja borrar, reescribir ni reabrir una liga, ni bajar las veces que se abrió', async () => {
    const [vieja, viva] = await liga(S1);
    const intento = (sql: string, p: unknown[]) => rechazo(enTenant((trx) => trx.raw(sql, p as never)));
    expect((await intento(`DELETE FROM hr.savings_statement_links WHERE id = ?`, [vieja.id])).mensaje).toMatch(/permission denied|no se borra/);
    expect((await intento(`UPDATE hr.savings_statement_links SET token_sha256 = repeat('a', 64) WHERE id = ?`, [viva.id])).mensaje).toContain('no cambia');
    expect((await intento(`UPDATE hr.savings_statement_links SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL WHERE id = ?`, [vieja.id])).mensaje).toContain('no se vuelve a abrir');
    expect((await intento(`UPDATE hr.savings_statement_links SET opened_count = 0, last_opened_at = NULL WHERE id = ?`, [vieja.id])).mensaje).toContain('no bajan');
  });
});
