'use strict';
/**
 * `[CANON.7.9]` — Bancos, balanza y proveedores de ContPAQi dejan de ser COPIAS y pasan a ser VISTAS sobre la réplica
 * `contpaqi_ods` (regla principal: derivar, no copiar). Autorizado por Edgar el 2026-12-07 («empuja y prepara las
 * vistas»), incluido borrar las tres tablas copia.
 *
 *   analytics.contpaqi_bank_movements  ← ct_movimientospoliza ⋈ ct_cuentas (102…, afectable) ⋈ ct_polizas, desde 2024
 *   analytics.contpaqi_ledger_monthly  ← ct_saldoscuentas (tipo 2 cargos / 3 abonos / 1 saldo inicial) ⋈ ct_cuentas
 *                                        (afectable) ⋈ ct_ejercicios ⋈ ct_agrupadoressat, por cuenta × año × periodo
 *   analytics.contpaqi_suppliers       ← ct_proveedores
 *
 * Mismo nombre, mismas columnas, mismos tipos y mismo orden: ningún lector cambia. `tenant_id` es la constante de
 * Mega Dulces (la réplica es de una sola empresa, como `v_contpaqi_cfdi_poliza`); `computed_at` es cuándo la réplica
 * sincronizó el renglón (`_synced_at`).
 *
 * ── Lo medido antes (prod `md`, sólo lectura, 2026-12-07, sid 7688376744939610156) ──────────────────────────
 *  Cada cuerpo de vista contra su tabla, celda por celda:
 *  · Bancos: 171,281 = 171,281 movimientos, las 15 columnas iguales salvo `concepto` en **1,886**: la COPIA es la rancia.
 *    Contabilidad editó el encabezado de esas pólizas («falta Compl de PAGO LUZ» → «PAGO LUZ») y el importer, que
 *    comparaba la versión del MOVIMIENTO, nunca se enteró.
 *  · Balanza: 58,959 iguales; **49 sólo en la tabla** (los renglones que contabilidad ya dejó en cero, `[CANON.7.8]`:
 *    $12.9 M de abonos fantasma en la Cuenta de Cuadre) y 9 importes distintos, todos de noviembre: la tabla se
 *    escribió a las 14:25 y la réplica trae esos renglones de 15:00–16:07. Es frescura, no fórmula.
 *  · Proveedores: 3,444 = 3,444, cero diferencias.
 *  · Redondeo: `round(x::numeric, 2)` y el `Math.round(x*100)/100` de los importers dan lo mismo en las 206,359 celdas
 *    de la balanza y los 411,019 movimientos desde 2024: cero diferencias.
 *  · Claves: ninguna póliza, saldo, cuenta afectable ni proveedor repetido en la réplica; ninguna (cuenta, ejercicio)
 *    con cargos sin abonos o al revés (62,576 pares).
 *  · Costo por consulta (sin los índices de `20261207160943`): bancos 134–543 ms; balanza completa 1.6 s (la tabla,
 *    71 ms), un mes 0.66 s, una cuenta 0.12–0.15 s.
 *
 * ── Qué hace, en UNA transacción ───────────────────────────────────────────────────────────────────────────
 *  1. Por cada copia que siga siendo tabla, compara llaves contra su vista. ⛔ Si a la vista le faltan más de
 *     max(500, 1 %) de las filas de la tabla —la réplica vacía o en plena carga completa— NO cambia nada y aborta.
 *     Si la vista repite una llave (un JOIN que multiplica), aborta.
 *  2. Guarda la definición VIVA de las vistas que dependen de las copias (hoy `v_expense_arbiter`, `v_supplier_rfc` y,
 *     sobre ésta, `v_supplier_account_proposal` y `v_pago_sugerido`), con sus permisos y comentarios; las borra, de la
 *     más lejana a la más cercana. Si depende algo que no es una vista (una vista materializada), aborta.
 *  3. Borra las tres tablas copia y crea las vistas, con los permisos que tenía cada tabla.
 *  4. Recrea las dependientes desde lo guardado, con sus permisos y comentarios, y verifica que contesten.
 *  Imprime, por copia, antes → después: filas, lo que se va (rancio) y lo que llega (lo que la copia no tenía).
 *
 * ⚠️ Lo que NO puede: una carga COMPLETA manual de la réplica (`replicate-contpaqi.js --apply` sin `--sync`) vacía
 *    con `TRUNCATE` y rellena fuera de transacción; mientras corre, las vistas se leen a medias. Va fuera de horario.
 *    La sincronía de cada 5 min recopia por tramos, cada tramo en su transacción.
 *
 * ── Ensayada contra prod el 2026-12-07, en una transacción que se DESHIZO ─────────────────────────────────
 *  up() → up() otra vez → down() → ROLLBACK, desde el pod `api` (el entorno del aplicador). Verde en los 10 controles:
 *  las tres copias quedan vista con la misma firma de columnas y tipos, los mismos permisos (app_runtime, dev_ro); las 4
 *  dependientes vuelven con la misma definición, permisos y comentario; up() de nuevo no cambia nada; down() devuelve
 *  tablas con su PK y los mismos permisos. up() tardó 8.5 s, down() 6.0 s. Las 9 consultas de los lectores dieron las
 *  mismas filas (salvo la balanza de noviembre: 396 → 394, los renglones que ContPAQi ya dejó en cero). En vista:
 *  bancos 152–245 ms, balanza por cuenta 369 ms, un mes 879 ms, `v_expense_arbiter` 1.8 s (en tabla, 245 ms).
 *
 * Sin la réplica (dev o CI sin datos) no hace nada: las copias siguen siendo tablas. Idempotente: si ya son vistas,
 * las reemplaza con la misma definición. La prueba: `database/tests/test-newdb-contpaqi-{bank,ledger,efos}.js`.
 *
 * @param { import("knex").Knex } knex
 */

