import { warehouseName } from '@megadulces/contracts';
import type { EstadoPedidoFacturaGlobal, PedidoFacturaGlobalDto } from '@megadulces/contracts';

import type { ConclusionFacturaGlobal, GlobalEnKepler } from './factura-global.escritor';
import type { TicketPorFacturar } from './factura-global-docnew.armador';

/**
 * `[CSU.GL.3.2]` **Las reglas del pedido de una factura global** (anexo TF §8i, R3), puras. Una persona pide la global de un
 * día; el pedido queda en `finance.global_invoice_kepler_writes` y la pasada del worker se lo manda a Kepler. Los estados:
 *
 *  · `pendiente` — pedido, sin mandar. Caduca en `MINUTOS_PENDIENTE`: quien pidió ya no está mirando, y timbrar por sorpresa no.
 *  · `escribiendo` — la pasada lo reclamó. Si lleva más de `MINUTOS_ESCRIBIENDO`, el proceso murió a la mitad → `en_duda`.
 *  · `en_duda` — se mandó y no se sabe si quedó. ⛔ Nunca se repite sola: la pasada sólo pregunta a Kepler. Sale a `escrito`
 *    si la encuentra, o a `descartado` cuando una persona dice por qué y Kepler contesta que no tiene la nuestra. Se espera
 *    `MINUTOS_PARA_DESCARTAR`: con la conexión cortada, Kepler puede seguir haciéndola, y pedir otra timbraría dos veces.
 *  · `escrito` — Kepler la tiene. Si allá la cancelan, `de_baja`: el día se puede volver a pedir.
 *  · `rechazado` — Kepler o la revisión dijo que no, o no se llegó a mandar: en Kepler no hay nada y se puede volver a pedir.
 *
 * Los cuatro primeros ocupan el día: un índice único por sucursal y día de venta no deja pedir otra.
 */
export type EstadoPedidoGlobal = EstadoPedidoFacturaGlobal;
export const OCUPAN_EL_DIA: readonly EstadoPedidoGlobal[] = ['pendiente', 'escribiendo', 'en_duda', 'escrito'];

/** El interruptor por sucursal (`commercial.kepler_push_switch.tipo`): nace apagado y con tope de 1 al día. */
export const TIPO_INTERRUPTOR_GLOBAL = 'factura_global';
/** El canal por el que pedir avisa al worker (`pg_notify` dentro de la transacción que lo guarda). */
export const CANAL_FACTURA_GLOBAL = 'factura_global';
export const MINUTOS_PENDIENTE = 60;
/** El alta espera hasta 10 minutos (`ESPERA_DEL_ALTA_MS`) y antes se preparan los tickets dos veces. */
export const MINUTOS_ESCRIBIENDO = 25;
/** Desde que quedó en duda. No está medido cuánto tarda Kepler con un día grande; la espera del alta son 10. */
export const MINUTOS_PARA_DESCARTAR = 15;

/** Los tickets que vio y pidió la persona, como se guardan en el pedido: caja, folio y lo que falta facturar. */
export type TicketsDelPedido = { caja: string; folio: string; importe: number }[];

export interface FilaPedidoGlobal {
  id: string;
  sucursal: string;
  /** El día de la venta, `AAAA-MM-DD`. */
  sale_date: string;
  status: EstadoPedidoGlobal;
  tickets: number;
  amount: number;
  request: TicketsDelPedido;
  attempts: number;
  kepler_folio: string | null;
  kepler_uuid: string | null;
  kepler_policy: string | null;
  kepler_total: number | null;
  note: string | null;
  requested_by_name: string | null;
  /** ISO. */
  requested_at: string;
  updated_at: string;
  written_at: string | null;
}

const centavos = (n: number): number => Math.round(n * 100);
const suma = (ts: readonly { importe: number }[]): number => ts.reduce((s, t) => s + centavos(t.importe), 0) / 100;
const pesos = (n: number): string => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const minutosEntre = (a: string, b: string): number => (Date.parse(b) - Date.parse(a)) / 60_000;

export const nTickets = (n: number): string => `${n.toLocaleString('es-MX')} ${n === 1 ? 'ticket' : 'tickets'}`;

export function pedidoDe(ts: readonly TicketPorFacturar[]): { tickets: number; amount: number; request: TicketsDelPedido } {
  return { tickets: ts.length, amount: suma(ts), request: ts.map((t) => ({ caja: t.caja, folio: t.folio, importe: t.importe })) };
}

/**
 * ¿Lo que hay ahora es lo que la persona tenía enfrente al dar el botón? Un ticket pudo facturarse aparte mientras lo
 * revisaba: se le dice el nuevo total y vuelve a confirmar.
 */
export function cambioDesdeQueLoVio(vio: { tickets: number; total: number }, hay: { tickets: number; amount: number }): string | null {
  if (vio.tickets === hay.tickets && centavos(vio.total) === centavos(hay.amount)) return null;
  return `El día cambió: ahora son ${nTickets(hay.tickets)} por ${pesos(hay.amount)} y en la pantalla había ${nTickets(vio.tickets)} por ${pesos(vio.total)}. Actualiza y vuelve a confirmar`;
}

