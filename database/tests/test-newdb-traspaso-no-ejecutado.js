/* eslint-disable no-console */
/**
 * `[PQ.50]` → `[PQ.198]` CANDADO DEL CIERRE Y DEL REINTENTO DE TRASPASOS QUE NO SALIERON A KEPLER — corre el SQL
 * REAL de `traspaso-no-ejecutado.ts`, de `traspaso-reintento.service.ts` y del apartado del motor (ts-node).
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────────
 *
 * `[PQ.50]` (2026-11-04): 1,152 traspasos aprobados sin documento en Kepler; se cerraban a los 7 días, al leer la
 * bandeja. `[PQ.198]` (medido el 2026-12-17): del 14 al 17-dic se aprobaron 230 traspasos y salieron 79; los
 * demás esperaban sin reintento, y a los 7 días se cerraban con un motivo que ya no era cierto. Edgar firmó:
 *   · DT38: se reintenta hasta el final del día siguiente, y nunca si ya se pidió en Kepler;
 *   · DT39: se cierra al terminar el día siguiente, con su motivo verdadero, también lo que pidió la sucursal;
 *     si Kepler no contesta, espera a confirmarlo. Esta prueba cambió con esa firma.
 *
 * ── Las tres mitades ────────────────────────────────────────────────────────────────────────────
 *
 *   1. **SÓLO LECTURA.** El conteo del módulo contra un TESTIGO escrito aparte, y dos placebos: con el reloj diez
 *      años atrás no hay nada que cerrar, y con el reloj un año adelante nunca hay menos que hoy.
 *   2. **CASOS SINTÉTICOS — ESCRIBEN, con ROLLBACK, sólo contra una base LOCAL** (el CI): el plazo al minuto, el
 *      universo (con lo que pidió la sucursal), lo que escribe cada respuesta de Kepler, la carrera con un envío
 *      en curso, los CHECK de la migración `20261217173320` y qué se reintenta.
 *   3. **EL APARTADO CON DOS CONEXIONES** (escribe y limpia, sólo base local): dos envíos a la vez de la misma
 *      requisición; uno la aparta y el otro se entera de que se está mandando.
 *
 * ⛔ No lee `.env` (ahí viven las URLs de prod): el destino lo da el entorno del CI o `DATABASE_URL_NEW`.
 * Lo que NO ejerce: la escritura en Kepler (`kepler-requisition-sink.reintento.spec.ts`, con un doble).
 */
const path = require('path');

const T = '00000000-0000-0000-0000-00000000d01c';
const RAIZ = path.join(__dirname, '..', '..');
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const fin = async (knexes) => {
  for (const k of knexes) { try { await k.destroy(); } catch { /* nada */ } }
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
};

let mod, rein, Motor;
// La plataforma exige un secreto de firma al CARGAR el motor. Esta prueba no firma nada: un valor local.
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pq198-${'x'.repeat(40)}`;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2021', esModuleInterop: true, moduleResolution: 'node', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const L = path.join(RAIZ, 'libs/commercial/src/lib/commercial-replenishment/');
  mod = require(L + 'traspaso-no-ejecutado.ts');
  rein = require(L + 'traspaso-reintento.service.ts');
  ({ CommercialReplenishmentService: Motor } = require(L + 'commercial-replenishment.service.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudieron cargar los módulos con ts-node: ${e.message}`);
  process.exit(2);
}
const { contarTraspasosNoEjecutados, candidatosAlCierre, cerrarTraspasosNoEjecutados, MOTIVO_TRASPASO_NO_EJECUTADO } = mod;
const { REINTENTO_SQL } = rein;