const ODS = 'contpaqi_ods';
const FUENTES = ['ct_movimientospoliza', 'ct_cuentas', 'ct_polizas', 'ct_saldoscuentas', 'ct_ejercicios', 'ct_agrupadoressat',
  'ct_proveedores'];
// La réplica es de una sola empresa, sin tenant: la vista lo declara, como las de `kepler_ods`.
const TENANT = `'00000000-0000-0000-0000-00000000d01c'::uuid`;
const anioMes = (ej, per) => `${ej}::text || '-' || CASE WHEN ${per} <= 12 THEN lpad(${per}::text, 2, '0') ELSE ${per}::text END`;

const BANCOS = `
SELECT ${TENANT} AS tenant_id,
       m.id::bigint AS id_movimiento,
       btrim(c.codigo) AS cuenta,
       COALESCE(btrim(c.nombre), '') AS cuenta_nombre,
       m.fecha::date AS fecha,
       CASE WHEN m.tipomovto THEN 'retiro' ELSE 'deposito' END AS flujo,
       round(m.importe::numeric, 2) AS importe,
       m.ejercicio,
       m.periodo,
       ${anioMes('m.ejercicio', 'm.periodo')} AS anio_mes,
       m.tipopol AS poliza_tipo,
       m.folio AS poliza_folio,
       NULLIF(m.guid, '') AS poliza_guid,
       NULLIF(btrim(p.concepto), '') AS concepto,
       NULLIF(btrim(m.referencia), '') AS referencia,
       m.esconciliado AS es_conciliado,
       m._synced_at AS computed_at,
       m.rowversion::bigint AS src_row_version
  FROM ${ODS}.ct_movimientospoliza m
  JOIN ${ODS}.ct_cuentas c ON c.id = m.idcuenta AND c.codigo LIKE '102%' AND c.afectable = 1
  LEFT JOIN ${ODS}.ct_polizas p
         ON p.ejercicio = m.ejercicio AND p.periodo = m.periodo AND p.tipopol = m.tipopol AND p.folio = m.folio
 WHERE m.ejercicio >= 2024`;

