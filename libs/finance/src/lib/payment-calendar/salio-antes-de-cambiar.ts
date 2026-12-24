/**
 * `[PGP.199]` **Un pago cuyo dinero ya salió no se cancela, ni se marca fallido, ni se reprograma.** Edgar, 2026-11-23,
 * después del pago doble a CD031: el pago del Calendario del 9-nov se canceló aunque Tesorería ya había mandado el dinero;
 * su factura volvió a «por pagar» y el 13-nov se pagó otra vez. Medido ese día (prod, sólo lectura): 16 pagos cancelados
 * tienen una salida del banco por su importe exacto dentro de los 30 días siguientes que ningún otro pago explica
 * (control +$100: 1 de 177), y de ese patrón salieron también los pagos dobles de CH001 y CF005. `[PGP.149]` ya lo
 * cuidaba en la liberación automática; cancelar, marcar fallido y reprogramar a mano no tenían guarda.
 *
 * Antes de esas tres acciones se miran dos testigos:
 *  · **el banco**: una salida por el importe (±$1) desde 3 días antes del día del pago hasta hoy, en el libro o en la
 *    descarga, que no se haya devuelto (`[PGP.201]`) ni sea ya la prueba de otro pago; o varias de la misma cuenta y día
 *    con la misma referencia que lo sumen (pago partido, `[PGP.201]`);
 *  · **Kepler**: el cierre del pago (`[PGP.94]`) completo y con dinero, es decir, Tesorería ya pagó todas sus facturas.
 * Si alguno lo prueba, la acción se niega con lo que se vio. Una persona puede seguir sólo diciendo por qué esa salida no
 * es de este pago (`aunque_salio`, queda en la bitácora con la evidencia).
 *
 * `[PGP.262]` **Una salida que MÁS DE UN pago abierto puede reclamar no prueba a ninguno.** Edgar, 2026-12-15, con dos
 * facturas de JOSE ALEJANDRO ARIZAGA MELGOZA por $6,786.00 —una de 8 Esquinas y otra de La Piedad Abastos— bloqueadas
 * las dos por la misma salida del 9-dic. El testigo se reconoce por el IMPORTE, así que los empates se bloquean en
 * bloque: medido ese día en prod, de 20 pagos abiertos bloqueados **14 se peleaban una salida con otro pago** (cuatro
 * de ellos los $6,786.00), y como una salida paga UN pago, **al menos 8 de esos 20 bloqueos eran falsos**. Desde acá la
 * ambigua no frena: avisa, queda en la bitácora (`EVENTO_SALIDA_AMBIGUA`) y el orden de la consulta prefiere la salida
 * que nadie se pelea, para no perder el bloqueo verdadero cuando existe.
 */
import type { CierreKeplerPago } from '@megadulces/contracts';
import { MIN_MOTIVO_AUNQUE_SALIO, cierreCompleto, esPagoConDinero } from '@megadulces/contracts';
import { sqlEsComision, sqlPudoSerSuSalida } from './comision-o-tarjeta';
import { sqlDescargaNoDevuelta, sqlLibroNoDevuelta, sqlSalidaAOtraCuenta } from './pago-por-el-banco.sql';

/** Pesos de tolerancia (los mismos del carril del banco). */
const TOLERANCIA = 1;
/** Días antes del día del pago en que ya pudo salir (los mismos del carril del banco). */
export const DIAS_ANTES = 3;
/**
 * Lo mínimo que tiene que explicar quien sigue aunque el banco diga que salió. `[PGP.262]` Su dueño es el contrato
 * (`@megadulces/contracts`), porque la pantalla habilita el botón con esta MISMA cuenta; acá se re-exporta para no
 * mover a quien ya lo importaba de este archivo.
 */
export { MIN_MOTIVO_AUNQUE_SALIO };
/** El evento de la bitácora cuando una persona sigue aunque salió. */
export const EVENTO_AUNQUE_SALIO = 'cambiado_aunque_salio';
/** `[PGP.262]` El evento de la bitácora cuando se dejó pasar con una salida que más de un pago puede reclamar. */
export const EVENTO_SALIDA_AMBIGUA = 'cambiado_con_salida_ambigua';

