/**
 * `[ICR.Z.A3]` **Las consultas de los indicadores del inventario — UNA sola fuente (ADR-056).**
 *
 * Las usan, sin copiarlas:
 *  - el endpoint `GET commercial/inventory/counts/:id/indicators` (`indicadores.lectura.ts`),
 *  - `database/scripts/icr/medir-cuadrilla.js` (C1–C7, cargadas con `jiti`),
 *  - `database/scripts/icr/analisis-cuadre-a-cero.js` (los renglones de Kepler y la [A1]).
 *
 * ⛔ Este archivo NO importa nada: lo cargan scripts de Node con `jiti`, fuera de Nest. Sólo texto
 * SQL y constantes. La aritmética que se hace en TypeScript vive en `indicadores.ts`.
 *
 * Parámetros con nombre de knex: `:count_id` (uuid del folio) y, en Kepler, `:sucursal`/`:hasta`.
 * ⚠️ Nunca escribir `:count_id::uuid`: knex lee `:count_id:` como identificador.
 */

/** Un hueco de más de estos minutos entre dos capturas de la misma persona no es tiempo activo. */
export const HUECO_MAXIMO_MIN = 10;

/** Para entrar al ritmo, una persona necesita al menos estas capturas (menos es ruido). */
export const MIN_CAPTURAS_PARA_RITMO = 10;

/** Una ráfaga = esta cantidad o más de capturas de una persona en el mismo segundo (cola sin red). */
export const MIN_CAPTURAS_POR_RAFAGA = 3;

/** La hora de llegada al servidor (siempre existe). */
export const HORA_DEL_SERVIDOR = 's.applied_at';
/**
 * ⭐ `[ICR.Z1.3]` (integración) La hora del TELÉFONO (`client_captured_at`, migración 20261202005143)
 * cuando llegó; si no, la del servidor. Sin señal, `applied_at` puede llegar una hora tarde y en
 * ráfaga: el ritmo con ella mide la cola, no a la persona. ⛔ Sólo si la columna existe.
 */
export const HORA_DEL_TELEFONO = 'COALESCE(s.client_captured_at, s.applied_at)';

/** El folio y su bitácora de capturas, con el hueco contra la captura anterior de cada persona. */
export function cteCapturas(hora: string = HORA_DEL_SERVIDOR): string {
  return `
  folio AS (SELECT id, warehouse_id, folio, current_pass, status, created_at FROM commercial.inventory_counts WHERE id = :count_id),
  s AS (
    SELECT s.applied_by, ${hora} AS applied_at, s.slot, s.aisle_id,
           extract(epoch FROM ${hora} - lag(${hora}) OVER (PARTITION BY s.applied_by ORDER BY ${hora})) / 60.0 AS gap_min
      FROM commercial.inventory_count_scan_log s JOIN folio f ON f.id = s.count_id)`;
}
export const CTE_CAPTURAS = cteCapturas();

/** Una fila por persona: capturas, minutos activos y minutos presente. */
export function ctePorPersona(hora: string = HORA_DEL_SERVIDOR): string {
  return `${cteCapturas(hora)}, p AS (
        SELECT applied_by, count(*) AS capturas,
               sum(gap_min) FILTER (WHERE gap_min <= ${HUECO_MAXIMO_MIN}) AS min_activos,
               extract(epoch FROM max(applied_at) - min(applied_at)) / 60.0 AS min_presente
          FROM s GROUP BY 1)`;
}
export const CTE_POR_PERSONA = ctePorPersona();

/** Una fila por ubicación TERMINADA (tomada y cerrada), con su zona, vuelta y minutos. */
export const CTE_UBICACIONES_TERMINADAS = `
  folio AS (SELECT id FROM commercial.inventory_counts WHERE id = :count_id),
  u AS (
    SELECT coalesce(b.zona, '(sin rack)') AS zona, r.pass AS vuelta,
           extract(epoch FROM r.finished_at - r.taken_at) / 60.0 AS minutos,
           r.released_at IS NOT NULL AS liberada
      FROM commercial.inventory_count_rack_state r JOIN folio f ON f.id = r.count_id
      LEFT JOIN commercial.warehouse_bins b ON b.id = r.aisle_id
     WHERE r.finished_at IS NOT NULL AND r.taken_at IS NOT NULL)`;

/** Personas del folio, crudas (el endpoint calcula percentiles y utilización con `indicadores.ts`). */
export function sqlPersonas(hora: string = HORA_DEL_SERVIDOR): string {
  return `WITH ${ctePorPersona(hora)}
  SELECT applied_by::text AS persona, capturas::int AS capturas,
         min_activos::float8 AS min_activos, min_presente::float8 AS min_presente
    FROM p`;
}
export const SQL_PERSONAS = sqlPersonas();

