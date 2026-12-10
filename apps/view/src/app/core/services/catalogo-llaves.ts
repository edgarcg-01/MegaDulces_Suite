import { normalizarCodigoDeBarras } from './codigo-de-barras-normalizado';

/**
 * ⛔⛔ `[EA.1.8]` **Un código de barras de DOS productos no se guarda en el teléfono.**
 *
 * El catálogo del teléfono se guarda con UNA entrada por código (`folio:código`). Si dos productos comparten el
 * código, la segunda entrada pisaba a la primera, y la pantalla reconocía el código en el teléfono —sin preguntar
 * al servidor, que habría contestado 409 `CODIGO_AMBIGUO` con los candidatos— como el último producto guardado:
 * lo contado se anotaba a un producto que la persona no eligió, sin aviso y con señal. Visto en la prueba de nivel A
 * del modo conteo (2026-12-07, ficha `S1_MODO_CONTEO_OFFLINE_BATERIA.md`, R2).
 *
 * Ahora la llave de un código compartido NO se escribe (y se BORRA si un catálogo anterior la dejó): con señal se
 * pregunta al servidor, que pide elegir; sin señal el código no se reconoce y se anota por código, a la bandeja.
 * La llave por SKU de cada producto sigue (es suya). Mismo orden que el servidor: el código EXACTO gana al
 * normalizado, así que una llave que es el código exacto de algún producto sólo mira a los dueños exactos.
 */

export interface FilaDeCatalogo {
  barcode: string;
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
}

/** Quién es el producto, para saber si dos filas son el mismo (el mismo producto con dos unidades no es ambiguo). */
function quien(r: FilaDeCatalogo): string {
  return r.product_id ?? (r.sku ? 'sku:' + r.sku : 'nombre:' + (r.product_name ?? ''));
}

export interface LlavesDelCatalogo<R> {
  /** `[llave, fila]` a guardar, en orden. La llave va sin el folio: `7501…`, o `sku:ABC`. */
  entradas: Array<[string, R]>;
  /** Llaves de código que comparten dos o más productos: no se guardan y se borran si quedaron de antes. */
  ambiguas: string[];
}

export function llavesDelCatalogo<R extends FilaDeCatalogo>(rows: readonly R[]): LlavesDelCatalogo<R> {
  const exactos = new Map<string, Set<string>>();
  const normalizados = new Map<string, Set<string>>();
  const anotar = (m: Map<string, Set<string>>, k: string, q: string) => { const s = m.get(k) ?? new Set<string>(); s.add(q); m.set(k, s); };
  for (const r of rows) {
    if (!r.barcode) continue;
    anotar(exactos, r.barcode, quien(r));
    const n = normalizarCodigoDeBarras(r.barcode);
    if (n && n !== r.barcode) anotar(normalizados, n, quien(r));
  }
  const duenos = (k: string) => exactos.get(k) ?? normalizados.get(k) ?? new Set<string>();
  const ambiguas = [...new Set([...exactos.keys(), ...normalizados.keys()])].filter((k) => duenos(k).size > 1);
  const esAmbigua = new Set(ambiguas);

  const entradas: Array<[string, R]> = [];
  for (const r of rows) {
    if (r.barcode) {
      if (!esAmbigua.has(r.barcode)) entradas.push([r.barcode, r]);
      const n = normalizarCodigoDeBarras(r.barcode);
      // El normalizado no pisa el código exacto de otro producto: ése lo resuelve su dueño exacto.
      if (n && n !== r.barcode && !esAmbigua.has(n) && !exactos.has(n)) entradas.push([n, r]);
    }
    // ⛔ La llave por SKU va SIEMPRE: es la única puerta de los productos sin etiqueta.
    if (r.sku) entradas.push(['sku:' + String(r.sku).toUpperCase(), r]);
  }
  return { entradas, ambiguas };
}
