import { MOTIVOS_PEDIR_QUITAR, etiquetaDeMotivo, type OrderLineRemovalRequest } from '@megadulces/contracts';
import type { Knex } from 'knex';

/**
 * `[MCP.56]` La petición del vendedor de quitar un renglón, leída igual para el surtidor y para la caja.
 * Pide `commercial.order_lines as l` e `identity.users as ru` (ligado por `l.removal_requested_by`).
 */
export interface FilaPeticionQuitar {
  removal_requested_at?: Date | string | null;
  removal_reason?: string | null;
  removal_reason_note?: string | null;
  removal_by_name?: string | null;
}

export const columnasPeticionQuitar = (trx: Knex.Transaction): Array<string | Knex.Raw> => [
  'l.removal_requested_at', 'l.removal_reason', 'l.removal_reason_note',
  trx.raw(`coalesce(nullif(btrim(ru.nombre), ''), ru.username) AS removal_by_name`),
];

export function peticionQuitarDe(l: FilaPeticionQuitar): OrderLineRemovalRequest | null {
  if (!l.removal_requested_at || !l.removal_reason) return null;
  return {
    at: l.removal_requested_at instanceof Date ? l.removal_requested_at.toISOString() : String(l.removal_requested_at),
    by_name: l.removal_by_name ?? null,
    reason: l.removal_reason,
    reason_label: etiquetaDeMotivo(MOTIVOS_PEDIR_QUITAR, l.removal_reason) ?? l.removal_reason,
    reason_note: l.removal_reason_note ?? null,
  };
}
