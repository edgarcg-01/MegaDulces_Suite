/**
 * `[BU.4]` ¿Lo que se escribió en un buscador de producto es un CÓDIGO DE BARRAS? Una sola regla para
 * el navegador (la app del vendedor traduce el código antes de filtrar su catálogo) y para la API (el
 * buscador del servidor suma la búsqueda en las casillas de código de Kepler).
 *
 * Medido en prod el 2026-11-14 sobre las 7 casillas de código de `kepler_ods.kdii`
 * (`c7`, `c93`, `c102` base · `c82`, `c95`, `c96` unidad dos · `c85` unidad tres; ERP_KEPLER §3.y.4):
 *
 * | Forma | Casillas | Por qué entra |
 * |---|---:|---|
 * | 8 a 14 dígitos | 71,779 | EAN-8, UPC-A, EAN-13, ITF-14 |
 * | 6 o 7 dígitos | 3,754 | códigos internos como `006001`; la clave de Kepler es de 5, así que no la pisa |
 * | `C` + 5 dígitos | 76,170 | la etiqueta de caja que Kepler imprime al reetiquetar (`kdii-codigo.ts`) |
 *
 * Fuera: 1 a 5 dígitos (eso es una CLAVE y ya la busca el SKU) y todo lo que traiga espacios o
 * letras sueltas (eso es un nombre). Así «gomitas» o «coca 600» no pagan la consulta de códigos.
 */
const FORMA_CODIGO_DE_BARRAS = /^(?:[0-9]{6,14}|[Cc][0-9]{5})$/;

export function pareceCodigoDeBarras(texto: string | null | undefined): boolean {
  return FORMA_CODIGO_DE_BARRAS.test(String(texto ?? '').trim());
}

/** El código como lo guarda Kepler (`btrim`, mayúsculas para la `C` de la etiqueta de caja). */
export function normalizarCodigoDeBarras(texto: string | null | undefined): string {
  return String(texto ?? '').trim().toUpperCase();
}

/**
 * `[BU.4.3]` **Las formas equivalentes de un código numérico: el MISMO identificador con y sin ceros
 * a la izquierda.** Un código de 8, 12, 13 o 14 dígitos es el mismo número; el cero a la izquierda
 * es relleno, no información. Por eso `614143434792` y `0614143434792` son el mismo producto.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────────────────────────
 * El cruce contra las casillas de Kepler es por **igualdad exacta**, y Kepler no guarda todos los
 * códigos de la misma forma. Medido en prod el 2026-11-30, sucursal 01:
 *
 * | Forma guardada | Productos |
 * |---|---:|
 * | 13 dígitos (EAN-13) | 4,866 |
 * | 12 dígitos (UPC-A) | 2,497 |
 * | **13 dígitos que empiezan con 0** | **77** |
 *
 * Esos 77 son un UPC-A guardado con el cero del EAN-13 adelante, y **el lector manda los 12
 * impresos**: nunca se encontraban. Lo reportó Edgar con dos casos (`05115` y `87279`) y los dos
 * resultaron del mismo proveedor —prefijo `0614143`, 27 productos—: no son productos sueltos, son
 * cargas enteras. Comprobado contra prod con el mismo SQL del buscador: `614143434792` no devolvía
 * nada y `0614143434792` devolvía `87279`.
 *
 * ⚠️ **Lo que cuesta, medido:** hoy **10** códigos ya apuntan a dos claves distintas; comparando por
 * formas equivalentes serían **14**. Los 4 nuevos no devuelven un producto equivocado: devuelven
 * dos, y la pantalla ya pregunta cuál («coincide con N productos: toca el tuyo»). Preguntar sobre
 * un dato que de verdad es ambiguo es la respuesta correcta.
 *
 * ⛔ Sólo para códigos **enteramente numéricos**. La etiqueta de caja (`C` + clave) no se toca: ahí
 * los ceros SÍ son parte de la clave (`C05115` no es `C5115`).
 */
