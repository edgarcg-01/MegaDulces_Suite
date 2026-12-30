import {
  warehouseName, type DiaFacturaGlobalDetalleDto, type DiaFacturaGlobalDto, type EstadoDiaFacturaGlobal, type GlobalKeplerDto, type TicketFacturaGlobalDto,
} from '@megadulces/contracts';

import { capturaDe, etapaDe, type Accion, type Etapa, type Pedidos } from './factura-global-pedidos.shared';
import { dmy, money } from './finanzas-format';
import { sumaImportes } from './tickets-sin-factura.shared';

/**
 * `[CSU.GL.1]` Lo que pinta la pestaña «Factura global» (anexo TF §8i), sin Angular: renglones, filtros, totales y textos.
 * `[CSU.GL.4]` Los pedidos que se hicieron desde aquí llegan aparte y cambian en qué lista va el día.
 * `[CSU.GL.6.3]` En una sucursal que timbra por semana, el renglón es la semana (`semana`): los textos lo dicen, y los de un día
 * quedan como estaban.
 */

export type Vista = 'pend' | 'hist';
export type Filtro = '' | 'por_timbrar' | 'falta_corte' | 'semana_abierta' | 'por_confirmar' | 'cuadra' | 'de_mas' | 'de_menos' | 'revisar';
export const FILTROS: Record<Vista, readonly Filtro[]> = {
  pend: ['por_timbrar', 'falta_corte', 'semana_abierta', 'por_confirmar'], hist: ['cuadra', 'de_mas', 'de_menos', 'revisar'],
};
export const ESTADOS: Record<EstadoDiaFacturaGlobal, string> = {
  por_timbrar: 'Lista para timbrar', falta_corte: 'Falta un corte', sin_venta: 'Nada que timbrar', cuadra: 'Cuadra', de_mas: 'De más', de_menos: 'De menos', difiere: 'Difiere',
  semana_abierta: 'Semana abierta',
};
export const ETAPAS: Record<Exclude<Etapa, null>, string> = { por_confirmar: 'Por confirmar', timbrando: 'Timbrando', recien: 'Recién timbrada' };
const FILTRO_EN_PALABRAS: Record<Filtro, string> = {
  '': '', por_timbrar: 'listas para timbrar', falta_corte: 'falta un corte', semana_abierta: 'semana abierta', por_confirmar: 'por confirmar', cuadra: 'cuadran', de_mas: 'con tickets de más', de_menos: 'con tickets de menos', revisar: 'otras por revisar',
};

/** Un día de una sucursal, con lo que la tabla ordena. `total` es `null` si a la global le falta su cabecera. */
export interface Renglon {
  id: string; sucursal: string; nombre: string; fecha: string; tickets: number; esperan: number; fuera: number; total: number | null; folios: string;
  orden: number; capturada: string; dia: DiaFacturaGlobalDto; etapa: Etapa;
}

