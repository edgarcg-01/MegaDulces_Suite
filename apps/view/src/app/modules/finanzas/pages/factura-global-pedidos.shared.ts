import type { DiaFacturaGlobalDto, PedidoFacturaGlobalDto, PedidosFacturaGlobalDto } from '@megadulces/contracts';

/** `[CSU.GL.4]` Pedir la factura global desde la pestaña, sin Angular: en qué va cada pedido, qué ofrece el panel y qué dice. */

/** `recien`: Kepler ya la hizo y su factura no ha llegado a la Suite. Mientras, el día no se ofrece otra vez. */
export type Etapa = 'timbrando' | 'por_confirmar' | 'recien' | null;
export type Pedidos = ReadonlyMap<string, PedidoFacturaGlobalDto>;

/** Lo que tarda en llegar una factura de Kepler, con margen. Después, que no esté quiere decir otra cosa. */
const MINUTOS_EN_LLEGAR = 60;
/** El worker la toma en segundos: si sigue en espera, se puede cancelar. */
const MINUTOS_EN_ESPERA = 2;

const minutosDesde = (iso: string, ahora: number): number => (ahora - Date.parse(iso)) / 60_000;
const hora = (iso: string): string => new Date(iso).toLocaleTimeString('es-MX', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export const enCurso = (p: PedidoFacturaGlobalDto): boolean => p.estado === 'pendiente' || p.estado === 'escribiendo';
/** «2026-12-15 10:42», hora de México: como la captura que trae Kepler, para que la columna ordene igual. */
export const capturaDe = (p: PedidoFacturaGlobalDto): string => `${new Date(p.cambio).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })} ${hora(p.cambio)}`;

export function etapaDe(d: DiaFacturaGlobalDto, p: PedidoFacturaGlobalDto | undefined, ahora: number): Etapa {
  if (!p) return null;
  // Con una factura ya en el día, la duda sigue: puede ser otra, y hay que saber si la nuestra también quedó.
  if (p.estado === 'en_duda') return 'por_confirmar';
  if (d.globales.length) return null;
  if (enCurso(p)) return 'timbrando';
  return p.estado === 'escrito' && minutosDesde(p.cambio, ahora) < MINUTOS_EN_LLEGAR ? 'recien' : null;
}

/**
 * Lo que el panel de un día ofrece. Donde la sucursal no está encendida, `kepler`: se timbra allá, como siempre. `null` = nada, o
 * todavía no se sabe (los pedidos no han llegado).
 */
export type Accion = 'timbrar' | Exclude<Etapa, null> | 'contabilidad' | 'tope' | 'tarde' | 'kepler' | null;
export function accionDe(x: { dia: DiaFacturaGlobalDto; pedido: PedidoFacturaGlobalDto | undefined; pedidos: PedidosFacturaGlobalDto | null; permiso: boolean; ahora: number }): Accion {
  const etapa = etapaDe(x.dia, x.pedido, x.ahora);
  if (etapa) return etapa;
  if (!x.pedidos || x.dia.globales.length) return null;
  const s = x.pedidos.sucursales.find((y) => y.codigo === x.dia.sucursal);
  if (!s) return 'kepler';
  if (x.dia.estado !== 'por_timbrar') return null;
  // `[CSU.GL.6.3]` La semana se puede pedir hasta dos días después de su cierre, aunque ya sea el mes siguiente.
  if (x.dia.semana ? x.dia.fecha < (x.pedidos.desde_semana ?? x.pedidos.desde) : x.dia.fecha < x.pedidos.desde) return 'tarde';
  if (!x.permiso || !s.puede) return 'contabilidad';
  return s.tope_lleno ? 'tope' : 'timbrar';
}

export const sePuedeCancelar = (p: PedidoFacturaGlobalDto, ahora: number): boolean => p.estado === 'pendiente' && minutosDesde(p.pedida, ahora) > MINUTOS_EN_ESPERA;

const punto = (s: string | null): string => (s ? (/[.!?]$/.test(s) ? s : `${s}.`) : '');

/** Lo que pasó con el pedido, en una línea; `null` si no hay nada que decir. */
export function notaDelPedido(p: PedidoFacturaGlobalDto | undefined, accion: Accion, ahora: number): string | null {
  if (!p) return null;
  const quien = p.pidio ?? 'Alguien';
  switch (accion) {
    case 'timbrando':
      return `La pidió ${quien} a las ${hora(p.pedida)}. ${sePuedeCancelar(p, ahora) ? 'Sigue en espera.' : 'Kepler la está haciendo: puedes cerrar, sigue sola.'}`;
    case 'por_confirmar': return `${punto(p.nota)} No pidas otra ni la timbres en Kepler hasta confirmarla.`;
    case 'recien': return punto(p.nota);
    default:
      if (p.estado === 'rechazado') return punto(p.nota);
      // El último pedido quedó hecho, ya pasó el tiempo en que su factura llega, y el día sigue sin ninguna.
      return p.estado === 'escrito' && accion !== null ? `La factura ${p.folio} que se timbró desde aquí ya no está en Kepler: revisa si la cancelaron.` : null;
  }
}

/** Con la factura ya en la lista: quién la pidió desde aquí, y si al hacerla hubo algo que revisar. */
export function pedidaDesdeAqui(p: PedidoFacturaGlobalDto | undefined, folio: string): string | null {
  if (!p || p.estado !== 'escrito' || p.folio !== folio) return null;
  const limpia = `Quedó en Kepler con el folio ${folio}`;
  return `por ${p.pidio ?? 'alguien'}${p.nota && p.nota !== limpia ? `. ${punto(p.nota)}` : ''}`;
}
