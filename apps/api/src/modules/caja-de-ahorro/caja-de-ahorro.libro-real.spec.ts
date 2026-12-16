import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.2.4]` — **Cuánto lleva cada socio en el libro, y de dónde sale cada peso, contra Postgres.**
 *
 * Sólo lee, pero lo que lee lo escribe el libro (cuentas, asientos, reversas) y lo atestigua el
 * recibo del ODS. Una doble no puede decir si la consulta parte bien el `event_ref`, si una reversa
 * resta en la cuenta correcta, ni si el control contra el recibo encuentra la semana: esto sí.
 *
 * Mismas dos conexiones que `[CAH.2.2]`, las dos LOCALES o la prueba se niega. Semanas de 2023: el
 * recibo del ODS no se separa por tenant, y `[CAH.2.1]` (2024) y `[CAH.2.2]` (2025) corren junto con
 * ésta. Tenant al azar; la nómina sembrada se borra al final.
 */
const APP = baseRealDisponible('el libro de caja de ahorro no se lee contra base real', '[CAH.2.4]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina del ODS, y el libro no se lee contra base real', '[CAH.2.4]', 'CAJA_TEST_ADMIN_URL');
const URL = APP.URL;
const ADMIN = SIEMBRA.URL;
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2023-03-04';
const W2 = '2023-03-11';
const SELLO = String(Date.now()).slice(-7);
const A = `CAH24A${SELLO}`;
const B = `CAH24B${SELLO}`;
const C = `CAH24C${SELLO}`;   // inscrita, sin descuentos: su cuenta existe y está en cero
const DOCS: Record<string, string> = {};
const AUTORIDAD = 'Comité de caja de ahorro (prueba CAH.2.4)';
const PIDE = { id: randomUUID(), username: `cah24_pide_${SELLO}` };
const FIRMA = { id: randomUUID(), username: `cah24_firma_${SELLO}` };

let tenant = randomUUID();
const OTRO_TENANT = randomUUID();

const viernesDe = (s: string): string => new Date(Date.parse(`${s}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);

