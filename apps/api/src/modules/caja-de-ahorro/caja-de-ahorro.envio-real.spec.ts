import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';

/**
 * `[CAH.1.1b]` R1 — **El envío semanal al fondo, contra Postgres.**
 *
 * Une cada semana registrada con la salida del estado de cuenta que la mandó al fondo. Lo que se
 * prueba acá no lo puede probar una doble: que la consulta encuentre la salida por su importe en
 * centavos y en su ventana de días, que un cheque no se pueda unir a dos semanas, que el libro
 * cuente el envío en la suma cero, que deshacer el envío pase por pedir y firmar, y que la semana
 * con envío no se pueda deshacer por debajo.
 *
 * Mismas dos conexiones que `[CAH.2.4]`, las dos LOCALES o la prueba se niega. Semanas de 2022: el
 * recibo del ODS no se separa por tenant, y `[CAH.2.1]` (2024), `[CAH.2.2]` (2025) y `[CAH.2.4]`
 * (2023) corren junto con ésta. Tenant al azar; la nómina y el banco sembrados se borran al final.
 */
const APP = baseRealDisponible('el envío al fondo no se prueba contra base real', '[CAH.1.1b]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar la nómina ni el banco, y el envío no se prueba contra base real', '[CAH.1.1b]', 'CAJA_TEST_ADMIN_URL');
const URL = APP.URL;
const ADMIN = SIEMBRA.URL;
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const W1 = '2022-05-07';   // pagada el viernes 2022-05-13
const W2 = '2022-05-14';   // pagada el viernes 2022-05-20, mismo importe que W1: sus ventanas se tocan
const W3 = '2022-05-21';   // registrada sólo con préstamo: nada que enviar
const SELLO = String(Date.now()).slice(-7);
const A = `CAH1BA${SELLO}`;
const B = `CAH1BB${SELLO}`;
const DOCS: string[] = [];
const AUTORIDAD = 'Comité de caja de ahorro (prueba CAH.1.1b)';
const PIDE = { id: randomUUID(), username: `cah1b_pide_${SELLO}` };
const FIRMA = { id: randomUUID(), username: `cah1b_firma_${SELLO}` };

let tenant = randomUUID();
const OTRO_TENANT = randomUUID();
const CUENTA = randomUUID();
const MOV: Record<string, string> = {};

