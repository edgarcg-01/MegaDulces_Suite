import { GLOBAL_DIAS_DESPUES } from './factura-global.sql';

/**
 * `[NCC.R1]` **Lo que la factura global de contado facturó de más por piezas devueltas**, capa C0. Sólo lee `kepler_ods` y
 * `fiscal.cfdis` (derive-no-copy). La regla vive en `global-de-mas.ts`; esto trae los hechos.
 *
 * El mecanismo (`[NCC.0.3]`, FASE_NCC §1): la caja convierte el ticket `U-D-10` en factura (`U-D-12` o `U-D-5`), devuelve
 * contra esa factura (`U-A-25`/`U-A-21`), la devolución le regresa el pendiente al ticket (`kdm2.c24`) y esa noche la global
 * `U-D-6` toma las piezas devueltas. Por eso se parte de las NOTAS: la consulta de `[CSU.GL.1]` encuentra los mismos tickets,
 * pero recorre todos los del periodo (43 s un mes de globales de las 8 sucursales, medido el 2026-12-17); ésta, sólo los devueltos.
 *
 * La cadena va por los renglones (`kdm2.c19 = 'D'`; `c20` tipo, `c21` caja, `c22` folio y `c23` renglón del origen). Desde
 * octubre, toda factura de contado que apunta a su ticket lo hace en la cabecera y en los renglones (18,735 de 18,735; 9 no
 * apuntan a ninguno): basta el renglón. Qué documentos tomaron un renglón del ticket se busca por su ORIGEN, con
 * `ix_ncc1_kdm2_origen_ticket` (migración `20261217224429`): sin él, 53 s. Las columnas se comparan tal cual, sin `btrim` ni
 * moldes, para que lo use (en 1.3 millones de renglones, `c19` y `c22` vienen siempre exactos).
 *
 * ⛔ `kdm2.c13` del ticket va CON impuestos y el de la global SIN ellos; `c17`/`c18` son las tasas de IVA e IEPS del renglón
 * (en el ticket, negativas: incluidas en el precio), las mismas en la global. `c17` es texto: lo lee la regla.
 */

/** Las notas se buscan desde 15 días antes de la primera global: una global toma un ticket hasta 15 días después de su venta. */
export const NOTAS_DIAS_ANTES = GLOBAL_DIAS_DESPUES;
/** …y hasta 15 días después de la última: una global se puede capturar días después de la fecha que lleva. */
export const NOTAS_DIAS_DESPUES = GLOBAL_DIAS_DESPUES;

/**
 * Los tickets de contado con una devolución, con sus renglones y quién tomó cada uno (globales y facturas vivas), sin filtrar
 * por la fecha de la global: eso lo hace la regla. `?` = sucursales, desde, hasta (días de la GLOBAL) y los días de notas antes y
 * después: `parametrosGlobalDeMas`.
 */
