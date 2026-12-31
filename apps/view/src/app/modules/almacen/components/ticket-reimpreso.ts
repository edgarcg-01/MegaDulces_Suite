import { warehouseName, type PresaleTicketReprint } from '@megadulces/contracts';
import type { TicketVenta } from '../../comercial/ticket-venta';
import { fechaHora, imprimirTicketDelCobro } from './ticket-cobro-b';

const MEDIO: Record<string, string> = {
  cash: 'Efectivo', credit_card: 'Tarjeta de crédito', debit_card: 'Tarjeta de débito', transfer: 'Transferencia',
};

const diaCorto = (iso: string | null): string => {
  const [a, m, d] = (iso ?? '').split('-');
  return a && m && d ? `${d}/${m}/${a.slice(2)}` : 'Sin fecha';
};

/**
 * `[MCP.94]` El ticket del cobro de ruta, vuelto a sacar: el mismo papel de `ticket-cobro-b`, con lo que quedó escrito en
 * Kepler y marcado como REIMPRESIÓN con su fecha. Aquí no se calcula ningún importe.
 *
 * `vendido` es cuándo se cobró: con hora si lo cobró la Suite; si no, sólo el día, porque Kepler no guarda la hora.
 */
export function ticketReimpreso(r: PresaleTicketReprint<TicketVenta>, ahora: Date = new Date()): { ticket: TicketVenta; vendido: string } {
  const { row, document: doc } = r;
  // A un cliente sin alta Kepler le pone CONTADO: el papel del cobro lleva el nombre del pedido, y éste también.
  const deKepler = doc.cliente_nombre?.trim() || '';
  const cliente = deKepler && deKepler.toUpperCase() !== 'CONTADO' ? deKepler : row.customer_name;
  const forma = row.payment_method ? MEDIO[row.payment_method] : null;
  return {
    vendido: row.charged_at ? fechaHora(new Date(row.charged_at)) : diaCorto(doc.fecha),
    ticket: {
      ...doc,
      folio: doc.id,
      sucursal_nombre: warehouseName(row.branch),
      cliente_nombre: cliente,
      // El papel del cobro no dice quién atendió, y en la ruta Kepler guarda ahí la clave del vendedor, no a la cajera.
      atendio: null, atendio_rol: null,
      marca: `REIMPRESIÓN ${fechaHora(ahora)}`,
      pie: `Pedido ${row.order_code}. Los precios ya incluyen impuestos.`,
      ...(forma ? { pagos: [{ forma, importe: doc.cascada.total, referencia: null, cambio: 0 }] } : {}),
      // «2 PAQ» cuando se vendió en otra presentación que la de la cuenta: es como lo dijo el primer papel.
      lineas: doc.lineas.map((l) => (l.equivalencia ? { ...l, descripcion: `${l.descripcion ?? 'PRODUCTO'} (${l.equivalencia})` } : l)),
    },
  };
}

/** Manda la reimpresión al rollo. `false` = el navegador no dejó imprimir. */
export function imprimirReimpresion(r: PresaleTicketReprint<TicketVenta>): boolean {
  const { ticket, vendido } = ticketReimpreso(r);
  return imprimirTicketDelCobro(ticket, null, vendido);
}
