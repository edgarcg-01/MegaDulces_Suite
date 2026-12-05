#!/usr/bin/env node
/**
 * [PQ.3.13] Visitas por WhatsApp · C2 — la API contra Postgres real: el repositorio y el servicio REALES (ts-node)
 * escribiendo como `app_runtime` con el tenant puesto y el payload de la pantalla (regla 13). La visita elegida se agenda
 * con el servicio REAL de Citas.
 *
 * ── QUÉ AFIRMA (anexo C §10.25; DC20, DC21, DC57–DC60) ───────────────────────────────────────────────────────────
 *  1. El horario de visitas (DC21): se guarda ordenado; guardar lo mismo no deja rastro; cambiarlo quita lo anterior con
 *     fecha; encimado (400); quien no agenda no tiene horario (400).
 *  2. Los huecos: los tres primeros desde mañana aunque sean el mismo día (DC60); lo ocupado en Citas no se ofrece; la
 *     duración del tipo cuenta (DC59); sin horario no se inventan y se dice.
 *  3. Ofrecer horarios: la oferta espera con sus tres horarios, el mensaje y la liga `wa.me`; el ejecutivo se recuerda
 *     (DC58, uno por proveedor, se corrige en su lugar); los horarios ofrecidos SE APARTAN (DC57): la siguiente oferta no
 *     los repite. Pedir visita sin motivo (400), WhatsApp que no es de México (400), clave fuera del catálogo (400),
 *     quien recibe sin horario (409), acuerdo de otro proveedor (400).
 *  4. Elegir: la visita queda en Citas (tipo, hora, quien recibe y el ejecutivo) y la oferta agendada; elegir otra vez
 *     (409), un horario de otra oferta (400), uno que ya pasó (409, la oferta se ve «vencida»).
 *  5. Cancelar con nota libera sus horarios; sin nota (400); otra vez (409).
 *  6. La lista; el contacto con los teléfonos de Kepler (`kdxd.c7`); la base como última palabra (CHECK, índice único y
 *     sin DELETE para app_runtime); RLS con otro tenant; `design:paramtypes` del servicio.
 *  7. `[PQ.3.12.1]` «Eligió este» manda la invitación de Citas por correo (anexo C §10.26, DC62/DC64): a quien recibe y a
 *     quien marcó, con el `.ics` de esa visita; del ejecutivo (sólo WhatsApp) se dice que no le llega; si Google la
 *     rechaza o el correo está apagado, la visita queda agendada igual y se dice por qué. Y el contenedor REAL de Nest
 *     le da a Visitas la misma invitación de Citas (es `@Optional`: si faltara, el correo dejaría de salir sin avisar).
 *  8. `[PQ.3.32.1]` El ejecutivo vive en el directorio de la ficha del proveedor (`finance.supplier_collection_contacts`,
 *     papel `ejecutivo`): Visitas lo recuerda ahí y lo lee de ahí. `[PQ.3.32.2]` Si la ficha tiene su correo, «Eligió este»
 *     lo lleva a la cita con su papel y la invitación le llega.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas (migraciones 20261125203927,
 * 20261126232231, 20261201220849, 20261202160634 y 20261205092958 sin aplicar) sale con 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-13-visitas-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SV;
let SC;
let SI;
let SM;
let SK;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SV = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-visits/supplier-visits.service.ts'));
  SC = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.service.ts'));
  SI = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.invitacion.service.ts'));
  SM = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-visits/supplier-visits.module.ts'));
  SK = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-contacts/supplier-contacts.repo.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};

/** [PQ.3.12.1] El doble del correo (como en la prueba de PQ.3.12): `modo` = 'bien' | 'google'. Guarda lo que se le pidió. */
function correoDoble() {
  const c = {
    modo: 'bien', mandados: [],
    isConfigured: () => true,
    remitente: () => 'suite@prueba.mx',
    send: async (msg) => {
      c.mandados.push(msg);
      if (c.modo === 'google') return { ok: false, error: 'Invalid login: 534-5.7.9 Application-specific password required.' };
      return { ok: true };
    },
  };
  return c;
}