/** Ubicaciones terminadas, crudas. */
export const SQL_UBICACIONES_TERMINADAS = `WITH ${CTE_UBICACIONES_TERMINADAS}
  SELECT zona, vuelta::int AS vuelta, minutos::float8 AS minutos, liberada FROM u`;

/** Ubicaciones que el supervisor liberó, en cualquier estado (no sólo las terminadas). */
export const SQL_LIBERACIONES = `
  SELECT count(*)::int AS liberaciones
    FROM commercial.inventory_count_rack_state r
   WHERE r.count_id = :count_id AND r.released_at IS NOT NULL`;

export interface ConsultaDeIndicador {
  readonly id: string;
  readonly titulo: string;
  readonly sql: string;
  readonly nota?: string;
}

/** Las consultas del informe de cuadrilla (`medir-cuadrilla.js`), C1–C7. Parámetro `:count_id`. */
export const CONSULTAS_CUADRILLA: readonly ConsultaDeIndicador[] = [
  {
    id: 'C1', titulo: 'El evento: capturas, personas, duración y vueltas',
    sql: `WITH ${CTE_CAPTURAS}
      SELECT (SELECT folio FROM folio) AS folio, (SELECT status FROM folio) AS estado, (SELECT current_pass FROM folio) AS vuelta_actual,
             count(*) AS capturas, count(DISTINCT applied_by) AS personas,
             min(applied_at) AS primera, max(applied_at) AS ultima,
             round(extract(epoch FROM max(applied_at) - min(applied_at)) / 3600.0, 2) AS horas_de_principio_a_fin,
             count(*) FILTER (WHERE slot = 'count_1') AS vuelta_1, count(*) FILTER (WHERE slot = 'count_2') AS vuelta_2,
             count(*) FILTER (WHERE slot = 'count_3') AS vuelta_3
        FROM s`,
  },
  {
    id: 'C2', titulo: `Ritmo por persona (capturas por hora ACTIVA; huecos > ${HUECO_MAXIMO_MIN} min no cuentan)`,
    sql: `WITH ${CTE_POR_PERSONA}
      SELECT count(*) AS personas,
             round(percentile_cont(0.25) WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_p25,
             round(percentile_cont(0.5)  WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_mediana,
             round(percentile_cont(0.75) WITHIN GROUP (ORDER BY 60.0 * capturas / nullif(min_activos, 0))::numeric, 1) AS ritmo_p75,
             round(100.0 * sum(min_activos) / nullif(sum(min_presente), 0), 1) AS utilizacion_pct
        FROM p WHERE capturas >= ${MIN_CAPTURAS_PARA_RITMO}`,
    nota: `Sólo personas con ${MIN_CAPTURAS_PARA_RITMO} o más capturas. Utilización = minutos activos / minutos entre su primera y su última captura.`,
  },
  {
    id: 'C3', titulo: 'Ritmo por hora del día (¿cae con el cansancio?)',
    sql: `WITH ${CTE_CAPTURAS}
      SELECT to_char(applied_at AT TIME ZONE 'America/Mexico_City', 'HH24') AS hora, count(*) AS capturas,
             count(DISTINCT applied_by) AS personas,
             round(count(*)::numeric / nullif(count(DISTINCT applied_by), 0), 1) AS capturas_por_persona
        FROM s GROUP BY 1 ORDER BY 1`,
  },
  {
    id: 'C4', titulo: 'Tiempo por ubicación (rack): de tomarla a terminarla, por zona y vuelta',
    sql: `WITH ${CTE_UBICACIONES_TERMINADAS}
      SELECT zona, vuelta, count(*) AS ubicaciones_terminadas,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos)::numeric, 1) AS min_mediana,
             round(percentile_cont(0.9) WITHIN GROUP (ORDER BY minutos)::numeric, 1) AS min_p90,
             count(*) FILTER (WHERE liberada) AS liberadas_por_supervisor
        FROM u GROUP BY 1, 2 ORDER BY 1, 2`,
    nota: '«Liberadas por supervisor» = intervenciones: cada una es trabajo del supervisor.',
  },
  {
    id: 'C5', titulo: 'Avance de la cobertura: ubicaciones por estado y vuelta',
    sql: `WITH folio AS (SELECT id FROM commercial.inventory_counts WHERE id = :count_id)
      SELECT r.pass AS vuelta, r.status AS estado, count(*) AS ubicaciones
        FROM commercial.inventory_count_rack_state r JOIN folio f ON f.id = r.count_id
       GROUP BY 1, 2 ORDER BY 1, 2`,
  },
  {
    id: 'C6', titulo: 'Calidad del dato del ritmo: capturas que subieron en ráfaga (cola sin red que se vació)',
    sql: `WITH ${CTE_CAPTURAS}, seg AS (SELECT applied_by, date_trunc('second', applied_at) AS t, count(*) AS n FROM s GROUP BY 1, 2)
      SELECT count(*) FILTER (WHERE n >= ${MIN_CAPTURAS_POR_RAFAGA}) AS rafagas, coalesce(sum(n) FILTER (WHERE n >= ${MIN_CAPTURAS_POR_RAFAGA}), 0) AS capturas_en_rafaga,
             (SELECT count(*) FROM s) AS capturas_total
        FROM seg`,
    nota: `Una ráfaga = ${MIN_CAPTURAS_POR_RAFAGA} o más capturas de la misma persona en el mismo segundo. Si son muchas, el ritmo de C2 subestima el real.`,
  },
  {
    id: 'C7', titulo: 'Equipo asignado al folio',
    sql: `WITH folio AS (SELECT id FROM commercial.inventory_counts WHERE id = :count_id)
      SELECT a.assignment_role AS papel, count(*) AS personas FROM commercial.inventory_count_assignments a JOIN folio f ON f.id = a.count_id GROUP BY 1 ORDER BY 1`,
  },
];

