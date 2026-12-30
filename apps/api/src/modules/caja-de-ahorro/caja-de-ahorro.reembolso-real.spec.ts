import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { envioAlFondoDeCajaAhorro, prestamoDeCajaDeAhorro, type Contexto } from '@megadulces/finance';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.4f]` — **El envío semanal descuenta lo que el fondo le debe a la empresa, contra Postgres.**
 *
 * Decisión de Edgar (2026-12-29): la empresa adelanta los préstamos desde su cuenta y el fondo se los
 * paga descontándolos del siguiente envío. Lo que se prueba acá y no puede probar una doble: que la
 * bandeja lea la deuda del libro y busque en el banco el envío descontado; que registrar no descuente
 * más de lo que se debe, ni siquiera saltándose al servicio (la cuenta no admite negativo); que la
 * semana sin transferencia quede registrada una sola vez; y que deshacer el envío devuelva la deuda.
 *
 * Mismas dos conexiones que `[CAH.1.1b]`, las dos LOCALES o la prueba se niega. Semanas de julio de
 * 2022: las de las otras pruebas del frente no se tocan. Tenant al azar; lo sembrado se borra al final.
 */
const APP = baseRealDisponible('el reembolso del fondo no se prueba contra base real', '[CAH.1.4f]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina ni el banco, y el reembolso no se prueba contra base real', '[CAH.1.4f]', 'CAJA_TEST_ADMIN_URL');
const URL = APP.URL;
const ADMIN = SIEMBRA.URL;
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2022-07-02';   // ahorro $500: se manda $300 y se descuentan $200 de la deuda
const W2 = '2022-07-09';   // ahorro $300: la deuda no alcanza para registrarla sin transferencia
const W3 = '2022-07-16';   // ahorro $100: con la deuda del segundo préstamo, se registra sin transferencia
const SELLO = String(Date.now()).slice(-7);
const A = `CAH4fA${SELLO}`;
const B = `CAH4fB${SELLO}`;
const DOCS: string[] = [];
const AUTORIDAD = 'Comité de caja de ahorro (prueba CAH.1.4f)';
const PIDE = { id: randomUUID(), username: `cah4f_pide_${SELLO}` };
const FIRMA = { id: randomUUID(), username: `cah4f_firma_${SELLO}` };
const tenant = randomUUID();
const CUENTA = randomUUID();
const ALIAS = `STDR R${SELLO}`;
const MOV: Record<string, string> = {};

const viernesDe = (s: string): string => new Date(Date.parse(`${s}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);
const codigo = (e: unknown) => (e as { response?: { codigo?: string } }).response?.codigo;

