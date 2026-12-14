import { warehouseName, type CobroClienteDto, type CobrosClientesDto, type MotivoCobroAManoDto } from '@megadulces/contracts';
import { coincideBusqueda } from '@megadulces/ui-web';

import type { MetricStripItem } from '../../../../shared/components/metric-strip/metric-strip.component';

/**
 * `[CAU.1.4]` Bancos › Contra Kepler › **Cobros de clientes**: la lógica de la vista, pura (se prueba sin Angular).
 * Ficha: FASE_CC_COMPROBANTES_COBRANZA.md «CC.38 · La pantalla» y FASE_CAU_COBRANZA_AUTOMATICA.md R1. En R1 es la
 * semana EN SOMBRA: la Suite dice qué registraría y, al lado, lo que la persona ya tecleó en Kepler. No escribe.
 */

export type VistaCobros = 'lista' | 'a_mano';
export type Tono = 'ok' | 'bad' | 'muted';

/** La sucursal por su nombre (nunca «06»). */
export const sucursal = (codigo: string): string => warehouseName(codigo);

const dinero = (n: number): string => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(n);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
/** `2026-12-11` → `11 dic`. */
export const diaCorto = (f: string): string => `${Number(f.slice(8, 10))} ${MESES[Number(f.slice(5, 7)) - 1] ?? ''}`;
const pesos = (n: number): string[] => [n.toFixed(2), String(Math.round(n))];

/** El cliente por su nombre; sin nombre en la ficha, su clave (es lo único que hay, y se dice que es una clave). */
export function clienteEnPalabras(x: { cliente: string | null; cliente_nombre: string | null }): string {
  if (x.cliente_nombre) return x.cliente_nombre;
  return x.cliente ? `Cliente ${x.cliente} (sin nombre en Kepler)` : 'Sin cliente';
}

/** Cómo se reconoció al cliente, en palabras. */
export function porEnPalabras(x: CobroClienteDto): string {
  if (x.por === 'codigo') return 'por la referencia del depósito';
  if (x.por === 'rfc') return 'por el RFC de quien transfirió';
  return '';
}

export function formaDePago(f: string | null): string {
  return f === '01' ? 'Efectivo' : f === '03' ? 'Transferencia' : '—';
}

/** Por qué un depósito va a mano: la pregunta que contesta la persona. */
export const MOTIVO: Record<MotivoCobroAManoDto, string> = {
  sin_referencia: 'No trae clave ni RFC',
  varios_codigos: 'Trae claves de varios clientes',
  codigo_desconocido: 'La clave no es de ningún cliente',
  rfc_no_identifica: 'El RFC no es de ningún cliente',
  sin_factura_exacta: 'Ninguna factura debe ese importe exacto',
  varias_facturas_exactas: 'Varias facturas deben ese importe',
  varias_cuentas: 'El RFC es de varias cuentas',
  forma_de_pago_desconocida: 'El banco no dice si fue efectivo o transferencia',
  importe_invalido: 'Importe que no se puede leer',
};

/** Lo que dice Kepler de una propuesta (el testigo de la semana en sombra), en palabras. */
export function testigoEnPalabras(x: CobroClienteDto): { texto: string; tono: Tono } {
  const k = x.cobro_kepler;
  switch (x.testigo) {
    case 'coincide': return { texto: `Ya registrado igual en Kepler${k ? ` (${k.folio})` : ''}`, tono: 'ok' };
    case 'otra_factura': return { texto: `Kepler lo aplicó a otra factura${k?.facturas.length ? ` (${k.facturas.join(', ')})` : ''}`, tono: 'bad' };
    case 'otro_cliente': return { texto: `Kepler lo registró a otro cliente${k ? ` (${k.cliente})` : ''}`, tono: 'bad' };
    case 'sin_cobro': return { texto: 'Nadie lo ha registrado en Kepler', tono: 'muted' };
    default: return { texto: '—', tono: 'muted' };
  }
}

/** Los listos cuya propuesta NO es lo que tecleó la persona: el dato de la semana en sombra, va arriba. */
export function noCoinciden(d: CobrosClientesDto): CobroClienteDto[] {
  return d.renglones.filter((x) => x.estado === 'lista' && (x.testigo === 'otra_factura' || x.testigo === 'otro_cliente'));
}

const sinReferencia = (d: CobrosClientesDto): number => d.resumen.a_mano.sin_referencia ?? 0;
const aManoVisibles = (d: CobrosClientesDto): number => d.renglones.filter((x) => x.estado === 'a_mano').length;

export function vistaPorDefecto(d: CobrosClientesDto): VistaCobros {
  return d.resumen.listas ? 'lista' : 'a_mano';
}

export function cifras(d: CobrosClientesDto): MetricStripItem[] {
  const t = d.resumen.testigo;
  return [
    { label: 'Se registrarían solos', format: 'number', value: d.resumen.listas,
      sub: `${t.coincide} ya registrados igual en Kepler`, drill: 'lista', drillLabel: 'Ver los que se registrarían solos' },
    { label: 'A mano, con algo que leer', format: 'number', value: aManoVisibles(d), tone: 'muted',
      sub: 'traen clave o RFC, falta decidir', drill: 'a_mano', drillLabel: 'Ver los depósitos que van a mano' },
  ];
}

/** El orden: en «listos», lo que no coincide con Kepler, luego lo que nadie ha registrado, luego lo ya igual. */
const PESO: Record<string, number> = { otra_factura: 0, otro_cliente: 0, sin_cobro: 1, coincide: 2 };

/** La lista: vista + búsqueda (cliente, clave, importe, fecha, factura, folio de Kepler, texto del banco). */
export function filas(d: CobrosClientesDto, v: VistaCobros, busqueda: string): CobroClienteDto[] {
  return d.renglones
    .filter((x) => x.estado === v)
    .filter((x) => coincideBusqueda(busqueda, x.fecha_banco, x.evidencia, ...pesos(x.importe), x.factura?.folio, x.cobro_kepler?.folio,
      ...x.cuentas.flatMap((c) => [c.cliente, c.nombre, sucursal(c.sucursal)])))
    .sort((a, b) => (PESO[a.testigo ?? ''] ?? 3) - (PESO[b.testigo ?? ''] ?? 3)
      || b.fecha_banco.localeCompare(a.fecha_banco) || b.importe - a.importe);
}

/** La lectura de arriba: de los depósitos del periodo, cuántos saldría registrar solos y si Kepler dice lo mismo. */
export function respuesta(d: CobrosClientesDto): string {
  if (!d.depositos) return 'El banco no muestra depósitos en este periodo';
  const l = d.resumen.listas;
  if (!l) return `Ninguno de los ${d.depositos} depósitos se registraría solo`;
  const mal = noCoinciden(d).length;
  const base = `${l} de ${d.depositos} depósitos se registrarían solos`;
  return mal ? `${base}; en ${mal} Kepler dice otra cosa` : `${base}, y Kepler no dice otra cosa en ninguno`;
}

/** Lo que no se muestra, dicho: los depósitos sin clave ni RFC (la mayoría) no tienen nada que leer aquí. */
export function sinReferenciaEnPalabras(d: CobrosClientesDto): string {
  const n = sinReferencia(d);
  return n ? `${n} depósitos no traen clave ni RFC: no se muestran aquí (están en Ingresos y egresos)` : '';
}

export function importeConImpuestos(n: number): string {
  return `${dinero(n)} con impuestos`;
}
