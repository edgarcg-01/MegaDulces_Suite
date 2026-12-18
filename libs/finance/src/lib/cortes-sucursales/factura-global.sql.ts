import { corteDelTicketSql } from './tickets-sin-factura.corte';

/**
 * `[CSU.GL.1]` **Lo que debe entrar en la factura global de contado y lo que tomó Kepler.** Anexo TF §8i, capa C0.
 * Sólo lee `kepler_ods` (derive-no-copy). La regla vive en `factura-global.ts`; esto trae los hechos.
 *
 * ⚡ Los cruces van por UNA llave de texto (`sucursal|caja|folio`): por tres columnas, Postgres unía por la primera y
 * comparaba 50 millones de pares (14 s contra 3, medido el 2026-12-15). Una semana de las 8 sucursales son ~30 mil
 * tickets y ~210 mil renglones de global: 6 s; un mes, 14 s; un día de una sucursal, 0.2 s. Para la lista, los tickets se
 * juntan en Postgres por lo único que decide la regla —su día, su caja y turno, si otra factura los cubre, si se
 * devolvieron y qué globales los tomaron— y la regla corre sobre esos grupos. El detalle de un día trae los mismos hechos
 * ticket por ticket.
 *
 * Las ligas son las de `[CSU.35]`, y aquí las facturas también se leen RENGLÓN por renglón (`kdm2.c19`–`c23`): un ticket se
 * puede partir entre su factura y la global (medido: la 08 del 3-dic, un ticket repartido en los dos sin que sobre nada).
 * Una factura que apunta al ticket sólo desde la cabecera (`kdm1.c36`–`c39`) lo cubre completo. Una cancelada
 * (`c43 = 'C'`) no cubre nada. La devolución de caja no apunta al ticket: apunta a la factura que nació de él
 * (`U-A-21`/`U-A-25`, `AUD-DAT.45`). ⛔ Una devolución sin esa liga no se ve.
 *
 * De cada ticket: `tomado` (lo que llevan las globales), `cubierto` (lo que lleva su factura), `exceso` (lo que la global
 * facturó otra vez: la suma de las dos partes arriba de la cantidad del renglón) y `falta` (lo que no lleva ninguna). Cierran
 * al centavo: `tomado = total - cubierto - falta + exceso`. Dos facturas vivas del mismo ticket cubren una vez (casi siempre
 * una ya se devolvió): que haya dos es de `[CSU.45]`, no de la global. Un ticket sin renglones va entero con quien lo tomó.
 * ⛔ `kdm2.c13` de la global va SIN impuestos y la del ticket CON impuestos (medido el 2026-12-14): todo importe es una
 * parte del total del ticket (`kdm1.c16`), medida por la cantidad de cada renglón.
 */

/**
 * Días alrededor de la venta en que se busca la global que la tomó. Medido: de −2 a +1. Hacia adelante llega a 15 para que un
 * día que se olvidó y se timbró tarde no siga diciendo «por timbrar».
 */
export const GLOBAL_DIAS_ANTES = 5;
export const GLOBAL_DIAS_DESPUES = 15;
/** Una factura puede llevar fecha hasta 4 días antes que su ticket (medido en `facturas-de-contado.ts`). */
export const FACTURA_DIAS_ANTES = 5;

