import { readFileSync } from 'node:fs';
import { posicionDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';

/**
 * `[IC.UB1]` — **La ubicación que publica el conteo sale del catálogo de `/almacen/ubicaciones`.**
 *
 * ## Qué protege
 *
 * La columna «Ubic.» del supervisor, el renglón que confirma el contador y el catálogo que se
 * lleva offline mostraban `public.products.location`. Esa columna **no es una ubicación**: tiene
 * **un solo valor distinto** en los 11,816 productos que la traen — la cadena `Z000` — y el folio
 * la copiaba al abrir, así que **3,005 de los 3,364 artículos de `INV-2026-00010`** la decían.
 *
 * Es el defecto más difícil de ver de su familia: la columna se veía **llena**. Un hueco se
 * cuestiona; un relleno uniforme se lee como dato y nadie lo audita.
 *
 * ## La medición que lo cierra (prod, 2026-11-27)
 *
 * El catálogo real existe desde la fase UB (ADR-090): **476 ubicaciones** en
 * `commercial.warehouse_bins` —471 de Padre Hidalgo— y **52 asignaciones** producto↔ubicación en
 * `commercial.bin_assignments`. De las 51 vivas, **ninguna** coincidía con `p.location` y **50**
 * discrepaban (`Z000` contra `TA011`): no eran dos versiones del mismo dato, eran un dato y un
 * relleno. Con el catálogo real, `INV-2026-00010` pasa de 3,005 ubicaciones dibujadas a **39
 * medidas**, y un producto puede traer varias (`TA011 · TA012 · TA013`).
 *
 * ⭐ Que la cobertura **baje** de 3,005 a 39 es el resultado correcto (regla 11): lo que no está
 * asignado se declara vacío, y recién entonces se puede ver cuánto falta por asignar.
 *
 * ## Alcance de lo que afirma
 *
 * ⛔ Lee el fuente: no ejerce los endpoints, que piden Postgres con `warehouse_bins` y
 * `bin_assignments` sembrados. Afirma que **ningún camino de lectura publica `p.location`** y que
 * los tres que publican ubicación la resuelven contra el catálogo de UB, por almacén. NO afirma
 * «hay 39 con ubicación»: ése es un dato de prod y se vuelve a medir, no se congela acá.
 *
 * ⚠️ Sin `import` de `vitest`: el runner del monorepo inyecta los globales y el import explícito
 * deja el archivo sin cargar.
 */

const FUENTE = readFileSync(join(__dirname, 'inventory-count.service.ts'), 'utf8')
  .split(String.fromCharCode(13))
  .join('');
/** `[ICR.PB.4]` La foto del libro del folio total vive aquí: la comparten abrir y cortar un preconteo. */
const FOTO = readFileSync(join(__dirname, 'preconteo.ts'), 'utf8').split(String.fromCharCode(13)).join('');
const fotoDelLibro = (src: string) => {
  // ⛔ Antes devolvía '' cuando no hallaba la firma, y un '' hace pasar en falso a
  // `split(…).length - 1 === 0`, que es justo lo que la prueba negativa de más abajo mide.
  // `posicionDe` lanza y nombra el ancla que se perdió.
  const i = posicionDe(src, 'export async function sembrarFotoDelLibro(');
  return src.slice(i, posicionDe(src, '\n}\n', i));
};

/** El cuerpo de un método del servicio, del `async <nombre>(` al `async ` siguiente. */
function metodo(src: string, nombre: string): string {
  const desde = src.indexOf(`async ${nombre}(`);
  if (desde < 0) return '';
  const hasta = src.indexOf('\n  async ', desde + 10);
  return src.slice(desde, hasta > desde ? hasta : undefined);
}

/** El tramo de `src` entre la condición `desde` y la siguiente `hasta` (una rama del `if`). */
function rama(src: string, desde: string, hasta: string): string {
  const i = src.indexOf(desde);
  if (i < 0) return '';
  const j = src.indexOf(hasta, i + desde.length);
  return src.slice(i, j > i ? j : undefined);
}

/** El fuente sin comentarios de bloque ni de línea: lo que de verdad corre. */
const CODIGO = FUENTE.split('\n')
  .filter((l) => !l.trimStart().startsWith('*') && !l.trimStart().startsWith('//') && !l.trimStart().startsWith('/*'))
  .join('\n');

describe('[IC.UB1] la ubicación sale del catálogo de /almacen/ubicaciones', () => {
  it('CONTROL — el instrumento encuentra los métodos y no se trae medio archivo', () => {
    for (const n of ['listItems', 'counterCatalog', 'getProgress', 'submitCount']) {
      expect(metodo(FUENTE, n), `no se encontró ${n}()`).not.toBe('');
    }
    // Cota floja a propósito: lo que vigila es que el ancla no se traiga medio archivo (son
    // ~28,000 caracteres), no el largo exacto del método — si no, cada línea que se le agregue
    // rompe el control por un motivo que no es el que vigila.
    // (2-dic) 6,000 → 8,000: `[ICR.UI.10]` le sumó la unidad base al filtro `sin_equivalencia` (6,149).
    expect(metodo(FUENTE, 'listItems').length, 'el ancla de listItems falló').toBeLessThan(8000);
    // Y el filtro de comentarios no se comió el código: lo que queda sigue teniendo los métodos.
    expect(CODIGO).toContain('async listItems(');
  });

  it('⛔ NINGÚN camino de lectura publica public.products.location', () => {
    expect(CODIGO).not.toContain('p.location');
    expect(CODIGO).not.toContain('prod.location');
    expect(CODIGO).not.toContain('prodInfo?.location');
    expect(CODIGO).not.toMatch(/location\s*:\s*\w+\.location/);
  });

  it('la fuente de la ubicación es la vista derivada de UB, por almacén', () => {
    expect(FUENTE).toContain('const UBICACION_DEL_PRODUCTO');
    // `[ICR.0.2]` Ya no se arman las uniones acá: las hace la vista, una sola vez, para que
    // el surtido y el conteo no vuelvan a separarse (el conteo no excluía las ubicaciones
    // dadas de baja y el surtido sí).
    expect(FUENTE).toContain('commercial.v_product_bin_location');
    expect(CODIGO, 'volvió a unir las tablas a mano').not.toContain('commercial.bin_assignments');
    expect(CODIGO, 'volvió a unir las tablas a mano').not.toContain('commercial.warehouse_bins');
    // Por almacén: una ubicación de Padre Hidalgo no vale para La Piedad.
    expect(FUENTE).toContain('v.warehouse_id = ?::uuid');
  });

  it('los TRES caminos que publican ubicación usan el mismo resolvedor', () => {
    for (const n of ['listItems', 'counterCatalog', 'getProgress']) {
      expect(metodo(FUENTE, n), `${n}() no usa el catálogo de UB`).toContain(
        'UBICACION_DEL_PRODUCTO',
      );
    }
    // submitCount lo usa por el helper, no por el LATERAL.
    expect(metodo(FUENTE, 'submitCount')).toContain('this.codigosDeUbicacion(');
  });

  it('el folio ya no SIEMBRA la constante al abrirse', () => {
    // El método que abre el folio se llama `openCount` (`createCount` no existe: el `||`
    // de antes caía siempre al archivo entero sin decirlo).
    const seed = metodo(FUENTE, 'openCount');
    expect(seed, 'no se encontró openCount()').not.toBe('');
    expect(seed).not.toContain('p.location');
    // Las dos ramas que sembraban desde public.products ahora siembran vacío.
    // `[ICR.M26]` (a827b231e) rearmó la rama del ERP sobre un CTE `universo` («jamás debemos
    // limitar los productos»): la cantidad pasó de `e.qty_stock_units` a `un.expected`, y la
    // ubicación sigue sembrándose NULL.
    // `[ICR.Z0.1]` (agente B) El folio TOTAL siembra en su propia rama (`erp_libro`) la FOTO DEL
    // CORTE desde `analytics.v_inventory_count_book`, con el MISMO `universo un`: ahora son DOS
    // ramas que siembran `un.expected`, y cada una tiene que sembrar la ubicación vacía. Se fija
    // por rama, no por conteo global: un total que copiara la ubicación y un cíclico que dejara
    // de sembrar sumarían «2» igual.
    // `[ICR.PB.4]` La rama `erp_libro` delega en `sembrarFotoDelLibro` (preconteo.ts): la MISMA foto abre un
    // folio total y corta uno preconteado. Se fija que la rama delegue y que la foto siembre la ubicación vacía.
    const libroRama = rama(seed, "stockSource === 'erp_libro'", "stockSource === 'erp'");
    const libro = fotoDelLibro(FOTO);
    const erp = rama(seed, "stockSource === 'erp'", "stockSource === 'inventory'");
    expect(libroRama, 'la rama del folio total (erp_libro) no usa la foto compartida').toContain('sembrarFotoDelLibro(');
    expect(libro, 'no se encontró la foto del folio total (erp_libro)').toContain('analytics.v_inventory_count_book');
    expect(libro).not.toContain('p.location');
    expect(erp, 'no se encontró la rama del cíclico (erp)').toContain('analytics.v_erp_stock_on_hand');
    expect(libro.split('NULL::text, un.expected').length - 1, 'el total no siembra la ubicación vacía').toBe(1);
    expect(erp.split('NULL::text, un.expected').length - 1, 'el cíclico no siembra la ubicación vacía').toBe(1);
    expect(seed.split('NULL::text, un.expected').length - 1).toBe(1);
    expect(seed.split('NULL::text, s.quantity').length - 1).toBe(1);
    // La rama de `inventory.warehouse_stock` tampoco siembra ubicación.
    expect(seed).toContain("ws.sku, NULL, ws.quantity");
  });

  it('PRUEBA NEGATIVA — si la siembra del ERP vuelve a copiar la ubicación, el conteo lo ve', () => {
    const seed = metodo(FUENTE, 'openCount');
    const mutante = seed.split('NULL::text, un.expected').join('p.location, un.expected');
    expect(mutante, 'la mutación no aplicó').not.toBe(seed);
    expect(mutante.split('NULL::text, un.expected').length - 1).toBe(0);
    expect(mutante).toContain('p.location');
  });

  it('PRUEBA NEGATIVA — si SÓLO el folio total vuelve a copiar la ubicación, su rama lo ve', () => {
    const seed = metodo(FUENTE, 'openCount');
    // `[ICR.PB.4]` La foto del total vive en preconteo.ts: se muta ESA, y el cíclico (en el servicio) no se toca.
    const mutante = FOTO.replace('NULL::text, un.expected', 'p.location, un.expected');
    expect(mutante, 'la mutación no aplicó').not.toBe(FOTO);
    const libro = fotoDelLibro(mutante);
    const erp = rama(seed, "stockSource === 'erp'", "stockSource === 'inventory'");
    expect(libro.split('NULL::text, un.expected').length - 1).toBe(0);
    expect(libro).toContain('p.location');
    // CONTROL: la del cíclico sigue intacta (la negativa no la tocó).
    expect(erp.split('NULL::text, un.expected').length - 1).toBe(1);
  });

  it('un producto en varias ubicaciones las devuelve todas, en orden de recorrido', () => {
    expect(FUENTE).toContain('string_agg(v.bin_code');
    expect(FUENTE).toContain('ORDER BY v.pick_sequence');
  });

  it('`[ICR.0.3]` el renglón dice su TRAMO y cuántos ocupa, no sólo sus códigos', () => {
    expect(FUENTE).toContain('AS tramo');
    expect(FUENTE).toContain('AS tramos');
    // El tramo viaja en el contrato del renglón, no sólo en el SQL.
    expect(FUENTE).toContain('tramo: string | null;');
    expect(FUENTE).toContain('tramos: number;');
    // `[ICR.0.4]` Y la lista del supervisor lo publica.
    expect(metodo(FUENTE, 'listItems')).toContain('ub.tramo AS tramo');
  });

  it('PRUEBA NEGATIVA — si alguien reinstala la constante, el candado se pone ROJO', () => {
    const mutante = CODIGO.split('location: null,').join('location: prod.location ?? null,');
    expect(mutante, 'la mutación no aplicó: el candado no probaría nada').not.toBe(CODIGO);
    expect(mutante).toContain('prod.location');
    expect(mutante).toMatch(/location\s*:\s*\w+\.location/);
  });
});
