import type { ChecadoContenido, ChecadoEtiquetaCJ, EmbarqueBultoTipo } from '@megadulces/contracts';
import { bultosDelPedido } from './embarque-carga.reglas';

/**
 * `[GP.ST.11]` Qué lleva un bulto, decidido sin base: el servicio lee las etiquetas de cerradas (en el MISMO orden
 * en que las imprime el checado) y las cajas P cerradas con su contenido, y aquí se escoge la del número escaneado.
 */

export interface CajaPConContenido {
  numero: number;
  renglones: ChecadoContenido[];
}

export type ContenidoDeBulto =
  | { ok: true; etiqueta: string; renglones: ChecadoContenido[] }
  | { ok: false; motivo: string };

export function contenidoDeBulto(
  orderCode: string,
  tipo: EmbarqueBultoTipo,
  numero: number,
  cerradas: readonly ChecadoEtiquetaCJ[],
  cajasP: readonly CajaPConContenido[],
): ContenidoDeBulto {
  // La etiqueta «n/N» se numera igual que en la carga (cerradas primero, cajas P al final).
  const bultos = bultosDelPedido(orderCode, cerradas.length, cajasP.map((c) => c.numero));
  const bulto = bultos.find((b) => b.tipo === tipo && b.numero === numero);
  if (tipo === 'C') {
    const e = cerradas.find((c) => c.n === numero);
    if (!e || !bulto) {
      return { ok: false, motivo: `${orderCode} no tiene la unidad cerrada ${numero}: el checado dio ${cerradas.length}.` };
    }
    return { ok: true, etiqueta: bulto.etiqueta, renglones: [{ sku: e.sku, producto: e.producto, unidad: e.unidad, cantidad: 1 }] };
  }
  const caja = cajasP.find((c) => c.numero === numero);
  if (!caja || !bulto) {
    return { ok: false, motivo: `${orderCode} no tiene la caja P${numero} cerrada.` };
  }
  return { ok: true, etiqueta: bulto.etiqueta, renglones: caja.renglones.filter((r) => r.cantidad > 0) };
}
