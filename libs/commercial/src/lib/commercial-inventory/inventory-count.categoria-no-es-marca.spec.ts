import { readFileSync } from 'node:fs';
import { tramoDe } from '@megadulces/contracts/testing/recorte-de-fuente';
import { join } from 'node:path';

/**
 * `[IC.F13]` — **Lo que viaja como marca tiene que SER la marca.**
 *
 * ## Qué protege
 *
 * `GET /counts/resolve` mandaba `brand_name: inv.categoria`, y la pantalla del contador lo pintaba
 * junto al SKU como un dato del producto: **«00203 · 341»**. No es una marca ni es un nombre: es el
 * CÓDIGO de la categoría.
 *
 * ## La medición que lo cierra (prod, 2026-11-26)
 *
 * De **10,266** productos de `inventory.products`, **9,321** traen categoría y los **9,321 son
 * numéricos** —492 códigos distintos—: *nunca* fue un nombre de marca, en ninguna fila. El **97.1 %**
 * casa con `catalog.categories.code`, y ahí `341` es **«PROMOCIONES»** — que es exactamente lo que
 * era el producto del hallazgo (`$330 NESTLE = GRATIS 1 LONCHERA`).
 *
 * Por eso el arreglo no es borrar el dato: es mandar el **nombre**, en un campo que dice qué trae.
 * Y si el código no casa (2.9 %), no se manda nada — un «341» suelto no le dice nada a quien cuenta.
 *
 * ## Alcance de lo que afirma
 *
 * ⛔ Lee el fuente: no ejerce el endpoint, que pide Postgres con `inventory.products` y
 * `catalog.categories` sembrados. Afirma que **el campo equivocado ya no se llena con la categoría**
 * y que el nombre sale de la tabla de categorías. No afirma «el 97.1 % sigue casando»: eso es un
 * dato de prod y se vuelve a medir, no se congela acá.
 *
 * ⚠️ Sin `import` de `vitest`: el runner del monorepo inyecta los globales y el import explícito
 * deja el archivo sin cargar.
 */

const FUENTE = readFileSync(join(__dirname, 'inventory-count.service.ts'), 'utf8')
  .split(String.fromCharCode(13))
  .join('');

/** La rama de `resolveProduct()` que contesta desde `inventory.products`. */
function ramaInventario(src: string): string {
  const desde = src.indexOf('async resolveProduct(');
  if (desde < 0) return '';
  const hasta = src.indexOf('// 2) Fallback', desde);
  if (hasta <= desde) return '';
  return src.slice(desde, hasta);
}

/**
 * El cuerpo ENTERO de `resolveProduct()`: desde su firma hasta la firma del siguiente método
 * de la clase (una línea con dos espacios de sangría seguida de un identificador y `(`).
 *
 * `[ICR.M49]` (314d3f155) declaró la forma común de las dos ramas en la interfaz
 * `ProductoIdentificado`, así que `category_name:` aparece también ahí: contar en el archivo
 * entero ya no dice nada de las ramas. Se cuenta dentro del método.
 */