/** `?` = sucursales, desde, hasta (días de venta) y los días antes y después: `parametrosFacturaGlobal`. */
const HECHOS = `
p AS (SELECT ?::text[] AS sucursales, ?::date AS desde, ?::date AS hasta),
t AS MATERIALIZED (
  SELECT k.sucursal, k.c1, k.c5, k.c6, k.c80, k.c9, k.c9::date AS fecha, (k.c5)::integer AS caja, btrim(k.c6) AS folio,
         btrim(coalesce(k.c80::text, '')) AS apertura, round(k.c16::numeric, 2) AS total,
         k.sucursal || '|' || (k.c5)::integer || '|' || btrim(k.c6) AS ticket,
         k.sucursal || '|' || (k.c5)::integer || '|' || btrim(coalesce(k.c80::text, '')) || '|' || k.c9::date AS turno
    FROM kepler_ods.kdm1 k, p
   WHERE k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 10 AND k.c1 = k.sucursal AND k.sucursal = ANY(p.sucursales)
     AND k.c9::date BETWEEN p.desde AND p.hasta AND coalesce(k.c43, '') <> 'C' AND k.c10 = 'CONTADO'
),
h AS MATERIALIZED (
  SELECT h.sucursal, h.c1, h.c5, h.c6, btrim(h.c6) AS global
    FROM kepler_ods.kdm1 h, p
   WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c1 = h.sucursal AND h.sucursal = ANY(p.sucursales)
     AND coalesce(h.c43, '') <> 'C' AND h.c9::date BETWEEN p.desde - ?::integer AND p.hasta + ?::integer
),
gl AS MATERIALIZED (
  SELECT l.sucursal || '|' || (l.c21)::integer || '|' || btrim(l.c22) AS ticket, (l.c23)::integer AS renglon, h.global, l.c9::numeric AS cantidad
    FROM h JOIN kepler_ods.kdm2 l
      ON l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 6 AND l.c5 = h.c5 AND l.c6 = h.c6
   WHERE l.c19 = 'D' AND l.c20 = 10
),
gt AS MATERIALIZED (
  SELECT ticket, array_agg(DISTINCT global ORDER BY global) AS globales,
         array_agg(renglon) AS renglones, array_agg(cantidad) AS cantidades
    FROM gl GROUP BY ticket
),
n AS MATERIALIZED (
  SELECT n.sucursal || '|UD' || lpad((n.c37)::integer::text, 2, '0') || lpad((n.c38)::integer::text, 2, '0') || '-' || btrim(n.c39) AS factura,
         'UA' || (n.c4)::integer || lpad((n.c5)::integer::text, 2, '0') || '-' || btrim(n.c6) AS nota
    FROM kepler_ods.kdm1 n, p
   WHERE n.c2 = 'U' AND n.c3 = 'A' AND n.c4 IN (21, 25) AND n.c1 = n.sucursal AND n.sucursal = ANY(p.sucursales)
     AND n.c9::date >= p.desde - ${FACTURA_DIAS_ANTES} AND coalesce(n.c43, '') <> 'C' AND btrim(n.c36) = 'D' AND n.c37 IN (5, 12)
),
fd AS MATERIALIZED (
  SELECT f.sucursal, f.c1, f.c4, f.c5, f.c6, f.sucursal || '|' || (f.c38)::integer || '|' || btrim(f.c39) AS ticket,
         'UD' || lpad((f.c4)::integer::text, 2, '0') || lpad((f.c5)::integer::text, 2, '0') || '-' || btrim(f.c6) AS factura
    FROM kepler_ods.kdm1 f, p
   WHERE f.c2 = 'U' AND f.c3 = 'D' AND f.c4 IN (5, 12) AND f.c1 = f.sucursal AND f.sucursal = ANY(p.sucursales)
     AND f.c9::date >= p.desde - ${FACTURA_DIAS_ANTES} AND coalesce(f.c43, '') <> 'C' AND btrim(f.c36) = 'D' AND f.c37 = 10
),
f AS MATERIALIZED (
  SELECT fd.ticket, array_agg(DISTINCT fd.factura ORDER BY fd.factura) AS facturas,
         array_agg((l.c23)::integer) FILTER (WHERE l.c23 IS NOT NULL) AS renglones,
         array_agg(l.c9::numeric) FILTER (WHERE l.c23 IS NOT NULL) AS cantidades
    FROM fd LEFT JOIN kepler_ods.kdm2 l
      ON l.sucursal = fd.sucursal AND l.c1 = fd.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = fd.c4 AND l.c5 = fd.c5 AND l.c6 = fd.c6
     AND l.c19 = 'D' AND l.c20 = 10 AND l.sucursal || '|' || (l.c21)::integer || '|' || btrim(l.c22) = fd.ticket
   GROUP BY 1
),
turno AS MATERIALIZED (
  SELECT DISTINCT ON (turno) turno, sucursal, c1, c5, c80, c9 FROM t
),
corte AS MATERIALIZED (
  SELECT k.turno, (SELECT json_agg(c) FROM (${corteDelTicketSql('kepler_ods')}) c) AS cierres
    FROM turno k
),
partes AS (
  SELECT t.sucursal, t.fecha, t.caja, t.apertura, t.folio, t.turno, t.total, f.facturas, gt.ticket IS NOT NULL AS en_global,
         CASE WHEN f.ticket IS NOT NULL THEN (
           SELECT array_agg(n.nota ORDER BY n.nota) FROM n WHERE n.factura = ANY(SELECT t.sucursal || '|' || d FROM unnest(f.facturas) d)
         ) END AS notas, coalesce(gt.globales, '{}') AS globales,
         coalesce(m.cubierto, CASE WHEN f.ticket IS NULL THEN 0 ELSE t.total END) AS cubierto,
         coalesce(m.exceso, CASE WHEN f.ticket IS NULL OR gt.ticket IS NULL THEN 0 ELSE t.total END) AS exceso, coalesce(m.falta, 0) AS falta
    FROM t
    LEFT JOIN gt ON gt.ticket = t.ticket
    LEFT JOIN f ON f.ticket = t.ticket
    LEFT JOIN LATERAL (
      SELECT round(e * sum(w * least(c, 1)), 2) AS cubierto, round(e * sum(w * greatest(g + least(c, 1) - 1, 0)), 2) AS exceso,
             round(e * sum(w * greatest(1 - g - c, 0)), 2) AS falta
        FROM (
          SELECT w, g, c, t.total / nullif(sum(w) OVER (), 0) AS e
            FROM (
              SELECT l.c13::numeric AS w,
                     CASE WHEN a.q IS NULL THEN 0 WHEN coalesce(l.c9::numeric, 0) = 0 THEN 1 ELSE a.q / l.c9::numeric END AS g,
                     CASE WHEN f.ticket IS NULL THEN 0 WHEN f.renglones IS NULL THEN 1 WHEN b.q IS NULL THEN 0
                          WHEN coalesce(l.c9::numeric, 0) = 0 THEN 1 ELSE b.q / l.c9::numeric END AS c
                FROM kepler_ods.kdm2 l
                LEFT JOIN LATERAL (SELECT sum(y.q) AS q FROM unnest(gt.renglones, gt.cantidades) y(r, q) WHERE y.r = (l.c7)::integer) a ON true
                LEFT JOIN LATERAL (SELECT sum(y.q) AS q FROM unnest(f.renglones, f.cantidades) y(r, q) WHERE y.r = (l.c7)::integer) b ON true
               WHERE l.sucursal = t.sucursal AND l.c1 = t.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 10 AND l.c5 = t.c5 AND l.c6 = t.c6
            ) renglones
        ) escala GROUP BY e
    ) m ON gt.ticket IS NOT NULL OR f.ticket IS NOT NULL
),
x AS (
  SELECT q.sucursal, q.fecha, q.caja, q.apertura, q.folio, q.turno, q.total, q.facturas, q.notas, q.globales, q.cubierto, q.exceso,
         CASE WHEN q.en_global THEN q.falta ELSE q.total - q.cubierto END AS falta,
         CASE WHEN q.en_global THEN q.total - q.cubierto - q.falta + q.exceso ELSE 0 END AS tomado
    FROM partes q
)`;