const consulta = (id: string): string => {
  const c = CONSULTAS_CUADRILLA.find((x) => x.id === id);
  if (!c) throw new Error(`consulta ${id} inexistente`);
  return c.sql;
};

/** C1: el resumen del evento (capturas por vuelta). */
export const SQL_RESUMEN_DEL_EVENTO = consulta('C1');
/** C6: ráfagas. */
export const SQL_RAFAGAS = consulta('C6');

// ── Kepler: la línea base de exactitud ([A1] del análisis) ───────────────────────────────────

/**
 * Renglones de la familia de inventario físico de Kepler (acta N-A-45, sobrante N-A-30, faltante
 * N-D-30), sin duplicados. Reglas que ya mordieron (no quitarlas): `kdm2` trae renglones DUPLICADOS
 * en la réplica y se deduplica por (sucursal, c1, c3, c4, c5, c6, c7); sólo el almacén principal
 * (`c1 = sucursal`); fuera los SKU de servicio.
 * Quien la usa le AGREGA condiciones (`AND m.sucursal = ...`) al final.
 */
export const RENGLONES_KEPLER = `
  SELECT DISTINCT ON (l.sucursal, l.c1, l.c3, l.c4, l.c5, l.c6, l.c7)
         m.sucursal AS suc, m.c9::date AS fecha, m.c3 AS nat, m.c4 AS td, m.c6 AS folio,
         btrim(l.c8) AS sku, l.c9::numeric AS qty, l.c11 AS uni, l.c12 AS costo, l.c13 AS imp
    FROM kepler_ods.kdm1 m
    JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3
                          AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6
   WHERE m.c2='N' AND m.c43='N' AND ((m.c3='A' AND m.c4 IN (30,45)) OR (m.c3='D' AND m.c4=30))
     AND m.c1 = m.sucursal AND btrim(l.c8) NOT IN ('00001','00002','00022')`;

/**
 * [A1] Exactitud por renglón de cada inventario físico de Kepler: productos contados que NO
 * generaron ajuste / productos contados. `tipo = carga_inicial` cuando todo lo contado entró como
 * sobrante (no es un conteo). `filtro` se agrega a `RENGLONES_KEPLER` (vacío = todas las sucursales).
 */
export const sqlExactitudKepler = (filtro = ''): string => `WITH r AS (${RENGLONES_KEPLER}${filtro})
      SELECT suc, fecha,
        count(DISTINCT sku) FILTER (WHERE td=45) AS contados,
        count(DISTINCT sku) FILTER (WHERE td=30 AND nat='A') AS sobrantes,
        count(DISTINCT sku) FILTER (WHERE td=30 AND nat='D') AS faltantes,
        CASE WHEN count(DISTINCT sku) FILTER (WHERE td=30 AND nat='A') >= 0.95 * count(DISTINCT sku) FILTER (WHERE td=45)
             THEN 'carga_inicial' ELSE 'conteo' END AS tipo,
        round(100.0 * (1 - (count(DISTINCT sku) FILTER (WHERE td=30))::numeric / nullif(count(DISTINCT sku) FILTER (WHERE td=45),0)), 1) AS exactitud_pct
      FROM r GROUP BY 1,2 HAVING count(*) FILTER (WHERE td=45) > 0 ORDER BY 1,2`;

/** La línea base de UNA sucursal: sus inventarios de Kepler hasta una fecha (parámetros `:sucursal`, `:hasta`). */
export const SQL_LINEA_BASE_SUCURSAL = sqlExactitudKepler(` AND m.sucursal = :sucursal AND m.c9::date <= CAST(:hasta AS date)`);
