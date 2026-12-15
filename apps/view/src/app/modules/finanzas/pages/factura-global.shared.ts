import {
  warehouseName, type DiaFacturaGlobalDetalleDto, type DiaFacturaGlobalDto, type EstadoDiaFacturaGlobal, type GlobalKeplerDto, type TicketFacturaGlobalDto,
} from '@megadulces/contracts';

import { dmy, money } from './finanzas-format';
import { sumaImportes } from './tickets-sin-factura.shared';

/** `[CSU.GL.1]` Lo que pinta la pestaña «Factura global» (anexo TF §8i), sin Angular: renglones, filtros, totales y textos. */

export type Vista = 'pend' | 'hist';
export type Filtro = '' | 'por_timbrar' | 'falta_corte' | 'cuadra' | 'de_mas' | 'de_menos' | 'revisar';
export const FILTROS: Record<Vista, readonly Filtro[]> = { pend: ['por_timbrar', 'falta_corte'], hist: ['cuadra', 'de_mas', 'de_menos', 'revisar'] };
export const ESTADOS: Record<EstadoDiaFacturaGlobal, string> = {
  por_timbrar: 'Lista para timbrar', falta_corte: 'Falta un corte', sin_venta: 'Nada que timbrar', cuadra: 'Cuadra', de_mas: 'De más', de_menos: 'De menos', difiere: 'Difiere',
};
const FILTRO_EN_PALABRAS: Record<Filtro, string> = {
  '': '', por_timbrar: 'listas para timbrar', falta_corte: 'falta un corte', cuadra: 'cuadran', de_mas: 'con tickets de más', de_menos: 'con tickets de menos', revisar: 'otras por revisar',
};

/** Un día de una sucursal, con lo que la tabla ordena. `total` es `null` si a la global le falta su cabecera. */
export interface Renglon {
  id: string; sucursal: string; nombre: string; fecha: string; tickets: number; esperan: number; fuera: number; total: number | null; folios: string;
  orden: number; capturada: string; dia: DiaFacturaGlobalDto;
}

export const idDe = (d: { sucursal: string; fecha: string }): string => `${d.sucursal}|${d.fecha}`;
export const DIAS_MAXIMOS = 31;

const pesos = (c: number): number => Math.round(c * 100) / 100;
const n = (x: number): string => x.toLocaleString('es-MX');

/** Timbrada y sin nada de más ni de menos, pero que todavía no cuadra: la factura difiere o una caja no ha cerrado. */
const porRevisar = (d: DiaFacturaGlobalDto): boolean => d.globales.length > 0 && (d.estado === 'difiere' || d.estado === 'falta_corte');

function renglon(d: DiaFacturaGlobalDto): Renglon {
  const g = d.globales;
  return {
    id: idDe(d), sucursal: d.sucursal, nombre: warehouseName(d.sucursal), fecha: d.fecha, esperan: d.esperan.tickets, fuera: d.fuera.tickets, dia: d,
    tickets: g.length ? d.tomados.tickets : d.deben.tickets,
    total: g.length ? totalGlobales(g) : d.deben.importe,
    folios: g.map((x) => x.folio).join(', '),
    // Por timbrar: primero lo que ya se puede. Timbradas: primero lo que sobra, luego lo que falta y lo demás por revisar.
    orden: g.length ? -(d.de_mas.tickets * 1e6 + d.de_menos.tickets * 10 + (porRevisar(d) ? 1 : 0)) : d.estado === 'por_timbrar' ? 0 : 1,
    capturada: g.map((x) => `${x.capturada ?? ''} ${x.hora ?? ''}`).sort().at(-1)?.trim() ?? '',
  };
}

export const totalGlobales = (g: readonly GlobalKeplerDto[]): number | null => (g.some((x) => x.total === null) ? null : sumaImportes(g, (x) => x.total));

/** Los días sin global con algo que entra: primero los que ya se pueden timbrar y, de ésos, el más viejo. */
export const porTimbrar = (ds: readonly DiaFacturaGlobalDto[]): Renglon[] => ds
  .filter((d) => d.globales.length === 0 && d.estado !== 'sin_venta').map(renglon)
  .sort((a, b) => a.orden - b.orden || a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, 'es'));