/** Entre pedirla y mandarla: los mismos tickets, cada uno por lo mismo. */
export function cambioDesdeQueSePidio(pedido: TicketsDelPedido, hay: readonly TicketPorFacturar[]): string | null {
  const m = new Map(hay.map((t) => [`${Number(t.caja)}|${t.folio}`, centavos(t.importe)]));
  const distintos = pedido.filter((t) => m.get(`${Number(t.caja)}|${t.folio}`) !== centavos(t.importe)).length;
  if (!distintos && pedido.length === hay.length) return null;
  return `Los tickets del día cambiaron desde que se pidió (eran ${nTickets(pedido.length)} y ahora son ${nTickets(hay.length)}): hay que volver a pedirla`;
}

export type AccionDeLaPasada = 'pedir' | 'caducar' | 'poner_en_duda' | 'verificar';

/** Qué le toca a un pedido en esta vuelta. `null` = nada. */
export function queLeToca(f: Pick<FilaPedidoGlobal, 'status' | 'requested_at' | 'updated_at'>, ahora: string): AccionDeLaPasada | null {
  switch (f.status) {
    case 'pendiente': return minutosEntre(f.requested_at, ahora) > MINUTOS_PENDIENTE ? 'caducar' : 'pedir';
    case 'escribiendo': return minutosEntre(f.updated_at, ahora) > MINUTOS_ESCRIBIENDO ? 'poner_en_duda' : null;
    case 'en_duda': return 'verificar';
    default: return null;
  }
}

/** Lo que se guarda en el pedido al cambiar de estado. */
export interface CamposPedidoGlobal {
  status: EstadoPedidoGlobal;
  /** Se lee en la pantalla: sin nombres de variables ni mensajes de la red. */
  note: string;
  /** Lo técnico (el mensaje de la red, la variable que falta): sólo queda en la historia del pedido. */
  detalle?: string;
  kepler_folio?: string | null;
  kepler_uuid?: string | null;
  kepler_policy?: string | null;
  kepler_total?: number | null;
  written_at?: string | null;
  /** `[CSU.GL.5.2]` El CFDI timbrado, de la respuesta de Kepler, ya revisado. Sólo al pasar a `escrito`. */
  kepler_cfdi_xml?: string;
}

export function camposDeLaConclusion(c: ConclusionFacturaGlobal, ahora: string): CamposPedidoGlobal {
  switch (c.estado) {
    case 'escrita':
      return {
        status: 'escrito', kepler_folio: c.folio, kepler_uuid: c.uuid, kepler_policy: c.poliza, kepler_total: c.total, written_at: ahora,
        note: c.avisos.length ? `Quedó en Kepler con el folio ${c.folio}, pero hay que revisarla: ${c.avisos.join('; ')}` : `Quedó en Kepler con el folio ${c.folio}`,
        // `[CSU.GL.5.2]` En la misma escritura que la marca como hecha: el que gana la transición es el que lo guarda.
        ...(c.xml ? { kepler_cfdi_xml: c.xml } : {}),
        ...(c.sin_xml ? { detalle: `Su XML no se tomó de la respuesta de Kepler: ${c.sin_xml}. Llega después por ContPAQi` } : {}),
      };
    case 'rechazada': return { status: 'rechazado', note: `Kepler no la hizo: ${c.error}` };
    case 'en_duda': return { status: 'en_duda', note: c.motivo, ...(c.detalle ? { detalle: c.detalle } : {}) };
    case 'sin_enviar': return { status: 'rechazado', note: `No se mandó: ${c.motivo}`, ...(c.detalle ? { detalle: c.detalle } : {}) };
  }
}

/**
 * Un pedido `en_duda` contra lo que Kepler tiene de ese día. Sólo es la nuestra si lleva los mismos tickets: otra la pudo
 * timbrar una persona. Que no aparezca no cierra nada: lo decide alguien (`motivoParaNoDescartar`).
 */
export function camposDeLaVerificacion(f: Pick<FilaPedidoGlobal, 'tickets'>, enKepler: readonly GlobalEnKepler[], ahora: string): CamposPedidoGlobal | null {
  if (enKepler.length !== 1 || enKepler[0].tickets !== f.tickets) return null;
  const g = enKepler[0];
  return {
    status: 'escrito', kepler_folio: g.folio, kepler_total: Number(g.total), written_at: ahora,
    note: `La respuesta de Kepler se había perdido; la global ${g.folio} sí quedó, con los mismos ${nTickets(g.tickets)}. Falta comprobar que se timbró`,
  };
}

const horaMx = (ms: number): string => new Date(ms).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const foliosDe = (gs: readonly GlobalEnKepler[]): string => gs.map((g) => g.folio).join(', ');

