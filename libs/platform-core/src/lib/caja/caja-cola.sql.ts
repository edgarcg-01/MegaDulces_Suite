/**
 * ⭐⭐ `[CGA-A.49]` — **La cola de captura de Caja General, definida UNA vez.**
 *
 * ── Por qué existe este archivo ─────────────────────────────────────────────────────────────
 *
 * «Lo que Kepler ya registró en la caja y el libro todavía no aplicó» se contaba en TRES lugares,
 * con tres reglas distintas. Medido en prod el 2026-10-20 sobre la misma vista
 * (`finance.v_caja_movimientos_pendientes`):
 *
 *     la bandeja de /finanzas/caja-general      106   $1,551,543.33   (desde 1-oct, sin lo saldado
 *                                                                      por Control ni lo declarado
 *                                                                      desde CAOS)
 *     el aviso horario (campana, [CGP-L.13])     60     $755,819.29   (desde el 1er corte, SIN
 *                                                                      quitar lo declarado desde CAOS)
 *     «Mi trabajo» de tesorería                1,782  $16,182,680.78   (ventana de 45 días: toda la
 *                                                                      era Control, ya saldada)
 *
 * La responsable de la caja abría «Mi trabajo» y veía **diecisiete veces** el trabajo real — una
 * bandeja que no se puede vaciar se deja de mirar. Y la campana avisaba de 9 documentos que ya
 * estaban capturados desde la caja fuerte.
 *
 * ⭐ Vive en `platform-core` por la misma razón que `ejercicio-prueba.sql.ts`: la consumen
 * `libs/finance` (bandeja y sensor) y `libs/trade` (el registro de «Mi trabajo»), que no se
 * pueden importar entre sí. Copiarla es cómo nacieron los tres números.
 *
 * ── Lo que NO entra acá, a propósito ────────────────────────────────────────────────────────
 *
 * El rezago de la era Control (del 1 del mes del relevo al día anterior al primer corte, menos lo
 * que el Control ya saldó — `[CGA-A.44]`) se decide con el casamiento por importe del Cuadre
 * (`casarPorImporte`, voraz, en TypeScript). Repetirlo en SQL sería una segunda implementación
 * del mismo algoritmo. Por eso la cola DIARIA —la que avisa y la que ve «Mi trabajo»— es la del
 * libro (desde el primer corte), y la bandeja publica el rezago de Control APARTE, con su número.
 */

/**
 * **El documento de Kepler NO se capturó ya desde la caja fuerte (CAOS).**
 *
 * La vista excluye lo capturado por su propia identidad (`origen_ref`). Lo que no puede ver es lo
 * capturado desde la OTRA fuente del mismo efectivo: un movimiento de CAOS que declara el
 * documento — por llave (`declared_doc_ref`, `[CGA-A.10]`) o, sólo lo histórico sin llave, en la
 * glosa (`[CG.85]`). El `origen_tipo = 'caos'` no es cosmético (`[CGA-A.9]`): sin él, el folio de
 * una camioneta escondía el cobro de otra.
 *
 * @param alias cómo se llama la vista en la consulta que lo usa. Se interpola como identificador
 *   —lo elige el llamador, no es entrada de usuario—, igual que `branchKeySql`.
 */
export const cajaNoCapturadaDesdeCaosSql = (alias = 'v_caja_movimientos_pendientes'): string =>
  `NOT EXISTS (SELECT 1 FROM finance.cash_ledger yac
                WHERE yac.tenant_id = ${alias}.tenant_id
                  AND yac.deleted_at IS NULL AND yac.estado <> 'cancelado'
                  AND yac.origen_tipo = 'caos'
                  AND (yac.declared_doc_ref = ${alias}.origen_ref
                       OR (yac.declared_doc_ref IS NULL
                           AND yac.glosa LIKE ${alias}.doc_tipo || ' ' || ${alias}.folio || '%')))`;

/** La cuenta de Kepler por la que sale el efectivo de Caja General. */
const CAJA_GENERAL = '0011';
/** Lo que pueden diferir el egreso del libro y el pago de Kepler para ser el mismo dinero (D2, firmada). */
const TOLERANCIA_LIGA = 1;

