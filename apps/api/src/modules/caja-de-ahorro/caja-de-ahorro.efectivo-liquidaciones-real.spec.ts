import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroPrestamoEfectivoService } from './caja-de-ahorro-prestamo-efectivo.service';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';

/**
 * `[CAH.1.7]` — **La baja y el cierre entregados en efectivo desde la caja de la caja de ahorro, contra
 * Postgres** (Edgar, 2026-12-29: a quien no cobra por banco, desde la caja de la caja de ahorro, aparte de
 * Caja General; con motivo, contado, firmado, con testigo y arqueado).
 *
 * Lo que una doble no puede decir, y esto sí: que el cheque cubre bajas y cierres por su importe exacto y
 * con las reglas de cada acto; que mientras su efectivo está en la caja no se transfieren ni se cancelan;
 * que la entrega en efectivo asienta en la caja y no en el banco, con la misma llave del libro que la
 * transferencia; que lo que no se entrega regresa al banco y entonces se transfiere; que la base exige
 * motivo, firmas y testigo distinto (\`cah21\`); y que la caja cierra en cero y cuadra.
 *
 * Los importes, a mano (testigo independiente del código):
 *  · Bajas (semanas de octubre de 2020): B1 ahorró $300 + $300 = $600; B2 $200 + $200 = $400. Sin
 *    préstamo: se les entrega todo lo ahorrado. Cheque por las dos: $1,000 ({500: 1, 100: 5}).
 *  · Cierre (ciclo 2020, última semana el sábado 2020-11-21): C1 ahorró $500, C2 $300; nada se envió al
 *    fondo (retenido $800), sin deuda. El estado de cuenta del fondo dice $800: rinde $800, a prorrata
 *    C1 $500 y C2 $300. C1 recibe $1,000 ({500: 2}), C2 $600; el fondo regresa 1,600 − 800 = $800.
 *
 * Dos tenants al azar, uno por acto: las bajas no entran al cierre y el cierre no ve las bajas.
 */