const viernesDe = (s: string): string => new Date(Date.parse(`${s}T12:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10);

describe.skipIf(!HAY_BASE)('[CAH.1.1b] el envío semanal al fondo, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let svc: CajaDeAhorroService;

  async function recibo(empleado: string, sabado: string, lineas: Array<[string, string]>): Promise<void> {
    const doc = randomUUID();
    DOCS.push(doc);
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
  /** Una línea del estado de cuenta. `salida` y `entrada` en pesos, como las guarda el banco. */
  async function movimiento(nombre: string, fecha: string, salida: string | null, entrada: string | null, concepto: string, t = tenant): Promise<string> {
    const id = randomUUID();
    MOV[nombre] = id;
    await admin('finance.bank_movements').insert({
      id, tenant_id: t, bank_account_id: CUENTA, movement_date: fecha, concept: concepto,
      amount_out: salida, amount_in: entrada, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    });
    return id;
  }
  const semana = async (s: string) => (await svc.verEnvios()).semanas.find((x) => x.semana === s);

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    admin = knexFactory({ client: 'pg', connection: ADMIN as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT to_regclass('hr.savings_members') IS NOT NULL AS padron,
        to_regclass('finance.bank_movements') IS NOT NULL AS banco,
        to_regprocedure('cashbook.post_entry(jsonb)') IS NOT NULL AS libro`)).rows[0];
    if (!piezas.padron || !piezas.banco || !piezas.libro) {
      throw new Error(`[CAH.1.1b] a la base de prueba le falta una pieza: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant } as unknown as TenantContextService;
    svc = new CajaDeAhorroService(ctx, new TenantKnexService(db, ctx));

    await admin('contpaqi_nom.nom_nom10001').insert([A, B].map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    await recibo(A, W1, [['056', '200.000000']]);
    await recibo(B, W1, [['056', '150.000000'], ['057', '50.500000']]);
    await recibo(A, W2, [['056', '350.000000']]);
    await recibo(B, W3, [['057', '80.000000']]);

    await admin('finance.bank_accounts').insert({
      id: CUENTA, tenant_id: tenant, bank: 'SANTANDER', account_label: `P${SELLO}`, alias: `STDR P${SELLO}`, kind: 'cheques', active: true,
    });
    // W1 retuvo $350.00 de ahorro (y $50.50 de préstamo, que no se busca en el banco: D1).
    await movimiento('antes', '2022-05-12', '350.00', null, 'PAGO CHEQUE EFECTIVO');        // un día antes del pago
    await movimiento('w1', '2022-05-16', '350.00', null, 'PAGO CHEQUE EFECTIVO');           // 3 días después
    await movimiento('w1b', '2022-05-21', '350.00', null, 'PAGO CHEQUE EFECTIVO');          // 8 días después de W1, 1 de W2
    await movimiento('entrada', '2022-05-16', null, '350.00', 'DEPOSITO');                  // mismo importe, pero entra
    await movimiento('lejos', '2022-06-30', '350.00', null, 'PAGO CHEQUE EFECTIVO');        // fuera de toda ventana
    await movimiento('otro', '2022-05-17', '400.50', null, 'TRANSFERENCIA');                // ahorro + préstamo: no es el envío
    await movimiento('ajeno', '2022-05-16', '350.00', null, 'PAGO CHEQUE EFECTIVO', OTRO_TENANT);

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
    await svc.asentarSemana(W1);
    await svc.asentarSemana(W2);
    await svc.asentarSemana(W3);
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

  it('⭐ la bandeja: el ahorro de cada semana, el préstamo aparte, y las salidas de ese importe dentro de su ventana', async () => {
    const b = await svc.verEnvios();
    expect(b.diasDeVentana).toBe(10);
    expect(b.estadoDeCuentaHasta).toBe('2022-06-30');
    const w1 = b.semanas.find((s) => s.semana === W1);
    expect(w1).toMatchObject({ pagadoEl: viernesDe(W1), ahorroMinor: '35000', prestamoMinor: '5050', envio: null });
    // Dos salidas de $350 caben en la ventana de W1: la elige Tesorería (D2). Ni la anterior al pago,
    // ni la entrada, ni la lejana, ni la del otro tenant son candidatas.
    expect(w1?.estado).toBe('varios_candidatos');
    expect(w1?.candidatos.map((c) => c.movimientoId)).toEqual([MOV['w1'], MOV['w1b']]);
    expect(w1?.candidatos[0]).toMatchObject({ fecha: '2022-05-16', concepto: 'PAGO CHEQUE EFECTIVO', cuentaBanco: `STDR P${SELLO}`, centavos: '35000' });
    // W2 retuvo $350 también; su única salida en ventana es la del 21 (la del 16 es anterior a su pago),
    // pero ésa también cabe en W1: mientras las dos la quieran, ninguna se propone sola.
    expect(await semana(W2)).toMatchObject({ ahorroMinor: '35000', estado: 'varios_candidatos' });
    expect((await semana(W2))?.candidatos.map((c) => c.movimientoId)).toEqual([MOV['w1b']]);
    expect(await semana(W3)).toMatchObject({ ahorroMinor: '0', prestamoMinor: '8000', estado: 'nada_que_enviar', candidatos: [] });
  });

  it('⛔ lo que no es el envío se rechaza con su motivo, y no escribe nada', async () => {
    const motivo = async (s: string, m: string) => {
      try { await svc.registrarEnvio(s, m, PIDE); return 'escribió'; } catch (e) { return (e as { response?: { codigo?: string } }).response?.codigo; }
    };
    expect(await motivo(W1, MOV['entrada'])).toBe('movimiento_no_es_salida');
    expect(await motivo(W1, MOV['otro'])).toBe('importe_distinto');
    expect(await motivo(W1, MOV['antes'])).toBe('antes_del_pago');
    expect(await motivo(W3, MOV['w1'])).toBe('semana_sin_ahorro_registrado');
    expect(await motivo(W1, MOV['ajeno'])).toBe('movimiento_no_existe');   // es de otro tenant: para éste no existe
    expect(await motivo(W1, randomUUID())).toBe('movimiento_no_existe');
    expect(await motivo('2022-04-30', MOV['w1'])).toBe('semana_sin_ahorro_registrado');
    expect((await svc.verLibro()).envioAlBancoRegistrado).toBe(false);
  });

  it('⭐ registra el envío de W1: el fondo deja de deber lo enviado, y el doble clic no duplica', async () => {
    const r = await svc.registrarEnvio(W1, MOV['w1'], PIDE);
    expect(r).toMatchObject({ semana: W1, nuevo: true });
    const otra = await svc.registrarEnvio(W1, MOV['w1'], PIDE);
    expect(otra).toEqual({ semana: W1, entryId: r.entryId, nuevo: false });

    const w1 = await semana(W1);
    expect(w1).toMatchObject({ estado: 'registrado' });
    expect(w1?.envio).toMatchObject({ entryId: r.entryId, movimientoId: MOV['w1'], centavos: '35000', fecha: '2022-05-16', cuentaBanco: `STDR P${SELLO}`, reversaPedida: false, motivo: null, pedidaPor: null });

    const l = await svc.verLibro();
    expect([l.envioAlBancoRegistrado, l.enviadoAlFondoMinor]).toEqual([true, '35000']);
    // Retenido 350 + 50.50 + 350 + 80 = 830.50; enviado 350: el fondo sigue debiendo 480.50.
    expect(l.retenidoNoEnviadoMinor).toBe('48050');
    expect([l.controles.cuentasContraAsientos.cuadra, l.controles.sumaCero.cuadra, l.controles.reciboContraLibro.cuadra]).toEqual([true, true, true]);

    const { rows } = await admin.raw(`SELECT e.actor_kind, e.created_by::text AS quien, e.meta->>'movimiento' AS mov,
        (e.value_at AT TIME ZONE 'UTC')::date::text AS valor, count(*) OVER () AS n
        FROM cashbook.entries e WHERE e.tenant_id = ? AND e.event_kind = 'envio_fondo_ahorro'`, [tenant]);
    expect(rows).toEqual([{ actor_kind: 'persona', quien: PIDE.id, mov: MOV['w1'], valor: '2022-05-16', n: '1' }]);
  });

  it('⛔ un cheque paga UNA semana: el de W1 no se une a W2, y W2 ya no lo ve como candidato', async () => {
    // W1 ya tiene su envío y no compite por el del 21: W2 lo tiene propuesto solo.
    expect(await semana(W2)).toMatchObject({ estado: 'propuesto' });
    expect((await semana(W2))?.candidatos.map((c) => c.movimientoId)).toEqual([MOV['w1b']]);
    await expect(svc.registrarEnvio(W2, MOV['w1'], PIDE)).rejects.toMatchObject({ response: { codigo: 'movimiento_ya_usado' } });
    await expect(svc.registrarEnvio(W1, MOV['w1b'], PIDE)).rejects.toMatchObject({ response: { codigo: 'semana_ya_enviada' } });
  });

  it('⛔ la semana con envío vivo no se deshace por debajo: primero el envío', async () => {
    await expect(svc.pedirReversaDeSemana(W1, 'prueba', PIDE)).rejects.toMatchObject({ response: { codigo: 'semana_con_envio' } });
  });

  it('⭐ deshacer el envío: se pide con motivo, lo firma otra persona, y se registra de nuevo como versión 2', async () => {
    await expect(svc.pedirReversaDeEnvio(W1, '', PIDE)).rejects.toMatchObject({ response: { codigo: 'reversa_sin_motivo' } });
    expect(await svc.pedirReversaDeEnvio(W1, 'se eligió el cheque equivocado', PIDE)).toEqual({ semana: W1, pedida: true });
    expect(await svc.pedirReversaDeEnvio(W1, 'se eligió el cheque equivocado', PIDE)).toEqual({ semana: W1, pedida: false });
    expect((await semana(W1))?.envio).toMatchObject({ reversaPedida: true, motivo: 'se eligió el cheque equivocado', pedidaPor: PIDE.username });
    await expect(svc.autorizarReversaDeEnvio(W1, PIDE)).rejects.toMatchObject({ response: { codigo: 'autoriza_quien_registra' } });
    expect(await svc.autorizarReversaDeEnvio(W1, FIRMA)).toEqual({ semana: W1, autorizada: true });

    expect(await semana(W1)).toMatchObject({ estado: 'varios_candidatos', envio: null });
    let l = await svc.verLibro();
    expect([l.envioAlBancoRegistrado, l.enviadoAlFondoMinor, l.retenidoNoEnviadoMinor]).toEqual([false, '0', '83050']);
    expect(l.controles.sumaCero.cuadra).toBe(true);

    const r = await svc.registrarEnvio(W1, MOV['w1b'], PIDE);
    expect(r.nuevo).toBe(true);
    const { rows } = await admin.raw(`SELECT event_version FROM cashbook.entries
        WHERE tenant_id = ? AND event_kind = 'envio_fondo_ahorro' AND reverses_entry_id IS NULL ORDER BY event_version`, [tenant]);
    expect(rows.map((x: { event_version: number }) => Number(x.event_version))).toEqual([1, 2]);
    // Ahora W2 se quedó sin su único candidato: sin envío, y lo dice.
    expect(await semana(W2)).toMatchObject({ estado: 'sin_envio', candidatos: [] });
    l = await svc.verLibro();
    expect([l.enviadoAlFondoMinor, l.retenidoNoEnviadoMinor, l.controles.sumaCero.cuadra]).toEqual(['35000', '48050', true]);
  });

  it('una semana deshecha y sin envío sale de la bandeja: lo que no está registrado no espera envío', async () => {
    await svc.pedirReversaDeSemana(W3, 'se registró de más', PIDE);
    await svc.autorizarReversaDeSemana(W3, FIRMA);
    expect(await semana(W3)).toBeUndefined();
    expect((await svc.verEnvios()).semanas.map((s) => s.semana)).toEqual([W2, W1]);
  });

  it('⛔ otro tenant no ve semanas, envíos ni movimientos del primero', async () => {
    tenant = OTRO_TENANT;   // la última prueba: el tenant no se devuelve
    const b = await svc.verEnvios();
    expect(b.semanas).toEqual([]);
    expect(b.estadoDeCuentaHasta).toBe('2022-05-16');   // sólo ve su propia línea del banco
    await expect(svc.registrarEnvio(W1, MOV['w1'], PIDE)).rejects.toMatchObject({ response: { codigo: 'movimiento_no_existe' } });
    await expect(svc.registrarEnvio(W1, MOV['ajeno'], PIDE)).rejects.toMatchObject({ response: { codigo: 'semana_sin_ahorro_registrado' } });
    expect((await svc.verLibro()).enviadoAlFondoMinor).toBe('0');
  });
});