/** Los días con global, del más nuevo al más viejo. */
export const timbradas = (ds: readonly DiaFacturaGlobalDto[]): Renglon[] => ds.filter((d) => d.globales.length > 0).map(renglon)
  .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre, 'es'));

/** Los días en los que no hay nada que timbrar: todo su contado ya tiene factura. Se cuentan, para que la lista no los calle. */
export const sinNada = (ds: readonly DiaFacturaGlobalDto[]): number => ds.filter((d) => d.estado === 'sin_venta').length;

/**
 * Las sucursales y días del periodo de los que no llegó ni un ticket. Casi nunca pasa (medido: 0 en 29 días de las 8), así
 * que se dice: o no abrió, o su venta no ha llegado a la Suite.
 */
export function sinVenta(ds: readonly DiaFacturaGlobalDto[], sucursales: readonly string[], p: { from: string; to: string }): string[] {
  const hay = new Set(ds.map(idDe));
  const faltan: string[] = [];
  for (let t = Date.parse(`${p.from}T12:00:00Z`); t <= Date.parse(`${p.to}T12:00:00Z`); t += 86_400_000) {
    const fecha = new Date(t).toISOString().slice(0, 10);
    for (const sucursal of sucursales) if (!hay.has(idDe({ sucursal, fecha }))) faltan.push(`${warehouseName(sucursal)} el ${dmy(fecha)}`);
  }
  return faltan;
}

/** «A, B y C»; con más de `max`, «A, B y 9 más». */
export function enumera(xs: readonly string[], max = 5): string {
  const [dichos, resto] = xs.length > max ? [xs.slice(0, max), [`${n(xs.length - max)} más`]] : [xs.slice(0, -1), xs.slice(-1)];
  return dichos.length ? `${dichos.join(', ')} y ${resto[0]}` : resto[0] ?? '';
}

/** Un día con algo de más y algo de menos sale en los dos filtros, aunque su estado diga uno solo. */
export function pasaFiltro(r: Renglon, f: Filtro): boolean {
  if (!f) return true;
  if (f === 'de_mas') return r.dia.de_mas.tickets > 0;
  if (f === 'de_menos') return r.dia.de_menos.tickets > 0;
  if (f === 'revisar') return porRevisar(r.dia);
  return r.dia.estado === f;
}

/** El renglón de total. Una global que tomó tickets de dos días sale en dos renglones y su total se suma una vez. */
export function totales(rs: readonly Renglon[]): { tickets: number; esperan: number; fuera: number; total: number | null; de_mas: number; de_menos: number } {
  const globales = new Map<string, GlobalKeplerDto>();
  for (const r of rs) for (const g of r.dia.globales) globales.set(`${r.sucursal}|${g.folio}`, g);
  const suma = (de: (r: Renglon) => number): number => rs.reduce((x, r) => x + de(r), 0);
  return {
    tickets: suma((r) => r.tickets), esperan: suma((r) => r.esperan), fuera: suma((r) => r.fuera),
    total: globales.size ? totalGlobales([...globales.values()]) : sumaImportes(rs, (r) => r.total),
    de_mas: suma((r) => r.dia.de_mas.tickets), de_menos: suma((r) => r.dia.de_menos.tickets),
  };
}

/** Qué tiene de raro una timbrada. Nada y en estado `cuadra` = cuadra. */
export function revision(d: DiaFacturaGlobalDto): { texto: string; tono: 'danger' | 'warn' | 'secondary' }[] {
  const r: ReturnType<typeof revision> = [];
  if (d.de_mas.tickets) r.push({ texto: `${n(d.de_mas.tickets)} de más`, tono: 'danger' });
  if (d.de_menos.tickets) r.push({ texto: `${n(d.de_menos.tickets)} de menos`, tono: 'danger' });
  if (d.difiere === null) r.push({ texto: 'Sin total', tono: 'warn' });
  else if (d.globales.length && !d.tomados.tickets) r.push({ texto: 'Sin renglones', tono: 'warn' });
  else if (d.difiere) r.push({ texto: `Difiere ${money(Math.abs(d.difiere))}`, tono: 'warn' });
  if (d.esperan.tickets) r.push({ texto: 'Falta un corte', tono: 'warn' });
  if (d.globales.some((g) => !g.uuid)) r.push({ texto: 'Sin XML', tono: 'secondary' });
  return r;
}