correr(async () => {
  console.log('\n[PQ.3.13] Visitas por WhatsApp · la API — Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL AND to_regclass('commercial.supplier_agreements') IS NOT NULL
                                    AND to_regclass('commercial.supplier_visit_offers') IS NOT NULL
                                    AND to_regclass('commercial.supplier_meeting_invitations') IS NOT NULL
                                    AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'finance'
                                                AND table_name = 'supplier_collection_contacts' AND column_name = 'role') AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan supplier_meetings / supplier_agreements / supplier_visit_offers / supplier_meeting_invitations o el papel del directorio (migraciones 20261201220849, 20261202160634 o 20261205092958 sin aplicar)'); return; }

  const tipos = (Reflect.getMetadata('design:paramtypes', SV.SupplierVisitsService) || []).map((t) => t && t.name);
  check('design:paramtypes del servicio = [TenantKnexService, TenantContextService, SupplierMeetingInvitationsService]',
    JSON.stringify(tipos) === JSON.stringify(['TenantKnexService', 'TenantContextService', 'SupplierMeetingInvitationsService']), tipos);

  // [PQ.3.12.1] El contenedor REAL de Nest (sin HTTP ni base: la plataforma son dobles). La invitación es `@Optional`: si
  // el módulo de Citas no la exportara, Nest inyectaría nada SIN avisar y el correo de las visitas dejaría de salir.
  {
    const { Test } = require('@nestjs/testing');
    const { Global, Module } = require('@nestjs/common');
    const PC = require('@megadulces/platform-core');
    const { MAILER_PORT } = require('@megadulces/contracts');
    const cartero = { isConfigured: () => false };
    class PlataformaDoble {}
    const dobles = [{ provide: PC.TenantKnexService, useValue: {} }, { provide: PC.TenantContextService, useValue: {} }, { provide: MAILER_PORT, useValue: cartero }];
    Module({ providers: dobles, exports: dobles.map((d) => d.provide) })(PlataformaDoble);
    Global()(PlataformaDoble);
    const ref = await Test.createTestingModule({ imports: [PlataformaDoble, SM.SupplierVisitsModule] }).compile();
    const inv = ref.get(SV.SupplierVisitsService).invitaciones;
    const deCitas = ref.get(SC.SupplierMeetingsService, { strict: false }).invitaciones;
    check('Nest arma Visitas con la invitación de Citas (la MISMA instancia, con el correo de la plataforma)',
      inv instanceof SI.SupplierMeetingInvitationsService && inv === deCitas && inv.mailer === cartero, { inv: inv && inv.constructor.name, misma: inv === deCitas });
    await ref.close();
  }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const MAN = sumar(hoy, 1);

    // ── Lo que hay antes (como dueño) ─────────────────────────────────────────────────────────────────────────────
    const rol = async (role_name, permissions) => trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name, permissions });
    await rol('pq313_agenda', { COMPRAS_CITAS_AGENDAR: true });
    await rol('pq313_ver', { COMPRAS_CITAS_VER: true });
    const persona = async (username, nombre, role_name, activo = true, email = null) => {
      const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username, nombre, role_name, activo, email, password_hash: '!sin-acceso-prueba' }).returning('id');
      return u.id ?? u;
    };
    // [PQ.3.12.1] Ana (recibe las visitas) y Carla (marca «Eligió este», organiza) con correo: la invitación les llega.
    const ANA = await persona('pq313_ana', 'Prueba Ana Compras', 'pq313_agenda', true, 'ana.pq313@megadulces.test');
    const CARLA = await persona('pq313_carla', 'Prueba Carla Compras', 'pq313_agenda', true, 'carla.pq313@megadulces.test');
    const LUIS = await persona('pq313_luis', 'Prueba Luis Sin Horario', 'pq313_agenda');
    const DIRE = await persona('pq313_dire', 'Prueba Dirección', 'pq313_ver');
    await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ313A', name: 'PRUEBA VISITAS DULCERIA ALFA' });
    await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ313B', name: 'PRUEBA VISITAS BETA' });
    // Un proveedor con teléfono en la ficha de Kepler (si la base local la trae), para el contacto.
    // [PQ.3.32] Los teléfonos son Tel 1–3 (c7–c9): la misma lectura que la ficha.
    const conTel = (await trx.raw(`SELECT btrim(k.c2) AS c2, count(DISTINCT btrim(t.tel))::int n
      FROM kepler_ods.kdxd k CROSS JOIN LATERAL unnest(ARRAY[k.c7, k.c8, k.c9]) AS t(tel)
      WHERE length(regexp_replace(coalesce(t.tel, ''), '\\D', '', 'g')) >= 10 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 1`).catch(() => ({ rows: [] }))).rows[0] || null;
    if (conTel && !(await trx('catalog.suppliers').where({ tenant_id: TENANT, code: conTel.c2 }).first('id'))) {
      await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: conTel.c2, name: 'PRUEBA CON TELEFONO EN KEPLER' });
    }

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq313_ana' };
    const luis = { userId: LUIS, username: 'pq313_luis' };
    const dire = { userId: DIRE, username: 'pq313_dire' };
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const svc = new SV.SupplierVisitsService(run, ctx);
    const citas = new SC.SupplierMeetingsService(run, ctx);
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : (e.code || 'crudo')} ${e.message}`;
      }
    };
    const h = (xs) => xs.map((x) => `${x.date} ${x.start_time}-${x.end_time}`);

    // 1. El horario de visitas: Ana recibe todos los días de 09:00 a 18:00 (la prueba no depende del día en que corre).
    const todos = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, start_time: '09:00', end_time: '18:00' }));
    const H1 = await svc.guardarHorario(ana, { rangos: [...todos].reverse() });
    check('horario: se guarda ordenado, con quién lo cambió', H1.rangos.length === 7 && H1.rangos[0].weekday === 1 && H1.actualizado_por === 'Prueba Ana Compras', H1);
    const filas = async () => Number((await trx.raw(`SELECT count(*)::int n FROM commercial.supplier_visit_hours WHERE user_id = ?`, [ANA])).rows[0].n);
    const n1 = await filas();
    await svc.guardarHorario(ana, { rangos: todos });
    check('guardar lo mismo no deja rastro de más', (await filas()) === n1, { antes: n1, despues: await filas() });
    const r1 = await rechazo(() => svc.guardarHorario(ana, { rangos: [{ weekday: 1, start_time: '09:00', end_time: '12:00' }, { weekday: 1, start_time: '11:00', end_time: '13:00' }] }));
    check('encimado → 400 (y no cambió nada)', r1.startsWith('400 El lunes: los rangos') && (await filas()) === n1, r1);
    const r2 = await rechazo(() => svc.guardarHorario(dire, { rangos: todos }));
    check('quien sólo VE Citas no tiene horario de visitas → 400', r2.startsWith('400 Prueba Dirección no agenda Citas'), r2);

    // 2. Los huecos.
    const H0 = await svc.huecos(ana, null, 'executive');
    check('huecos: los tres primeros desde mañana, aunque sean el mismo día (DC60)', JSON.stringify(h(H0.huecos)) === JSON.stringify([`${MAN} 09:00-10:00`, `${MAN} 10:00-11:00`, `${MAN} 11:00-12:00`]) && H0.falta === null, H0);
    await citas.agendar(ana, { supplier_code: 'PQ313B', kind: 'executive', date: MAN, start_time: '10:00', end_time: '11:00', mode: 'in_person',
      location: null, topics: [], work_plan_year: null, participants: [{ side: 'internal', user_id: ANA, area: 'compras' }, { side: 'supplier', name: 'Otro ejecutivo' }] });
    const H2 = await svc.huecos(ana, null, 'executive');
    check('lo ocupado en Citas no se ofrece', JSON.stringify(h(H2.huecos)) === JSON.stringify([`${MAN} 09:00-10:00`, `${MAN} 11:00-12:00`, `${MAN} 12:00-13:00`]), h(H2.huecos));
    const H3 = await svc.huecos(ana, null, 'business_review');
    check('la duración del tipo cuenta (revisión 1 h 30, DC59)', JSON.stringify(h(H3.huecos)) === JSON.stringify([`${MAN} 11:00-12:30`, `${MAN} 12:30-14:00`, `${MAN} 14:00-15:30`]) && H3.duracion_min === 90, h(H3.huecos));
    const H4 = await svc.huecos(ana, LUIS, 'executive');
    check('sin horario no se inventan huecos y se dice', H4.huecos.length === 0 && H4.falta === 'Prueba Luis Sin Horario no tiene horario de visitas declarado: sin él la Suite no inventa huecos.', H4);
    const r3 = await rechazo(() => svc.huecos(ana, DIRE, 'executive'));
    check('quien no agenda no recibe visitas → 400', r3.startsWith('400'), r3);

    // 3. Ofrecer horarios, con el payload de la pantalla.
    const O1 = await svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'supplier', reason: null, host_user_id: null,
      executive: { name: 'Ejecutivo PQ313', whatsapp: '33 1234 5678' }, agreement_id: null });
    check('ofrecer: espera, con sus tres horarios (los mismos huecos), quién recibe y a quién se le mandó',
      O1.status === 'waiting' && O1.situacion === 'esperando' && JSON.stringify(h(O1.horarios)) === JSON.stringify(h(H2.huecos))
        && O1.host.nombre === 'Prueba Ana Compras' && O1.executive_whatsapp === '523312345678', O1);
    check('el mensaje y su liga de WhatsApp', O1.mensaje.startsWith('Hola, Ejecutivo PQ313. Le escribe Prueba Ana Compras, de Compras de Mega Dulces.')
      && O1.mensaje.includes('1) ') && O1.whatsapp_url.startsWith('https://wa.me/523312345678?text=Hola%2C%20Ejecutivo'), O1.mensaje);
    const C1 = await svc.contacto('PQ313A');
    check('el ejecutivo se recuerda (DC58), con quién lo guardó', C1.ejecutivo?.name === 'Ejecutivo PQ313' && C1.ejecutivo.whatsapp === '523312345678' && C1.ejecutivo.updated_by === 'Prueba Ana Compras', C1);
    check('sin ficha en Kepler: la lista de teléfonos está vacía (medida), no null', Array.isArray(C1.telefonos_kepler) && C1.telefonos_kepler.length === 0, C1.telefonos_kepler);
    const H5 = await svc.huecos(ana, null, 'executive');
    check('los horarios ofrecidos SE APARTAN (DC57): no se vuelven a ofrecer', !h(H5.huecos).some((x) => h(O1.horarios).includes(x)) && H5.huecos.length === 3, h(H5.huecos));
    const O2 = await svc.ofrecer(ana, { supplier_code: 'PQ313B', kind: 'executive', origin: 'mega_dulces', reason: 'Revisar el surtido de diciembre',
      executive: { name: 'Ejecutivo Beta' } });
    check('pedir visita (Mega Dulces): con motivo, sin WhatsApp; toma los siguientes huecos', O2.origin === 'mega_dulces' && O2.executive_whatsapp === null
      && JSON.stringify(h(O2.horarios)) === JSON.stringify(h(H5.huecos)) && O2.mensaje.includes('para Revisar el surtido de diciembre') && O2.whatsapp_url.startsWith('https://wa.me/?text='), O2);
    await svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'supplier', executive: { name: 'Ejecutivo PQ313 Nuevo', whatsapp: '5512345678' } })
      .then((o) => svc.cancelar(ana, o.id, { note: 'Sólo para cambiar el contacto' }));
    const C2 = await svc.contacto('PQ313A');
    // [PQ.3.32.1] En el directorio de la ficha, papel ejecutivo (uno por papel).
    const nEj = Number((await trx.raw(`SELECT count(*)::int n FROM finance.supplier_collection_contacts WHERE proveedor_code = 'PQ313A' AND role = 'ejecutivo'`)).rows[0].n);
    check('el ejecutivo se corrige en su lugar: uno por proveedor', C2.ejecutivo?.name === 'Ejecutivo PQ313 Nuevo' && C2.ejecutivo.whatsapp === '525512345678' && nEj === 1, { C2, nEj });
    const neg = async (desc, f, esperado) => { const r = await rechazo(f); check(`${desc} → ${esperado}`, r.startsWith(esperado), r); };
    await neg('pedir visita sin motivo', () => svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'mega_dulces', executive: { name: 'X' } }), '400 Escribe el motivo');
    await neg('WhatsApp que no es de México', () => svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'supplier', executive: { name: 'X', whatsapp: '123' } }), '400 El WhatsApp del ejecutivo');
    await neg('clave fuera del catálogo', () => svc.ofrecer(ana, { supplier_code: 'NO-EXISTE-313', kind: 'executive', origin: 'supplier', executive: { name: 'X' } }), '400 La clave NO-EXISTE-313');
    await neg('quien recibe sin horario', () => svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'supplier', host_user_id: LUIS, executive: { name: 'X' } }), '409 Prueba Luis Sin Horario no tiene horario');
    await neg('acuerdo inexistente', () => svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'executive', origin: 'mega_dulces', reason: 'x', agreement_id: '11111111-1111-4111-8111-111111111111', executive: { name: 'X' } }), '404 El acuerdo no existe');
    await neg('plan de trabajo sin año', () => svc.ofrecer(ana, { supplier_code: 'PQ313A', kind: 'work_plan', origin: 'supplier', executive: { name: 'X' } }), '400 El plan de trabajo necesita su año');

    // 4. Elegir: el segundo horario de O1.
    const elegido = O1.horarios[1];
    const E = await svc.elegir(ana, O1.id, { slot_id: elegido.id });
    const m = (await trx.raw(`SELECT supplier_code, kind, status, to_char(starts_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS ini,
      to_char(ends_at AT TIME ZONE 'America/Mexico_City', 'HH24:MI') AS fin FROM commercial.supplier_meetings WHERE id = ?`, [E.id])).rows[0];
    const gente = (await trx.raw(`SELECT side, user_id::text AS u, name FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND removed_at IS NULL ORDER BY side`, [E.id])).rows;
    check('elegir: la visita queda en Citas con su tipo, su hora, quien recibe y el ejecutivo',
      m.supplier_code === 'PQ313A' && m.kind === 'executive' && m.status === 'scheduled' && m.ini === `${elegido.date} ${elegido.start_time}` && m.fin === elegido.end_time
        && gente.some((g) => g.side === 'internal' && g.u === ANA) && gente.some((g) => g.side === 'supplier' && g.name === 'Ejecutivo PQ313'), { m, gente });
    check('y la oferta queda agendada con su reunión', E.oferta.status === 'scheduled' && E.oferta.situacion === 'agendada' && E.oferta.meeting_id === E.id, E.oferta);
    await neg('elegir otra vez', () => svc.elegir(ana, O1.id, { slot_id: O1.horarios[0].id }), '409 La visita ya quedó agendada');
    await neg('un horario de otra oferta', () => svc.elegir(ana, O2.id, { slot_id: O1.horarios[0].id }), '400 Elige uno de los horarios');
    const H6 = await svc.huecos(ana, null, 'executive');
    check('al agendar, los otros dos horarios de esa oferta se liberan; el elegido queda ocupado por la reunión',
      h(H6.huecos).includes(`${O1.horarios[0].date} ${O1.horarios[0].start_time}-${O1.horarios[0].end_time}`) && !h(H6.huecos).includes(`${elegido.date} ${elegido.start_time}-${elegido.end_time}`), h(H6.huecos));

    // 5. Cancelar.
    await neg('cancelar sin nota', () => svc.cancelar(ana, O2.id, { note: ' ' }), '400 Escribe por qué ya no procede');
    const X = await svc.cancelar(ana, O2.id, { note: 'El proveedor vendrá el mes que entra' });
    check('cancelar con nota: queda con quién y cuándo', X.status === 'cancelled' && X.closing_note === 'El proveedor vendrá el mes que entra' && X.closed_by === 'Prueba Ana Compras', X);
    await neg('cancelar otra vez', () => svc.cancelar(ana, O2.id, { note: 'x' }), '409 La oferta ya está cancelada');
    await neg('cancelar la agendada', () => svc.cancelar(ana, O1.id, { note: 'x' }), '409 La visita ya quedó agendada');

    // Vencida: una oferta cuyos horarios ya empezaron (se mueven al pasado escribiendo directo).
    const O3 = await svc.ofrecer(ana, { supplier_code: 'PQ313B', kind: 'executive', origin: 'supplier', executive: { name: 'Ejecutivo Beta' } });
    await trx.raw(`UPDATE commercial.supplier_visit_offer_slots SET starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' WHERE offer_id = ?`, [O3.id]);
    const L = await svc.lista(ana);
    const v3 = L.esperando.find((o) => o.id === O3.id);
    check('lista: la que espera con horarios ya pasados se ve «vencida» (DC57: se vence sola)', v3?.situacion === 'vencida' && v3.horarios.every((x) => x.paso), v3);
    await neg('elegir un horario que ya pasó', () => svc.elegir(ana, O3.id, { slot_id: O3.horarios[0].id }), '409 Ese horario ya pasó');
    check('lista: lo cerrado en «recientes» con su total; mi horario', L.recientes.ofertas.some((o) => o.id === O1.id) && L.recientes.ofertas.some((o) => o.id === O2.id)
      && L.recientes.total >= 3 && L.mi_horario.rangos.length === 7 && !L.esperando.some((o) => o.id === O1.id || o.id === O2.id), L.recientes.total);

    // 6. El contacto con teléfonos de Kepler.
    if (conTel) {
      const CK = await svc.contacto(conTel.c2);
      check('teléfonos de la ficha de Kepler (kdxd.c7–c9): los distintos, hasta 3', Array.isArray(CK.telefonos_kepler) && CK.telefonos_kepler.length === Math.min(3, conTel.n), CK.telefonos_kepler.length);
    } else {
      check('teléfonos de Kepler: la base local no trae kdxd (NO MEDIDO aquí)', true);
    }

    // 7. [PQ.3.12.1] «Eligió este» manda la invitación de Citas. Antes no salía: agenda con el `agendar` del repositorio,
    //    no con el servicio. El servicio armado a mano SIN invitación (el de arriba) no registra nada.
    const registro = async (id) => (await trx.raw(`SELECT reason, method, sequence, status, recipients, missing, error, created_by
      FROM commercial.supplier_meeting_invitations WHERE meeting_id = ? ORDER BY orden`, [id])).rows;
    check('sin el servicio de invitación (armado a mano), «Eligió este» agenda y no registra invitación', E.invitacion === null && (await registro(E.id)).length === 0, E.invitacion);
    const correo = correoDoble();
    const conCorreo = new SV.SupplierVisitsService(run, ctx, new SI.SupplierMeetingInvitationsService(run, ctx, correo));
    const carla = { userId: CARLA, username: 'pq313_carla' };
    const ofrecerA = (code, name) => svc.ofrecer(ana, { supplier_code: code, kind: 'executive', origin: 'supplier', executive: { name } });
    const sinArroba = (x) => !JSON.stringify(x).includes('@');

    correo.modo = 'bien';
    const O4 = await ofrecerA('PQ313A', 'Ejecutivo PQ313 Nuevo');
    const E4 = await conCorreo.elegir(carla, O4.id, { slot_id: O4.horarios[0].id });
    const R4 = await registro(E4.id);
    const m4 = correo.mandados[0];
    const ics4 = (m4?.calendario?.ics ?? '').replace(/\r\n /g, '');
    const para4 = R4[0] ? R4[0].recipients.map((x) => x.correo).sort() : [];
    check('elegir con el correo funcionando: UNA invitación (agendada, REQUEST, secuencia 0) a quien recibe y a quien organiza',
      R4.length === 1 && R4[0].reason === 'agendada' && R4[0].method === 'REQUEST' && Number(R4[0].sequence) === 0 && R4[0].status === 'sent'
        && JSON.stringify(para4) === JSON.stringify(['ana.pq313@megadulces.test', 'carla.pq313@megadulces.test']) && R4[0].created_by === CARLA, R4);
    const falta4 = (R4[0]?.missing ?? []).map((x) => `${x.lado}:${x.nombre}`); // jsonb no guarda el orden de las llaves
    check('del ejecutivo (sólo tiene WhatsApp) queda dicho que no le llega', JSON.stringify(falta4) === JSON.stringify(['supplier:Ejecutivo PQ313 Nuevo']), R4[0]?.missing);
    check('el correo: a los dos, con el .ics de ESTA visita (su UID, confirmada, organiza quien la marcó)',
      correo.mandados.length === 1 && JSON.stringify([...m4.to].sort()) === JSON.stringify(para4) && m4.subject.startsWith('Invitación: ')
        && m4.calendario.metodo === 'REQUEST' && ics4.includes(`UID:cita-${E4.id}@megadulcessuite.com`) && ics4.includes('STATUS:CONFIRMED')
        && ics4.includes('ORGANIZER;CN="Prueba Carla Compras":mailto:carla.pq313@megadulces.test'), { to: m4?.to, subject: m4?.subject });
    check('la respuesta de «Eligió este» dice lo que pasó, sin publicar un correo; la oferta quedó agendada',
      E4.invitacion?.estado === 'sent' && E4.invitacion.motivo === 'agendada' && E4.invitacion.a.length === 2 && sinArroba(E4.invitacion)
        && E4.oferta.status === 'scheduled' && E4.oferta.meeting_id === E4.id, E4.invitacion);

    correo.modo = 'google';
    const O5 = await ofrecerA('PQ313B', 'Ejecutivo Beta');
    const E5 = await conCorreo.elegir(carla, O5.id, { slot_id: O5.horarios[0].id });
    const m5 = (await trx.raw(`SELECT status FROM commercial.supplier_meetings WHERE id = ?`, [E5.id])).rows[0];
    check('Google rechaza el correo: la visita queda agendada igual y la invitación dice por qué, en palabras',
      E5.oferta.status === 'scheduled' && m5?.status === 'scheduled' && E5.invitacion?.estado === 'failed'
        && E5.invitacion.por_que === 'el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)' && sinArroba(E5.invitacion), { m5, inv: E5.invitacion });

    const apagado = new SV.SupplierVisitsService(run, ctx, new SI.SupplierMeetingInvitationsService(run, ctx, undefined));
    const antes = correo.mandados.length;
    const O6 = await ofrecerA('PQ313B', 'Ejecutivo Beta');
    const E6 = await apagado.elegir(carla, O6.id, { slot_id: O6.horarios[0].id });
    const R6 = await registro(E6.id);
    check('con el correo apagado (sin credenciales): se registra «apagado» a quién se le iba a mandar, y no se manda nada',
      E6.invitacion?.estado === 'off' && R6.length === 1 && R6[0].status === 'off' && R6[0].recipients.length === 2 && correo.mandados.length === antes, { inv: E6.invitacion, R6 });

    // 8. [PQ.3.32.2] Con el correo del ejecutivo en la ficha, «Eligió este» lo lleva con su papel y la invitación le llega.
    await SK.guardarContacto(trx, TENANT, CARLA, 'PQ313A', 'ejecutivo', { nombre: 'Ejecutivo PQ313 Nuevo', email: 'Eje.PQ313@Proveedor.test', whatsapp: '5512345678' });
    correo.modo = 'bien';
    const O7 = await ofrecerA('PQ313A', 'ejecutivo pq313 nuevo');
    const fichaTrasOfrecer = await SK.leerPapel(trx, TENANT, 'PQ313A', 'ejecutivo');
    check('ofrecer a la MISMA persona (otras mayúsculas) no le borra el correo de la ficha',
      fichaTrasOfrecer.email === 'eje.pq313@proveedor.test' && fichaTrasOfrecer.whatsapp === '525512345678', fichaTrasOfrecer);
    const E7 = await conCorreo.elegir(carla, O7.id, { slot_id: O7.horarios[0].id });
    const R7 = await registro(E7.id);
    const p7 = (await trx.raw(`SELECT name, email, contact_role FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND side = 'supplier' AND removed_at IS NULL`, [E7.id])).rows;
    check('la visita lleva al ejecutivo con su papel y el correo de la ficha',
      p7.length === 1 && p7[0].contact_role === 'ejecutivo' && p7[0].email === 'eje.pq313@proveedor.test', p7);
    check('y la invitación LE LLEGA: a él, a quien recibe y a quien la marcó; a nadie le falta',
      R7.length === 1 && R7[0].status === 'sent' && JSON.stringify(R7[0].recipients.map((x) => x.correo).sort())
        === JSON.stringify(['ana.pq313@megadulces.test', 'carla.pq313@megadulces.test', 'eje.pq313@proveedor.test']) && R7[0].missing.length === 0, R7);
    // Si después de ofrecer la ficha se corrigió a OTRA persona, la visita lleva el nombre de la oferta, sin papel ni correo,
    // y la ficha no se reescribe con el nombre viejo.
    const O8 = await ofrecerA('PQ313A', 'Ejecutivo PQ313 Nuevo');
    await SK.guardarContacto(trx, TENANT, CARLA, 'PQ313A', 'ejecutivo', { nombre: 'Otra Persona', email: 'otra@proveedor.test' });
    const E8 = await conCorreo.elegir(carla, O8.id, { slot_id: O8.horarios[0].id });
    const p8 = (await trx.raw(`SELECT name, email, contact_role FROM commercial.supplier_meeting_participants WHERE meeting_id = ? AND side = 'supplier' AND removed_at IS NULL`, [E8.id])).rows;
    const f8 = await SK.leerPapel(trx, TENANT, 'PQ313A', 'ejecutivo');
    check('ficha corregida a otra persona después de ofrecer: la visita va sin papel ni correo y la ficha se queda como está',
      p8.length === 1 && p8[0].contact_role === null && p8[0].email === null && f8.nombre === 'Otra Persona' && f8.email === 'otra@proveedor.test', { p8, f8 });

    // La base, última palabra.
    const directo = async (desc, sql, b, codigo) => { const r = await rechazo(() => trx.raw(sql, b)); check(`base · ${desc} (${codigo})`, r.startsWith(codigo), r); };
    await directo('pedir visita sin motivo', `INSERT INTO commercial.supplier_visit_offers (tenant_id, supplier_code, kind, origin, host_user_id, executive_name, message, created_by)
      VALUES (?, 'PQ313A', 'executive', 'mega_dulces', ?, 'X', 'm', 'x')`, [TENANT, ANA], '23514');
    await directo('agendada sin reunión', `UPDATE commercial.supplier_visit_offers SET status = 'scheduled', closed_at = now(), closed_by = 'x' WHERE id = ?`, [O3.id], '23514');
    // [PQ.3.32.1] El ejecutivo es un papel del directorio: sus reglas son las del directorio.
    await directo('WhatsApp mal normalizado', `UPDATE finance.supplier_collection_contacts SET whatsapp = '3312345678' WHERE proveedor_code = 'PQ313A' AND role = 'ejecutivo'`, [], '23514');
    await directo('dos ejecutivos del mismo proveedor', `INSERT INTO finance.supplier_collection_contacts (tenant_id, proveedor_code, role, contact_name, created_by) VALUES (?, 'PQ313A', 'ejecutivo', 'Otro', 'x')`, [TENANT], '23505');
    await directo('app_runtime no borra ofertas', `DELETE FROM commercial.supplier_visit_offers WHERE id = ?`, [O3.id], '42501');
    await directo('app_runtime no borra horarios', `DELETE FROM commercial.supplier_visit_hours WHERE user_id = ?`, [ANA], '42501');

    // RLS: otro tenant.
    const otro = new SV.SupplierVisitsService(run, { requireTenantId: () => OTRO });
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const vistas = (await trx.raw(`SELECT (SELECT count(*) FROM commercial.supplier_visit_offers)::int o, (SELECT count(*) FROM commercial.supplier_visit_hours)::int h,
      (SELECT count(*) FROM finance.supplier_collection_contacts)::int e`)).rows[0];
    check('RLS: como app_runtime con otro tenant, sin filtrar por tenant, no se ve ninguna oferta, horario ni ejecutivo', vistas.o === 0 && vistas.h === 0 && vistas.e === 0, vistas);
    const rL = await rechazo(() => otro.lista(ana));
    check('otro tenant: quien mira no es de ese tenant (404), no ve la lista de otro', rL.startsWith('404'), rL);
    const rO = await rechazo(() => otro.cancelar(ana, O3.id, { note: 'x' }));
    check('otro tenant: la oferta no existe (404)', rO.startsWith('404'), rO);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    void luis;
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko ? 1 : 0);
});
