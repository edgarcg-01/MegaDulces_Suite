/**
 * `[PGP.266]` R1 — **Lo que Caja General ya pagó en efectivo no se vuelve a pagar.**
 *
 * Caso (Francisco, 2026-12-29): una compra pagada de Caja General quedó en el libro de la caja, ligada a su entrada,
 * pero nadie capturó su `X-D-26`. Kepler la sigue debiendo y el Calendario la ofrecía completa: nada miraba
 * `finance.cash_ledger`. Medido ese día en prod (sólo lectura): 52 de los 63 documentos pagados así seguían vivos.
 *
 * **La regla** (D1, firmada): de lo que Kepler debe se resta lo que el libro ya pagó y Kepler todavía no tiene.
 *  · El egreso se reconoce por su llave `sucursal|XAttss|folio` (`origen_tipo` = `gasto` para `X-A-10`, `orden_entrada`
 *    para `X-A-20`), la que escribe `cash-ledger.service`. `ux_cash_ledger_origen_vivo` deja UNO vivo por documento.
 *  · Cancelar el egreso en Caja libera la factura: sólo cuenta el vivo.
 *  · Kepler «ya lo tiene» si a esa factura le aplicó un pago vivo con dinero de la caja `0011`. Sin esto se restaría dos
 *    veces: el pendiente de Kepler ya lo descuenta (la lección de `[PGP.206]`).
 *  · No cuenta el pago de la `0011` que tiene su PROPIO renglón en el libro: ése ya es otro egreso, no éste.
 *
 * ⛔ Lo que falla, falla escondiendo: si el `X-D-26` se capturó con otra cuenta, el egreso se sigue restando.
 */
import { aplicacionesConDinero, type LlaveFacturaSql } from './pago-ya-en-kepler.sql';

/** La cuenta de Kepler por la que sale el efectivo de Caja General (`kdm1.c45`; `kdb1` la nombra CAJA GENERAL / EFECTIVO). */
export const CUENTA_CAJA_GENERAL = '0011';

/** `XA2001`: el tipo y subtipo del documento como los escribe el libro. */
const docDelLibro = (f: LlaveFacturaSql) => `'XA' || lpad((${f.tipo})::int::text, 2, '0') || lpad((${f.sub})::int::text, 2, '0')`;

/**
 * El egreso vivo del libro que pagó la factura `f` y que Kepler todavía no tiene, para un `LEFT JOIN LATERAL (…) cj ON true`.
 * El `OFFSET 0` aparta primero los egresos ligados a un documento: con RLS la llave calculada no puede usar el índice, y sin él
 * se recorría el libro entero por cada factura.
 * Ninguna fila o una, con `caja_folio`, `caja_fecha` (`AAAA-MM-DD`), `caja_monto` y `sin_kepler` (> 0). Sin `?`: se
 * incrusta en una consulta de knex. `tenant` es la expresión del tenant de quien llama.
 */
export function sqlPagadoEnCajaSinKepler(f: LlaveFacturaSql, tenant: string): string {
  return `SELECT z.* FROM (
    SELECT l.folio AS caja_folio, to_char(l.fecha, 'YYYY-MM-DD') AS caja_fecha, l.monto AS caja_monto,
           greatest(l.monto - coalesce((
             SELECT sum(x.c10) FROM ${aplicacionesConDinero(f)}
                AND EXISTS (
                      SELECT 1 FROM kepler_ods.kdm1 k
                       WHERE k.sucursal = x.sucursal AND k.c1 = x.c1 AND k.c3 = 'D' AND k.c10 = x.c2
                         AND k.c4 = x.c4 AND k.c5 = x.c5 AND k.c6 = x.c6 AND btrim(k.c45) = '${CUENTA_CAJA_GENERAL}')
                AND NOT EXISTS (
                      SELECT 1 FROM finance.cash_ledger lp
                       WHERE lp.tenant_id = l.tenant_id AND lp.deleted_at IS NULL AND lp.estado <> 'cancelado'
                         AND lp.origen_ref = x.sucursal || '|X-D-' || x.c4::int::text || '|' || btrim(x.c6) || '|${CUENTA_CAJA_GENERAL}')), 0), 0) AS sin_kepler
      FROM (SELECT * FROM finance.cash_ledger c
             WHERE c.deleted_at IS NULL AND c.estado <> 'cancelado' AND c.origen_tipo IN ('gasto', 'orden_entrada') OFFSET 0) l
     WHERE l.tenant_id = ${tenant} AND l.deleted_at IS NULL AND l.estado <> 'cancelado'
       AND l.origen_tipo = CASE (${f.tipo})::int WHEN 10 THEN 'gasto' WHEN 20 THEN 'orden_entrada' END
       AND l.origen_ref = ${f.suc} || '|' || ${docDelLibro(f)} || '|' || ${f.folio}
  ) z WHERE z.sin_kepler > 0.005`;
}