/**
 * ⭐ `[PGP.266]` R2 — **Los `X-D-26` de Caja General cuyo dinero ya está en el libro por el documento que pagan.**
 *
 * Caja paga una compra y captura el egreso ligado a su ENTRADA (`suc|XA2001|folio`) o a su GASTO (`suc|XA1001|folio`).
 * Días después alguien captura en Kepler el `X-D-26`: es el mismo dinero con otra llave, la cola lo ofrecía como
 * pendiente y confirmarlo lo metía dos veces. Kepler dice qué documentos pagó cada `X-D-26` (`kdxf`): ésa es la liga.
 *
 * Una fila por `X-D-26` vivo de la `0011`, sin renglón propio en el libro, que toca un documento con egreso vivo:
 *  · `ligado`: TODOS los documentos que paga tienen su egreso, cada uno por lo aplicado (± $1), y la suma es el pago.
 *  · `por_confirmar`: falta uno en el libro, o el importe no coincide, o dos pagos reclaman el mismo egreso. ⛔ No se
 *    oculta: un egreso explica UN solo pago, y esconder el segundo sería esconder dinero que nadie registró.
 * El pago que sólo toca un egreso que ya es de otro (el segundo abono de la misma entrada) no sale: es trabajo normal.
 *
 * Parte de los egresos del libro (decenas), no de la cola (miles), y no depende de la fila de quien llama: Postgres lo
 * corre una vez por consulta. Exige `app.tenant_id` en la sesión, como la vista de la cola. Sin signos de interrogación:
 * se incrusta en una consulta de knex.
 */
export const cajaPagosDeDocumentosSql = (): string => `
  WITH egreso AS MATERIALIZED (
    SELECT l.id, l.folio, l.fecha, l.monto, l.glosa,
           split_part(l.origen_ref, '|', 1) AS suc, split_part(l.origen_ref, '|', 3) AS doc,
           substr(split_part(l.origen_ref, '|', 2), 3, 2)::numeric AS tipo,
           substr(split_part(l.origen_ref, '|', 2), 5, 2)::numeric AS sub
      FROM finance.cash_ledger l
     WHERE l.tenant_id = public.current_tenant_id() AND l.deleted_at IS NULL AND l.estado <> 'cancelado'
       AND ((l.origen_tipo = 'gasto' AND l.origen_ref ~ '^[^|]+[|]XA10[0-9][0-9][|][^|]+$')
         OR (l.origen_tipo = 'orden_entrada' AND l.origen_ref ~ '^[^|]+[|]XA20[0-9][0-9][|][^|]+$'))
  ), aplicado AS (
    SELECT e.id, e.folio, e.fecha, e.monto, e.glosa, x.sucursal, x.c2, x.c5, x.c6,
           x.sucursal || '|X-D-26|' || btrim(x.c6) || '|${CAJA_GENERAL}' AS pago_ref,
           NULLIF(btrim(p.c16::text), '')::numeric AS pago_monto, sum(x.c10) AS aplicado
      FROM egreso e
      JOIN kepler_ods.kdm1 d ON d.sucursal = e.suc AND d.c1 = e.suc AND d.c2 = 'X' AND d.c3 = 'A'
                            AND d.c4 = e.tipo AND d.c5 = e.sub AND d.c6 = e.doc
      -- OFFSET 0: entra por la llave de kdxf (sucursal, c1, proveedor) una vez por egreso, en vez de recorrerla entera.
      JOIN LATERAL (
        SELECT y.sucursal, y.c1, y.c2, y.c4, y.c5, y.c6, y.c10 FROM kepler_ods.kdxf y
         WHERE y.sucursal = e.suc AND y.c1 = e.suc AND y.c2 = d.c10 AND y.c4 = 26
           AND y.c7 = e.tipo AND y.c8 = e.sub AND btrim(y.c9) = e.doc OFFSET 0) x ON true
      JOIN kepler_ods.kdm1 p ON p.sucursal = x.sucursal AND p.c1 = x.c1 AND p.c2 = 'X' AND p.c3 = 'D'
                            AND p.c4 = x.c4 AND p.c5 = x.c5 AND p.c6 = x.c6 AND p.c10 = x.c2
     WHERE btrim(p.c45) = '${CAJA_GENERAL}' AND btrim(coalesce(p.c43, '')) <> 'C'
     GROUP BY e.id, e.folio, e.fecha, e.monto, e.glosa, x.sucursal, x.c2, x.c5, x.c6, p.c16
  ), libre AS (
    SELECT a.*, abs(a.aplicado - a.monto) <= ${TOLERANCIA_LIGA} AS coincide
      FROM aplicado a
     -- NOT IN y no NOT EXISTS: es una tabla hash que se arma una vez. Ninguno de los dos lados trae nulos.
     WHERE a.pago_ref NOT IN (
             SELECT u.k FROM finance.cash_ledger lp
              CROSS JOIN LATERAL (VALUES (lp.origen_ref), (CASE WHEN lp.origen_tipo = 'caos' THEN lp.declared_doc_ref END)) u(k)
              WHERE lp.tenant_id = public.current_tenant_id() AND lp.deleted_at IS NULL AND lp.estado <> 'cancelado' AND u.k IS NOT NULL)
  ), reclamo AS (
    SELECT b.*, count(*) FILTER (WHERE b.coincide) OVER (PARTITION BY b.id) AS reclamos FROM libre b
  ), pago AS (
    SELECT r.pago_ref, r.pago_monto, count(*) AS en_libro, sum(r.monto) AS libro_monto, max(r.fecha) AS libro_fecha,
           string_agg(r.folio, ', ' ORDER BY r.folio) AS libro_folio, min(r.glosa) AS libro_glosa,
           CASE WHEN count(*) = 1 THEN min(r.id::text) END AS libro_id,
           bool_and(r.coincide AND r.reclamos = 1) AS exacto, bool_or(r.coincide OR r.reclamos = 0) AS toca,
           (SELECT count(DISTINCT (t.c7, t.c8, btrim(t.c9))) FROM kepler_ods.kdxf t
             WHERE t.sucursal = r.sucursal AND t.c1 = r.sucursal AND t.c2 = r.c2 AND t.c4 = 26 AND t.c5 = r.c5 AND t.c6 = r.c6) AS paga
      FROM reclamo r
     GROUP BY r.pago_ref, r.pago_monto, r.sucursal, r.c2, r.c5, r.c6
  )
  SELECT q.pago_ref, q.pago_monto, q.libro_id, q.libro_folio, q.libro_fecha, q.libro_monto, q.libro_glosa, q.estado
    FROM (SELECT g.*, CASE WHEN g.exacto AND g.paga = g.en_libro AND abs(g.libro_monto - g.pago_monto) <= ${TOLERANCIA_LIGA} THEN 'ligado'
                           WHEN g.toca THEN 'por_confirmar' END AS estado FROM pago g) q
   WHERE q.estado IS NOT NULL`;

