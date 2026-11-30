#!/usr/bin/env node
/**
 * [PQ.3.9] Revisión · C2 — la API de la revisión de negocio contra Postgres real: el repositorio y el servicio REALES
 * (ts-node) como `app_runtime` con el tenant puesto, con el payload de la pantalla (regla 13).
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 *  1. **El peso (DC10) con la consulta REAL**: OC sembradas en `kepler_ods.kdm1` (una cancelada enorme que NO cuenta);
 *     el conjunto «trimestral por peso» de la lista = el 80 % calculado aquí, aparte, con SQL directo sobre
 *     `analytics.erp_purchase_orders`.
 *  2. **La periodicidad que manda**: fijada semestral, fijada «a pedido» aunque pese, fijada trimestral para una clave
 *     fuera del universo (aparece igual); sin fijada, el peso.
 *  3. **La situación en el periodo de CALENDARIO** (DC47), con reuniones `business_review`: hecha (y la del trimestre
 *     pasado no cuenta), agendada, pasó sin minuta (la cancelada no cuenta), por programar; una cita con EJECUTIVO no es
 *     revisión; a pedido no lleva situación pero sí su última y su próxima.
 *  4. El orden (lo que falta primero; sin situación al final), los conteos = las filas, y el periodo en curso.
 *  5. Fijar / cambiar / quitar (con fecha) y volver a fijar: UNA viva siempre; 5 negativas sin guardar (clave que no
 *     está en el catálogo 404, clave mal formada, periodo desconocido, nota de más, quitar con nota).
 *  6. La ficha: compra mes a mes = su total (la cancelada fuera, con impuestos), la historia sin huecos y la tendencia
 *     declarada; reuniones, acuerdos abiertos y vencidos, reglas, plazo pactado, Mercadotecnia, tiempo de entrega
 *     declarado; el surtido declarado si la matvista no existe. La cartera por el puerto: con saldo, «no es acreedor»,
 *     el puerto que falla y SIN puerto → declarada, nunca cero. Ficha de una clave inexistente 404, mal formada 400.
 *  7. RLS: con otro tenant no aparece nada de esto y fijar da 404.
 *  8. `design:paramtypes` del servicio (lo que Nest inyecta, #414), con el puerto opcional por su token.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas. ⚠️ Sin las tablas (migraciones 20261125203927,
 * 20261126232231 y 20261129193857 sin aplicar) sale con 2 = NO MEDIDO, nunca ✔.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-9-revision-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SR;
let D;
let C;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SR = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.service.ts'));
  D = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.domain.ts'));
  C = require(path.join(RAIZ, 'libs/contracts/src/index.ts'));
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
  console.log('\n[PQ.3.9] Revisión · la API de la revisión de negocio — Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('commercial.supplier_meetings') IS NOT NULL
                                    AND to_regclass('commercial.supplier_agreements') IS NOT NULL
                                    AND to_regclass('commercial.supplier_review_cadence') IS NOT NULL
                                    AND to_regclass('commercial.v_purchase_calendar_proposal') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('faltan supplier_meetings / supplier_agreements / supplier_review_cadence / v_purchase_calendar_proposal (migraciones sin aplicar)'); return; }

  // 8. Lo que Nest inyecta: el `design:paramtypes` que emite TypeScript, y el token del puerto opcional.
  const tipos = (Reflect.getMetadata('design:paramtypes', SR.SupplierReviewsService) || []).map((t) => t && t.name);
  const tokens = Reflect.getMetadata('self:paramtypes', SR.SupplierReviewsService) || [];
  const opcionales = Reflect.getMetadata('optional:paramtypes', SR.SupplierReviewsService) || [];
  check('design:paramtypes = [TenantKnexService, TenantContextService, …] y el 3º es el puerto opcional SUPPLIER_BALANCE_PORT',
    tipos[0] === 'TenantKnexService' && tipos[1] === 'TenantContextService' && tipos.length === 3
    && tokens.some((t) => t.index === 2 && t.param === 'SUPPLIER_BALANCE_PORT') && opcionales.includes(2),
    { tipos, tokens, opcionales });

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { hoy, ahora } = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS hoy,
      to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ahora`)).rows[0];
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const T = D.periodoQueContiene('quarter', hoy);

    // ── Lo que hay antes (como dueño): una persona, proveedores, OC en Kepler y reuniones ──────────────────────────
    await trx('identity.role_permissions').insert({ tenant_id: TENANT, role_name: 'pq39_agenda', permissions: { COMPRAS_CITAS_AGENDAR: true } });
    const [u] = await trx('identity.users').insert({ tenant_id: TENANT, username: 'pq39_ana', nombre: 'Prueba Ana Compras', role_name: 'pq39_agenda', activo: true, password_hash: '!sin-acceso-prueba' }).returning('id');
    const ANA = u.id ?? u;
    const PROV = { PQ39A: 'PRUEBA REVISION ALFA', PQ39B: 'PRUEBA REVISION BETA', PQ39C: 'PRUEBA REVISION GAMA', PQ39D: 'PRUEBA REVISION DELTA', PQ39E: 'PRUEBA REVISION EPSILON', PQ39F: 'PRUEBA REVISION ZETA' };
    for (const [code, name] of Object.entries(PROV)) await trx('catalog.suppliers').insert({ tenant_id: TENANT, code, name, activo: true });
    // OC (X-A-35) en la sucursal 02: A y D pesan mucho; B, C y F casi nada; E no tiene OC (no está en el universo).
    const oc = [['PQ39A', -10, 5e8, 'F'], ['PQ39A', -40, 5e8, 'F'], ['PQ39A', -70, 5e8, 'F'], ['PQ39A', -20, 9e9, 'C'],
      ['PQ39D', -15, 5e8, 'F'], ['PQ39B', -15, 1, 'F'], ['PQ39C', -15, 1, 'F'], ['PQ39F', -15, 1, 'F']];
    await trx('kepler_ods.kdm1').insert(oc.map(([prov, dias, monto, est], i) => ({
      sucursal: '02', c1: '02', c2: 'X', c3: 'A', c4: 35, c5: 0, c6: `PQ39-${String(i + 1).padStart(4, '0')}`,
      c9: `${sumar(hoy, dias)} 12:00:00`, c10: prov, c32: PROV[prov], c16: monto, c43: est,
    })));
    const reunion = async (code, kind, status, inicioSql, minutos = 60) => (await trx.raw(`
      INSERT INTO commercial.supplier_meetings (tenant_id, supplier_code, kind, status, starts_at, ends_at, mode, organizer_user_id,
        minutes, minutes_by, minutes_at, cancelled_reason, cancelled_by, cancelled_at, created_by)
      SELECT ?, ?, ?, ?, s, s + make_interval(mins => ?), 'in_person', ?,
             CASE WHEN ? = 'held' THEN 'Se revisaron los números.' END, CASE WHEN ? = 'held' THEN ?::text END, CASE WHEN ? = 'held' THEN s + interval '2 hours' END,
             CASE WHEN ? = 'cancelled' THEN 'No se pudo' END, CASE WHEN ? = 'cancelled' THEN ?::text END, CASE WHEN ? = 'cancelled' THEN now() END, 'prueba'
        FROM (SELECT (${inicioSql})::timestamptz AS s) x
      RETURNING id::text AS id, to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS starts_at`,
    [TENANT, code, kind, status, minutos, ANA, status, status, ANA, status, status, status, ANA, status])).rows[0];
    const A_HECHA = await reunion('PQ39A', 'business_review', 'held', `'${T.desde}T16:00:00Z'`);
    const A_VIEJA = await reunion('PQ39A', 'business_review', 'held', `'${sumar(T.desde, -10)}T16:00:00Z'`);
    const B_PROX = await reunion('PQ39B', 'business_review', 'scheduled', `now() + interval '1 minute'`);
    await reunion('PQ39B', 'executive', 'held', `now() - interval '3 hours'`); // cita con ejecutivo: no es revisión
    const C_SIN = await reunion('PQ39C', 'business_review', 'scheduled', `now() - interval '3 hours'`);
    await reunion('PQ39C', 'business_review', 'cancelled', `now() + interval '2 hours'`);
    const D_HECHA = await reunion('PQ39D', 'business_review', 'held', `now() - interval '5 hours'`);
    const F_PROX = await reunion('PQ39F', 'business_review', 'to_confirm', `now() + interval '1 minute'`);
    // Acuerdos de A: uno abierto vencido (ayer) y uno cumplido.
    const acuerdo = (status, due) => trx.raw(`INSERT INTO commercial.supplier_agreements (tenant_id, meeting_id, area, description, assigned_to, assigned_by,
        due_date, status, closed_at, closed_by, closing_note, created_by)
      VALUES (?, ?, 'compras', 'Mandar la lista de precios', ?, ?, ?, ?, ?, ?, ?, 'prueba')`,
    [TENANT, A_HECHA.id, ANA, ANA, due, status, status === 'done' ? new Date().toISOString() : null, status === 'done' ? ANA : null, status === 'done' ? 'Listo' : null]);
    await acuerdo('pending', sumar(hoy, -1));
    await acuerdo('pending', hoy); // vence HOY: abierto, no vencido (día de México)
    await acuerdo('done', sumar(hoy, 3));

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const ana = { userId: ANA, username: 'pq39_ana' };
    const run = { run: (fn) => fn(trx) };
    const ctx = { requireTenantId: () => TENANT };
    const SALDO = { pendiente: 1500.5, vencido: 300, pagos_sin_aplicar: 100, saldo: 1400.5, programado: 800, documentos_pendientes: 3, al: hoy };
    const svc = new SR.SupplierReviewsService(run, ctx, { saldoDelProveedor: async (c) => (c === 'PQ39A' ? SALDO : null) });
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : 'crudo'} ${e.message}`;
      }
    };
    const vivas = async (code) => Number((await trx.raw(`SELECT count(*) n FROM commercial.supplier_review_cadence WHERE supplier_code = ? AND deleted_at IS NULL`, [code])).rows[0].n);

    // 5. Fijar, con el payload de la pantalla.
    const g1 = await svc.fijar(ana, 'PQ39C', { period: 'semester', note: '  Compra estable  ' });
    const g2 = await svc.fijar(ana, 'PQ39D', { period: 'on_request', note: null });
    const g3 = await svc.fijar(ana, 'PQ39E', { period: 'quarter' });
    const g4 = await svc.fijar(ana, 'PQ39F', { period: 'quarter' });
    check('fijar: regresa la fijada y la nota limpia', g1.fijada === 'semester' && g1.nota === 'Compra estable' && g2.fijada === 'on_request' && g3.fijada === 'quarter' && g4.fijada === 'quarter', [g1, g2, g3, g4]);
    const quienEscribio = (await trx.raw(`SELECT created_by, updated_by FROM commercial.supplier_review_cadence WHERE supplier_code = 'PQ39C' AND deleted_at IS NULL`)).rows[0];
    check('queda quién la fijó', quienEscribio.created_by === ANA && quienEscribio.updated_by === ANA, quienEscribio);
    const antes = Number((await trx.raw(`SELECT count(*) n FROM commercial.supplier_review_cadence`)).rows[0].n);
    const n1 = await rechazo(() => svc.fijar(ana, 'NOEXISTE39', { period: 'year' }));
    check('clave que no está en el catálogo: 404', /^404 La clave NOEXISTE39 no está en el catálogo/.test(n1), n1);
    const n2 = await rechazo(() => svc.fijar(ana, 'PQ 39', { period: 'year' }));
    check('clave mal formada: 400', /^400 La clave del proveedor no es válida/.test(n2), n2);
    const n3 = await rechazo(() => svc.fijar(ana, 'PQ39C', { period: 'monthly' }));
    check('periodo desconocido: 400', /^400 La periodicidad tiene que ser una de/.test(n3), n3);
    const n4 = await rechazo(() => svc.fijar(ana, 'PQ39C', { period: 'year', note: 'x'.repeat(C.MAX_NOTA_PERIODICIDAD + 1) }));
    check('nota de más: 400', /^400 La nota, máximo/.test(n4), n4);
    const n5 = await rechazo(() => svc.fijar(ana, 'PQ39C', { period: null, note: 'porque sí' }));
    check('quitar con nota: 400', /^400 Para volver a la regla del peso no hace falta nota/.test(n5), n5);
    check('…y ninguna guardó nada', Number((await trx.raw(`SELECT count(*) n FROM commercial.supplier_review_cadence`)).rows[0].n) === antes);
    // Cambiar, quitar y volver a fijar: siempre UNA viva.
    await svc.fijar(ana, 'PQ39C', { period: 'year' });
    const cambio = (await trx.raw(`SELECT period, note FROM commercial.supplier_review_cadence WHERE supplier_code = 'PQ39C' AND deleted_at IS NULL`)).rows[0];
    check('cambiar actualiza la misma (anual, sin nota) y sigue UNA viva', cambio.period === 'year' && cambio.note === null && (await vivas('PQ39C')) === 1, cambio);
    const q = await svc.fijar(ana, 'PQ39C', { period: null });
    const quitada = (await trx.raw(`SELECT count(*) FILTER (WHERE deleted_at IS NOT NULL AND deleted_by = ?)::int AS fechadas FROM commercial.supplier_review_cadence WHERE supplier_code = 'PQ39C'`, [ANA])).rows[0];
    check('quitar: la FECHA con quién (no la borra) y no queda viva', q.fijada === null && quitada.fechadas === 1 && (await vivas('PQ39C')) === 0, [q, quitada]);
    await svc.fijar(ana, 'PQ39C', { period: 'semester', note: 'Compra estable' });
    check('volver a fijar después de quitar: una viva nueva', (await vivas('PQ39C')) === 1);

    // 1–4. La lista.
    const L = await svc.lista();
    const fila = (c) => L.proveedores.find((p) => p.supplier_code === c);
    check('el periodo en curso es el trimestre de calendario de hoy, con sus días', L.periodos.quarter.desde === T.desde && L.periodos.quarter.hasta === T.hasta
      && L.periodos.quarter.dias_restantes === D.diasQueQuedan(hoy, T.hasta) && L.hoy === hoy, L.periodos.quarter);
    check('el peso se midió (umbral 80)', L.peso.measured === true && L.peso.umbral_pct === 80, L.peso);
    // El 80 %, aparte: SQL directo sobre la vista de OC, vivas y de 12 meses, en el universo de la vista PQ.3.1.
    const directo = (await trx.raw(`
      WITH u AS (SELECT supplier_code FROM commercial.v_purchase_calendar_proposal WHERE tenant_id = ?
                 UNION SELECT supplier_code FROM commercial.supplier_review_cadence WHERE tenant_id = ? AND deleted_at IS NULL),
           c AS (SELECT u.supplier_code, COALESCE(sum(o.monto) FILTER (WHERE o.estatus <> 'C'), 0)::float8 AS m
                   FROM u LEFT JOIN analytics.erp_purchase_orders o ON o.tenant_id = ? AND o.proveedor_code = u.supplier_code
                        AND o.doc_date > (?::date - 365) AND o.doc_date <= ?::date
                  GROUP BY 1)
      SELECT supplier_code, m FROM c ORDER BY m DESC, supplier_code`, [TENANT, TENANT, TENANT, hoy, hoy])).rows;
    const total = directo.reduce((a, x) => a + Math.max(0, x.m), 0);
    const esperado = new Set();
    let acum = 0;
    for (const x of directo) { if ((100 * acum) / total >= 80 || x.m <= 0) break; esperado.add(x.supplier_code); acum += x.m; }
    // La fijada gana sobre el peso: del 80 % se descuentan las que la gerencia fijó (D pesa y está fijada «a pedido»).
    const conFijada = new Set(L.proveedores.filter((p) => p.origen === 'fijada').map((p) => p.supplier_code));
    const esperadoPorPeso = new Set([...esperado].filter((x) => !conFijada.has(x)));
    const porPeso = new Set(L.proveedores.filter((p) => p.origen === 'peso' && p.periodo === 'quarter').map((p) => p.supplier_code));
    check('«trimestral por peso» de la lista = el 80 % calculado aparte con SQL directo, menos las fijadas', esperado.has('PQ39A') && esperado.has('PQ39D')
      && [...esperadoPorPeso].every((x) => porPeso.has(x)) && [...porPeso].every((x) => esperadoPorPeso.has(x)),
    { esperado: [...esperado], fijadas: [...conFijada], lista: [...porPeso] });
    const a = fila('PQ39A');
    const aDirecto = directo.find((x) => x.supplier_code === 'PQ39A');
    check('la OC cancelada NO cuenta en el peso (A pesa sus 1,500 millones vivos, no 10,500)', aDirecto.m === 1.5e9 && a.compra_pct === Math.round((1000 * 1.5e9) / total) / 10, [aDirecto, a.compra_pct]);
    check('A: por peso trimestral, HECHA en el trimestre con la de este trimestre (la del pasado no cuenta)', a.origen === 'peso' && a.periodo === 'quarter'
      && a.situacion === 'hecha' && a.reunion?.id === A_HECHA.id && a.ultima_hecha === A_HECHA.starts_at && a.acuerdos_abiertos === 2, a);
    const b = fila('PQ39B');
    check('B: casi no pesa → a pedido por peso, sin situación, con su próxima revisión (la cita con ejecutivo no cuenta)', b.origen === 'peso' && b.periodo === 'on_request'
      && b.situacion === null && b.proxima?.id === B_PROX.id && b.ultima_hecha === null, b);
    const c = fila('PQ39C');
    check('C: fijada semestral → pasó sin minuta (la cancelada no cuenta), con la nota de la gerencia', c.origen === 'fijada' && c.periodo === 'semester'
      && c.situacion === 'sin_minuta' && c.reunion?.id === C_SIN.id && c.nota === 'Compra estable' && c.proxima === null, c);
    const d = fila('PQ39D');
    check('D: pesa pero fijada «a pedido» → a pedido por fijada, sin situación, con su última hecha', d.origen === 'fijada' && d.periodo === 'on_request'
      && d.situacion === null && d.ultima_hecha === D_HECHA.starts_at && d.compra_pct > 0, d);
    const e = fila('PQ39E');
    check('E: fijada trimestral aunque no esté en el universo → aparece, por programar, peso 0', !!e && e.origen === 'fijada' && e.situacion === 'por_programar' && e.compra_pct === 0, e);
    const f = fila('PQ39F');
    check('F: fijada trimestral con una por confirmar → agendada, y es su próxima', f.situacion === 'agendada' && f.reunion?.id === F_PROX.id && f.proxima?.id === F_PROX.id, f);
    const ordenSit = L.proveedores.map((p) => (p.situacion === null ? 99 : C.SITUACIONES_REVISION.indexOf(p.situacion)));
    check('el orden: lo que falta primero (por programar › sin minuta › agendada › hecha) y sin situación al final', ordenSit.every((x, i) => i === 0 || ordenSit[i - 1] <= x), ordenSit);
    const cuenta = (s) => L.proveedores.filter((p) => p.situacion === s).length;
    check('los conteos son las filas', C.SITUACIONES_REVISION.every((s) => L.conteos[s] === cuenta(s))
      && L.conteos.a_pedido === L.proveedores.filter((p) => p.periodo === 'on_request').length && L.conteos.no_medido === 0, L.conteos);

    // 6. La ficha.
    const F = await svc.ficha('PQ39A');
    check('ficha: el proveedor es la misma fila de la lista', JSON.stringify(F.proveedor) === JSON.stringify(a), F.proveedor);
    const sumaMeses = F.compra.measured ? F.compra.por_mes.reduce((x, m) => x + m.monto, 0) : null;
    check('ficha · compra: con impuestos, 1,500 millones en 3 OC (la cancelada fuera) y la suma de los meses = el total', F.compra.measured && F.compra.base === 'con_impuestos'
      && F.compra.monto_12m === 1.5e9 && F.compra.ocs_12m === 3 && sumaMeses === 1.5e9, F.compra);
    check('ficha · historia sin huecos: trae la 02 y las sucursales en orden', F.compra.measured && F.compra.historia.some((h) => h.sucursal === '02')
      && F.compra.historia.every((h, i, xs) => i === 0 || xs[i - 1].sucursal < h.sucursal), F.compra.measured && F.compra.historia);
    check('ficha · tendencia: declarada con desde cuándo haría falta historia', F.tendencia.measured === false && /Para comparar 12 meses|todavía no está construida|No hay historia/.test(F.tendencia.note), F.tendencia);
    check('ficha · reuniones: las dos revisiones, lo más nuevo arriba', F.reuniones.length === 2 && F.reuniones[0].id === A_HECHA.id && F.reuniones[1].id === A_VIEJA.id
      && F.reuniones.every((r) => r.kind === 'business_review' && r.situacion === 'realizada'), F.reuniones);
    check('ficha · acuerdos: 2 abiertos, 1 vencido (el de hoy no está vencido; el cumplido no cuenta)', F.acuerdos.abiertos === 2 && F.acuerdos.vencidos === 1, F.acuerdos);
    // Prueba visual: la nota de lo no medido traía la consulta y el error de Postgres. Nunca el SQL ni las tablas.
    const CRUDO = /select|relation|does not exist|tenant_id|\$\d/i;
    const hayReglas = (await trx.raw(`SELECT to_regclass('commercial.purchase_review_rules') IS NOT NULL AS ok`)).rows[0].ok;
    if (hayReglas) check('ficha · reglas del Calendario: 0', F.calendario.measured && F.calendario.reglas_vivas === 0, F.calendario);
    else check('ficha · reglas del Calendario: sin la tabla en esta base, DECLARADAS (no en cero) y sin el SQL ni el error crudo', F.calendario.measured === false
      && /reglas del Calendario: su fuente no está disponible/.test(F.calendario.note) && !CRUDO.test(F.calendario.note), F.calendario);
    check('ficha · plazo pactado: sin plazo (la ficha no trae días)', F.condicion.measured && F.condicion.estado === 'sin_plazo' && F.condicion.plazo_dias === null, F.condicion);
    check('ficha · cartera por el puerto: los totales tal cual, con impuestos, y es acreedor', F.cartera.measured && F.cartera.es_acreedor && F.cartera.saldo === 1400.5
      && F.cartera.vencido === 300 && F.cartera.programado === 800 && F.cartera.base === 'con_impuestos', F.cartera);
    const surtidoExiste = (await trx.raw(`SELECT to_regclass('analytics.v_supplier_fill_rate') IS NOT NULL AS ok`)).rows[0].ok;
    if (surtidoExiste) check('ficha · surtido: medido con su fecha, o declarado', F.surtido.measured ? !!F.surtido.calculado_al : F.surtido.note.length > 0, F.surtido);
    else check('ficha · surtido: sin la matvista en esta base, DECLARADO (no en cero) y sin el SQL ni el error crudo', F.surtido.measured === false
      && /No se pudo leer el cumplimiento de surtido: su fuente no está disponible/.test(F.surtido.note) && !CRUDO.test(F.surtido.note), F.surtido);
    check('ficha · Mercadotecnia: 0 acuerdos MKTN001 de este proveedor', F.mercadotecnia.measured && F.mercadotecnia.acuerdos === 0, F.mercadotecnia);
    check('ficha · tiempo de entrega: declarado (PQ.3.27)', F.tiempo_entrega.measured === false && /PQ\.3\.27/.test(F.tiempo_entrega.note), F.tiempo_entrega);
    const FB = await svc.ficha('PQ39B');
    check('cartera de quien NO es acreedor: medida, «no es acreedor», en cero porque no se le debe', FB.cartera.measured && FB.cartera.es_acreedor === false && FB.cartera.saldo === 0, FB.cartera);
    const falla = new SR.SupplierReviewsService(run, ctx, { saldoDelProveedor: async () => { throw new Error('Kepler no contesta'); } });
    const FF = await falla.ficha('PQ39A');
    check('el puerto falla: la cartera se DECLARA no medida (no cero), sin el mensaje crudo del puerto, y la ficha sale igual', FF.cartera.measured === false
      && /No se pudo leer el estado de cuenta/.test(FF.cartera.note) && !/Kepler no contesta/.test(FF.cartera.note) && FF.compra.measured, FF.cartera);
    const sin = new SR.SupplierReviewsService(run, ctx, undefined);
    const FS = await sin.ficha('PQ39A');
    check('sin el puerto conectado: la cartera se DECLARA', FS.cartera.measured === false && /no está conectada/.test(FS.cartera.note), FS.cartera);
    const FE = await svc.ficha('PQ39E');
    check('ficha de una clave fuera del universo (fijada): sale, por programar, sin compra', FE.proveedor.situacion === 'por_programar' && FE.compra.measured && FE.compra.monto_12m === 0, [FE.proveedor, FE.compra]);
    const n6 = await rechazo(() => svc.ficha('NOEXISTE39'));
    check('ficha de una clave que no está en el catálogo: 404', /^404 La clave NOEXISTE39/.test(n6), n6);
    const n7 = await rechazo(() => svc.ficha('PQ 39'));
    check('ficha con la clave mal formada: 400', /^400 La clave del proveedor no es válida/.test(n7), n7);

    // 7. RLS: con otro tenant no aparece nada de esto.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const ajeno = new SR.SupplierReviewsService(run, { requireTenantId: () => OTRO }, undefined);
    const LO = await ajeno.lista();
    check('otro tenant: la lista no trae nada de PQ39', !LO.proveedores.some((p) => p.supplier_code.startsWith('PQ39')), LO.proveedores.filter((p) => p.supplier_code.startsWith('PQ39')));
    const n8 = await rechazo(() => ajeno.fijar(ana, 'PQ39C', { period: 'year' }));
    check('otro tenant: fijar la de PQ39C da 404', /^404/.test(n8), n8);
    const sinFiltro = Number((await trx.raw(`SELECT count(*) n FROM commercial.supplier_review_cadence`)).rows[0].n);
    check('RLS sin filtro: con otro tenant no se ve ninguna periodicidad', sinFiltro === 0, sinFiltro);
    void ahora;
  } finally {
    await trx.rollback();
  }
  console.log(`\n${ok} ✓ · ${ko} ✗\n`);
  await knex.destroy();
  process.exit(ko ? 1 : 0);
});