const PERIODOS = Array.from({ length: 14 }, (_, i) => `(${i + 1}, k.importes${i + 1}, a.importes${i + 1})`).join(', ');
const BALANZA = `
SELECT ${TENANT} AS tenant_id,
       btrim(c.codigo) AS cuenta,
       COALESCE(btrim(c.nombre), '') AS cuenta_nombre,
       c.afectable = 1 AS cuenta_afectable,
       left(btrim(c.codigo), 1) AS familia,
       NULLIF(btrim(g.codigo), '') AS agrupador_sat,
       NULLIF(btrim(g.nombre), '') AS agrupador_sat_nombre,
       e.ejercicio,
       v.periodo,
       ${anioMes('e.ejercicio', 'v.periodo')} AS anio_mes,
       COALESCE(round(i.saldoini::numeric, 2), 0) AS saldo_ini,
       v.cargos,
       v.abonos,
       v.cargos - v.abonos AS neto,
       GREATEST(k._synced_at, a._synced_at, c._synced_at) AS computed_at
  FROM (SELECT * FROM ${ODS}.ct_saldoscuentas WHERE tipo = 2) k
  FULL JOIN (SELECT * FROM ${ODS}.ct_saldoscuentas WHERE tipo = 3) a
         ON a.idcuenta = k.idcuenta AND a.ejercicio = k.ejercicio
  JOIN ${ODS}.ct_cuentas c ON c.id = COALESCE(k.idcuenta, a.idcuenta) AND c.afectable = 1
  JOIN ${ODS}.ct_ejercicios e ON e.id = COALESCE(k.ejercicio, a.ejercicio)
  LEFT JOIN ${ODS}.ct_agrupadoressat g ON g.id = c.idagrupadorsat
  LEFT JOIN ${ODS}.ct_saldoscuentas i ON i.idcuenta = c.id AND i.ejercicio = e.id AND i.tipo = 1
 CROSS JOIN LATERAL (
   SELECT p.periodo, COALESCE(round(p.cargo::numeric, 2), 0) AS cargos, COALESCE(round(p.abono::numeric, 2), 0) AS abonos
     FROM (VALUES ${PERIODOS}) p(periodo, cargo, abono)
 ) v
 WHERE v.cargos <> 0 OR v.abonos <> 0`;

const PROVEEDORES = `
SELECT ${TENANT} AS tenant_id,
       btrim(p.codigo) AS codigo,
       NULLIF(btrim(p.nombre), '') AS nombre,
       NULLIF(upper(btrim(p.rfc)), '') AS rfc,
       p.tipotercero AS tipo_tercero,
       p.retencioniva::numeric AS retencion_iva,
       p.retencionisr::numeric AS retencion_isr,
       p._synced_at AS computed_at
  FROM ${ODS}.ct_proveedores p
 WHERE NULLIF(btrim(p.codigo), '') IS NOT NULL`;