/** El TESTIGO: el mismo universo, escrito aparte del módulo (el plazo, a mano: medianoche de México + 2 días). */
async function testigo(db, ahora) {
  const r = await db.raw(`
    SELECT count(*)::int AS n
      FROM commercial.purchase_requisitions
     WHERE tenant_id = ? AND estado = 'approved' AND source_type = 'branch'
       AND kepler_folio IS NULL AND oc_folio IS NULL
       AND ((date_trunc('day', COALESCE(approved_at, created_at) AT TIME ZONE 'America/Mexico_City') + interval '2 days')
              AT TIME ZONE 'America/Mexico_City') <= ?::timestamptz
       AND (kepler_push_status IS NULL OR kepler_push_status <> 'sending' OR kepler_push_attempt_at < now() - interval '15 minutes')`, [T, ahora]);
  return Number(r.rows[0].n);
}

const destino = () => {
  const { classify } = require('./_lib/assert-safe-target');
  const url = process.env.DATABASE_URL_NEW_RUNTIME || process.env.DATABASE_URL_NEW || null;
  return { url, kind: url ? classify(url).kind : 'sin destino' };
};

(async () => {
  const knexes = [];
  console.log('\n[PQ.198] Cierre y reintento de traspasos aprobados que no salieron a Kepler\n');
  const { url, kind } = destino();
  if (!url) { noMedido('sin DATABASE_URL_NEW: no hay contra qué correr (esta prueba no lee .env)'); return fin(knexes); }

  // ── 1. Sólo lectura ───────────────────────────────────────────────────────────────────────
  console.log('1) El universo contra un testigo (sólo lectura)');
  const ro = require('knex')({ client: 'pg', connection: url });
  knexes.push(ro);
  let migrada = false;
  try {
    await ro.transaction(async (trx) => {
      await trx.raw('SET TRANSACTION READ ONLY');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      migrada = (await trx.raw(`SELECT 1 FROM information_schema.columns WHERE table_schema='commercial'
        AND table_name='purchase_requisitions' AND column_name='kepler_push_status'`)).rows.length > 0;
      if (!migrada) { noMedido('falta la migración 20261217173320 en esta base'); throw new Error('__ROLLBACK__'); }
      const hay = Number((await trx.raw(
        `SELECT count(*)::int n FROM commercial.purchase_requisitions WHERE tenant_id = ? AND source_type = 'branch' AND estado = 'approved'`, [T])).rows[0].n);
      if (!hay) { noMedido('sin traspasos aprobados en esta base: el universo no se pudo comparar con datos reales'); throw new Error('__ROLLBACK__'); }
      const hoy = new Date();
      const n = await contarTraspasosNoEjecutados(trx, T, hoy);
      const w = await testigo(trx, hoy);
      console.log(`   ${hay} traspaso(s) aprobados · se revisarían ${n} · testigo ${w}`);
      ok(n === w, 'el módulo cuenta EXACTAMENTE lo que cuenta el testigo');
      const atras = await contarTraspasosNoEjecutados(trx, T, new Date(hoy.getTime() - 3650 * 86400000));
      ok(atras === 0, `PLACEBO: con el reloj diez años atrás no hay nada que cerrar (${atras})`);
      const adelante = await contarTraspasosNoEjecutados(trx, T, new Date(hoy.getTime() + 365 * 86400000));
      ok(adelante >= n, `PLACEBO: con el reloj un año adelante no hay menos que hoy (${adelante} ≥ ${n})`);
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (!/__ROLLBACK__/.test(e.message)) { fail++; console.log('  ✗ la lectura falló:', e.message); }
  }

  // ── 2. Casos sintéticos: escriben, con rollback, sólo en base local ───────────────────────
  console.log('\n2) Casos sintéticos (escriben con ROLLBACK, sólo base local)');
  if (kind !== 'local') { noMedido(`destino ${kind}: los casos que escriben sólo corren contra una base local (el CI)`); return fin(knexes); }
  if (!migrada) { noMedido('falta la migración 20261217173320: los casos no se pueden armar'); return fin(knexes); }
  const rw = require('knex')({ client: 'pg', connection: url });
  knexes.push(rw);

  /** Siembra. `o.aprobada` manda; sin ella, `o.d` días atrás. */
  const sembrador = (trx, wh, prod) => async (o = {}) => {
    const src = o.src || 'branch';
    const aprobada = o.aprobada || new Date(Date.now() - (o.d ?? 0) * 86400000);
    const [r] = await trx('commercial.purchase_requisitions').insert({
      tenant_id: T, warehouse_id: wh.dst, source_type: src, source_warehouse_id: src === 'branch' ? wh.src : null,
      folio: `RQ-T198-${Math.random().toString(36).slice(2, 9)}`, estado: o.estado || 'approved', target_basis: 'max',
      total_lines: 1, total_units: 1, total_cost: 0, created_at: new Date(aprobada.getTime() - 3600000),
      approved_at: (o.estado || 'approved') === 'pending_approval' ? null : aprobada,
      kepler_sucursal: o.kepler ? '01' : null, kepler_folio: o.kepler ? '0009999' : null,
      oc_sucursal: o.oc ? '01' : null, oc_folio: o.oc ? '0009998' : null,
      requested_by_branch: !!o.suc, kepler_error: o.error ?? null,
      kepler_push_status: o.envio ?? null, kepler_push_attempts: o.envio ? 1 : null,
      kepler_push_attempt_at: o.envio ? (o.envioHace != null ? trx.raw(`now() - make_interval(mins => ${Number(o.envioHace)})`) : trx.fn.now()) : null,
    }).returning(['id', 'folio']);
    if (prod && o.renglones !== 0) {
      await trx('commercial.purchase_requisition_lines').insert({
        tenant_id: T, requisition_id: r.id, product_id: prod, final_qty: 2, source_type: src, source_warehouse_id: src === 'branch' ? wh.src : null,
        ...(o.sinUnidad ? {} : { order_qty: 2, order_uom: 'CJA', order_uom_factor: 12 }),
      });
    }
    return r;
  };

  try {
    await rw.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const whs = (await trx.raw(`SELECT id FROM commercial.warehouses WHERE tenant_id = ? ORDER BY id LIMIT 2`, [T])).rows;
      const prod = (await trx.raw(`SELECT id FROM catalog.products WHERE tenant_id = ? ORDER BY id LIMIT 1`, [T])).rows[0]?.id;
      if (whs.length < 2 || !prod) { noMedido('la base sembrada no trae dos almacenes y un producto del tenant'); throw new Error('__ROLLBACK__'); }
      const alta = sembrador(trx, { dst: whs[0].id, src: whs[1].id }, prod);
      const estado = async (id) => trx('commercial.purchase_requisitions').where({ id })
        .first('estado', 'rejection_reason', 'rejected_by', 'rejected_at', 'kepler_folio', 'oc_folio', 'kepler_push_status');
      const ids = async (ahora) => new Set((await candidatosAlCierre(trx, T, ahora, 100000)).map((c) => c.id));

      // 2a. El plazo, al minuto: aprobado el 15-dic 23:59 de México vence a la medianoche del 16 al 17.
      const borde = await alta({ aprobada: new Date('2016-12-16T05:59:00Z') }); // 15-dic-2016 23:59 MX
      ok(!(await ids(new Date('2016-12-17T05:59:59Z'))).has(borde.id), 'el 16-dic a las 23:59:59 de México todavía no vence (le queda el día siguiente)');
      ok((await ids(new Date('2016-12-17T06:00:01Z'))).has(borde.id), 'el 17-dic a las 00:00:01 de México ya venció');
      const temprano = await alta({ aprobada: new Date('2016-12-15T06:01:00Z') }); // 15-dic-2016 00:01 MX
      ok(!(await ids(new Date('2016-12-17T05:59:00Z'))).has(temprano.id), 'aprobado a las 00:01 del 15 también tiene hasta el final del 16 (el plazo no son 48 horas)');

      // 2b. El universo.
      const ahora = new Date();
      const viejo = await alta({ d: 3 });
      const deSucursal = await alta({ d: 3, suc: true });
      const hoy = await alta({ d: 0 });
      const conFolio = await alta({ d: 3, kepler: true });
      const aMano = await alta({ d: 3, oc: true });
      const compra = await alta({ d: 3, src: 'supplier' });
      const porAprobar = await alta({ d: 3, estado: 'pending_approval' });
      const mandandose = await alta({ d: 3, envio: 'sending' });
      const caido = await alta({ d: 3, envio: 'sending', envioHace: 20 });
      const u = await ids(ahora);
      ok(u.has(viejo.id), 'el traspaso aprobado hace 3 días, sin folio: entra');
      ok(u.has(deSucursal.id), '⭐ DT39: lo que pidió la sucursal también entra (antes se quedaba aprobado para siempre)');
      ok(u.has(caido.id), 'un envío apartado hace 20 min es un proceso que se cayó: entra');
      ok(!u.has(hoy.id), 'NEGATIVA: lo aprobado hoy tiene hasta el final de mañana');
      ok(!u.has(conFolio.id), 'NEGATIVA: el que tiene folio de Kepler no entra');
      ok(!u.has(aMano.id), 'NEGATIVA: el que tiene traspaso capturado a mano no entra');
      ok(!u.has(compra.id), 'NEGATIVA: una compra no es un traspaso');
      ok(!u.has(porAprobar.id), 'NEGATIVA: lo que está por aprobar no entra');
      ok(!u.has(mandandose.id), '⛔ NEGATIVA: lo que se está mandando ahora no se cierra');

      // 2c. Lo que escribe cada respuesta de Kepler.
      const [noEsta, esta, cancelado, sinSrv, sinResp] = [await alta({ d: 4, error: 'Tope diario del servidor 08 alcanzado: 35 de 35 pedidos de sucursal hoy' }),
        await alta({ d: 4 }), await alta({ d: 4 }), await alta({ d: 4 }), await alta({ d: 4 })];
      const cand = (await candidatosAlCierre(trx, T, ahora, 100000)).filter((c) => [noEsta, esta, cancelado, sinSrv, sinResp].some((x) => x.id === c.id));
      const resp = new Map([
        [noEsta.id, { tipo: 'no_esta' }],
        [esta.id, { tipo: 'esta', sucursal: '08', folio: '0002001' }],
        [cancelado.id, { tipo: 'cancelado', sucursal: '08', folio: '0002002' }],
        [sinSrv.id, { tipo: 'sin_servidor', motivo: 'La Suite no tiene conexión con Kepler de Morelia Abastos' }],
        [sinResp.id, { tipo: 'sin_respuesta', motivo: 'timeout' }],
      ]);
      const r1 = await cerrarTraspasosNoEjecutados(trx, T, cand, resp, ahora);
      ok(r1.cerrados === 3 && r1.ligados === 1 && r1.por_confirmar === 1 && r1.sin_tocar === 0, `cada respuesta, una vez (${JSON.stringify(r1)})`);
      const e1 = await estado(noEsta.id);
      ok(e1.estado === 'cancelled' && e1.rejected_by === null && Math.abs(new Date(e1.rejected_at).getTime() - ahora.getTime()) < 2000,
        'Kepler no lo tiene: cerrado por el sistema (sin persona) a la hora del cierre — el CHECK de motivo se cumple');
      ok(String(e1.rejection_reason).startsWith(`${MOTIVO_TRASPASO_NO_EJECUTADO}: Compras lo aprobó el `)
        && String(e1.rejection_reason).includes('Último intento: Tope diario del servidor 08'),
        `el motivo dice quién, cuándo y el último intento: «${String(e1.rejection_reason).slice(0, 90)}…»`);
      const e2 = await estado(esta.id);
      ok(e2.estado === 'ordered' && e2.kepler_folio === '0002001' && e2.oc_folio === '0002001', 'Kepler sí lo tiene: se liga y queda ordenado, no se cancela');
      ok(String((await estado(cancelado.id)).rejection_reason).includes('lo tiene cancelado (pedido 0002002)'), 'Kepler lo tiene cancelado: se cierra diciendo cuál');
      ok((await estado(sinSrv.id)).estado === 'cancelled', 'sin conexión con ese Kepler: se cierra (la Suite no pudo haber escrito ahí)');
      const e5 = await estado(sinResp.id);
      ok(e5.estado === 'approved' && e5.kepler_push_status === 'unconfirmed', '⛔ DT39: Kepler no contestó: NO se cierra, queda por confirmar');
      ok((await ids(ahora)).has(sinResp.id), 'lo que quedó por confirmar se vuelve a preguntar en la siguiente corrida');
      const r2 = await cerrarTraspasosNoEjecutados(trx, T, cand, resp, ahora);
      ok(r2.cerrados === 0 && r2.ligados === 0 && r2.sin_tocar === 4, `repetir no cierra ni liga nada más (${JSON.stringify(r2)})`);

      // 2d. La carrera: se leyó como candidato y, antes de escribir, otro proceso lo apartó para mandarlo.
      const carrera = await alta({ d: 4 });
      const c3 = (await candidatosAlCierre(trx, T, ahora, 100000)).filter((c) => c.id === carrera.id);
      await trx.raw(`UPDATE commercial.purchase_requisitions SET kepler_push_status = 'sending', kepler_push_attempt_at = now() WHERE id = ?`, [carrera.id]);
      const r3 = await cerrarTraspasosNoEjecutados(trx, T, c3, new Map([[carrera.id, { tipo: 'no_esta' }]]), ahora);
      ok(r3.sin_tocar === 1 && (await estado(carrera.id)).estado === 'approved', '⛔ lo que se apartó entre la lectura y la escritura no se cierra');

      // 2e. Los CHECK de la migración (negativas a nivel de datos).
      const choca = async (sql, params) => { try { await trx.transaction(async (s) => { await s.raw(sql, params); }); return false; } catch { return true; } };
      ok(await choca(`UPDATE commercial.purchase_requisitions SET kepler_push_status = 'sending', kepler_push_attempt_at = NULL WHERE id = ?`, [viejo.id]),
        'CHECK: «se está mandando» sin hora no se puede guardar (no vencería nunca)');
      ok(await choca(`UPDATE commercial.purchase_requisitions SET kepler_push_status = 'enviando' WHERE id = ?`, [viejo.id]), 'CHECK: un estado que no existe no se guarda');
      ok(await choca(`UPDATE commercial.purchase_requisitions SET kepler_push_attempts = -1 WHERE id = ?`, [viejo.id]), 'CHECK: los intentos no son negativos');

      // 2f. Qué se reintenta (DT38): en plazo, libre, con la unidad guardada en cada renglón.
      const rein = new Set((await trx.raw(REINTENTO_SQL, [T, 100000])).rows.map((x) => x.id));
      const enPlazo = await alta({ d: 0 });
      const sinUnidad = await alta({ d: 0, sinUnidad: true });
      const sinRenglones = await alta({ d: 0, renglones: 0 });
      const ocupado = await alta({ d: 0, envio: 'sending' });
      const porConfirmar = await alta({ d: 0, envio: 'unconfirmed' });
      const r4 = new Set((await trx.raw(REINTENTO_SQL, [T, 100000])).rows.map((x) => x.id));
      ok(!rein.has(enPlazo.id) && r4.has(enPlazo.id), 'el aprobado hoy, con su unidad guardada: se reintenta');
      ok(r4.has(porConfirmar.id), 'el que quedó por confirmar se reintenta (el escritor busca su folio antes de escribir)');
      ok(!r4.has(sinUnidad.id), 'NEGATIVA: un renglón sin la unidad en que se pidió (lo anterior a PQ.197) no se reintenta');
      ok(!r4.has(sinRenglones.id), 'NEGATIVA: sin renglones con cantidad no hay nada que mandar');
      ok(!r4.has(ocupado.id), 'NEGATIVA: lo que se está mandando no se reintenta encima');
      ok(!r4.has(viejo.id), 'NEGATIVA: lo vencido ya no se reintenta: se cierra');
      throw new Error('__ROLLBACK__');
    });
  } catch (e) {
    if (!/__ROLLBACK__/.test(e.message)) { fail++; console.log('  ✗ los casos sintéticos fallaron:', e.message); }
  }

  // ── 3. El apartado con dos conexiones ─────────────────────────────────────────────────────
  console.log('\n3) Dos envíos a la vez de la misma requisición (escribe y limpia, sólo base local)');
  const sembradas = [];
  const a = require('knex')({ client: 'pg', connection: url, pool: { min: 0, max: 2 } });
  const b = require('knex')({ client: 'pg', connection: url, pool: { min: 0, max: 2 } });
  knexes.push(a, b);
  const motorCon = (k) => Object.assign(Object.create(Motor.prototype), {
    tk: { run: (fn) => k.transaction(async (trx) => { await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]); return fn(trx); }) },
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
    rqEnvioCol: false,
  });
  try {
    const whs = (await rw.raw(`SELECT id FROM commercial.warehouses WHERE tenant_id = ? ORDER BY id LIMIT 2`, [T])).rows;
    const [r] = await rw('commercial.purchase_requisitions').insert({
      tenant_id: T, warehouse_id: whs[0].id, source_type: 'branch', source_warehouse_id: whs[1].id,
      folio: `RQ-T198-${Math.random().toString(36).slice(2, 9)}`, estado: 'approved', target_basis: 'max',
      total_lines: 1, total_units: 1, total_cost: 0, approved_at: new Date(),
    }).returning(['id', 'folio']);
    sembradas.push(r.id);
    const cab = { id: r.id, folio: r.folio, kepler_error: null };
    // Los dos llegan juntos: la segunda conexión espera el candado de la fila y luego ve «sending».
    const [x, y] = await Promise.allSettled([motorCon(a).apartarEnvio(T, cab), motorCon(b).apartarEnvio(T, cab)]);
    const aparto = [x, y].filter((p) => p.status === 'fulfilled' && p.value.apartado === true);
    const choco = [x, y].filter((p) => p.status === 'rejected' && /se está mandando a Kepler en este momento/.test(p.reason?.message));
    ok(aparto.length === 1 && choco.length === 1, `⛔ uno aparta y el otro se entera de que se está mandando (${[x, y].map((p) => p.status === 'fulfilled' ? JSON.stringify(p.value) : p.reason?.message?.slice(0, 50)).join(' · ')})`);
    const fila = await rw('commercial.purchase_requisitions').where({ id: r.id }).first('kepler_push_status', 'kepler_push_attempts');
    ok(fila.kepler_push_status === 'sending' && Number(fila.kepler_push_attempts) === 1, 'queda apartada una sola vez, con un intento');
    await motorCon(a).soltarEnvio(T, r.id, true, null);
    ok((await rw('commercial.purchase_requisitions').where({ id: r.id }).first('kepler_push_status')).kepler_push_status === null, 'al soltarla queda libre');
    const otra = await motorCon(b).apartarEnvio(T, cab);
    ok(otra.apartado === true && otra.previo === true, 'el siguiente intento la aparta y sabe que es un reintento (lleva el freno de DT38)');
    await motorCon(b).soltarEnvio(T, r.id, true, 'unconfirmed');
    ok((await rw('commercial.purchase_requisitions').where({ id: r.id }).first('kepler_push_status')).kepler_push_status === 'unconfirmed', 'una respuesta perdida la suelta como «por confirmar»');
  } catch (e) {
    fail++; console.log('  ✗ el apartado con dos conexiones falló:', e.message);
  } finally {
    if (sembradas.length) await rw('commercial.purchase_requisitions').whereIn('id', sembradas).del().catch(() => undefined);
  }
  return fin(knexes);
})().catch(async (e) => { console.error('  ✗', e.message); process.exit(1); });
