/* eslint-disable no-console */
/**
 * `[ALC.10.4.1]` + `[ALC.10.4.2]` — Candado de `commercial.v_customer_identity_resolution`: lo que una
 * persona decide sobre un cliente repetido cuenta, con las reglas de D-g (Edgar, 2026-12-16).
 *
 * Lo esperado de cada caso sale de la DECISIÓN escrita en el anexo §3.3, no de lo que la vista contesta:
 *  · «no es duplicado» → cuentan todas las claves del grupo;
 *  · «es el mismo» → cuenta la que se queda; la retirada, sólo cuando deja de vender;
 *  · entra otra clave al mismo RFC → el grupo vuelve a pendiente;
 *  · quien además no coincide entre sucursales sigue pendiente aunque su grupo esté decidido;
 *  · sin tenant las decisiones no se ven, y eso sale NULL (no medido), nunca «sin decidir».
 * Y el control: los mismos activos antes y después (esta vista contra `v_customer_identity`).
 *
 * ⛔ Datos SINTÉTICOS (`CZT41…`, `990041…`, RFC `QQ…`) en UNA transacción que termina en ROLLBACK.
 * La base sale SÓLO de `DATABASE_URL_NEW` en el entorno (la pone el CI o `run-all-tests.js`): esta
 * prueba no lee ningún archivo de credenciales. Y como escribe, pasa por `assertSafeTarget`.
 */
'use strict';

const URL = process.env.DATABASE_URL_NEW;
if (!URL) { console.log('  ·  NO MEDIDO — falta DATABASE_URL_NEW en el entorno'); process.exit(2); }
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-alc1041-lo-resuelto-cuenta', { url: URL });
const { Client } = require('pg');

const MIG = require('../migrations-newdb/20261216192359_alc1041_lo_resuelto_cuenta.js');
const TENANT = process.env.TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000a1041';

let pass = 0, fail = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); }
  else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); }
};

// ── Los casos ────────────────────────────────────────────────────────────────────────────────
const R = {
  limpia: 'QQQA990101AA1', dist: 'QQQB990101BB1', mismo: 'QQQC990101CC1', reab: 'QQQD990101DD1', pend: 'QQQE990101EE1',
  diverge: 'QQQF990101FF1', enie: 'QÑ&G990101GG1', disp1: 'QQQH990101HH1', disp2: 'QQQJ990101JJ1', interno: 'QQQK990101KK1',
  viejo: 'QQQL990101LL1', solo: 'QQQM990101MM1',
};
const K = {
  limpia: 'CZT4101', otraForma: 'ZT41-X',
  dist1: '99004101', dist2: '99004102',
  queda: 'CZT4103', retVende: '99004103', retQuieta: '99004104',
  reab1: '99004105', reab2: '99004106', reab3: '99004107',
  pend1: '99004108', pend2: '99004109',
  divA: '99004110', divB: '99004111',
  enie1: '99004112', enie2: '99004113',
  disputa: '99004114', disputa2: '99004115',
  interna: '99004116',
  cancelada: '99004117', vieja: '99004118', otroDoc: '99004119',
  viejo1: '99004120', viejo2: '99004121',
  diverge: '99004122',
};
// `en`: sucursales donde vive (por omisión, una). `n2` / `rfc2`: lo que dice la SEGUNDA sucursal.
const CLAVES = [
  { c: K.limpia, rfc: R.limpia, vende: true }, { c: K.otraForma, rfc: '', vende: true },
  { c: K.dist1, rfc: R.dist, vende: true }, { c: K.dist2, rfc: R.dist, vende: true, en: ['02'] },
  { c: K.queda, rfc: R.mismo, vende: true }, { c: K.retVende, rfc: R.mismo, vende: true }, { c: K.retQuieta, rfc: R.mismo },
  { c: K.reab1, rfc: R.reab, vende: true }, { c: K.reab2, rfc: R.reab, vende: true }, { c: K.reab3, rfc: R.reab, en: ['03'] },
  { c: K.pend1, rfc: R.pend, vende: true }, { c: K.pend2, rfc: R.pend },
  // Decidido «no es duplicado», pero una de las dos dice otro nombre en la segunda sucursal.
  { c: K.divA, rfc: R.diverge, vende: true, en: ['01', '02'], n2: 'ZT41 OTRO NOMBRE' }, { c: K.divB, rfc: R.diverge, vende: true },
  { c: K.enie1, rfc: R.enie, vende: true }, { c: K.enie2, rfc: `${R.enie.toLowerCase()}\r`, vende: true },
  { c: K.disputa, rfc: R.disp1, rfc2: R.disp2, vende: true, en: ['01', '02'] }, { c: K.disputa2, rfc: R.disp1, vende: true },
  { c: K.interna, rfc: R.interno, vende: true, grupo: 'PV-01' },
  { c: K.cancelada, rfc: '', vende: 'cancelada' }, { c: K.vieja, rfc: '', vende: 'vieja' }, { c: K.otroDoc, rfc: '', vende: 'otroDoc' },
  // Un grupo entero que ya no vende: se ve, pero no cuenta para la meta.
  { c: K.viejo1, rfc: R.viejo }, { c: K.viejo2, rfc: R.viejo },
  { c: K.diverge, rfc: R.solo, vende: true, en: ['01', '02'], n2: 'ZT41 DIVERGE SOLO' },
];
const LLAVES = CLAVES.map((x) => x.c);
// [rfc, estado, la que se queda, las que se retiran]: exactamente lo que guarda `decidirDuplicado`.
const DECISIONES = [
  [R.dist, 'no_es_duplicado', null, [K.dist1, K.dist2]],
  [R.mismo, 'revisado', K.queda, [K.retVende, K.retQuieta]],
  [R.reab, 'revisado', K.reab1, [K.reab2]], // se decidió con dos; la tercera entró después
  [R.diverge, 'no_es_duplicado', null, [K.divA, K.divB]],
  [R.enie, 'no_es_duplicado', null, [K.enie1, K.enie2]],
  [R.disp1, 'no_es_duplicado', null, [K.disputa, K.disputa2]],
];