export function formasEquivalentes(texto: string | null | undefined): string[] {
  const codigo = normalizarCodigoDeBarras(texto);
  if (!/^[0-9]+$/.test(codigo)) return codigo ? [codigo] : [];
  const nucleo = codigo.replace(/^0+/, '');
  if (!nucleo) return [codigo]; // todo ceros: no hay núcleo que rellenar
  const formas = new Set<string>([codigo, nucleo]);
  // Sólo los largos que un GTIN puede tener: rellenar más allá de 14 inventa códigos que no existen.
  for (let n = Math.max(nucleo.length, 8); n <= 14; n++) formas.add(nucleo.padStart(n, '0'));
  return [...formas];
}

/**
 * `[PQ.112.12]` **El número de caja de la recepción**: el código de 10 dígitos que la Suite imprime en la
 * etiqueta de cada caja que llega a CEDIS (`commercial.receiving_boxes.numero`, DR21 del anexo R §9b).
 *
 * El rango sale de medir prod el 2026-12-15 (sólo lectura, las 9 casillas de código de `kdii`, todas las
 * sucursales): de los códigos de Kepler cuyo núcleo sin ceros mide 10 dígitos, **ninguno empieza con 4 ni
 * con 5**; los demás primeros dígitos sí tienen (54 empiezan con 2, el que se dibujó primero). En UPC el
 * sistema 4 es el reservado para uso interno de la tienda.
 *
 * ⛔ Exactamente 10 dígitos, sin rellenar: `04000000123` no es un número de caja. El número se busca por
 * igualdad, como lo imprime la Suite; las «formas equivalentes» son de los códigos del proveedor.
 */
export const NUMERO_DE_CAJA_MIN = 4000000001;
export const NUMERO_DE_CAJA_MAX = 4999999999;

export function esNumeroDeCaja(texto: string | null | undefined): boolean {
  const t = String(texto ?? '').trim();
  if (!/^4[0-9]{9}$/.test(t)) return false;
  const n = Number(t);
  return n >= NUMERO_DE_CAJA_MIN && n <= NUMERO_DE_CAJA_MAX;
}

/**
 * `[VAC.COD.1]` **¿Es un RELLENO que Kepler escribe solo, y no un código que alguien capturó?**
 *
 * Kepler llena las casillas de código que nadie usó con `CB` + la POSICIÓN de la casilla (presentación
 * y casilla, de 0 a 2 dígitos) + la CLAVE del producto. En `33252 MERENGUES FANY`: `CB1233252` (base,
 * casilla 2), `CB1333252` (base, 3), `CB2233252` (dos, 2), `CB2333252` (dos, 3). No se imprime en
 * ningún empaque: mostrarlo como «el código del paquete» sería afirmar algo que no es.
 *
 * Medido en prod el 2026-12-02 (sólo lectura, tiendas 01–08, las 9 casillas de `kdii`): **129,980
 * valores empiezan con `CB` y TODOS terminan en la clave de su propio producto** — cero con la clave de
 * otro. La posición que declaran coincide con la casilla en el 99.4 % (`c93` = 12, `c102` = 13, `c95` =
 * 22, `c96` = 23). Por eso la regla pide la clave: un `CB…` que termine en OTRA clave no es relleno y se
 * muestra.
 *
 * La clave se compara tal cual y sin ceros a la izquierda, porque el verificador la trae con LPAD 5
 * (`00095`) y Kepler escribe el relleno con la suya (`CB1395` para la clave `95`).
 *
 * ⚠️ Sólo decide qué se MUESTRA. Buscar sigue encontrando el producto por su relleno: quitarlo de la
 * búsqueda sería otra decisión, con su propia medición.
 */
export function esRellenoDeKepler(codigo: string | null | undefined, clave: string | null | undefined): boolean {
  const c = normalizarCodigoDeBarras(codigo);
  const k = String(clave ?? '').trim().toUpperCase();
  if (!k || !c.startsWith('CB')) return false;
  for (const sufijo of new Set([k, k.replace(/^0+/, '')])) {
    if (!sufijo || !c.endsWith(sufijo)) continue;
    if (/^[0-9]{0,2}$/.test(c.slice(2, c.length - sufijo.length))) return true;
  }
  return false;
}
