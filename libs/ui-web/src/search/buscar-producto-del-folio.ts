/**
 * ⭐ `[ICR.Z1.18]` → ⭐⭐ `[ICR.13+13.E7]` **Buscar producto EN EL TELÉFONO**, sobre lo que el teléfono ya guardó:
 * el catálogo del folio (Dexie `inventoryCatalog`) y, desde el 13+13 de La Piedad Abastos, el catálogo COMPLETO de
 * la empresa (Dexie `catalogoCiego`, ciego), para que lo movido de lugar también se encuentre sin red.
 *
 * Edgar, 2026-12-08: *«el buscador del contador debe ser tokenizado: asociar palabras y buscar patrones para mejorar
 * la búsqueda; toda la información de productos se debe almacenar porque necesitamos que funcione 100 % offline»*.
 * Ahora la hoja busca AQUÍ primero (al instante, con o sin red) y el servidor sólo completa.
 *
 * ⭐ No es un motor nuevo: es el del servidor (`applySmartSearch` + `smartSearchRank`) llevado al teléfono, con las
 * MISMAS piezas compartidas —normalización `normalizarBusqueda` (`[KBD.2]`, igual que `f_unaccent(lower())`),
 * singular/diminutivo `formasSinPlural` (= `stemVariants`, la prueba las cruza palabra por palabra) y el vocabulario
 * de la casa `SINONIMOS_CATALOGO` / `PALABRAS_RELLENO`, que vive en `@megadulces/contracts` para que no haya dos—:
 *  · cada palabra en cualquier orden, dentro del pajar «nombre + SKU + marca» (el servidor no mira la marca: aquí
 *    sólo puede SUMAR renglones, nunca quitar);
 *  · las palabras de relleno («de», «la», «por») no se exigen;
 *  · el sinónimo de la casa como PALABRA completa («chocolate» encuentra «CHOC», «kilo» encuentra «1KG»);
 *  · el pedazo de palabra encuentra («choc» → «CHOCOLATE»), y el orden premia el inicio de palabra.
 *
 * El orden: el código exacto (SKU o código de barras), el prefijo de SKU, los del anaquel, los DEL FOLIO antes que
 * los de fuera (como el servidor, que completa con el catálogo después del folio), y dentro, el de `smartSearchRank`:
 * 0 = la frase tal cual · 1 = todas las palabras completas · 2 = todas al inicio de una palabra · 3 = el resto.
 *
 * ⭐ **Un error de dedo, sólo si lo estricto no trajo nada** (`aproximado: true`): una letra de más, de menos,
 * cambiada o dos letras volteadas, en palabras de 4 letras o más («escobn» → «ESCOBON», «chocolatr» → «CHOCOLATE»).
 * ⚠️ No es el trigrama de Postgres —el servidor puede traer otros parecidos— y por eso se marca como aproximado.
 *
 * ⛔ Lo que NO hace, declarado: «¿Quisiste decir…?» (lo arma el servidor con el vocabulario del folio).
 */
import { PALABRAS_RELLENO, SINONIMOS_CATALOGO } from '@megadulces/contracts';
import { normalizarBusqueda, tokensDeBusqueda } from './buscar-en-cliente';

/** Una presentación guardada: la unidad y cuántas de la nativa trae (`null` = no se sabe). */
export interface PresentacionLocal {
  unidad: string;
  factor: number | null;
  es_nativa: boolean;
}

/** Una fila de lo guardado en el teléfono (del folio o del catálogo completo; sólo lo que se usa). */
export interface FilaDelCatalogoLocal {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  product_name: string | null;
  /** Lo que publica el mapa de ubicaciones: «TC061 · BA053». */
  location?: string | null;
  /** `[ICR.13+13.E7]` La marca (también se busca por ella). */
  brand_name?: string | null;
  /** `[ICR.13+13.E7]` Todos sus códigos (el catálogo completo guarda uno por producto con la lista). */
  barcodes?: readonly string[] | null;
  /** `[ICR.13+13.E7]` Para que el renglón diga su presentación sin esperar al servidor. */
  presentaciones?: readonly PresentacionLocal[] | null;
  /** `[ICR.13+13.E7]` `true` = no está en el folio: viene del catálogo completo. */
  fuera_del_folio?: boolean;
}

export interface ProductoEncontradoLocal {
  product_id: string | null;
  sku: string | null;
  barcode: string | null;
  nombre: string;
  location: string | null;
  en_este_anaquel: boolean;
  por: 'codigo' | 'nombre' | 'anaquel';
  marca: string | null;
  presentaciones: PresentacionLocal[];
  fuera_del_folio: boolean;
}