/** [id, condición, qué dice]. El id lo usa la prueba negativa: qué candado DEBE ponerse rojo. */
function comprobar(filas) {
  const f = Object.fromEntries(filas.map((r) => [r.kepler_code, r]));
  const es = (c, resolution, reason) => !!f[c] && f[c].resolution === resolution && f[c].pending_reason === (reason ?? null);
  return [
    ['unica', LLAVES.every((c) => filas.filter((r) => r.kepler_code === c).length === 1), 'cada clave sale una sola vez'],
    ['limpia', es(K.limpia, 'kepler') && f[K.limpia].key_group === 'C' && f[K.limpia].is_active === true,
      'la ficha sana la resuelve Kepler, y la clave con C es del grupo C'],
    ['formas', f[K.dist1]?.key_group === 'numeric' && f[K.otraForma]?.key_group === 'other', 'numérica y de otra forma no se confunden'],
    ['distintos', es(K.dist1, 'person') && es(K.dist2, 'person') && f[K.dist1].decision === 'distinct',
      '«no es duplicado»: las dos claves cuentan, aunque vivan en sucursales distintas'],
    ['queda', es(K.queda, 'person') && f[K.queda].decision === 'same' && f[K.queda].kept_code === K.queda,
      '«es el mismo»: la clave que se queda cuenta'],
    ['retirada', es(K.retVende, 'pending', 'retired_still_selling'), '«es el mismo»: la retirada que sigue vendiendo NO cuenta'],
    ['quieta', es(K.retQuieta, 'person') && f[K.retQuieta].is_active === false, '«es el mismo»: la retirada que ya no vende cuenta'],
    ['reabierto', [K.reab1, K.reab2, K.reab3].every((c) => es(c, 'pending', 'reopened')),
      'entró otra clave al mismo RFC: el grupo entero vuelve a pendiente'],
    ['pendiente', es(K.pend1, 'pending', 'undecided') && es(K.pend2, 'pending', 'undecided') && f[K.pend1].decision === 'pending', 'sin decisión, pendiente'],
    ['diverge', es(K.divA, 'pending', 'divergent') && es(K.divB, 'person'),
      'decidido, pero su ficha no coincide entre sucursales: sigue pendiente'],
    ['solo', es(K.diverge, 'pending', 'divergent') && f[K.diverge].group_codes === null && f[K.diverge].decision === null,
      'sin grupo y sin coincidir: pendiente, y no se inventa una decisión'],
    ['enie', es(K.enie1, 'person') && es(K.enie2, 'person'), 'un RFC con Ñ y & encuentra su decisión (y el \\r no lo separa)'],
    ['disputa', es(K.disputa, 'pending', 'two_rfc'), 'dos RFC propios: pendiente, aunque su grupo esté decidido'],
    ['interna', es(K.interna, 'excluded') && f[K.interna].is_internal === true, 'la cuenta interna no entra a la meta'],
    ['activa', [K.cancelada, K.vieja, K.otroDoc].every((c) => f[c] && f[c].is_active === false),
      'cancelada, de hace 100 días o de otro documento no hacen activa a una clave'],
    ['grupo', JSON.stringify([...(f[K.queda]?.group_codes ?? [])].sort()) === JSON.stringify([K.retVende, K.retQuieta, K.queda].sort())
      && f[K.queda].group_active_codes === 2 && f[K.viejo1].group_active_codes === 0,
      'el grupo trae todas sus claves y cuántas siguen vendiendo'],
  ];
}