export const idDe = (d: { sucursal: string; fecha: string }): string => `${d.sucursal}|${d.fecha}`;
const masDias = (f: string, n: number): string => new Date(Date.parse(`${f}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** `[CSU.GL.6.3]` El día de venta del renglón, o su semana: «04/01/27 al 10/01/27». */
export const diasDeVenta = (d: Pick<DiaFacturaGlobalDto, 'fecha' | 'semana'>): string => (d.semana ? `${dmy(d.semana.desde)} al ${dmy(d.semana.hasta)}` : dmy(d.fecha));
/** `[CSU.GL.6.3]` El primer día en que se puede timbrar una semana: el siguiente a su cierre. */
export const seTimbraDesde = (s: { hasta: string }): string => masDias(s.hasta, 1);
/**
 * `[CSU.GL.6.3]` Si el renglón es el de esa sucursal y ese día: el mismo día, o la semana que lo contiene. Una liga que trae un día
 * a media semana abre su semana.
 */
export const cubre = (d: Pick<DiaFacturaGlobalDto, 'sucursal' | 'fecha' | 'semana'>, a: { sucursal: string; fecha: string }): boolean =>
  d.sucursal === a.sucursal && (d.fecha === a.fecha || (!!d.semana && d.semana.desde <= a.fecha && a.fecha <= d.semana.hasta));
export const DIAS_MAXIMOS = 31;

const pesos = (c: number): number => Math.round(c * 100) / 100;
const n = (x: number): string => x.toLocaleString('es-MX');

/** Timbrada y sin nada de más ni de menos, pero que todavía no cuadra: la factura difiere o una caja no ha cerrado. */
const porRevisar = (d: DiaFacturaGlobalDto): boolean => d.globales.length > 0 && (d.estado === 'difiere' || d.estado === 'falta_corte');

const SIN_PEDIDOS: Pedidos = new Map();
const PRIMERO: Record<string, number> = { por_confirmar: -2, timbrando: -1 };

function renglon(d: DiaFacturaGlobalDto, pedidos: Pedidos, ahora: number): Renglon {
  const g = d.globales;
  const p = pedidos.get(idDe(d));
  const etapa = etapaDe(d, p, ahora);
  const base = { id: idDe(d), sucursal: d.sucursal, nombre: warehouseName(d.sucursal), fecha: d.fecha, esperan: d.esperan.tickets, fuera: d.fuera.tickets, dia: d, etapa };
  // Su factura no ha llegado: lo que se sabe es lo que Kepler contestó al hacerla.
  if (p && etapa === 'recien') return { ...base, tickets: p.tickets, total: p.total, folios: p.folio ?? '', orden: 0, capturada: capturaDe(p) };
  return {
    ...base,
    tickets: g.length ? d.tomados.tickets : d.deben.tickets,
    total: g.length ? totalGlobales(g) : d.deben.importe,
    folios: g.map((x) => x.folio).join(', '),
    // Por timbrar: primero lo que hay que confirmar, luego lo que ya se puede y, al final, la semana que no ha cerrado. Timbradas: lo
    // que sobra, lo que falta y lo demás por revisar.
    orden: g.length ? -(d.de_mas.tickets * 1e6 + d.de_menos.tickets * 10 + (porRevisar(d) || etapa ? 1 : 0))
      : etapa ? PRIMERO[etapa] : d.estado === 'por_timbrar' ? 0 : d.estado === 'semana_abierta' ? 2 : 1,
    capturada: g.map((x) => `${x.capturada ?? ''} ${x.hora ?? ''}`).sort().at(-1)?.trim() ?? '',
  };
}

export const totalGlobales = (g: readonly GlobalKeplerDto[]): number | null => (g.some((x) => x.total === null) ? null : sumaImportes(g, (x) => x.total));

/** Los días sin global con algo que entra: lo que hay que confirmar, lo que se está timbrando, lo que ya se puede y, de eso, lo más viejo. */
export const porTimbrar = (ds: readonly DiaFacturaGlobalDto[], pedidos: Pedidos = SIN_PEDIDOS, ahora = 0): Renglon[] => ds
  .filter((d) => d.globales.length === 0).map((d) => renglon(d, pedidos, ahora))
  .filter((r) => r.etapa !== 'recien' && (r.etapa !== null || r.dia.estado !== 'sin_venta'))
  .sort((a, b) => a.orden - b.orden || a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre, 'es'));

/** Los días con global (o recién timbrados desde aquí), del más nuevo al más viejo. */
export const timbradas = (ds: readonly DiaFacturaGlobalDto[], pedidos: Pedidos = SIN_PEDIDOS, ahora = 0): Renglon[] => ds
  .map((d) => renglon(d, pedidos, ahora)).filter((r) => r.dia.globales.length > 0 || r.etapa === 'recien')
  .sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre, 'es'));

/** Los días en los que no hay nada que timbrar: todo su contado ya tiene factura. Se cuentan, para que la lista no los calle. */
export const sinNada = (ds: readonly DiaFacturaGlobalDto[], pedidos: Pedidos = SIN_PEDIDOS, ahora = 0): number => ds
  .filter((d) => d.estado === 'sin_venta' && !etapaDe(d, pedidos.get(idDe(d)), ahora)).length;

/**
 * Las sucursales y días del periodo de los que no llegó ni un ticket. Casi nunca pasa (medido: 0 en 29 días de las 8), así
 * que se dice: o no abrió, o su venta no ha llegado a la Suite.
 */
export function sinVenta(ds: readonly DiaFacturaGlobalDto[], sucursales: readonly string[], p: { from: string; to: string }): string[] {
  // `[CSU.GL.6.3]` Un renglón de semana cubre sus días hasta el último leído; si a uno le faltó venta, lo dice su panel, día por día.
  const hay = new Set(ds.flatMap((d) => {
    if (!d.semana) return [idDe(d)];
    const dias: string[] = [];
    for (let f = d.semana.desde; f <= d.fecha; f = masDias(f, 1)) dias.push(idDe({ sucursal: d.sucursal, fecha: f }));
    return dias;
  }));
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
  if (f === 'revisar') return porRevisar(r.dia) || r.etapa === 'por_confirmar';
  if (f === 'por_confirmar') return r.etapa === f;
  return !r.etapa && r.dia.estado === f;
}

/** El renglón de total. Una global que tomó tickets de dos días sale en dos renglones y su total se suma una vez. */
export function totales(rs: readonly Renglon[]): { tickets: number; esperan: number; fuera: number; total: number | null; de_mas: number; de_menos: number } {
  const globales = new Map<string, GlobalKeplerDto>();
  for (const r of rs) for (const g of r.dia.globales) globales.set(`${r.sucursal}|${g.folio}`, g);
  const suma = (de: (r: Renglon) => number): number => rs.reduce((x, r) => x + de(r), 0);
  const llegadas = totalGlobales([...globales.values()]);
  const recien = sumaImportes(rs.filter((r) => r.etapa === 'recien'), (r) => r.total);
  return {
    tickets: suma((r) => r.tickets), esperan: suma((r) => r.esperan), fuera: suma((r) => r.fuera),
    total: globales.size ? (llegadas === null ? null : pesos(llegadas + recien)) : sumaImportes(rs, (r) => r.total),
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

/** En qué va el renglón, en palabras, para el Excel. */
export const estadoEnPalabras = (r: Renglon): string => (r.etapa ? ETAPAS[r.etapa] : ESTADOS[r.dia.estado]);

/** Cuánto lleva esperando, contado desde el día siguiente a la venta (la global se timbra al día siguiente). */
export function atraso(fecha: string, hoy: string): string {
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${fecha}T12:00:00Z`)) / 86_400_000);
  return dias > 1 ? `hace ${dias} días` : '';
}