/** Las tres copias. `suma` es lo que se imprime antes → después; `pk` e `indices`, lo que `down()` le devuelve a la tabla. */
const COPIAS = [
  { nombre: 'analytics.contpaqi_bank_movements', cuerpo: BANCOS, llave: ['id_movimiento'],
    suma: `round(sum(importe) FILTER (WHERE flujo = 'deposito'), 2)::text || ' dep / ' || round(sum(importe) FILTER (WHERE flujo = 'retiro'), 2)::text || ' ret'`,
    indices: ['CREATE INDEX IF NOT EXISTS ix_cpq_bank_cuenta_mes ON analytics.contpaqi_bank_movements (tenant_id, cuenta, anio_mes)',
      'CREATE INDEX IF NOT EXISTS ix_cpq_bank_mes_flujo ON analytics.contpaqi_bank_movements (tenant_id, anio_mes, flujo)'],
    comentario: '[CANON.7.9] VISTA sobre la replica contpaqi_ods (ya no es copia): movimientos de poliza sobre cuentas de banco 102 afectables, desde 2024. Cargo = deposito, abono = retiro. concepto = el del encabezado de la poliza, vigente. computed_at = cuando la replica sincronizo el movimiento.' },
  { nombre: 'analytics.contpaqi_ledger_monthly', cuerpo: BALANZA, llave: ['cuenta', 'ejercicio', 'periodo'],
    suma: `round(sum(cargos), 2)::text || ' C / ' || round(sum(abonos), 2)::text || ' A'`,
    indices: [],
    comentario: '[CANON.7.9] VISTA sobre la replica contpaqi_ods (ya no es copia): balanza de ContPAQi por cuenta afectable x ejercicio x periodo (1-14), de SaldosCuentas. Solo renglones con cargos o abonos. Lo que contabilidad deja en cero desaparece solo. computed_at = cuando la replica sincronizo el renglon.' },
  { nombre: 'analytics.contpaqi_suppliers', cuerpo: PROVEEDORES, llave: ['codigo'],
    suma: `count(rfc)::text || ' con RFC'`,
    indices: [],
    comentario: '[CANON.7.9] VISTA sobre la replica contpaqi_ods (ya no es copia): proveedores de ContPAQi con su RFC en mayusculas. computed_at = cuando la replica sincronizo el proveedor.' },
];

const pkDe = (c) => `${c.nombre.split('.')[1]}_pkey`;
const relkind = async (knex, nombre) => (await knex.raw(`SELECT c.relkind FROM pg_class c WHERE c.oid = to_regclass(?)`, [nombre])).rows[0]?.relkind || null;

/** Los permisos de un objeto, sin los del dueño: (a quién, qué). `PUBLIC` es el grantee 0. */
const permisos = async (knex, nombre) => (await knex.raw(`
  SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS grantee, a.privilege_type AS priv
    FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) a
   WHERE c.oid = to_regclass(?) AND a.grantee <> c.relowner`, [nombre])).rows;
const conceder = async (knex, nombre, lista) => {
  for (const p of lista) await knex.raw(`GRANT ${p.priv} ON ${nombre} TO ${p.grantee}`);
};

/**
 * Las vistas que dependen (directa o transitivamente) de los objetos dados, con lo necesario para recrearlas tal cual.
 * `prof` = la distancia más larga desde una copia: se borran de mayor a menor y se crean al revés.
 */
