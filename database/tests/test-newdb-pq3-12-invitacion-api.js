#!/usr/bin/env node
/**
 * [PQ.3.12] La invitación de Citas por correo · C2 — la API contra Postgres real: el repositorio y los servicios REALES
 * (ts-node) escribiendo como `app_runtime` con el tenant puesto y el payload de la pantalla (regla 13). El correo es un
 * doble que guarda lo que se le pidió mandar (y puede estar apagado, rechazar como Google o no contestar).
 *
 * ── QUÉ AFIRMA (anexo C §9.5 y §10.26; DC61–DC64) ────────────────────────────────────────────────────────────────
 *  1. El correo de quien va por el proveedor se guarda en minúsculas; el de Mega Dulces no se captura (400) ni se
 *     publica; la lista dice quién tiene correo.
 *  2. Con el correo APAGADO: la reunión se guarda igual y la invitación queda «apagado» (a quién se le iba a mandar y a
 *     quién no le llegaría); nada se manda.
 *  3. Google sin contraseña de aplicación: «failed», el porqué en palabras para la persona y el crudo en la base.
 *  4. Con el correo funcionando: la invitación (REQUEST) a la gente con correo y a quien organiza, con el `.ics` (UID,
 *     SEQUENCE, organizador); cambiar sube la secuencia; quitar a alguien que ya la tenía le manda la cancelación; por
 *     confirmar va tentativa y confirmar la confirma; cancelar manda CANCEL y ya no se puede mandar otra vez.
 *  5. El correo que no contesta: «timeout», sin colgar la respuesta. Sin correo de quien organiza: el buzón de la Suite.
 *  6. «Agregar a mi calendario»: PUBLISH, sin correos, con la secuencia vigente.
 *  7. La base como última palabra (CHECK del correo interno, del porqué, del método), el registro sólo crece (sin
 *     UPDATE ni DELETE para app_runtime) y RLS con otro tenant. `design:paramtypes` de los servicios.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas (migraciones 20261125203927 y
 * 20261202160634 sin aplicar) sale con 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-12-invitacion-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SC;
let SI;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SC = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.service.ts'));
  SI = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.invitacion.service.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';
const GOOGLE = 'Invalid login: 534-5.7.9 Application-specific password required. For more information, go to https://support.google.com/mail/?p=InvalidSecondFactor';

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle).slice(0, 600)}` : ''}`); }
};

/** El doble del correo: `modo` = 'apagado' | 'google' | 'bien' | 'mudo'. Guarda lo que se le pidió mandar. */
function correoDoble() {
  const c = {
    modo: 'apagado', mandados: [], remitenteDe: 'suite@prueba.mx',
    isConfigured: () => c.modo !== 'apagado',
    remitente: () => c.remitenteDe,
    send: async (msg) => {
      c.mandados.push(msg);
      if (c.modo === 'google') return { ok: false, error: GOOGLE };
      if (c.modo === 'mudo') return new Promise(() => { /* no contesta */ });
      return { ok: true };
    },
  };
  return c;
}