/** Lo que ve quien pregunta SIN tenant: de lo repetido no se sabe, y se dice NULL. */
function comprobarSinTenant(filas) {
  const f = Object.fromEntries(filas.map((r) => [r.kepler_code, r]));
  const repetidas = [K.dist1, K.queda, K.retVende, K.reab1, K.pend1].map((c) => f[c] || {});
  return [
    ['nulos', repetidas.every((r) => r.kepler_code && r.decision === null && r.resolution === null && r.pending_reason === null),
      'sin tenant: de las repetidas sale NULL (no medido), nunca «sin decidir»'],
    ['nulos_limpia', f[K.limpia]?.resolution === 'kepler', 'sin tenant: lo que dice Kepler sí se sabe'],
  ];
}

(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-alc1041-resuelto' });
  try { await db.connect(); }
  catch (e) { console.log(`  ·  NO MEDIDO — no se pudo conectar: ${e.message}`); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;
  const leer = (sql) => q(`SELECT * FROM (${sql}) v WHERE kepler_code = ANY($1)`, [LLAVES]);

  console.log('\n[1] La forma');
  const [v] = await q(`SELECT c.reloptions::text o FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = 'commercial' AND c.relname = 'v_customer_identity_resolution'`);
  if (!v) {
    const faltan = (await q(`SELECT x FROM unnest($1::text[]) x WHERE to_regclass(x) IS NULL`, [MIG.DEPENDE_DE])).map((r) => r.x);
    console.log(`  ·  NO MEDIDO — la vista no existe en esta base${faltan.length ? ` (faltan ${faltan.join(', ')})` : ''}`);
    await db.end(); process.exit(2);
  }
  ok(/security_invoker=(true|on)/.test(v.o || ''), 'la vista es security_invoker: respeta el RLS de quien pregunta');

  await db.query('BEGIN');
  try {
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    const [antes] = await q(`SELECT count(*)::int n FROM commercial.v_customer_identity_resolution WHERE kepler_code = ANY($1)`, [LLAVES]);
    ok(antes.n === 0, 'control: las claves de la prueba no existían antes de sembrarlas');

    let folio = 0;
    const vende = async (clave, como) => {
      folio++;
      await db.query(`INSERT INTO kepler_ods.kdm1 (sucursal, c1, c2, c3, c4, c5, c6, c10, c43, c68)
                      VALUES ('01', 'ZT41', 'U', 'D', $1, 1, $2, $3, $4, now() - make_interval(days => $5))`,
        [como === 'otroDoc' ? 99 : 10, `ZT41${folio}`, ` ${clave} `, como === 'cancelada' ? 'C' : '', como === 'vieja' ? 100 : 5]);
    };
    for (const x of CLAVES) {
      for (const [i, suc] of (x.en || ['01']).entries()) {
        await db.query(`INSERT INTO kepler_ods.kdud (sucursal, c2, c3, c10, c13) VALUES ($1, $2, $3, $4, $5)`,
          [suc, x.c, i && x.n2 ? x.n2 : `ZT41 ${x.c}`, i && x.rfc2 ? x.rfc2 : x.rfc, x.grupo || 'G-01']);
      }
      if (x.vende) await vende(x.c, x.vende);
    }
    const [quien] = await q(`SELECT id FROM identity.users ORDER BY id LIMIT 1`);
    for (const [rfc, estado, queda, retiran] of DECISIONES) {
      await db.query(`INSERT INTO commercial.customer_duplicate_reviews (tenant_id, rfc_norm, estado, clave_conservar, claves_retirar, decidido_por, decidido_el)
                      VALUES ($1, $2, $3, $4, $5, $6, now())`, [TENANT, rfc, estado, queda, retiran, quien && quien.id]);
    }

    console.log('\n[2] Las reglas de D-g, caso por caso');
    const filas = await leer(MIG.SQL);
    for (const [, cond, msg] of comprobar(filas)) ok(cond, msg);
    if (fail) console.log(JSON.stringify(filas.map((r) => [r.kepler_code, r.identity_status, r.is_active, r.decision, r.resolution, r.pending_reason])));

    console.log('\n[3] El control: los mismos activos antes y después');
    const [c1] = await q(`
      WITH a AS (SELECT DISTINCT btrim(c10) k FROM kepler_ods.kdm1 WHERE c2='U' AND c3='D' AND c4 IN (5,8,10,12,13,40,41)
                    AND c68 >= now() - interval '90 days' AND coalesce(btrim(c43),'') <> 'C' AND btrim(coalesce(c10,'')) <> '')
      SELECT (SELECT count(*) FROM analytics.v_customer_identity v JOIN a ON a.k = v.kepler_code)::int identidad,
             (SELECT count(*) FROM commercial.v_customer_identity_resolution WHERE is_active)::int resolucion,
             (SELECT count(*) FROM commercial.v_customer_identity_resolution WHERE is_active AND resolution IS NOT NULL)::int repartidos`);
    ok(c1.identidad > 0 && c1.identidad === c1.resolucion && c1.resolucion === c1.repartidos,
      `la suma de los estados da los mismos ${c1.identidad} activos`, c1);

    console.log('\n[4] El rol de la app: ve lo suyo, y sin tenant dice que no sabe');
    await db.query('SAVEPOINT sp_rol');
    await db.query('SET LOCAL ROLE app_runtime');
    const app = await q(`SELECT * FROM commercial.v_customer_identity_resolution WHERE kepler_code = ANY($1)`, [LLAVES]);
    ok(comprobar(app).every(([, c]) => c), 'app_runtime con tenant lee exactamente lo mismo');
    const metas = await q(`SELECT key_group, target_pct::float8 pct, due_date::text vence FROM commercial.customer_identity_goals WHERE valid_to IS NULL ORDER BY 1`);
    ok(JSON.stringify(metas) === JSON.stringify([{ key_group: 'C', pct: 100, vence: '2026-12-24' }, { key_group: 'numeric', pct: 96, vence: '2026-12-24' }]),
      'la meta vigente es la D-e: C 100 % y numéricas 96 %, al 24-dic', metas);
    await db.query('SAVEPOINT sp_w');
    const escribe = await db.query(`UPDATE commercial.customer_identity_goals SET target_pct = 50`).then(() => true, (e) => e.code);
    await db.query('ROLLBACK TO SAVEPOINT sp_w');
    ok(escribe === '42501', 'la app no puede cambiar la meta', escribe);
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [OTRO]);
    ok((await q('SELECT 1 FROM commercial.customer_identity_goals')).length === 0, 'otra empresa no ve la meta');
    const ajena = await q(`SELECT decision FROM commercial.v_customer_identity_resolution WHERE kepler_code = $1`, [K.dist1]);
    ok(ajena.length === 1 && ajena[0].decision === 'pending', 'otra empresa no ve las decisiones de ésta');
    await db.query(`SELECT set_config('app.tenant_id', '', true)`);
    const sin = await q(`SELECT * FROM commercial.v_customer_identity_resolution WHERE kepler_code = ANY($1)`, [LLAVES]);
    for (const [, cond, msg] of comprobarSinTenant(sin)) ok(cond, msg);
    await db.query('ROLLBACK TO SAVEPOINT sp_rol');

    console.log('\n[5] Prueba negativa: cada mutante pone rojo SU candado');
    const RETIRADA = `CASE WHEN c.is_active THEN 'retired_still_selling' END`;
    const MUTANTES = [
      { id: 'reabierto', que: 'no mirar si entró otra clave', de: `WHEN NOT (g.codes <@ array_append(r.claves_retirar, r.clave_conservar)) THEN 'reopened'`, a: '' },
      { id: 'retirada', que: 'la retirada cuenta aunque siga vendiendo', de: RETIRADA, a: 'NULL' },
      { id: 'quieta', que: 'la retirada nunca cuenta', de: RETIRADA, a: `'retired_still_selling'` },
      { id: 'queda', que: 'la que se queda se trata como retirada', de: 'AND c.kepler_code <> d.kept_code', a: '' },
      { id: 'diverge', que: 'decidir tapa que la ficha no coincide', de: 'WHEN c.divergent_fields > 0 ', a: 'WHEN c.divergent_fields > 0 AND d.decision IS NULL ' },
      { id: 'disputa', que: 'decidir tapa los dos RFC', de: `WHEN c.identity_status = 'disputed_key' `, a: `WHEN c.identity_status = 'disputed_key' AND d.decision IS NULL ` },
      { id: 'activa', que: 'la venta cancelada cuenta como venta', de: `AND coalesce(btrim(m.c43), '') <> 'C'`, a: '' },
      { id: 'enie', que: 'la decisión se busca sin la Ñ ni el &', de: 'r.rfc_norm = g.rfc', a: `r.rfc_norm = regexp_replace(g.rfc, '[^A-Z0-9]', '', 'g')` },
      { id: 'interna', que: 'la cuenta interna entra a la meta', de: `WHEN is_internal                       THEN 'excluded'`, a: '' },
      { id: 'nulos', que: 'sin tenant se publica «sin decidir»', sinTenant: true, de: 'public.current_tenant_id() IS NOT NULL AS decisions_visible', a: 'true AS decisions_visible' },
    ];
    for (const m of MUTANTES) {
      const sql = MIG.SQL.split(m.de).join(m.a);
      if (sql === MIG.SQL) { ok(false, `el mutante «${m.que}» no cambió nada: el texto de la vista cambió y la negativa ya no muerde`); continue; }
      await db.query('SAVEPOINT sp_mut');
      try {
        if (m.sinTenant) {
          await db.query('SET LOCAL ROLE app_runtime');
          await db.query(`SELECT set_config('app.tenant_id', '', true)`);
        }
        const c = (m.sinTenant ? comprobarSinTenant : comprobar)(await leer(sql)).find(([id]) => id === m.id);
        ok(c && c[1] === false, `mutante «${m.que}» → el candado «${m.id}» se pone ROJO`);
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT sp_mut');
      }
    }
  } finally {
    await db.query('ROLLBACK');
  }

  const [queda] = await q(`SELECT (SELECT count(*) FROM kepler_ods.kdud WHERE c2 = ANY($1)) + (SELECT count(*) FROM kepler_ods.kdm1 WHERE c1 = 'ZT41') AS n`, [LLAVES]);
  ok(Number(queda.n) === 0, 'ROLLBACK real: no quedó ningún dato de la prueba');
  await db.end();
  console.log(`\n  ${pass} ✓ · ${fail} ✗`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