async function dependientes(knex, nombres) {
  const filas = (await knex.raw(`
    WITH RECURSIVE dep(oid, prof) AS (
      SELECT r.ev_class, 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = ANY(?::regclass[]) AND r.ev_class <> d.refobjid
      UNION
      SELECT r.ev_class, dep.prof + 1 FROM dep JOIN pg_depend d ON d.refobjid = dep.oid
        JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND r.ev_class <> d.refobjid
    )
    SELECT quote_ident(n.nspname) || '.' || quote_ident(c.relname) AS nombre, c.relkind, max(dep.prof) AS prof,
           pg_get_viewdef(c.oid) AS def, c.reloptions AS opciones, obj_description(c.oid, 'pg_class') AS comentario,
           pg_get_userbyid(c.relowner) AS dueno,
           (SELECT coalesce(json_agg(json_build_object('col', quote_ident(a.attname), 'txt', d.description)), '[]'::json)
              FROM pg_description d JOIN pg_attribute a ON a.attrelid = d.objoid AND a.attnum = d.objsubid
             WHERE d.objoid = c.oid AND d.classoid = 'pg_class'::regclass AND d.objsubid > 0) AS col_comentarios
      FROM dep JOIN pg_class c ON c.oid = dep.oid JOIN pg_namespace n ON n.oid = c.relnamespace
     GROUP BY n.nspname, c.relname, c.oid, c.relkind, c.reloptions, c.relowner
     ORDER BY max(dep.prof) DESC, 1`, [nombres])).rows;
  const raras = filas.filter((f) => f.relkind !== 'v');
  if (raras.length) {
    throw new Error(`[CANON.7.9] de las copias depende algo que no es una vista (${raras.map((f) => `${f.nombre} relkind=${f.relkind}`).join(', ')}):`
      + ' esta migración no sabe recrearlo. No se cambia nada.');
  }
  for (const f of filas) f.permisos = await permisos(knex, f.nombre);
  return filas;
}
async function borrarDependientes(knex, deps) {
  for (const d of deps) await knex.raw(`DROP VIEW ${d.nombre}`); // ya vienen de la más lejana a la más cercana
}
async function recrearDependientes(knex, deps) {
  const yo = (await knex.raw('SELECT current_user AS u')).rows[0].u;
  for (const d of [...deps].reverse()) {
    const con = d.opciones && d.opciones.length ? ` WITH (${d.opciones.join(', ')})` : '';
    await knex.raw(`CREATE VIEW ${d.nombre}${con} AS ${crudo(d.def)}`);
    if (d.dueno !== yo) await knex.raw(`ALTER VIEW ${d.nombre} OWNER TO ${knex.raw('??', [d.dueno]).toQuery()}`);
    await conceder(knex, d.nombre, d.permisos);
    // ⛔ `COMMENT ON` no admite parámetros ligados: el texto va como literal escapado.
    if (d.comentario != null) await knex.raw(`COMMENT ON VIEW ${d.nombre} IS ${literal(d.comentario)}`);
    for (const cc of d.col_comentarios || []) await knex.raw(`COMMENT ON COLUMN ${d.nombre}.${cc.col} IS ${literal(cc.txt)}`);
    await knex.raw(`SELECT 1 FROM ${d.nombre} LIMIT 1`); // que conteste, no sólo que exista
  }
}
const literal = (s) => crudo(`'${String(s).replace(/'/g, "''")}'`);
/** `knex.raw` toma todo `?` como parámetro: en un texto que no escribimos nosotros (la definición viva de una vista, un
 * comentario) puede haber uno —una regex, un operador JSON— y se escapa. */
const crudo = (s) => String(s).replace(/\?/g, '\\?');

