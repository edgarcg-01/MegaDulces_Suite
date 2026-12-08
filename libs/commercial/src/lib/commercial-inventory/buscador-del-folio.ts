import type { Knex } from 'knex';
import { applySmartSearch, corregirConVocabulario, smartSearchRank } from '@megadulces/platform-core';
import { PALABRAS_RELLENO, SINONIMOS_CATALOGO } from '../commercial-quotes/catalog-search-terms';

/**
 * ⭐⭐ `[ICR.Z1.18]` **El buscador de productos DEL FOLIO**, para la hoja «Buscar producto» del
 * contador.
 *
 * Edgar, 2026-12-02: *«necesito un buscador más inteligente, algo que me permita buscar o encontrar
 * varios productos, una ventana desplegable … con algún motor de búsqueda avanzada como el de
 * cotizaciones»*.
 *
 * ⭐ **No es un motor nuevo** (regla 16 / ADR-056). La consulta por nombre es la de `[ICR.M48]`, que
 * vivía dentro de `resolveProduct`: se movió aquí SIN cambiar una condición y ahora la llaman los dos
 * (`resolveProduct` para identificar un código tecleado, y este buscador para la lista). El motor de
 * fondo es el de la casa: `applySmartSearch` + `smartSearchRank` + `SINONIMOS_CATALOGO` +
 * `PALABRAS_RELLENO`, el mismo del cotizador. El «¿Quisiste decir…?» es `corregirConVocabulario`
 * (`[BU.6.1]`, el del cotizador), con el vocabulario de los nombres DEL FOLIO.
 *
 * ⛔⛔ **CIEGO.** Esto lo lee el contador. NO viaja ni existencia, ni teórico (`expected_qty`), ni lo
 * contado por otros, ni precio. Lo que sale está en la lista blanca de {@link ProductoDelBuscador};
 * la prueba de integración lo comprueba campo por campo (prueba negativa).
 */

/** Las columnas donde se busca el texto: el nombre y el SKU, como en `[ICR.M48]`. */
const COLS = ['p.nombre', 'p.sku'];

/** Tope interno de coincidencias que se miran para ordenar «en este anaquel» primero. */
const TOPE_INTERNO = 200;

/**
 * ⭐ `[ICR.M48]` → `[ICR.Z1.18]` **La consulta por nombre dentro del folio**, la ÚNICA definición.
 *
 * Cada palabra tiene que aparecer en el nombre o el SKU (sin acentos, en cualquier orden), con
 * sinónimos y singular/diminutivo. `aproximado` agrega la tolerancia a errores de dedo por trigramas
 * («escobn» → «escobon»): es el segundo escalón y sólo se usa si el estricto no trajo nada.
 *
 * Devuelve `DISTINCT p.id, p.sku, p.nombre, p.barcode` y, si hay texto que calificar, la columna
 * `coincidencia` (0 = la frase tal cual … 3 = por parecido), ya ordenada por ella.
 */
export function consultaPorNombreEnElFolio(
  k: Knex | Knex.Transaction,
  countId: string,
  texto: string,
  aproximado: boolean,
): Knex.QueryBuilder {
  const orden = smartSearchRank(texto, { columns: COLS, ignore: PALABRAS_RELLENO });
  const qb = k('commercial.inventory_count_items as i')
    .join('public.products as p', 'p.id', 'i.product_id')
    .where('i.count_id', countId)
    .distinct('p.id', 'p.sku', 'p.nombre', 'p.barcode');
  applySmartSearch(qb, texto, {
    columns: COLS,
    // ⛔ `fuzzy` ES el escalón: en el estricto apaga el OR de trigramas, que es lo que
    // metería ruido cuando la palabra SÍ está escrita bien.
    fuzzy: aproximado,
    stem: true,
    synonyms: SINONIMOS_CATALOGO,
    ignore: PALABRAS_RELLENO,
  });
  if (orden) {
    // ⚠️ Con `DISTINCT` el orden tiene que estar en el SELECT: va como alias `coincidencia`
    // y se ordena por el alias. Es función del nombre y el SKU, así que no cambia el dedup.
    qb.select(k.raw(orden.sql + ' AS coincidencia', orden.bindings)).orderBy('coincidencia');
  }
  return qb;
}

