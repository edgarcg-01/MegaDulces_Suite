import { ConflictException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PresaleSuspectedTicket } from '@megadulces/contracts';
import { branchKeySql } from '@megadulces/platform-core';

/**
 * `[MCP.72.1]` El candado: un pedido que ya tiene su ticket en Kepler no se cancela ni se reabre (anexo DV §4).
 *
 * Cancelarlo aquí dejaba la venta viva en Kepler y el pedido muerto en la Suite. Se mira la liga en CUALQUIER estado del
 * pedido: si sólo se mirara en `confirmed`, bastaba reabrirlo (pasa a borrador) para poder cancelarlo.
 */
export const SQL_TICKET_LIGADO = `SELECT d.folio_digital FROM commercial.order_kepler_documents d
  WHERE d.order_id = ? AND d.unlinked_at IS NULL LIMIT 1`;

const VERBO = { cancelar: 'no se cancela', corregir: 'no se corrige', mover: 'no se cambia de día' } as const;

export function mensajeYaCobrado(folio: string, accion: keyof typeof VERBO): string {
  // Mover el día no regresa nada: no se manda a devolución, sólo se frena.
  const salida = accion === 'mover' ? '' : ', va por devolución';
  return `Este pedido ya se cobró en Kepler (ticket ${folio}): ${VERBO[accion]}${salida}. Si ese ticket no es de este pedido, pide que corrijan la liga en Almacén › Pedidos.`;
}

export async function ticketLigado(trx: Knex.Transaction, orderId: string): Promise<string | null> {
  const { rows } = await trx.raw(SQL_TICKET_LIGADO, [orderId]);
  return (rows[0]?.folio_digital as string) ?? null;
}

export async function frenarSiYaSeCobro(trx: Knex.Transaction, orderId: string, accion: keyof typeof VERBO): Promise<void> {
  const folio = await ticketLigado(trx, orderId);
  if (folio) throw new ConflictException(mensajeYaCobrado(folio, accion));
}

/**
 * DV1: lo que se cobra a mano casi siempre se liga hasta la entrega, así que la liga sola no alcanza. Tickets del mismo cliente,
 * en la sucursal del pedido, desde que se levantó, con al menos un producto en común y sin ligar a otro pedido vivo.
 *
 * ⚠️ Las vistas del ODS no tienen RLS: el `tenant_id` va explícito.
 */
export const SQL_TICKETS_POSIBLES = `
  WITH p AS (
    SELECT o.id, o.tenant_id, (o.created_at AT TIME ZONE 'America/Mexico_City')::date AS desde,
           CASE WHEN w.kepler_code ~ '^[0-9]{2}$' THEN w.kepler_code ELSE ${branchKeySql('w')} END AS sucursal,
           c.id AS customer_id, c.erp_customer_code, c.erp_source_branch
      FROM commercial.orders o
      JOIN commercial.warehouses w ON w.id = o.warehouse_id AND w.tenant_id = o.tenant_id
      JOIN commercial.customers c ON c.id = o.customer_id AND c.tenant_id = o.tenant_id
     WHERE o.id = ? AND o.requested_delivery_date IS NOT NULL AND o.delivery_type = 'route'
  ), k AS (
    SELECT p.*, ltrim(btrim(coalesce(
             (SELECT x.erp_customer_code FROM commercial.customer_branch_keys x
               WHERE x.tenant_id = p.tenant_id AND x.customer_id = p.customer_id AND x.branch = p.sucursal AND x.deleted_at IS NULL LIMIT 1),
             CASE WHEN p.erp_source_branch = p.sucursal THEN p.erp_customer_code END)), '0') AS clave
      FROM p
  )
  SELECT t.folio_digital, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.total::float8 AS total
    FROM k JOIN analytics.erp_sale_tickets t
      ON t.tenant_id = k.tenant_id AND t.sucursal = k.sucursal AND ltrim(btrim(t.cliente_code), '0') = k.clave AND t.fecha >= k.desde
   WHERE k.clave <> ''
     AND NOT EXISTS (SELECT 1 FROM commercial.order_kepler_documents d
                       JOIN commercial.orders o2 ON o2.id = d.order_id AND o2.tenant_id = d.tenant_id
                      WHERE d.tenant_id = t.tenant_id AND d.folio_digital = t.folio_digital AND d.unlinked_at IS NULL AND o2.status <> 'cancelled')
     AND EXISTS (SELECT 1 FROM analytics.erp_sale_ticket_lines l
                   JOIN commercial.order_lines ol ON ol.product_id = l.product_id AND ol.tenant_id = k.tenant_id AND ol.order_id = k.id
                  WHERE l.tenant_id = t.tenant_id AND l.sucursal = t.sucursal AND l.doc_prefix = t.doc_prefix AND l.folio = t.folio)
   ORDER BY t.fecha DESC, t.folio DESC LIMIT 5`;

export const CODIGO_TICKET_POSIBLE = 'ticket_posible';

export class TicketPosible extends ConflictException {
  constructor(readonly tickets: PresaleSuspectedTicket[]) {
    const uno = tickets.length === 1;
    super({
      statusCode: 409,
      code: CODIGO_TICKET_POSIBLE,
      message: `${uno ? 'Hay un ticket' : `Hay ${tickets.length} tickets`} de este cliente en Kepler que ${uno ? 'podría' : 'podrían'} ser el cobro de este pedido: ${tickets.map((t) => t.folio_digital).join(', ')}. Revísalo antes de cancelar.`,
      tickets,
    });
  }
}

/**
 * Es un aviso, no el candado: si Kepler no se puede leer, no frena (va en un savepoint para no romper la transacción) y lo deja
 * en el registro.
 */
export async function avisarSiHayTicketPosible(trx: Knex.Transaction, orderId: string, alFallar: (m: string) => void): Promise<void> {
  let tickets: PresaleSuspectedTicket[];
  try {
    tickets = await trx.transaction(async (sp) => (await sp.raw(SQL_TICKETS_POSIBLES, [orderId])).rows as PresaleSuspectedTicket[]);
  } catch (e) {
    alFallar((e as Error).message);
    return;
  }
  if (tickets.length) throw new TicketPosible(tickets);
}