/**
 * Por qué este pedido no se puede descartar; `null` si se puede. `enKepler` sólo se pregunta si está en duda. Otra global de ese
 * día, con otros tickets, no lo impide: no es la nuestra, y con ella viva tampoco se puede pedir otra.
 */
export function motivoParaNoDescartar(f: Pick<FilaPedidoGlobal, 'status' | 'tickets' | 'updated_at'>, enKepler: readonly GlobalEnKepler[] | null, ahora: string): string | null {
  if (f.status === 'pendiente') return null;
  if (f.status !== 'en_duda') return f.status === 'escribiendo' ? 'Kepler la está haciendo en este momento' : 'Ya terminó: no hay nada que descartar';
  if (!enKepler) return 'Kepler no contesta: sin saber si la tiene, no se puede descartar';
  if (camposDeLaVerificacion(f, enKepler, ahora)) return `Kepler sí la tiene, con el folio ${foliosDe(enKepler)}: no se puede descartar`;
  const desde = Date.parse(f.updated_at) + MINUTOS_PARA_DESCARTAR * 60_000;
  if (Date.parse(ahora) < desde) return `Kepler todavía no la tiene y puede seguir haciéndola. Vuelve a buscarla a las ${horaMx(desde)}`;
  return null;
}

/**
 * `[CSU.GL.5.2]` Guarda lo que concluyó la pasada. Si guardarlo con su XML falla (falta la columna, una restricción), la global
 * queda timbrada igual: se guarda sin él y la historia dice por qué. `mover` es `moverPedido` con su transacción; `false` = otro
 * proceso ya lo movió. ⛔ Del error sólo se anota su código: el mensaje de la base puede traer el renglón.
 */
export async function guardarConclusion(mover: (c: CamposPedidoGlobal) => Promise<boolean>, c: CamposPedidoGlobal): Promise<CamposPedidoGlobal> {
  try {
    await mover(c);
    return c;
  } catch (e) {
    if (!c.kepler_cfdi_xml) throw e;
    const codigo = String((e as { code?: unknown })?.code ?? 'sin código').slice(0, 20);
    const otro: CamposPedidoGlobal = { ...c, detalle: `Su XML no se pudo guardar (${codigo}): llega después por ContPAQi` };
    delete otro.kepler_cfdi_xml;
    await mover(otro);
    return otro;
  }
}

/** El pedido como lo lee la pantalla. */
export function pedidoDto(f: FilaPedidoGlobal): PedidoFacturaGlobalDto {
  return {
    id: f.id, sucursal: f.sucursal, fecha: f.sale_date, estado: f.status, tickets: f.tickets, importe: f.amount, folio: f.kepler_folio, uuid: f.kepler_uuid,
    poliza: f.kepler_policy, total: f.kepler_total, nota: f.note, pidio: f.requested_by_name, pedida: f.requested_at, cambio: f.updated_at,
  };
}

/** El último de cada sucursal y día. Sólo se puede pedir otro cuando el anterior terminó, así que el último es el que cuenta. */
export function ultimoPorDia(fs: readonly FilaPedidoGlobal[]): FilaPedidoGlobal[] {
  const m = new Map<string, FilaPedidoGlobal>();
  for (const f of fs) {
    const antes = m.get(`${f.sucursal}|${f.sale_date}`);
    if (!antes || antes.requested_at <= f.requested_at) m.set(`${f.sucursal}|${f.sale_date}`, f);
  }
  return [...m.values()];
}

/** `motivos` los lee la persona; `detalle`, sólo la historia y el registro: dice qué variable falta. */
export interface ConfiguracionGlobal { encendida: boolean; motivos: string[]; detalle?: string; tope_lleno: boolean; tope_dia: number | null; pedidas_hoy: number }

/**
 * ¿Se puede pedir hoy en esa sucursal? Dos candados: el del proceso (el secreto, con el usuario propio de Kepler) y el de la
 * sucursal. Sin renglón en el interruptor, apagada.
 */
export function configuracionGlobal(
  sucursal: string, proceso: { motivos: string[] }, interruptor: { encendida: boolean; tope_dia: number | null } | null, pedidasHoy: number,
): ConfiguracionGlobal {
  const nombre = warehouseName(sucursal) || sucursal;
  const tope = interruptor?.tope_dia ?? null;
  const apagada = proceso.motivos.length > 0 || !interruptor?.encendida;
  const lleno = !apagada && tope !== null && pedidasHoy >= tope;
  const motivos = apagada ? [`La factura global desde la Suite está apagada en ${nombre}: se hace en Kepler`]
    : lleno ? [`${nombre} ya llegó a su tope de hoy (${tope})`] : [];
  return {
    encendida: !motivos.length, motivos, ...(proceso.motivos.length ? { detalle: proceso.motivos.join(' · ') } : {}),
    tope_lleno: lleno, tope_dia: tope, pedidas_hoy: pedidasHoy,
  };
}