export interface ResultadoLocal {
  modo: 'busqueda' | 'anaquel' | 'nada';
  productos: ProductoEncontradoLocal[];
  total: number;
  /** `true` = nada casó escrito así; lo que sale admite un error de dedo. */
  aproximado: boolean;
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

/**
 * Las palabras que se exigen: sin acentos, partidas por espacios y sin las de relleno («de», «la», «por»). Si TODAS
 * eran de relleno se usan tal cual (nunca se convierte en «traer todo»), igual que `applySmartSearch`.
 */
export function palabrasDeLaConsulta(consulta: string | null | undefined): string[] {
  const todos = tokensDeBusqueda(consulta);
  const relleno = new Set(PALABRAS_RELLENO);
  const utiles = todos.filter((t) => !relleno.has(t));
  return utiles.length ? utiles : todos;
}

/** Cómo se reconoce UNA palabra de la consulta: sus pedazos (la palabra y sus formas) y sus sinónimos completos. */
interface Reconocedor {
  tok: string;
  pedazos: string[];
  sinonimos: RegExp[];
}

function reconocedor(tok: string): Reconocedor {
  const formas = [tok, ...formasSinPlural(tok)];
  const sinonimos: RegExp[] = [];
  for (const v of formas) {
    // Como el servidor: `(\m|[0-9])sin\M` — palabra completa, o pegada a un número («1KG», «500GR»).
    for (const s of SINONIMOS_CATALOGO[v] ?? []) sinonimos.push(new RegExp(`(^|[^a-z])${escapar(s)}($|[^a-z0-9])`));
  }
  return { tok, pedazos: formas, sinonimos };
}

function casaEstricto(pajar: string, r: Reconocedor): boolean {
  return r.pedazos.some((p) => pajar.includes(p)) || r.sinonimos.some((re) => re.test(pajar));
}

/**
 * ¿`a` y `b` están a lo más a UN error de dedo? (una letra de más, de menos, cambiada, o dos vecinas volteadas:
 * la distancia de Damerau restringida ≤ 1). Puro y lineal.
 */
export function aUnErrorDeDedo(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    const dif: number[] = [];
    for (let i = 0; i < la && dif.length <= 2; i++) if (a[i] !== b[i]) dif.push(i);
    if (dif.length === 1) return true;
    return dif.length === 2 && dif[1] === dif[0] + 1 && a[dif[0]] === b[dif[1]] && a[dif[1]] === b[dif[0]];
  }
  const [corta, larga] = la < lb ? [a, b] : [b, a];
  let i = 0;
  while (i < corta.length && corta[i] === larga[i]) i++;
  return corta.slice(i) === larga.slice(i + 1);
}