/** Una presentación del producto: la unidad y cuántas piezas trae (`null` = no se sabe). */
export interface PresentacionDelBuscador {
  unidad: string;
  factor: number | null;
  es_nativa: boolean;
}

/**
 * ⛔ La LISTA BLANCA de lo que el contador ve de cada producto. Agregar un campo aquí es una
 * decisión: nada de existencia, teórico, conteos ni precio.
 */
export interface ProductoDelBuscador {
  product_id: string;
  nombre: string;
  marca: string | null;
  sku: string | null;
  barcode: string | null;
  /** Las unidades en que viene (del catálogo de códigos), la nativa primero. Vacío = no se sabe. */
  presentaciones: PresentacionDelBuscador[];
  /** El mapa de ubicaciones lo pone en el anaquel pedido (`aisle_id`). Sin anaquel: `false`. */
  en_este_anaquel: boolean;
  /** Cómo casó: por código (exacto) o por nombre. Sirve para explicar el renglón. */
  por: 'codigo' | 'nombre' | 'anaquel';
  /**
   * `[ICR.13+13.BUSCA]` `true` = no está en el folio: salió del catálogo. Se puede anotar igual (entra como
   * encontrado, con el teórico del libro); la pantalla puede decir «fuera del folio».
   */
  fuera_del_folio?: boolean;
}

export interface ResultadoDelBuscador {
  q: string;
  aisle_id: string | null;
  /** `busqueda` = con texto · `anaquel` = sin texto, hojear lo que el mapa pone en el anaquel · `nada` */
  modo: 'busqueda' | 'anaquel' | 'nada';
  productos: ProductoDelBuscador[];
  /** Cuántos casaron en total (antes del límite). */
  total: number;
  /** `true` = hay más de {@link TOPE_INTERNO}: `total` es un mínimo. */
  total_es_minimo: boolean;
  /** `true` = no casó nada escrito así y lo que sale vino del escalón de parecido. */
  aproximado: boolean;
  /** «¿Quisiste decir…?» sobre el vocabulario del folio, sólo cuando no salió nada. */
  sugerencia: string | null;
  /** Productos que el mapa ubica en este anaquel (dentro del folio). `null` = sin anaquel o sin mapa. */
  en_el_anaquel: number | null;
}

