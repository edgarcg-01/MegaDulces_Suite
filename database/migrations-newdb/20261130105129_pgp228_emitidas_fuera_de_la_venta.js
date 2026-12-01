'use strict';
/**
 * `[PGP.228]` — Lo que no es venta sale de los dos testigos del ingreso (anexo NF de PGP, §5; D-NF8).
 *
 * La regla es la de `libs/contracts` (`normaFiscalDelCfdi` con uso `venta`): una emitida **cancelada** (N0) o timbrada
 * con un régimen del emisor **distinto del 612** (N3: las rentas en 606 son ingreso de la persona, no de la
 * distribuidora) no es venta. El régimen que la factura no trae se deja pasar (`sin_medir` no detiene, igual que en TS)
 * y la S01 en una venta es lo normal (la factura global). Una vista sólo puede decirlo en SQL: por eso el filtro vive en
 * UNA constante (`ES_VENTA`) y `database/tests/test-newdb-pgp228-emitidas-fuera-de-venta.js` lo cruza, fila por fila,
 * contra `frenoDelRegistro(cfdi, 'venta')`.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-11-30) ───────────────────────────────────────
 *  · `analytics.v_contpaqi_cierre_mensual` (el semáforo de cierre, CPA.0): el testigo de VENTAS sumaba TODAS las
 *    emitidas, de cualquier tipo. Desde el 27-oct la carga trae la **nómina** (tipo N: 10,360 recibos de 2026, de
 *    $1.5 M a $2.1 M al mes) y la cobertura de ventas de 2026 bajó de ~0.90 a ~0.87 sin que nadie la tocara; el
 *    umbral se calibró el 10-oct, antes de esa carga. Además las notas de crédito (E) se SUMABAN como venta, y entraban
 *    las 27 rentas en 606 ($977,740.00 en 2026) y 2 canceladas ($19,699.67). Ahora el testigo es la factura de venta:
 *    tipo I, del 612, no cancelada. Sigue siendo **con impuestos** (la señal `401/403` es sin impuestos; la banda
 *    calibrada ya absorbe esa diferencia, y la etiqueta ahora lo dice).
 *    Costo medido de la vista entera: 662–924 ms → 972–1,096 ms (el filtro pierde el escaneo sólo-índice de
 *    `ix_fiscal_cfdis_mes_rol`). La pantalla lee `mv_contpaqi_cierre_mensual`, que se refresca cada 15 min.
 *    El umbral (0.70 / 0.30 / 0.15) es un detector de ausencia: ningún mes cambia de estado.
 *  · `analytics.v_cfdi_emitido_match` (el cruce CFDI por CFDI, IG.15): las 27 rentas salían `fuera_de_kepler`
 *    ($977,740.00, contadas como «la plaza vendía en Wincaja», que no lo son) y las 2 canceladas `difiere_importe`.
 *  · El testigo de COMPRAS (recibidas) no se toca: es otro número y va aparte (regla 15).
 *
 * ── Cómo se aplica ─────────────────────────────────────────────────────────────────────────
 * Sólo cambia lo que existe: en una base levantada desde cero (CI, local) `v_cfdi_emitido_match` no está (el arranque
 * salta su migración porque asierta datos del ERP) y no se crea. El DDL va en su propia transacción corta con
 * `lock_timeout` (la lección de IG.15: un CREATE OR REPLACE encolado detrás de una lectura larga dejó la vista con
 * candado 45 min); la verificación corre DESPUÉS, sin candado. La vista materializada no se refresca aquí: su cron la
 * alcanza en ≤ 15 min.
 *
 * Idempotente (CREATE OR REPLACE con el mismo cuerpo).
 *
 * @param { import("knex").Knex } knex
 */
exports.config = { transaction: false };

/** La venta de la norma (N0 + N3), con el alias de la tabla. ⛔ Una sola definición: la prueba la cruza con la regla TS. */
const ES_VENTA = (a = '') =>
  `lower(coalesce(${a}estatus_sat, '')) NOT LIKE 'cancel%' AND btrim(coalesce(${a}emisor_regimen, '')) IN ('', '612')`;

