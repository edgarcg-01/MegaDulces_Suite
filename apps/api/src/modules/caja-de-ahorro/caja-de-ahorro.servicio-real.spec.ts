import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.2.2]` — **Registrar y deshacer la semana de caja de ahorro, con el servicio REAL contra
 * Postgres** (ley 6: un endpoint que escribe no está probado hasta que corrió contra base real, con el
 * rol de la app y con lo que manda la pantalla).
 *
 * Lo que los dobles de `caja-de-ahorro.service.spec.ts` no pueden decir, y esto sí:
 *   · que la RLS del padrón y del libro deja al rol de la app leer y escribir lo suyo, y sólo lo suyo;
 *   · que la vista del recibo filtra el repositorio vigente (una copia de otro repositorio no entra);
 *   · que el segundo intento no duplica, contado en el LIBRO y no en la respuesta;
 *   · que lo que el libro rechaza (el puesto que no firma, el hecho que cambió, la jornada cerrada)
 *     llega con su código y su frase, no como un 500. ⛔ Esta prueba encontró dos de esos 500 el
 *     2026-12-16: la firma sin puesto y «quien pidió no firma», que el servicio buscaba en minúsculas
 *     en un mensaje que Postgres escribe en MAYÚSCULAS.
 *
 * Dos conexiones, y ninguna toca prod (las dos deben apuntar a una base LOCAL, o la prueba se niega):
 *   · `CAJA_TEST_DB_URL` — `app_runtime`, sin superusuario: con ella corre el servicio y se siembra lo
 *     que en prod también escribe la Suite (usuarios, puestos, la jornada).
 *   · `CAJA_TEST_ADMIN_URL` — sólo para sembrar la nómina del ODS, que en prod escribe el
 *     sincronizador de ContPAQi y que `app_runtime` no puede escribir (tampoco en prod).
 *
 * Tenant al azar por corrida: el libro es inmutable, así que lo registrado se queda en la base de
 * prueba. La nómina sembrada sí se borra al final (es del sincronizador, no del libro).
 */
// La guardia compartida (`[ICR.R1.2]`): declara por stderr si falta la variable y LANZA si apunta a una
// base que no es local. Una por cada conexión; si falta cualquiera de las dos, no se mide.
const APP = baseRealDisponible('registrar y deshacer la semana de caja de ahorro no se ejercen contra base real', '[CAH.2.2]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina del ODS, y la semana no se ejerce contra base real', '[CAH.2.2]', 'CAJA_TEST_ADMIN_URL');
const URL = APP.URL;
const ADMIN = SIEMBRA.URL;
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';           // el repositorio de nómina vigente (`REPO_NOMINA_VIGENTE`)
const SABADO = '2025-03-08';       // una semana vieja: el libro rechaza la fecha futura
const PAGO = '2025-03-14';
const SELLO = String(Date.now()).slice(-7);
const A = `CAH22A${SELLO}`;
const B = `CAH22B${SELLO}`;
const C = `CAH22C${SELLO}`;
const DOCS: string[] = [];

/** Personas de la Suite: quien pide la reversa, quien la firma (los dos con el puesto que firma caja) y alguien sin ese puesto. */
const PIDE = { id: randomUUID(), username: `cah22_pide_${SELLO}` };
const FIRMA = { id: randomUUID(), username: `cah22_firma_${SELLO}` };
const SIN_PUESTO = { id: randomUUID(), username: `cah22_sin_puesto_${SELLO}` };

let tenant = randomUUID();
const OTRO_TENANT = randomUUID();

/** Lo que manda la pantalla de Socios al inscribir. */
const alta = (empleado: string, desde: string) => ({ empleado, desde, cuotaMinor: '20000', autoridad: 'Comité de caja de ahorro (prueba CAH.2.2)' });

async function rechazo(p: Promise<unknown>): Promise<{ status: number; codigo: string; mensaje: string }> {
  try { await p; } catch (e) {
    if (e instanceof HttpException) {
      const r = e.getResponse() as { codigo?: string; mensaje?: string };
      return { status: e.getStatus(), codigo: String(r.codigo), mensaje: String(r.mensaje ?? '') };
    }
    throw e;
  }
  return { status: 200, codigo: 'sin error', mensaje: '' };
}

describe.skipIf(!HAY_BASE)('[CAH.2.2] registrar y deshacer la semana de caja de ahorro, contra Postgres', () => {
  let db: Knex;      // app_runtime
  let admin: Knex;   // sólo la nómina del ODS
  let svc: CajaDeAhorroService;

  /** Lee del libro con el tenant puesto, dentro de una transacción (las vistas filtran por tenant). */
  const enLibro = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      return f(trx);
    });
  const saldo = (code: string, t = tenant): Promise<string> => enLibro(t, async (trx) => String((await trx.raw(
    `SELECT b.balance_minor FROM cashbook.account_balances b JOIN cashbook.accounts a ON a.id = b.account_id WHERE a.code = ?`, [code],
  )).rows[0]?.balance_minor ?? 'sin cuenta'));
  const asientos = (t = tenant): Promise<number> => enLibro(t, async (trx) =>
    Number((await trx.raw(`SELECT count(*)::int n FROM cashbook.entries WHERE event_kind = 'caja_ahorro_semana' AND event_ref LIKE ?`, [`cah:%${SELLO}:${SABADO}:%`])).rows[0].n));
  const cuentas = (empleado: string, t = tenant): Promise<number> => enLibro(t, async (trx) =>
    Number((await trx.raw(`SELECT count(*)::int n FROM cashbook.accounts WHERE code IN (?, ?)`, [`AHORRO:${empleado}`, `PRESTAMO_AHORRO:${empleado}`])).rows[0].n));

  /** Un recibo de la semana, como lo deja el sincronizador: la cabecera y sus líneas de caja de ahorro. */
  async function recibo(empleado: string, lineas: Array<[string, string]>, repo = REPO): Promise<void> {
    const doc = randomUUID();
    DOCS.push(doc);
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: repo, guiddocument: doc, numempleadorec: empleado, fechapago: PAGO, fechainicialpago: SABADO,
      fechafinalpago: PAGO, tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert(lineas.map(([clave, importe]) => ({
      _repo: repo, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave,
      concepto: clave === '056' ? 'Caja de ahorro' : 'Préstamo caja de ahorro', importe, importegravado: 0, importeexento: importe,
      _synced_at: new Date().toISOString(),
    })));
  }

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });

    // ⛔ Lo que falte en la base es un ROJO, no un «no medido»: con las dos URL puestas, esta prueba
    //    tiene que correr. Un `return` silencioso aquí es un verde que no midió nada.
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_members') IS NOT NULL AS padron,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.padron || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.2.2] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }

    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    // La nómina de la semana: A ahorra, B ahorra y abona al préstamo, C ahorra. Y una COPIA del recibo
    // de A en otro repositorio de ContPAQi, que no debe entrar (la vista expone `source_repo` para eso).
    await admin('contpaqi_nom.nom_nom10001').insert([A, B, C].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(A, [['056', '200.000000']]);
    await recibo(B, [['056', '150.000000'], ['057', '50.500000']]);
    await recibo(C, [['056', '100.000000']]);
    await recibo(A, [['056', '200.000000']], 'otro_repo');

    // Las personas de la Suite y el puesto que firma caja, como los deja la pantalla de usuarios.
    for (const [u, puesto] of [[PIDE, 'tesoreria'], [FIRMA, 'tesoreria'], [SIN_PUESTO, 'jefe_finanzas']] as const) {
      await db.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
        VALUES (?, ?, ?, 'finanzas', true, 'interno', ?, now(), now())`, [u.id, tenant, u.username, puesto]);
    }
    await db.raw(`INSERT INTO identity.position_responsibilities (id, tenant_id, position_code, responsibility_key, es_principal, created_at, updated_at)
      VALUES (gen_random_uuid(), ?, 'tesoreria', 'finanzas.caja_firma', true, now(), now())`, [tenant]);

    // La jornada del libro abierta en el tenant principal; el otro tenant queda SIN jornada a propósito.
    await enLibro(tenant, (trx) => trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]));
  });

  afterAll(async () => {
    if (admin && DOCS.length) {
      await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
      await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [A, B, C]).del();
    }
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario: la RLS sí se aplica', async () => {
    const r = (await db.raw(`SELECT current_user AS u, (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su`)).rows[0];
    expect(r.u).toBe('app_runtime');
    expect(r.su).toBe(false);
  });

  it('el alta con lo que manda la pantalla: número del servidor, sus dos cuentas abiertas, y la segunda alta se frena', async () => {
    const a = await svc.inscribir(alta(A, '2025-03-01'));
    const b = await svc.inscribir(alta(B, '2025-03-01'));
    expect([a.socio.memberNo, b.socio.memberNo]).toEqual([1, 2]);
    expect(a.socio.nombre).toBe(`PERSONA DE PRUEBA ${A}`);
    expect(a.socio.cuotaMinor).toBe('20000');
    expect(await cuentas(A)).toBe(2);
    expect(await rechazo(svc.inscribir(alta(A, '2025-03-01')))).toMatchObject({ status: 422, codigo: 'ya_es_socio' });
  });

  it('⛔ con alguien sin inscribir no entra NI UNA línea, ni se abre su cuenta', async () => {
    const v = await svc.verSemana(SABADO);
    expect(v.puedeAsentarse).toBe(false);
    expect(v.sinInscribir.map((p) => [p.employeeCode, p.centavos, p.paidOn])).toEqual([[C, '10000', PAGO]]);

    expect(await rechazo(svc.asentarSemana(SABADO))).toMatchObject({ status: 422, codigo: 'descontados_sin_inscribir' });
    expect(await asientos()).toBe(0);
    expect(await cuentas(C)).toBe(0);
  });

  it('inscrita el MISMO día del pago, cuenta: la semana queda lista y la bandeja lo dice', async () => {
    await svc.inscribir(alta(C, PAGO));
    const v = await svc.verSemana(SABADO);
    expect(v.sinInscribir).toEqual([]);
    expect(v.puedeAsentarse).toBe(true);
    const fila = (await svc.verSemanas(SABADO)).semanas.find((s) => s.semana === SABADO);
    expect(fila).toMatchObject({ estado: 'lista', sinInscribir: 0, asentados: 0, deberia: 4 });
  });

  it('⭐ registrar: cuatro asientos (la copia del otro repositorio no entra) y los saldos de cada quien', async () => {
    const r = await svc.asentarSemana(SABADO);
    expect([r.asentados, r.yaEstaban]).toEqual([4, 0]);
    expect(await asientos()).toBe(4);
    expect(await saldo(`AHORRO:${A}`)).toBe('20000');   // una vez, no dos: la copia de `otro_repo` no cuenta
    expect(await saldo(`AHORRO:${B}`)).toBe('15000');
    expect(await saldo(`PRESTAMO_AHORRO:${B}`)).toBe('5050');
    expect(await saldo(`AHORRO:${C}`)).toBe('10000');
    expect((await svc.verSemanas(SABADO)).semanas.find((s) => s.semana === SABADO)).toMatchObject({ estado: 'asentada', asentados: 4, deberia: 4 });
  });

  it('⭐ el segundo intento NO duplica: cero nuevos, los mismos asientos, el mismo saldo', async () => {
    const antes = (await svc.verReverso(SABADO)).asientos.map((x) => x.entryId).sort();
    const r = await svc.asentarSemana(SABADO);
    expect([r.asentados, r.yaEstaban]).toEqual([0, 4]);
    expect(r.entradas.map((e) => e.entryId).sort()).toEqual(antes);
    expect(r.entradas.every((e) => e.nuevo === false)).toBe(true);
    expect(await asientos()).toBe(4);
    expect(await saldo(`AHORRO:${A}`)).toBe('20000');
  });

  it('⛔ si el recibo cambió después de registrar: 409 con su nombre, y no entra nada', async () => {
    const doc = DOCS[2];   // el recibo de C
    await admin('contpaqi_nom.add_nomina_detalle').where({ guiddocument: doc, clave: '056' }).update({ importe: '120.000000' });
    try {
      const r = await rechazo(svc.asentarSemana(SABADO));
      expect(r).toMatchObject({ status: 409, codigo: 'cashbook_evento_cambio' });
      expect(r.mensaje).toMatch(/otro contenido/);
      expect(await asientos()).toBe(4);
      expect(await saldo(`AHORRO:${C}`)).toBe('10000');
    } finally {
      await admin('contpaqi_nom.add_nomina_detalle').where({ guiddocument: doc, clave: '056' }).update({ importe: '100.000000' });
    }
  });

  it('pedir la reversa no revierte nada, y pedirla dos veces no duplica las solicitudes', async () => {
    expect(await rechazo(svc.pedirReversaDeSemana(SABADO, '   ', PIDE))).toMatchObject({ status: 400, codigo: 'reversa_sin_motivo' });
    const uno = await svc.pedirReversaDeSemana(SABADO, 'se registró la semana equivocada', PIDE);
    expect([uno.pedidas, uno.yaEstaban]).toEqual([4, 0]);
    const dos = await svc.pedirReversaDeSemana(SABADO, 'se registró la semana equivocada', PIDE);
    expect([dos.pedidas, dos.yaEstaban]).toEqual([0, 4]);
    const v = await svc.verReverso(SABADO);
    expect([v.porPedir, v.porAutorizar, v.yaRevertidos]).toEqual([0, 4, 0]);
    expect(v.pedidaPor).toBe(PIDE.username);   // la pantalla dice quién la pidió, para que firme otra persona
    expect(await saldo(`AHORRO:${A}`)).toBe('20000');
  });

  it('⛔ quien pidió no firma: 422 con la frase de caja de ahorro, y no se revierte ninguna', async () => {
    expect(await rechazo(svc.autorizarReversaDeSemana(SABADO, PIDE))).toMatchObject({ status: 422, codigo: 'autoriza_quien_registra' });
    expect(await saldo(`AHORRO:${A}`)).toBe('20000');
  });

  it('⛔ quien no tiene el puesto que firma caja: 403 que lo dice, no un 500', async () => {
    const r = await rechazo(svc.autorizarReversaDeSemana(SABADO, SIN_PUESTO));
    expect(r).toMatchObject({ status: 403, codigo: 'cashbook_firma_por_puesto' });
    expect(r.mensaje).toMatch(/puesto/i);
    expect(await saldo(`AHORRO:${A}`)).toBe('20000');
  });

  it('⭐ firma otra persona con el puesto: las cuatro se revierten, los saldos vuelven a cero y no queda nada por firmar', async () => {
    const r = await svc.autorizarReversaDeSemana(SABADO, FIRMA);
    expect(r.autorizadas).toBe(4);
    for (const c of [`AHORRO:${A}`, `AHORRO:${B}`, `PRESTAMO_AHORRO:${B}`, `AHORRO:${C}`, 'FONDO_CAJA_AHORRO']) {
      expect(await saldo(c)).toBe('0');
    }
    const v = await svc.verReverso(SABADO);
    expect([v.porPedir, v.porAutorizar, v.yaRevertidos]).toEqual([0, 0, 4]);
    expect(await rechazo(svc.autorizarReversaDeSemana(SABADO, FIRMA))).toMatchObject({ status: 422, codigo: 'sin_reversa_pedida' });
  });

  it('⛔ otro tenant: no ve lo registrado del primero, y sin jornada abierta el libro lo dice con su nombre', async () => {
    tenant = OTRO_TENANT;
    for (const e of [A, B, C]) await svc.inscribir(alta(e, '2025-03-01'));
    expect((await svc.verSemanas(SABADO)).semanas.find((s) => s.semana === SABADO)).toMatchObject({ estado: 'lista', asentados: 0 });
    const r = await rechazo(svc.asentarSemana(SABADO));
    expect(r).toMatchObject({ status: 422, codigo: 'cashbook_sin_jornada_abierta' });
    expect(r.mensaje).toMatch(/jornada/i);
    expect(await asientos(OTRO_TENANT)).toBe(0);
  });
});