const DEL_CORTE = 'LEFT JOIN corte c ON c.turno = x.turno';

/** La lista: los tickets de los días, juntos por lo que decide la regla (un exceso de un ticket no tapa la falta de otro). */
export const SQL_GRUPOS_FACTURA_GLOBAL = `
WITH ${HECHOS}
SELECT x.sucursal, to_char(x.fecha, 'YYYY-MM-DD') AS fecha, x.caja, x.apertura, (x.facturas IS NOT NULL) AS facturado,
       (x.notas IS NOT NULL) AS devuelto, x.globales, (x.total > x.cubierto) AS con_resto, (x.cubierto > 0) AS con_factura, (x.exceso > 0) AS con_exceso, (x.falta > 0) AS con_falta,
       count(*)::integer AS tickets, sum(x.total) AS total, sum(x.cubierto) AS cubierto, sum(x.tomado) AS tomado,
       sum(x.exceso) AS exceso, sum(x.falta) AS falta, min(c.cierres::text) AS cierres
  FROM x ${DEL_CORTE}
 GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
 ORDER BY 1, 2, 3, 4
`;

/** El detalle de un día: los mismos hechos, un renglón por ticket. */
export const SQL_TICKETS_FACTURA_GLOBAL = `
WITH ${HECHOS}
SELECT x.sucursal, to_char(x.fecha, 'YYYY-MM-DD') AS fecha, x.caja, x.apertura, x.folio, (x.facturas IS NOT NULL) AS facturado,
       (x.notas IS NOT NULL) AS devuelto, x.facturas, x.notas, x.globales, 1 AS tickets, x.total, x.cubierto, x.tomado, x.exceso, x.falta,
       c.cierres::text AS cierres
  FROM x ${DEL_CORTE}
 ORDER BY x.caja, x.folio
`;

/**
 * Las globales vivas fechadas en los días ± la ventana, con su CFDI: `parametrosGlobales`.
 * El total del CFDI es el testigo externo (difiere de `kdm1.c16` en centavos por el redondeo de impuestos). Si el SAT lo
 * tiene vigente no se sabe: `fiscal.cfdis.estatus_sat` dice «desconocido» en todas (medido el 2026-12-15).
 * `con_tickets` = ya llegó algún renglón suyo ligado a un ticket: la cabecera y los renglones se replican por separado.
 * `[CSU.GL.5]` `con_xml` = su XML ya está en la Suite. UUID, total y XML salen de UNA fila (antes, `min(uuid)` y `max(total)`
 * por documento): con dos CFDI del mismo folio, el botón no ofrecería el XML de otra factura. Medido el 2026-12-17, en los
 * 90 días anteriores: ninguna serie y folio de global tiene dos CFDI, así que ninguna cifra cambia.
 * `[CSU.GL.5.2]` `uuid_pedido`: el folio fiscal del pedido que la timbró desde la Suite, si al timbrarla se guardó su XML. La regla de
 * cuál manda está en `globalKepler`; aquí no se lee el XML, sólo si está.
 */
