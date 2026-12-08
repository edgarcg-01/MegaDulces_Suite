/**
 * ⭐ `[ICR.Z1.18]` **Buscar producto SIN SEÑAL**, sobre el catálogo del folio que el teléfono ya
 * guardó (Dexie, `/catalog`). Es la pierna local de la hoja «Buscar producto» del contador.
 *
 * ⭐ No es un motor nuevo: normaliza y parte en palabras con `normalizarBusqueda` /
 * `tokensDeBusqueda` (`[KBD.2]`, la MISMA normalización que `f_unaccent(lower())` del servidor), y
 * cada palabra se exige en cualquier orden dentro del pajar «nombre + SKU», como `applySmartSearch`.
 * Lo único que agrega es lo que pidió el contrato: **singular y plural** («paletas» encuentra
 * «PALETA»), con la MISMA regla que `stemVariants` del servidor (`smart-search.ts`); la prueba
 * cruza las dos implementaciones palabra por palabra para que no se separen.
 *
 * El orden es el de `smartSearchRank` (`[BU.5.1]`): primero el código exacto (SKU o código de
 * barras), después el prefijo de SKU, y luego 0 = la frase tal cual en palabras completas · 1 =
 * todas las palabras completas · 2 = todas al inicio de una palabra · 3 = el resto.
 *
 * ⛔ Lo que NO hace, declarado (mismo límite que `coincideBusqueda`):
 *  · sin tolerancia a errores de dedo (los trigramas viven en Postgres): «escobn» no encuentra;
 *  · sin los SINÓNIMOS del catálogo (`pal` = paleta viven en una librería del servidor);
 *  · sin «¿quisiste decir?» (el vocabulario lo arma el servidor).
 */
import { normalizarBusqueda, tokensDeBusqueda } from './buscar-en-cliente';

/** Una fila del catálogo guardado (la forma de `InventoryCatalogEntry`, sólo lo que se usa). */
export interface FilaDelCatalogoLocal {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  product_name: string | null;
  /** Lo que publica el mapa de ubicaciones: «TC061 · BA053». */
  location?: string | null;
}

export interface ProductoEncontradoLocal {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  nombre: string;
  location: string | null;
  en_este_anaquel: boolean;
  por: 'codigo' | 'nombre' | 'anaquel';
}

export interface ResultadoLocal {
  modo: 'busqueda' | 'anaquel' | 'nada';
  productos: ProductoEncontradoLocal[];
  total: number;
}

/**
 * Formas de una palabra sin plural ni diminutivo, la MISMA regla que `stemVariants` del servidor
 * (`libs/platform-core/src/lib/search/smart-search.ts`): sólo palabras alfabéticas de 5+ letras.
 * Devuelve sólo las variantes distintas de la palabra.
 */
export function formasSinPlural(tok: string): string[] {
  if (tok.length < 5 || !/^[a-z]+$/.test(tok)) return [];
  const out = new Set<string>();
  const dim = tok.match(/^(.{3,})it([oa])s?$/);
  if (dim) out.add(dim[1] + dim[2]);
  if (tok.endsWith('es') && tok.length >= 6) out.add(tok.slice(0, -2));
  if (tok.endsWith('s')) out.add(tok.slice(0, -1));
  out.delete(tok);
  return [...out];
}

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** ¿La palabra (o alguna de sus formas) está en el pajar? */
function estaLaPalabra(pajar: string, tok: string): boolean {
  if (pajar.includes(tok)) return true;
  return formasSinPlural(tok).some((f) => pajar.includes(f));
}

/** 0–3 como `smartSearchRank`: menor = mejor. */
function calificar(pajar: string, todos: string[]): number {
  const palabra = (t: string) => new RegExp(`(^|[^a-z0-9])${escapar(t)}($|[^a-z0-9])`);
  const inicio = (t: string) => new RegExp(`(^|[^a-z0-9])${escapar(t)}`);
  if (new RegExp(`(^|[^a-z0-9])${todos.map(escapar).join('\\s+')}($|[^a-z0-9])`).test(pajar)) return 0;
  if (todos.every((t) => palabra(t).test(pajar))) return 1;
  if (todos.every((t) => inicio(t).test(pajar))) return 2;
  return 3;
}

/** Las ubicaciones que publica el mapa, partidas: «TC061 · BA053» → ['TC061', 'BA053']. */
export function ubicacionesDe(location: string | null | undefined): string[] {
  return String(location ?? '').split(/\s*[·,;]\s*/).map((x) => x.trim()).filter(Boolean);
}

