import { createHash } from 'node:crypto';
import type { Knex } from 'knex';

/**
 * `[PDV.VAL]` R1b de la factura por QR (anexo `FASE_PDV_ANEXO_FACTURA_POR_QR_2026-12-18.md` §4b, firmado por Edgar el
 * 2026-12-18) — Lo que la página pública sabe de un ticket por el código de su QR.
 *
 * El código (22 caracteres de base64url, 128 bits al azar) lo genera la caja y nunca llega al servidor en claro: el
 * libro guarda su huella SHA-256 en `ticket_cerrado.payload.factura_token_sha256`. Aquí se calcula la huella del código
 * que trae la liga y se busca el ticket por ella.
 *
 * Reglas de la superficie pública que viven aquí:
 *  · S1: la forma se revisa antes de buscar; nada se busca por folio ni por un id consecutivo.
 *  · S2: «no existe», «aún no llega» y «forma inválida» dan la MISMA respuesta. La huella se calcula siempre, también
 *        para una forma inválida, para que el tiempo no los distinga por ese lado.
 *  · S4: sólo sale lo que trae el papel: sucursal, fecha y total. Nunca los artículos, la cajera ni el cliente.
 */

/** La forma de un código: 22 caracteres de base64url. */
export const esCodigoFactura = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{22}$/.test(t);

/** SHA-256 en hexadecimal: la misma huella que calcula la caja (`caja-libro/token-factura.ts`). */
export const huellaDeCodigo = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

/** S2: un solo mensaje para «no existe», «aún no llega» y «no es un código». */
export const MENSAJE_SIN_TICKET =
  'No encontramos ese ticket. Si lo acabas de pagar, intenta en unos minutos; si no, pide tu factura en la sucursal.';

export interface TicketDelCodigo {
  warehouse_code: string;
  /** La fecha del ticket en México (`YYYY-MM-DD`). */
  fecha: string;
  total_con_impuestos: number;
  practica: boolean;
}

/** El ticket cerrado cuya huella es ésta, o `null`. Con el tenant de la transacción (RLS) y el explícito. */
export async function ticketPorHuella(trx: Knex | Knex.Transaction, tenantId: string, huella: string): Promise<TicketDelCodigo | null> {
  const { rows } = await trx.raw(
    `/* pdv:factura-publica */
     SELECT e.warehouse_code,
            to_char((e.occurred_at AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS fecha,
            e.payload->>'total_con_impuestos' AS total,
            coalesce((e.payload->>'practica')::boolean, false) AS practica
       FROM commercial.pos_events e
      WHERE e.tenant_id = ? AND e.kind = 'ticket_cerrado' AND e.payload->>'factura_token_sha256' = ?
      LIMIT 2`,
    [tenantId, huella],
  );
  // Dos tickets con la misma huella no deberían existir (128 bits al azar): si pasara, no se adivina cuál es.
  if (rows.length !== 1) return null;
  const r = rows[0] as Record<string, unknown>;
  const total = Number(r['total']);
  if (!Number.isFinite(total)) return null;
  return { warehouse_code: String(r['warehouse_code']), fecha: String(r['fecha']), total_con_impuestos: Math.round(total * 100) / 100, practica: r['practica'] === true };
}
