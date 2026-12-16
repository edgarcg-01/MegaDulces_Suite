// `[PDV.CLI]` El ticket que imprime la caja de PRÁCTICA al terminar de cobrar, con el cliente.
//
// Reusa el rollo de 80 mm de `comercial/ticket-venta.ts` (el de las reimpresiones de Kepler) en vez de
// inventar otro: un solo formato de ticket en toda la Suite (ley 9). Esta función sólo traduce lo que
// la caja ya tiene en pantalla a la forma de ese ticket.
//
// ⭐ Los totales salen de `totalesCaja`, la misma función que pinta la pantalla: el papel y la pantalla
// no pueden decir dos IVA distintos. Las partidas redondean su impuesto renglón por renglón, así que su
// suma puede diferir del total por un centavo; el total manda, como en la pantalla.
//
// ⚠️ No es un comprobante: dice «TICKET DE PRÁCTICA» arriba y al pie. Le faltan los datos que la ley
// pide al ticket de venta (RFC y régimen del emisor, domicilio de la sucursal: plan PDV §12 R1) y el
// folio es el de práctica, no uno consecutivo de Kepler.

import type { TicketVenta, TicketVentaLinea, DesgloseMonto } from '../../comercial/ticket-venta';
import { precioRenglon, r2, totalesCaja, type LineaCaja } from '../caja-motor';
import type { ClienteTicket } from './clientes-caja';

export const MARCA_PRACTICA = 'TICKET DE PRÁCTICA';
export const PIE_PRACTICA = 'Práctica: no es comprobante ni venta registrada en Kepler.';

export interface DatosTicketCaja {
  folio: string;
  /** `YYYY-MM-DD` en hora de México. */
  fecha: string;
  sucursal: string | null;
  sucursalNombre: string | null;
  cajero: string | null;
  cliente: ClienteTicket | null;
  lineas: LineaCaja[];
  /** `recibido`: lo que entregó el cliente (en efectivo puede pasar del total; la diferencia es el cambio). */
  pagos: { forma: string; recibido: number; referencia: string | null; cambio: number }[];
}

/** Parte de impuesto de un importe con impuestos incluidos: importe × tasa ÷ (100 + tasa). */
const parte = (importe: number, pct: number) => (pct ? r2((importe * pct) / (100 + pct)) : 0);

function lineaDeCaja(l: LineaCaja, n: number): TicketVentaLinea {
  const p = precioRenglon(l);
  const importe = r2(l.cantidad * p.precio);
  const listaPartida = r2(l.cantidad * p.lista);
  const descLinea = r2(l.cantidad * (p.lista - p.precio));
  const iva = parte(importe, l.ivaPct);
  const ieps = parte(importe, l.iepsPct);
  const ivaU = parte(p.precio, l.ivaPct);
  const iepsU = parte(p.precio, l.iepsPct);
  // El rollo imprime UN impuesto por renglón (en Kepler nunca vienen juntos). Si un producto de la caja
  // trajera los dos, el renglón «s/imp + IVA» no sumaría: se omite y el total sigue diciendo los dos.
  const ambos = iva > 0 && ieps > 0;
  const unitario: DesgloseMonto = {
    lista: p.lista, descuento: r2(p.lista - p.precio), con_descuento: p.precio,
    sin_impuestos: ambos ? null : r2(p.precio - ivaU - iepsU), iva: ivaU, ieps: iepsU, neto: p.precio,
  };
  const partida: DesgloseMonto = {
    lista: listaPartida, descuento: descLinea, con_descuento: importe,
    sin_impuestos: ambos ? null : r2(importe - iva - ieps), iva, ieps, neto: importe,
  };
  return {
    linea: n, sku: l.codigo || null, descripcion: l.nombre || null, unidad: l.unidad || null,
    cantidad: l.cantidad, precio_lista: p.lista, lista_conocida: true, precio_pagado: p.precio,
    descuento_unitario: unitario.descuento, descuento_linea: descLinea, importe, equivalencia: null,
    iva, ieps, impuesto_tipo: iva > 0 ? 'iva' : ieps > 0 ? 'ieps' : null,
    iva_tasa: l.ivaPct / 100, ieps_tasa: l.iepsPct / 100,
    precio_neto: r2(p.lista - parte(p.lista, l.ivaPct) - parte(p.lista, l.iepsPct)),
    precio_neto_desc: unitario.sin_impuestos,
    desglose: { unitario, partida, descuento_cliente: 0 },
  };
}

export function ticketDeCaja(d: DatosTicketCaja): TicketVenta {
  const vivas = d.lineas.filter((l) => !l.quitado);
  const lineas = vivas.map((l, i) => lineaDeCaja(l, i + 1));
  const t = totalesCaja(d.lineas);
  const lista = r2(t.total + t.ahorro);
  const sinImp = r2(t.total - t.iva - t.ieps);
  return {
    id: d.folio, origen: 'caja', origen_label: 'Caja de práctica', doc_label: 'Caja de práctica',
    sucursal: d.sucursal, sucursal_nombre: d.sucursalNombre, caja: null, folio: d.folio,
    fecha: d.fecha, hora: null, hora_motivo: null,
    cliente_nombre: d.cliente ? (d.cliente.clave ? `${d.cliente.nombre} (${d.cliente.clave})` : d.cliente.nombre) : 'Público en general',
    cliente_rfc: d.cliente?.rfc || null,
    atendio: d.cajero, atendio_rol: null, impuestos_incluidos: true, emisor_nombre: null,
    marca: MARCA_PRACTICA, pie: PIE_PRACTICA,
    pagos: d.pagos.map((p) => ({ forma: p.forma, importe: p.recibido, referencia: p.referencia, cambio: p.cambio })),
    lineas,
    cascada: {
      importe_lista: lista, descuento_precio: t.ahorro, subtotal: t.total,
      descuento_documento: 0, descuento_documento_pct_erp: null,
      iva: t.iva, ieps: t.ieps, total: t.total,
      descuento_total: t.ahorro, descuento_total_pct: lista > 0 ? Math.round((t.ahorro / lista) * 1000) / 10 : 0,
      lineas_con_lista: lineas.length, lineas_sin_lista: 0, impuesto_desglosado: true,
      iva_lineas: r2(lineas.reduce((a, l) => a + l.iva, 0)), ieps_lineas: r2(lineas.reduce((a, l) => a + l.ieps, 0)),
      importe_neto: sinImp,
      desglose_total: { lista, descuento: t.ahorro, con_descuento: t.total, sin_impuestos: sinImp, iva: t.iva, ieps: t.ieps, neto: t.total },
    },
    cuadra: true, aviso: null,
  };
}
