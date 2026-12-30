/** [RD.CAJA.2] [RD.CAJA.3] Lo que la caja de ruta decide sin pantalla ni red: el cambio, cómo recibe su ticket el cliente y qué dice el papel. */
import { expandirTier, type VerificadorSnapshotItem } from '@megadulces/contracts';
import { celularDeMexico } from '@megadulces/contracts/pos/protocolo-caja';
import { unidadesDelRespaldo } from '@megadulces/ui-web';
import {
  importeRenglon, lineasDelTicket, LIMITE_CAMBIO, pesos, precioRenglon, r2, totalesCaja, type Acto, type ClienteTicket, type LineaCaja, type ProductoDeCaja, type TicketDelTurno,
} from '@megadulces/ui-web/caja';

/** El cliente del ticket. `permiso`: si aceptó recibir sus tickets por WhatsApp; `null` = nadie se lo ha preguntado. */
export interface ClienteRuta extends ClienteTicket {
  whatsapp: string | null;
  permiso: boolean | null;
}

export type Entrega =
  | { medio: 'whatsapp'; termina: string }
  /** `termina`: además recibe el de WhatsApp cuando vuelva la señal. */
  | { medio: 'papel'; termina: string | null }
  | { medio: 'qr' };

/** Los últimos 4 del celular; `null` si no es un celular de México. En pantalla nunca va el número completo. */
export const terminaEn = (whatsapp: string | null | undefined): string | null => celularDeMexico(whatsapp)?.slice(-4) ?? null;

/**
 * Regla de Edgar (2026-12-26): al cliente registrado con WhatsApp le llega solo; sin señal, se imprime. Sin su permiso no
 * se le manda nada.
 */
export function entregaDelTicket(c: Pick<ClienteRuta, 'whatsapp' | 'permiso'> | null, enLinea: boolean): Entrega {
  const termina = c?.permiso === true ? terminaEn(c.whatsapp) : null;
  if (!enLinea) return { medio: 'papel', termina };
  return termina ? { medio: 'whatsapp', termina } : { medio: 'qr' };
}

/** De la copia de precios del equipo a lo que cobra la caja. `null` = la copia no trae sus impuestos: así no se cobra. */
export function productoDeCopia(it: VerificadorSnapshotItem): ProductoDeCaja | null {
  if (!it.t) return null;
  return { codigo: it.c, nombre: it.n, ivaPct: it.t[0], iepsPct: it.t[1], unidades: unidadesDelRespaldo(it), mayoreo: (it.m ?? []).map(expandirTier) };
}

/** Por qué no se puede cobrar con ese efectivo, o `null` si sí. En ruta un ticket lleva un solo pago. */
export function errorRecibido(recibido: number, total: number): string | null {
  if (!(recibido > 0)) return 'Escribe con cuánto paga.';
  if (recibido < total) return 'Faltan ' + pesos(r2(total - recibido)) + ' para completar el total.';
  if (recibido - total >= LIMITE_CAMBIO) return '¿Recibiste ' + pesos(recibido) + '? Es mucho más que el total. Revisa el importe.';
  return null;
}

/** Con qué billetes es probable que pague: los redondeos hacia arriba, sin los que dejarían $1,000 o más de cambio. */
export function pagosProbables(total: number): number[] {
  const v = [50, 100, 200, 500, 1000].map((b) => Math.ceil(r2(total) / b) * b);
  return [...new Set(v)].filter((x) => x > total && x - total < LIMITE_CAMBIO).sort((a, b) => a - b).slice(0, 3);
}

const UNO: Record<string, string> = { PZA: 'pieza', PAQ: 'paquete', CJA: 'caja', KG: 'kg' };
const VARIOS: Record<string, string> = { PZA: 'piezas', PAQ: 'paquetes', CJA: 'cajas', KG: 'kg' };
export const nombreUnidad = (u: string, n = 1): string => (n === 1 ? UNO : VARIOS)[u.toUpperCase()] ?? u;
export const cantidadTexto = (l: Pick<LineaCaja, 'cantidad' | 'unidad' | 'granel'>): string =>
  (l.granel ? l.cantidad.toFixed(3) : l.cantidad.toLocaleString('es-MX')) + ' ' + nombreUnidad(l.unidad, l.granel ? 1 : l.cantidad);

export interface VentaCobrada {
  ticket_id: string;
  folio: string;
  /** Hora del equipo al guardarse, ISO. */
  at: string;
  total: number;
  recibido: number;
  cambio: number;
  forma: 'Efectivo' | 'Transferencia';
  referencia: string | null;
  cliente: ClienteRuta | null;
  lineas: LineaCaja[];
  entrega: Entrega;
}

/**
 * En la calle no hay supervisor que autorice: el acto lo dice tal cual. La central lo cuenta como «no lo autorizó nadie»
 * (`autorizacionDelActo`); la devolución queda pendiente hasta que el supervisor vea la mercancía.
 */
export const sinSupervisor = (a: Acto, como: 'sin_supervisor' | 'pendiente_supervisor'): Acto =>
  ({ ...a, authorized_by: null, payload: { ...a.payload, autorizacion: como } });

/** Cómo regresa el dinero, en palabras de quien vende: en la misma forma en que entró. */
export function comoRegresa(t: Pick<TicketDelTurno, 'pagos'>): string {
  return t.pagos.map((p) => (p.forma === 'efectivo'
    ? 'Regresa ' + pesos(p.aplicado) + ' en efectivo.'
    : 'No regreses efectivo: pagó ' + pesos(p.aplicado) + ' con transferencia' + (p.referencia ? ' (' + p.referencia + ')' : '') + ' y se le regresa por transferencia.')).join(' ');
}

