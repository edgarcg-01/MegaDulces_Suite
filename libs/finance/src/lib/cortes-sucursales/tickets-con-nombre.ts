import type { ClienteDelTicketDto } from '@megadulces/contracts';

import {
  DIAS_DE_GRACIA, indexarFacturas, ticketSinFactura,
  type ClaseTicket, type FacturasDeLosTickets, type ReferenciaCruda, type TicketSinFactura, type TicketSinFacturaCrudo,
} from './tickets-sin-factura';

/**
 * `[CSU.46]` **Los tickets de un cliente con nombre que ninguna factura cubrió, con su cliente.** Anexo TF
 * (`FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §8f, ficha firmada por Edgar el 2026-12-11), rebanada 1, capa C0.
 *
 * La global (`U-D-6`) sólo toma el cliente CONTADO: el ticket de un cliente con nombre que nadie factura a mano se queda
 * sin factura y sin póliza. Se lee con la MISMA consulta de la pestaña (`sqlTicketsSinFactura('con_nombre')`, sólo el
 * filtro de cliente cambia) y se clasifica con el MISMO clasificador (`ticketSinFactura`): la clase convertible se aplica
 * igual. Lo único que se agrega es el cliente, porque la factura se hace a su nombre (D1: todos los clientes, también con
 * RFC real; la `UD1201` es un resguardo que se da de baja si el cliente pide su CFDI).
 *
 * ── La cuenta de ventas (D4) ─────────────────────────────────────────────────────────────────────────────────────
 * Sale del catálogo de grupos de clientes de Kepler, `kduj` (`c1` grupo → `c3` cuenta), con el grupo del cliente
 * (`kdud.c13`): 5,592 de 5,596 `UD1201` con nombre hechas a mano desde el 1-oct (las 4 restantes son facturas sueltas a
 * `401-001` de clientes que en todo lo demás van a `401-004`). Sin grupo, la del catálogo de la `UD1201` (52 de 52). Es
 * un dato de Kepler con dueño (ley 5), no un número escrito aquí. ⚠️ MCP.40 decide la misma cuenta con otra regla (la
 * historia de pólizas del cliente, `cuentaDeVentas`): dos reglas para un acto van contra la ley 9, y si MCP.40 se muda a
 * ésta lo decide Edgar (D4 del anexo).
 *
 * ── Qué aparta el cliente ────────────────────────────────────────────────────────────────────────────────────────
 * Como `sin_costo` (CSU.35c), el cliente sólo aparta lo que de otro modo se convertiría; un ticket ya facturado, que no
 * cuadra o con su corte abierto se queda en su clase, porque su remedio es otro.
 *  · `sin_cliente`  el ticket no trae cliente, o el cliente no está (o está dos veces) en el catálogo de clientes de la
 *                   sucursal (`kdud`): no hay a nombre de quién facturar. Medido el 2026-12-10: 1 de 317.
 *  · `sin_cuenta`   el grupo del cliente no está en `kduj`, está dos veces o no trae una cuenta: no se sabe a qué cuenta
 *                   de ventas va la póliza.
 * Se dice aquí, antes de confirmar, y no como «se puede convertir» que el escritor rechaza después.
 *
 * ⛔ Sólo lee. Desde C3 (2026-12-11) el servicio de la pestaña lee CONTADO y estos, juntos; el escritor los acepta desde
 * C2, con su interruptor propio por sucursal (D3).
 */

/** Las clases de un ticket con nombre: las de la pestaña, más las dos del cliente. */
export type ClaseTicketConNombre = ClaseTicket | 'sin_cliente' | 'sin_cuenta';

/** Una ficha del catálogo de clientes como la trae la consulta (`kdud` + las cuentas de su grupo en `kduj`). */
export interface ClienteKeplerCrudo {
  clave?: string | null; nombre?: string | null; rfc?: string | null; grupo?: string | null;
  cuentas?: (string | null)[] | null;
}

/** Un ticket crudo de `SQL_TICKETS_CON_NOMBRE_SIN_FACTURA`. */
export interface TicketConNombreCrudo extends TicketSinFacturaCrudo {
  /** `kdm1.c10`. */
  cliente?: string | null;
  /** `kdm1.c32`: el nombre que lleva el ticket, el que copia la póliza (`kdc2AAMM.c6`). */
  nombre?: string | null;
  /** Sus fichas en `kdud` de la sucursal: 0, 1 o 2 (la consulta corta en 2). Puede llegar como texto json. */
  clientes?: ClienteKeplerCrudo[] | string | null;
}

export interface ClienteDelTicket {
  /** `kdm1.c10`. */
  clave: string;
  /** `kdm1.c32`. */
  nombre_ticket: string;
  /** `kdud.c3`, `c10` y `c13`; `null` si el cliente no se encontró (o el dato viene vacío). */
  nombre: string | null; rfc: string | null; grupo: string | null;
  /** `kduj.c3` del grupo. `null` = la cuenta del catálogo de la `UD1201` (cliente sin grupo) o no se pudo saber (`falta`). */
  cuenta_ventas: string | null;
  /** Qué impide facturarle, si algo: `cliente` → `sin_cliente`, `cuenta` → `sin_cuenta`. */
  falta: 'cliente' | 'cuenta' | null;
  /** El porqué, para quien convierte. `null` si nada lo impide. */
  motivo: string | null;
  /**
   * `[CSU.46]` C3 — El mismo porqué para la pestaña, en llano: sin nombres de tablas y con lo que hay que corregir en Kepler
   * (qué cliente, qué grupo). `null` si nada lo impide.
   */
  causa: string | null;
}