/**
 * `[PGP.262]` **Cuántos OTROS pagos abiertos pueden reclamar esta misma salida.** El guardia la reconoce por el IMPORTE
 * (±$1 en una ventana de días), y dos facturas distintas del mismo proveedor por el mismo monto empatan igual: una sola
 * salida «prueba» a las dos y las bloquea a las dos. Medido en prod el 2026-12-15: de 20 pagos abiertos bloqueados, 14
 * lo estaban por una salida que 2 o más pagos se peleaban —cuatro pagos de $6,786.00 contra la salida del 9-dic—, así
 * que al menos 8 de esos 20 bloqueos eran falsos por pura aritmética (una salida paga UN pago).
 * `[PGP.263]` Un pago en efectivo no la reclama: no sale del banco. Contarlo haría ambigua la salida de su parte hermana en
 * transferencia por el mismo importe, y dejaría cancelar un pago que sí salió.
 * `importe` y `fecha` son expresiones SQL de la salida. ⛔ Sin `?` en el texto: la guarda que la usa corre con los `?`
 * de knex como parámetros.
 */
function sqlOtrosQueLaReclaman(importe: string, fecha: string): string {
  return `(SELECT count(*) FROM finance.payment_allocations oa
             JOIN finance.payment_calendar_lots ol ON ol.id = oa.lot_id
            WHERE oa.tenant_id = p.tenant AND oa.id <> p.pago AND oa.status = 'pending'
              AND oa.paid_bank_movement_id IS NULL AND oa.payment_method IS DISTINCT FROM 'efectivo'
              AND abs(oa.amount_assigned - ${importe}) < ${TOLERANCIA}
              AND ${fecha} BETWEEN ol.lot_date - ${DIAS_ANTES} AND p.hoy)`;
}

/**
 * La primera salida del banco que paga ESTE pago. Parámetros: `[tenant, importe, día del pago, hoy, id del pago, destino]`.
 * Una fila (`fuente`, `fecha`, `cuenta`, `importe`, `otros`) o ninguna. `[PGP.256]` Sin las que el banco mandó a otra cuenta
 * que la del destino del pago (`sqlSalidaAOtraCuenta`): es la regla de la pantalla; sin ella «Mover» se negaría por una
 * salida ajena. `[PGP.262]` `otros` dice cuántos pagos abiertos más la pueden reclamar, y el orden pone **primero las que
 * nadie se pelea**: si existe una salida que sólo este pago puede ser, ésa es la que decide; la ambigua sólo sale cuando
 * no hay otra, y entonces avisa en vez de frenar.
 * `[PGP.260]` `trasElRebote`: la misma pregunta de un pago cuya salida regresó, ANTES de marcarlo: ¿salió otra vez? Dos
 * parámetros más, `[devolución, salida devuelta]`: esa devolución es de esa salida y no tapa un reenvío del mismo día.
 * R1.3: y la salida devuelta nunca es su propio reenvío, aunque el banco no marque la devolución (libro y descarga).
 * `[PGP.263]` Sin las comisiones del banco (`sqlPudoSerSuSalida`): no son la salida de un proveedor.
 */