describe.skipIf(!HAY_BASE)('[CAH.1.4f] el envío descuenta la deuda del fondo, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let svc: CajaDeAhorroService;

  async function recibo(empleado: string, sabado: string, importe: string): Promise<void> {
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: empleado, fechapago: viernesDe(sabado), fechainicialpago: sabado,
      fechafinalpago: viernesDe(sabado), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave: '056',
      concepto: 'Caja de ahorro', importe, importegravado: 0, importeexento: importe, _synced_at: new Date().toISOString(),
    });
  }
  async function salida(nombre: string, fecha: string, pesos: string): Promise<void> {
    const id = randomUUID();
    MOV[nombre] = id;
    await admin('finance.bank_movements').insert({
      id, tenant_id: tenant, bank_account_id: CUENTA, movement_date: fecha, concept: 'PAGO CHEQUE EFECTIVO',
      amount_out: pesos, amount_in: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
  }
  /** La deuda nace como en producción: el asiento de la entrega de un préstamo, con el rol de la app. */
  async function prestamo(folio: string, centavos: string): Promise<void> {
    const ctx: Contexto = { actor: { kind: 'persona', user_id: PIDE.id }, valueAt: new Date().toISOString() };
    const p = prestamoDeCajaDeAhorro({ folio, empleado: A, cuentaBanco: ALIAS, centavos, referencia: `TRF ${folio}` }, ctx);
    await db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      for (const c of p.cuentas) await trx.raw('SELECT cashbook.open_account(?::jsonb)', [JSON.stringify(c)]);
      await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(p.asiento)]);
    });
  }
  const semana = async (s: string) => (await svc.verEnvios()).semanas.find((x) => x.semana === s);
  const lineas = async (entryId: string) => Object.fromEntries((await admin.raw(
    `SELECT a.code, l.amount_minor::text AS m FROM cashbook.entry_lines l JOIN cashbook.accounts a ON a.id = l.account_id WHERE l.entry_id = ?`,
    [entryId])).rows.map((r: { code: string; m: string }) => [r.code, r.m]));

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });
    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert([A, B].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(A, W1, '300.000000');
    await recibo(B, W1, '200.000000');
    await recibo(A, W2, '300.000000');
    await recibo(A, W3, '100.000000');

    await admin('finance.bank_accounts').insert({
      id: CUENTA, tenant_id: tenant, bank: 'SANTANDER', account_label: `R${SELLO}`, alias: ALIAS, kind: 'cheques', active: true,
    });
    await salida('w1neto', '2022-07-11', '300.00');     // $500 − $200 de deuda
    await salida('w1corto', '2022-07-12', '250.00');    // $500 − $250: más que la deuda

    await db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      for (const u of [PIDE, FIRMA]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw(`INSERT INTO identity.position_responsibilities (id, tenant_id, position_code, responsibility_key, es_principal, created_at, updated_at)
        VALUES (gen_random_uuid(), ?, 'tesoreria', 'finanzas.caja_firma', true, now(), now())`, [tenant]);
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
    });
    for (const e of [A, B]) await svc.inscribir({ empleado: e, desde: '2022-01-01', cuotaMinor: '20000', autoridad: AUTORIDAD });
    for (const w of [W1, W2, W3]) await svc.asentarSemana(w);
    await prestamo(`PCA-4F-${SELLO}-1`, '20000');
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [A, B]).del();
      await admin('finance.bank_movements').where({ bank_account_id: CUENTA }).del();
      await admin('finance.bank_accounts').where({ id: CUENTA }).del();
    }
    await db?.destroy();
    await admin?.destroy();
  });

  it('⭐ la bandeja dice la deuda del fondo y propone el envío descontado, con cuánto se descuenta', async () => {
    const b = await svc.verEnvios();
    expect(b.deudaDelFondoMinor).toBe('20000');
    const w1 = b.semanas.find((s) => s.semana === W1);
    expect(w1).toMatchObject({ ahorroMinor: '50000', reembolsoSugeridoMinor: '20000', estado: 'propuesto' });
    expect(w1?.candidatos.map((c) => [c.movimientoId, c.centavos, c.reembolsoMinor])).toEqual([[MOV['w1neto'], '30000', '20000']]);
    // W3 ahorró $100 y el fondo debe $200: no tiene que salir nada.
    expect(await semana(W3)).toMatchObject({ ahorroMinor: '10000', reembolsoSugeridoMinor: '10000', estado: 'se_descuenta_todo' });
    expect(await semana(W2)).toMatchObject({ reembolsoSugeridoMinor: '20000', estado: 'sin_envio' });
  });

  it('⛔ no se descuenta más de lo que el fondo debe, ni se registra sin transferencia si no alcanza', async () => {
    await expect(svc.registrarEnvio(W1, MOV['w1corto'], PIDE).catch((e) => Promise.reject(codigo(e)))).rejects.toBe('reembolso_mayor_que_la_deuda');
    await expect(svc.registrarEnvioSinTransferencia(W2, PIDE).catch((e) => Promise.reject(codigo(e)))).rejects.toBe('deuda_menor_que_el_ahorro');
    expect((await svc.verEnvios()).deudaDelFondoMinor).toBe('20000');
  });

  it('⭐ registra W1 descontado: el fondo recibe $500, el banco pierde $300 y la deuda baja $200', async () => {
    const r = await svc.registrarEnvio(W1, MOV['w1neto'], PIDE);
    expect(r.nuevo).toBe(true);
    expect(await svc.registrarEnvio(W1, MOV['w1neto'], PIDE)).toEqual({ semana: W1, entryId: r.entryId, nuevo: false });
    expect(await lineas(r.entryId)).toEqual({ FONDO_CAJA_AHORRO: '50000', [`BANCO:${ALIAS.replace(/\s+/g, '_')}`]: '-30000', FONDO_CAJA_AHORRO_DEBE: '-20000' });

    const b = await svc.verEnvios();
    expect(b.deudaDelFondoMinor).toBe('0');
    expect(b.semanas.find((s) => s.semana === W1)?.envio).toMatchObject({ centavos: '50000', salidaMinor: '30000', reembolsoMinor: '20000' });
    expect(await semana(W3)).toMatchObject({ reembolsoSugeridoMinor: '0', estado: 'sin_envio' });

    const l = await svc.verLibro();
    expect([l.enviadoAlFondoMinor, l.reembolsadoMinor, l.deudaDelFondoMinor]).toEqual(['50000', '20000', '0']);
    expect([l.controles.cuentasContraAsientos.cuadra, l.controles.sumaCero.cuadra]).toEqual([true, true]);
  });

  it('⭐ sin transferencia: con un préstamo nuevo, W3 se descuenta entera una sola vez', async () => {
    await prestamo(`PCA-4F-${SELLO}-2`, '15000');
    expect(await semana(W3)).toMatchObject({ estado: 'se_descuenta_todo', reembolsoSugeridoMinor: '10000' });
    const r = await svc.registrarEnvioSinTransferencia(W3, PIDE);
    expect(r.nuevo).toBe(true);
    expect(await svc.registrarEnvioSinTransferencia(W3, PIDE)).toEqual({ semana: W3, entryId: r.entryId, nuevo: false });
    expect(await lineas(r.entryId)).toEqual({ FONDO_CAJA_AHORRO: '10000', FONDO_CAJA_AHORRO_DEBE: '-10000' });
    expect((await semana(W3))?.envio).toMatchObject({ movimientoId: '', salidaMinor: '0', reembolsoMinor: '10000' });
    expect((await svc.verEnvios()).deudaDelFondoMinor).toBe('5000');
    // Ya registrada, unirla a una salida es «ya enviada».
    await expect(svc.registrarEnvio(W3, MOV['w1corto'], PIDE).catch((e) => Promise.reject(codigo(e)))).rejects.toBe('semana_ya_enviada');
  });

  it('⛔⛔ aunque alguien se salte al servicio, el libro no deja la deuda en negativo', async () => {
    const ctx: Contexto = { actor: { kind: 'persona', user_id: PIDE.id }, valueAt: new Date().toISOString() };
    const p = envioAlFondoDeCajaAhorro({ semana: W2, cuentaBanco: '', centavos: '30000', reembolso: '30000' }, ctx);
    await expect(db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      await trx.raw('SELECT cashbook.post_entry(?::jsonb)', [JSON.stringify(p.asiento)]);
    })).rejects.toThrow(/cashbook_saldo_no_negativo/);
    expect((await svc.verEnvios()).deudaDelFondoMinor).toBe('5000');
  });

  it('⭐ deshacer el envío de W1 (pedir y firmar) le devuelve la deuda al fondo', async () => {
    await svc.pedirReversaDeEnvio(W1, 'se descontó de la semana equivocada', PIDE);
    expect(await svc.autorizarReversaDeEnvio(W1, FIRMA)).toEqual({ semana: W1, autorizada: true });
    const b = await svc.verEnvios();
    expect(b.deudaDelFondoMinor).toBe('25000');
    expect(b.semanas.find((s) => s.semana === W1)).toMatchObject({ envio: null, reembolsoSugeridoMinor: '25000' });
    const l = await svc.verLibro();
    expect([l.reembolsadoMinor, l.deudaDelFondoMinor, l.controles.sumaCero.cuadra]).toEqual(['10000', '25000', true]);
  });
});
