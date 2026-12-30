/**
 * `[PDV.DIS]` DL — Prueba de INTEGRACIÓN de autorizar a distancia: pedir, a quién le toca, contestar con la firma del teléfono
 * y todo lo que NO debe pasar. Contra Postgres real, en una transacción que se revierte, y como `app_runtime`.
 *
 * Los teléfonos son llaves P-256 creadas aquí; las personas, las sucursales y la zona son inventadas por corrida. Quién
 * tiene el permiso se dice a mano (`PUEDEN`): el permiso y el alcance los prueba `pos-a-distancia.llaves.spec.ts`.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`).
 */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, type KeyObject } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { aBase32, claveDeLlave } from '@megadulces/contracts/pos/autorizacion-caja';
import {
  leerContenido, mensajeDeRespuesta, type DecisionADistancia, type DetalleSolicitud, type PedirADistancia, type RespuestaContestar,
} from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { textoParaHuella, PROTOCOLO_CAJA_VERSION, type EventoCaja, type EventoSinHuella, type TipoEventoCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { reporteADistancia } from './pos-a-distancia-reporte';
import { ingerirLoteCaja, registrarDispositivo } from './pos-libro';
import { actosDeExcepcion } from './pos-excepciones';
import { aQuienAvisar, anularSolicitud, contestarADistancia, interruptores, miSolicitud, pedirADistancia, prender, solicitudesPara } from './pos-a-distancia';
import { quitarTelefono, registrarTelefono } from './pos-autorizaciones';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const X = randomBytes(3).toString('hex').toUpperCase();
/** Dos sucursales inventadas de dos zonas: la vista de zonas sólo mira códigos de dos cifras. */
const SUC = '97', OTRA = '98';

function telefono() {
  const par = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const j = par.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const cruda = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]);
  return { privada: par.privateKey, publica: cruda.toString('base64'), key_code: claveDeLlave(createHash('sha256').update(cruda).digest()) };
}
type Persona = { tenantId: string; userId: string; username: string; tel: ReturnType<typeof telefono> };
const persona = (n: string): Persona => ({ tenantId: M, userId: randomUUID(), username: `IT${X}_${n}`, tel: telefono() });
const JEFA = persona('JEFA'), JEFE_OTRA = persona('JEFE_OTRA'), DIR = persona('DIR'), CAJERA = persona('CAJERA'), ENCARGADA = persona('ENCARGADA');
const PUEDEN = new Set([JEFA, JEFE_OTRA, DIR, ENCARGADA].map((p) => p.userId));
const puedeEn = () => async (u: string) => PUEDEN.has(u);

const DETALLE: DetalleSolicitud = { monto: 184.5, motivo: 'El cliente se arrepintió', folio: 'C1-000123', renglones: ['2 CJA PALETA FRESA $150.00', '1 PZA CHICLE $34.50'], de_espera: false };
const firmar = (llave: KeyObject, id: string, d: DecisionADistancia, contenido: string) =>
  aBase32(sign('sha256', Buffer.from(mensajeDeRespuesta(id, d, contenido)), { key: llave, dsaEncoding: 'ieee-p1363' }));

const suite = baseRealDisponible('autorizar a distancia no corre contra la base', '[PDV.DIS]').medir ? describe : describe.skip;