function metodoResolveProduct(src: string): string {
  const desde = src.indexOf('async resolveProduct(');
  if (desde < 0) return '';
  const firma = /\n  (?:public |private |protected )?(?:async )?[A-Za-z_]\w*\s*\(/g;
  firma.lastIndex = desde + 1;
  const sig = firma.exec(src);
  return src.slice(desde, sig ? sig.index : src.length);
}

/** Cuántas FIRMAS de método (sangría de clase) hay en un pedazo de fuente. */
const firmasDeMetodo = (s: string) =>
  (s.match(/\n  (?:public |private |protected )?(?:async )?[A-Za-z_]\w*\s*\(/g) || []).length;

describe('[IC.F13] la categoría no se manda como marca', () => {
  const rama = ramaInventario(FUENTE);
  const metodo = metodoResolveProduct(FUENTE);

  /**
   * ⚠️ Antes se pedía `rama.length < 3000`. `[ICR.M56]` (e98a211bb) y `[ICR.M58]` (aed882edd)
   * le agregaron a esta rama el almacén del folio y la resolución del `product_id` dentro del
   * folio —con su explicación—, y la rama legítima mide hoy ~4,900 caracteres. El tamaño era
   * un sustituto de lo que de verdad se quería saber —«el ancla no se comió medio archivo»—, y
   * eso se afirma ahora DIRECTO: un solo `return {`, ninguna otra firma de método adentro, y
   * nada de la rama comercial.
   */
  it('CONTROL — la rama existe, no viene vacía y es UNA rama, no medio archivo', () => {
    expect(rama, 'no se encontró resolveProduct()').not.toBe('');
    expect(rama).toContain('product_id: null');
    expect(rama).toContain("source: 'inventory'");
    expect(rama, 'se coló la rama comercial: el ancla de fin falló').not.toContain("source: 'catalog'");
    expect((rama.match(/return \{/g) || []).length, 'una rama devuelve UNA vez').toBe(1);
    expect(firmasDeMetodo(rama), 'el bloque cruzó a otro método: el ancla falló').toBe(0);
    // Cota holgada, sólo para el caso de un ancla perdida (el archivo mide >100 KB).
    expect(rama.length, 'el bloque es sospechosamente grande: el ancla falló').toBeLessThan(12000);
  });

  it('CONTROL — el método entero contiene las DOS ramas y termina donde empieza el siguiente', () => {
    expect(metodo).toContain("source: 'inventory'");
    expect(metodo).toContain("source: 'catalog'");
    expect(metodo).not.toContain('async counterProgress(');
    expect(firmasDeMetodo(metodo)).toBe(0);
  });

  it('⛔ en NINGUNA parte del servicio se llena brand_name con la categoría', () => {
    expect(FUENTE).not.toMatch(/brand_name\s*:\s*inv\.categoria/);
    expect(FUENTE).not.toMatch(/brand_name\s*:\s*\w+\.categoria/);
  });

  it('el nombre sale de catalog.categories por su código, y va en su propio campo', () => {
    expect(rama).toContain("trx('catalog.categories')");
    expect(rama).toContain('code: inv.categoria');
    expect(rama).toContain('category_name:');
  });

  it('las dos ramas tienen la misma forma: nadie recibe el campo como undefined', () => {
    const ramas = metodo.split('category_name:').length - 1;
    expect(ramas, 'una de las dos ramas de resolveProduct no manda category_name').toBe(2);
    // Y cada rama la suya: no vale que una lo mande dos veces y la otra ninguna.
    expect(rama).toContain('category_name:');
    expect(tramoDe(metodo, '// 2) Fallback')).toContain('category_name:');
    // `[ICR.M49]` La forma común está declarada en la interfaz, y ahí el campo NO es opcional.
    expect(FUENTE).toMatch(/interface ProductoIdentificado \{[^}]*\n\s*category_name: string \| null;/);
  });

  it('PRUEBA NEGATIVA — si una rama deja de mandar category_name, el conteo lo ve', () => {
    const fallback = metodo.indexOf('// 2) Fallback');
    const mutante =
      metodo.slice(0, fallback) + metodo.slice(fallback).replace(/\n\s*category_name: null,/, '');
    expect(mutante, 'la mutación no aplicó').not.toBe(metodo);
    expect(mutante.split('category_name:').length - 1).toBe(1);
  });

  it('PRUEBA NEGATIVA — con la vieja asignación, el candado se pone ROJO', () => {
    const mutante = rama.split('brand_name: null,').join('brand_name: inv.categoria ?? null,');
    expect(mutante, 'la mutación no aplicó: el candado no probaría nada').not.toBe(rama);
    expect(mutante).toMatch(/brand_name\s*:\s*inv\.categoria/);
  });
});
