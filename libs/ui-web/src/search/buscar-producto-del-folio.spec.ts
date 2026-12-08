// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver buscar-en-cliente.spec.ts).
// eslint-disable-next-line @nx/enforce-module-boundaries -- sólo la prueba cruza las dos implementaciones (no se empaqueta)
import { stemVariants } from '../../../platform-core/src/lib/search/smart-search';
import { buscarEnCatalogoLocal, formasSinPlural, ubicacionesDe, type FilaDelCatalogoLocal } from './buscar-producto-del-folio';

/**
 * `[ICR.Z1.18]` La búsqueda SIN SEÑAL de la hoja «Buscar producto». El caché del folio repite el
 * producto por cada llave (código, código normalizado, SKU): las filas de abajo lo reproducen.
 */
const fila = (id: string, nombre: string, sku: string, barcode: string | null, location: string | null = null): FilaDelCatalogoLocal => ({
  product_id: id, sku, barcode, product_name: nombre, location,
});
const CATALOGO: FilaDelCatalogoLocal[] = [
  fila('a', 'PAL ESCOBON BLUE MARA /40', '20011', '7501000000011', 'TC062'),
  fila('a', 'PAL ESCOBON BLUE MARA /40', '20011', '7501000000011', 'TC062'), // la llave por SKU
  fila('b', 'CHOC KINDER DELICE 10P', '30022', '7502000000022', 'TC071 · BA053'),
  fila('c', 'PALETAS PAYASO 12P', '20019', null, null),
  fila('d', 'Piña enchilada 1KG', '40033', '7503000000033', 'TC061'),
];
const anaquel = (codigo: string) => (f: FilaDelCatalogoLocal) => ubicacionesDe(f.location).some((u) => u.startsWith(codigo));
const ids = (r: { productos: { product_id: string | null }[] }) => r.productos.map((p) => p.product_id);

describe('[ICR.Z1.18] buscar producto sin señal', () => {
  it('cada palabra, en cualquier orden, sin acentos; un producto aparece UNA vez', () => {
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'mara escobon', null))).toEqual(['a']);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'pina', null))).toEqual(['d']);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'ENCHILADA piña', null))).toEqual(['d']);
  });

  it('singular y plural: «paletas» encuentra PALETAS y «escobones» encuentra ESCOBON', () => {
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'paletas', null))).toEqual(['c']);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'paleta', null))).toEqual(['c']);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'escobones', null))).toEqual(['a']);
  });

  it('código: el de barras o el SKU exacto gana; el prefijo de SKU también busca', () => {
    const r = buscarEnCatalogoLocal(CATALOGO, '7502000000022', null);
    expect(ids(r)).toEqual(['b']);
    expect(r.productos[0].por).toBe('codigo');
    expect(ids(buscarEnCatalogoLocal(CATALOGO, '2001', null)).sort()).toEqual(['a', 'c']);
  });

  it('con anaquel: los suyos primero; sin texto, lista los del anaquel para hojear', () => {
    const r = buscarEnCatalogoLocal(CATALOGO, 'p', anaquel('TC07'));
    expect(r.modo).toBe('anaquel'); // 1 carácter: no busca, hojea
    expect(ids(r)).toEqual(['b']);
    const conTexto = buscarEnCatalogoLocal(CATALOGO, '200', anaquel('TC06'));
    expect(conTexto.productos[0].en_este_anaquel).toBe(true);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, '', anaquel('TC06')))).toEqual(['d', 'a']); // orden del mapa: TC061, TC062
  });

  it('el código exacto gana aunque sea de otro anaquel', () => {
    expect(ids(buscarEnCatalogoLocal(CATALOGO, '7502000000022', anaquel('TC06')))).toEqual(['b']);
  });

  it('⛔ lo que no está no se inventa: sin trigramas «escobn» no encuentra, y sin texto ni anaquel no se vuelca el catálogo', () => {
    expect(buscarEnCatalogoLocal(CATALOGO, 'escobn', null).total).toBe(0);
    expect(buscarEnCatalogoLocal(CATALOGO, '', null)).toEqual({ modo: 'nada', productos: [], total: 0 });
  });

  it('⭐ singular/plural: la MISMA regla que stemVariants del servidor, palabra por palabra', () => {
    const palabras = ['paletas', 'pistaches', 'payasitos', 'bolsitas', 'escobones', 'gomitas', 'chocolates', 'mara', 'kinder', 'dulces', 'tres', 'cajas', '1kgs'];
    for (const p of palabras) expect(formasSinPlural(p).sort()).toEqual(stemVariants(p).sort());
  });
});