suite('[PDV.DIS] autorizar a distancia, como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;

  const pide = (o: Partial<PedirADistancia> = {}, quien = CAJERA) => pedirADistancia(trx, {
    ...quien, puedeEn, p: { id: randomUUID(), warehouse_code: SUC, device_id: null, acto: 'cancelar', detalle: DETALLE, ...o },
  });
  const pideBien = async (o: Partial<PedirADistancia> = {}, quien = CAJERA) => { const r = await pide(o, quien); if (!r.ok) throw new Error('no pidió: ' + r.motivo); return r; };
  const contenidoDe = async (id: string): Promise<string> => (await trx('commercial.pos_approval_requests').where({ id }).first('content')).content;
  const contesta = async (quien: Persona, id: string, decision: DecisionADistancia = 'autorizar', firma?: string): Promise<RespuestaContestar> => contestarADistancia(trx, {
    ...quien, puedeEn, id, b: { decision, key_code: quien.tel.key_code, firma: firma ?? firmar(quien.tel.privada, id, decision, await contenidoDe(id)) },
  });
  const motivo = async (r: Promise<{ ok: boolean; motivo?: string }>) => { const x = await r; return x.ok ? 'ok' : x.motivo; };
  /** Una solicitud pedida hace `hace` segundos: el reloj es el de la base, así que se atrasa la solicitud y no la hora. */
  const pedidaHace = async (hace: number, quien = CAJERA): Promise<string> => {
    const id = randomUUID();
    await trx.raw(
      `INSERT INTO commercial.pos_approval_requests (tenant_id, id, warehouse_code, act, content, asked_by, created_at, expires_at)
       SELECT ?, ?, ?, 'cancelar', ?, ?, clock_timestamp() - make_interval(secs => ?), clock_timestamp() - make_interval(secs => ?) + interval '300 seconds'`,
      [M, id, SUC, JSON.stringify({ v: 1, acto: 'cancelar', warehouse_code: SUC, caja: null, cajera: quien.username, cajera_nombre: null, renglones_de_mas: 0, ...DETALLE }), quien.userId, hace, hace]);
    return id;
  };
  const falla = async (fn: (sp: Knex.Transaction) => Promise<unknown>): Promise<string | null> => {
    try { await trx.transaction(async (sp) => { await fn(sp); }); } catch (e) { const x = e as { code?: string; getStatus?: () => number }; return x.code ?? String(x.getStatus?.() ?? e); }
    return null;
  };
  const enBandeja = async (q: Persona) => (await solicitudesPara(trx, { ...q, puedeEn })).pendientes.map((s) => s.id);

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const zona = async (code: string, name: string): Promise<string> =>
      (await trx.raw(`SELECT id FROM trade.zones WHERE tenant_id = ? AND code = ? AND kind = 'zona' AND deleted_at IS NULL`, [M, code])).rows[0]?.id
      ?? (await trx.raw(`INSERT INTO trade.zones (tenant_id, name, code, kind) VALUES (?, ?, ?, 'zona') RETURNING id`, [M, `IT${X} ${name}`, code])).rows[0].id;
    const lp = await zona('LP', 'La Piedad'), mor = await zona('MOR', 'Morelia');
    for (const [code, z] of [[SUC, 'LA PIEDAD'], [OTRA, 'MORELIA']]) await trx.raw(`INSERT INTO commercial.warehouses (tenant_id, code, name, purchase_zone) VALUES (?, ?, ?, ?)`, [M, code, `IT${X} ${code}`, z]);
    for (const c of ['jefe_zona', 'direccion']) await trx.raw(`INSERT INTO identity.positions (tenant_id, code, name) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, [M, c, `IT${X} ${c}`]);
    const rol = (await trx.raw(`SELECT role_name FROM identity.role_permissions WHERE tenant_id = ? ORDER BY role_name LIMIT 1`, [M])).rows[0].role_name;
    const alta = (q: Persona, puesto: string | null, zonaId: string | null) => trx.raw(
      `INSERT INTO identity.users (id, tenant_id, username, nombre, role_name, password_hash, position_code, zona_id) VALUES (?, ?, ?, ?, ?, 'x', ?, ?)`,
      [q.userId, M, q.username, 'Persona ' + q.username, rol, puesto, zonaId]);
    await alta(JEFA, 'jefe_zona', lp); await alta(JEFE_OTRA, 'jefe_zona', mor); await alta(DIR, 'direccion', null);
    // La encargada también tiene zona y permiso: no por eso le toca.
    await alta(CAJERA, null, lp); await alta(ENCARGADA, null, lp);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('nace apagada; prendida, si nadie registró su teléfono lo dice en vez de dejar esperando a la cajera', async () => {
    expect(await motivo(pide())).toBe('apagada');
    expect(await falla((sp) => prender(sp, { tenantId: M, suc: SUC, enabled: true, motivo: ' ', quien: JEFA.username }))).toBe('400');
    await prender(trx, { tenantId: M, suc: SUC, enabled: true, motivo: 'Prueba en esta sucursal', quien: JEFA.username });
    expect(await motivo(pide())).toBe('sin_quien');
    expect(await motivo(pide({ warehouse_code: OTRA }))).toBe('apagada'); // prender una no prende la otra
  });

  it('el retiro no se pide a distancia, ni por la app ni escribiéndolo en la base', async () => {
    for (const q of [JEFA, JEFE_OTRA, DIR, ENCARGADA]) await registrarTelefono(trx, q, q.tel.publica, 'iPhone');
    expect(await motivo(pide({ acto: 'retiro' }))).toBe('acto_presencial');
    expect(await falla((sp) => sp.raw(
      `INSERT INTO commercial.pos_approvals (tenant_id, id, warehouse_code, act, method, asked_by, ok, reason) VALUES (?, ?, 'IT', 'retiro', 'remote', ?, false, 'x')`, [M, randomUUID(), CAJERA.userId]))).toBe('23514');
  });

  it('el recorrido bueno: pide, le llega a la jefa de su zona, autoriza con su firma y queda en el libro de autorizaciones', async () => {
    const id = randomUUID();
    const s = await pideBien({ id });
    expect(s).toMatchObject({ id, estado: 'pendiente', a_quien: ['Persona ' + JEFA.username], contesto: null });
    expect(s.vence_en_s).toBeGreaterThan(290); expect(s.vence_en_s).toBeLessThanOrEqual(300);

    const b = await solicitudesPara(trx, { ...JEFA, puedeEn });
    const mia = b.pendientes.find((x) => x.id === id)!;
    // Sólo las de su zona que ya lo tienen prendido; a la encargada no le llega ninguna, aunque tenga la llave.
    expect(b.me_llegan_de).toEqual([SUC]);
    expect((await solicitudesPara(trx, { ...DIR, puedeEn })).me_llegan_de).toContain(SUC);
    for (const q of [JEFE_OTRA, ENCARGADA]) expect((await solicitudesPara(trx, { ...q, puedeEn })).me_llegan_de).not.toContain(SUC);
    expect(leerContenido(mia.contenido)).toEqual({ v: 1, acto: 'cancelar', warehouse_code: SUC, caja: null, cajera: CAJERA.username, cajera_nombre: 'Persona ' + CAJERA.username, ...DETALLE, renglones_de_mas: 0 });

    // Firma lo que recibió, no lo que hay en la base.
    expect(await contesta(JEFA, id, 'autorizar', firmar(JEFA.tel.privada, id, 'autorizar', mia.contenido))).toEqual({ ok: true, estado: 'autorizada' });
    expect(await miSolicitud(trx, { ...CAJERA, puedeEn, id })).toMatchObject({ estado: 'autorizada', contesto: { username: JEFA.username, nombre: 'Persona ' + JEFA.username }, vence_en_s: 0 });
    expect(await trx('commercial.pos_approvals').where({ id }).first('ok', 'method', 'act', 'warehouse_code', 'asked_by', 'approved_by'))
      .toEqual({ ok: true, method: 'remote', act: 'cancelar', warehouse_code: SUC, asked_by: CAJERA.userId, approved_by: JEFA.userId });
    expect((await solicitudesPara(trx, { ...JEFA, puedeEn })).cerradas_hoy[0]).toMatchObject({ id, estado: 'autorizada' });
  });

  it('repetir no duplica: pedir otra vez con el mismo id y tocar dos veces «Autorizar» cuentan una', async () => {
    const id = randomUUID();
    await pideBien({ id }); await pideBien({ id });
    expect(await contesta(JEFA, id)).toEqual({ ok: true, estado: 'autorizada' });
    expect(await contesta(JEFA, id)).toEqual({ ok: true, estado: 'autorizada' });
    expect((await trx.raw(`SELECT count(*)::int AS n FROM commercial.pos_approvals WHERE id = ?`, [id])).rows[0].n).toBe(1);
    expect(await falla(() => pide({ id }, ENCARGADA))).toBe('400'); // el id de otra persona no se reusa
  });

  it('rechazar no autoriza nada, y lo rechazado no se puede autorizar después', async () => {
    const { id } = await pideBien();
    expect(await contesta(JEFA, id, 'rechazar')).toEqual({ ok: true, estado: 'rechazada' });
    expect(await contesta(JEFA, id)).toMatchObject({ ok: false, motivo: 'ya_contestada', estado: 'rechazada' });
    expect((await trx.raw(`SELECT count(*)::int AS n FROM commercial.pos_approvals WHERE id = ?`, [id])).rows[0].n).toBe(0);
  });

  it('a Dirección le llega al minuto, no antes; y desde el principio si no hay jefa de zona con teléfono', async () => {
    const reciente = await pedidaHace(50), vieja = await pedidaHace(61);
    expect(await enBandeja(DIR)).toEqual([vieja]);
    expect(await enBandeja(JEFA)).toEqual(expect.arrayContaining([reciente, vieja]));
    expect(await motivo(contesta(DIR, reciente))).toBe('no_te_toca');
    expect(await contesta(DIR, vieja)).toEqual({ ok: true, estado: 'autorizada' });
    expect(await contesta(JEFA, vieja)).toMatchObject({ ok: false, motivo: 'ya_contestada', contesto: { username: DIR.username } });

    await quitarTelefono(trx, JEFA);
    expect(await enBandeja(DIR)).toContain(reciente);
    JEFA.tel = telefono();
    await registrarTelefono(trx, JEFA, JEFA.tel.publica, 'iPhone');
    expect(await enBandeja(DIR)).not.toContain(reciente); // el control
  });

  it('NEGATIVA: otra zona, la encargada, sin permiso, otro teléfono u otra firma no autorizan', async () => {
    const id = await pedidaHace(70), c = await contenidoDe(id);
    expect(await enBandeja(JEFE_OTRA)).not.toContain(id);
    expect(await motivo(contesta(JEFE_OTRA, id))).toBe('no_te_toca');
    expect(await motivo(contesta(ENCARGADA, id))).toBe('no_te_toca');
    PUEDEN.delete(JEFA.userId);
    expect(await motivo(contesta(JEFA, id))).toBe('no_te_toca');
    PUEDEN.add(JEFA.userId);
    expect(await motivo(contesta({ ...JEFA, tel: DIR.tel }, id))).toBe('sin_telefono');
    expect(await motivo(contesta(JEFA, id, 'autorizar', firmar(DIR.tel.privada, id, 'autorizar', c)))).toBe('firma_mala');
    // El monto cambiado, la firma de un rechazo o la de otra solicitud no sirven para autorizar ésta.
    expect(await motivo(contesta(JEFA, id, 'autorizar', firmar(JEFA.tel.privada, id, 'autorizar', c.replace('184.5', '18.45'))))).toBe('firma_mala');
    expect(await motivo(contesta(JEFA, id, 'autorizar', firmar(JEFA.tel.privada, id, 'rechazar', c)))).toBe('firma_mala');
    expect(await motivo(contesta(JEFA, id, 'autorizar', firmar(JEFA.tel.privada, randomUUID(), 'autorizar', c)))).toBe('firma_mala');
    expect(await contesta(JEFA, id)).toEqual({ ok: true, estado: 'autorizada' }); // el control
  });

  it('NEGATIVA: nadie contesta lo que pidió, ni aunque sea la jefa de la zona', async () => {
    const id = await pedidaHace(70, JEFA);
    expect(await enBandeja(JEFA)).not.toContain(id);
    expect(await motivo(contesta(JEFA, id))).toBe('misma_persona');
    expect(await falla((sp) => sp.raw(
      `INSERT INTO commercial.pos_approval_answers (tenant_id, request_id, outcome, answered_by, asked_by, expires_at, credential_id, signature)
       SELECT r.tenant_id, r.id, 'approved', r.asked_by, r.asked_by, r.expires_at, c.id, 'x' FROM commercial.pos_approval_requests r
         JOIN commercial.pos_approver_credentials c ON c.user_id = r.asked_by AND c.revoked_at IS NULL WHERE r.id = ?`, [id]))).toBe('23514');
  });

  it('a los cinco minutos vence y ya no se autoriza, ni escribiéndolo en la base', async () => {
    const id = await pedidaHace(301);
    expect(await miSolicitud(trx, { ...CAJERA, puedeEn, id })).toMatchObject({ estado: 'vencida', vence_en_s: 0 });
    expect(await enBandeja(JEFA)).not.toContain(id);
    expect(await motivo(contesta(JEFA, id))).toBe('vencida');
    expect(await falla((sp) => sp.raw(
      `INSERT INTO commercial.pos_approval_answers (tenant_id, request_id, outcome, answered_by, asked_by, expires_at, credential_id, signature)
       SELECT r.tenant_id, r.id, 'approved', ?, r.asked_by, r.expires_at, c.id, 'x' FROM commercial.pos_approval_requests r
         JOIN commercial.pos_approver_credentials c ON c.user_id = ? AND c.revoked_at IS NULL WHERE r.id = ?`, [JEFA.userId, JEFA.userId, id]))).toBe('23514');
  });

  it('anular la cierra; si ya la habían contestado gana la respuesta; pedir otra anula la anterior', async () => {
    const a = await pideBien();
    expect(await anularSolicitud(trx, { ...CAJERA, puedeEn, id: a.id })).toMatchObject({ estado: 'anulada' });
    expect(await contesta(JEFA, a.id)).toMatchObject({ ok: false, motivo: 'ya_contestada', estado: 'anulada' });

    const b = await pideBien();
    await contesta(JEFA, b.id);
    expect(await anularSolicitud(trx, { ...CAJERA, puedeEn, id: b.id })).toMatchObject({ estado: 'autorizada' });

    const c = await pideBien(), d = await pideBien();
    expect(await miSolicitud(trx, { ...CAJERA, puedeEn, id: c.id })).toMatchObject({ estado: 'anulada' });
    expect(await miSolicitud(trx, { ...CAJERA, puedeEn, id: d.id })).toMatchObject({ estado: 'pendiente' });
    expect(await miSolicitud(trx, { ...ENCARGADA, puedeEn, id: d.id })).toBeNull(); // la de otra persona no se ve
    expect(await anularSolicitud(trx, { ...ENCARGADA, puedeEn, id: d.id })).toBeNull();
  });

  it('avisa a quien le toca en ese momento, y a nadie si ya no espera', async () => {
    const s = await pideBien(), a = await aQuienAvisar(trx, M, s.id, puedeEn);
    expect(a).toMatchObject({ warehouse_code: SUC, acto: 'cancelar', ids: [JEFA.userId] });
    const vieja = await aQuienAvisar(trx, M, await pedidaHace(61), puedeEn);
    expect(vieja!.ids).toEqual(expect.arrayContaining([JEFA.userId, DIR.userId])); expect(vieja!.edad_s).toBeGreaterThanOrEqual(61);
    await contesta(JEFA, s.id, 'rechazar');
    expect(await aQuienAvisar(trx, M, s.id, puedeEn)).toBeNull();
  });

  it('Prevención ve cada solicitud contra el libro de la caja, en los dos sentidos', async () => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
    const ok = async (monto: number) => { const s = await pideBien({ detalle: { ...DETALLE, monto } }); expect((await contesta(JEFA, s.id)).ok).toBe(true); return s.id; };
    const igual = await ok(184.5), otroImporte = await ok(50), sinActo = await ok(20), repetida = await ok(10), otroActo = await ok(30);
    const no = (await pideBien()).id; await contesta(JEFA, no, 'rechazar');
    const nadie = randomUUID();
    const cancela = (id: string, total: number, folio: string) => ({ kind: 'ticket_cancelado' as TipoEventoCaja, payload: { practica: true, moneda: 'MXN', folio, motivo: 'Se fue', total_con_impuestos: total, renglones: [], autorizacion: 'a_distancia', autorizacion_id: id } });
    const actos = [
      cancela(igual, 184.5, 'F-1'), cancela(otroImporte, 500, 'F-2'), cancela(repetida, 10, 'F-3'), cancela(repetida, 10, 'F-4'), cancela(no, 184.5, 'F-5'), cancela(nadie, 77, 'F-6'),
      { kind: 'ticket_devuelto' as TipoEventoCaja, payload: { ...cancela(otroActo, 30, 'F-7').payload } },
    ];
    const deviceId = randomUUID(), eventos: EventoCaja[] = [];
    await registrarDispositivo(trx, { tenantId: M, deviceId, warehouseCode: SUC, label: 'Caja IT', registradoPor: 'IT' });
    for (const [i, x] of actos.entries()) {
      const e: EventoSinHuella = { v: PROTOCOLO_CAJA_VERSION, event_id: randomUUID(), device_id: deviceId, seq: i + 1, kind: x.kind, occurred_at: new Date().toISOString(), warehouse_code: SUC, actor: CAJERA.username, authorized_by: JEFA.username, payload: x.payload, prev_hash: eventos[i - 1]?.hash ?? null };
      eventos.push({ ...e, hash: createHash('sha256').update(textoParaHuella(e)).digest('hex') });
    }
    expect((await ingerirLoteCaja(trx, { tenantId: M, deviceId, eventos, subidoPor: 'IT' })).resultados.map((r) => r.estado)).toEqual(actos.map(() => 'nuevo'));

    const f = { desde: hoy, hasta: hoy, warehouse_codes: [SUC] }, r = await reporteADistancia(trx, M, f);
    const de = (id: string) => r.solicitudes.find((s) => s.id === id)!;
    expect(de(igual)).toMatchObject({ estado: 'autorizada', acto: 'cancelar', monto: 184.5, folio: 'C1-000123', contesto: { username: JEFA.username }, en_el_libro: { que: 'igual', importe: 184.5 } });
    expect(de(igual).tardo_s).toBeGreaterThanOrEqual(0);
    expect([otroImporte, sinActo, repetida, otroActo].map((id) => de(id).en_el_libro!.que)).toEqual(['otro_importe', 'sin_acto', 'repetida', 'otro_acto']);
    expect(de(no)).toMatchObject({ estado: 'rechazada', en_el_libro: null });
    // Lo rechazado y lo que nadie pidió, pero la caja hizo diciendo «a distancia».
    expect(r.sin_solicitud.map((s) => [s.folio, s.importe]).sort()).toEqual([['F-5', 184.5], ['F-6', 77]]);
    expect(r.telefonos.map((t) => t.username)).toContain(JEFA.username);
    // Fuera de su sucursal o de su día no ve nada.
    expect((await reporteADistancia(trx, M, { ...f, warehouse_codes: [OTRA] })).solicitudes).toEqual([]);
    expect(Date.parse(r.data_as_of ?? '')).toBeGreaterThan(0);
    expect((await reporteADistancia(trx, M, { ...f, warehouse_codes: ['NOEXISTE'] })).data_as_of).toBeNull();
    expect((await reporteADistancia(trx, M, { ...f, warehouse_codes: [] })).telefonos).toEqual([]);
    expect((await reporteADistancia(trx, M, { ...f, desde: '2026-01-01', hasta: '2026-01-02' })).sin_solicitud).toEqual([]);

    // Y en las excepciones por cajera: comprobada sólo la que la central autorizó.
    const exc = (await actosDeExcepcion(trx, M, f, 100)).excepciones, x = (folio: string) => exc.find((y) => y.folio === folio);
    expect(x('F-1')).toMatchObject({ a_distancia: true, autorizacion_comprobada: 'central', autorizo: 'Persona ' + JEFA.username });
    for (const folio of ['F-5', 'F-6']) expect(x(folio)).toMatchObject({ a_distancia: true, autorizacion_comprobada: 'nadie', autorizo: null });
  });

  it('cuenta cuántas ha pedido hoy esa cajera, y el interruptor dice a quién le llegarían', async () => {
    const antes = await pideBien(), otra = await pideBien();
    const filas = await solicitudesPara(trx, { ...JEFA, puedeEn });
    const n = (id: string) => [...filas.pendientes, ...filas.cerradas_hoy].find((s) => s.id === id)!.pedidas_hoy;
    expect(n(otra.id) - n(antes.id)).toBe(1);
    const [s97, s98] = await interruptores(trx, M, [SUC, OTRA], puedeEn);
    expect(s97).toMatchObject({ enabled: true, por: JEFA.username, zona: ['Persona ' + JEFA.username] });
    expect(s97.direccion).toContain('Persona ' + DIR.username);
    expect(s98).toMatchObject({ enabled: false, por: null, zona: ['Persona ' + JEFE_OTRA.username] });
    await prender(trx, { tenantId: M, suc: SUC, enabled: false, motivo: 'Se apaga la prueba', quien: JEFA.username });
    expect(await motivo(pide())).toBe('apagada');
  });

  it('NEGATIVA: la app no edita ni borra nada de esto, y otro tenant no lo ve', async () => {
    for (const t of ['pos_approval_requests', 'pos_approval_answers', 'pos_remote_switch']) {
      expect(await falla((sp) => sp.raw(`DELETE FROM commercial.${t}`))).toBe('42501');
      expect(await falla((sp) => sp.raw(`UPDATE commercial.${t} SET created_at = now()`))).toBe('42501');
      const n = async () => (await trx.raw(`SELECT count(*)::int AS n FROM commercial.${t}`)).rows[0].n;
      expect(await n()).toBeGreaterThan(0); // el control
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [randomUUID()]);
      expect(await n()).toBe(0);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    }
  });
});