export const SQL_GLOBALES = `
WITH x AS MATERIALIZED (
  SELECT DISTINCT ON (c.serie || '-' || btrim(c.folio)) c.serie || '-' || btrim(c.folio) AS documento, c.uuid::text AS uuid,
         c.total, (c.xml IS NOT NULL) AS con_xml
    FROM fiscal.cfdis c
   WHERE c.tenant_id = public.current_tenant_id() AND c.rol = 'emitidas' AND c.serie LIKE '%UD0601'
     AND c.fecha >= ?::date - 1 - ?::integer AND c.fecha < ?::date + 40
   ORDER BY c.serie || '-' || btrim(c.folio), c.uuid
),
w AS MATERIALIZED (
  SELECT DISTINCT ON (p.sucursal, p.kepler_folio) p.sucursal, p.kepler_folio AS folio, upper(p.kepler_uuid) AS uuid
    FROM finance.global_invoice_kepler_writes p
   WHERE p.tenant_id = public.current_tenant_id() AND p.status = 'escrito' AND p.kepler_cfdi_xml IS NOT NULL AND p.kepler_uuid IS NOT NULL
   ORDER BY p.sucursal, p.kepler_folio, p.written_at DESC
)
SELECT h.sucursal, btrim(h.c6) AS folio, to_char(h.c9::date, 'YYYY-MM-DD') AS fecha, round(h.c16::numeric, 2) AS total,
       to_char(h.c68::date, 'YYYY-MM-DD') AS capturada, btrim(h.c69::text) AS hora, btrim(h.c67) AS usuario,
       x.uuid, round(x.total::numeric, 2) AS total_cfdi, coalesce(x.con_xml, false) AS con_xml, w.uuid AS uuid_pedido,
       EXISTS (SELECT 1 FROM kepler_ods.kdm2 l WHERE l.sucursal = h.sucursal AND l.c1 = h.c1 AND l.c2 = 'U' AND l.c3 = 'D' AND l.c4 = 6
                  AND l.c5 = h.c5 AND l.c6 = h.c6 AND l.c19 = 'D' AND l.c20 = 10) AS con_tickets
  FROM kepler_ods.kdm1 h
  LEFT JOIN x ON x.documento = h.sucursal || 'UD0601-' || btrim(h.c6)
  LEFT JOIN w ON w.sucursal = h.sucursal AND w.folio = btrim(h.c6)
 WHERE h.c2 = 'U' AND h.c3 = 'D' AND h.c4 = 6 AND h.c1 = h.sucursal AND h.sucursal = ANY(?::text[])
   AND coalesce(h.c43, '') <> 'C' AND h.c9::date BETWEEN ?::date - ?::integer AND ?::date + ?::integer
 ORDER BY 1, 2
`;

/**
 * `[CSU.GL.5]` El XML de UNA factura global, por su folio fiscal (`?` = el UUID en mayúsculas, como lo guarda
 * `fiscal.cfdis`). Sólo una emitida, de ingreso y con la serie de una global (`{sucursal}UD0601`): la ruta abre con el
 * permiso de la pestaña, no con el del almacén de CFDI, así que no entrega ninguna otra factura (D8). La sucursal sale de la
 * serie y el servicio la compara con el alcance de quien pregunta.
 */
export const SQL_XML_GLOBAL = `
SELECT left(c.serie, 2) AS sucursal, c.serie, btrim(c.folio) AS folio, c.xml
  FROM fiscal.cfdis c
 WHERE c.tenant_id = public.current_tenant_id() AND c.uuid = ? AND c.rol = 'emitidas' AND c.tipo_comprobante = 'I'
   AND c.serie ~ '^0[1-9]UD0601$'
`;

/**
 * `[CSU.GL.5.2]` El XML de una global que se timbró desde la Suite, guardado en su pedido al timbrarla (`?` = su folio fiscal en
 * mayúsculas). Sólo si el pedido quedó escrito. Se lee cuando `SQL_XML_GLOBAL` no tiene el XML: el de `fiscal.cfdis` manda.
 */
export const SQL_XML_DEL_PEDIDO = `
SELECT p.sucursal, p.sucursal || 'UD0601' AS serie, p.kepler_folio AS folio, p.kepler_cfdi_xml AS xml
  FROM finance.global_invoice_kepler_writes p
 WHERE p.tenant_id = public.current_tenant_id() AND upper(p.kepler_uuid) = ? AND p.status = 'escrito' AND p.kepler_cfdi_xml IS NOT NULL
 ORDER BY p.written_at DESC
 LIMIT 1
`;