/** Una palabra de 4+ letras a un error de dedo de alguna palabra del nombre, o de su comienzo («chocp» → «choco…»). */
function casaConUnError(palabras: readonly string[], r: Reconocedor): boolean {
  if (r.tok.length < 4 || !/^[a-z]+$/.test(r.tok)) return false;
  const n = r.tok.length;
  return palabras.some(
    (w) =>
      w.length >= n - 1 &&
      (aUnErrorDeDedo(r.tok, w) ||
        (w.length > n && (aUnErrorDeDedo(r.tok, w.slice(0, n)) || aUnErrorDeDedo(r.tok, w.slice(0, n + 1)) || aUnErrorDeDedo(r.tok, w.slice(0, n - 1))))),
  );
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

/** Un producto ya preparado para buscar: su pajar normalizado y sus palabras (se arma UNA vez por lista). */
interface Preparado {
  k: string;
  f: FilaDelCatalogoLocal;
  pajar: string;
  palabras: string[];
  /** Todos sus códigos de barras en MAYÚSCULAS, de todas sus filas (el caché del folio guarda una fila por código). */
  codigos: Set<string>;
  sku: string;
}

/**
 * El índice de una lista se arma una sola vez (normalizar ~15 mil nombres en cada tecla se notaría en un teléfono
 * modesto): se guarda por la IDENTIDAD de la lista. Quien llama conserva la misma lista mientras no cambie.
 */
const INDICES = new WeakMap<readonly FilaDelCatalogoLocal[], { unicos: Preparado[] }>();

function indiceDe(filas: readonly FilaDelCatalogoLocal[]): { unicos: Preparado[] } {
  const hay = INDICES.get(filas);
  if (hay) return hay;
  // Un producto, una vez (la llave es la del producto, no la de la fila del caché); la primera fila gana, así que
  // quien llama pone primero las del folio (traen ubicación y unidades verificadas).
  const porLlave = new Map<string, Preparado>();
  const unicos: Preparado[] = [];
  for (const f of filas) {
    const k = String(f.product_id ?? f.sku ?? f.barcode ?? '');
    if (!k) continue;
    let u = porLlave.get(k);
    if (!u) {
      const pajar = normalizarBusqueda(`${f.product_name ?? ''} ${f.sku ?? ''} ${f.brand_name ?? ''}`);
      u = { k, f, pajar, palabras: pajar.split(/[^a-z0-9]+/).filter(Boolean), codigos: new Set(), sku: (f.sku ?? '').toUpperCase() };
      porLlave.set(k, u);
      unicos.push(u);
    }
    for (const c of [f.barcode, ...(f.barcodes ?? [])]) if (c) u.codigos.add(c.toUpperCase());
  }
  const indice = { unicos };
  INDICES.set(filas, indice);
  return indice;
}

/**
 * Busca en lo guardado en el teléfono.
 *
 * @param filas lo guardado, COMPLETO: primero las filas del folio y después las del catálogo completo (marcadas
 *              `fuera_del_folio`). Puede traer al mismo producto varias veces: cuenta la primera.
 * @param consulta lo que se escribió o se escaneó.
 * @param enElAnaquel decide si una fila es del anaquel en que está la persona (por su `location`). Sin anaquel, `null`.
 * @param limite cuántos devolver.
 */
export function buscarEnCatalogoLocal(
  filas: readonly FilaDelCatalogoLocal[],
  consulta: string | null | undefined,
  enElAnaquel: ((f: FilaDelCatalogoLocal) => boolean) | null,
  limite = 20,
): ResultadoLocal {
  const { unicos } = indiceDe(filas);
  const aProducto = (f: FilaDelCatalogoLocal, por: ProductoEncontradoLocal['por'], codigo?: string): ProductoEncontradoLocal => ({
    product_id: f.product_id ?? null,
    sku: f.sku ?? null,
    barcode: codigo ?? (f.barcode || f.barcodes?.[0] || null),
    nombre: String(f.product_name ?? f.sku ?? '').trim(),
    location: f.location ?? null,
    en_este_anaquel: enElAnaquel ? enElAnaquel(f) : false,
    por,
    marca: f.brand_name ?? null,
    presentaciones: [...(f.presentaciones ?? [])],
    fuera_del_folio: f.fuera_del_folio === true,
  });

  const crudo = String(consulta ?? '').trim();
  if (crudo.length < 2) {
    if (!enElAnaquel) return { modo: 'nada', productos: [], total: 0, aproximado: false };
    const suyos = unicos
      .map((u) => u.f)
      .filter((f) => !f.fuera_del_folio && enElAnaquel(f))
      .sort((a, b) => (ubicacionesDe(a.location)[0] ?? '').localeCompare(ubicacionesDe(b.location)[0] ?? '') || String(a.product_name ?? '').localeCompare(String(b.product_name ?? '')))
      .map((f) => aProducto(f, 'anaquel'));
    return { modo: 'anaquel', productos: suyos.slice(0, limite), total: suyos.length, aproximado: false };
  }

  // 1) Por código: el código de barras o el SKU tal cual; después el SKU que empieza así. Cuentan todos los
  //    códigos del producto (el mismo producto entra por varios).
  const q = crudo.toUpperCase();
  const exactos = new Set<string>();
  const prefijos = new Set<string>();
  const buscaPrefijo = /\d/.test(q) && !/\s/.test(q);
  for (const u of unicos) {
    if (u.codigos.has(q) || u.sku === q) exactos.add(u.k);
    else if (buscaPrefijo && u.sku.startsWith(q)) prefijos.add(u.k);
  }

  // 2) Por nombre: cada palabra, en cualquier orden, en el nombre, el SKU o la marca.
  const tokens = palabrasDeLaConsulta(crudo);
  const reconocedores = tokens.map(reconocedor);
  const conLetra = /\p{L}/u.test(crudo);
  type Calificado = { f: FilaDelCatalogoLocal; nota: number; por: 'codigo' | 'nombre'; codigo?: string };
  const calificados: Calificado[] = [];
  for (const u of unicos) {
    if (exactos.has(u.k) || prefijos.has(u.k)) {
      // El código que se escaneó es el que dice el renglón (el producto puede tener varios: pieza, caja).
      calificados.push({ f: u.f, nota: exactos.has(u.k) ? -2 : -1, por: 'codigo', codigo: u.codigos.has(q) ? crudo : undefined });
      continue;
    }
    if (!conLetra || !u.f.product_name) continue;
    if (!reconocedores.every((r) => casaEstricto(u.pajar, r))) continue;
    calificados.push({ f: u.f, nota: calificar(u.pajar, tokens), por: 'nombre' });
  }

  // 3) Un error de dedo, sólo si nada casó escrito así.
  let aproximado = false;
  if (!calificados.length && conLetra) {
    for (const u of unicos) {
      if (!u.f.product_name) continue;
      let errores = 0;
      const casa = reconocedores.every((r) => {
        if (casaEstricto(u.pajar, r)) return true;
        if (!casaConUnError(u.palabras, r)) return false;
        errores++;
        return true;
      });
      if (casa && errores) calificados.push({ f: u.f, nota: 3 + errores, por: 'nombre' });
    }
    aproximado = calificados.length > 0;
  }

  calificados.sort((a, b) => {
    // El código exacto (lo escaneado) gana siempre; después, los del anaquel; después, los del folio.
    const exacto = Number(b.nota === -2) - Number(a.nota === -2);
    if (exacto) return exacto;
    if (enElAnaquel) {
      const d = Number(enElAnaquel(b.f)) - Number(enElAnaquel(a.f));
      if (d) return d;
    }
    const folio = Number(a.f.fuera_del_folio === true) - Number(b.f.fuera_del_folio === true);
    if (folio) return folio;
    return a.nota - b.nota || String(a.f.product_name ?? '').localeCompare(String(b.f.product_name ?? ''));
  });
  return {
    modo: 'busqueda',
    productos: calificados.slice(0, limite).map((c) => aProducto(c.f, c.por, c.codigo)),
    total: calificados.length,
    aproximado,
  };
}
