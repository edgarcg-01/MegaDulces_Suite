import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CajaDeAhorroService } from './caja-de-ahorro.service';
import { CajaDeAhorroPrestamoEntregarService } from './caja-de-ahorro-prestamo-entregar.service';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { CajaDeAhorroBajaService } from './caja-de-ahorro-baja.service';
import { CajaDeAhorroCierreService } from './caja-de-ahorro-cierre.service';

/**
 * `[CAH.1.8]` — **La transferencia de una baja y la de un socio en el cierre se confirman en el banco,
 * contra Postgres**, con la misma regla que el préstamo (opción A de Edgar: se marca al transferir y se liga
 * cuando llega la descarga).
 *
 * Lo que una doble no puede decir, y esto sí: que la bandeja de Entregar préstamos las ofrece con los
 * movimientos que las pueden ser; que un movimiento atestigua UNA cosa (no se repite entre bajas, ni entre
 * una baja y el envío al fondo, en los dos sentidos); que la liga escribe sólo la liga en una fila entregada
 * (la guardia de `cah22`), una vez, y que la base frena lo que el servicio no deja; y que Bajas y Cierre
 * dicen el día del movimiento que confirma.
 *
 * Los importes, a mano (testigo independiente del código):
 *  · Bajas (semanas de octubre de 2020): B1 y B2 ahorraron $300 + $300 = $600 cada uno, sin préstamo: se
 *    les transfiere $600 a cada uno. La semana del 2020-10-03 suma $600 de ahorro: su envío al fondo es $600.
 *    ⭐ Los tres importes son iguales A PROPÓSITO: sólo así se ve que lo usado no se ofrece ni se liga.
 *  · Cierre (ciclo 2020): C1 recibe $1,000 y C2 $600 (el mismo caso de `[CAH.1.7]`).
 *
 * Dos tenants al azar: las bajas no ven el cierre y el cierre no ve las bajas.
 */
const APP = baseRealDisponible('la liga de bajas y cierres con el banco no se ejerce contra base real', '[CAH.1.8]', 'CAJA_TEST_DB_URL');
const SIEMBRA = baseRealDisponible('no hay con qué sembrar el recibo, y la liga de bajas y cierres no se ejerce contra base real', '[CAH.1.8]', 'CAJA_TEST_ADMIN_URL');
const HAY_BASE = APP.medir && SIEMBRA.medir;

const REPO = '12677b5d';
const SELLO = String(Date.now()).slice(-7);
const B1 = `CAH18B${SELLO}1`;
const B2 = `CAH18B${SELLO}2`;
const C1 = `CAH18C${SELLO}1`;
const C2 = `CAH18C${SELLO}2`;
const PERSONAS = [B1, B2, C1, C2];
const BW1 = '2020-10-03';
const BW2 = '2020-10-10';
const BAJA = '2020-10-17';
const CW1 = '2020-11-21';
const AUTORIDAD = 'Dirección (prueba CAH.1.8)';
const SP = { id: randomUUID(), username: `cah18_sp_${SELLO}` };
const AUT = { id: randomUUID(), username: `cah18_aut_${SELLO}` };
const TES = { id: randomUUID(), username: `cah18_tes_${SELLO}` };
// En prod un usuario es de UN tenant (`users_pkey` es el id); la base de prueba no trae esa llave, así que el
// cierre usa sus propias personas: con las mismas, la lectura de quién entregó duplicaría filas que prod no tiene.
const AUT_C = { id: randomUUID(), username: `cah18_autc_${SELLO}` };
const TES_C = { id: randomUUID(), username: `cah18_tesc_${SELLO}` };
const SP_C = { id: randomUUID(), username: `cah18_spc_${SELLO}` };
const TB = randomUUID();
const TC = randomUUID();
const CTA_B = randomUUID();
const CTA_B2 = randomUUID();
const CTA_C = randomUUID();
const DOCS: string[] = [];
const MOVS: string[] = [];
/** Hoy en México: la baja se registra y se entrega al correr la prueba, y la ventana empieza ese día. */
const HOY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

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