export const diaLargo = (f: string): string => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
/** `[CSU.GL.6.3]` «lunes». */
export const nombreDelDia = (f: string): string => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-MX', { weekday: 'long', timeZone: 'UTC' });
export const conMayuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * `[CSU.GL.6.3]` De qué venta se habla: «venta del lunes, 4 de enero», o «semana del lunes, 4 de enero al domingo, 10 de enero» si es
 * una semana (un renglón con `semana`, o un pedido con `desde`).
 */
export function ventaDe(x: { fecha: string; desde?: string; semana?: { desde: string; hasta: string } }): string {
  const s = x.semana ?? (x.desde ? { desde: x.desde, hasta: x.fecha } : null);
  return s ? `semana del ${diaLargo(s.desde)} al ${diaLargo(s.hasta)}` : `venta del ${diaLargo(x.fecha)}`;
}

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

/** Un ticket en uno de los grupos: cuánto de él cuenta ahí y por qué. `[CSU.GL.6.3]` `fecha`: en una semana, su día. */
export interface RenglonTicket { documento: string; caja: number; fecha?: string; importe: number; motivo: string; papeles: string; globales: string }

const lista = (xs: readonly string[]): string => xs.join(', ');

function motivoFuera(t: TicketFacturaGlobalDto): [string, string] {
  if (t.fuera === 'devuelto') return ['Tuvo devolución', lista([...t.facturas, ...t.devoluciones])];
  return [t.fuera === 'facturado' ? 'Ya tiene factura' : 'Una parte ya tiene factura', lista(t.facturas)];
}