const DIA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric' });
const RELOJ = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false });
export const diaDe = (at: string | Date): string => DIA.format(new Date(at));
export const horaDe = (at: string | Date): string => RELOJ.format(new Date(at));

const HORA = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** Letras por renglón de una impresora portátil de 58 mm. */
export const ANCHO_PAPEL = 32;

function partir(t: string, ancho = ANCHO_PAPEL): string[] {
  const r: string[] = [];
  let linea = '';
  for (let p of t.trim().split(/\s+/)) {
    while (p.length > ancho) { if (linea) { r.push(linea); linea = ''; } r.push(p.slice(0, ancho)); p = p.slice(ancho); }
    if (!p) continue;
    if (linea && linea.length + 1 + p.length > ancho) { r.push(linea); linea = p; } else linea = linea ? linea + ' ' + p : p;
  }
  if (linea) r.push(linea);
  return r;
}
function dosLados(a: string, b: string): string[] {
  if (a.length + 1 + b.length <= ANCHO_PAPEL) return [a + b.padStart(ANCHO_PAPEL - a.length)];
  return [...partir(a), b.padStart(ANCHO_PAPEL)];
}

/** El comprobante de una devolución, en papel de 58 mm. */
export function devolucionEnPapel(t: TicketDelTurno, donde: { ruta: string; sucursal: string; vendedor: string }): string[] {
  const raya = '-'.repeat(ANCHO_PAPEL);
  return [
    'MEGA DULCES', ...partir('DEVOLUCIÓN DE PRÁCTICA, SIN VALOR'), ...partir(donde.ruta + ', ' + donde.sucursal),
    ...partir('Ticket devuelto ' + t.folio), ...partir('Vendido el ' + HORA.format(new Date(t.at))),
    ...partir('Vendedor: ' + donde.vendedor), ...partir('Cliente: ' + (t.cliente?.nombre ?? 'Público en general')), raya,
    ...t.renglones.filter((r) => !r.quitado).flatMap((r) => [...partir(r.nombre), ...dosLados(cantidadTexto({ cantidad: r.cantidad, unidad: r.unidad, granel: r.unidad.toUpperCase() === 'KG' }), pesos(r2(r.precio_con_impuestos * r.cantidad)))]),
    raya, ...dosLados('Total con impuestos', pesos(t.total)),
    ...t.pagos.flatMap((p) => (p.forma === 'efectivo' ? dosLados('Se regresó en efectivo', pesos(p.aplicado)) : partir('Se regresa por transferencia ' + pesos(p.aplicado) + (p.referencia ? ', referencia ' + p.referencia : '')))),
    ...(t.devuelto ? partir('Motivo: ' + t.devuelto.motivo) : []), raya, ...partir('DEVOLUCIÓN DE PRÁCTICA, SIN VALOR'),
  ];
}

/** Lo que el papel necesita de una venta. `cambio` `null`: no se sabe cuánto se dio, y no se escribe. */
export type VentaEnPapel = Pick<VentaCobrada, 'folio' | 'at' | 'total' | 'recibido' | 'forma' | 'referencia' | 'lineas'> & { cambio: number | null; cliente: { nombre: string } | null; copia?: boolean };

/** El papel de un ticket ya cobrado. Dice «COPIA» y no trae el cambio: no debe pasar por el original. */
export function copiaEnPapel(t: TicketDelTurno, donde: { ruta: string; sucursal: string; vendedor: string }): string[] {
  const p = t.pagos[0];
  return ticketEnPapel({
    folio: t.folio, at: t.at, total: t.total, recibido: t.total, cambio: null, forma: !p || p.forma === 'efectivo' ? 'Efectivo' : 'Transferencia', referencia: p?.referencia ?? null,
    cliente: t.cliente, copia: true, lineas: lineasDelTicket(t).map((l) => ({ ...l, granel: l.unidad.toUpperCase() === 'KG' })),
  }, donde);
}

/** El ticket en renglones de papel de 58 mm. Dice que es de práctica arriba y abajo: así no pasa por uno de verdad. */
export function ticketEnPapel(v: VentaEnPapel, donde: { ruta: string; sucursal: string; vendedor: string }): string[] {
  const t = totalesCaja(v.lineas), raya = '-'.repeat(ANCHO_PAPEL);
  const vivos = v.lineas.filter((l) => !l.quitado);
  return [
    'MEGA DULCES', ...(v.copia ? ['COPIA'] : []), ...partir('TICKET DE PRÁCTICA, SIN VALOR'), ...partir(donde.ruta + ', ' + donde.sucursal),
    ...partir('Ticket ' + v.folio), HORA.format(new Date(v.at)), ...partir('Vendedor: ' + donde.vendedor),
    ...partir('Cliente: ' + (v.cliente?.nombre ?? 'Público en general')), raya,
    ...vivos.flatMap((l) => [...partir(l.nombre), ...dosLados(cantidadTexto(l) + ' a ' + pesos(precioRenglon(l).precio), pesos(importeRenglon(l)))]),
    raya, ...dosLados('Total con impuestos', pesos(v.total)),
    ...(t.iva ? dosLados('Incluye IVA', pesos(t.iva)) : []), ...(t.ieps ? dosLados('Incluye IEPS', pesos(t.ieps)) : []),
    ...(t.ahorro ? dosLados('Ahorro por mayoreo', pesos(t.ahorro)) : []),
    ...dosLados(v.forma, pesos(v.recibido)), ...(v.referencia ? partir('Referencia ' + v.referencia) : []),
    ...(v.forma === 'Efectivo' && v.cambio !== null ? dosLados('Cambio', pesos(v.cambio)) : []), raya, ...partir('TICKET DE PRÁCTICA, SIN VALOR'),
  ];
}