exports.up = async function up(knex) {
  const hay = (await knex.raw(`SELECT ${FUENTES.map((t, i) => `to_regclass('${ODS}.${t}') AS t${i}`).join(', ')}`)).rows[0];
  if (Object.values(hay).some((v) => !v)) {
    console.log(`  · [CANON.7.9] sin la réplica ${ODS} en esta base: las copias siguen siendo tablas`);
    return;
  }
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '600s'`);

  // 1. Antes de tocar nada: cada copia contra su vista.
  const tablas = [];
  for (const c of COPIAS) {
    const k = await relkind(knex, c.nombre);
    const on = c.llave.map((l) => `t.${l} = v.${l}`).join(' AND ');
    const [u] = (await knex.raw(`WITH v AS (${c.cuerpo})
      SELECT count(*) AS filas, count(DISTINCT (${c.llave.join(', ')})) AS llaves, ${c.suma} AS suma FROM v`)).rows;
    if (Number(u.filas) !== Number(u.llaves)) {
      throw new Error(`[CANON.7.9] la vista de ${c.nombre} repite llaves (${u.filas} filas, ${u.llaves} llaves distintas): no se cambia nada.`);
    }
    c.despues = u;
    if (k === 'v') { c.yaEraVista = true; continue; }
    if (k !== 'r') throw new Error(`[CANON.7.9] ${c.nombre} no es tabla ni vista (relkind=${k}): no se cambia nada.`);
    const [a] = (await knex.raw(`WITH v AS (${c.cuerpo}), t AS (SELECT * FROM ${c.nombre})
      SELECT (SELECT count(*) FROM t) AS filas, (SELECT ${c.suma} FROM t) AS suma,
             count(*) FILTER (WHERE v.${c.llave[0]} IS NULL) AS solo_tabla,
             count(*) FILTER (WHERE t.${c.llave[0]} IS NULL) AS solo_vista
        FROM t FULL JOIN v ON ${on}`)).rows;
    const tope = Math.max(500, Math.ceil(Number(a.filas) * 0.01));
    if (Number(a.solo_tabla) > tope) {
      throw new Error(`[CANON.7.9] a la vista de ${c.nombre} le faltan ${a.solo_tabla} de ${a.filas} filas de la tabla (tope ${tope}):`
        + ' ¿la réplica está vacía o en plena carga completa? No se cambia nada.');
    }
    c.antes = a;
    tablas.push(c);
  }

  // 2. Las dependientes, guardadas y borradas.
  const deps = await dependientes(knex, COPIAS.map((c) => c.nombre));

  // 3. Las copias: fuera las tablas, dentro las vistas, con los permisos que tenía cada una.
  await borrarDependientes(knex, deps);
  for (const c of COPIAS) {
    const lista = await permisos(knex, c.nombre);
    if (c.yaEraVista) await knex.raw(`CREATE OR REPLACE VIEW ${c.nombre} AS ${c.cuerpo}`);
    else {
      await knex.raw(`DROP TABLE ${c.nombre}`);
      await knex.raw(`CREATE VIEW ${c.nombre} AS ${c.cuerpo}`);
    }
    await conceder(knex, c.nombre, lista);
    await knex.raw(`COMMENT ON VIEW ${c.nombre} IS ${literal(c.comentario)}`);
  }

  // 4. Las dependientes, de vuelta y contestando.
  await recrearDependientes(knex, deps);

  for (const c of COPIAS) {
    const d = c.despues;
    if (c.yaEraVista) { console.log(`  · [CANON.7.9] ${c.nombre}: ya era vista; se reemplazó igual (${d.filas} filas)`); continue; }
    const a = c.antes;
    console.log(`  ✓ [CANON.7.9] ${c.nombre}: tabla ${a.filas} filas → vista ${d.filas}`
      + ` · se van ${a.solo_tabla} que ContPAQi ya no tiene · llegan ${a.solo_vista} que la copia no tenía`
      + ` · ${a.suma} → ${d.suma}`);
  }
  console.log(`  ✓ [CANON.7.9] recreadas ${deps.length} vistas dependientes: ${deps.map((d) => d.nombre).join(', ') || 'ninguna'}`);
};

/**
 * Devuelve cada copia a TABLA con lo que la réplica tiene hoy (no hay importer que la vuelva a llenar: se retiraron
 * con esta migración), con su llave e índices de antes, sus permisos, y recrea las dependientes.
 */
exports.down = async function down(knex) {
  const vistas = [];
  for (const c of COPIAS) if ((await relkind(knex, c.nombre)) === 'v') vistas.push(c);
  if (!vistas.length) return;
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  await knex.raw(`SET LOCAL statement_timeout = '600s'`);
  const deps = await dependientes(knex, vistas.map((c) => c.nombre));
  await borrarDependientes(knex, deps);
  for (const c of vistas) {
    const lista = await permisos(knex, c.nombre);
    const corto = c.nombre.split('.')[1];
    await knex.raw(`CREATE TABLE analytics.${corto}__canon79 AS SELECT * FROM ${c.nombre}`);
    await knex.raw(`DROP VIEW ${c.nombre}`);
    await knex.raw(`ALTER TABLE analytics.${corto}__canon79 RENAME TO ${corto}`);
    await knex.raw(`ALTER TABLE ${c.nombre} ADD CONSTRAINT ${pkDe(c)} PRIMARY KEY (tenant_id, ${c.llave.join(', ')})`);
    await knex.raw(`ALTER TABLE ${c.nombre} ALTER COLUMN computed_at SET DEFAULT now()`);
    for (const ix of c.indices) await knex.raw(ix);
    await conceder(knex, c.nombre, lista);
  }
  await recrearDependientes(knex, deps);
};
