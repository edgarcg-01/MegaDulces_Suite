import {
  planFacturaNoFiscal, type CapturaFactura, type CatalogoUD12, type ResultadoPlan, type TicketParaConvertir,
} from '@megadulces/platform-core';

import type { CapturaTicket, ClienteTicket, PlanTicket } from './ticket-kepler.armador';

/**
 * `[MCP.40.1.2]` + `[MCP.40.1.3]` — **La factura no fiscal (`UD1201`) del ticket que acaba de armar la Suite, y la
 * cuenta de ventas de su póliza.** Anexo TK §3.2 y D1/D11; ADR-132. Capa C1: puro.
 *
 * Es el MISMO plan que la conversión de CSU (`planFacturaNoFiscal`, `[CSU.38]`, mudado a platform-core para que lo
 * usen los dos dominios): clon del ticket con sus 30 columnas, renglones ligados, ticket a `F`, póliza y `kdc126`.
 * Lo que cambia aquí es de dónde salen los datos —del plan del ticket, no de un ticket leído— y la cuenta de ventas.
 *
 * Medido en la prueba en vivo del 2026-12-05 (ticket `0004012` → `UD1201-0003461`, póliza 4741): `115` C $21.64 ·
 * `205-002` A $1.38 · `401-004` A $20.26, renglones con `c24` = `c31` = cantidad y `c50` = costo estándar.
 * Es el mismo día del ticket: la factura no lleva apertura (`c80` vacía) y su `c27` sale vacía del clon, como en
 * Kepler (anexo TF §5 #12: vacía el mismo día en 4,517 de 4,580).
 */

/** Cuenta de ventas de la ruta vecinal en la 01 cuando el cliente no tiene factura previa: 762 de 788 (nov–dic 2026). */
export const CUENTA_VENTAS_RUTA_01 = '401-004';
const CUENTA = /^\d{3}(-\d{3})?$/;

/**
 * `[MCP.40.1.3]` D11: la cuenta de ventas es POR CLIENTE. Recibe las cuentas `401…` de las pólizas de las facturas
 * no fiscales previas del cliente en la sucursal (en cualquier orden). Medido: los 3 clientes que van a `401-001` van
 * siempre ahí, y ningún cliente mezcla dos cuentas; con esa regla salen las 788 facturas de la muestra.
 * ⛔ Si su historia trae dos cuentas distintas, no se adivina: no se escribe y se dice por qué.
 */
export function cuentaDeVentas(historia: readonly string[], porOmision: string = CUENTA_VENTAS_RUTA_01): { ok: true; cuenta: string } | { ok: false; motivo: string } {
  const distintas = [...new Set(historia.map((c) => String(c ?? '').trim()).filter(Boolean))];
  const invalidas = distintas.filter((c) => !CUENTA.test(c));
  if (invalidas.length) return { ok: false, motivo: `Cuenta de ventas ilegible en la historia del cliente: ${invalidas.join(', ')}` };
  if (distintas.length > 1) {
    return { ok: false, motivo: `Las facturas previas del cliente van a ${distintas.sort().join(' y ')}: no se sabe cuál usar (se decide en Contabilidad)` };
  }
  return { ok: true, cuenta: distintas[0] ?? porOmision };
}

export interface EntradaFactura {
  /** Sucursal de Kepler (`c14` de la póliza). */
  sucursal: string;
  /** El catálogo de la `U-D-12` leído de `kdmm` en el servidor (se rechaza si no es el medido). */
  catalogo: CatalogoUD12;
  /** La de `cuentaDeVentas`. */
  cuentaVentas: string;
  /** Folio reservado en `KFUD1201.<suc>`, quién captura, fecha y hora. */
  captura: CapturaFactura;
}

/** Arma la factura no fiscal del ticket. El ticket nace `N` con saldo = total y el pendiente = la cantidad de cada renglón. */
export function facturaDelTicket(ticket: PlanTicket, cliente: ClienteTicket, capTicket: CapturaTicket, e: EntradaFactura): ResultadoPlan {
  const t: TicketParaConvertir = {
    sucursal: e.sucursal,
    caja: capTicket.caja,
    folio: capTicket.folio,
    fecha: capTicket.fecha,
    estado: 'N',
    total: ticket.totales.total,
    iva: ticket.totales.iva,
    ieps: ticket.totales.ieps,
    saldo: ticket.totales.total,
    cliente: cliente.nombre,
    // [CSU.46] El descuento que lleva el ticket (`c19`): la factura lo copia, como en las conversiones de Kepler.
    descuento: cliente.c19,
    renglones: ticket.renglones.map((r) => ({
      renglon: r.renglon,
      sku: String(r.columnas.c8),
      cantidad: Number(r.columnas.c9),
      pendiente: Number(r.columnas.c24),
      costo: Number(r.columnas.c63),
    })),
  };
  // El ticket ya trae el estado con su código postal en `c35` («MICHOACAN 59340»): va entero, sin partir.
  // [CSU.46] El nombre del maestro: Kepler lo relee al convertir; el ticket se armó con el mismo, así que no cambia.
  const direccion = { calle: cliente.c33, ciudad: cliente.c34, estado: cliente.c35, cp: '', nombre: cliente.nombre };
  const r = planFacturaNoFiscal(t, e.catalogo, direccion, e.captura, { cuentaVentas: e.cuentaVentas });
  if (!r.ok) return r;
  // `[MCP.40.2]` La factura se clona del ticket y heredaría su marca (`c24` = el folio `PD-`); la de Kepler la trae vacía
  // (medido en el ensayo local contra `UD1201-0003461`). La marca vive en el ticket, y la factura apunta al ticket (`c36`–`c39`).
  return { ok: true, plan: { ...r.plan, cabecera: { ...r.plan.cabecera, c24: '' } } };
}
