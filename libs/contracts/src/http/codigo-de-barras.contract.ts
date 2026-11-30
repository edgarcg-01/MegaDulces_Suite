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