/** ¿Parece un código (SKU o código de barras)? Una sola palabra con al menos un dígito. */
export function pareceCodigo(q: string): boolean {
  return /^[A-Za-z0-9\-_.]{2,40}$/.test(q) && /\d/.test(q);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface FilaBase {
  id: string;
  sku: string | null;
  nombre: string | null;
  barcode: string | null;
}

/**
 * Los productos DEL FOLIO que el mapa (`v_product_bin_location`, asignaciones vivas) pone en el
 * anaquel de `aisleId` — el mismo criterio que la cola (`inventory-rack-queue.service.ts`,
 * «faltan del catálogo»): el anaquel es (almacén, zona, pasillo, rack) de esa ubicación.
 * Devuelve el id con su primer lugar en el recorrido, para hojearlos en orden.
 */
async function delAnaquel(
  k: Knex | Knex.Transaction,
  countId: string,
  aisleId: string,
): Promise<Map<string, { orden: number; bin: string }>> {
  const { rows } = (await k.raw(
    `SELECT v.product_id::text AS id,
            min(coalesce(v.pick_sequence, 2147483647))::int AS orden,
            min(v.bin_code) AS bin
       FROM commercial.v_product_bin_location v
       JOIN commercial.inventory_count_items it ON it.product_id = v.product_id AND it.count_id = ?
      WHERE (v.warehouse_id, v.zona, v.pasillo, v.rack) = (
              SELECT r.warehouse_id, r.zona, r.pasillo, r.rack
                FROM commercial.warehouse_bins r WHERE r.id = ?::uuid)
      GROUP BY v.product_id`,
    [countId, aisleId],
  )) as { rows: { id: string; orden: number; bin: string }[] };
  return new Map(rows.map((r) => [String(r.id), { orden: Number(r.orden), bin: r.bin }]));
}

/** Los productos del folio cuyo SKU es el texto (o empieza con él), o cuyo código de barras es el texto. */
async function porCodigo(k: Knex | Knex.Transaction, countId: string, q: string): Promise<(FilaBase & { exacto: boolean })[]> {
  const { rows } = (await k.raw(
    `SELECT DISTINCT ON (p.id) p.id::text AS id, p.sku, p.nombre, p.barcode,
            (p.sku = ? OR p.barcode = ? OR b.barcode IS NOT NULL) AS exacto
       FROM commercial.inventory_count_items i
       JOIN public.products p ON p.id = i.product_id
       LEFT JOIN catalog.product_barcodes b
              ON b.product_id = p.id AND b.deleted_at IS NULL AND b.barcode = ?
      WHERE i.count_id = ?
        AND (p.sku = ? OR p.sku LIKE ? OR p.barcode = ? OR b.barcode IS NOT NULL)
      ORDER BY p.id, exacto DESC
      LIMIT ${TOPE_INTERNO + 1}`,
    [q, q, q, countId, q, `${q.replace(/[%_\\]/g, '\\$&')}%`, q],
  )) as { rows: (FilaBase & { exacto: boolean })[] };
  return rows;
}

/**
 * ⭐ `[ICR.13+13.BUSCA]` (Edgar, 2026-12-08, preconteo de La Piedad Abastos: *«no limitemos el buscador a lo que
 * encontró en los anaqueles, puede que haya movido producto y vamos a negar poder agregar lo real»*). Lo que el folio
 * no trae se busca en el CATÁLOGO VIVO (`public.products` sin borrar), con el mismo motor: primero código (SKU exacto o
 * código de barras exacto), después nombre estricto. Va DESPUÉS de lo del folio y marcado `fuera_del_folio`.
 */
async function enElCatalogo(k: Knex | Knex.Transaction, q: string, excluir: Set<string>, tope: number): Promise<FilaBase[]> {
  if (tope <= 0) return [];
  const fuera: FilaBase[] = [];
  if (pareceCodigo(q)) {
    const { rows } = (await k.raw(
      `SELECT DISTINCT p.id::text AS id, p.sku, p.nombre, p.barcode
         FROM public.products p
         LEFT JOIN catalog.product_barcodes b ON b.product_id = p.id AND b.deleted_at IS NULL AND b.barcode = ?
        WHERE p.deleted_at IS NULL AND (p.sku = ? OR p.barcode = ? OR b.barcode IS NOT NULL)
        LIMIT 20`,
      [q, q, q],
    )) as { rows: FilaBase[] };
    for (const r of rows) if (!excluir.has(String(r.id))) fuera.push({ ...r, id: String(r.id) });
  }
  if (/\p{L}/u.test(q) && fuera.length < tope) {
    const orden = smartSearchRank(q, { columns: COLS, ignore: PALABRAS_RELLENO });
    const qb = k('public.products as p').whereNull('p.deleted_at').distinct('p.id', 'p.sku', 'p.nombre', 'p.barcode');
    applySmartSearch(qb, q, { columns: COLS, fuzzy: false, stem: true, synonyms: SINONIMOS_CATALOGO, ignore: PALABRAS_RELLENO });
    if (orden) qb.select(k.raw(orden.sql + ' AS coincidencia', orden.bindings)).orderBy('coincidencia');
    const nombre = (await qb.limit(tope + excluir.size)) as FilaBase[];
    const ya = new Set(fuera.map((x) => x.id));
    for (const r of nombre) {
      const id = String(r.id);
      if (excluir.has(id) || ya.has(id)) continue;
      ya.add(id);
      fuera.push({ ...r, id });
    }
  }
  return fuera.slice(0, tope);
}

/** Marca y presentaciones de una lista corta de productos (una consulta cada una, no una por producto). */
async function completar(
  k: Knex | Knex.Transaction,
  ids: string[],
): Promise<{ marca: Map<string, string | null>; pres: Map<string, PresentacionDelBuscador[]> }> {
  const marca = new Map<string, string | null>();
  const pres = new Map<string, PresentacionDelBuscador[]>();
  if (!ids.length) return { marca, pres };
  const m = (await k.raw(
    `SELECT p.id::text AS id, b.nombre AS marca
       FROM public.products p LEFT JOIN public.brands b ON b.id = p.brand_id
      WHERE p.id = ANY(?::uuid[])`,
    [ids],
  )) as { rows: { id: string; marca: string | null }[] };
  for (const r of m.rows) marca.set(r.id, r.marca ?? null);
  // La misma fuente y el mismo desempate que `unidadesDeConteo` ([IC.F24]): una fila por unidad,
  // la primaria (nativa) gana. ⚠️ NO completa el factor desde el ERP ([ICR.M56]): para reconocer el
  // producto en una lista basta; la unidad de la captura la sigue resolviendo `resolve`.
  const u = (await k.raw(
    `SELECT DISTINCT ON (b.product_id, b.unit) b.product_id::text AS id, b.unit, b.factor::float8 AS factor,
            coalesce(b.is_primary, false) AS is_primary
       FROM catalog.product_barcodes b
      WHERE b.deleted_at IS NULL AND b.unit IS NOT NULL AND b.product_id = ANY(?::uuid[])
      ORDER BY b.product_id, b.unit, b.is_primary DESC NULLS LAST, b.factor ASC`,
    [ids],
  )) as { rows: { id: string; unit: string; factor: number | null; is_primary: boolean }[] };
  for (const r of u.rows) {
    const lista = pres.get(r.id) ?? [];
    const f = r.factor == null ? null : Number(r.factor);
    lista.push({ unidad: r.unit, factor: Number.isFinite(f as number) ? f : null, es_nativa: r.is_primary === true });
    pres.set(r.id, lista);
  }
  for (const lista of pres.values()) {
    lista.sort((a, b) => Number(b.es_nativa) - Number(a.es_nativa) || (a.factor ?? 1e9) - (b.factor ?? 1e9));
  }
  return { marca, pres };
}

/** Vocabulario del folio (palabra → cuántas veces aparece), en memoria 10 minutos por folio. */
const VOCABULARIOS = new Map<string, { al: number; palabras: Map<string, number> }>();
const VIGENCIA_MS = 10 * 60 * 1000;

async function vocabularioDelFolio(k: Knex | Knex.Transaction, countId: string): Promise<Map<string, number>> {
  const hay = VOCABULARIOS.get(countId);
  if (hay && Date.now() - hay.al < VIGENCIA_MS) return hay.palabras;
  const { rows } = (await k.raw(
    `SELECT w AS word, count(*)::int AS n
       FROM commercial.inventory_count_items i
       JOIN public.products p ON p.id = i.product_id,
            regexp_split_to_table(public.f_unaccent(lower(coalesce(p.nombre, ''))), '[^a-z0-9]+') AS w
      WHERE i.count_id = ? AND length(w) >= 3
      GROUP BY w`,
    [countId],
  )) as { rows: { word: string; n: number }[] };
  const palabras = new Map(rows.map((r) => [r.word, Number(r.n)]));
  VOCABULARIOS.set(countId, { al: Date.now(), palabras });
  return palabras;
}

/**
 * ⭐ `[ICR.Z1.18]` Buscar en los productos del folio.
 *
 *  · Con texto: primero por código (SKU exacto o prefijo, código de barras exacto), después por
 *    nombre ESTRICTO; el APROXIMADO sólo si el estricto no trajo nada. Con anaquel, lo que el mapa
 *    pone en él va primero (y dentro de cada grupo, el orden del motor).
 *  · Sin texto y con anaquel: lo que el mapa pone en ese anaquel, en el orden del recorrido.
 *  · Nada casó: «¿Quisiste decir…?» con el vocabulario del folio.
 */
export async function buscarEnElFolio(
  k: Knex | Knex.Transaction,
  params: { countId: string; q?: string | null; aisleId?: string | null; limit?: number | null },
): Promise<ResultadoDelBuscador> {
  const q = String(params.q ?? '').trim().slice(0, 80);
  const aisleId = params.aisleId && UUID.test(params.aisleId) ? params.aisleId : null;
  const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 50);
  const vacio: ResultadoDelBuscador = {
    q, aisle_id: aisleId, modo: 'nada', productos: [], total: 0, total_es_minimo: false,
    aproximado: false, sugerencia: null, en_el_anaquel: null,
  };

  const anaquel = aisleId ? await delAnaquel(k, params.countId, aisleId) : null;
  const enElAnaquel = anaquel ? anaquel.size : null;

  let filas: (FilaBase & { por: ProductoDelBuscador['por']; exacto?: boolean })[] = [];
  let aproximado = false;
  let modo: ResultadoDelBuscador['modo'] = 'nada';

  if (q.length >= 2) {
    modo = 'busqueda';
    const codigos = pareceCodigo(q) ? await porCodigo(k, params.countId, q) : [];
    // Exactos primero (el código de barras escaneado), después los prefijos de SKU.
    codigos.sort((a, b) => Number(b.exacto) - Number(a.exacto));
    const vistos = new Set(codigos.map((c) => String(c.id)));
    filas = codigos.map((c) => ({ ...c, id: String(c.id), por: 'codigo' as const, exacto: c.exacto === true }));
    // El nombre pide al menos una letra (un número suelto ya se buscó como código).
    if (/\p{L}/u.test(q)) {
      let nombre = (await consultaPorNombreEnElFolio(k, params.countId, q, false).limit(TOPE_INTERNO + 1)) as FilaBase[];
      if (!nombre.length && !filas.length) {
        nombre = (await consultaPorNombreEnElFolio(k, params.countId, q, true).limit(TOPE_INTERNO + 1)) as FilaBase[];
        aproximado = nombre.length > 0;
      }
      for (const f of nombre) {
        const id = String(f.id);
        if (vistos.has(id)) continue;
        vistos.add(id);
        filas.push({ ...f, id, por: 'nombre' });
      }
    }
  } else if (anaquel) {
    modo = 'anaquel';
    const ids = [...anaquel.entries()].sort((a, b) => a[1].orden - b[1].orden || a[1].bin.localeCompare(b[1].bin)).map(([id]) => id);
    if (ids.length) {
      const { rows } = (await k.raw(
        `SELECT p.id::text AS id, p.sku, p.nombre, p.barcode FROM public.products p WHERE p.id = ANY(?::uuid[])`,
        [ids],
      )) as { rows: FilaBase[] };
      const porId = new Map(rows.map((r) => [String(r.id), r]));
      filas = ids.filter((id) => porId.has(id)).map((id) => ({ ...(porId.get(id) as FilaBase), id, por: 'anaquel' as const }));
    }
  } else {
    return { ...vacio, en_el_anaquel: enElAnaquel };
  }

  // ⭐ `[ICR.13+13.BUSCA]` Lo que el folio no alcanza a llenar, del catálogo vivo (marcado «fuera del folio»).
  const delCatalogo = new Set<string>();
  if (modo === 'busqueda' && filas.length < limit) {
    const extra = await enElCatalogo(k, q, new Set(filas.map((x) => x.id)), limit - filas.length);
    for (const x of extra) {
      delCatalogo.add(x.id);
      filas.push({ ...x, por: pareceCodigo(q) ? 'codigo' : 'nombre' });
    }
  }

  const totalEsMinimo = filas.length > TOPE_INTERNO;
  if (totalEsMinimo) filas = filas.slice(0, TOPE_INTERNO);
  // El código exacto (lo escaneado) gana siempre; después, con anaquel, los suyos; dentro de cada
  // grupo, el orden del motor (sort estable).
  if (anaquel && modo === 'busqueda') {
    const grupo = (f: (typeof filas)[number]) => (f.exacto ? 0 : anaquel.has(f.id) ? 1 : 2);
    filas.sort((a, b) => grupo(a) - grupo(b));
  }
  const total = filas.length;
  const pagina = filas.slice(0, limit);

  let sugerencia: string | null = null;
  if (modo === 'busqueda' && !total && /\p{L}/u.test(q)) {
    sugerencia = corregirConVocabulario(q, await vocabularioDelFolio(k, params.countId));
  }

  const { marca, pres } = await completar(k, pagina.map((f) => f.id));
  const productos: ProductoDelBuscador[] = pagina.map((f) => ({
    product_id: f.id,
    nombre: String(f.nombre ?? '').trim(),
    marca: marca.get(f.id) ?? null,
    sku: f.sku ?? null,
    barcode: f.barcode ?? null,
    presentaciones: pres.get(f.id) ?? [],
    en_este_anaquel: anaquel ? anaquel.has(f.id) : false,
    por: f.por,
    ...(delCatalogo.has(f.id) ? { fuera_del_folio: true } : {}),
  }));
  return {
    q, aisle_id: aisleId, modo, productos, total, total_es_minimo: totalEsMinimo,
    aproximado, sugerencia, en_el_anaquel: enElAnaquel,
  };
}
