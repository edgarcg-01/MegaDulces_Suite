#!/usr/bin/env node
/**
 * [PQ.3.11] Acuerdos · el plan de trabajo anual · C2 — `GET compras/proveedores/acuerdos/plan?anio=` contra Postgres real:
 * el servicio y el repositorio REALES (ts-node) como `app_runtime` con el tenant puesto.
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 *  1. **A quién se le debe (DC53)**: el conjunto «debe plan» = el 80 % de la Revisión, leído de la MISMA API de la Revisión
 *     (un solo cálculo del 80 %, no dos), con OC sembradas en `kepler_ods.kdm1`.
 *  2. **Qué cuenta (DC54)**: el avance lleva SÓLO los acuerdos de las reuniones de plan de ESE año; el de una revisión no
 *     entra, ni la reunión de plan del año siguiente; la cancelada no hace plan.
 *  3. La situación (hecho · agendado · sin plan), el avance (cumplidos, cancelados, abiertos, vencidos) y por área, el
 *     orden (lo que falta primero), los conteos y los años que se ofrecen.
 *  4. Sin la compra medida: nadie «falta» y se dice por qué; los que tienen plan se ven igual.
 *  5. Año fuera de rango o mal formado → 400. RLS: con otro tenant no aparece nada de esto.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas de Citas, Acuerdos y la periodicidad
 * (migraciones 20261125203927, 20261126232231 y 20261129193857 sin aplicar) sale con 2 = NO MEDIDO, nunca ✔.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-11-plan-de-trabajo-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SA;
let SR;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SA = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-agreements/supplier-agreements.service.ts'));
  SR = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.service.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';
const PRUEBA = ['PQ311A', 'PQ311B', 'PQ311C', 'PQ311D', 'PQ311E'];

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};

correr(async () => {
  console.log('\n[PQ.3.11] Acuerdos · el plan de trabajo anual — la API contra Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL
                                    AND to_regclass('commercial.supplier_agreements') IS NOT NULL
                                    AND to_regclass('commercial.supplier_review_cadence') IS NOT NULL
                                    AND to_regclass('commercial.v_purchase_calendar_proposal') IS NOT NULL
                                    AND to_regclass('analytics.erp_purchase_orders') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan supplier_meetings / supplier_agreements / supplier_review_cadence / v_purchase_calendar_proposal / erp_purchase_orders (migraciones sin aplicar)'); return; }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { hoy } = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS hoy`)).rows[0];
    const Y = Number(hoy.slice(0, 4));
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

    // ── Lo que hay (como dueño): una persona, cinco proveedores, sus OC en Kepler, reuniones y acuerdos ─────────────
    await trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name: 'pq311_agenda', permissions: { COMPRAS_CITAS_AGENDAR: true } });
    const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username: 'pq311_ana', nombre: 'Prueba Ana Compras', role_name: 'pq311_agenda', activo: true, password_hash: '!sin-acceso-prueba' }).returning('id');
    const ANA = u.id ?? u;
    for (const code of PRUEBA) await trx('catalog.suppliers').insert({ tenant_id: TENANT, code, name: `PRUEBA PLAN ${code.slice(-1)}`, activo: true });
    // A y B pesan muchísimo (entran al 80 %); C, D y E casi nada.
    const oc = [['PQ311A', -10, 5e8], ['PQ311B', -20, 4e8], ['PQ311C', -15, 1], ['PQ311D', -15, 1], ['PQ311E', -15, 1]];
    await trx('kepler_ods.kdm1').insert(oc.map(([prov, dias, monto], i) => ({
      sucursal: '02', c1: '02', c2: 'X', c3: 'A', c4: 35, c5: 0, c6: `PQ311-${String(i + 1).padStart(4, '0')}`,
      c9: `${sumar(hoy, dias)} 12:00:00`, c10: prov, c32: `PRUEBA PLAN ${prov.slice(-1)}`, c16: monto, c43: 'F',
    })));
    const reunion = async (code, kind, status, inicioSql, anio = null) => (await trx.raw(`
      INSERT INTO commercial.supplier_meetings (tenant_id, supplier_code, kind, status, starts_at, ends_at, mode, organizer_user_id,
        minutes, minutes_by, minutes_at, cancelled_reason, cancelled_by, cancelled_at, work_plan_year, created_by)
      SELECT ?, ?, ?, ?, s, s + interval '1 hour', 'in_person', ?,
             CASE WHEN ? = 'held' THEN 'Se pactó el plan del año.' END, CASE WHEN ? = 'held' THEN ?::text END, CASE WHEN ? = 'held' THEN s + interval '2 hours' END,
             CASE WHEN ? = 'cancelled' THEN 'No se pudo' END, CASE WHEN ? = 'cancelled' THEN ?::text END, CASE WHEN ? = 'cancelled' THEN now() END, ?, 'prueba'
        FROM (SELECT (${inicioSql})::timestamptz AS s) x
      RETURNING id::text AS id`,
    [TENANT, code, kind, status, ANA, status, status, ANA, status, status, status, ANA, status, anio])).rows[0].id;
    const A_PLAN = await reunion('PQ311A', 'work_plan', 'held', `now() - interval '2 days'`, Y);
    const A_REV = await reunion('PQ311A', 'business_review', 'held', `now() - interval '3 days'`);
    await reunion('PQ311A', 'work_plan', 'scheduled', `now() + interval '20 days'`, Y + 1);
    await reunion('PQ311A', 'work_plan', 'cancelled', `now() + interval '10 days'`, Y); // cancelada: no entra a sus reuniones
    await reunion('PQ311D', 'work_plan', 'scheduled', `now() + interval '5 days'`, Y);
    await reunion('PQ311E', 'work_plan', 'cancelled', `now() + interval '6 days'`, Y);
    const acuerdo = (meeting, area, status, due, contacto = null) => trx.raw(`INSERT INTO commercial.supplier_agreements (tenant_id, meeting_id, area,
        description, supplier_contact, assigned_to, assigned_by, due_date, status, closed_at, closed_by, closing_note, created_by)
      VALUES (?, ?, ?, 'Acuerdo de prueba', ?, ?, ?, ?, ?, ?, ?, ?, 'prueba')`,
    [TENANT, meeting, area, contacto, ANA, ANA, due, status, ['done', 'cancelled'].includes(status) ? new Date().toISOString() : null,
      ['done', 'cancelled'].includes(status) ? ANA : null, ['done', 'cancelled'].includes(status) ? 'Listo' : null]);
    await acuerdo(A_PLAN, 'marketing', 'done', sumar(hoy, 3));
    await acuerdo(A_PLAN, 'compras', 'pending', sumar(hoy, -1)); // vencido
    await acuerdo(A_PLAN, 'supplier', 'cancelled', sumar(hoy, 9), 'Ejecutivo de prueba');
    await acuerdo(A_REV, 'compras', 'pending', sumar(hoy, -5)); // de una revisión: NO es del plan (DC54)

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const svc = new SA.SupplierAgreementsService(run, ctx);
    const rev = new SR.SupplierReviewsService(run, ctx);
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : 'crudo'} ${e.message}`;
      }
    };

    // 1. El 80 %: el mismo de la Revisión.
    const P = await svc.planes(String(Y));
    const L = await rev.lista();
    const pesanRev = new Set(L.proveedores.filter((p) => p.origen === 'peso' && p.periodo === 'quarter').map((p) => p.supplier_code));
    const deben = new Set(P.planes.filter((p) => p.debe_plan).map((p) => p.supplier_code));
    check('«debe plan» = el 80 % de la Revisión (la misma API, un solo cálculo)', deben.size === pesanRev.size && [...deben].every((c) => pesanRev.has(c)),
      { deben: [...deben], revision: [...pesanRev] });
    check('A y B pesan (están en el 80 %); C, D y E no', deben.has('PQ311A') && deben.has('PQ311B') && !deben.has('PQ311C') && !deben.has('PQ311D') && !deben.has('PQ311E'));

    const de = (code) => P.planes.find((p) => p.supplier_code === code);
    const A = de('PQ311A');
    check('A: plan HECHO con su reunión de ESTE año (ni la del siguiente ni la cancelada)', A?.situacion === 'hecho' && A.reuniones.length === 1 && A.reuniones[0].id === A_PLAN, A && { s: A.situacion, r: A.reuniones });
    check('A: el avance cuenta SÓLO los acuerdos de su reunión de plan (3), no el de la revisión (DC54)',
      A?.acuerdos.length === 3 && A.acuerdos.every((x) => x.meeting_id === A_PLAN), A?.acuerdos.map((x) => x.meeting_id));
    check('A: 1 cumplido, 1 cancelado, 1 abierto y vencido', JSON.stringify(A?.avance) === JSON.stringify({ total: 3, cumplidos: 1, cancelados: 1, abiertos: 1, vencidos: 1 }), A?.avance);
    check('A: por área, en el orden del contrato (compras, marketing, proveedor)', A?.por_area.map((x) => `${x.area}:${x.total}/${x.vencidos}`).join() === 'compras:1/1,marketing:1/0,supplier:1/0', A?.por_area);
    check('A: lo abierto primero en sus acuerdos', A?.acuerdos[0].status === 'pending', A?.acuerdos.map((x) => x.status));
    const B = de('PQ311B');
    check('B: se le debe y no tiene plan → «sin plan», con avance en ceros', B?.debe_plan === true && B.situacion === 'sin_plan' && B.avance.total === 0 && B.reuniones.length === 0, B);
    const D = de('PQ311D');
    check('D: no se le debe pero tiene plan agendado → aparece, sin contar como faltante', D?.debe_plan === false && D.situacion === 'agendado', D);
    check('E (sólo una reunión de plan CANCELADA) y C (nada) no aparecen', !de('PQ311E') && !de('PQ311C'));
    const orden = P.planes.map((p) => p.supplier_code).filter((c) => PRUEBA.includes(c));
    check('el orden: lo que falta primero (B), luego lo atrasado (A, con un vencido), luego lo agendado (D)', orden.join() === 'PQ311B,PQ311A,PQ311D', orden);
    const sinPlanDeben = P.planes.filter((p) => p.debe_plan && p.situacion === 'sin_plan').length;
    check('los conteos salen de las filas (deben, faltan, con plan, con vencidos)',
      P.conteos.deben === deben.size && P.conteos.faltan === sinPlanDeben
      && P.conteos.con_plan === P.planes.filter((p) => p.situacion !== 'sin_plan').length
      && P.conteos.con_vencidos === P.planes.filter((p) => p.avance.vencidos > 0).length, P.conteos);
    check(`los años: el en curso, el siguiente (y los que tienen plan) → ${Y}, ${Y + 1}`, P.anio === Y && P.anios.includes(Y) && P.anios.includes(Y + 1), P.anios);
    check('la liga con MKTN001 se DECLARA (DC46), nunca en cero', P.mercadotecnia.measured === false && /MKTN001/.test(P.mercadotecnia.note));
    check('sin año pedido, el en curso', (await svc.planes(undefined)).anio === Y);

    // 2. El año siguiente: A sólo tiene su reunión agendada; D no se le debe ni tiene plan → no está.
    const P2 = await svc.planes(String(Y + 1));
    const A2 = P2.planes.find((p) => p.supplier_code === 'PQ311A');
    check(`${Y + 1}: A agendado, sin acuerdos (los del ${Y} no cuentan)`, A2?.situacion === 'agendado' && A2.avance.total === 0, A2);
    check(`${Y + 1}: B sigue faltando; D no aparece`, P2.planes.some((p) => p.supplier_code === 'PQ311B' && p.situacion === 'sin_plan') && !P2.planes.some((p) => p.supplier_code === 'PQ311D'));

    // 3. Años inválidos.
    check('año fuera de rango (2024) o mal formado → 400', /^400 /.test(await rechazo(() => svc.planes('2024')))
      && /^400 /.test(await rechazo(() => svc.planes('abc'))) && /^400 /.test(await rechazo(() => svc.planes('2026.5'))));

    // 4. Sin la compra medida: nadie falta y se dice; los que tienen plan se ven.
    await trx.raw('RESET ROLE');
    const k = (await trx.raw(`SELECT c.relkind::text AS k FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'analytics' AND c.relname = 'erp_purchase_orders'`)).rows[0].k;
    const verbo = k === 'v' ? 'VIEW' : k === 'm' ? 'MATERIALIZED VIEW' : 'TABLE';
    await trx.raw(`ALTER ${verbo} analytics.erp_purchase_orders RENAME TO erp_purchase_orders__fuera_pq311`);
    await trx.raw('SET LOCAL ROLE app_runtime');
    const P3 = await svc.planes(String(Y));
    check('sin la compra medida: el peso se declara y NADIE falta', P3.peso.measured === false && /No se pudo leer la compra/.test(P3.peso.note) && P3.conteos.faltan === 0 && P3.conteos.deben === 0, P3.peso);
    check('…y los que tienen plan se ven igual (A hecho, D agendado)', P3.planes.some((p) => p.supplier_code === 'PQ311A' && p.situacion === 'hecho') && P3.planes.some((p) => p.supplier_code === 'PQ311D'));
    await trx.raw('RESET ROLE');
    await trx.raw(`ALTER ${verbo} analytics.erp_purchase_orders__fuera_pq311 RENAME TO erp_purchase_orders`);
    await trx.raw('SET LOCAL ROLE app_runtime');

    // 5. RLS: con otro tenant no se ve nada de esto.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const otro = new SA.SupplierAgreementsService(run, { requireTenantId: () => OTRO });
    const PO = await otro.planes(String(Y));
    check('con otro tenant, ninguno de los proveedores ni planes de prueba', !PO.planes.some((p) => PRUEBA.includes(p.supplier_code)), PO.planes.map((p) => p.supplier_code));
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  } finally {
    await trx.rollback().catch(() => undefined);
    await knex.destroy();
  }
  console.log(`\n${ok} ✓ · ${ko} ✗`);
  if (ko) process.exitCode = 1;
});