/** El testigo de ventas es la FACTURA de venta (tipo I): ni nómina (N), ni notas de crédito (E), ni complementos (P). */
const TESTIGO_VENTAS = ` AND tipo_comprobante = 'I' AND ${ES_VENTA()}`;
// Corta a propósito: en el celular la columna del testigo ya queda a la derecha de la tabla, y una etiqueta de 67
// caracteres la ensanchaba a 341 px (prueba visual del 2026-11-30). «Venta» es tipo I, del 612, no cancelada.
const FUENTE_VENTAS = "'fiscal.cfdis: facturas de venta (con impuestos)'";
const FUENTE_ANTES = "'fiscal.cfdis emitidas'";
/** El cruce ya filtraba I y E (las notas casan con los abonos de Kepler): sólo pierde lo que no es venta. */
const CRUCE_VENTAS = ` AND ${ES_VENTA('f.')}`;

/* El cuerpo de cada vista es el de su migración vigente (20261010125904 y 20261005150000), copiado sin tocar salvo
   el filtro `venta` y la etiqueta `fuente`. Comparado contra `pg_get_viewdef` de prod el 2026-11-30: el mismo. */
const vistaCierre = (venta, fuente) => `CREATE OR REPLACE VIEW analytics.v_contpaqi_cierre_mensual AS
    WITH meses AS (
      SELECT DISTINCT tenant_id, anio_mes
        FROM analytics.gl_polizas
       WHERE source = 'contpaqi' AND anio_mes >= '2025-01'
    ),
    familias(familia, etiqueta, senal_cuentas, testigo_fuente, cobertura_base) AS (
      VALUES
        ('compras', 'Compras del mes',     'abonos 2120*',        'fiscal.cfdis recibidas', 'testigo'),
        ('ventas',  'Ventas',              'abonos 401*/403*',    ${fuente},  'testigo'),
        ('bancos',  'Movimiento bancario', 'cargos+abonos 1020*', 'finance.bank_movements', 'testigo'),
        ('gastos',  'Gastos de operacion', 'cargos 5200*',        NULL,                     'historia'),
        ('nomina',  'Nomina',              'cargos 2150*',        NULL,                     'historia')
    ),
    -- Sólo los renglones que miden alguna familia. El filtro va ANTES del anti-join.
    fam_de AS (
      SELECT l.tenant_id, l.anio_mes, l.ejercicio, l.periodo, l.tipo_pol, l.folio, l.sucursal,
             l.importe,
             CASE
               WHEN left(l.cuenta,4) = '2120' AND l.cargo_abono = 'A' THEN 'compras'
               WHEN left(l.cuenta,3) IN ('401','403') AND l.cargo_abono = 'A' THEN 'ventas'
               WHEN left(l.cuenta,4) = '1020' THEN 'bancos'
               WHEN left(l.cuenta,4) = '5200' AND l.cargo_abono = 'C' THEN 'gastos'
               WHEN left(l.cuenta,4) = '2150' AND l.cargo_abono = 'C' THEN 'nomina'
             END AS familia
        FROM analytics.gl_poliza_lines l
       WHERE l.source = 'contpaqi' AND l.anio_mes >= '2025-01'
         AND (left(l.cuenta,4) IN ('2120','1020','5200','2150') OR left(l.cuenta,3) IN ('401','403'))
    ),
    -- Las pólizas que ContPAQi tiene fechadas MÁS ADELANTE que hoy: el provisional.
    futuras AS (
      SELECT tenant_id, ejercicio, periodo, tipo_pol, folio, sucursal
        FROM analytics.gl_polizas
       WHERE source = 'contpaqi' AND anio_mes >= '2025-01' AND fecha > CURRENT_DATE
    ),
    senal AS (
      SELECT f.tenant_id, f.anio_mes, f.familia,
             sum(f.importe) FILTER (WHERE x.folio IS NULL)     AS importe,
             count(*)       FILTER (WHERE x.folio IS NULL)     AS renglones,
             sum(f.importe) FILTER (WHERE x.folio IS NOT NULL) AS provisional
        FROM fam_de f
        LEFT JOIN futuras x
               ON x.tenant_id = f.tenant_id AND x.ejercicio = f.ejercicio
              AND x.periodo   = f.periodo   AND x.tipo_pol  = f.tipo_pol
              AND x.folio     = f.folio     AND x.sucursal  = f.sucursal
       WHERE f.familia IS NOT NULL
       GROUP BY 1, 2, 3
    ),
    testigo_cfdi AS (
      SELECT tenant_id, to_char(fecha, 'YYYY-MM') AS anio_mes,
             sum(total) FILTER (WHERE rol = 'recibidas') AS recibidas,
             sum(total) FILTER (WHERE rol = 'emitidas'${venta})  AS emitidas
        FROM fiscal.cfdis
       WHERE fecha >= TIMESTAMPTZ '2025-01-01 00:00:00+00'
       GROUP BY 1, 2
    ),
    testigo_banco AS (
      SELECT tenant_id, to_char(movement_date, 'YYYY-MM') AS anio_mes,
             sum(coalesce(amount_in,0) + coalesce(amount_out,0)) AS movimiento
        FROM finance.bank_movements
       WHERE deleted_at IS NULL AND movement_date >= DATE '2025-01-01'
       GROUP BY 1, 2
    ),
    -- MATERIALIZED a propósito: la mediana la vuelve a leer, y sin esto Postgres puede empujar
    -- el filtro del consumidor hacia adentro y dejar a la mediana sin historia que promediar.
    base AS MATERIALIZED (
      SELECT m.tenant_id, m.anio_mes, f.familia, f.etiqueta, f.senal_cuentas,
             f.testigo_fuente, f.cobertura_base,
             coalesce(s.importe, 0)::numeric(18,2) AS senal,
             coalesce(s.renglones, 0)::int         AS senal_renglones,
             s.provisional::numeric(18,2)          AS provisional,
             CASE f.familia
               WHEN 'compras' THEN tc.recibidas
               WHEN 'ventas'  THEN tc.emitidas
               WHEN 'bancos'  THEN tb.movimiento
             END::numeric(18,2)                    AS testigo
        FROM meses m
        CROSS JOIN familias f
        LEFT JOIN senal s
               ON s.tenant_id = m.tenant_id AND s.anio_mes = m.anio_mes AND s.familia = f.familia
        LEFT JOIN testigo_cfdi tc
               ON tc.tenant_id = m.tenant_id AND tc.anio_mes = m.anio_mes
        LEFT JOIN testigo_banco tb
               ON tb.tenant_id = m.tenant_id AND tb.anio_mes = m.anio_mes
    ),
    -- Para las familias sin testigo: la mediana de los 6 meses previos de su propia señal.
    -- ⚠️ Sólo cuentan los meses CON renglones: un mes vacío arrastraría la mediana a cero y
    -- volvería "normal" justo la ausencia que se busca.
    mediana AS (
      SELECT b.tenant_id, b.anio_mes, b.familia,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY h.senal)::numeric(18,2) AS mediana_6m,
             count(*)::int AS mediana_meses
        FROM base b
        JOIN base h
          ON h.tenant_id = b.tenant_id AND h.familia = b.familia
         AND h.senal_renglones > 0
         AND h.anio_mes <  b.anio_mes
         AND h.anio_mes >= to_char((to_date(b.anio_mes,'YYYY-MM') - INTERVAL '6 months'), 'YYYY-MM')
       WHERE b.cobertura_base = 'historia'
       GROUP BY 1, 2, 3
    ),
    frescura AS (
      SELECT tenant_id, max(computed_at) AS data_as_of
        FROM analytics.gl_polizas WHERE source = 'contpaqi' GROUP BY 1
    )
    SELECT b.tenant_id,
           b.anio_mes,
           b.familia,
           b.etiqueta,
           b.senal_cuentas,
           b.senal,
           b.senal_renglones,
           b.provisional,
           b.testigo,
           b.testigo_fuente,
           b.cobertura_base,
           md.mediana_6m,
           -- La razón contra lo que corresponda. NULL cuando no hay con qué dividir: el servicio
           -- lo clasifica como sin_medir, que NO es lo mismo que bad.
           CASE
             WHEN b.cobertura_base = 'testigo'  AND b.testigo     > 0 THEN round(b.senal / b.testigo, 4)
             WHEN b.cobertura_base = 'historia' AND md.mediana_6m > 0 THEN round(b.senal / md.mediana_6m, 4)
           END AS cobertura,
           CASE WHEN b.anio_mes >= to_char(CURRENT_DATE, 'YYYY-MM') THEN 'en_curso' ELSE 'cerrado' END
             AS periodo_estado,
           fr.data_as_of,
           coalesce(md.mediana_meses, 0) AS mediana_meses
      FROM base b
      LEFT JOIN mediana md
             ON md.tenant_id = b.tenant_id AND md.anio_mes = b.anio_mes AND md.familia = b.familia
      LEFT JOIN frescura fr ON fr.tenant_id = b.tenant_id`;