function sqlSalidaQueLoPago(trasElRebote: boolean): string {
  const de = trasElRebote ? { devolucion: 'p.devolucion', salida: 'p.devuelta' } : undefined;
  const noEsElla = (x: string) => (de ? `
     AND ${x}.id::text <> ${de.salida}` : '');
  return `
WITH p AS (SELECT ?::uuid AS tenant, ?::numeric AS monto, ?::date AS dia, ?::date AS hoy, ?::uuid AS pago, ?::text AS destino${de ? ', ?::text AS devolucion, ?::text AS devuelta' : ''})
SELECT x.fuente, to_char(x.fecha, 'YYYY-MM-DD') AS fecha, x.cuenta, x.importe::float8 AS importe, x.otros::int AS otros FROM (
  SELECT 'el libro del banco' AS fuente, b.movement_date AS fecha,
         coalesce(nullif(btrim(ba.alias), ''), ba.bank || ' ' || ba.account_label) AS cuenta, b.amount_out AS importe,
         ${sqlOtrosQueLaReclaman('b.amount_out', 'b.movement_date')} AS otros
    FROM p, finance.bank_movements b JOIN finance.bank_accounts ba ON ba.id = b.bank_account_id AND ba.kind = 'bank'
   WHERE b.tenant_id = p.tenant AND b.deleted_at IS NULL AND abs(b.amount_out - p.monto) < ${TOLERANCIA}
     AND b.movement_date BETWEEN p.dia - ${DIAS_ANTES} AND p.hoy
     AND ${sqlLibroNoDevuelta('b', de)}${noEsElla('b')}
     AND NOT ${sqlSalidaAOtraCuenta('b.concept', 'p.destino')}
     AND ${sqlPudoSerSuSalida('b.concept', 'p.pago')}
     AND NOT EXISTS (SELECT 1 FROM finance.payment_allocations o
                      WHERE o.tenant_id = p.tenant AND o.id <> p.pago AND o.status <> 'cancelled' AND o.paid_bank_movement_id = b.id)
  UNION ALL
  SELECT 'la descarga del banco', s.movement_date,
         coalesce(nullif(btrim(ba.alias), ''), ba.bank || ' ' || ba.account_label), s.amount_out,
         ${sqlOtrosQueLaReclaman('s.amount_out', 's.movement_date')}
    FROM p, finance.bank_statement_lines s JOIN finance.bank_accounts ba ON ba.id = s.bank_account_id AND ba.kind = 'bank'
   WHERE s.tenant_id = p.tenant AND abs(s.amount_out - p.monto) < ${TOLERANCIA}
     AND s.movement_date BETWEEN p.dia - ${DIAS_ANTES} AND p.hoy
     AND ${sqlDescargaNoDevuelta('s', de?.salida)}
     AND NOT ${sqlSalidaAOtraCuenta('s.concept', 'p.destino')}
     AND ${sqlPudoSerSuSalida('s.concept', 'p.pago')}
  UNION ALL
  SELECT 'varias transferencias con la misma referencia', z.movement_date, z.cuenta, z.total,
         ${sqlOtrosQueLaReclaman('z.total', 'z.movement_date')} FROM (
    SELECT g.movement_date, coalesce(nullif(btrim(ba.alias), ''), ba.bank || ' ' || ba.account_label) AS cuenta,
           substring(btrim(g.concept) FROM '([0-9]{6,})\\s*$') AS ref, sum(g.amount_out) AS total, count(*) AS n
      FROM p, finance.bank_movements g JOIN finance.bank_accounts ba ON ba.id = g.bank_account_id AND ba.kind = 'bank'
     WHERE g.tenant_id = p.tenant AND g.deleted_at IS NULL AND g.amount_out > 0
       AND g.movement_date BETWEEN p.dia - ${DIAS_ANTES} AND p.hoy
       AND ${sqlLibroNoDevuelta('g', de)}${noEsElla('g')}
       AND NOT ${sqlSalidaAOtraCuenta('g.concept', 'p.destino')}
       AND NOT ${sqlEsComision('g.concept')}
     GROUP BY 1, 2, 3) z, p
   WHERE z.ref IS NOT NULL AND z.ref !~ '^0+$' AND z.n >= 2 AND abs(z.total - p.monto) < ${TOLERANCIA}
) x
-- [PGP.262] Primero la que NADIE más se pelea: si hay una salida que sólo este pago puede ser, ésa decide.
ORDER BY (x.otros > 0), x.fecha, x.fuente
LIMIT 1`;
}
export const SQL_SALIDA_QUE_LO_PAGO = sqlSalidaQueLoPago(false);
/** `[PGP.260]` La otra salida de un pago que el banco devolvió (el reenvío). Los seis parámetros y `[devolución, salida devuelta]`. */
export const SQL_REENVIO_DEL_DEVUELTO = sqlSalidaQueLoPago(true);