/** `[PGP.266]` R2 — El documento no es un `X-D-26` ya ligado a su egreso (`cajaPagosDeDocumentosSql`). */
export const cajaNoLigadaPorDocumentoSql = (alias = 'v_caja_movimientos_pendientes'): string =>
  `${alias}.origen_ref NOT IN (SELECT lg.pago_ref FROM (${cajaPagosDeDocumentosSql()}) lg WHERE lg.estado = 'ligado')`;

/**
 * **El documento no está ya en el libro por otro camino**: ni capturado desde CAOS ni ligado por lo que paga. Es la
 * regla de la bandeja, la campana, «Mi trabajo» y la cobertura: las cuatro cambian juntas.
 */
export const cajaFueraDelLibroSql = (alias = 'v_caja_movimientos_pendientes'): string =>
  `${cajaNoCapturadaDesdeCaosSql(alias)}
   AND ${cajaNoLigadaPorDocumentoSql(alias)}`;

/**
 * **La cola DIARIA: lo pendiente desde el primer corte del libro hasta hoy.**
 *
 * · Desde el PRIMER corte (`finance.cash_ledger_cuts`): lo anterior es la era Control y va aparte.
 *   Sin ningún corte no hay cola del libro, y la condición deja todo fuera — el llamador declara
 *   eso como «sin libro», no como «al día».
 * · Hasta HOY en México: lo fechado a futuro es un error de Kepler (`[CG.28]`), se cuenta aparte.
 * · Sin lo que ya está en el libro por otro camino (`cajaFueraDelLibroSql`: CAOS, o el documento que paga).
 *
 * ⚠️ El primer corte se busca con `current_tenant_id()` y NO correlacionado con la fila: medido el
 * 2026-10-20, la versión correlacionada (`c.tenant_id = v.tenant_id`) se ejecutaba **13,385 veces**
 * —una por fila de la vista— y tardaba ~88 ms; así es un `InitPlan` que corre una vez. Exige lo
 * mismo que la vista: `app.tenant_id` fijado en la sesión (sin él la vista ya devuelve 0 filas, y
 * los llamadores lo guardan antes de contar).
 */
export const cajaColaDelLibroSql = (alias = 'v_caja_movimientos_pendientes'): string =>
  `${alias}.fecha_valor >= (SELECT min(c.fecha) FROM finance.cash_ledger_cuts c WHERE c.tenant_id = public.current_tenant_id())
   AND ${alias}.fecha_valor <= (now() AT TIME ZONE 'America/Mexico_City')::date
   AND ${cajaFueraDelLibroSql(alias)}`;
