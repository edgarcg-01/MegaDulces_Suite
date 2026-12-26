/**
 * `[PDV.QR]` DH — Prueba de INTEGRACIÓN de autorizar en la caja con el teléfono y con el PIN de respaldo. Contra Postgres
 * real, en una transacción que se revierte, y como `app_runtime`: lo que la app de verdad puede hacer.
 *
 * El teléfono es una llave P-256 creada aquí; las personas son inventadas por corrida. Quién puede autorizar se dice a
 * mano (`PUEDEN`): el permiso y el alcance los prueba `pos-autorizaciones.llaves.spec.ts`.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { claveDeLlave, codigoFirmado, mensajeDeCodigo, type RespuestaAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { autorizar, fijarPin, llavesDeSucursal, miAutorizacion, quitarTelefono, registrarTelefono } from './pos-autorizaciones';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const X = randomBytes(3).toString('hex').toUpperCase();
const persona = (n: string) => ({ tenantId: M, userId: randomUUID(), username: `IT${X}_${n}` });
const ANA = persona('ANA'), BETO = persona('BETO'), CAJERA = persona('CAJERA'), CAJERA2 = persona('CAJERA2'), SIN = persona('SIN');
const PUEDEN = new Set([ANA.userId, BETO.userId]);
const AHORA = Date.UTC(2027, 2, 1, 18, 0, 0);

function telefono() {
  const par = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const j = par.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const cruda = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]);
  return { privada: par.privateKey, publica: cruda.toString('base64'), key_code: claveDeLlave(createHash('sha256').update(cruda).digest()) };
}
const codigo = (t: { privada: KeyObject; key_code: string }, ms = AHORA) => {
  const m = mensajeDeCodigo(t.key_code, ms, randomBytes(4));
  return codigoFirmado(m, sign('sha256', Buffer.from(m), { key: t.privada, dsaEncoding: 'ieee-p1363' }));
};
const TEL_ANA = telefono(), TEL_ANA_2 = telefono(), TEL_SIN = telefono();

const suite = baseRealDisponible('autorizar en la caja no corre contra la base', '[PDV.QR]').medir ? describe : describe.skip;

suite('[PDV.QR] autorizar en la caja, como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  const pide = (con: { codigo?: string; pin?: string }, quien = CAJERA, id = randomUUID()): Promise<RespuestaAutorizacion> => autorizar(trx, {
    ...quien, ahoraMs: AHORA, puede: async (u) => PUEDEN.has(u),
    p: { id, warehouse_code: 'IT', device_id: null, acto: 'quitar', ...con },
  });
  const motivo = async (p: Promise<RespuestaAutorizacion>) => { const r = await p; return r.ok ? 'ok' : r.motivo; };
  const falla = async (fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<{ status?: number; code?: string } | null> => {
    try { await trx.transaction(async (sp) => { await fn(sp); }); } catch (e) {
      const x = e as { getStatus?: () => number; code?: string };
      return { status: x.getStatus?.(), code: x.code };
    }
    return null;
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const rol = (await trx.raw(`SELECT role_name FROM identity.role_permissions WHERE tenant_id = ? ORDER BY role_name LIMIT 1`, [M])).rows[0].role_name;
    for (const q of [ANA, BETO, CAJERA, CAJERA2, SIN]) {
      await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, nombre, role_name, password_hash) VALUES (?, ?, ?, ?, ?, 'x')`, [q.userId, M, q.username, 'Persona ' + q.username, rol]);
    }
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('mientras nadie se registra, el PIN contesta «sin configurar» y el código, «desconocido»', async () => {
    expect(await motivo(pide({ pin: '482915' }))).toBe('sin_configurar');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA) }))).toBe('desconocido');
  });

  it('el teléfono registrado autoriza una sola vez; repetir el envío contesta lo mismo sin gastar otro', async () => {
    await registrarTelefono(trx, ANA, TEL_ANA.publica, 'iPhone');
    const id = randomUUID(), c = codigo(TEL_ANA);
    const esperado = { ok: true, id, metodo: 'qr', username: ANA.username, nombre: 'Persona ' + ANA.username };
    expect(await pide({ codigo: c }, CAJERA, id)).toEqual(esperado);
    expect(await pide({ codigo: c }, CAJERA, id)).toEqual(esperado);
    expect(await motivo(pide({ codigo: c }))).toBe('repetido');
    expect(await motivo(pide({ codigo: c }, CAJERA2))).toBe('repetido'); // ni en otra caja
    expect(await motivo(pide({ codigo: codigo(TEL_ANA) }))).toBe('ok'); // el control: el siguiente código sí
  });

  it('[PDV.SIM] la base acepta la apertura y el corte; un acto que no existe, no', async () => {
    const inserta = (act: string) => falla((sp) => sp.raw(
      `INSERT INTO commercial.pos_approvals (tenant_id, id, warehouse_code, act, method, asked_by, ok, reason) VALUES (?, ?, 'IT', ?, 'pin', ?, false, 'pin_malo')`, [M, randomUUID(), act, CAJERA.userId]));
    expect(await inserta('apertura')).toBeNull();
    expect(await inserta('corte')).toBeNull();
    expect((await inserta('regalar'))?.code).toBe('23514');
  });

  it('NEGATIVA: vencido, adelantado, alterado, sin permiso o de la misma persona no autoriza', async () => {
    await registrarTelefono(trx, SIN, TEL_SIN.publica, 'iPhone');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA, AHORA - 61_000) }))).toBe('vencido');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA, AHORA + 31_000) }))).toBe('adelantado');
    expect(await motivo(pide({ codigo: codigo({ privada: TEL_SIN.privada, key_code: TEL_ANA.key_code }) }))).toBe('firma_mala');
    expect(await motivo(pide({ codigo: codigo(TEL_SIN) }))).toBe('sin_permiso');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA) }, ANA))).toBe('misma_persona');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA).slice(0, 90) }))).toBe('mal_leido');
  });

  it('registrar otro teléfono deja sin servir el anterior; quitarlo, también', async () => {
    await registrarTelefono(trx, ANA, TEL_ANA_2.publica, 'Teléfono Android');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA) }))).toBe('desconocido');
    expect(await motivo(pide({ codigo: codigo(TEL_ANA_2) }))).toBe('ok');
    expect((await miAutorizacion(trx, ANA)).telefono).toMatchObject({ key_code: TEL_ANA_2.key_code, label: 'Teléfono Android' });
    const l = await llavesDeSucursal(trx, M, async (u) => PUEDEN.has(u));
    expect(l.llaves.filter((x) => x.username.startsWith('IT' + X)).map((x) => [x.username, x.key_code])).toEqual([[ANA.username, TEL_ANA_2.key_code]]);
    expect(await falla((sp) => registrarTelefono(sp, BETO, TEL_ANA.publica, 'robado'))).toMatchObject({ status: 400 });
    await quitarTelefono(trx, ANA);
    expect(await motivo(pide({ codigo: codigo(TEL_ANA_2) }))).toBe('desconocido');
    expect((await miAutorizacion(trx, ANA)).telefono).toBeNull();
  });

  it('el PIN de respaldo dice quién fue; el fácil, el corto y el de otra persona no se aceptan', async () => {
    await fijarPin(trx, ANA, '482915');
    expect(await pide({ pin: '482915' })).toMatchObject({ ok: true, metodo: 'pin', username: ANA.username });
    expect(await motivo(pide({ pin: '482915' }, ANA))).toBe('misma_persona');
    for (const malo of ['123456', '4829', '482915']) expect(await falla((sp) => fijarPin(sp, BETO, malo))).toMatchObject({ status: 400 });
    await fijarPin(trx, ANA, '930517');
    expect(await motivo(pide({ pin: '482915' }))).toBe('pin_malo');
  });

  it('cinco PIN equivocados bloquean a esa caja, también con el bueno; a la otra y al QR no', async () => {
    for (let i = 0; i < 5; i++) await pide({ pin: '000001' }, CAJERA2);
    expect(await motivo(pide({ pin: '930517' }, CAJERA2))).toBe('pin_bloqueado');
    expect(await motivo(pide({ pin: '930517' }, CAJERA))).toBe('ok');
    const t = telefono();
    await registrarTelefono(trx, BETO, t.publica, 'iPhone');
    expect(await motivo(pide({ codigo: codigo(t) }, CAJERA2))).toBe('ok');
  });

  it('NEGATIVA: la app no puede borrar ni cambiar lo asentado, y otro tenant no lo ve', async () => {
    expect(await falla((sp) => sp.raw(`DELETE FROM commercial.pos_approvals WHERE asked_by = ?`, [CAJERA.userId]))).toMatchObject({ code: '42501' });
    expect(await falla((sp) => sp.raw(`UPDATE commercial.pos_approvals SET ok = true WHERE asked_by = ?`, [CAJERA.userId]))).toMatchObject({ code: '42501' });
    expect(await falla((sp) => sp.raw(`UPDATE commercial.pos_approver_credentials SET pin_hash = 'x' WHERE user_id = ?`, [ANA.userId]))).toMatchObject({ code: '42501' });
    const n = async (sp: Knex.Transaction) => (await sp.raw(`SELECT count(*)::int AS n FROM commercial.pos_approvals WHERE asked_by = ?`, [CAJERA.userId])).rows[0].n;
    expect(await n(trx)).toBeGreaterThan(0); // el control
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
    expect(await n(trx)).toBe(0);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
  });
});