describe.skipIf(!HAY_BASE)('[CAH.2.4] el libro de caja de ahorro, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let svc: CajaDeAhorroService;

  async function recibo(empleado: string, sabado: string, lineas: Array<[string, string]>): Promise<void> {
    const doc = randomUUID();
    DOCS[`${empleado}|${sabado}`] = doc;
    await admin('contpaqi_nom.add_nomina').insert({
      _repo: REPO, guiddocument: doc, numempleadorec: empleado, fechapago: viernesDe(sabado), fechainicialpago: sabado,
      fechafinalpago: viernesDe(sabado), tiponomina: 'ORDINARIA', periodicidadpago: 'SEMANAL',
    });
    await admin('contpaqi_nom.add_nomina_detalle').insert(lineas.map(([clave, importe]) => ({
      _repo: REPO, guiddocument: doc, tipodetalle: 'D', tipodetalledesc: 'Deducción', clave,
      concepto: clave === '056' ? 'Caja de ahorro' : 'Préstamo caja de ahorro', importe, importegravado: 0, importeexento: importe,
      _synced_at: new Date().toISOString(),
    })));
  }
  const enTenant = <T>(t: string, f: (trx: Knex.Transaction) => Promise<T>): Promise<T> =>
    db.transaction(async (trx) => { await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]); return f(trx); });
  const fila = async (empleado: string) => (await svc.verLibro()).personas.find((p) => p.employeeCode === empleado);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_members') IS NOT NULL AS padron,
        to_regclass('contpaqi_ods.v_nomina_detalle_concepto') IS NOT NULL AS recibo,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.padron || !piezas.recibo || !piezas.libro) {
      throw new Error(`[CAH.2.4] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert([A, B, C].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(A, W1, [['056', '200.000000']]);
    await recibo(B, W1, [['056', '150.000000'], ['057', '50.500000']]);
    await recibo(A, W2, [['056', '200.000000']]);

    // Quien pide la reversa y quien la firma, con el puesto que firma caja; y la jornada del libro.
    await enTenant(tenant, async (trx) => {
      for (const u of [PIDE, FIRMA]) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, tenant, u.username]);
      }
      await trx.raw(`INSERT INTO identity.position_responsibilities (id, tenant_id, position_code, responsibility_key, es_principal, created_at, updated_at)
        VALUES (gen_random_uuid(), ?, 'tesoreria', 'finanzas.caja_firma', true, now(), now())`, [tenant]);
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', PIDE.id]);
    });
    for (const e of [A, B, C]) await svc.inscribir({ empleado: e, desde: '2023-01-07', cuotaMinor: '20000', autoridad: AUTORIDAD });
  });

  afterAll(async () => {
    if (admin) {
      const docs = Object.values(DOCS);
      if (docs.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', docs).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', docs).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', [A, B, C]).del();
    }
    await db?.destroy();
    await admin?.destroy();
  });

  it('recién inscritos: tres personas en cero, el fondo en cero, y los tres controles cuadran', async () => {
    const l = await svc.verLibro();
    expect(l.personas.map((p) => [p.employeeCode, p.ahorradoMinor, p.abonadoAlPrestamoMinor]).sort())
      .toEqual([[A, '0', '0'], [B, '0', '0'], [C, '0', '0']]);
    expect([l.retenidoNoEnviadoMinor, l.asientosVivos, l.semanasRegistradas, l.ultimaSemana]).toEqual(['0', 0, 0, null]);
    expect([l.controles.cuentasContraAsientos.cuadra, l.controles.sumaCero.cuadra, l.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);
    expect([l.envioAlBancoRegistrado, l.adeudoDePrestamoMedido]).toEqual([false, false]);
  });

  it('⭐ dos semanas registradas: cada quien con lo suyo, el préstamo aparte, y el fondo debe la suma', async () => {
    await svc.asentarSemana(W1);
    await svc.asentarSemana(W2);
    const l = await svc.verLibro();
    expect(l.personas.map((p) => [p.employeeCode, p.ahorradoMinor, p.abonadoAlPrestamoMinor, p.semanas, p.ultimaSemana]))
      .toEqual([[A, '40000', '0', 2, W2], [B, '15000', '5050', 1, W1], [C, '0', '0', 0, null]]);
    expect([l.ahorradoMinor, l.abonadoAlPrestamoMinor, l.retenidoNoEnviadoMinor]).toEqual(['55000', '5050', '60050']);
    expect([l.asientosVivos, l.semanasRegistradas, l.ultimaSemana]).toEqual([4, 2, W2]);
    expect([l.controles.cuentasContraAsientos.cuadra, l.controles.sumaCero.cuadra, l.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);
    expect(l.personas.find((p) => p.employeeCode === B)).toMatchObject({ enReciboMinor: '20050', cuadraConRecibo: true });
  });

  it('⭐ cada peso se recorre: el acumulado semana por semana y el recibo del que salió', async () => {
    const a = await svc.verLibroDelAhorrador(A);
    expect(a).toMatchObject({ tieneCuentas: true, ahorradoMinor: '40000', abonadoAlPrestamoMinor: '0' });
    expect(a.movimientos.map((m) => [m.tipo, m.semana, m.concepto, m.cuenta, m.centavos, m.acumuladoMinor, m.registradoEl]))
      .toEqual([['semana', W1, '056', 'ahorro', '20000', '20000', '2026-01-05'], ['semana', W2, '056', 'ahorro', '20000', '40000', '2026-01-05']]);
    expect(a.movimientos.map((m) => m.recibos)).toEqual([[DOCS[`${A}|${W1}`]], [DOCS[`${A}|${W2}`]]]);
    const b = await svc.verLibroDelAhorrador(B);
    expect(b.movimientos.map((m) => [m.concepto, m.cuenta, m.centavos, m.acumuladoMinor]))
      .toEqual([['056', 'ahorro', '15000', '15000'], ['057', 'prestamo', '5050', '5050']]);
  });

  it('⛔ si el recibo cambia después de registrar, el control lo marca en esa persona y con la diferencia', async () => {
    const doc = DOCS[`${A}|${W2}`];
    await admin('contpaqi_nom.add_nomina_detalle').where({ guiddocument: doc, clave: '056' }).update({ importe: '250.000000' });
    try {
      const l = await svc.verLibro();
      expect(l.controles.reciboContraLibro).toMatchObject({ cuadra: false, diferenciaMinor: '-5000' });
      expect(await fila(A)).toMatchObject({ cuadraConRecibo: false, diferenciaConReciboMinor: '-5000', enReciboMinor: '45000', ahorradoMinor: '40000' });
      expect((await fila(B))?.cuadraConRecibo).toBe(true);
      expect(l.controles.cuentasContraAsientos.cuadra).toBe(true);   // el libro no se movió: el que cambió fue el recibo
    } finally {
      await admin('contpaqi_nom.add_nomina_detalle').where({ guiddocument: doc, clave: '056' }).update({ importe: '200.000000' });
    }
  });

  it('⭐ deshacer una semana: sale de lo registrado, y en el recorrido queda la semana, quién la deshizo y por qué', async () => {
    await svc.pedirReversaDeSemana(W1, 'se registró la semana equivocada', PIDE);
    await svc.autorizarReversaDeSemana(W1, FIRMA);
    const l = await svc.verLibro();
    expect(l.personas.map((p) => [p.employeeCode, p.ahorradoMinor, p.abonadoAlPrestamoMinor, p.semanas]))
      .toEqual([[A, '20000', '0', 1], [B, '0', '0', 0], [C, '0', '0', 0]]);
    expect([l.retenidoNoEnviadoMinor, l.asientosVivos, l.semanasRegistradas]).toEqual(['20000', 1, 1]);
    expect([l.controles.cuentasContraAsientos.cuadra, l.controles.sumaCero.cuadra, l.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);

    const a = await svc.verLibroDelAhorrador(A);
    expect(a.movimientos.map((m) => [m.tipo, m.semana, m.centavos, m.acumuladoMinor]))
      .toEqual([['semana', W1, '20000', '20000'], ['semana', W2, '20000', '40000'], ['reversa', W1, '-20000', '20000']]);
    const [w1, , rev] = a.movimientos;
    expect(w1.deshechoPor).toBe(rev.entryId);
    expect(rev).toMatchObject({ deshaceA: w1.entryId, motivo: 'se registró la semana equivocada', recibos: [DOCS[`${A}|${W1}`]] });
  });

  it('quien nunca se inscribió no tiene cuentas: se dice, no se inventa un cero', async () => {
    const n = await svc.verLibroDelAhorrador(`NADIE${SELLO}`);
    expect(n).toMatchObject({ tieneCuentas: false, movimientos: [], ahorradoMinor: '0' });
  });

  it('⛔ otro tenant no ve nada del primero', async () => {
    tenant = OTRO_TENANT;   // la última prueba: el tenant no se devuelve
    const l = await svc.verLibro();
    expect([l.personas.length, l.retenidoNoEnviadoMinor, l.asientosVivos]).toEqual([0, '0', 0]);
    expect((await svc.verLibroDelAhorrador(A)).tieneCuentas).toBe(false);
  });
});
