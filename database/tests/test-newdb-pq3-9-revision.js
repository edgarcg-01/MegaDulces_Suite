#!/usr/bin/env node
/**
 * [PQ.3.9] Compras › Proveedores › Revisión — la periodicidad de la revisión de negocio, contra base REAL.
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 * `commercial.supplier_review_cadence` (anexo C §10.21, DC10, DC47). Antes de que exista la API, lo que tiene que ser
 * verdad en la base:
 *
 *  1. **La lista del código = el CHECK.** `PERIODOS_REVISION` de `libs/contracts/src/http/supplier-reviews.contract.ts`
 *     es EXACTAMENTE lo que acepta el CHECK, y los topes del contrato son los de la base.
 *  2. **Los casos entran:** trimestral, semestral, anual y «a pedido», con y sin nota; se leen como se guardaron.
 *  3. **Negativas, una por regla:** periodo desconocido; clave en blanco o de más de 20; nota en blanco o de más de 300;
 *     DOS periodicidades vivas para el mismo proveedor; quitada sin quién o con quién y sin cuándo; sin clave, sin
 *     periodo o sin quién la creó.
 *  4. **Quitar es fechar:** una periodicidad quitada (`deleted_at`) libera al proveedor para una nueva.
 *  5. **Como `app_runtime`** (el rol de prod): cambia el periodo y quita con UPDATE, NO puede borrar; con otro tenant
 *     (RLS) no ve nada ni puede escribir.
 *
 * Todo dentro de una transacción que se REVIERTE: no deja filas.
 * ⚠️ Sin la tabla (migración 20261129193857 sin aplicar) sale con 2 = NO MEDIDO, nunca ✔.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const { Client } = require('pg');
const fs = require('fs');
const path = require('path');

const DST = process.env.DATABASE_URL_NEW_RUNTIME || process.env.DATABASE_URL_NEW
  || (() => { throw new Error('falta DATABASE_URL_NEW_RUNTIME o DATABASE_URL_NEW'); })();
const TENANT = process.env.TENANT_ID || '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';
const CONTRATO = path.join(__dirname, '..', '..', 'libs', 'contracts', 'src', 'http', 'supplier-reviews.contract.ts');

let ok = 0, fail = 0, nm = 0;
const P = (m) => { ok++; console.log(`  ✔ ${m}`); };
const F = (m) => { fail++; console.log(`  ✘ ${m}`); };
const NM = (m) => { nm++; console.log(`  ○ NO MEDIDO — ${m}`); };

/** Una lista `export const NOMBRE … = [ … ]` leída del CÓDIGO (no copiada aquí: una copia se queda vieja). */
function lista(nombre) {
  const m = fs.readFileSync(CONTRATO, 'utf8').match(new RegExp(`export const ${nombre}\\b[^=]*=\\s*\\[([^\\]]*)\\]`));
  if (!m) throw new Error(`no encontré ${nombre} en ${CONTRATO}`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
}
const numero = (nombre) => {
  const m = fs.readFileSync(CONTRATO, 'utf8').match(new RegExp(`export const ${nombre} = (\\d+)`));
  if (!m) throw new Error(`no encontré ${nombre} en ${CONTRATO}`);
  return Number(m[1]);
};

require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-9-revision', { url: DST });

(async () => {
  const c = new Client({ connectionString: DST });
  await c.connect();
  let dest = (await c.query('SELECT current_user u, current_database() d')).rows[0];
  console.log(`\n[PQ.3.9] la periodicidad de la revisión de negocio  —  ${dest.u}@${dest.d}\n`);

  const existe = (await c.query(`SELECT to_regclass('commercial.supplier_review_cadence') IS NOT NULL ok`)).rows[0].ok;
  if (!existe) {
    NM('commercial.supplier_review_cadence no existe (migración 20261129193857 sin aplicar)');
    await c.end();
    process.exit(2);
  }

  // 1. La lista del código = el CHECK; los topes del contrato = los de la base.
  const contrato = lista('PERIODOS_REVISION');
  const defs = (await c.query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
                                WHERE conrelid = 'commercial.supplier_review_cadence'::regclass AND contype = 'c'`)).rows.map((r) => r.def);
  const enCheck = [...new Set(defs.flatMap((d) => {
    const out = [];
    for (const m of d.matchAll(/^CHECK \(\(period = ANY \(ARRAY\[([^\]]+)\]\)\)\)$/g)) out.push(...[...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
    return out;
  }))].sort();
  if (enCheck.length && JSON.stringify(enCheck) === JSON.stringify(contrato)) P(`period: el contrato y el CHECK aceptan lo mismo (${contrato.join(', ')})`);
  else F(`period: el contrato dice [${contrato}] y el CHECK acepta [${enCheck}]`);
  const MAXN = numero('MAX_NOTA_PERIODICIDAD');
  const MAXK = numero('MAX_CLAVE_PROVEEDOR_REVISION');

  if (dest.u !== 'app_runtime') {
    try { await c.query('SET ROLE app_runtime'); dest = { ...dest, u: (await c.query('SELECT current_user u')).rows[0].u }; console.log(`  ⓘ SET ROLE app_runtime (la conexión entró como otro usuario)`); }
    catch { /* se declara abajo */ }
  }
  const comoRuntime = dest.u === 'app_runtime';

  await c.query('BEGIN');
  const sp = async (nombre, fn) => {
    await c.query(`SAVEPOINT ${nombre}`);
    try { return await fn(); } finally { await c.query(`ROLLBACK TO SAVEPOINT ${nombre}`); }
  };
  const fija = (p) => c.query(`
    INSERT INTO commercial.supplier_review_cadence (tenant_id, supplier_code, period, note, created_by, updated_by, deleted_at, deleted_by)
    VALUES (current_tenant_id(), $1, $2, $3, $4, $4, $5, $6)
    RETURNING id`, ['code' in p ? p.code : 'PQ39-A', 'period' in p ? p.period : 'quarter', p.note === undefined ? null : p.note,
    'by' in p ? p.by : 'prueba', p.deletedAt ?? null, p.deletedBy ?? null]).then((x) => x.rows[0].id);
  const rebota = async (nombre, codigo, fn, que) => sp(nombre, async () => {
    try { await fn(); F(`entró: ${que}`); }
    catch (e) { if (e.code === codigo) P(`negativa: ${que} → ${codigo}`); else F(`${que} falló por otra cosa: ${e.code} ${e.message}`); }
  });

  try {
    await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);

    // 2. Los casos entran.
    // Cada caso por separado: si uno rebota, la prueba lo nombra en vez de caerse.
    const entra = async (p, que) => {
      await c.query('SAVEPOINT caso');
      try { const id = await fija(p); await c.query('RELEASE SAVEPOINT caso'); return id; }
      catch (e) { await c.query('ROLLBACK TO SAVEPOINT caso'); F(`no entró ${que}: ${e.code} ${e.message}`); return null; }
    };
    const tri = await entra({ code: 'PQ39-A', period: 'quarter' }, 'la trimestral');
    const sem = await entra({ code: 'PQ39-B', period: 'semester', note: 'Compra estable: con dos al año basta' }, 'la semestral con nota');
    const anu = await entra({ code: 'PQ39-C', period: 'year' }, 'la anual');
    const ped = await entra({ code: 'PQ39-D', period: 'on_request', note: 'Lo atiende Dirección directo' }, 'la «a pedido» con nota');
    if ([tri, sem, anu, ped].every(Boolean)) P('entran: trimestral · semestral con nota · anual · a pedido con nota');
    const leido = (await c.query(`SELECT supplier_code, period, note, deleted_at FROM commercial.supplier_review_cadence WHERE id = $1`, [sem])).rows[0];
    if (leido.supplier_code === 'PQ39-B' && leido.period === 'semester' && leido.note === 'Compra estable: con dos al año basta' && leido.deleted_at === null) {
      P('se lee como se guardó: clave, periodo, nota y viva');
    } else F(`se lee distinto: ${JSON.stringify(leido)}`);
    if (await fija({ code: 'x'.repeat(MAXK), note: 'n'.repeat(MAXN) })) P(`entran la clave de ${MAXK} y la nota de ${MAXN} caracteres exactos (los topes del contrato)`);

    // 3. Negativas.
    const CK = '23514';
    await rebota('periodo', CK, () => fija({ code: 'PQ39-E', period: 'monthly' }), 'periodo desconocido «monthly»');
    await rebota('clave_blanca', CK, () => fija({ code: '   ' }), 'clave del proveedor en blanco');
    await rebota('clave_larga', CK, () => fija({ code: 'x'.repeat(MAXK + 1) }), `clave de ${MAXK + 1} caracteres`);
    await rebota('nota_blanca', CK, () => fija({ code: 'PQ39-E', note: '   ' }), 'nota en blanco');
    await rebota('nota_larga', CK, () => fija({ code: 'PQ39-E', note: 'n'.repeat(MAXN + 1) }), `nota de ${MAXN + 1} caracteres`);
    await rebota('dos_vivas', '23505', () => fija({ code: 'PQ39-A', period: 'year' }), 'DOS periodicidades vivas para el mismo proveedor');
    await rebota('quitada_sin_quien', CK, () => fija({ code: 'PQ39-E', deletedAt: '2026-11-29T18:00:00Z' }), 'quitada sin quién');
    await rebota('quien_sin_cuando', CK, () => fija({ code: 'PQ39-E', deletedBy: 'prueba' }), 'con quién la quitó y sin cuándo');
    await rebota('sin_clave', '23502', () => fija({ code: null }), 'sin clave del proveedor');
    await rebota('sin_periodo', '23502', () => fija({ period: null, code: 'PQ39-E' }), 'sin periodo');
    await rebota('sin_quien_crea', '23502', () => fija({ code: 'PQ39-E', by: null }), 'sin quién la fijó');

    // 4. Quitar es fechar: la quitada libera al proveedor.
    await sp('quitar_y_volver', async () => {
      await c.query(`UPDATE commercial.supplier_review_cadence SET deleted_at = now(), deleted_by = 'prueba' WHERE id = $1`, [tri]);
      const otra = await fija({ code: 'PQ39-A', period: 'semester' }).catch((e) => { F(`la quitada NO libera al proveedor: ${e.code} ${e.message}`); return null; });
      if (!otra) return; // la transacción quedó abortada en este savepoint: el finally la regresa
      const vivas = (await c.query(`SELECT count(*)::int n FROM commercial.supplier_review_cadence WHERE supplier_code = 'PQ39-A' AND deleted_at IS NULL`)).rows[0].n;
      if (otra && vivas === 1) P('quitada con fecha, el mismo proveedor recibe una nueva y sigue habiendo UNA viva');
      else F(`tras quitar: nueva=${!!otra}, vivas=${vivas}`);
    });

    // 5. Permisos de app_runtime y RLS.
    const deleteDePorDefecto = (await c.query(`
      SELECT EXISTS (SELECT 1 FROM pg_default_acl d, aclexplode(d.defaclacl) a
                      WHERE d.defaclnamespace = 'commercial'::regnamespace AND d.defaclobjtype = 'r'
                        AND a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'app_runtime')
                        AND a.privilege_type = 'DELETE') AS si`)).rows[0].si;
    if (comoRuntime && !deleteDePorDefecto) {
      NM('esta base no da DELETE por defecto a app_runtime en commercial (prod sí): «no puede borrar» no prueba el REVOKE');
    }
    if (comoRuntime) {
      await rebota('borrar', '42501', () => c.query(`DELETE FROM commercial.supplier_review_cadence WHERE id = $1`, [anu]), 'app_runtime BORRA una periodicidad (se quita con fecha)');
      await sp('cambia', async () => {
        const n = (await c.query(`UPDATE commercial.supplier_review_cadence
                                     SET period = 'semester', updated_by = 'prueba', updated_at = now()
                                   WHERE id = $1`, [anu])).rowCount;
        if (n === 1) P('app_runtime cambia el periodo con UPDATE');
        else F(`cambiar tocó ${n} filas`);
      });
      await sp('rls', async () => {
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [OTRO]);
        const n = (await c.query(`SELECT count(*)::int n FROM commercial.supplier_review_cadence WHERE supplier_code LIKE 'PQ39-%'`)).rows[0].n;
        if (n === 0) P('RLS: con otro tenant no se ve ninguna periodicidad');
        else F(`RLS: otro tenant ve ${n} periodicidades ajenas`);
        await rebota('rls_insert', '42501', () => c.query(`
          INSERT INTO commercial.supplier_review_cadence (tenant_id, supplier_code, period, created_by)
          VALUES ($1, 'PQ39-F', 'quarter', 'prueba')`, [TENANT]),
        'insertar con el tenant de OTRO (WITH CHECK)');
      });
    } else {
      NM(`permisos y RLS de app_runtime: la prueba corrió como ${dest.u} y no pudo hacer SET ROLE app_runtime`);
    }
  } finally {
    await c.query('ROLLBACK');
  }

  console.log(`\n${ok} ✔ · ${fail} ✘ · ${nm} ○ NO MEDIDO\n`);
  await c.end();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
