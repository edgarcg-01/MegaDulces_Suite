import type { VerificadorSnapshotItem } from './store.contract';

/**
 * `[PDV.AUT.5]` Precios al día por ticket (Edgar, 2026-12-21): «mientras todo esté sano debe tomar los precios del ODS;
 * cada ticket nuevo detectar los cambios de precios y sólo actualizar los que hayan cambiado».
 *
 * La huella de cada producto de la copia de precios, y la del catálogo entero. La calculan IGUAL el servidor y la caja
 * (por eso vive aquí): la caja manda la huella de su copia; si no coincide con la del servidor, compara producto por
 * producto y pide sólo los que cambiaron.
 *
 * La huella es del producto TAL COMO VIAJA (precios, factores, tasas, mayoreo, códigos, nombre, promoción), con el
 * proveedor por NOMBRE: `pv` es un índice en el diccionario de la descarga y se recorre cuando entra un proveedor nuevo,
 * así que por índice cambiarían cientos de huellas sin que cambie nada.
 *
 * FNV-1a de 32 bits: no es criptográfica ni lo necesita (nadie fabrica colisiones contra su propia caja); que un cambio
 * real choque con la huella anterior es 1 en 4 mil millones por producto.
 */
export function fnv1a(texto: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** La huella de un producto de la copia, con su proveedor por nombre. */
export function huellaDeProducto(it: VerificadorSnapshotItem, proveedores: readonly string[]): string {
  const { pv, ...resto } = it;
  const proveedor = pv === undefined ? '' : (proveedores[pv] ?? '');
  return fnv1a(JSON.stringify(resto) + '|' + proveedor).toString(36);
}

/** Clave del producto → su huella. */
export function huellasDelCatalogo(productos: readonly VerificadorSnapshotItem[], proveedores: readonly string[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const it of productos) if (it?.c) m.set(it.c, huellaDeProducto(it, proveedores));
  return m;
}

/** La huella del catálogo entero: no depende del orden en que vienen los productos. Lleva el total, para leerla. */
export function huellaDelCatalogo(huellas: ReadonlyMap<string, string>): string {
  const claves = [...huellas.keys()].sort();
  let s = '';
  for (const c of claves) s += c + ':' + huellas.get(c) + ';';
  return fnv1a(s).toString(36) + '-' + claves.length;
}

/** Las huellas por producto, compactas para viajar: «clave:huella;clave:huella». */
export function huellasEnTexto(huellas: ReadonlyMap<string, string>): string {
  return [...huellas].map(([c, h]) => c + ':' + h).join(';');
}

export function huellasDeTexto(texto: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const par of (texto || '').split(';')) {
    const i = par.indexOf(':');
    if (i > 0) m.set(par.slice(0, i), par.slice(i + 1));
  }
  return m;
}

/** Qué productos pedir (nuevos o con huella distinta) y cuáles ya no están en el servidor. */
export function cambiosDelCatalogo(local: ReadonlyMap<string, string>, servidor: ReadonlyMap<string, string>): { cambiados: string[]; quitados: string[] } {
  const cambiados: string[] = [];
  for (const [c, h] of servidor) if (local.get(c) !== h) cambiados.push(c);
  const quitados: string[] = [];
  for (const c of local.keys()) if (!servidor.has(c)) quitados.push(c);
  return { cambiados, quitados };
}
