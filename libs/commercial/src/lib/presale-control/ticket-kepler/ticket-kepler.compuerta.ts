/**
 * `[MCP.40.1.4]` — **La compuerta antes de escribir el ticket en Kepler: qué tiene que ser cierto, y qué se le dice
 * a la cajera si no.** Anexo TK §6 (C1.4), D2/D8/D12/D13/D16; ADR-132. Capa C1: puro.
 *
 * Quien escribe (C2) lee el estado —el pedido y su revisión en la Suite; la apertura, la marca y el interruptor en
 * Kepler y en `commercial.kepler_push_switch`— y llama a esta función ANTES de reservar folio o leer fichas. Si
 * devuelve motivos, no se escribe nada y la pantalla los muestra todos.
 *
 * Lo medido que la sostiene (prod, 2026-12-05):
 *  · sólo un pedido `confirmed` se cobra (60 días: 2,811 confirmados, 48 borradores, 17 cancelados, 5 `fulfilled`);
 *  · la caja tiene que estar ABIERTA y abierta HOY: 755 de 755 tickets de la ruta caen en una apertura del mismo día,
 *    y las 28 aperturas del mes se cerraron el mismo día (D16: abrir y cerrar la caja siguen en Kepler);
 *  · un ticket vivo en Kepler con la marca del pedido (`kdm1.c24`) quiere decir que ya se escribió: se liga, no se
 *    escribe otro (D8). Lo mismo si el pedido ya tiene un documento de Kepler ligado.
 *
 * `[MCP.64]` En qué sucursal se cobra y en qué caja es un DATO: el renglón `ticket_preventa` de la sucursal (`encendida`,
 * `caja`). Antes era una constante de este archivo y sólo existía Padre Hidalgo.
 */

const VENDEDOR_RUTA = /^\d+V\d{3}$/;

/** `[TK.UI.1]` Un ticket de Kepler que nadie escribió desde la Suite: `01UD1004-0004206`, `YYYY-MM-DD`, total con impuestos. */
export interface TicketAMano {
  folioDigital: string; fecha: string; total: number;
  /** `[MCP.64.1]` La caja donde se tecleó, sólo si NO es la de la ruta: el aviso la dice. */
  otraCaja?: number;
  /** `[MCP.89]` La clave de OTRO registro del mismo cliente al que se cargó. Ausente = el registro con que se cobra. */
  otroRegistro?: string;
}

const pesosMx = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

/**
 * `[TK.UI.1]` El motivo cuando Kepler ya tiene un ticket a mano del cliente: la auditoría del 2026-12-07 midió que mientras la
 * cajera siga tecleando, 255 de 265 pedidos revisados ya estaban cobrados a mano, y cobrar escribía un SEGUNDO ticket.
 */
export function motivoTicketAMano(t: readonly TicketAMano[]): string | null {
  if (!t.length) return null;
  const lista = t.map((x) => `${x.folioDigital} del ${x.fecha} por ${pesosMx.format(x.total)}${x.otraCaja == null ? '' : ` (caja ${x.otraCaja})`}`).join('; ');
  // [MCP.64.1] Con uno de otra caja, «en la caja de la ruta» sería falso.
  const donde = t.some((x) => x.otraCaja != null) ? 'en la sucursal' : 'en la caja de la ruta';
  return `Kepler ya tiene ${t.length === 1 ? 'un ticket' : `${t.length} tickets`} de este cliente ${donde}, capturado${t.length === 1 ? '' : 's'} a mano: ${lista}. Si es de este pedido, lígalo en Pedidos › Preventa; la Suite no escribe otro`;
}

/**
 * `[MCP.89]` El cliente tiene dos registros y en el otro ya hay un ticket por lo mismo. Sólo cuenta con el mismo total (a un peso):
 * dos tiendas distintas pueden llamarse igual, y cualquier compra de la otra frenaría este pedido.
 */
export function motivoTicketEnOtroRegistro(t: readonly TicketAMano[]): string | null {
  if (!t.length) return null;
  const lista = t.map((x) => `${x.folioDigital} del ${x.fecha} por ${pesosMx.format(x.total)} (registro ${x.otroRegistro})`).join('; ');
  return `Este cliente tiene otro registro en Kepler y ahí ya hay un ticket por el mismo total: ${lista}. No lo cobres otra vez: si es de este pedido, lígalo en Pedidos › Preventa`;
}

/** Los tickets de otro registro que valen lo mismo que el pedido, a un peso (el tecleo en Kepler redondea distinto). */
export function delMismoTotal(t: readonly TicketAMano[], total: number, registro: string): TicketAMano[] {
  return t.filter((x) => Math.abs(x.total - total) <= 1).map((x) => ({ ...x, otroRegistro: registro }));
}

/** Los motivos por tickets tecleados a mano: los del registro con que se cobra y los de sus otros registros. */
export function motivosDeTicketsAMano(t: readonly TicketAMano[]): string[] {
  const propios = t.filter((x) => !x.otroRegistro);
  return [
    motivoTicketAMano(propios),
    motivoTicketEnOtroRegistro(t.filter((x) => x.otroRegistro)),
  ].filter((m): m is string => !!m);
}

