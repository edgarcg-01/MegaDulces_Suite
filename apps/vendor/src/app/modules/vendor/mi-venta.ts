import type { SellerSalesBridge, SellerSalesPeriod, SellerSalesResponse } from '@megadulces/contracts';

/** `[MCP.92]` Las palabras de «Mi venta». Puro: se prueba solo. */

export const PERIODOS: readonly { id: Exclude<SellerSalesPeriod, 'custom'>; texto: string }[] = [
  { id: 'today', texto: 'Hoy' },
  { id: 'fortnight', texto: 'Esta catorcena' },
  { id: 'previous_fortnight', texto: 'Catorcena pasada' },
  { id: 'month', texto: 'Mes' },
];

const pesos = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export const dinero = (n: number): string => pesos.format(n);

const dia = new Intl.DateTimeFormat('es-MX', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const diaCorto = (f: string): string => dia.format(new Date(`${f}T12:00:00Z`)).replace(/[.,]/g, '').replace(' de ', ' ');
export const cuantos = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

export function rangoEnPalabras(r: Pick<SellerSalesResponse, 'from' | 'to' | 'today'>): string {
  const fin = r.to === r.today ? 'hoy' : diaCorto(r.to);
  return r.from === r.to ? (fin === 'hoy' ? `hoy, ${diaCorto(r.to)}` : fin) : `${diaCorto(r.from)} a ${fin}`;
}

export interface Meta { pct: number; ancho: number; meta: string; falta: string; cierre: string }

/** La meta es por catorcena. `null` = no hay con qué comparar: no se pinta barra. */
export function metaDe(r: SellerSalesResponse): Meta | null {
  if (!r.fortnight || r.target === null || r.progress_pct === null || r.collected.amount === null) return null;
  const falta = Math.round((r.target - r.collected.amount) * 100) / 100;
  const abierta = r.fortnight.end >= r.today;
  return {
    pct: r.progress_pct,
    ancho: Math.min(100, r.progress_pct),
    meta: dinero(r.target),
    falta: falta <= 0 ? 'Meta cumplida' : `${abierta ? 'Te faltan' : 'Te faltaron'} ${dinero(falta)}`,
    cierre: `${abierta ? 'cierra' : 'cerró'} ${diaCorto(r.fortnight.end)}`,
  };
}

export interface RenglonPuente { clave: string; texto: string; detalle: string; monto: string }

const signo = (n: number): string => (n < 0 ? `−${dinero(-n)}` : `+${dinero(n)}`);

/** De lo que levantó a lo cobrado. Los tres primeros salen siempre; los demás, sólo si hay algo que decir. */
export function renglonesPuente(b: SellerSalesBridge): RenglonPuente[] {
  const pedidos = (n: number) => cuantos(n, 'pedido', 'pedidos');
  const tickets = (n: number) => cuantos(n, 'ticket', 'tickets');
  const rs: RenglonPuente[] = [
    { clave: 'raised', texto: 'Levantaste', detalle: pedidos(b.raised.orders), monto: dinero(b.raised.amount) },
    { clave: 'short', texto: 'Faltó al surtir', detalle: pedidos(b.short.orders), monto: signo(-b.short.amount) },
    { clave: 'uncharged', texto: 'Sin cobro ligado', detalle: pedidos(b.uncharged.orders), monto: signo(-b.uncharged.amount) },
  ];
  if (b.elsewhere.orders) rs.push({ clave: 'elsewhere', texto: 'Cobrados en otra fecha o ruta', detalle: pedidos(b.elsewhere.orders), monto: signo(-b.elsewhere.amount) });
  if (b.adjusted) rs.push({ clave: 'adjusted', texto: 'Cambios al cobrar', detalle: 'el ticket no salió igual que el pedido', monto: signo(b.adjusted) });
  if (b.earlier.tickets) rs.push({ clave: 'earlier', texto: 'De pedidos que levantaste antes', detalle: tickets(b.earlier.tickets), monto: signo(b.earlier.amount) });
  if (b.others.tickets) rs.push({ clave: 'others', texto: 'Tickets de tu ruta sin pedido ligado', detalle: tickets(b.others.tickets), monto: signo(b.others.amount) });
  return rs.map((r) => (r.monto === signo(-0) || r.monto === signo(0) ? { ...r, monto: dinero(0) } : r));
}
