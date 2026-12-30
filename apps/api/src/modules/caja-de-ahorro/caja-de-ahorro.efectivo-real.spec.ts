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
import { CajaDeAhorroPrestamoEfectivoService } from './caja-de-ahorro-prestamo-efectivo.service';

/**
 * `[CAH.1.4e]` — **La caja de efectivo de la caja de ahorro, aparte de Caja General, con el servicio REAL
 * contra Postgres** (ley 6): el rol de la app, RLS, los candados de `cah17` y el libro (`cashbook`).
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que el efectivo entra sólo con un cheque de la cuenta de la empresa por préstamos autorizados, y
 *     que cada peso de la caja queda ligado a su préstamo;
 *   · que se entrega en efectivo sólo lo que ya entró, contado, con motivo, firma y testigo con la llave;
 *   · que el asiento mueve la caja y la deuda del fondo, y que repetir no duplica;
 *   · que lo que regresa al banco dice de qué préstamos es, y que entonces se puede volver a cobrar;
 *   · que el arqueo a ciegas abre un hallazgo cuando no cuadra;
 *   · que otro tenant no ve la caja.
 */
const APP = baseRealDisponible('la caja de efectivo de caja de ahorro no se ejerce contra base real', '[CAH.1.4e]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina ni el banco, y la caja de efectivo de caja de ahorro no se ejerce contra base real', '[CAH.1.4e]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W = '2022-06-04';
const SELLO = String(Date.now()).slice(-7);
const S = `CAH4eS${SELLO}`;   // socia que ahorra: pone el dinero del fondo
const A = `CAH4eA${SELLO}`;   // aval
const N1 = `CAH4eN${SELLO}1`; // no socios que piden
const N2 = `CAH4eN${SELLO}2`;
const N3 = `CAH4eN${SELLO}3`;
const N4 = `CAH4eN${SELLO}4`;
const AUTORIDAD = 'Dirección (prueba CAH.1.4e)';
const PIDE = { id: randomUUID(), username: `cah4e_pide_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah4e_autoriza_${SELLO}` };
const ENT = { id: randomUUID(), username: `cah4e_entrega_${SELLO}` };
const SP = { id: randomUUID(), username: `cah4e_testigo_${SELLO}` };   // Servicios al Personal, con la llave de testigo
const SIN = { id: randomUUID(), username: `cah4e_sinllave_${SELLO}` };  // alguien más, sin la llave
const DOCS: string[] = [];

let tenant = randomUUID();
const TENANT_DE_LA_PRUEBA = tenant;
const OTRO_TENANT = randomUUID();
const CTA = randomUUID();
const OTRA = randomUUID();
const INACTIVA = randomUUID();
const AJENA = randomUUID();
const CUENTAS = [CTA, OTRA, INACTIVA, AJENA];
const MOVS: string[] = [];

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
const diaMas = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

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

describe.skipIf(!HAY_BASE)('[CAH.1.4e] la caja de efectivo de la caja de ahorro, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let pedir: CajaDeAhorroPrestamoService;
  let autorizar: CajaDeAhorroPrestamoAutorizarService;
  let entregar: CajaDeAhorroPrestamoEntregarService;
  let svc: CajaDeAhorroPrestamoEfectivoService;
  let primerAbono: string;
  let hoy: string;
  const folios: Record<string, string> = {};

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  const fila = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT status, delivered_by::text AS delivered_by, delivery_method, cash_reason, cash_entry_id::text AS entrada,
            cash_witness_user_id::text AS testigo, transfer_account_id::text AS cuenta
       FROM hr.savings_loans WHERE folio = ?`, [folio])).rows[0]);
  /** Las líneas de un asiento, leídas como administrador: cuenta → centavos. */
  const lineas = async (eventRef: string) => Object.fromEntries((await admin.raw(
    `SELECT a.code, l.amount_minor::text AS m
       FROM cashbook.entries e JOIN cashbook.entry_lines l ON l.entry_id = e.id JOIN cashbook.accounts a ON a.id = l.account_id
      WHERE e.tenant_id = ? AND e.event_ref = ?`, [TENANT_DE_LA_PRUEBA, eventRef])).rows.map((r: { code: string; m: string }) => [r.code, r.m]));
  const cuantos = async (eventKind: string): Promise<number> => Number((await admin.raw(
    'SELECT count(*)::int AS n FROM cashbook.entries WHERE tenant_id = ? AND event_kind = ?', [TENANT_DE_LA_PRUEBA, eventKind])).rows[0].n);
  const laCaja = async (u = ENT) => (await entregar.bandeja(u)).caja;
  const pide = async (empleado: string): Promise<string> => {
    const r = await pedir.pedir({
      clientUuid: randomUUID(), empleado, aval: A, importeMinor: '50000', semanas: 10, primerAbono, firmaAval: FIRMA, totalAceptadoMinor: '54000',
    }, PIDE);
    return r.prestamo.folio;
  };
  const cheque = (folios: string[], piezas: Record<string, number>, extra: Record<string, unknown> = {}, u = ENT) =>
    svc.cobrarCheque({ clave: randomUUID(), folios, cuentaId: CTA, referencia: 'ch 0001', piezas, ...extra }, u);
  const enEfectivo = (folio: string, extra: Record<string, unknown> = {}, u = ENT) =>
    svc.entregarEnEfectivo(folio, {
      motivo: 'Todavía no tiene cuenta de nómina', piezas: { '500': 1 }, firmaDeQuienRecibe: FIRMA,
      testigoId: SP.id, firmaDelTestigo: FIRMA, ...extra,
    }, u);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_loans') IS NOT NULL AS prestamo,
        to_regclass('cashbook.counts') IS NOT NULL AS arqueo,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.register_count(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.prestamo || !piezas.arqueo || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.1.4e] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    svc = new CajaDeAhorroPrestamoEfectivoService(ctx, tk, entregar);
    hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert([S, A, N1, N2, N3, N4].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: S, fechapago: viernesDe(W), fechainicialpago: W,
      fechafinalpago: viernesDe(W), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave: '056',
      concepto: 'Caja de ahorro', importe: '3000.000000', importegravado: 0, importeexento: '3000.000000',
      _synced_at: new Date().toISOString(),
    });
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert([
      { id: CTA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'BBVA', account_label: '0001', alias: `PRUEBA BBVA ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
      { id: OTRA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'SANTANDER', account_label: '0002', alias: `PRUEBA STDR ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
      { id: INACTIVA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'BANORTE', account_label: '0003', alias: `PRUEBA VIEJA ${SELLO}`, kind: 'bank', active: false, created_at: ahora, updated_at: ahora },
      { id: AJENA, tenant_id: OTRO_TENANT, bank: 'BBVA', account_label: '0004', alias: `PRUEBA AJENA ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
    ]);

    await enTenant(tenant, async (trx) => {
      for (const u of [PIDE, AUT, ENT, SP, SIN]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
    });
    // La llave de testigo, sólo a Servicios al Personal, como se repartiría en prod: por persona.
    await admin('identity.user_permissions').insert({
      tenant_id: TENANT_DE_LA_PRUEBA, user_id: SP.id, permission_key: 'HR_CAJA_AHORRO_TESTIGO', allow: true, nota: 'prueba CAH.1.4e',
    });
    await caja.inscribir({ empleado: S, desde: '2022-01-01', cuotaMinor: '20000', autoridad: AUTORIDAD });
    await caja.asentarSemana(W);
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
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [S, A, N1, N2, N3, N4]).del();
      await admin('finance.bank_accounts').whereIn('id', CUENTAS).del();
    }
    // Lo demás queda en su tenant de un solo uso: lo asentado no se borra (cah17, cashbook).
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('la caja empieza en cero, sin pendientes, y de testigo sólo ofrece a quien tiene la llave', async () => {
    const c = await laCaja();
    expect([c.saldo, c.conEfectivo.map((x) => x.folio), c.loQueFalta, c.ultimoArqueo, c.hoy]).toEqual(['0', [], null, null, []]);
    expect(c.testigos.map((t) => t.id)).toEqual([SP.id]);
    // Quien tiene la llave no se ofrece a sí mismo.
    expect((await laCaja(SP)).testigos.map((t) => t.id)).not.toContain(SP.id);
  });

  it('lo autorizado todavía no se entrega en efectivo: primero entra su cheque', async () => {
    for (const [k, e] of [['N1', N1], ['N2', N2], ['N3', N3], ['N4', N4]] as const) {
      folios[k] = await pide(e);
      await autorizar.autorizar(folios[k], AUT);
    }
    expect(await rechazo(enEfectivo(folios['N1']))).toMatchObject({ status: 422, codigo: 'sin_cheque' });
    expect(await fila(folios['N1'])).toMatchObject({ status: 'autorizado', delivered_by: null, entrada: null });
  });

  it('⛔ el cheque se cuenta exacto, sale de una cuenta de la empresa y lo cobra una tercera persona', async () => {
    expect(await rechazo(cheque([folios['N1'], folios['N2']], { '500': 1 }))).toMatchObject({ status: 422, codigo: 'conteo_no_cuadra' });
    expect(await rechazo(cheque([folios['N1']], { '500': 1 }, { cuentaId: AJENA }))).toMatchObject({ status: 422, codigo: 'cuenta_no_es_de_la_empresa' });
    expect(await rechazo(cheque([folios['N1']], { '500': 1 }, { cuentaId: INACTIVA }))).toMatchObject({ status: 422, codigo: 'cuenta_no_es_de_la_empresa' });
    expect(await rechazo(cheque([folios['N1']], { '500': 1 }, { referencia: ' ' }))).toMatchObject({ status: 422, codigo: 'sin_numero_de_cheque' });
    expect(await rechazo(cheque([folios['N1']], { '500': 1 }, {}, AUT))).toMatchObject({ status: 422, codigo: 'entrega_quien_autorizo' });
    expect(await rechazo(cheque(['CAH-PR-999999'], { '500': 1 }))).toMatchObject({ status: 422, codigo: 'prestamo_no_existe' });
    expect(await cuantos('fondeo_caja_ahorro')).toBe(0);
  });

  it('⭐ el cheque mete a la caja el efectivo exacto de sus préstamos, y repetirlo no duplica', async () => {
    const clave = randomUUID();
    const datos = { clave, folios: [folios['N2'], folios['N1']], cuentaId: CTA, referencia: 'ch 0001', piezas: { '500': 2 } };
    const r = await svc.cobrarCheque(datos, ENT);
    expect(r.hecho).toContain('con el cheque CH 0001');
    expect(await lineas(`cah:fondeo:${clave}`)).toEqual({ CAJA_AHORRO_MXN: '100000', [`BANCO:PRUEBA_BBVA_${SELLO}`]: '-100000' });
    expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo.map((x) => x.folio)]).toEqual(['100000', [folios['N1'], folios['N2']].sort()]);
    expect(r.bandeja.caja.conEfectivo.map((x) => x.importeMinor)).toEqual(['50000', '50000']);
    // ⛔ El arqueo es a ciegas: la bandeja no trae las piezas del libro ni lo que esperaba el arqueo.
    expect(r.bandeja.caja).not.toHaveProperty('piezas');
    const otra = await svc.cobrarCheque(datos, ENT);
    expect(otra.hecho).toBe('Ese cheque ya estaba registrado en la caja.');
    expect([await cuantos('fondeo_caja_ahorro'), otra.bandeja.caja.saldo]).toEqual([1, '100000']);
    // Un préstamo cuyo efectivo ya está adentro no entra dos veces.
    expect(await rechazo(cheque([folios['N1']], { '500': 1 }))).toMatchObject({ status: 422, codigo: 'ya_tiene_efectivo' });
  });

  it('⛔ en efectivo: tercera persona, motivo, conteo exacto, firma de quien recibe y testigo con la llave', async () => {
    expect(await rechazo(enEfectivo(folios['N1'], {}, AUT))).toMatchObject({ status: 422, codigo: 'entrega_quien_autorizo' });
    expect(await rechazo(enEfectivo(folios['N1'], { motivo: 'no' }))).toMatchObject({ status: 422, codigo: 'sin_motivo' });
    expect(await rechazo(enEfectivo(folios['N1'], { piezas: { '500': 2 } }))).toMatchObject({ status: 422, codigo: 'conteo_no_cuadra' });
    expect(await rechazo(enEfectivo(folios['N1'], { piezas: { '200': 2, '100': 1 } }))).toMatchObject({ status: 422, codigo: 'faltan_piezas_en_la_caja' });
    expect(await rechazo(enEfectivo(folios['N1'], { firmaDeQuienRecibe: '' }))).toMatchObject({ status: 422, codigo: 'sin_firma_de_quien_recibe' });
    expect(await rechazo(enEfectivo(folios['N1'], { testigoId: ENT.id }))).toMatchObject({ status: 422, codigo: 'testigo_es_quien_entrega' });
    expect(await rechazo(enEfectivo(folios['N1'], { testigoId: SIN.id }))).toMatchObject({ status: 422, codigo: 'testigo_sin_llave' });
    expect(await rechazo(enEfectivo(folios['N1'], { testigoId: randomUUID() }))).toMatchObject({ status: 422, codigo: 'sin_testigo' });
    expect(await rechazo(enEfectivo(folios['N1'], { firmaDelTestigo: 'x' }))).toMatchObject({ status: 422, codigo: 'sin_firma_del_testigo' });
    expect(await fila(folios['N1'])).toMatchObject({ status: 'autorizado', entrada: null });
    expect((await laCaja()).saldo).toBe('100000');
  });

  it('⭐ entregado en efectivo: sale de la caja, el fondo queda debiendo, con testigo; el doble clic no repite', async () => {
    const r = await enEfectivo(folios['N1']);
    expect(r.hecho).toContain('contado y firmado con testigo');
    const f = await fila(folios['N1']);
    expect(f).toMatchObject({
      status: 'entregado', delivered_by: ENT.id, delivery_method: 'efectivo', cash_reason: 'Todavía no tiene cuenta de nómina',
      testigo: SP.id, cuenta: null,
    });
    expect(f.entrada).toMatch(/^[0-9a-f-]{36}$/);
    expect(await lineas(`cah:prestamo:${folios['N1']}`)).toEqual({ FONDO_CAJA_AHORRO_DEBE: '50000', CAJA_AHORRO_MXN: '-50000' });
    expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo.map((x) => x.folio)]).toEqual(['50000', [folios['N2']]]);
    expect(r.bandeja.enEfectivo.map((p) => [p.folio, p.testigo, p.motivo])).toEqual([[folios['N1'], SP.username, 'Todavía no tiene cuenta de nómina']]);
    const otra = await enEfectivo(folios['N1']);
    expect(otra.hecho).toBe(`El préstamo ${folios['N1']} ya estaba entregado en efectivo.`);
    expect([await cuantos('prestamo_caja_ahorro'), otra.bandeja.caja.saldo]).toEqual([1, '50000']);
    // Lo entregado en efectivo no sale otra vez por transferencia.
    expect((await rechazo(entregar.entregar(folios['N1'], { cuentaId: CTA, referencia: 'SPEI 1' }, ENT))).status).toBe(422);
  });

  it('⛔ la base no acepta una entrega en efectivo sin testigo ni firmas, aunque se salte el servicio', async () => {
    const r = await rechazo(enTenant(tenant, (trx) => trx.raw(
      `UPDATE hr.savings_loans SET status = 'entregado', delivered_by = ?, delivered_at = now(), delivery_method = 'efectivo',
              cash_reason = 'motivo suficiente', cash_entry_id = ?::uuid WHERE folio = ?`, [ENT.id, randomUUID(), folios['N3']])));
    expect(r.status).toBe(500);
    expect(await fila(folios['N3'])).toMatchObject({ status: 'autorizado' });
  });

  it('⭐ lo que no se entregó regresa al banco con su folio, y entonces ese préstamo se puede volver a cobrar', async () => {
    const dev = (folios_: string[], piezas: Record<string, number>, extra: Record<string, unknown> = {}) =>
      svc.devolver({ clave: randomUUID(), folios: folios_, cuentaId: CTA, referencia: 'ficha 77', piezas, ...extra }, ENT);
    expect(await rechazo(dev([folios['N1']], { '500': 1 }))).toMatchObject({ status: 422, codigo: 'sin_efectivo_en_la_caja' });
    expect(await rechazo(dev([folios['N2']], { '500': 2 }))).toMatchObject({ status: 422, codigo: 'faltan_piezas_en_la_caja' });
    expect(await rechazo(dev([], { '500': 1 }))).toMatchObject({ status: 422, codigo: 'sin_prestamos' });
    expect(await rechazo(dev([folios['N2']], { '500': 1 }, { referencia: '' }))).toMatchObject({ status: 422, codigo: 'sin_ficha' });
    const clave = randomUUID();
    const r = await svc.devolver({ clave, folios: [folios['N2']], cuentaId: CTA, referencia: 'ficha 77', piezas: { '500': 1 } }, ENT);
    expect(r.hecho).toContain(`de ${folios['N2']}`);
    expect(await lineas(`cah:devolucion:${clave}`)).toEqual({ CAJA_AHORRO_MXN: '-50000', [`BANCO:PRUEBA_BBVA_${SELLO}`]: '50000' });
    expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo.map((x) => x.folio)]).toEqual(['0', []]);
    expect(await fila(folios['N2'])).toMatchObject({ status: 'autorizado', delivered_by: null });
    // El mismo día se vuelve a cobrar y a devolver: cada peso sigue ligado a su préstamo.
    const otra = await cheque([folios['N2']], { '500': 1 });
    expect([otra.bandeja.caja.saldo, otra.bandeja.caja.conEfectivo.map((x) => x.folio)]).toEqual(['50000', [folios['N2']]]);
    const cierra = await dev([folios['N2']], { '500': 1 });
    expect(cierra.bandeja.caja.saldo).toBe('0');
  });

  it('⛔ con su efectivo en la caja, el préstamo no se transfiere: el efectivo se quedaría sin préstamo', async () => {
    await cheque([folios['N3']], { '500': 1 });
    expect(await rechazo(entregar.entregar(folios['N3'], { cuentaId: CTA, referencia: 'SPEI 3' }, ENT)))
      .toMatchObject({ status: 422, codigo: 'tiene_efectivo_en_la_caja' });
    expect(await fila(folios['N3'])).toMatchObject({ status: 'autorizado', delivered_by: null });
    const r = await svc.devolver({ clave: randomUUID(), folios: [folios['N3']], cuentaId: CTA, referencia: 'ficha 78', piezas: { '500': 1 } }, ENT);
    expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo]).toEqual(['0', []]);
    // Ya regresó: ahora sí se transfiere.
    await entregar.entregar(folios['N3'], { cuentaId: CTA, referencia: 'SPEI 3' }, ENT);
    expect(await fila(folios['N3'])).toMatchObject({ status: 'entregado', delivery_method: 'transferencia' });
  });

  it('⭐ el arqueo es a ciegas y con testigo: si no cuadra, el libro abre el hallazgo', async () => {
    expect(await rechazo(svc.arquear({ clave: randomUUID(), piezas: {}, testigoId: SIN.id }, ENT))).toMatchObject({ status: 422, codigo: 'testigo_sin_llave' });
    const r = await svc.arquear({ clave: randomUUID(), piezas: {}, testigoId: SP.id }, ENT);
    expect(r.hecho).toContain('cuadra con el libro');
    expect(r.bandeja.caja.ultimoArqueo).toMatchObject({ contado: '0', diferencia: '0', por: ENT.username, testigo: SP.username });
    expect(r.bandeja.caja.ultimoArqueo).not.toHaveProperty('esperado');
    const clave = randomUUID();
    const mal = await svc.arquear({ clave, piezas: { '100': 1 }, testigoId: SP.id }, ENT);
    expect(mal.hecho).toContain('sobran $100.00');
    const c = (await admin.raw(
      `SELECT c.blind, c.witness_by::text AS testigo,
              EXISTS (SELECT 1 FROM cashbook.findings h WHERE h.count_id = c.id) AS hallazgo
         FROM cashbook.counts c WHERE c.tenant_id = ? AND c.source_ref = ?`, [TENANT_DE_LA_PRUEBA, `cah:arqueo:${clave}`])).rows[0];
    expect(c).toEqual({ blind: true, testigo: SP.id, hallazgo: true });
    const otra = await svc.arquear({ clave, piezas: { '100': 1 }, testigoId: SP.id }, ENT);
    expect(otra.hecho).toBe('Ese arqueo ya estaba registrado.');
  });

  it('otro tenant no ve la caja ni puede cobrar por estos préstamos', async () => {
    tenant = OTRO_TENANT;
    try {
      await enTenant(tenant, (trx) => trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [randomUUID(), tenant, `cah4e_otro_${SELLO}`]));
      const c = await laCaja();
      expect([c.saldo, c.conEfectivo.map((x) => x.folio), c.ultimoArqueo, c.testigos]).toEqual(['0', [], null, []]);
      expect(await rechazo(cheque([folios['N3']], { '500': 1 }, { cuentaId: AJENA }))).toMatchObject({ status: 422, codigo: 'prestamo_no_existe' });
    } finally {
      tenant = TENANT_DE_LA_PRUEBA;
    }
  });
});
