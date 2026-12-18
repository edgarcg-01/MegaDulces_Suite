/**
 * `[PQ.198]` DT38 — **Un traspaso que se reintenta no sale si alguien ya lo pidió.**
 *
 * El reintento existe porque 148 de 159 traspasos detenidos (medido el 2026-12-17) toparon el día. Mientras
 * esperaban, 139 de sus 1,123 renglones ya se habían tecleado a mano en Kepler y 33 habían salido en otro
 * pedido de la Suite: reintentar a ciegas los habría pedido dos veces.
 *
 * El freno se lee en el Kepler VIVO de quien surte —el mismo servidor donde se va a escribir, sin el retraso
 * de la réplica—: un pedido de sucursal (`U-D-40`) vivo, al mismo destino (`c10` = su `TI###`), capturado
 * desde que se aprobó (`c68` fecha + `c69` hora, de México) y con alguno de estos productos (`kdm2.c8`). El
 * propio folio de la Suite (`c24`) no cuenta: ése lo busca antes `yaEscrito`.
 *
 * ⚠️ Una hora vacía el mismo día cuenta como «después»: ante la duda, se frena. Un falso freno cuesta un clic
 * en «Mandar de todos modos»; un falso paso, un pedido doble.
 *
 * Aplica desde el segundo intento: en el primero, recién aprobado, no hay nada capturado después.
 */

/** Inicio fijo del motivo: con él la ficha ofrece «Mandar de todos modos» en un traspaso. Vive en `contracts`
 *  porque la pantalla lo lee. */
import { MOTIVO_PEDIDO_REPETIDO } from '@megadulces/contracts';
export { MOTIVO_PEDIDO_REPETIDO };

/**
 * `$1` servidor (quien surte) · `$2` `TI###` del destino · `$3` fecha de la aprobación (`YYYY-MM-DD`, México)
 * · `$4` hora (`HH:MM`) · `$5` folio de la Suite · `$6` productos.
 */
export const PEDIDO_REPETIDO_SQL = `
  SELECT btrim(h.c6) AS folio, to_char(h.c68::date, 'DD-MM') AS dia, btrim(coalesce(h.c69, '')) AS hora,
         array_agg(DISTINCT btrim(l.c8) ORDER BY btrim(l.c8)) AS skus
    FROM md.kdm1 h
    JOIN md.kdm2 l ON l.c1 = h.c1 AND l.c2 = h.c2 AND l.c3 = h.c3 AND l.c4 = h.c4 AND l.c5 = h.c5 AND l.c6 = h.c6
   WHERE h.c1 = $1 AND h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.c4::text) = '40'
     AND btrim(h.c10) = $2 AND btrim(coalesce(h.c43, '')) <> 'C'
     AND (h.c68::date > $3::date
          OR (h.c68::date = $3::date AND (btrim(coalesce(h.c69, '')) = '' OR btrim(h.c69) >= $4)))
     AND split_part(btrim(coalesce(h.c24, '')), ' ', 1) <> $5
     AND btrim(l.c8) = ANY($6::text[])
   GROUP BY h.c6, h.c68, h.c69
   ORDER BY h.c68, h.c69, h.c6
   LIMIT 5`;

/** El momento de la aprobación como lo guarda Kepler: fecha y hora de México. */
export function momentoMx(iso: string): { fecha: string; hora: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const hora = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return { fecha, hora };
}

export interface PedidoRepetido {
  folio: string;
  dia: string;
  hora: string;
  skus: string[];
}

/** El motivo que lee Compras o la sucursal. Nombra el pedido que frenó y qué productos repite. */
export function motivoPedidoRepetido(p: PedidoRepetido, surte: string, total: number): string {
  const lista = p.skus.slice(0, 5).join(', ') + (p.skus.length > 5 ? ', …' : '');
  const cuando = `${p.dia}${p.hora ? ` ${p.hora}` : ''}`;
  return `${MOTIVO_PEDIDO_REPETIDO}: después de aprobarse, ${surte} tiene el pedido ${p.folio} (${cuando}) para esta sucursal `
    + `con ${p.skus.length} de sus ${total} producto(s) (${lista}). No se manda para no pedirlo dos veces; `
    + 'si de verdad falta, «Mandar de todos modos».';
}