const vistaMatch = (venta) => `CREATE OR REPLACE VIEW analytics.v_cfdi_emitido_match AS
WITH c AS (
  SELECT f.tenant_id, f.uuid, f.serie, f.folio, f.fecha, f.tipo_comprobante,
         f.total, f.subtotal, f.receptor_rfc, f.receptor_nombre, f.estatus_sat,
         CASE WHEN f.serie ~ '^[0-9]{2}U[A-Z][0-9]{4}$' THEN substring(f.serie, 1, 2) END AS k_sucursal,
         CASE WHEN f.serie ~ '^[0-9]{2}U[A-Z][0-9]{4}$' THEN substring(f.serie, 4, 1) END AS k_grupo,
         CASE WHEN f.serie ~ '^[0-9]{2}U[A-Z][0-9]{4}$' THEN substring(f.serie, 5, 2)::int END AS k_tipo,
         CASE WHEN f.serie ~ '^[0-9]{2}U[A-Z][0-9]{4}$' THEN substring(f.serie, 7, 2)::int END AS k_sub
    FROM fiscal.cfdis f
   WHERE f.rol = 'emitidas' AND f.tipo_comprobante IN ('I', 'E')${venta}
)
SELECT c.tenant_id, c.uuid, c.serie, c.folio, c.fecha, c.tipo_comprobante,
       c.total, c.subtotal, c.receptor_rfc, c.receptor_nombre, c.estatus_sat,
       c.k_sucursal, c.k_grupo, c.k_tipo, c.k_sub,
       CASE WHEN c.k_sucursal IS NULL THEN NULL
            ELSE 'U' || c.k_grupo || lpad(c.k_tipo::text, 2, '0') || lpad(c.k_sub::text, 2, '0')
       END                                                        AS k_doctype,
       CASE WHEN c.k_grupo = 'A' THEN da.docs ELSE dd.docs END    AS docs_kepler,
       CASE WHEN c.k_grupo = 'A' THEN da.doc_total ELSE dd.doc_total END AS doc_total,
       CASE WHEN c.k_grupo = 'A' THEN da.cliente_code ELSE dd.cliente_code END AS doc_cliente_code,
       CASE WHEN (CASE WHEN c.k_grupo = 'A' THEN da.docs ELSE dd.docs END) = 1
            THEN round(c.total - (CASE WHEN c.k_grupo = 'A' THEN da.doc_total ELSE dd.doc_total END), 2)
       END                                                        AS delta,
       CASE
         WHEN c.k_sucursal IS NULL                        THEN 'fuera_de_kepler'
         WHEN coalesce(CASE WHEN c.k_grupo = 'A' THEN da.docs ELSE dd.docs END, 0) = 0 THEN 'sin_documento'
         WHEN (CASE WHEN c.k_grupo = 'A' THEN da.docs ELSE dd.docs END) > 1 THEN 'ambiguo'
         WHEN abs(c.total - (CASE WHEN c.k_grupo = 'A' THEN da.doc_total ELSE dd.doc_total END)) < 0.02 THEN 'cuadra'
         ELSE 'difiere_importe'
       END                                                        AS veredicto
  FROM c
  -- (IG.15) DOS LATERALES, UNO POR GRUPO, CADA UNO CON SU LITERAL. No es estilo: kdm1 tiene
  -- indices PARCIALES -ix_kdm1_venta_doc con WHERE c2='U' AND c3='D', ix_kdm1_abono_doc con
  -- c3='A'- y el planner solo usa un indice parcial si puede PROBAR su condicion. Con
  -- k.c3 = c.k_grupo (una variable del lado de afuera) no la puede probar, asi que los
  -- ignoraba los dos: UN SOLO MES tardaba 113,778 ms. Con el literal adentro, cada rama
  -- alcanza el suyo. El reparto medido en 2026: grupo D son 13,259 documentos y $134.2M
  -- (94.5% y 99.6%); el A son 774 notas por $601k.
  LEFT JOIN LATERAL (
         SELECT count(*)::int AS docs, max(k.c16::numeric) AS doc_total, max(btrim(k.c10)) AS cliente_code
           FROM kepler_ods.kdm1 k
          WHERE c.k_grupo = 'D' AND k.c2 = 'U' AND k.c3 = 'D'
            AND btrim(k.sucursal) = c.k_sucursal
            AND k.c4::int = c.k_tipo AND k.c5::int = c.k_sub AND btrim(k.c6) = c.folio
       ) dd ON true
  LEFT JOIN LATERAL (
         SELECT count(*)::int AS docs, max(k.c16::numeric) AS doc_total, max(btrim(k.c10)) AS cliente_code
           FROM kepler_ods.kdm1 k
          WHERE c.k_grupo = 'A' AND k.c2 = 'U' AND k.c3 = 'A'
            AND btrim(k.sucursal) = c.k_sucursal
            AND k.c4::int = c.k_tipo AND k.c5::int = c.k_sub AND btrim(k.c6) = c.folio
       ) da ON true`;