correr(async () => {
  console.log('\n[PQ.3.12] La invitación de Citas por correo · la API — Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_invitations') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan supplier_meetings / supplier_meeting_invitations (migración 20261202160634 sin aplicar)'); return; }

  const tipos = (c) => (Reflect.getMetadata('design:paramtypes', c) || []).map((t) => t && t.name);
  check('design:paramtypes de la invitación = [TenantKnexService, TenantContextService, Object (el correo)]',
    JSON.stringify(tipos(SI.SupplierMeetingInvitationsService)) === JSON.stringify(['TenantKnexService', 'TenantContextService', 'Object']), tipos(SI.SupplierMeetingInvitationsService));
  check('design:paramtypes de Citas = [TenantKnexService, TenantContextService, SupplierMeetingInvitationsService]',
    JSON.stringify(tipos(SC.SupplierMeetingsService)) === JSON.stringify(['TenantKnexService', 'TenantContextService', 'SupplierMeetingInvitationsService']), tipos(SC.SupplierMeetingsService));

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const DIA = sumar(hoy, 3);

    // ── Lo que hay antes (como dueño) ─────────────────────────────────────────────────────────────────────────────
    await trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name: 'pq312_agenda', permissions: { COMPRAS_CITAS_AGENDAR: true } });
    const persona = async (username, nombre, email) => {
      const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username, nombre, role_name: 'pq312_agenda', activo: true, email, password_hash: '!sin-acceso-prueba' }).returning('id');
      return u.id ?? u;
    };
    const ANA = await persona('pq312_ana', 'Prueba Ana Compras', 'ana.prueba@megadulces.test');
    const BETO = await persona('pq312_beto', 'Prueba Beto Sin Correo', null);
    await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ312A', name: 'PRUEBA INVITACION DULCERIA' });

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq312_ana' };
    const beto = { userId: BETO, username: 'pq312_beto' };
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const correo = correoDoble();
    const inv = new SI.SupplierMeetingInvitationsService(run, ctx, correo);
    const citas = new SC.SupplierMeetingsService(run, ctx, inv);
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : (e.code || 'crudo')} ${e.message}`;
      }
    };
    const registro = async (id) => (await trx.raw(`SELECT reason, method, sequence, status, recipients, missing, error FROM commercial.supplier_meeting_invitations
      WHERE meeting_id = ? ORDER BY orden`, [id])).rows;
    const nombres = (xs) => xs.map((x) => x.nombre).sort();
    const ics = (m) => (m.calendario?.ics ?? '').replace(/\r\n /g, '');

    // El payload de la pantalla (Agendar): Ana y Beto por Mega Dulces; Luis por el proveedor, con su correo.
    const dto = (o = {}) => ({
      supplier_code: 'PQ312A', kind: 'executive', date: DIA, start_time: '10:00', end_time: '11:00', mode: 'in_person',
      location: 'Oficinas', topics: ['Precios de enero'],
      participants: [
        { side: 'internal', user_id: ANA, area: 'compras' },
        { side: 'internal', user_id: BETO, area: 'compras' },
        { side: 'supplier', name: 'Luis Ejecutivo', job_title: 'Gerente', email: '  LUIS.Prueba@Proveedor.test ' },
      ],
      ...o,
    });

    // 1. El correo de los participantes.
    const r0 = await rechazo(() => citas.agendar(ana, dto({ participants: [{ side: 'internal', user_id: ANA, area: 'compras', email: 'otra@md.mx' }] })));
    check('el correo de Mega Dulces no se captura en la reunión → 400', r0.startsWith('400 El correo de una persona de Mega Dulces es el de su usuario'), r0);
    const r0b = await rechazo(() => citas.agendar(ana, dto({ participants: [{ side: 'internal', user_id: ANA, area: 'compras' }, { side: 'supplier', name: 'Luis', email: 'luis@proveedor' }] })));
    check('un correo del proveedor sin forma de correo → 400 con su nombre', r0b.startsWith('400 El correo de Luis no tiene la forma'), r0b);

    // 2. Con el correo APAGADO: la reunión se guarda, la invitación queda «apagado».
    const A = await citas.agendar(ana, dto());
    check('agendar con el correo apagado: la reunión se guarda y la invitación dice «apagado»', A.id && A.invitacion?.estado === 'off' && /apagado/.test(A.invitacion.por_que), A.invitacion);
    check('a quién se le iba a mandar: Ana (organiza) y Luis; a quién no le llegaría: Beto (sin correo)',
      JSON.stringify(nombres(A.invitacion.a)) === JSON.stringify(['Luis Ejecutivo', 'Prueba Ana Compras']) && JSON.stringify(nombres(A.invitacion.faltan)) === JSON.stringify(['Prueba Beto Sin Correo']), A.invitacion);
    check('apagado: nada se mandó', correo.mandados.length === 0, correo.mandados.length);
    let R = await registro(A.id);
    check('el registro: agendada, REQUEST, secuencia 0, apagado, con los correos', R.length === 1 && R[0].reason === 'agendada' && R[0].method === 'REQUEST' && R[0].sequence === 0
      && R[0].status === 'off' && R[0].recipients.some((d) => d.correo === 'luis.prueba@proveedor.test'), R);
    const p = (await trx.raw(`SELECT side, email FROM commercial.supplier_meeting_participants WHERE meeting_id = ? ORDER BY side`, [A.id])).rows;
    check('el correo del proveedor se guardó en minúsculas y sin espacios; los de Mega Dulces, nulos', p.filter((x) => x.side === 'supplier')[0]?.email === 'luis.prueba@proveedor.test' && p.filter((x) => x.side === 'internal').every((x) => x.email === null), p);
    const D1 = await citas.detalle(A.id);
    const part = (n) => D1.reunion.participants.find((x) => x.nombre === n);
    check('la lista: del proveedor se ve su correo; de Mega Dulces sólo si tiene', part('Luis Ejecutivo')?.email === 'luis.prueba@proveedor.test' && part('Prueba Ana Compras')?.email === null
      && part('Prueba Ana Compras')?.con_correo === true && part('Prueba Beto Sin Correo')?.con_correo === false, D1.reunion.participants);
    check('el detalle: la última invitación (apagado), quién no tiene correo y que se puede mandar', D1.invitacion.ultima?.estado === 'off' && nombres(D1.invitacion.sin_correo).join() === 'Prueba Beto Sin Correo'
      && D1.invitacion.se_puede_mandar === true, D1.invitacion);

    // 3. Google sin contraseña de aplicación.
    correo.modo = 'google';
    const G = await citas.reenviar(ana, A.id);
    check('mandarla otra vez con Google sin contraseña: «failed» y el porqué en palabras', G.estado === 'failed' && G.motivo === 'reenvio'
      && G.por_que === 'el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)', G);
    R = await registro(A.id);
    check('en la base queda el error crudo de Google; la secuencia de «otra vez» es la vigente (0)', R[1].error === GOOGLE && R[1].sequence === 0 && R[1].reason === 'reenvio', R[1]);
    check('se intentó: a Ana y a Luis, con el .ics', correo.mandados.length === 1 && correo.mandados[0].to.sort().join() === 'ana.prueba@megadulces.test,luis.prueba@proveedor.test', correo.mandados[0]?.to);

    // 4. Con el correo funcionando.
    correo.modo = 'bien';
    correo.mandados = [];
    const E1 = await citas.editar(ana, A.id, dto({ start_time: '12:00', end_time: '13:00' }));
    const m1 = correo.mandados[0];
    check('cambiar la hora: «Cambió», REQUEST con SEQUENCE 1, el mismo UID y Ana de organizadora', E1.invitacion?.estado === 'sent' && E1.invitacion.motivo === 'reprogramada'
      && m1?.subject.startsWith('Cambió: ') && m1.calendario.metodo === 'REQUEST' && ics(m1).includes('SEQUENCE:1') && ics(m1).includes(`UID:cita-${A.id}@megadulcessuite.com`)
      && ics(m1).includes('ORGANIZER;CN="Prueba Ana Compras":mailto:ana.prueba@megadulces.test'), { inv: E1.invitacion, subject: m1?.subject });
    check('la nueva hora va en el .ics (12:00 de México = 18:00 UTC)', ics(m1).includes(`DTSTART:${DIA.replace(/-/g, '')}T180000Z`), ics(m1).match(/DTSTART:\S+/)?.[0]);
    check('nadie la tenía antes (apagado y Google la rechazó): no hay a quién mandar cancelación', correo.mandados.length === 1, correo.mandados.length);
    // Ya salió la versión 1 a Luis: si se le quita, se le manda la cancelación.
    correo.mandados = [];
    const sinLuis = dto({ start_time: '12:00', end_time: '13:00', participants: dto().participants.slice(0, 2) });
    const E2 = await citas.editar(ana, A.id, sinLuis);
    const [m2, m3] = correo.mandados;
    check('quitar a Luis: la invitación (SEQUENCE 2) sólo a Ana…', E2.invitacion?.estado === 'sent' && m2?.to.join() === 'ana.prueba@megadulces.test' && ics(m2).includes('SEQUENCE:2'), m2?.to);
    check('…y a Luis, que la tenía, la cancelación (CANCEL, SEQUENCE 2, STATUS:CANCELLED)', m3?.to.join() === 'luis.prueba@proveedor.test' && m3.calendario.metodo === 'CANCEL'
      && ics(m3).includes('SEQUENCE:2') && ics(m3).includes('STATUS:CANCELLED') && m3.subject.startsWith('Cancelada: '), m3 && { to: m3.to, metodo: m3.calendario.metodo });
    R = await registro(A.id);
    check('el registro: agendada 0 · reenvío 0 · reprogramada 1 · reprogramada 2 · quitado 2', R.map((x) => `${x.reason} ${x.sequence}`).join(' · ') === 'agendada 0 · reenvio 0 · reprogramada 1 · reprogramada 2 · quitado 2', R.map((x) => `${x.reason} ${x.sequence}`));
    const D2 = await citas.detalle(A.id);
    check('el detalle cuenta la invitación, no el aviso a quien se quitó', D2.invitacion.ultima?.motivo === 'reprogramada' && D2.invitacion.ultima.estado === 'sent'
      && D2.invitacion.ultima.por === 'Prueba Ana Compras', D2.invitacion.ultima);

    // Por confirmar → tentativa; confirmar → confirmada.
    correo.mandados = [];
    const T = await citas.agendar(beto, dto({ status: 'to_confirm', start_time: '16:00', end_time: '17:00' }));
    check('por confirmar: la invitación va tentativa (STATUS:TENTATIVE) y el título lo dice', T.invitacion?.estado === 'sent' && ics(correo.mandados[0]).includes('STATUS:TENTATIVE')
      && correo.mandados[0].subject.includes('(por confirmar)'), correo.mandados[0]?.subject);
    check('Beto organiza sin correo: el organizador es el buzón de la Suite, y Beto se dice sin correo', ics(correo.mandados[0]).includes('mailto:suite@prueba.mx')
      && nombres(T.invitacion.faltan).join() === 'Prueba Beto Sin Correo', T.invitacion.faltan);
    const C = await citas.confirmar(ana, T.id);
    check('confirmar: «Confirmada», SEQUENCE 1, STATUS:CONFIRMED', C.invitacion?.motivo === 'confirmada' && correo.mandados[1]?.subject.startsWith('Confirmada: ')
      && ics(correo.mandados[1]).includes('SEQUENCE:1') && ics(correo.mandados[1]).includes('STATUS:CONFIRMED'), C.invitacion);

    // Cancelar.
    correo.mandados = [];
    const X = await citas.cancelar(ana, T.id, { reason: 'El proveedor no puede' });
    check('cancelar: CANCEL, SEQUENCE 2, con el motivo en el correo', X.invitacion?.motivo === 'cancelada' && correo.mandados[0]?.calendario.metodo === 'CANCEL'
      && ics(correo.mandados[0]).includes('SEQUENCE:2') && correo.mandados[0].text.startsWith('Se canceló: El proveedor no puede'), X.invitacion);
    const D3 = await citas.detalle(T.id);
    check('cancelada: ya no se puede mandar, y se dice', D3.invitacion.se_puede_mandar === false && D3.invitacion.no_se_puede === 'La reunión está cancelada.', D3.invitacion);
    const r3 = await rechazo(() => citas.reenviar(ana, T.id));
    check('mandar otra vez una cancelada → 400', r3 === '400 La reunión está cancelada.', r3);

    // Una reunión de ANTES de PQ.3.12 (sin un solo intento): su primera invitación es «mandarla otra vez» (secuencia 0).
    // El cambio que le sigue tiene que subir la secuencia, y a quien se quitó —y la tenía sólo por ese reenvío— le llega su
    // cancelación (lo encontró la prueba visual: el cambio salía con 0 otra vez y el quitado no recibía nada).
    const deAntes = new SC.SupplierMeetingsService(run, ctx);
    const V = await deAntes.agendar(ana, dto({ start_time: '14:00', end_time: '15:00' }));
    check('reunión de antes: ningún intento registrado', (await registro(V.id)).length === 0, await registro(V.id));
    correo.mandados = [];
    const V1 = await citas.reenviar(ana, V.id);
    check('«mandar la invitación» en la reunión de antes: REQUEST, SEQUENCE 0, a Ana y Luis', V1.estado === 'sent' && ics(correo.mandados[0]).includes('SEQUENCE:0')
      && correo.mandados[0].to.sort().join() === 'ana.prueba@megadulces.test,luis.prueba@proveedor.test', correo.mandados[0]?.to);
    correo.mandados = [];
    await citas.editar(ana, V.id, dto({ start_time: '15:00', end_time: '16:00', participants: dto().participants.slice(0, 2) }));
    const [v2, v3] = correo.mandados;
    check('el cambio que le sigue sube a SEQUENCE 1 (no 0 otra vez) con la nueva hora', v2?.to.join() === 'ana.prueba@megadulces.test' && ics(v2).includes('SEQUENCE:1')
      && ics(v2).includes(`DTSTART:${DIA.replace(/-/g, '')}T210000Z`), v2 && ics(v2).match(/SEQUENCE:\d+/)?.[0]);
    check('a Luis, que la tenía por «mandarla otra vez», su cancelación (CANCEL, SEQUENCE 1)', v3?.to.join() === 'luis.prueba@proveedor.test' && v3.calendario.metodo === 'CANCEL'
      && ics(v3).includes('SEQUENCE:1'), v3 && { to: v3.to, metodo: v3.calendario.metodo });
    check('el registro: reenvío 0 · reprogramada 1 · quitado 1', (await registro(V.id)).map((x) => `${x.reason} ${x.sequence}`).join(' · ') === 'reenvio 0 · reprogramada 1 · quitado 1',
      (await registro(V.id)).map((x) => `${x.reason} ${x.sequence}`));

    // 5. El correo que no contesta: no cuelga la respuesta.
    correo.modo = 'mudo';
    inv.espera = 300;
    const t0 = Date.now();
    const M = await citas.reenviar(ana, A.id);
    check('el correo no contesta: «timeout» en el tiempo de espera, con el porqué', M.estado === 'timeout' && Date.now() - t0 < 5000 && /puede que haya salido/.test(M.por_que), { M, ms: Date.now() - t0 });
    // Sin servicio de correo (otro adapter): apagado.
    const sinCorreo = new SC.SupplierMeetingsService(run, ctx, new SI.SupplierMeetingInvitationsService(run, ctx, undefined));
    const S0 = await sinCorreo.agendar(ana, dto({ start_time: '08:00', end_time: '09:00' }));
    check('sin servicio de correo: la reunión se guarda y la invitación queda «apagado»', S0.invitacion?.estado === 'off', S0.invitacion);
    // Nadie con correo.
    const N0 = await sinCorreo.agendar(beto, dto({ start_time: '07:00', end_time: '07:30', participants: [{ side: 'internal', user_id: BETO, area: 'compras' }] }));
    check('nadie con correo: «no_recipients» y lo dice', N0.invitacion?.estado === 'no_recipients' && N0.invitacion.por_que === 'nadie de la reunión tiene correo registrado', N0.invitacion);

    // 6. Agregar a mi calendario.
    const K = await citas.calendario(A.id);
    const k = K.ics.replace(/\r\n /g, '');
    check('«agregar a mi calendario»: PUBLISH, sin organizador ni invitados (sin correos), con la secuencia vigente (2)', k.includes('METHOD:PUBLISH') && !k.includes('ATTENDEE')
      && !k.includes('ORGANIZER') && !k.includes('@proveedor.test') && k.includes('SEQUENCE:2') && K.nombre === `reunion-${DIA}.ics`, K.nombre);

    // El orden de los intentos NO es la hora: en una transacción todos tienen el mismo `created_at`. Dos intentos con ids
    // al revés de como se escribieron: «la última» tiene que ser la que se escribió al final (sin azar).
    const B = await sinCorreo.agendar(ana, dto({ start_time: '06:00', end_time: '06:30' }));
    const filaOrden = (id, reason, status, error) => ({ id, tenant_id: TENANT, meeting_id: B.id, reason, method: 'REQUEST', sequence: 1, status,
      recipients: JSON.stringify([{ nombre: 'x', lado: 'internal', correo: 'x@y.mx' }]), missing: '[]', error, created_by: ANA });
    await trx('commercial.supplier_meeting_invitations').insert(filaOrden('ffffffff-ffff-4fff-8fff-ffffffffffff', 'reprogramada', 'sent', null));
    await trx('commercial.supplier_meeting_invitations').insert(filaOrden('00000000-0000-4000-8000-000000000001', 'reenvio', 'failed', 'x'));
    const DB = await citas.detalle(B.id);
    check('la última invitación es la última que se escribió, no la de id mayor (mismo created_at en la transacción)', DB.invitacion.ultima?.motivo === 'reenvio', DB.invitacion.ultima);

    // 7. La base, última palabra.
    const r7 = await rechazo(() => trx('commercial.supplier_meeting_participants').insert({ tenant_id: TENANT, meeting_id: A.id, side: 'internal', user_id: BETO, area: 'compras', email: 'b@md.mx', created_by: ANA }));
    check('CHECK: un correo en un participante de Mega Dulces → 23514', r7.startsWith('23514'), r7);
    const fila = (o) => ({ tenant_id: TENANT, meeting_id: A.id, reason: 'reenvio', method: 'REQUEST', sequence: 0, status: 'sent', recipients: JSON.stringify([{ nombre: 'x', lado: 'internal', correo: 'x@y.mx' }]), missing: '[]', created_by: ANA, ...o });
    check('CHECK: «failed» sin el porqué → 23514', (await rechazo(() => trx('commercial.supplier_meeting_invitations').insert(fila({ status: 'failed' }))) ).startsWith('23514'));
    check('CHECK: cancelar con REQUEST → 23514', (await rechazo(() => trx('commercial.supplier_meeting_invitations').insert(fila({ reason: 'cancelada' }))) ).startsWith('23514'));
    check('CHECK: «no_recipients» con destinatarios → 23514', (await rechazo(() => trx('commercial.supplier_meeting_invitations').insert(fila({ status: 'no_recipients' }))) ).startsWith('23514'));
    const r8 = await rechazo(() => trx.raw(`UPDATE commercial.supplier_meeting_invitations SET status = 'sent' WHERE meeting_id = ?`, [A.id]));
    const r9 = await rechazo(() => trx.raw(`DELETE FROM commercial.supplier_meeting_invitations WHERE meeting_id = ?`, [A.id]));
    check('el registro sólo crece: app_runtime no lo cambia ni lo borra (42501)', r8.startsWith('42501') && r9.startsWith('42501'), { r8, r9 });
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const otro = (await trx.raw(`SELECT count(*)::int n FROM commercial.supplier_meeting_invitations`)).rows[0].n;
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    check('RLS: otro tenant no ve ninguna invitación', otro === 0, otro);
  } finally {
    await trx.rollback().catch(() => 0);
    await knex.destroy();
  }
  console.log(`\n${ok} ✓ · ${ko} ✗`);
  if (ko) process.exitCode = 1;
});