const pesos = (n: number) => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * La salida del banco que lo prueba, como sale de `SQL_SALIDA_QUE_LO_PAGO`.
 * `[PGP.262]` `otros`: cuántos pagos abiertos MÁS pueden reclamar esa misma salida. Ausente en una respuesta vieja: se
 * lee como 0, o sea «no ambigua», que es el lado que sigue frenando — equivocarse hacia el bloqueo no paga dos veces.
 */
export interface SalidaQueLoPago { fuente: string; fecha: string; cuenta: string; importe: number; otros?: number }

/**
 * `[PGP.262]` ¿La salida que se encontró la pueden reclamar otros pagos abiertos? Entonces **no prueba a éste**: prueba
 * que alguno de ellos se pagó, y cuál es no se sabe. Pura.
 */
export function salidaAmbigua(s: SalidaQueLoPago | null | undefined): boolean {
  return !!s && Number(s.otros ?? 0) > 0;
}

/**
 * `[PGP.262]` Lo que se le dice a la persona cuando la salida es ambigua: **no frena, avisa** — y nombra la salida para
 * que pueda decidir. `null` si no hay nada que avisar. Pura.
 */
export function avisoSalidaAmbigua(s: SalidaQueLoPago | null | undefined): string | null {
  if (!salidaAmbigua(s)) return null;
  const n = Number(s!.otros);
  const quienes = n === 1 ? 'otro pago pendiente también puede ser' : `otros ${n} pagos pendientes también pueden ser`;
  return `El banco tiene una salida del ${s!.fecha} por ${pesos(Number(s!.importe))} (${s!.cuenta}) que ${quienes}. `
    + 'Revisa cuál de ellos salió.';
}

export type AccionSobreElPago = 'cancelar' | 'marcar como fallido' | 'reprogramar';

/**
 * ¿Se niega la acción? El motivo, en las palabras que lee la persona; `null` si nada prueba que el dinero salió.
 * El banco gana sobre Kepler porque dice fecha y cuenta. Pura.
 * `[PGP.262]` **Una salida que más de un pago abierto puede reclamar no prueba a ninguno** y por lo tanto no frena: sólo
 * avisa (`avisoSalidaAmbigua`). Frenar a los dos deja varadas deudas reales —medido, 14 de 20 pagos bloqueados— y manda
 * a la persona a una puerta que no existe; el riesgo del pago doble lo sigue cuidando Kepler, acá abajo.
 */
export function motivoParaNoCambiar(accion: AccionSobreElPago, salida: SalidaQueLoPago | null | undefined,
  cierre: CierreKeplerPago | null | undefined): string | null {
  if (salida && !salidaAmbigua(salida)) {
    return `No se puede ${accion}: este pago ya salió del banco el ${salida.fecha} (${salida.cuenta}, ${pesos(Number(salida.importe))}, según ${salida.fuente}). `
      + 'Si es este pago, ya está pagado; si esa salida es de otro pago, pide a Sistemas que lo libere.';
  }
  if (cierre && cierreCompleto(cierre) && cierre.estado === 'pagado') {
    const doc = cierre.pagos.find((p) => esPagoConDinero(p.tipo));
    const cual = doc ? ` (${doc.doc_prefix}-${doc.folio}${doc.fecha ? ` del ${doc.fecha}` : ''})` : '';
    return `No se puede ${accion}: Tesorería ya pagó todas sus facturas en Kepler${cual}. El pago se liga solo a ese documento.`;
  }
  return null;
}

/** ¿El motivo de quien sigue aunque salió alcanza? Pura. */
export function motivoAunqueSalioValido(m: string | null | undefined): boolean {
  return (m ?? '').trim().length >= MIN_MOTIVO_AUNQUE_SALIO;
}