export const SQL_TICKETS_DEVUELTOS = `
WITH p AS (SELECT ?::text[] AS sucursales, ?::date AS desde, ?::date AS hasta, ?::integer AS antes, ?::integer AS despues),
n AS MATERIALIZED (
  SELECT h.sucursal, h.c1, h.c4, h.c5, h.c6, 'UA' || (h.c4)::integer || lpad((h.c5)::integer::text, 2, '0') || '-' || btrim(h.c6) AS nota
    FROM kepler_ods.kdm1 h, p
   WHERE h.c2 = 'U' AND h.c3 = 'A' AND h.c4 IN (21, 25) AND h.c1 = h.sucursal AND h.sucursal = ANY(p.sucursales)
     AND coalesce(h.c43, '') <> 'C' AND h.c9::date BETWEEN p.desde - p.antes AND p.hasta + p.despues
),
nl AS MATERIALIZED (
  SELECT n.sucursal, f.c21 AS c5, f.c22 AS c6, (f.c23)::integer AS renglon, n.nota, l.c9 AS cantidad
    FROM n
    JOIN kepler_ods.kdm2 l
      ON l.sucursal = n.sucursal AND l.c1 = n.c1 AND l.c2 = 'U' AND l.c3 = 'A' AND l.c4 = n.c4 AND l.c5 = n.c5 AND l.c6 = n.c6
    JOIN kepler_ods.kdm2 f
      ON f.sucursal = l.sucursal AND f.c1 = l.sucursal AND f.c2 = 'U' AND f.c3 = 'D' AND f.c4 = l.c20 AND f.c5 = l.c21 AND f.c6 = l.c22
     AND f.c7 = l.c23
   WHERE l.c19 = 'D' AND l.c20 IN (5, 12) AND f.c19 = 'D' AND f.c20 = 10
),
nt AS MATERIALIZED (
  SELECT sucursal, c5, c6, array_agg(DISTINCT nota ORDER BY nota) AS notas FROM nl GROUP BY 1, 2, 3
),
-- Lo devuelto de cada renglón del ticket, en su unidad: lo de más por devolución no pasa de aquí; lo que sobra es repetición.
nr AS (
  SELECT sucursal, c5, c6, renglon, sum(cantidad) AS devuelto FROM nl GROUP BY 1, 2, 3, 4
),
t AS MATERIALIZED (
  SELECT k.sucursal, k.c1, k.c5, k.c6, (k.c5)::integer AS caja, btrim(k.c6) AS folio, to_char(k.c9::date, 'YYYY-MM-DD') AS fecha,
         round(k.c16::numeric, 2) AS total, nt.notas
    FROM nt
    JOIN kepler_ods.kdm1 k
      ON k.sucursal = nt.sucursal AND k.c1 = nt.sucursal AND k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10 AND k.c5 = nt.c5 AND k.c6 = nt.c6
   WHERE coalesce(k.c43, '') <> 'C' AND k.c10 = 'CONTADO'
),
o AS MATERIALIZED (
  SELECT o.sucursal, o.c21 AS c5, o.c22 AS c6, (o.c23)::integer AS renglon,
         json_agg(json_build_object(
           'tipo', (o.c4)::integer, 'folio', btrim(o.c6),
           'documento', 'UD' || lpad((o.c4)::integer::text, 2, '0') || lpad((o.c5)::integer::text, 2, '0') || '-' || btrim(o.c6),
           'fecha', to_char(h.c9::date, 'YYYY-MM-DD'), 'cantidad', o.c9, 'importe', o.c13
         ) ORDER BY h.c9, o.c4, o.c6) AS tomas
    FROM t
    JOIN kepler_ods.kdm2 o
      ON o.sucursal = t.sucursal AND o.c21 = t.c5 AND o.c22 = t.c6 AND o.c2 = 'U' AND o.c3 = 'D' AND o.c19 = 'D' AND o.c20 = 10
    JOIN kepler_ods.kdm1 h
      ON h.sucursal = o.sucursal AND h.c1 = o.c1 AND h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = o.c4 AND h.c5 = o.c5 AND h.c6 = o.c6
   WHERE o.c1 = o.sucursal AND o.c4 IN (5, 6, 12) AND coalesce(h.c43, '') <> 'C'
   GROUP BY 1, 2, 3, 4
),
r AS (
  SELECT t.sucursal, t.c5, t.c6,
         json_agg(json_build_object(
           'renglon', (l.c7)::integer, 'cantidad', l.c9, 'importe', l.c13, 'iva', l.c17, 'ieps', l.c18, 'devuelto', coalesce(nr.devuelto, 0),
           'tomas', coalesce(o.tomas, '[]'::json)
         ) ORDER BY l.c7) AS renglones
    FROM t
    JOIN kepler_ods.kdm2 l
      ON l.sucursal = t.sucursal AND l.c1 = t.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10 AND l.c5 = t.c5 AND l.c6 = t.c6
    LEFT JOIN o ON o.sucursal = t.sucursal AND o.c5 = t.c5 AND o.c6 = t.c6 AND o.renglon = (l.c7)::integer
    LEFT JOIN nr ON nr.sucursal = t.sucursal AND nr.c5 = t.c5 AND nr.c6 = t.c6 AND nr.renglon = (l.c7)::integer
   GROUP BY 1, 2, 3
)
SELECT t.sucursal, t.caja, t.folio, t.fecha, t.total, t.notas, r.renglones
  FROM t JOIN r ON r.sucursal = t.sucursal AND r.c5 = t.c5 AND r.c6 = t.c6
 ORDER BY t.sucursal, t.fecha, t.caja, t.folio
`;

