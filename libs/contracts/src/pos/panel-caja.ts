/**
 * `[PDV.PV]` DM — El contrato de la pantalla «Punto de venta»: lo que pasa en las cajas de la Suite, leído SÓLO de su libro
 * (`commercial.pos_events`), sin Kepler. Diseño firmado por Edgar el 2026-12-26.
 *
 * · Todo el dinero va en MXN. Lo vendido y los tickets, con impuestos, como los cobra la caja. En los turnos es EFECTIVO
 *   FÍSICO, que ya trae dentro el impuesto que se cobró.
 * · **Vendido** = los tickets cobrados que no se devolvieron. Los cancelados nunca se cobraron. Por eso las tres vistas de
 *   ventas (hora, producto y forma de pago) y la lista de tickets suman lo mismo.
 * · **Simulación y real nunca se suman.** `practica` dice cuál de los dos es la respuesta: mientras no haya un solo acto
 *   real en la central, todo es simulación; desde el primero, sólo se muestra lo real.
 */
import type { Freshness } from '../http/provenance.contract';
import type { ExcepcionCaja } from './protocolo-caja';

export interface PanelBase {
  /** Fechas de México, `YYYY-MM-DD`, inclusivas. */
  desde: string;
  hasta: string;
  practica: boolean;
  generated_at: string;
  /** La edad del libro: cuándo llegó a la central el último evento de las sucursales pedidas. */
  freshness: Freshness;
  /** Las sucursales con caja que alcanza quien pregunta, sin importar el filtro: con ellas se arma el selector. */
  sucursales: string[];
}

/** Quién autorizó un acto y qué tanto se comprobó (ver `ExcepcionCaja.autorizacion_comprobada`). */
export interface AutorizoEnPanel {
  autorizo: string | null;
  comprobada: 'central' | 'caja' | 'nadie';
  a_distancia: boolean;
}

export interface TurnoDeCaja {
  seq: number;
  cajera: string;
  cajera_nombre: string | null;
  abierto_at: string;
  /** `null`: sigue abierto. */
  cerrado_at: string | null;
}

export interface CajaDelPanel {
  device_id: string;
  warehouse_code: string;
  nombre: string;
  /** El último turno de la caja, sea de hoy o no. `null`: nunca ha abierto uno. */
  turno: TurnoDeCaja | null;
  /** Del periodo pedido. */
  tickets: number;
  vendido: number;
  /** Lo que debe haber ahora en la gaveta. `null` sin turno abierto, o si el turno es de quien pregunta (`propio`). */
  en_gaveta: number | null;
  propio: boolean;
}

/** Un acto para revisar, con lo que hace falta para abrir su ticket o su turno. */
export interface ActoPorRevisar extends ExcepcionCaja {
  device_id: string;
  seq: number;
  ticket_id: string | null;
  nombre: string | null;
}

export interface PanelResumen extends PanelBase {
  tickets: number;
  vendido: number;
  /** El mismo tramo, justo antes: si el periodo termina hoy, los dos llegan hasta la misma hora. */
  vendido_antes: number;
  cancelados: { tickets: number; importe: number };
  devueltos: { tickets: number; importe: number };
  cajas: CajaDelPanel[];
  cortes: { total: number; con_diferencia: number; faltante: number; sobrante: number };
  actos: ActoPorRevisar[];
  /** `false`: el periodo trae más actos de los que caben en la respuesta. */
  actos_completos: boolean;
  /** Los turnos que tocaron el periodo y cuyo corte no cuadró. */
  cortes_por_revisar: TurnoDelPanel[];
}

export const ESTADOS_TICKET = ['cobrado', 'cancelado', 'devuelto', 'no_vendido'] as const;
/** `no_vendido` sólo filtra: cancelados y devueltos juntos. */
export type FiltroEstadoTicket = (typeof ESTADOS_TICKET)[number];
export type EstadoTicket = Exclude<FiltroEstadoTicket, 'no_vendido'>;

export interface TicketDelPanel {
  device_id: string;
  ticket_id: string;
  folio: string;
  at: string;
  warehouse_code: string;
  caja: string;
  cajera: string;
  cajera_nombre: string | null;
  productos: number;
  /** Códigos de la forma de pago (`efectivo`, `tarjeta_debito`…). Vacío si no se cobró. */
  formas: string[];
  total: number;
  estado: EstadoTicket;
}

export const TICKETS_POR_PAGINA = 50;
export interface PanelTickets extends PanelBase {
  total: number;
  /** De los que cumplen el filtro, lo que sí es venta. */
  vendido: number;
  offset: number;
  tickets: TicketDelPanel[];
}

export interface RenglonDelPanel { codigo: string; nombre: string; unidad: string; cantidad: number; precio: number; importe: number }
export interface DetalleTicket extends TicketDelPanel {
  cliente: string | null;
  renglones: RenglonDelPanel[];
  pagos: { forma: string; recibido: number; aplicado: number; cambio: number; referencia: string | null }[];
  /** Cuándo y por qué se canceló o se devolvió, y quién lo autorizó. */
  cierre: ({ at: string; motivo: string | null } & Partial<AutorizoEnPanel>) | null;
  /** Lo que se quitó antes de cobrar; `corregido`: en los 15 s del escaneo, sin supervisor. */
  quitados: ({ at: string; nombre: string; importe: number; motivo: string | null; una_pieza: boolean; corregido: boolean } & Partial<AutorizoEnPanel>)[];
  copias: number;
  estuvo_en_espera: boolean;
  /** Consecutivo del ticket en su caja: con él se abre su turno. */
  seq: number;
}

/** El efectivo de un turno: fondo + cobrado − devuelto − retirado = esperado; contado − esperado = diferencia. */
export interface TurnoDelPanel extends TurnoDeCaja {
  device_id: string;
  warehouse_code: string;
  caja: string;
  /** Es el turno abierto de quien pregunta: el corte es ciego, así que no viajan cobrado, devuelto ni esperado. */
  propio: boolean;
  fondo: number;
  cobrado: number | null;
  devuelto: number | null;
  retirado: number;
  /** Lo que da el libro de la caja. */
  esperado: number | null;
  /** Se cerró sin contar el efectivo. */
  sin_corte: boolean;
  contado: number | null;
  /** Contado − esperado del libro. `null` sin corte. */
  diferencia: number | null;
  /** Lo que la caja anotó como esperado en su corte. Si no es lo que da el libro, la pantalla lo dice. */
  esperado_en_el_corte: number | null;
}

export const TURNOS_POR_PAGINA = 50;
export interface PanelTurnos extends PanelBase { total: number; offset: number; turnos: TurnoDelPanel[] }

export interface DetalleTurno extends TurnoDelPanel {
  tickets: number;
  contado_por: string | null;
  apertura: AutorizoEnPanel | null;
  corte: AutorizoEnPanel | null;
  retiros: ({ folio: string; monto: number; at: string } & Partial<AutorizoEnPanel>)[];
}

export interface PanelVentas extends PanelBase {
  vendido: number;
  tickets: number;
  por_hora: { hora: number; tickets: number; vendido: number }[];
  por_producto: { codigo: string; nombre: string; tickets: number; vendido: number }[];
  por_forma: { forma: string; tickets: number; vendido: number }[];
}