describe.skipIf(!HAY_BASE)('[CAH.1.8] la transferencia de bajas y cierres se confirma en el banco, contra Postgres', () => {
  let db: Knex;
  let admin: Knex;
  let tenant = TB;
  let caja: CajaDeAhorroService;
  let entregar: CajaDeAhorroPrestamoEntregarService;
  let bajas: CajaDeAhorroBajaService;
  let cierres: CajaDeAhorroCierreService;
  const folio: Record<string, string> = {};
  const M: Record<string, string> = {};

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
  const movimiento = async (x: { t: string; cuenta: string; fecha: string; concepto: string; salida?: number; entrada?: number }) => {
    const id = randomUUID();
    MOVS.push(id);
    await admin('finance.bank_movements').insert({
      id, tenant_id: x.t, bank_account_id: x.cuenta, movement_date: x.fecha, concept: x.concepto,
      amount_out: x.salida ?? null, amount_in: x.entrada ?? null, created_at: new Date().toISOString(),
    });
    return id;
  };
  const cuenta = async (t: string, id: string, alias: string) => {
    const ahora = new Date().toISOString();
    await admin('finance.bank_accounts').insert({
      id, tenant_id: t, bank: 'BBVA', account_label: '0001', alias, kind: 'bank', active: true, created_at: ahora, updated_at: ahora,
    });
  };
  const sembrarTenant = async (t: string, personas: readonly { id: string; username: string }[]) => {
    tenant = t;
    await enTenant(async (trx) => {
      for (const u of personas) {
        await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, role_name, activo, kind, position_code, created_at, updated_at)
          VALUES (?, ?, ?, 'finanzas', true, 'interno', 'tesoreria', now(), now())`, [u.id, t, u.username]);
      }
      await trx.raw('SELECT cashbook.open_day(?, ?)', ['2026-01-05', personas[0].id]);
    });
  };
  const clave = (k: 'B1' | 'B2') => `baja:${folio[k]}`;
  const ligar = (c: string, mov: string, u = TES) => entregar.ligarLiquidacion(c, mov, u);
  /** Lo que la bandeja dice de una transferencia, por su clave. */
  const enBandeja = async (c: string) => {
    const b = await entregar.bandeja(TES);
    return {
      sin: b.liquidacionesSinConfirmar.find((x) => x.clave === c),
      con: b.liquidacionesConfirmadas.find((x) => x.clave === c),
    };
  };

  beforeAll(async () => {
    db = knexFactory({ client: 'pg', connection: APP.URL as string, pool: { min: 0, max: 6 } });
    admin = knexFactory({ client: 'pg', connection: SIEMBRA.URL as string, pool: { min: 0, max: 2 } });
    const piezas = (await db.raw(`SELECT
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'hr' AND table_name = 'savings_withdrawals'
                AND column_name = 'bank_movement_id') AS baja,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'hr' AND table_name = 'savings_closing_lines'
                AND column_name = 'bank_movement_id') AS cierre`)).rows[0];
    if (!piezas.baja || !piezas.cierre) {
      throw new Error(`[CAH.1.8] a la base de prueba le falta cah22: ${JSON.stringify(piezas)} (database/tests/caja/preparar-base-caja.js)`);
    }
    const ctx = { requireTenantId: () => tenant, run: (_: unknown, f: () => unknown) => f() } as unknown as TenantContextService;
    const tk = new TenantKnexService(db, ctx);
    caja = new CajaDeAhorroService(ctx, tk);
    entregar = new CajaDeAhorroPrestamoEntregarService(ctx, tk);
    const abonos = new CajaDeAhorroPrestamoAbonosService(ctx, tk);
    bajas = new CajaDeAhorroBajaService(ctx, tk, abonos, entregar);
    cierres = new CajaDeAhorroCierreService(ctx, tk, abonos, entregar);

    await admin('contpaqi_nom.nom_nom10001').insert(PERSONAS.map((codigoempleado) => ({
      codigoempleado, nombrelargo: `PERSONA DE PRUEBA ${codigoempleado}`, estadoempleado: 'A',
    })));
    for (const e of [B1, B2]) { await recibo(e, BW1, '300.000000'); await recibo(e, BW2, '300.000000'); }
    await recibo(C1, CW1, '500.000000');
    await recibo(C2, CW1, '300.000000');

    await cuenta(TB, CTA_B, `PRUEBA BBVA ${SELLO}`);
    await cuenta(TB, CTA_B2, `PRUEBA OTRA ${SELLO}`);
    await sembrarTenant(TB, [SP, AUT, TES]);
    for (const s of [B1, B2]) await caja.inscribir({ empleado: s, desde: '2020-10-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(BW1);
    await caja.asentarSemana(BW2);
    for (const [k, e] of [['B1', B1], ['B2', B2]] as const) {
      const r = await caja.darDeBajaSocio(e, { el: BAJA, motivo: 'renuncia (prueba)' }, undefined, SP);
      folio[k] = /BCA-\d{4}-\d+/.exec(r.hecho)?.[0] ?? '';
    }
    // Tres salidas de $600 el mismo día en la misma cuenta: dos transferencias y el envío al fondo.
    M['b1'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: HOY, concepto: 'SPEI ENVIADO B1', salida: 600 });
    M['b2'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: HOY, concepto: 'SPEI ENVIADO B2', salida: 600 });
    M['envio'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: HOY, concepto: 'CHEQUE FONDO', salida: 600 });
    M['otraCuenta'] = await movimiento({ t: TB, cuenta: CTA_B2, fecha: HOY, concepto: 'SPEI OTRA', salida: 600 });
    M['centavo'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: HOY, concepto: 'SPEI CENTAVO', salida: 600.01 });
    M['entrada'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: HOY, concepto: 'DEPOSITO', entrada: 600 });
    M['antes'] = await movimiento({ t: TB, cuenta: CTA_B, fecha: diaMas(HOY, -1), concepto: 'SPEI AYER', salida: 600 });

    await cuenta(TC, CTA_C, `PRUEBA STDR ${SELLO}`);
    await sembrarTenant(TC, [SP_C, AUT_C, TES_C]);
    await admin('hr.savings_cycles').insert({ tenant_id: TC, year: 2020, last_deduction_on: CW1, authority: AUTORIDAD });
    for (const s of [C1, C2]) await caja.inscribir({ empleado: s, desde: '2020-11-01', cuotaMinor: '10000', autoridad: AUTORIDAD });
    await caja.asentarSemana(CW1);
    M['c1'] = await movimiento({ t: TC, cuenta: CTA_C, fecha: HOY, concepto: 'SPEI C1', salida: 1000 });
    M['c2'] = await movimiento({ t: TC, cuenta: CTA_C, fecha: HOY, concepto: 'SPEI C2', salida: 600 });
    tenant = TB;
  });

  afterAll(async () => {
    if (admin) {
      if (DOCS.length) {
        await admin('contpaqi_nom.add_nomina_detalle').whereIn('guiddocument', DOCS).del();
        await admin('contpaqi_nom.add_nomina').whereIn('guiddocument', DOCS).del();
      }
      await admin('contpaqi_nom.nom_nom10001').whereIn('codigoempleado', PERSONAS).del();
      if (MOVS.length) await admin('finance.bank_movements').whereIn('id', MOVS).del();
      await admin('finance.bank_accounts').whereIn('id', [CTA_B, CTA_B2, CTA_C]).del();
    }
    // Lo demás queda en sus tenants de un solo uso: lo asentado no se borra.
    await db?.destroy();
    await admin?.destroy();
  });

  it('corre con el rol de la app, sin superusuario', async () => {
    const r = (await db.raw(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`)).rows[0];
    expect(r.rolsuper).toBe(false);
  });

  describe('las bajas', () => {
    beforeAll(() => { tenant = TB; });

    it('el envío al fondo de la semana toma su salida de $600 antes de entregar las bajas', async () => {
      const r = await caja.registrarEnvio(BW1, M['envio'], TES);
      expect(r).toMatchObject({ semana: BW1, nuevo: true });
    });

    it('⭐ transferidas, las dos esperan confirmación con los movimientos que las pueden ser — sin el del envío ni los que no son', async () => {
      for (const k of ['B1', 'B2'] as const) {
        await bajas.entregar(folio[k], { cuentaId: CTA_B, referencia: `SPEI ${k}` }, TES);
      }
      for (const k of ['B1', 'B2'] as const) {
        const { sin, con } = await enBandeja(clave(k));
        expect(con).toBeUndefined();
        expect(sin).toMatchObject({ tipo: 'baja', folio: folio[k], importeMinor: '60000', liga: 'por_ligar', referencia: `SPEI ${k}` });
        expect(sin?.ventana).toEqual({ desde: HOY, hasta: diaMas(HOY, 5) });
        expect(sin?.candidatos.map((c) => c.movimientoId).sort()).toEqual([M['b1'], M['b2']].sort());
      }
      const b = (await bajas.bandeja(TES)).recientes.find((x) => x.folio === folio['B1']);
      expect(b?.confirmadaEnElBanco).toBeNull();
    });

    it('⛔ la salida que ya es el envío al fondo no es la transferencia de una baja', async () => {
      expect(await rechazo(ligar(clave('B1'), M['envio']))).toEqual({
        status: 422, codigo: 'movimiento_usado', mensaje: `Ese movimiento ya es el envío al fondo de la semana del ${BW1}.`,
      });
    });

    it('⛔ el importe igual no basta: otra cuenta, un centavo, una entrada o un día antes no son', async () => {
      expect(await rechazo(ligar(clave('B1'), M['otraCuenta']))).toMatchObject({ status: 422, codigo: 'otra_cuenta' });
      expect(await rechazo(ligar(clave('B1'), M['centavo']))).toMatchObject({
        status: 422, codigo: 'importe_distinto', mensaje: `El importe de ese movimiento no es el de la baja ${folio['B1']}.`,
      });
      expect(await rechazo(ligar(clave('B1'), M['entrada']))).toMatchObject({ status: 422, codigo: 'no_es_salida' });
      expect(await rechazo(ligar(clave('B1'), M['antes']))).toMatchObject({ status: 422, codigo: 'fuera_de_fechas' });
    });

    it('⭐ ligar B1: queda confirmada con quién y cuándo, y Bajas dice el día del movimiento', async () => {
      const r = await ligar(clave('B1'), M['b1']);
      expect(r.hecho).toBe(`La transferencia de la baja ${folio['B1']} quedó confirmada con el movimiento del ${HOY}.`);
      const { sin, con } = await enBandeja(clave('B1'));
      expect(sin).toBeUndefined();
      expect(con).toMatchObject({ liga: 'ligada', ligadoPor: TES.username, movimiento: { movimientoId: M['b1'], centavos: '60000' }, candidatos: [] });
      const b = (await bajas.bandeja(TES)).recientes.find((x) => x.folio === folio['B1']);
      expect(b?.confirmadaEnElBanco).toBe(HOY);
    });

    it('⭐ lo ya ligado deja de ofrecerse: B2 sólo ve su movimiento', async () => {
      const { sin } = await enBandeja(clave('B2'));
      expect(sin?.candidatos.map((c) => c.movimientoId)).toEqual([M['b2']]);
    });

    it('⛔ un movimiento no atestigua dos bajas, y una baja no se liga dos veces', async () => {
      expect(await rechazo(ligar(clave('B2'), M['b1']))).toEqual({
        status: 422, codigo: 'movimiento_usado', mensaje: `Ese movimiento ya es la transferencia de la baja ${folio['B1']}.`,
      });
      expect(await rechazo(ligar(clave('B1'), M['b2']))).toMatchObject({ status: 422, codigo: 'ya_ligado' });
    });

    it('⛔ y al revés: la salida de una baja no es el envío al fondo de otra semana', async () => {
      expect(await rechazo(caja.registrarEnvio(BW2, M['b1'], TES))).toEqual({
        status: 422, codigo: 'movimiento_usado', mensaje: `Ese movimiento ya es la transferencia de la baja ${folio['B1']}.`,
      });
    });

    it('⛔ la base frena lo que el servicio no deja: cambiar la liga, ligar sin quién, o el mismo movimiento dos veces', async () => {
      const w = (f: string) => admin('hr.savings_withdrawals').where({ tenant_id: TB, folio: f });
      expect(await rechazo(w(folio['B1']).update({ bank_movement_id: M['b2'] }))).toMatchObject({ codigo: 'P0001' });
      expect(await rechazo(w(folio['B1']).update({ bank_movement_id: null, bank_linked_by: null, bank_linked_at: null })))
        .toMatchObject({ codigo: 'P0001' });
      expect(await rechazo(w(folio['B2']).update({ bank_movement_id: M['b2'] })))
        .toMatchObject({ codigo: '23514', restriccion: 'savings_withdrawals_liga_ck' });
      expect(await rechazo(w(folio['B2']).update({ bank_movement_id: M['b1'], bank_linked_by: TES.id, bank_linked_at: new Date().toISOString() })))
        .toMatchObject({ codigo: '23505' });
      expect(await rechazo(w(folio['B2']).update({ transfer_reference: 'OTRA', bank_movement_id: M['b2'], bank_linked_by: TES.id, bank_linked_at: new Date().toISOString() })))
        .toMatchObject({ codigo: 'P0001' });
    });

    it('⭐ B2 con su movimiento: ya no queda nada sin confirmar', async () => {
      await ligar(clave('B2'), M['b2']);
      expect((await entregar.bandeja(TES)).liquidacionesSinConfirmar).toEqual([]);
    });

    it('lo que no existe o no es una baja ni un cierre se dice', async () => {
      expect(await rechazo(ligar('baja:BCA-1999-0001', M['b2']))).toMatchObject({ status: 404, codigo: 'sin_baja' });
      expect(await rechazo(ligar('PCA-2027-0001', M['b2']))).toMatchObject({ status: 422, codigo: 'clave_invalida' });
      expect(await rechazo(ligar(clave('B2'), 'no-es-uuid'))).toMatchObject({ status: 400, codigo: 'movimiento_invalido' });
      expect(await rechazo(ligar(clave('B2'), randomUUID()))).toMatchObject({ status: 422, codigo: 'movimiento_no_existe' });
    });
  });

  describe('el cierre', () => {
    beforeAll(() => { tenant = TC; });

    it('se abre, se autoriza, el fondo regresa el dinero y C1 se transfiere: espera confirmación con su movimiento', async () => {
      const a = await cierres.abrir({ saldoDelBancoMinor: '80000', fecha: '2020-12-31', referencia: 'edo cta dic 2020' }, TES_C);
      folio['C'] = a.vista.cierre?.folio ?? '';
      await cierres.autorizar(folio['C'], AUT_C);
      await cierres.registrarRegreso(folio['C'], { cuentaId: CTA_C, referencia: 'spei regreso', centavos: '80000' }, TES_C);
      await cierres.entregar(folio['C'], C1, { cuentaId: CTA_C, referencia: 'SPEI C1' }, TES_C);
      const b = await entregar.bandeja(TES_C);
      expect(b.liquidacionesSinConfirmar.map((x) => [x.clave, x.importeMinor, x.liga, x.candidatos.map((c) => c.movimientoId)])).toEqual([
        [`cierre:${folio['C']}|${C1}`, '100000', 'por_ligar', [M['c1']]],
      ]);
    });

    it('⭐ ligar lo de C1: el renglón del cierre dice el día del movimiento, y C2 todavía nada', async () => {
      const r = await ligar(`cierre:${folio['C']}|${C1}`, M['c1'], TES_C);
      expect(r.hecho).toBe(`La transferencia de lo de PERSONA DE PRUEBA ${C1} en el cierre ${folio['C']} quedó confirmada con el movimiento del ${HOY}.`);
      const v = await cierres.ver(TES_C);
      const ren = Object.fromEntries((v.cierre?.renglones ?? []).map((x) => [x.employeeCode, x.confirmadaEnElBanco]));
      expect(ren).toEqual({ [C1]: HOY, [C2]: null });
    });

    it('⭐ C2 se transfiere y el cierre termina; su liga entra aunque el cierre ya esté entregado', async () => {
      const r = await cierres.entregar(folio['C'], C2, { cuentaId: CTA_C, referencia: 'SPEI C2' }, TES_C);
      expect(r.hecho).toContain(`el cierre ${folio['C']} quedó entregado`);
      expect(await rechazo(ligar(`cierre:${folio['C']}|${C2}`, M['c1'], TES_C))).toMatchObject({ status: 422, codigo: 'movimiento_usado' });
      const x = admin('hr.savings_closing_lines').where({ tenant_id: TC, employee_code: C1 });
      expect(await rechazo(x.update({ bank_movement_id: M['c2'] }))).toMatchObject({ codigo: 'P0001' });
      await ligar(`cierre:${folio['C']}|${C2}`, M['c2'], TES_C);
      const b = await entregar.bandeja(TES_C);
      expect(b.liquidacionesSinConfirmar).toEqual([]);
      expect(b.liquidacionesConfirmadas.map((y) => y.clave).sort()).toEqual([`cierre:${folio['C']}|${C1}`, `cierre:${folio['C']}|${C2}`].sort());
    });

    it('otro tenant no ve las transferencias del cierre ni las puede ligar', async () => {
      tenant = TB;
      expect((await entregar.bandeja(TES)).liquidacionesConfirmadas.some((x) => x.tipo === 'cierre')).toBe(false);
      expect(await rechazo(ligar(`cierre:${folio['C']}|${C2}`, M['c2']))).toMatchObject({ status: 404, codigo: 'sin_cierre' });
      tenant = TC;
    });
  });
});
