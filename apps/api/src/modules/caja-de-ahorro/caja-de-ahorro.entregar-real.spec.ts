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

/**
 * `[CAH.1.4b]` — **Entregar un préstamo por transferencia y ligarlo al banco, con el servicio REAL contra
 * Postgres** (ley 6): el rol de la app, RLS de verdad, los candados de `cah17` y el banco de Finanzas.
 *
 * Lo que los dobles no pueden decir, y esto sí:
 *   · que entrega una tercera persona, sólo desde una cuenta de la empresa, y que repetirlo no duplica;
 *   · que la Suite propone sólo las salidas de esa cuenta, por ese importe y en esas fechas;
 *   · que un movimiento no es la entrega de dos préstamos;
 *   · que «no aparece» sale cuando el estado de cuenta ya cubre las fechas y no hay ninguno;
 *   · que lo vencido se marca vencido, con quién, y deja de comprometer el fondo;
 *   · que otro tenant no ve nada, ni sus cuentas.
 *
 * Mismas dos conexiones que las otras pruebas de caja de ahorro, las dos LOCALES o la prueba se niega.
 * Semana de 2022 distinta de la de autorizar: el recibo del ODS no se separa por tenant.
 */
const APP = baseRealDisponible('entregar un préstamo de caja de ahorro no se ejerce contra base real', '[CAH.1.4b]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina ni el banco, y entregar un préstamo no se ejerce contra base real', '[CAH.1.4b]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W = '2022-04-02';
const SELLO = String(Date.now()).slice(-7);
const S = `CAH4bS${SELLO}`;   // socia que ahorra: pone el dinero del fondo
const A = `CAH4bA${SELLO}`;   // aval
const N1 = `CAH4bN${SELLO}1`; // no socios que piden
const N2 = `CAH4bN${SELLO}2`;
const N3 = `CAH4bN${SELLO}3`;
const AUTORIDAD = 'Dirección (prueba CAH.1.4b)';
const PIDE = { id: randomUUID(), username: `cah4b_pide_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah4b_autoriza_${SELLO}` };
const ENT = { id: randomUUID(), username: `cah4b_entrega_${SELLO}` };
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

describe.skipIf(!HAY_BASE)('[CAH.1.4b] entregar un préstamo de caja de ahorro y ligarlo al banco, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let caja: CajaDeAhorroService;
  let pedir: CajaDeAhorroPrestamoService;
  let autorizar: CajaDeAhorroPrestamoAutorizarService;
  let svc: CajaDeAhorroPrestamoEntregarService;
  let primerAbono: string;
  let hoy: string;
  const folios: Record<string, string> = {};
  const M: Record<string, string> = {};

  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  const fila = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT status, delivered_by::text AS delivered_by, delivery_method, transfer_account_id::text AS cuenta, transfer_reference,
            bank_movement_id::text AS movimiento, bank_linked_by::text AS ligado_por, updated_by::text AS updated_by
       FROM hr.savings_loans WHERE folio = ?`, [folio])).rows[0]);
  // `[CAH.1.4c]` El asiento de la entrega en el libro, leído como administrador para no depender
  // de lo que la app puede ver.
  const asiento = async (folio: string) => (await admin.raw(
    `SELECT e.event_kind, e.actor_kind, e.created_by::text AS created_by, a.code, l.amount_minor::text AS amount_minor
       FROM cashbook.entries e
       JOIN cashbook.entry_lines l ON l.entry_id = e.id
       JOIN cashbook.accounts a ON a.id = l.account_id
      WHERE e.tenant_id = ? AND e.event_ref = ?
      ORDER BY l.amount_minor`, [TENANT_DE_LA_PRUEBA, `cah:prestamo:${folio}`])).rows;
  const principalDe = async (folio: string): Promise<string> => String((await admin.raw(
    'SELECT principal_minor::text AS p FROM hr.savings_loans WHERE folio = ? AND tenant_id = ?', [folio, TENANT_DE_LA_PRUEBA])).rows[0].p);
  const eventos = (folio: string) => enTenant(tenant, async (trx) => (await trx.raw(
    `SELECT e.from_status, e.to_status, e.actor::text AS actor, e.reason FROM hr.savings_loan_events e
       JOIN hr.savings_loans l ON l.id = e.loan_id WHERE l.folio = ? ORDER BY e.at, e.from_status NULLS FIRST, e.to_status`, [folio])).rows);
  const pide = async (empleado: string): Promise<string> => {
    const r = await pedir.pedir({
      clientUuid: randomUUID(), empleado, aval: A, importeMinor: '50000', semanas: 10, primerAbono, firmaAval: FIRMA, totalAceptadoMinor: '54000',
    }, PIDE);
    return r.prestamo.folio;
  };
  /** Un movimiento del estado de cuenta, sembrado como lo deja la descarga del banco. */
  const movimiento = async (x: { cuenta: string; fecha: string; salida?: string; entrada?: string; concepto: string; t?: string }): Promise<string> => {
    const id = randomUUID();
    MOVS.push(id);
    await admin('finance.bank_movements').insert({
      id, tenant_id: x.t ?? TENANT_DE_LA_PRUEBA, bank_account_id: x.cuenta, movement_date: x.fecha, concept: x.concepto,
      amount_out: x.salida ?? null, amount_in: x.entrada ?? null, created_at: new Date().toISOString(),
    });
    return id;
  };

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_loans') IS NOT NULL AS prestamo,
        to_regclass('finance.bank_movements') IS NOT NULL AS banco,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.prestamo || !piezas.banco || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.1.4b] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    pedir = new CajaDeAhorroPrestamoService(ctx, tk);
    autorizar = new CajaDeAhorroPrestamoAutorizarService(ctx, tk);
    svc = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    hoy = todayMx();

    await admin('contpaqi_nom.nom_nom10001').insert([S, A, N1, N2, N3].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    // La semana del recibo: la socia S ahorró $3,000, que es lo que hay en el fondo.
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
    // Las cuentas: dos de la empresa, una inactiva y una de OTRO tenant. Sólo las dos primeras sirven.
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert([
      { id: CTA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'BBVA', account_label: '0001', alias: `PRUEBA BBVA ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
      { id: OTRA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'SANTANDER', account_label: '0002', alias: `PRUEBA STDR ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
      { id: INACTIVA, tenant_id: TENANT_DE_LA_PRUEBA, bank: 'BANORTE', account_label: '0003', alias: `PRUEBA VIEJA ${SELLO}`, kind: 'bank', active: false, created_at: ahora, updated_at: ahora },
      { id: AJENA, tenant_id: OTRO_TENANT, bank: 'BBVA', account_label: '0004', alias: `PRUEBA AJENA ${SELLO}`, kind: 'bank', active: true, created_at: ahora, updated_at: ahora },
    ]);
    // La descarga de BBVA llega hasta hace diez días.
    M['viejo'] = await movimiento({ cuenta: CTA, fecha: diaMas(hoy, -10), salida: '123.45', concepto: 'PAGO VIEJO' });

    await enTenant(tenant, async (trx) => {
      for (const u of [PIDE, AUT, ENT]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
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
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [S, A, N1, N2, N3]).del();
      if (MOVS.length) await admin('finance.bank_movements').whereIn('id', MOVS).del();
      await admin('finance.bank_accounts').whereIn('id', CUENTAS).del();
    }
    // Lo demás queda en su tenant de un solo uso: lo asentado no se borra (cah17).
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  it('la bandeja empieza vacía, con las cuentas activas de la empresa y hasta dónde llega su estado de cuenta', async () => {
    const b = await svc.bandeja(ENT);
    expect([b.porEntregar, b.vencidos, b.sinConfirmar, b.confirmados, b.diasParaHallar]).toEqual([[], [], [], [], 5]);
    const mias = b.cuentas.filter((c) => c.nombre.includes(SELLO));
    expect(mias).toEqual([
      { id: CTA, nombre: `PRUEBA BBVA ${SELLO}`, estadoDeCuentaHasta: diaMas(hoy, -10) },
      { id: OTRA, nombre: `PRUEBA STDR ${SELLO}`, estadoDeCuentaHasta: null },
    ]);
  });

  it('lo autorizado espera en la bandeja, el que vence primero arriba', async () => {
    for (const [k, e] of [['N1', N1], ['N2', N2], ['N3', N3]] as const) {
      folios[k] = await pide(e);
      await autorizar.autorizar(folios[k], AUT);
    }
    const b = await svc.bandeja(ENT);
    expect(b.porEntregar.map((p) => p.folio)).toEqual([folios['N1'], folios['N2'], folios['N3']]);
    // La pantalla apaga «Entregar» a quien autorizó: el servidor le dice quién es quién.
    expect(b.porEntregar.map((p) => [p.autorizadoPorMi, p.pedidoPorMi])).toEqual([[false, false], [false, false], [false, false]]);
    expect((await svc.bandeja(AUT)).porEntregar.every((p) => p.autorizadoPorMi && !p.pedidoPorMi)).toBe(true);
  });

  it('quien pidió o quien autorizó no entrega, y no cambia nada', async () => {
    const datos = { cuentaId: CTA, referencia: 'spei 123abc' };
    expect(await rechazo(svc.entregar(folios['N1'], datos, PIDE))).toMatchObject({ status: 422, codigo: 'entrega_quien_pidio' });
    expect(await rechazo(svc.entregar(folios['N1'], datos, AUT))).toMatchObject({ status: 422, codigo: 'entrega_quien_autorizo' });
    expect(await fila(folios['N1'])).toMatchObject({ status: 'autorizado', delivered_by: null });
  });

  it('⛔ una cuenta inactiva, de otro tenant o sin referencia no sirve', async () => {
    for (const cuentaId of [INACTIVA, AJENA, '']) {
      expect(await rechazo(svc.entregar(folios['N1'], { cuentaId, referencia: 'SPEI 123ABC' }, ENT)))
        .toMatchObject({ status: 422, codigo: 'cuenta_no_es_de_la_empresa' });
    }
    expect(await rechazo(svc.entregar(folios['N1'], { cuentaId: CTA, referencia: '  ' }, ENT))).toMatchObject({ status: 422, codigo: 'sin_referencia' });
    expect(await fila(folios['N1'])).toMatchObject({ status: 'autorizado', delivered_by: null });
  });

  it('⭐ una tercera persona marca la transferencia: queda entregado, sin movimiento del banco todavía', async () => {
    const r = await svc.entregar(folios['N1'], { cuentaId: CTA, referencia: ' spei  123abc ' }, ENT);
    expect(r.hecho).toContain(`desde PRUEBA BBVA ${SELLO}, referencia SPEI 123ABC`);
    expect(await fila(folios['N1'])).toMatchObject({
      status: 'entregado', delivered_by: ENT.id, delivery_method: 'transferencia', cuenta: CTA, transfer_reference: 'SPEI 123ABC', movimiento: null,
    });
    expect(r.bandeja.porEntregar.map((p) => p.folio)).toEqual([folios['N2'], folios['N3']]);
    const [e] = r.bandeja.sinConfirmar;
    expect(e).toMatchObject({
      folio: folios['N1'], entregadoPor: ENT.username, cuentaNombre: `PRUEBA BBVA ${SELLO}`, referencia: 'SPEI 123ABC',
      liga: 'esperando_estado_de_cuenta', estadoDeCuentaHasta: diaMas(hoy, -10), candidatos: [], movimiento: null,
      ventana: { desde: hoy, hasta: diaMas(hoy, 5) },
    });
    // El fondo sigue contando lo entregado: no se vuelve a prestar.
    expect((await autorizar.bandeja(AUT)).fondo).toMatchObject({ prestadoMinor: '150000', disponibleMinor: '150000' });
    // `[CAH.1.4c]` ⭐ Y quedó en el libro: sale del banco de la empresa y el fondo le queda debiendo
    // ese importe (Edgar, 2026-12-28). Las cuentas de la persona no se tocan.
    const principal = await principalDe(folios['N1']);
    expect(await asiento(folios['N1'])).toEqual([
      { event_kind: 'prestamo_caja_ahorro', actor_kind: 'persona', created_by: ENT.id, code: `BANCO:PRUEBA_BBVA_${SELLO}`, amount_minor: `-${principal}` },
      { event_kind: 'prestamo_caja_ahorro', actor_kind: 'persona', created_by: ENT.id, code: 'FONDO_CAJA_AHORRO_DEBE', amount_minor: principal },
    ]);
  });

  it('marcarla otra vez con lo mismo no duplica: devuelve lo que ya estaba', async () => {
    const r = await svc.entregar(folios['N1'], { cuentaId: CTA, referencia: 'SPEI 123ABC' }, ENT);
    expect(r.hecho).toContain('ya estaba entregado');
    expect((await eventos(folios['N1'])).filter((x) => x.to_status === 'entregado')).toHaveLength(1);
    expect(await asiento(folios['N1'])).toHaveLength(2); // un solo asiento de dos líneas, no dos
    // Con otros datos, ya no: la entrega asentada no se cambia.
    expect(await rechazo(svc.entregar(folios['N1'], { cuentaId: CTA, referencia: 'OTRA REF' }, ENT))).toMatchObject({ status: 422, codigo: 'no_autorizado' });
  });

  it('⭐ llega el estado de cuenta: se proponen sólo las salidas de esa cuenta, por ese importe y en esas fechas', async () => {
    M['bueno'] = await movimiento({ cuenta: CTA, fecha: hoy, salida: '500.00', concepto: 'SPEI ENVIADO 123ABC' });
    M['otraCuenta'] = await movimiento({ cuenta: OTRA, fecha: hoy, salida: '500.00', concepto: 'SPEI ENVIADO' });
    M['entrada'] = await movimiento({ cuenta: CTA, fecha: hoy, entrada: '500.00', concepto: 'DEPOSITO' });
    M['otroImporte'] = await movimiento({ cuenta: CTA, fecha: hoy, salida: '500.01', concepto: 'SPEI ENVIADO' });
    M['antes'] = await movimiento({ cuenta: CTA, fecha: diaMas(hoy, -1), salida: '500.00', concepto: 'SPEI DE AYER' });
    // Una línea con salida Y entrada (una devolución en el mismo renglón) no es una transferencia limpia.
    M['mixto'] = await movimiento({ cuenta: CTA, fecha: hoy, salida: '500.00', entrada: '1.00', concepto: 'SPEI CON DEVOLUCION' });
    const [e] = (await svc.bandeja(ENT)).sinConfirmar;
    expect(e.liga).toBe('por_ligar');
    expect(e.candidatos).toEqual([{ movimientoId: M['bueno'], fecha: hoy, concepto: 'SPEI ENVIADO 123ABC', centavos: '50000' }]);
  });

  it('ligar un movimiento que no es la transferencia se rechaza, y dice por qué', async () => {
    expect(await rechazo(svc.ligar(folios['N1'], M['otraCuenta'], ENT))).toMatchObject({ status: 422, codigo: 'otra_cuenta' });
    expect(await rechazo(svc.ligar(folios['N1'], M['entrada'], ENT))).toMatchObject({ status: 422, codigo: 'no_es_salida' });
    expect(await rechazo(svc.ligar(folios['N1'], M['mixto'], ENT))).toMatchObject({ status: 422, codigo: 'no_es_salida' });
    expect(await rechazo(svc.ligar(folios['N1'], M['otroImporte'], ENT))).toMatchObject({ status: 422, codigo: 'importe_distinto' });
    expect(await rechazo(svc.ligar(folios['N1'], M['antes'], ENT))).toMatchObject({ status: 422, codigo: 'fuera_de_fechas' });
    expect(await rechazo(svc.ligar(folios['N1'], randomUUID(), ENT))).toMatchObject({ status: 422, codigo: 'movimiento_no_existe' });
    expect(await fila(folios['N1'])).toMatchObject({ movimiento: null });
  });

  it('⭐ se liga el movimiento: queda confirmada, con quién, y la bitácora lo dice', async () => {
    const r = await svc.ligar(folios['N1'], M['bueno'], ENT);
    expect(r.bandeja.sinConfirmar).toEqual([]);
    expect(r.bandeja.confirmados.map((p) => [p.folio, p.liga, p.movimiento?.movimientoId, p.ligadoPor]))
      .toEqual([[folios['N1'], 'ligada', M['bueno'], ENT.username]]);
    expect(await fila(folios['N1'])).toMatchObject({ movimiento: M['bueno'], ligado_por: ENT.id });
    expect((await eventos(folios['N1'])).slice(-1)).toEqual([
      { from_status: 'entregado', to_status: 'entregado', actor: ENT.id, reason: 'ligado al movimiento del banco' },
    ]);
    expect(await rechazo(svc.ligar(folios['N1'], M['bueno'], ENT))).toMatchObject({ status: 422, codigo: 'ya_ligado' });
  });

  it('⛔ si el libro rechaza la entrega, el préstamo NO queda entregado: es completa o no ocurre', async () => {
    // La cuenta de banco del libro ya existe con otra forma: `open_account` la rechaza a media entrega.
    await admin.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT_DE_LA_PRUEBA]);
      await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify({
        code: `BANCO:PRUEBA_STDR_${SELLO}`, name: 'Forma distinta (prueba)', class: 'contrapartida', currency: 'MXN',
        tracks_pieces: false, allows_negative: false, holder_kind: 'concepto', holder_ref: `PRUEBA_STDR_${SELLO}`, witness: 'prueba',
      })]);
    });
    expect(await rechazo(svc.entregar(folios['N2'], { cuentaId: OTRA, referencia: 'SPEI 999' }, ENT)))
      .toMatchObject({ status: 409, codigo: 'cashbook_cuenta_distinta' });
    expect(await fila(folios['N2'])).toMatchObject({ status: 'autorizado', delivered_by: null, transfer_reference: null });
    expect((await eventos(folios['N2'])).filter((x) => x.to_status === 'entregado')).toEqual([]);
    expect(await asiento(folios['N2'])).toEqual([]);
  });

  it('⛔ el mismo movimiento no es la entrega de dos préstamos', async () => {
    await svc.entregar(folios['N2'], { cuentaId: CTA, referencia: 'SPEI 456DEF' }, ENT);
    const [e] = (await svc.bandeja(ENT)).sinConfirmar;
    expect(e.candidatos).toEqual([]);
    expect(await rechazo(svc.ligar(folios['N2'], M['bueno'], ENT))).toMatchObject({ status: 422, codigo: 'movimiento_usado' });
  });

  it('⛔ si el estado de cuenta ya cubre las fechas y no aparece, la bandeja lo dice como alarma', async () => {
    M['despues'] = await movimiento({ cuenta: CTA, fecha: diaMas(hoy, 6), salida: '77.00', concepto: 'OTRO PAGO' });
    const [e] = (await svc.bandeja(ENT)).sinConfirmar;
    expect([e.folio, e.liga, e.estadoDeCuentaHasta]).toEqual([folios['N2'], 'no_aparece', diaMas(hoy, 6)]);
  });

  it('⭐ lo que vence sin entregarse: no se entrega, se marca vencido con quién y libera el fondo', async () => {
    expect(await rechazo(svc.vencer(folios['N3'], ENT))).toMatchObject({ status: 422, codigo: 'no_ha_vencido' });
    // La autorización de N3 se pasa al pasado sin esperar siete días. Los CHECK siguen vigentes; sólo se
    // salta el guardia que vuelve inmutable la autorización.
    await admin.transaction(async (trx) => {
      await trx.raw(`SET LOCAL session_replication_role = replica`);
      await trx.raw(`UPDATE hr.savings_loans SET authorized_at = requested_at, authorization_expires_at = requested_at + interval '1 millisecond'
                      WHERE folio = ? AND tenant_id = ?`, [folios['N3'], TENANT_DE_LA_PRUEBA]);
    });
    const b = await svc.bandeja(ENT);
    expect([b.porEntregar.map((p) => p.folio), b.vencidos.map((p) => p.folio)]).toEqual([[], [folios['N3']]]);
    expect(await rechazo(svc.entregar(folios['N3'], { cuentaId: CTA, referencia: 'SPEI 789' }, ENT)))
      .toMatchObject({ status: 422, codigo: 'autorizacion_vencida' });
    const r = await svc.vencer(folios['N3'], ENT);
    expect(r.bandeja.vencidos).toEqual([]);
    expect(await fila(folios['N3'])).toMatchObject({ status: 'vencido', updated_by: ENT.id });
    expect((await eventos(folios['N3'])).slice(-1)).toEqual([{ from_status: 'autorizado', to_status: 'vencido', actor: ENT.id, reason: null }]);
    expect((await autorizar.bandeja(AUT)).fondo).toMatchObject({ prestadoMinor: '100000', disponibleMinor: '200000' });
  });

  it('otro tenant no ve nada: ni préstamos ni movimientos, y sólo sus cuentas', async () => {
    tenant = OTRO_TENANT;
    try {
      const b = await svc.bandeja(ENT);
      expect([b.porEntregar, b.vencidos, b.sinConfirmar, b.confirmados]).toEqual([[], [], [], []]);
      expect(b.cuentas.filter((c) => c.nombre.includes(SELLO)).map((c) => c.id)).toEqual([AJENA]);
      expect(await rechazo(svc.entregar(folios['N2'], { cuentaId: AJENA, referencia: 'SPEI 1' }, ENT))).toMatchObject({ status: 404, codigo: 'sin_prestamo' });
    } finally {
      tenant = TENANT_DE_LA_PRUEBA;
    }
  });
});