export interface TicketConNombre extends Omit<TicketSinFactura, 'clase'> {
  clase: ClaseTicketConNombre;
  cliente: ClienteDelTicket;
}

/** La cuenta como la acepta el plan de la factura (`planFacturaNoFiscal`, opción `cuentaVentas`): `401` o `401-004`. */
const CUENTA = /^\d{3}(-\d{3})?$/;

const texto = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const oNulo = (v: unknown): string | null => texto(v) || null;

function fichas(v: TicketConNombreCrudo['clientes']): ClienteKeplerCrudo[] {
  if (typeof v === 'string') return v.trim() ? (JSON.parse(v) as ClienteKeplerCrudo[] | null) ?? [] : [];
  return v ?? [];
}

/** El cliente del ticket y si se le puede facturar: existe una vez en `kdud` y su grupo dice una cuenta de ventas. */
export function clienteDelTicket(x: Pick<TicketConNombreCrudo, 'cliente' | 'nombre' | 'clientes'>): ClienteDelTicket {
  const clave = texto(x.cliente);
  const base: ClienteDelTicket = {
    clave, nombre_ticket: texto(x.nombre), nombre: null, rfc: null, grupo: null, cuenta_ventas: null, falta: null, motivo: null,
    causa: null,
  };
  const sinCliente = (motivo: string, causa: string): ClienteDelTicket => ({ ...base, falta: 'cliente', motivo, causa });
  if (!clave) return sinCliente('El ticket no trae cliente (kdm1.c10): no hay a nombre de quién facturar', 'El ticket no dice a qué cliente se vendió.');
  const lista = fichas(x.clientes);
  if (lista.length === 0) {
    return sinCliente(`El cliente ${clave} no está en el catálogo de clientes de la sucursal (kdud): no hay a nombre de quién facturar`,
      `El cliente ${clave} no tiene ficha en el catálogo de clientes de la sucursal en Kepler.`);
  }
  if (lista.length > 1) {
    return sinCliente(`El cliente ${clave} está dos veces en el catálogo de clientes de la sucursal (kdud)`,
      `El cliente ${clave} tiene dos fichas en el catálogo de clientes de la sucursal en Kepler.`);
  }
  const d = lista[0];
  const grupo = texto(d.grupo);
  const ficha: ClienteDelTicket = { ...base, nombre: oNulo(d.nombre), rfc: oNulo(d.rfc), grupo: grupo || null };
  // Sin grupo: la cuenta del catálogo de la UD1201 (52 de 52 medidos), que el plan pone cuando no recibe otra.
  if (!grupo) return ficha;
  const sinCuenta = (motivo: string, causa: string): ClienteDelTicket => ({ ...ficha, falta: 'cuenta', motivo, causa });
  const cuentas = (d.cuentas ?? []).map(texto);
  if (cuentas.length === 0) {
    return sinCuenta(`El grupo ${grupo} del cliente no está en el catálogo de grupos de la sucursal (kduj): no se sabe a qué cuenta de ventas va`,
      `El grupo ${grupo} de su cliente no está en el catálogo de grupos de la sucursal en Kepler: no se sabe a qué cuenta va la venta.`);
  }
  if (cuentas.length > 1) {
    return sinCuenta(`El grupo ${grupo} está más de una vez en el catálogo de grupos de la sucursal (kduj)`,
      `El grupo ${grupo} de su cliente está dos veces en el catálogo de grupos de la sucursal en Kepler.`);
  }
  if (!CUENTA.test(cuentas[0])) {
    return sinCuenta(`El grupo ${grupo} no trae una cuenta de ventas válida en el catálogo de grupos (kduj): «${cuentas[0]}»`,
      `El grupo ${grupo} de su cliente no trae una cuenta de ventas válida en Kepler («${cuentas[0]}»).`);
  }
  return { ...ficha, cuenta_ventas: cuentas[0] };
}

/**
 * `[CSU.46]` C3 — El cliente como lo ve la pestaña: el nombre de su ficha (el que lleva la factura) o, sin ficha, el que
 * trae el ticket; su RFC y la cuenta de su grupo; y, si algo impide facturarle, qué se corrige en Kepler (`causa`).
 */
export function clienteDto(c: ClienteDelTicket): ClienteDelTicketDto {
  return {
    clave: c.clave, nombre: c.nombre ?? (c.nombre_ticket || null), rfc: c.rfc, cuenta_ventas: c.cuenta_ventas,
    ...(c.causa ? { causa: c.causa } : {}),
  };
}

export function ticketConNombre(
  x: TicketConNombreCrudo,
  facturas: FacturasDeLosTickets,
  hoy: string,
  gracia = DIAS_DE_GRACIA,
): TicketConNombre {
  const t = ticketSinFactura(x, facturas, hoy, gracia);
  const cliente = clienteDelTicket(x);
  const clase: ClaseTicketConNombre = t.clase === 'convertible' && cliente.falta
    ? (cliente.falta === 'cliente' ? 'sin_cliente' : 'sin_cuenta')
    : t.clase;
  return { ...t, clase, cliente };
}

/** Las dos consultas ya leídas (`SQL_TICKETS_CON_NOMBRE_SIN_FACTURA` y `SQL_FACTURAS_DE_LOS_TICKETS`) → los tickets clasificados. */
export function armarTicketsConNombre(
  tickets: readonly TicketConNombreCrudo[],
  referencias: readonly ReferenciaCruda[],
  hoy: string,
  gracia = DIAS_DE_GRACIA,
): TicketConNombre[] {
  const f = indexarFacturas(referencias);
  return tickets.map((t) => ticketConNombre(t, f, hoy, gracia));
}