const CIERRE = 'analytics.v_contpaqi_cierre_mensual';
const MATCH = 'analytics.v_cfdi_emitido_match';

async function existe(knex, rel) {
  return !!(await knex.raw('SELECT to_regclass(?) AS r', [rel])).rows[0].r;
}

/** ⛔ ADR-057: `security_invoker` y los GRANT no sobreviven a un CREATE OR REPLACE VIEW. */
async function permisos(trx, rel) {
  await trx.raw(`ALTER VIEW ${rel} SET (security_invoker = true)`);
  await trx.raw(`GRANT SELECT ON ${rel} TO app_runtime`);
  if ((await trx.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'dev_ro'`)).rows.length) {
    await trx.raw(`GRANT SELECT ON ${rel} TO dev_ro`);
  }
}

/** Permisos, y que el cuerpo guardado traiga el filtro: en una base sin pólizas la comprobación de cifras no prueba nada. */
async function comprobarVista(knex, rel, debeTraer) {
  const { rows: [m] } = await knex.raw(
    `SELECT has_table_privilege('app_runtime', ?, 'SELECT') AS app,
            (SELECT reloptions::text FROM pg_class WHERE oid = ?::regclass) AS opts,
            pg_get_viewdef(?::regclass) AS def`, [rel, rel, rel]);
  if (!m.app) throw new Error(`${rel} quedó sin GRANT para app_runtime`);
  if (!m.opts || !m.opts.includes('security_invoker=true')) throw new Error(`${rel} quedó sin security_invoker (ADR-057)`);
  const falta = debeTraer.filter((t) => !m.def.includes(t));
  if (falta.length) throw new Error(`${rel} no quedó con el filtro de venta: le falta ${falta.join(' · ')}`);
}

/** El testigo de ventas por mes (todas las empresas: la migración corre como dueño). */
async function testigoVentas(knex) {
  const { rows } = await knex.raw(
    `SELECT anio_mes, sum(testigo)::float8 AS t FROM ${CIERRE} WHERE familia = 'ventas' GROUP BY 1 ORDER BY 1`);
  return new Map(rows.map((r) => [r.anio_mes, r.t == null ? null : Number(r.t)]));
}

const pesos = (n) => `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

exports.up = async function up(knex) {
  const hayCierre = await existe(knex, CIERRE);
  const hayMatch = await existe(knex, MATCH);
  if (hayMatch) {
    // La migración de IG.15 avisa que prod llegó a correr un cuerpo distinto (un solo lateral). Éste reemplaza el de
    // DOS laterales; si prod no tiene ése, se para aquí en vez de cambiarle el plan a una vista que nadie midió.
    const def = (await knex.raw(`SELECT pg_get_viewdef(?::regclass) AS d`, [MATCH])).rows[0].d;
    const laterales = (def.match(/LEFT JOIN LATERAL/g) || []).length;
    if (laterales !== 2) throw new Error(`${MATCH} tiene ${laterales} laterales y se esperaban 2: no se toca sin medirla`);
  }
  const antes = hayCierre ? await testigoVentas(knex) : new Map();

  await knex.transaction(async (trx) => {
    await trx.raw(`SET LOCAL lock_timeout = '5s'`);
    if (hayCierre) {
      await trx.raw(vistaCierre(TESTIGO_VENTAS, FUENTE_VENTAS));
      await permisos(trx, CIERRE);
    }
    if (hayMatch) {
      await trx.raw(vistaMatch(CRUCE_VENTAS));
      await permisos(trx, MATCH);
    }
  });

  // ── Se comprueba, no se supone (fuera de la transacción del DDL: sin candado) ──
  if (hayCierre) {
    await comprobarVista(knex, CIERRE, ["'cancel%'", "'612'", "= 'I'", 'facturas de venta (con impuestos)']);
    const despues = await testigoVentas(knex);
    const suben = [];
    const bajan = [];
    for (const [mes, a] of antes) {
      const d = despues.get(mes);
      if (a == null || d == null) continue;
      if (d > a + 0.005) suben.push(mes);
      else if (d < a - 0.005) bajan.push(`${mes} ${pesos(a)} → ${pesos(d)}`);
    }
    // Quitar renglones de una suma de importes positivos nunca la sube: si sube, el filtro no es el que se escribió.
    if (suben.length) throw new Error(`el testigo de ventas SUBIÓ en ${suben.join(', ')}: el filtro no es el esperado`);
    console.log(`  ✓ ${CIERRE}: el testigo de ventas cambió en ${bajan.length} de ${antes.size} meses`
      + (antes.size ? '' : ' (base sin pólizas de ContPAQi: sólo se comprobó la estructura)'));
    for (const b of bajan.slice(-12)) console.log(`      ${b}`);
  } else {
    console.log(`  · ${CIERRE} no existe en esta base: no se toca`);
  }

  if (hayMatch) {
    await comprobarVista(knex, MATCH, ["'cancel%'", "'612'"]);
    const fuera = (await knex.raw(
      `SELECT uuid FROM fiscal.cfdis
        WHERE rol = 'emitidas' AND tipo_comprobante IN ('I', 'E') AND fecha >= TIMESTAMPTZ '2025-01-01 00:00:00+00'
          AND NOT (${ES_VENTA()})
        LIMIT 40`)).rows.map((r) => r.uuid);
    const dentro = (await knex.raw(
      `SELECT uuid FROM fiscal.cfdis
        WHERE rol = 'emitidas' AND tipo_comprobante = 'I' AND fecha >= now() - INTERVAL '60 days' AND ${ES_VENTA()}
        ORDER BY fecha DESC LIMIT 3`)).rows.map((r) => r.uuid);
    const cuenta = async (us) => (us.length
      ? (await knex.raw(`SELECT count(*)::int AS n FROM ${MATCH} WHERE uuid = ANY(?)`, [us])).rows[0].n : 0);
    const nFuera = await cuenta(fuera);
    const nDentro = await cuenta(dentro);
    if (nFuera !== 0) throw new Error(`${MATCH} todavía publica ${nFuera} de ${fuera.length} emitidas que no son venta`);
    if (nDentro !== dentro.length) throw new Error(`${MATCH} perdió ${dentro.length - nDentro} facturas de venta de control`);
    console.log(`  ✓ ${MATCH}: ${fuera.length} emitidas que no son venta ya no aparecen; ${nDentro} de ${dentro.length} de control sí`);
  } else {
    console.log(`  · ${MATCH} no existe en esta base (el arranque de base vacía salta su migración): no se crea`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`: los dos cuerpos vuelven a sumar todo. */
exports.down = async function down(knex) {
  const hayCierre = await existe(knex, CIERRE);
  const hayMatch = await existe(knex, MATCH);
  await knex.transaction(async (trx) => {
    await trx.raw(`SET LOCAL lock_timeout = '5s'`);
    if (hayCierre) {
      await trx.raw(vistaCierre('', FUENTE_ANTES));
      await permisos(trx, CIERRE);
    }
    if (hayMatch) {
      await trx.raw(vistaMatch(''));
      await permisos(trx, MATCH);
    }
  });
};

// Para la prueba: el SQL exacto que esta migración aplica, y el de antes (la prueba negativa).
exports.ES_VENTA = ES_VENTA;
exports.TESTIGO_VENTAS = TESTIGO_VENTAS;
exports.FUENTE_VENTAS = FUENTE_VENTAS;
exports.FUENTE_ANTES = FUENTE_ANTES;
exports.CRUCE_VENTAS = CRUCE_VENTAS;
exports.vistaCierre = vistaCierre;
exports.vistaMatch = vistaMatch;