/** Los tickets de un grupo. La suma de cada grupo es la cifra del día: el ticket partido sale en los dos, con su parte. */
export function ticketsDelGrupo(ts: readonly TicketFacturaGlobalDto[], g: Grupo): RenglonTicket[] {
  const de = (t: TicketFacturaGlobalDto, importe: number, motivo: string, papeles: string): RenglonTicket => ({
    documento: t.documento, caja: t.caja, ...(t.fecha ? { fecha: t.fecha } : {}), importe: pesos(importe), motivo, papeles, globales: lista(t.globales),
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

export const camposDelTicket = (t: RenglonTicket): string[] =>
  [t.documento, `caja ${t.caja}`, ...(t.fecha ? [dmy(t.fecha)] : []), t.motivo, t.papeles, money(t.importe), String(t.importe)];

/** Los grupos que tienen algo, en el orden en que se revisan: primero lo que está mal. Ya timbrada, se ve lo que entró. */
export function gruposDelDia(d: DiaFacturaGlobalDetalleDto): { grupo: Grupo; titulo: string; n: number }[] {
  const grupos: Grupo[] = d.dia?.tomados.tickets ? ['mas', 'menos', 'entraron', 'esperan', 'fuera'] : ['deben', 'esperan', 'fuera'];
  return grupos.map((grupo) => ({ grupo, titulo: TITULOS[grupo], n: ticketsDelGrupo(d.tickets, grupo).length })).filter((x) => x.n > 0);
}

/** La lectura de la cifra grande, en una línea (Q.2). */
export function lectura(d: DiaFacturaGlobalDto): string {
  const abierta = d.estado === 'semana_abierta' ? ', hasta ayer' : '';
  if (!d.globales.length) {
    const partes = [d.fuera.importe ? `${money(d.fuera.importe)} ya tienen factura` : '', d.esperan.importe ? `${money(d.esperan.importe)} esperan su corte` : ''].filter(Boolean);
    return partes.length ? `De ${money(d.vendidos.importe)} vendidos de contado${abierta}, ${partes.join(' y ')}.`
      : d.semana ? `Es toda la venta de contado de la semana${abierta}.` : 'Es toda la venta de contado del día.';
  }
  if (!d.tomados.tickets) return 'Sus renglones no han llegado a la Suite: todavía no se sabe qué tickets lleva.';
  const suman = `Sus tickets de ${d.semana ? 'esta semana' : 'este día'} suman ${money(d.tomados.importe)}`;
  if (d.difiere === null) return `${suman}.`;
  if (d.difiere) return `${suman}: la factura lleva ${money(Math.abs(d.difiere))} ${d.difiere > 0 ? 'más' : 'menos'}.`;
  return totalGlobales(d.globales) === d.tomados.importe ? `Es lo que suman sus tickets de ${d.semana ? 'esta semana' : 'este día'}.` : `${suman}; lo demás es el redondeo de impuestos.`;
}

const cajasAbiertas = (d: DiaFacturaGlobalDetalleDto): string => {
  // `[CSU.GL.6.3]` En una semana, cada caja dice de qué día es su turno.
  const abiertas = [...new Set(d.cajas.filter((c) => !c.cerrada).map((c) => (c.fecha ? `${c.caja} del ${dmy(c.fecha)}` : String(c.caja))))];
  return abiertas.length === 1 ? `la caja ${abiertas[0]}` : `las cajas ${enumera(abiertas, 10)}`;
};

const ANTES_DE_KEPLER: Partial<Record<Exclude<Accion, null>, string>> = {
  tarde: 'Esta venta ya no se puede timbrar desde aquí. ', tope: 'Esta sucursal ya llegó a las que se pueden timbrar hoy desde aquí. ',
};

/**
 * Qué sigue: lo que hace la persona ahora. `null` = nada (cuadra, lo dice el grupo que está mal, o el botón está a la vista).
 * `accion` es lo que ofrece el panel: sin sucursal encendida, se timbra en Kepler.
 */
export function queSigue(d: DiaFacturaGlobalDetalleDto, accion: Accion = 'kepler'): string | null {
  const dia = d.dia;
  if (!dia) return null;
  if (dia.globales.length) {
    if (!dia.tomados.tickets) return 'Ya está timbrada: no la timbres otra vez.';
    if (dia.estado === 'difiere') return 'Revisa en Kepler qué lleva la factura: puede traer tickets de otro día o que no son de contado.';
    if (dia.esperan.tickets) return `Falta cerrar ${cajasAbiertas(d)}: sus tickets no están en esta factura.`;
    return null;
  }
  if (accion === 'timbrando' || accion === 'por_confirmar' || accion === 'recien') return null;
  if (dia.estado === 'semana_abierta' && dia.semana) {
    return `La semana cierra el ${diaLargo(dia.semana.hasta)}. Se timbra a partir del ${diaLargo(seTimbraDesde(dia.semana))}, con todos sus días.`;
  }
  if (dia.estado === 'falta_corte') return `Falta cerrar ${cajasAbiertas(d)}. Después se timbra${accion === 'kepler' ? ' en Kepler' : ''}.`;
  if (dia.estado !== 'por_timbrar' || accion === 'timbrar' || accion === null) return null;
  if (accion === 'contabilidad') return 'La timbra Contabilidad desde aquí.';
  const devueltos = d.tickets.filter((t) => t.fuera === 'devuelto').map((t) => t.documento);
  const cuales = dia.semana ? `como semanal, con los tickets del ${dmy(dia.semana.desde)} al ${dmy(dia.semana.hasta)}` : `con los tickets del ${dmy(dia.fecha)}`;
  return `${ANTES_DE_KEPLER[accion] ?? ''}Tímbrala en Kepler ${cuales}.${devueltos.length
    ? ` Deja en «N» ${enumera(devueltos)}: ${devueltos.length === 1 ? 'tuvo devolución y ya tiene' : 'tuvieron devolución y ya tienen'} factura.` : ''}`;
}
