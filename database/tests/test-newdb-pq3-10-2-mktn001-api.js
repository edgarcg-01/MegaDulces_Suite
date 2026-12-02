#!/usr/bin/env node
/**
 * [PQ.3.10.2] Acuerdos · C2 — la LIGA de un acuerdo de Mercadotecnia con su MKTN001, contra Postgres real: el repositorio
 * y el servicio REALES (ts-node) escribiendo como `app_runtime` con el tenant puesto y el payload de la pantalla
 * (`{ promo_agreement_id }`). Las reuniones y los acuerdos se arman con los servicios REALES de Citas y de Acuerdos.
 *
 * ── QUÉ AFIRMA (anexo C §10.24; DC55, DC56) ─────────────────────────────────────────────────────────────────────
 *  1. Antes de ligar: la lista trae `mktn001 = null`; la lista para elegir trae el del MISMO proveedor primero y el que no
 *     guarda la clave después; no ofrece el de otro proveedor, el cancelado, el borrado ni el que ya cumple otro acuerdo
 *     (y los cuenta por su razón); `en_la_suite` no cuenta los borrados.
 *  2. Ligar: quedan el MKTN001, quién y cuándo; la lista y la reunión lo traen (folio, estado, mismo proveedor, quién);
 *     ligar dos veces al mismo no escribe; con la liga hecha ya no ofrece candidatos.
 *  3. NEGATIVAS sin guardar nada: otro MKTN001 a un acuerdo ya ligado (409), el MKTN001 que ya cumple otro acuerdo (409),
 *     acuerdo de Compras (409), acuerdo cancelado (409), de otro proveedor (409), cancelado (409), borrado (404),
 *     inexistente (404), sin elegir (400); editar el área del ligado (400).
 *  4. La BASE es la última palabra: el CHECK de área (23514) y el índice único (23505), escribiendo directo.
 *  5. Mercadotecnia borra el MKTN001 (borrado suave): la liga se conserva y dice `borrado`.
 *  6. La ficha de Revisión cuenta como del proveedor el MKTN001 que sólo trae el texto pero cumple un acuerdo suyo.
 *  7. El plan de trabajo dice cuántos de sus acuerdos de Mercadotecnia ya tienen su MKTN001.
 *  8. Quitar la liga: vuelve a `null` y quitarla otra vez = 409.
 *  9. RLS: con otro tenant el acuerdo no existe (404).
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas o sin la columna
 * (migraciones 20260928120000, 20261125203927, 20261126232231, 20261129193857 y 20261201194218 sin aplicar) sale con
 * 2 = NO MEDIDO.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-10-2-mktn001-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SA;
let SC;
let SR;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SA = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-agreements/supplier-agreements.service.ts'));
  SC = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-meetings/supplier-meetings.service.ts'));
  SR = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.service.ts'));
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

correr(async () => {
  console.log('\n[PQ.3.10.2] Acuerdos · la liga de Mercadotecnia con su MKTN001 — Postgres real\n');
  const hay = (await knex.raw(`
    SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL AND to_regclass('commercial.supplier_agreements') IS NOT NULL
       AND to_regclass('commercial.promo_agreements') IS NOT NULL AND to_regclass('commercial.supplier_review_cadence') IS NOT NULL
       AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'supplier_agreements'
                     AND column_name = 'promo_agreement_id') AS ok`)).rows[0].ok;
  if (!hay) {
    await knex.destroy();
    noMedido('faltan supplier_meetings / supplier_agreements / promo_agreements / supplier_review_cadence o la columna promo_agreement_id (migración 20261201194218 sin aplicar)');
    return;
  }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const hoy = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS d`)).rows[0].d;
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const anio = Number(hoy.slice(0, 4));

    // ── Lo que hay antes (como dueño): roles, personas, proveedores y los MKTN001 de prueba ──────────────────────
    await trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name: 'pq3102_agenda', permissions: { COMPRAS_CITAS_AGENDAR: true } });
    const persona = async (username, nombre) => {
      const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username, nombre, role_name: 'pq3102_agenda', activo: true, password_hash: '!sin-acceso-prueba' }).returning('id');
      return u.id ?? u;
    };
    const ANA = await persona('pq3102_ana', 'Prueba Ana Compras');
    const LUIS = await persona('pq3102_luis', 'Prueba Luis Mercadotecnia');
    const [sa] = await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ3102A', name: 'PRUEBA LIGA DULCERIA ALFA' }).returning('id');
    const [sb] = await trx('catalog.suppliers').insert({ tenant_id: TENANT, code: 'PQ3102B', name: 'PRUEBA LIGA BETA' }).returning('id');
    const SUP_A = sa.id ?? sa;
    const SUP_B = sb.id ?? sb;
    const antes = Number((await trx.raw(`SELECT count(*)::int n FROM commercial.promo_agreements WHERE tenant_id = ? AND deleted_at IS NULL`, [TENANT])).rows[0].n);
    /** Un MKTN001 de prueba (el módulo de Mercadotecnia no tiene alta en pantalla: se arma con sus CHECK). */
    const mktn = async ({ status, folio = null, supplier_id = null, proveedor, fecha, borrado = false }) => {
      const autorizado = status !== 'borrador' && status !== 'cancelado';
      const [p] = await trx('commercial.promo_agreements').insert({
        tenant_id: TENANT, empresa: 'MEGA DULCES', proveedor, supplier_id, fecha_negociacion: fecha, vigencia_desde: fecha,
        vigencia_hasta_texto: 'HASTA AGOTAR', mecanica: `Prueba: 3x2 en la línea ${proveedor}`, recurso: 'cedis_nota_credito',
        status, folio, authorized_at: autorizado ? trx.fn.now() : null, authorized_by: autorizado ? ANA : null,
        deleted_at: borrado ? trx.fn.now() : null,
      }).returning('id');
      return p.id ?? p;
    };
    const P1 = await mktn({ status: 'autorizado', folio: 'PQ3102-1', supplier_id: SUP_A, proveedor: 'DULCERIA ALFA', fecha: sumar(hoy, -20) });
    const P2 = await mktn({ status: 'borrador', proveedor: 'ALFA (texto libre)', fecha: sumar(hoy, -2) });
    const P3 = await mktn({ status: 'autorizado', folio: 'PQ3102-3', supplier_id: SUP_B, proveedor: 'BETA', fecha: sumar(hoy, -1) });
    const P4 = await mktn({ status: 'cancelado', folio: 'PQ3102-4', proveedor: 'ALFA cancelado', fecha: sumar(hoy, -3) });
    const P5 = await mktn({ status: 'borrador', proveedor: 'ALFA borrado', fecha: sumar(hoy, -4), borrado: true });
    const P6 = await mktn({ status: 'vigente', folio: 'PQ3102-6', proveedor: 'ALFA del plan', fecha: sumar(hoy, -5) });

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq3102_ana' };
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const svc = new SA.SupplierAgreementsService(run, ctx);
    const citas = new SC.SupplierMeetingsService(run, ctx);
    const revision = new SR.SupplierReviewsService(run, ctx, undefined);
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : (e.code || 'crudo')} ${e.message}`;
      }
    };
    const fila = async (id) => (await trx.raw(`SELECT promo_agreement_id::text p, promo_linked_by::text b, promo_linked_at::text t, area
      FROM commercial.supplier_agreements WHERE id = ?`, [id])).rows[0];
    const enLista = async (id) => { const l = await svc.lista(); return [...l.abiertos.acuerdos, ...l.cerrados.acuerdos].find((a) => a.id === id); };

    // La reunión con ALFA (realizada) y sus acuerdos, con los servicios REALES.
    const reunion = (kind, date, start_time = '10:00', end_time = '11:00') => citas.agendar(ana, {
      supplier_code: 'PQ3102A', kind, date, start_time, end_time, mode: 'in_person', location: null, topics: ['Promociones'],
      work_plan_year: kind === 'work_plan' ? anio : null,
      participants: [{ side: 'internal', user_id: ANA, area: 'compras' }, { side: 'internal', user_id: LUIS, area: 'marketing' }],
    });
    const R = (await reunion('executive', sumar(hoy, -3))).id;
    await citas.minuta(ana, R, { minutes: 'Se pactaron promociones de diciembre.' });
    const vence = sumar(hoy, 10);
    // El payload que manda la pantalla al capturar.
    const AM = (await svc.capturar(ana, R, { area: 'marketing', description: 'Exhibición con 3x2 en diciembre', due_date: vence, assigned_to: LUIS })).id;
    const AM2 = (await svc.capturar(ana, R, { area: 'marketing', description: 'Folleto de Navidad', due_date: vence, assigned_to: LUIS })).id;
    const AC = (await svc.capturar(ana, R, { area: 'compras', description: 'Revisar el precio de lista', due_date: vence, assigned_to: ANA })).id;
    const AX = (await svc.capturar(ana, R, { area: 'marketing', description: 'Degustación (se cayó)', due_date: vence, assigned_to: LUIS })).id;
    await svc.cancelar(ana, AX, { note: 'El proveedor no la pagó' });
    // El plan de trabajo del año, con un acuerdo de Mercadotecnia que ya cumple P6.
    const RP = (await reunion('work_plan', sumar(hoy, -1), '12:00', '13:00')).id;
    await citas.minuta(ana, RP, { minutes: 'Plan del año.' });
    const AP = (await svc.capturar(ana, RP, { area: 'marketing', description: 'Una promoción por trimestre', due_date: vence, assigned_to: LUIS })).id;
    await svc.ligar(ana, AP, { promo_agreement_id: P6 });

    // 1. Antes de ligar.
    check('lista · el acuerdo de Mercadotecnia sin liga trae mktn001 = null', (await enLista(AM))?.mktn001 === null, (await enLista(AM))?.mktn001);
    const L0 = await svc.liga(AM);
    const ids0 = L0.candidatos.mktn.map((m) => m.id);
    check('para elegir · se puede ligar (no_se_liga = null) y no hay liga', L0.no_se_liga === null && L0.ligado === null, L0.no_se_liga);
    check('para elegir · el del MISMO proveedor (P1) primero y el que sólo trae el texto (P2) después',
      ids0.indexOf(P1) === 0 && ids0.indexOf(P2) > 0, ids0);
    check('para elegir · P1 dice mismo proveedor; P2 no lo sabe (null)',
      L0.candidatos.mktn.find((m) => m.id === P1)?.mismo_proveedor === true && L0.candidatos.mktn.find((m) => m.id === P2)?.mismo_proveedor === null);
    check('para elegir · NO ofrece el de otro proveedor, el cancelado, el borrado ni el que ya cumple otro acuerdo',
      ![P3, P4, P5, P6].some((p) => ids0.includes(p)), ids0);
    check('para elegir · los cuenta por su razón (otro proveedor, cancelados, de otro acuerdo: al menos 1 cada uno)',
      L0.fuera.otro_proveedor >= 1 && L0.fuera.cancelados >= 1 && L0.fuera.de_otro_acuerdo >= 1, L0.fuera);
    check('para elegir · en_la_suite = los de antes + 5 (el borrado no cuenta)', L0.en_la_suite === antes + 5, { antes, en_la_suite: L0.en_la_suite });
    check('para elegir · el total dice cuántos hay aunque la lista se tope', L0.candidatos.total === L0.candidatos.mktn.length && L0.candidatos.tope === 200);

    // 2. Ligar, con el payload de la pantalla.
    const r1 = await rechazo(() => svc.ligar(ana, AM, { promo_agreement_id: P1 }));
    const f1 = await fila(AM);
    check('ligar · ok; quedan el MKTN001, quién (Ana) y cuándo', r1 === 'ok' && f1.p === P1 && f1.b === ANA && !!f1.t, { r1, f1 });
    const v1 = await enLista(AM);
    check('lista · trae su MKTN001 con folio, estado, mismo proveedor y quién lo ligó',
      v1?.mktn001?.folio === 'PQ3102-1' && v1.mktn001.status === 'autorizado' && v1.mktn001.mismo_proveedor === true
        && v1.mktn001.linked_by === 'Prueba Ana Compras' && /T.*Z$/.test(v1.mktn001.linked_at) && v1.mktn001.borrado === false, v1?.mktn001);
    const deR = await svc.deReunion(R);
    check('la reunión (Citas) · el acuerdo trae su MKTN001', deR.acuerdos.find((a) => a.id === AM)?.mktn001?.id === P1);
    // Lo liga otra persona: si reescribiera, cambiaría quién (el `now()` de la transacción no cambia, no sirve de testigo).
    const r2 = await rechazo(() => svc.ligar({ userId: LUIS, username: 'pq3102_luis' }, AM, { promo_agreement_id: P1.toUpperCase() }));
    check('ligar dos veces al mismo (otra persona) · ok y no reescribe quién', r2 === 'ok' && (await fila(AM)).b === ANA, { r2, f: await fila(AM) });
    const L1 = await svc.liga(AM);
    check('para elegir · con la liga hecha la trae y ya no ofrece candidatos', L1.ligado?.id === P1 && L1.candidatos.mktn.length === 0);

    // 3. Negativas, sin guardar nada.
    const neg = async (desc, f, esperado, id = AM2) => {
      const antesF = await fila(id);
      const r = await rechazo(f);
      const despues = await fila(id);
      check(`${desc} → ${esperado}`, r.startsWith(esperado) && JSON.stringify(antesF) === JSON.stringify(despues), r);
    };
    await neg('otro MKTN001 a un acuerdo ya ligado', () => svc.ligar(ana, AM, { promo_agreement_id: P2 }), '409 Este acuerdo ya está ligado a otro MKTN001', AM);
    await neg('el MKTN001 que ya cumple otro acuerdo', () => svc.ligar(ana, AM2, { promo_agreement_id: P1 }), '409 Ese MKTN001 ya cumple otro acuerdo');
    await neg('acuerdo de Compras', () => svc.ligar(ana, AC, { promo_agreement_id: P2 }), '409 Sólo un acuerdo de Mercadotecnia', AC);
    await neg('acuerdo cancelado', () => svc.ligar(ana, AX, { promo_agreement_id: P2 }), '409 El acuerdo está cancelado', AX);
    await neg('MKTN001 de otro proveedor', () => svc.ligar(ana, AM2, { promo_agreement_id: P3 }), '409 Ese MKTN001 es de otro proveedor');
    await neg('MKTN001 cancelado', () => svc.ligar(ana, AM2, { promo_agreement_id: P4 }), '409 Ese MKTN001 está cancelado');
    await neg('MKTN001 borrado', () => svc.ligar(ana, AM2, { promo_agreement_id: P5 }), '404 Ese MKTN001 ya no existe');
    await neg('MKTN001 inexistente', () => svc.ligar(ana, AM2, { promo_agreement_id: '11111111-1111-4111-8111-111111111111' }), '404 Ese MKTN001 no existe');
    await neg('sin elegir', () => svc.ligar(ana, AM2, { promo_agreement_id: '' }), '400 Elige el MKTN001');
    await neg('editar el área del ligado', () => svc.editar(ana, AM, { area: 'compras', description: 'Exhibición con 3x2 en diciembre', due_date: vence, assigned_to: LUIS }),
      '400 Este acuerdo está ligado a su MKTN001', AM);
    const reditar = await rechazo(() => svc.editar(ana, AM, { area: 'marketing', description: 'Exhibición con 3x2 en diciembre y cabecera', due_date: vence, assigned_to: LUIS }));
    check('editar el ligado sin cambiarle el área · ok y la liga sigue', reditar === 'ok' && (await fila(AM)).p === P1, reditar);

    // 4. La base, última palabra (escribiendo directo, como app_runtime).
    const dArea = await rechazo(() => trx.raw(`UPDATE commercial.supplier_agreements SET area = 'compras' WHERE id = ?`, [AM]));
    check('base · CHECK: un ligado no deja de ser de Mercadotecnia (23514)', dArea.startsWith('23514'), dArea);
    const dUnico = await rechazo(() => trx.raw(`UPDATE commercial.supplier_agreements SET promo_agreement_id = ?, promo_linked_by = ?, promo_linked_at = now() WHERE id = ?`, [P1, ANA, AM2]));
    check('base · índice único: un MKTN001 cumple a lo más un acuerdo (23505)', dUnico.startsWith('23505'), dUnico);
    const dQuien = await rechazo(() => trx.raw(`UPDATE commercial.supplier_agreements SET promo_agreement_id = ? WHERE id = ?`, [P2, AM2]));
    check('base · CHECK: una liga sin quién ni cuándo no entra (23514)', dQuien.startsWith('23514'), dQuien);

    // 6. La ficha de Revisión: P2 sólo trae el texto, pero cumple un acuerdo de ALFA → cuenta como suyo.
    const F0 = await revision.ficha('PQ3102A');
    await svc.ligar(ana, AM2, { promo_agreement_id: P2 });
    const F1 = await revision.ficha('PQ3102A');
    check('Revisión · el MKTN001 sin clave cuenta como del proveedor al ligarlo a un acuerdo suyo (+1)',
      F0.mercadotecnia.measured && F1.mercadotecnia.measured && F1.mercadotecnia.acuerdos === F0.mercadotecnia.acuerdos + 1, { antes: F0.mercadotecnia, despues: F1.mercadotecnia });
    check('Revisión · ALFA: P1 (por su clave), P2 y P6 (por sus acuerdos) = 3; en toda la Suite no cuenta el borrado',
      F1.mercadotecnia.acuerdos === 3 && F1.mercadotecnia.en_la_suite === antes + 5, F1.mercadotecnia);
    const FB = await revision.ficha('PQ3102B');
    check('Revisión · BETA: el suyo por clave (P3) = 1', FB.mercadotecnia.measured && FB.mercadotecnia.acuerdos === 1, FB.mercadotecnia);

    // 7. El plan de trabajo: cuántos de sus acuerdos de Mercadotecnia tienen su MKTN001.
    const PL = await svc.planes(anio);
    check('plan · lo dice: «De 1 acuerdo de Mercadotecnia en los planes de AAAA, 1 tiene su MKTN001 ligado»',
      PL.mercadotecnia.measured === false && PL.mercadotecnia.note.includes(`De 1 acuerdo de Mercadotecnia en los planes de ${anio}, 1 tiene su MKTN001 ligado`), PL.mercadotecnia.note);

    // 5. Mercadotecnia borra (borrado suave) el MKTN001 ligado: la liga se conserva y lo dice.
    await trx.raw(`UPDATE commercial.promo_agreements SET deleted_at = now() WHERE id = ?`, [P1]);
    const vB = await enLista(AM);
    check('borrado en Mercadotecnia · la liga se conserva y dice borrado', vB?.mktn001?.id === P1 && vB.mktn001.borrado === true, vB?.mktn001);

    // 8. Quitar la liga.
    const q1 = await rechazo(() => svc.quitarLiga(ana, AM));
    const fq = await fila(AM);
    check('quitar · ok; sin MKTN001, sin quién ni cuándo', q1 === 'ok' && fq.p === null && fq.b === null && fq.t === null, { q1, fq });
    check('quitar · la lista vuelve a mktn001 = null', (await enLista(AM))?.mktn001 === null);
    const q2 = await rechazo(() => svc.quitarLiga(ana, AM));
    check('quitar otra vez → 409', q2.startsWith('409 El acuerdo no está ligado'), q2);
    const L2 = await svc.liga(AC);
    check('para elegir · el de Compras dice por qué no se liga y no ofrece nada', L2.no_se_liga === 'Sólo un acuerdo de Mercadotecnia se liga a un MKTN001.' && L2.candidatos.mktn.length === 0);

    // 9. RLS: otro tenant.
    const otro = new SA.SupplierAgreementsService(run, { requireTenantId: () => OTRO });
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const rOtro = await rechazo(() => otro.liga(AM2));
    check('otro tenant · el acuerdo no existe (404)', rOtro.startsWith('404'), rOtro);
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  } finally {
    if (!trx.isCompleted()) await trx.rollback();
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko ? 1 : 0);
});
