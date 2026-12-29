import { warehouseName, type PresaleKeplerTicketPreview, type PresaleKeplerTicketResponse } from '@megadulces/contracts';
import type { OpcionesTicket, TicketVenta, TicketVentaLinea } from '../../comercial/ticket-venta';

const centavos = (n: number): number => Math.round((Number(n) || 0) * 100);

/**
 * Cómo sale el papel del cobro: el ticket de MOSTRADOR de la caja (`[PDV.TKT]` DT2) — la fecha y el folio en un renglón y cada
 * partida en dos, sin código, y bajo el folio la caja con quién atendió. Es la misma función de la Suite; sólo cambia el modo. La reimpresión desde Kepler
 * (`TicketDelPedidoComponent`) sigue con el ticket de siempre (DT2: «la reimpresión de Kepler no cambia»).
 */
export const PAPEL_DEL_COBRO: Pick<OpcionesTicket, 'mostrador' | 'cajaArriba'> = { mostrador: true, cajaArriba: true };

/**
 * `[MCP.52]` R2 · D-52.4 — El ticket de venta en papel, armado con **lo que se acaba de cobrar** (la vista previa que la
 * cajera confirmó + el folio que devolvió Kepler). No se lee de la réplica: tarda en traer el ticket recién escrito, y en
 * ese rato «Reimprimir» contesta 404 con el cliente enfrente.
 *
 * ⛔ `null` = no se imprime: el total que escribió Kepler no es el de la pantalla (o los renglones no lo suman), o no se
 * escribió ahora. Un papel con otro total es peor que ninguno.
 *
 * Lo que no se sabe no se inventa: sin precio de lista no hay «ahorraste», y sin desglose de IVA/IEPS el papel dice que los
 * precios ya los incluyen. La reimpresión (`TicketDelPedidoComponent`) sí los trae.
 */
export function ticketDeLoCobrado(
  p: PresaleKeplerTicketPreview, r: PresaleKeplerTicketResponse, cliente: string, hoy: string, medio: string | null = null,
): TicketVenta | null {
  if (r.status !== 'escrito') return null;
  const total = centavos(r.total_with_taxes);
  if (!p.lines.length || total !== centavos(p.total_with_taxes)) return null;
  if (total !== p.lines.reduce((s, l) => s + centavos(l.amount_with_taxes), 0)) return null;

  const lineas = p.lines.map((l, i): TicketVentaLinea => {
    // Sin factor no se convierte ni se le pone una unidad que no se conoce (igual que `cantidadDe`).
    const factor = Number(l.unit_factor);
    const enPresentacion = !!l.unit && factor > 0;
    const cantidad = enPresentacion ? l.quantity / factor : l.quantity;
    const importe = centavos(l.amount_with_taxes) / 100;
    const unitario = cantidad > 0 ? centavos(importe / cantidad) / 100 : importe;
    const monto = (n: number) => ({ lista: null, descuento: 0, con_descuento: n, sin_impuestos: null, iva: null, ieps: null, neto: n });
    return {
      linea: i + 1, sku: l.sku || null, descripcion: l.description, unidad: enPresentacion ? l.unit : null, cantidad,
      precio_lista: 0, lista_conocida: false, precio_pagado: unitario, descuento_unitario: 0, descuento_linea: 0, importe,
      equivalencia: null, iva: 0, ieps: 0, impuesto_tipo: null, iva_tasa: 0, precio_neto: null, precio_neto_desc: null, ieps_tasa: 0,
      desglose: { unitario: monto(unitario), partida: monto(importe), descuento_cliente: 0 },
    };
  });
  const t = total / 100;
  // [MCP.88] Los impuestos que quedaron en Kepler. Un servidor anterior no los manda: null, no cero.
  const conImpuestos = r.vat_total != null && r.excise_total != null;
  return {
    id: r.folio_digital, origen: 'suite', origen_label: 'Ticket de venta', doc_label: null,
    sucursal: p.branch, sucursal_nombre: p.branch ? warehouseName(p.branch) : null, caja: p.register, folio: r.folio_digital,
    fecha: hoy, hora: null, hora_motivo: null, cliente_nombre: cliente.trim() || null, cliente_rfc: null,
    atendio: null, atendio_rol: null, impuestos_incluidos: true, marca: 'TICKET DE VENTA',
    pie: `Pedido ${p.order_code}. Los precios ya incluyen impuestos.`,
    ...(medio ? { pagos: [{ forma: medio, importe: t, referencia: null, cambio: 0 }] } : {}),
    lineas,
    cascada: {
      importe_lista: 0, descuento_precio: 0, subtotal: t, descuento_documento: 0, descuento_documento_pct_erp: null,
      iva: conImpuestos ? r.vat_total ?? null : null, ieps: conImpuestos ? r.excise_total ?? null : null, total: t, descuento_total: 0, descuento_total_pct: 0, lineas_con_lista: 0, lineas_sin_lista: lineas.length,
      impuesto_desglosado: false, iva_lineas: 0, ieps_lineas: 0, importe_neto: null,
      desglose_total: { lista: null, descuento: 0, con_descuento: t, sin_impuestos: null, iva: null, ieps: null, neto: t },
    },
    cuadra: true, aviso: null,
  };
}
