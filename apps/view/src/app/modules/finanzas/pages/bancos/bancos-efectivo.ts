import { warehouseName, type DepositoEfectivoDto, type DiaEfectivoDto, type EfectivoTiendaDto } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CB.132.1]` Bancos › Contra Kepler › **Efectivo de tienda**: la lógica de la vista, pura (se prueba sin Angular).
 * Ficha: FASE_CB_ANEXO_EFECTIVO_DE_TIENDA_2026-12-09.md §8 (D1 pestaña nueva, D2 ventana de 7 días).
 */

export type VistaEfectivo = 'con_llave' | 'sin_llave';
export type Tono = 'ok' | 'bad' | 'muted';

/** La sucursal por su nombre (nunca «05»). */
export const sucursal = (codigo: string): string => warehouseName(codigo);

const dinero = (n: number): string => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `2026-12-11` → `11 dic`. */
export const diaCorto = (f: string): string => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ''}`;
const pesos = (n: number): string[] => [n.toFixed(2), String(Math.round(n))];

/** Con llave, si hay alguno; si no, los que no la traen (es lo único con contenido). */
export function vistaPorDefecto(d: EfectivoTiendaDto): VistaEfectivo {
  return d.resumen.con_llave ? 'con_llave' : 'sin_llave';
}

/** Lo que dice el cobro de la tienda sobre un depósito con llave, en palabras. */
export function testigoEnPalabras(x: DepositoEfectivoDto): { texto: string; tono: Tono } {
  if (!x.llave) return { texto: '—', tono: 'muted' };
  if (x.testigo) {
    if (x.testigo.coincide) return { texto: `La tienda lo cobró igual (${x.testigo.folio})`, tono: 'ok' };
    const dias = x.testigo.dias_venta.map(diaCorto).join(', ') || 'sin corte';
    return { texto: `La tienda lo cobró en ${sucursal(x.testigo.sucursal)}, venta ${dias} (${x.testigo.folio})`, tono: 'bad' };
  }
  if (!x.cobros_candidatos) return { texto: 'La tienda todavía no lo cobra en Kepler', tono: 'muted' };
  return { texto: `${x.cobros_candidatos} cobros de la tienda por ese importe`, tono: 'muted' };
}

/** Un día de venta contra su arqueo, en palabras. */
export function diaEnPalabras(x: DiaEfectivoDto): { texto: string; tono: Tono } {
  if (x.efectivo_arqueo === null || x.diferencia === null) return { texto: 'El arqueo no tiene ese día', tono: 'bad' };
  if (Math.round(x.diferencia * 100) === 0) return { texto: 'Cuadra con el arqueo', tono: 'ok' };
  return x.diferencia > 0
    ? { texto: `Depositó ${dinero(x.diferencia)} más que el arqueo`, tono: 'bad' }
    : { texto: `Faltan ${dinero(-x.diferencia)} por depositar`, tono: 'bad' };
}

/** Los días de venta que no son el efectivo de su arqueo: van arriba. */
export function diasQueNoCuadran(d: EfectivoTiendaDto): DiaEfectivoDto[] {
  return d.dias.filter((x) => diaEnPalabras(x).tono === 'bad');
}

/** Los depósitos con llave cuyo cobro de la tienda dice otra sucursal u otro día: van arriba. */
export function testigosQueNoCoinciden(d: EfectivoTiendaDto): DepositoEfectivoDto[] {
  return d.depositos.filter((x) => x.llave && x.testigo && !x.testigo.coincide);
}

export function cifras(d: EfectivoTiendaDto): MetricStripItem[] {
  const r = d.resumen;
  return [
    { label: 'Depósitos en efectivo', format: 'number', value: r.depositos, sub: `${dinero(r.importe)} con impuestos` },
    { label: 'Con la referencia de la tienda', format: 'number', value: r.con_llave, sub: `${dinero(r.importe_con_llave)} con impuestos`,
      drill: 'con_llave', drillLabel: 'Ver los depósitos con referencia' },
    { label: 'Sin referencia', format: 'number', tone: 'muted', value: r.depositos - r.con_llave, sub: 'no se sabe de qué tienda son',
      drill: 'sin_llave', drillLabel: 'Ver los depósitos sin referencia' },
  ];
}

/** La lista: vista + búsqueda (sucursal, banco, importe, fecha, concepto), lo más nuevo primero. */
export function filasDepositos(d: EfectivoTiendaDto, v: VistaEfectivo, busqueda: string): DepositoEfectivoDto[] {
  return d.depositos
    .filter((x) => (v === 'con_llave' ? !!x.llave : !x.llave))
    .filter((x) => coincideBusqueda(busqueda, x.banco, x.cuenta, x.concepto, x.fecha_banco, ...pesos(x.importe_con_impuestos),
      ...(x.llave ? [sucursal(x.llave.sucursal), x.llave.texto, x.llave.dia_venta] : [])))
    .sort((a, b) => b.fecha_banco.localeCompare(a.fecha_banco) || b.importe_con_impuestos - a.importe_con_impuestos);
}

/** La lectura de arriba: cuántos depósitos dicen de qué tienda son. */
export function respuesta(d: EfectivoTiendaDto): string {
  const r = d.resumen;
  if (!r.depositos) return 'El banco no muestra depósitos en efectivo en este mes';
  if (!r.con_llave) return 'Ningún depósito trae todavía la referencia de la tienda';
  return `${r.con_llave} de ${r.depositos} depósitos dicen de qué tienda y de qué día son`;
}