/** Cuánto lleva esperando, contado desde el día siguiente a la venta (la global se timbra al día siguiente). */
export function atraso(fecha: string, hoy: string): string {
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${fecha}T12:00:00Z`)) / 86_400_000);
  return dias > 1 ? `hace ${dias} días` : '';
}

export const diaLargo = (f: string): string => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Qué universo es el del Excel: la sucursal, el filtro, lo buscado y cuántas de cuántas. */
export function universo(x: { suc: string; filtro: Filtro; q: string; visibles: number; todas: number }): string {
  return [x.suc ? warehouseName(x.suc) : 'todas tus sucursales', FILTRO_EN_PALABRAS[x.filtro], x.q ? `«${x.q}»` : '',
    x.visibles === x.todas ? '' : `${n(x.visibles)} de ${n(x.todas)}`].filter(Boolean).join(', ');
}

// ── El detalle de un día ────────────────────────────────────────────────────────────────────────────────────────

export type Grupo = 'mas' | 'menos' | 'entraron' | 'deben' | 'esperan' | 'fuera';
const TITULOS: Record<Grupo, string> = {
  mas: 'De más', menos: 'De menos', entraron: 'Entraron', deben: 'Deben entrar', esperan: 'Esperan su corte', fuera: 'Ya con factura',
};

/** Un ticket en uno de los grupos: cuánto de él cuenta ahí y por qué. */
export interface RenglonTicket { documento: string; caja: number; importe: number; motivo: string; papeles: string; globales: string }

const lista = (xs: readonly string[]): string => xs.join(', ');

function motivoFuera(t: TicketFacturaGlobalDto): [string, string] {
  if (t.fuera === 'devuelto') return ['Tuvo devolución', lista([...t.facturas, ...t.devoluciones])];
  return [t.fuera === 'facturado' ? 'Ya tiene factura' : 'Una parte ya tiene factura', lista(t.facturas)];
}

/** Los tickets de un grupo. La suma de cada grupo es la cifra del día: el ticket partido sale en los dos, con su parte. */
export function ticketsDelGrupo(ts: readonly TicketFacturaGlobalDto[], g: Grupo): RenglonTicket[] {
  const de = (t: TicketFacturaGlobalDto, importe: number, motivo: string, papeles: string): RenglonTicket => ({
    documento: t.documento, caja: t.caja, importe: pesos(importe), motivo, papeles, globales: lista(t.globales),
  });
  const resto = (t: TicketFacturaGlobalDto): RenglonTicket => de(t, t.total - t.cubierto, t.cubierto > 0 ? 'El resto ya tiene factura' : '', t.cubierto > 0 ? lista(t.facturas) : '');
  switch (g) {
    case 'mas':
      return ts.filter((t) => t.de_mas > 0).map((t) => de(t, t.de_mas, t.devoluciones.length ? 'Tuvo devolución y ya tenía factura'
        : t.facturas.length ? 'Ya tenía factura' : t.globales.length > 1 ? 'Está en dos globales' : 'Está repetido en la global', lista([...t.facturas, ...t.devoluciones])));
    case 'menos':
      return ts.filter((t) => t.de_menos > 0).map((t) => de(t, t.de_menos, t.tomado > 0 ? 'Entró sólo una parte' : 'No entró', ''));
    case 'entraron':
      return ts.filter((t) => t.globales.length > 0).map((t) => de(t, t.tomado, t.tomado < t.total ? 'Entró una parte' : '', t.tomado < t.total ? lista(t.facturas) : ''));
    case 'fuera':
      return ts.filter((t) => t.fuera === 'facturado' || t.fuera === 'devuelto' || t.cubierto > 0)
        .map((t) => de(t, t.fuera === 'facturado' || t.fuera === 'devuelto' ? t.total : t.cubierto, ...motivoFuera(t)));
    case 'esperan':
      return ts.filter((t) => t.fuera === 'sin_corte').map(resto);
    default:
      return ts.filter((t) => t.fuera === null).map(resto);
  }
}

export const camposDelTicket = (t: RenglonTicket): string[] => [t.documento, `caja ${t.caja}`, t.motivo, t.papeles, money(t.importe), String(t.importe)];

/** Los grupos que tienen algo, en el orden en que se revisan: primero lo que está mal. Ya timbrada, se ve lo que entró. */
export function gruposDelDia(d: DiaFacturaGlobalDetalleDto): { grupo: Grupo; titulo: string; n: number }[] {
  const grupos: Grupo[] = d.dia?.tomados.tickets ? ['mas', 'menos', 'entraron', 'esperan', 'fuera'] : ['deben', 'esperan', 'fuera'];
  return grupos.map((grupo) => ({ grupo, titulo: TITULOS[grupo], n: ticketsDelGrupo(d.tickets, grupo).length })).filter((x) => x.n > 0);
}

/** La lectura de la cifra grande, en una línea (Q.2). */
export function lectura(d: DiaFacturaGlobalDto): string {
  if (!d.globales.length) {
    const partes = [d.fuera.importe ? `${money(d.fuera.importe)} ya tienen factura` : '', d.esperan.importe ? `${money(d.esperan.importe)} esperan su corte` : ''].filter(Boolean);
    return partes.length ? `De ${money(d.vendidos.importe)} vendidos de contado, ${partes.join(' y ')}.` : 'Es toda la venta de contado del día.';
  }
  if (!d.tomados.tickets) return 'Sus renglones no han llegado a la Suite: todavía no se sabe qué tickets lleva.';
  const suman = `Sus tickets de este día suman ${money(d.tomados.importe)}`;
  if (d.difiere === null) return `${suman}.`;
  if (d.difiere) return `${suman}: la factura lleva ${money(Math.abs(d.difiere))} ${d.difiere > 0 ? 'más' : 'menos'}.`;
  return totalGlobales(d.globales) === d.tomados.importe ? 'Es lo que suman sus tickets de este día.' : `${suman}; lo demás es el redondeo de impuestos.`;
}

const cajasAbiertas = (d: DiaFacturaGlobalDetalleDto): string => {
  const abiertas = [...new Set(d.cajas.filter((c) => !c.cerrada).map((c) => c.caja))];
  return abiertas.length === 1 ? `la caja ${abiertas[0]}` : `las cajas ${enumera(abiertas.map(String), 10)}`;
};

/** Qué sigue: lo que hace la persona ahora. `null` = nada (cuadra, o lo dice el grupo que está mal). */
export function queSigue(d: DiaFacturaGlobalDetalleDto): string | null {
  const dia = d.dia;
  if (!dia) return null;
  if (dia.globales.length) {
    if (!dia.tomados.tickets) return 'Ya está timbrada: no la timbres otra vez.';
    if (dia.estado === 'difiere') return 'Revisa en Kepler qué lleva la factura: puede traer tickets de otro día o que no son de contado.';
    if (dia.esperan.tickets) return `Falta cerrar ${cajasAbiertas(d)}: sus tickets no están en esta factura.`;
    return null;
  }
  if (dia.estado === 'falta_corte') return `Falta cerrar ${cajasAbiertas(d)}. Después se timbra en Kepler.`;
  if (dia.estado !== 'por_timbrar') return null;
  const devueltos = d.tickets.filter((t) => t.fuera === 'devuelto').map((t) => t.documento);
  return `Tímbrala en Kepler con los tickets del ${dmy(dia.fecha)}.${devueltos.length
    ? ` Deja en «N» ${enumera(devueltos)}: ${devueltos.length === 1 ? 'tuvo devolución y ya tiene' : 'tuvieron devolución y ya tienen'} factura.` : ''}`;
}