/**
 * Busca en el catálogo guardado del folio.
 *
 * @param filas el catálogo del folio COMPLETO (todas las filas de Dexie de ese folio; puede traer
 *              al mismo producto varias veces —por código, por código normalizado, por SKU—).
 * @param consulta lo que se escribió o se escaneó.
 * @param enElAnaquel decide si una fila es del anaquel en que está la persona (por su `location`).
 *              Sin anaquel, `null`.
 * @param limite cuántos devolver.
 */
export function buscarEnCatalogoLocal(
  filas: readonly FilaDelCatalogoLocal[],
  consulta: string | null | undefined,
  enElAnaquel: ((f: FilaDelCatalogoLocal) => boolean) | null,
  limite = 20,
): ResultadoLocal {
  // Un producto, una vez (la llave es la del producto, no la de la fila del caché).
  const unicos = new Map<string, FilaDelCatalogoLocal>();
  for (const f of filas) {
    const k = String(f.product_id ?? f.sku ?? f.barcode ?? '');
    if (k && !unicos.has(k)) unicos.set(k, f);
  }
  const lista = [...unicos.values()];
  const aProducto = (f: FilaDelCatalogoLocal, por: ProductoEncontradoLocal['por']): ProductoEncontradoLocal => ({
    product_id: f.product_id ?? null,
    sku: f.sku ?? null,
    barcode: f.barcode ?? null,
    nombre: String(f.product_name ?? f.sku ?? '').trim(),
    location: f.location ?? null,
    en_este_anaquel: enElAnaquel ? enElAnaquel(f) : false,
    por,
  });

  const crudo = String(consulta ?? '').trim();
  if (crudo.length < 2) {
    if (!enElAnaquel) return { modo: 'nada', productos: [], total: 0 };
    const suyos = lista
      .filter((f) => enElAnaquel(f))
      .sort((a, b) => (ubicacionesDe(a.location)[0] ?? '').localeCompare(ubicacionesDe(b.location)[0] ?? '') || String(a.product_name ?? '').localeCompare(String(b.product_name ?? '')))
      .map((f) => aProducto(f, 'anaquel'));
    return { modo: 'anaquel', productos: suyos.slice(0, limite), total: suyos.length };
  }

  // 1) Por código: el código de barras o el SKU tal cual; después el SKU que empieza así. Cualquier
  //    fila del caché cuenta (el mismo producto entra por varios códigos).
  const q = crudo.toUpperCase();
  const exactos = new Set<string>();
  const prefijos = new Set<string>();
  for (const f of filas) {
    const k = String(f.product_id ?? f.sku ?? f.barcode ?? '');
    if (!k) continue;
    if ((f.barcode ?? '').toUpperCase() === q || (f.sku ?? '').toUpperCase() === q) exactos.add(k);
    else if (/\d/.test(q) && !/\s/.test(q) && (f.sku ?? '').toUpperCase().startsWith(q)) prefijos.add(k);
  }

  // 2) Por nombre: cada palabra, en cualquier orden, en el nombre o el SKU.
  const tokens = tokensDeBusqueda(crudo);
  const conLetra = /\p{L}/u.test(crudo);
  const calificados: { f: FilaDelCatalogoLocal; k: string; nota: number; por: 'codigo' | 'nombre' }[] = [];
  for (const [k, f] of unicos) {
    if (exactos.has(k) || prefijos.has(k)) {
      calificados.push({ f, k, nota: exactos.has(k) ? -2 : -1, por: 'codigo' });
      continue;
    }
    if (!conLetra || !f.product_name) continue;
    const pajar = normalizarBusqueda(`${f.product_name ?? ''} ${f.sku ?? ''}`);
    if (!tokens.every((t) => estaLaPalabra(pajar, t))) continue;
    calificados.push({ f, k, nota: calificar(pajar, tokens), por: 'nombre' });
  }
  calificados.sort((a, b) => {
    // El código exacto (lo escaneado) gana siempre; después, los del anaquel.
    const exacto = Number(b.nota === -2) - Number(a.nota === -2);
    if (exacto) return exacto;
    if (enElAnaquel) {
      const d = Number(enElAnaquel(b.f)) - Number(enElAnaquel(a.f));
      if (d) return d;
    }
    return a.nota - b.nota || String(a.f.product_name ?? '').localeCompare(String(b.f.product_name ?? ''));
  });
  return {
    modo: 'busqueda',
    productos: calificados.slice(0, limite).map((c) => aProducto(c.f, c.por)),
    total: calificados.length,
  };
}