/**
 * El folio fiscal de cada global y las notas de crédito (CFDI de egreso) que la citan en `CfdiRelacionados`: así se sabe si
 * ya se compensó. `?` = los documentos (`{sucursal}UD0601-{folio}`, como `SQL_GLOBALES`), desde y hasta (días de las
 * globales). La nota puede timbrarse meses después: se busca desde la primera global, sin tope.
 * El total de la nota es el de TODO el CFDI, que puede citar otras globales u otras facturas: `nota_relacionados` dice cuántos
 * comprobantes cita. Lo cancelado no cuenta: de una global con un CFDI vigente y otro cancelado gana el vigente; si sólo hay uno
 * cancelado se dice y no se busca quién lo cita (se copiaría un folio que ya no vale); la nota cancelada no compensa.
 * ⛔ Aquí NO se decide qué está cancelado: se trae `estatus_sat` de cada CFDI de la global y de cada nota, y lo decide la norma
 * fiscal (`normaFiscalDelCfdi`, regla N0, anexo NF) en `armarListaDeMas`. Por eso viene un renglón por CFDI de la global y
 * nota, también los cancelados (`check-norma-fiscal`).
 */
export const SQL_NOTAS_DE_LAS_GLOBALES = `
WITH g AS (SELECT DISTINCT unnest(?::text[]) AS documento),
u AS MATERIALIZED (
  SELECT DISTINCT c.serie || '-' || btrim(c.folio) AS documento, upper(c.uuid) AS uuid, c.estatus_sat
    FROM fiscal.cfdis c
   WHERE c.tenant_id = public.current_tenant_id() AND c.rol = 'emitidas' AND c.tipo_comprobante = 'I' AND c.serie LIKE '%UD0601'
     AND c.fecha >= ?::date - 1 AND c.fecha < ?::date + 40 AND c.serie || '-' || btrim(c.folio) IN (SELECT documento FROM g)
),
e AS MATERIALIZED (
  SELECT c.serie, btrim(c.folio) AS folio, upper(c.uuid) AS uuid, to_char(c.fecha AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha,
         round(c.total::numeric, 2) AS total, c.estatus_sat, upper(m[1]) AS relacionado, count(*) OVER (PARTITION BY c.uuid) AS relacionados
    FROM fiscal.cfdis c, regexp_matches(c.xml, 'CfdiRelacionado\\s[^>]*UUID="([0-9A-Fa-f-]{36})"', 'g') m
   WHERE c.tenant_id = public.current_tenant_id() AND c.rol = 'emitidas' AND c.tipo_comprobante = 'E'
     AND c.fecha >= ?::date - 1 AND c.xml LIKE '%CfdiRelacionado%'
)
SELECT u.documento, u.uuid, u.estatus_sat, e.serie AS nota_serie, e.folio AS nota_folio, e.uuid AS nota_uuid, e.fecha AS nota_fecha,
       e.total AS nota_total, e.relacionados AS nota_relacionados, e.estatus_sat AS nota_estatus_sat
  FROM u LEFT JOIN e ON e.relacionado = u.uuid
 ORDER BY u.documento, u.uuid, e.fecha, e.uuid
`;

/**
 * Hasta cuándo llegaron a la Suite los comprobantes emitidos (el último emitido en los últimos 30 días): una nota hecha en
 * Kepler después de eso todavía no se ve, y la global sigue en «Falta compensar». Medido el 2026-12-17: 21 ms.
 */
export const SQL_COMPROBANTES_AL = `
SELECT max(c.fecha) AS al
  FROM fiscal.cfdis c
 WHERE c.tenant_id = public.current_tenant_id() AND c.rol = 'emitidas' AND c.fecha >= now() - interval '30 days'
`;