export interface EstadoParaCobrar {
  pedido: {
    folio: string;
    /** `commercial.orders.status`. */
    estado: string;
    /** Sucursal de Kepler del almacén del pedido (`warehouses.kepler_code`). */
    sucursal: string;
    /** Cuándo se terminó la revisión (`presale_picks.reviewed_at`). null = no se ha revisado. */
    revisadoEn: string | null;
  };
  /** El documento de Kepler ya ligado y vivo (`order_kepler_documents` sin desligar). null = ninguno. */
  ligado: string | null;
  /** Un ticket vivo en Kepler con la marca de este pedido. null = ninguno. */
  marcaEnKepler: string | null;
  /**
   * `[TK.UI.1]` Tickets vivos del mismo cliente en la caja de la ruta, desde el día en que se revisó el pedido, SIN la marca de la Suite
   * (los tecleó alguien en Kepler) y sin ligar a otro pedido. Leídos en vivo de Kepler. Ausente = no se preguntó.
   */
  ticketsAMano?: TicketAMano[];
  /** La clave del cliente en Kepler en esa sucursal. null = esperando alta. */
  clienteKepler: string | null;
  /** El vendedor de Kepler de la ruta del pedido (`1V001`). */
  vendedorKepler: string | null;
  /**
   * La apertura de la caja de la ruta en Kepler (`kdpv_folio_caja`), la más reciente. `sinRespuesta` = Kepler no contestó:
   * no se sabe si la caja está abierta, y se dice eso en vez de afirmar que está cerrada (ley 12). Frena igual.
   * `numero` null = la sucursal no tiene registrada la caja de su ruta (`kepler_push_switch.caja`).
   */
  caja: { numero: number | null; apertura: number | null; abierta: boolean; abiertaEl: string | null; sinRespuesta?: boolean };
  /** `YYYY-MM-DD` en México: la fecha del ticket. */
  hoy: string;
  /** SKUs a granel (kg) cuyo peso real no se ha confirmado en la revisión (D10). */
  granelSinPeso: string[];
  /** El renglón `ticket_preventa` del interruptor de esa sucursal, y cuántos tickets escribió hoy la Suite ahí. */
  interruptor: { encendida: boolean; tope: number | null; escritosHoy: number } | null;
  /** `[MCP.64]` Por qué no se sabe a qué cuenta de ventas va el cliente. null o ausente = se sabe, o no se preguntó. */
  motivoCuenta?: string | null;
  /** Los candados de proceso del escritor (variable de entorno y conexión): `configuracion()` del adaptador. */
  configuracion: { encendida: boolean; motivos: string[] };
}

/** Por qué no se puede escribir el ticket ahora (lista vacía = se puede). Todos, no sólo el primero. */
export function motivosParaCobrar(e: EstadoParaCobrar): string[] {
  const m: string[] = [];
  const p = e.pedido;
  // [MCP.64] D-64.3: lo primero que lee la cajera de una sucursal sin abrir es qué hacer, no los detalles de su caja.
  const abierta = !!e.interruptor?.encendida;
  if (!abierta) m.push(`La escritura de tickets está apagada en la ${p.sucursal || 'sucursal del pedido'}: cobra en Kepler como siempre y liga el ticket en Pedidos › Preventa`);
  if (!/^PD-\d{4}-\d{5}$/.test(p.folio)) m.push(`«${p.folio}» no es un pedido de preventa`);
  if (p.estado !== 'confirmed') m.push(`El pedido está «${p.estado}»: sólo un pedido confirmado se cobra`);
  if (!p.revisadoEn) m.push('La revisión del pedido no está terminada');
  if (e.ligado) m.push(`El pedido ya tiene el documento de Kepler ${e.ligado} ligado`);
  if (e.marcaEnKepler) m.push(`Kepler ya tiene el ticket ${e.marcaEnKepler} de este pedido: se liga, no se escribe otro`);
  m.push(...motivosDeTicketsAMano(e.ticketsAMano ?? []));
  if (!e.clienteKepler) m.push('El cliente no tiene clave de Kepler en la sucursal (esperando alta)');
  if (!e.vendedorKepler || !VENDEDOR_RUTA.test(e.vendedorKepler)) m.push('La ruta del pedido no tiene vendedor de Kepler (1V001…)');

  if (e.motivoCuenta) m.push(e.motivoCuenta);
  if (e.granelSinPeso.length) m.push(`Falta el peso real de ${e.granelSinPeso.join(', ')}`);
  if (!abierta) return m;

  if (e.caja.numero == null) {
    m.push(`La ${p.sucursal} no tiene registrada la caja de su ruta vecinal: avisa a Sistemas para que la registre`);
  } else if (e.caja.sinRespuesta) {
    m.push(`No se pudo preguntar a Kepler (${p.sucursal}) por la caja ${e.caja.numero}: intenta de nuevo`);
  } else if (!e.caja.abierta || e.caja.apertura == null) {
    m.push(`La caja ${e.caja.numero} no está abierta en Kepler: ábrela y vuelve a intentar`);
  } else if (e.caja.abiertaEl !== e.hoy) {
    m.push(`La caja ${e.caja.numero} tiene abierta la apertura ${e.caja.apertura} del ${e.caja.abiertaEl ?? '¿?'}: haz su corte y abre la de hoy`);
  }

  const sw = e.interruptor;
  if (sw?.tope != null && sw.escritosHoy >= sw.tope) m.push(`Ya se escribieron ${sw.escritosHoy} tickets hoy en la ${p.sucursal}: es el tope del día`);
  if (!e.configuracion.encendida) m.push(...e.configuracion.motivos);
  return m;
}