const APP = baseRealDisponible('la baja y el cierre en efectivo no se ejercen contra base real', '[CAH.1.7]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y la baja y el cierre en efectivo no se ejercen contra base real', '[CAH.1.7]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const SELLO = String(Date.now()).slice(-7);
const B1 = `CAH17B${SELLO}1`;
const B2 = `CAH17B${SELLO}2`;
const C1 = `CAH17C${SELLO}1`;
const C2 = `CAH17C${SELLO}2`;
const PERSONAS = [B1, B2, C1, C2];
const BW1 = '2020-10-03';
const BW2 = '2020-10-10';   // la última que se les paga como socios
const BAJA = '2020-10-17';
const CW1 = '2020-11-21';   // la única y última semana del ciclo 2020 de este caso
const AUTORIDAD = 'Dirección (prueba CAH.1.7)';
const SP = { id: randomUUID(), username: `cah17_sp_${SELLO}` };     // Servicios al Personal: registra la baja y atestigua
const AUT = { id: randomUUID(), username: `cah17_aut_${SELLO}` };   // Finanzas: autoriza el cierre
const TES = { id: randomUUID(), username: `cah17_tes_${SELLO}` };   // Tesorería: la caja
const TB = randomUUID();   // tenant de las bajas
const TC = randomUUID();   // tenant del cierre
const CTA_B = randomUUID();
const CTA_C = randomUUID();
const ALIAS_B = `PRUEBA BBVA ${SELLO}`;
const ALIAS_C = `PRUEBA STDR ${SELLO}`;
const DOCS: string[] = [];

const FIRMA = 'data:image/png;base64,' + Buffer.concat([
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  Buffer.alloc(256),
]).toString('base64');

const diaMas = (dia: string, n: number): string => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function rechazo(p: Promise<unknown>): Promise<{ status: number; codigo: string; mensaje: string; restriccion?: string }> {
  try { await p; } catch (e) {
    if (e instanceof HttpException) {
      const r = e.getResponse() as { codigo?: string; mensaje?: string };
      return { status: e.getStatus(), codigo: String(r.codigo), mensaje: String(r.mensaje ?? '') };
    }
    const x = e as { code?: string; constraint?: string; message?: string };
    return { status: 500, codigo: String(x.code ?? 'sin código'), mensaje: String(x.message), restriccion: x.constraint };
  }
  return { status: 200, codigo: 'sin error', mensaje: '' };
}

describe.skipIf(!HAY_BASE)('[CAH.1.7] la baja y el cierre en efectivo, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let tenant = TB;
  let caja: CajaDeAhorroService;
  let entregar: CajaDeAhorroPrestamoEntregarService;
  let efectivo: CajaDeAhorroPrestamoEfectivoService;
  let bajas: CajaDeAhorroBajaService;
  let cierres: CajaDeAhorroCierreService;
  const folio: Record<string, string> = {};

  const enTenant = <T>(f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      return f(trx);
    });
  /** Las líneas de un asiento, leídas como administrador: cuenta → centavos. */
  const lineas = async (eventRef: string) => Object.fromEntries((await admin.raw(
    `SELECT a.code, l.amount_minor::text AS m
       FROM cashbook.entries e JOIN cashbook.entry_lines l ON l.entry_id = e.id JOIN cashbook.accounts a ON a.id = l.account_id
      WHERE e.tenant_id = ? AND e.event_ref = ?`, [tenant, eventRef])).rows.map((r: { code: string; m: string }) => [r.code, r.m]));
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
  const sembrarTenant = async (t: string, cuenta: string, alias: string, bank: string) => {
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert({
      id: cuenta, tenant_id: t, bank, account_label: '0001', alias, kind: 'bank', active: true, created_at: ahora, updated_at: ahora,
    });
    tenant = t;
    await enTenant(async (trx) => {
      for (const u of [SP, AUT, TES]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, t, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', SP.id]);
    });
    // La llave de testigo, sólo a Servicios al Personal, como se repartiría en prod: por persona.
    await admin('identity.user_permissions').insert({
      tenant_id: t, user_id: SP.id, permission_key: 'HR_CAJA_AHORRO_TESTIGO', allow: true, nota: 'prueba CAH.1.7',
    });
  };
  const enEfectivo = (clave: string, extra: Record<string, unknown> = {}, u = TES) =>
    efectivo.entregarLiquidacionEnEfectivo({
      clave, motivo: 'Cobra su nómina en efectivo: no tiene cuenta', piezas: {}, firmaDeQuienRecibe: FIRMA,
      testigoId: SP.id, firmaDelTestigo: FIRMA, ...extra,
    }, u);
  const cheque = (folios: string[], piezas: Record<string, number>, cuentaId: string, u = TES) =>
    efectivo.cobrarCheque({ clave: randomUUID(), folios, cuentaId, referencia: 'ch 0717', piezas }, u);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_withdrawals') IS NOT NULL AS baja,
        to_regclass('hr.savings_closing_lines') IS NOT NULL AS cierre,
        EXISTS (SELECT 1 FROM pg_constraint WHERE conname LIKE '%efectivo_ck' AND conrelid = 'hr.savings_withdrawals'::regclass) AS cah21`)).rows[0];
    if (!piezas.baja || !piezas.cierre || !piezas.cah21) {
      throw new Error(`[CAH.1.7] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    const abonos = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    bajas = new CajaDeAhorroBajaService(ctx, tk, abonos, entregar);
    cierres = new CajaDeAhorroCierreService(ctx, tk, abonos, entregar);
    // Como lo arma Nest: con las seis piezas (las pruebas viejas lo arman con tres y también funciona).
    efectivo = new CajaDeAhorroPrestamoEfectivoService(ctx, tk, entregar, abonos, bajas, cierres);

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(B1, BW1, '300.000000');
    await recibo(B1, BW2, '300.000000');
    await recibo(B2, BW1, '200.000000');
    await recibo(B2, BW2, '200.000000');
    await recibo(C1, CW1, '500.000000');
    await recibo(C2, CW1, '300.000000');

    // Las bajas.
    await sembrarTenant(TB, CTA_B, ALIAS_B, 'BBVA');
    for (const s of [B1, B2]) await caja.inscribir({ empleado: s, desde: '2020-10-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(BW1);
    await caja.asentarSemana(BW2);
    for (const [k, e] of [['B1', B1], ['B2', B2]] as const) {
      const r = await caja.darDeBajaSocio(e, { el: BAJA, motivo: 'renuncia (prueba)' }, undefined, SP);
      folio[k] = /BCA-\d{4}-\d+/.exec(r.hecho)?.[0] ?? '';
    }

    // El cierre.
    await sembrarTenant(TC, CTA_C, ALIAS_C, 'Santander');
    await admin('hr.savings_cycles').insert({ tenant_id: TC, year: 2020, last_deduction_on: CW1, authority: AUTORIDAD });
    for (const s of [C1, C2]) await caja.inscribir({ empleado: s, desde: '2020-11-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(CW1);
    tenant = TB;
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', PERSONAS).del();
      await admin('finance.bank_accounts').whereIn('id', [CTA_B, CTA_C]).del();
    }
    // Lo demás queda en sus tenants de un solo uso: lo asentado no se borra.
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect([r.u, r.su]).toEqual(['app_runtime', false]);
  });

  describe('la baja', () => {
    beforeAll(() => { tenant = TB; });

    it('la caja ofrece las bajas por entregar con su importe, sin efectivo todavía', async () => {
      expect(folio['B1']).toMatch(/^BCA-\d{4}-\d{4}$/);
      const c = (await entregar.bandeja(TES)).caja;
      const l = Object.fromEntries(c.liquidaciones.map((x) => [x.clave, [x.tipo, x.employeeCode, x.importeMinor, x.conEfectivo, x.razon]]));
      expect(l).toEqual({
        [`baja:${folio['B1']}`]: ['baja', B1, '60000', false, null],
        [`baja:${folio['B2']}`]: ['baja', B2, '40000', false, null],
      });
      expect(await rechazo(enEfectivo(`baja:${folio['B1']}`, { piezas: { '500': 1, '100': 1 } })))
        .toMatchObject({ status: 422, codigo: 'sin_cheque' });
    });

    it('⛔ quien registró la baja no cobra su cheque; el cheque es por lo que suman, exacto', async () => {
      expect(await rechazo(cheque([`baja:${folio['B1']}`], { '500': 1, '100': 1 }, CTA_B, SP)))
        .toMatchObject({ status: 422, codigo: 'liquidacion_no_lista' });
      expect(await rechazo(cheque([`baja:${folio['B1']}`, `baja:${folio['B2']}`], { '500': 1, '100': 1 }, CTA_B)))
        .toMatchObject({ status: 422, codigo: 'conteo_no_cuadra' });
      expect(await rechazo(cheque(['baja:BCA-1999-0001'], { '100': 1 }, CTA_B))).toMatchObject({ status: 422, codigo: 'prestamo_no_existe' });
    });

    it('⭐ el cheque mete a la caja el efectivo de las dos bajas, ligado a cada una', async () => {
      const clave = randomUUID();
      const r = await efectivo.cobrarCheque({
        clave, folios: [`baja:${folio['B1']}`, `baja:${folio['B2']}`], cuentaId: CTA_B, referencia: 'ch 0717', piezas: { '500': 1, '100': 5 },
      }, TES);
      expect(r.hecho).toContain(`la baja ${folio['B1']} de PERSONA DE PRUEBA ${B1}`);
      expect(await lineas(`cah:fondeo:${clave}`)).toEqual({ CAJA_AHORRO_MXN: '100000', [`BANCO:PRUEBA_BBVA_${SELLO}`]: '-100000' });
      const meta = (await admin.raw(`SELECT meta FROM cashbook.entries WHERE tenant_id = ? AND event_ref = ?`, [TB, `cah:fondeo:${clave}`])).rows[0].meta;
      expect(meta.liquidaciones).toBe([`baja:${folio['B1']}=60000`, `baja:${folio['B2']}=40000`].sort().join(','));
      expect(r.bandeja.caja.saldo).toBe('100000');
      expect(r.bandeja.caja.conEfectivo.map((x) => [x.folio, x.importeMinor, x.tipo]).sort()).toEqual([
        [`baja:${folio['B1']}`, '60000', 'baja'], [`baja:${folio['B2']}`, '40000', 'baja'],
      ].sort());
      // Ya tienen su efectivo: otro cheque por ellas no entra.
      expect(await rechazo(cheque([`baja:${folio['B1']}`], { '500': 1, '100': 1 }, CTA_B))).toMatchObject({ status: 422, codigo: 'ya_tiene_efectivo' });
    });

    it('⛔ con su efectivo en la caja, la baja no se transfiere ni se cancela', async () => {
      expect(await rechazo(bajas.entregar(folio['B1'], { cuentaId: CTA_B, referencia: 'SPEI B1' }, TES)))
        .toMatchObject({ status: 422, codigo: 'tiene_efectivo_en_la_caja' });
      expect(await rechazo(bajas.cancelar(folio['B1'], { motivo: 'se reincorporó (prueba)' }, TES)))
        .toMatchObject({ status: 422, codigo: 'tiene_efectivo_en_la_caja' });
      const b = (await bajas.bandeja(TES)).porEntregar.find((x) => x.folio === folio['B1']);
      expect(b).toMatchObject({ efectivoEnLaCaja: true, medio: null });
    });

    it('⛔ la entrega en efectivo pide motivo, conteo exacto, firma y un testigo con la llave que no sea quien entrega', async () => {
      const k = `baja:${folio['B1']}`;
      const ok = { piezas: { '500': 1, '100': 1 } };
      expect(await rechazo(enEfectivo(k, { ...ok, motivo: ' ' }))).toMatchObject({ status: 422, codigo: 'sin_motivo' });
      expect(await rechazo(enEfectivo(k, { piezas: { '500': 1 } }))).toMatchObject({ status: 422, codigo: 'conteo_no_cuadra' });
      expect(await rechazo(enEfectivo(k, { ...ok, firmaDeQuienRecibe: '' }))).toMatchObject({ status: 422, codigo: 'sin_firma_de_quien_recibe' });
      expect(await rechazo(enEfectivo(k, { ...ok, testigoId: AUT.id }))).toMatchObject({ status: 422, codigo: 'testigo_sin_llave' });
      expect(await rechazo(enEfectivo(k, { ...ok, testigoId: SP.id }, SP))).toMatchObject({ status: 422 });
      expect(await rechazo(enEfectivo('baja:BCA-1999-0001', ok))).toMatchObject({ status: 404, codigo: 'sin_baja' });
      expect(await rechazo(enEfectivo('BCA-1999-0001', ok))).toMatchObject({ status: 422, codigo: 'clave_invalida' });
    });

    it('⭐ entregar en efectivo: sale de la caja, el fondo le debe a la empresa, no toca el banco; repetir no duplica', async () => {
      const r = await enEfectivo(`baja:${folio['B1']}`, { piezas: { '500': 1, '100': 1 } });
      expect(r.hecho).toContain('en efectivo desde la caja de la caja de ahorro');
      const l = await lineas(`cah:retiro:${folio['B1']}`);
      expect([l['CAJA_AHORRO_MXN'], l['FONDO_CAJA_AHORRO_DEBE']]).toEqual(['-60000', '60000']);
      expect(Object.keys(l).some((c) => c.startsWith('BANCO:'))).toBe(false);
      const w = (await admin.raw(
        `SELECT status, delivery_method, cash_reason, cash_witness_user_id::text AS testigo, delivered_by::text AS por, payout_minor::text AS e
           FROM hr.savings_withdrawals WHERE tenant_id = ? AND folio = ?`, [TB, folio['B1']])).rows[0];
      expect(w).toEqual({ status: 'entregado', delivery_method: 'efectivo', cash_reason: 'Cobra su nómina en efectivo: no tiene cuenta', testigo: SP.id, por: TES.id, e: '60000' });
      expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo.map((x) => x.folio)]).toEqual(['40000', [`baja:${folio['B2']}`]]);
      expect((await enEfectivo(`baja:${folio['B1']}`, { piezas: { '500': 1, '100': 1 } })).hecho).toContain('ya estaba entregada');
      expect((await bajas.bandeja(TES)).recientes.find((x) => x.folio === folio['B1']))
        .toMatchObject({ medio: 'efectivo', testigo: SP.username, motivoDelEfectivo: 'Cobra su nómina en efectivo: no tiene cuenta', efectivoEnLaCaja: false });
    });

    it('⛔ la base no acepta una baja en efectivo sin firmas ni testigo, aunque se salte el servicio', async () => {
      const r = await rechazo(admin.raw(
        `UPDATE hr.savings_withdrawals
            SET status = 'entregado', delivery_method = 'efectivo', payout_minor = 40000, cash_reason = 'motivo suficiente',
                delivered_by = ?, delivered_at = now()
          WHERE tenant_id = ? AND folio = ?`, [TES.id, TB, folio['B2']]));
      expect(r).toMatchObject({ status: 500, codigo: '23514' });
      expect(r.restriccion).toMatch(/efectivo_ck$/);
      const r2 = await rechazo(admin.raw(
        `UPDATE hr.savings_withdrawals
            SET status = 'entregado', delivery_method = 'efectivo', payout_minor = 40000, cash_reason = 'motivo suficiente',
                cash_recipient_signature_png = ?, cash_witness_signature_png = ?, cash_witness_user_id = ?, delivered_by = ?, delivered_at = now()
          WHERE tenant_id = ? AND folio = ?`, [FIRMA, FIRMA, TES.id, TES.id, TB, folio['B2']]));
      expect(r2).toMatchObject({ status: 500, codigo: '23514' });
    });

    it('⭐ lo que no se entregó regresa al banco con su baja, y entonces la baja se transfiere', async () => {
      const clave = randomUUID();
      const r = await efectivo.devolver({
        clave, folios: [`baja:${folio['B2']}`], cuentaId: CTA_B, referencia: 'ficha 17', piezas: { '100': 4 },
      }, TES);
      expect(r.hecho).toContain(`la baja ${folio['B2']}`);
      expect(await lineas(`cah:devolucion:${clave}`)).toEqual({ CAJA_AHORRO_MXN: '-40000', [`BANCO:PRUEBA_BBVA_${SELLO}`]: '40000' });
      expect([r.bandeja.caja.saldo, r.bandeja.caja.conEfectivo]).toEqual(['0', []]);
      await bajas.entregar(folio['B2'], { cuentaId: CTA_B, referencia: 'SPEI B2' }, TES);
      const w = (await admin.raw(`SELECT status, delivery_method, cash_reason FROM hr.savings_withdrawals WHERE tenant_id = ? AND folio = ?`, [TB, folio['B2']])).rows[0];
      expect(w).toEqual({ status: 'entregado', delivery_method: 'transferencia', cash_reason: null });
    });

    it('⭐ la caja cierra en cero y el arqueo con testigo cuadra', async () => {
      const r = await efectivo.arquear({ clave: randomUUID(), piezas: {}, testigoId: SP.id }, TES);
      expect(r.hecho).toContain('cuadra con el libro');
      expect(r.bandeja.caja.liquidaciones).toEqual([]);
    });
  });

  describe('el cierre', () => {
    beforeAll(() => { tenant = TC; });

    it('⭐ el cierre se abre, se autoriza y lo de cada socio queda fijado (el testigo a mano)', async () => {
      const a = await cierres.abrir({ saldoDelBancoMinor: '80000', fecha: '2020-12-31', referencia: 'edo cta dic 2020' }, TES);
      folio['C'] = a.vista.cierre?.folio ?? '';
      expect(folio['C']).toMatch(/^CCA-\d{4}-\d{4}$/);
      const r = await cierres.autorizar(folio['C'], AUT);
      const m = Object.fromEntries((r.vista.cierre?.renglones ?? []).map((x) => [x.employeeCode, [x.parteMinor, x.aEntregarMinor]]));
      expect(m).toEqual({ [C1]: ['50000', '100000'], [C2]: ['30000', '60000'] });
    });

    it('⛔ antes del regreso del fondo, la caja no cobra su cheque y dice por qué', async () => {
      const c = (await entregar.bandeja(TES)).caja;
      const l = c.liquidaciones.find((x) => x.clave === `cierre:${folio['C']}|${C1}`);
      expect(l).toMatchObject({ tipo: 'cierre', importeMinor: '100000', conEfectivo: false });
      expect(l?.razon).toContain('regreso del fondo');
      expect(await rechazo(cheque([`cierre:${folio['C']}|${C1}`], { '500': 2 }, CTA_C))).toMatchObject({ status: 422, codigo: 'liquidacion_no_lista' });
      await cierres.registrarRegreso(folio['C'], { cuentaId: CTA_C, referencia: 'spei regreso', centavos: '80000' }, TES);
    });

    it('⛔ quien autorizó el cierre no cobra el cheque de lo de un socio', async () => {
      expect(await rechazo(cheque([`cierre:${folio['C']}|${C1}`], { '500': 2 }, CTA_C, AUT))).toMatchObject({ status: 422, codigo: 'liquidacion_no_lista' });
    });

    it('⭐ el cheque cubre lo de C1; mientras está en la caja no se transfiere', async () => {
      const clave = randomUUID();
      const r = await efectivo.cobrarCheque({ clave, folios: [`cierre:${folio['C']}|${C1}`], cuentaId: CTA_C, referencia: 'ch 0718', piezas: { '500': 2 } }, TES);
      expect(r.hecho).toContain(`lo de PERSONA DE PRUEBA ${C1} en el cierre ${folio['C']}`);
      expect(await lineas(`cah:fondeo:${clave}`)).toEqual({ CAJA_AHORRO_MXN: '100000', [`BANCO:PRUEBA_STDR_${SELLO}`]: '-100000' });
      expect(await rechazo(cierres.entregar(folio['C'], C1, { cuentaId: CTA_C, referencia: 'SPEI C1' }, TES)))
        .toMatchObject({ status: 422, codigo: 'tiene_efectivo_en_la_caja' });
      const v = await cierres.ver(TES);
      expect(v.cierre?.renglones.find((x) => x.employeeCode === C1)).toMatchObject({ efectivoEnLaCaja: true, estado: 'por_entregar' });
    });

    it('⭐ entregar lo de C1 en efectivo: sale de la caja, no del banco; su renglón dice cómo y con quién', async () => {
      expect(await rechazo(enEfectivo(`cierre:${folio['C']}|${C1}`, { piezas: { '500': 1 } }))).toMatchObject({ status: 422, codigo: 'conteo_no_cuadra' });
      const r = await enEfectivo(`cierre:${folio['C']}|${C1}`, { piezas: { '500': 2 } });
      expect(r.hecho).toContain('en efectivo desde la caja de la caja de ahorro');
      const l = await lineas(`cah:cierre:${folio['C']}:${C1}`);
      expect(l['CAJA_AHORRO_MXN']).toBe('-100000');
      expect(Object.keys(l).some((c) => c.startsWith('BANCO:'))).toBe(false);
      expect(r.bandeja.caja.saldo).toBe('0');
      const v = await cierres.ver(TES);
      expect(v.cierre?.renglones.find((x) => x.employeeCode === C1))
        .toMatchObject({ estado: 'entregado', medio: 'efectivo', efectivoEnLaCaja: false, testigo: SP.username, motivoDelEfectivo: 'Cobra su nómina en efectivo: no tiene cuenta' });
      expect((await enEfectivo(`cierre:${folio['C']}|${C1}`, { piezas: { '500': 2 } })).hecho).toContain('ya estaba entregado');
    });

    it('⛔ la base no acepta lo de un socio en efectivo con el testigo igual a quien entrega', async () => {
      const r = await rechazo(admin.raw(
        `UPDATE hr.savings_closing_lines r
            SET status = 'entregado', delivery_method = 'efectivo', cash_reason = 'motivo suficiente',
                cash_recipient_signature_png = ?, cash_witness_signature_png = ?, cash_witness_user_id = ?, delivered_by = ?, delivered_at = now()
          WHERE r.tenant_id = ? AND r.employee_code = ?`, [FIRMA, FIRMA, TES.id, TES.id, TC, C2]));
      expect(r).toMatchObject({ status: 500, codigo: '23514' });
    });

    it('⭐ C2 por transferencia termina el cierre; la caja cierra en cero y cuadra', async () => {
      const r = await cierres.entregar(folio['C'], C2, { cuentaId: CTA_C, referencia: 'SPEI C2' }, TES);
      expect(r.hecho).toContain('quedó entregado');
      const a = await efectivo.arquear({ clave: randomUUID(), piezas: {}, testigoId: SP.id }, TES);
      expect(a.hecho).toContain('cuadra con el libro');
    });

    it('otro tenant no ve la caja del cierre ni puede entregar lo de sus socios', async () => {
      tenant = TB;
      expect((await entregar.bandeja(TES)).caja.liquidaciones).toEqual([]);
      expect(await rechazo(enEfectivo(`cierre:${folio['C']}|${C2}`, { piezas: { '500': 1 } }))).toMatchObject({ status: 404, codigo: 'sin_cierre' });
      tenant = TC;
    });
  });
});
