// Sin `import ... from 'vitest'`: la config usa `globals: true` (ver buscar-en-cliente.spec.ts).
// eslint-disable-next-line @nx/enforce-module-boundaries -- sólo la prueba cruza las dos implementaciones (no se empaqueta)
import { stemVariants } from '../../../platform-core/src/lib/search/smart-search';
// eslint-disable-next-line @nx/enforce-module-boundaries -- sólo la prueba cruza el vocabulario del servidor con el del teléfono
import { SINONIMOS_CATALOGO as SINONIMOS_DEL_SERVIDOR, PALABRAS_RELLENO as RELLENO_DEL_SERVIDOR } from '../../../commercial/src/lib/commercial-quotes/catalog-search-terms';
import { PALABRAS_RELLENO, SINONIMOS_CATALOGO } from '@megadulces/contracts';
import { aUnErrorDeDedo, buscarEnCatalogoLocal, formasSinPlural, palabrasDeLaConsulta, ubicacionesDe, type FilaDelCatalogoLocal } from './buscar-producto-del-folio';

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
    // [ICR.13+13.E7] Con el vocabulario de la casa, «paleta» también trae «PAL …» (como el servidor), DESPUÉS de PALETAS.
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'paletas', null))).toEqual(['c', 'a']);
    expect(ids(buscarEnCatalogoLocal(CATALOGO, 'paleta', null))).toEqual(['c', 'a']);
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

  it('⛔ lo que no está no se inventa: «zzzz» no encuentra nada, y sin texto ni anaquel no se vuelca el catálogo', () => {
    expect(buscarEnCatalogoLocal(CATALOGO, 'zzzz', null).total).toBe(0);
    expect(buscarEnCatalogoLocal(CATALOGO, '', null)).toEqual({ modo: 'nada', productos: [], total: 0, aproximado: false });
  });

  it('⭐ singular/plural: la MISMA regla que stemVariants del servidor, palabra por palabra', () => {
    const palabras = ['paletas', 'pistaches', 'payasitos', 'bolsitas', 'escobones', 'gomitas', 'chocolates', 'mara', 'kinder', 'dulces', 'tres', 'cajas', '1kgs'];
    for (const p of palabras) expect(formasSinPlural(p).sort()).toEqual(stemVariants(p).sort());
  });
});

/**
 * ⭐⭐ `[ICR.13+13.E7]` El buscador del teléfono, tokenizado de verdad y con TODO el catálogo (Edgar, 2026-12-08,
 * 13+13 de La Piedad Abastos): sinónimos de la casa, relleno, pedazo de palabra, un error de dedo sólo si lo estricto
 * no trae nada, y lo que no está en el folio (lo movido) también, después de lo del folio.
 */
describe('[ICR.13+13.E7] buscador del teléfono tokenizado', () => {
  const CAT: FilaDelCatalogoLocal[] = [
    ...CATALOGO,
    fila('e', 'PALOMITAS ACME 50G', '50055', '7505000000055', 'TC063'),
    fila('f', 'MARIA GALLETA 200G', '60066', '7506000000066', 'TC064'),
    // Del catálogo completo (fuera del folio): un renglón por producto, con todos sus códigos y su marca.
    { product_id: 'g', sku: '70077', barcode: null, barcodes: ['7507000000077', '17507000000077'], product_name: 'CHOCOLATE ABUELITA TABLILLA', brand_name: 'Nestle', presentaciones: [{ unidad: 'PZA', factor: 1, es_nativa: true }], fuera_del_folio: true },
    // El mismo producto 'b' también viene en el catálogo completo: cuenta la fila del folio (trae ubicación).
    { product_id: 'b', sku: '30022', barcode: null, barcodes: ['7502000000022'], product_name: 'CHOC KINDER DELICE 10P', brand_name: 'Ferrero', fuera_del_folio: true },
  ];

  it('el vocabulario del teléfono ES el del servidor (un solo objeto, no una copia)', () => {
    expect(SINONIMOS_CATALOGO).toBe(SINONIMOS_DEL_SERVIDOR);
    expect(PALABRAS_RELLENO).toBe(RELLENO_DEL_SERVIDOR);
  });

  it('sinónimos de la casa como palabra completa: «paleta escobon» → PAL ESCOBON; «chocolate kinder» → CHOC KINDER', () => {
    expect(ids(buscarEnCatalogoLocal(CAT, 'paleta escobon', null))).toEqual(['a']);
    expect(ids(buscarEnCatalogoLocal(CAT, 'chocolate kinder', null))).toEqual(['b']);
    // CONTROL: «paleta» NO pega con PALOMITAS (el sinónimo «pal» es palabra completa, no pedazo).
    expect(ids(buscarEnCatalogoLocal(CAT, 'paleta', null))).not.toContain('e');
  });

  it('medidas pegadas al número: «piña kilo» encuentra «Piña enchilada 1KG»', () => {
    expect(ids(buscarEnCatalogoLocal(CAT, 'piña kilo', null))).toEqual(['d']);
  });

  it('las palabras de relleno no se exigen: «escobon de la mara» → PAL ESCOBON; sólo relleno se busca tal cual', () => {
    expect(palabrasDeLaConsulta('escobon de la mara')).toEqual(['escobon', 'mara']);
    expect(palabrasDeLaConsulta('de la')).toEqual(['de', 'la']);
    expect(ids(buscarEnCatalogoLocal(CAT, 'escobon de la mara', null))).toEqual(['a']);
  });

  it('pedazo de palabra: «choc» encuentra CHOCOLATE y CHOC; «kind del» encuentra KINDER DELICE', () => {
    expect(ids(buscarEnCatalogoLocal(CAT, 'choc', null)).sort()).toEqual(['b', 'g']);
    expect(ids(buscarEnCatalogoLocal(CAT, 'kind del', null))).toEqual(['b']);
  });

  it('también por la marca: «nestle» encuentra la tablilla (sólo suma: el servidor no busca por marca)', () => {
    expect(ids(buscarEnCatalogoLocal(CAT, 'nestle', null))).toEqual(['g']);
  });

  it('un error de dedo, SÓLO si lo estricto no trajo nada: «escobn», «kidner», «kindr» encuentran, y se dice aproximado', () => {
    for (const q of ['escobn', 'kidner', 'kindr', 'abuelita tablila']) {
      const r = buscarEnCatalogoLocal(CAT, q, null);
      expect(r.total, q).toBeGreaterThan(0);
      expect(r.aproximado, q).toBe(true);
    }
    expect(ids(buscarEnCatalogoLocal(CAT, 'escobn', null))).toEqual(['a']);
    // ⛔ Con resultado estricto, nada «parecido» se cuela: «mara» trae MARA y no MARIA (a un error de dedo).
    const estricto = buscarEnCatalogoLocal(CAT, 'mara', null);
    expect(ids(estricto)).toEqual(['a']);
    expect(estricto.aproximado).toBe(false);
    // ⛔ Palabras cortas (menos de 4) no se aproximan: «kin» pide la palabra tal cual.
    expect(buscarEnCatalogoLocal(CAT, 'kxn', null).total).toBe(0);
  });

  it('aUnErrorDeDedo: una de más, de menos, cambiada o dos vecinas volteadas; dos errores no', () => {
    expect(aUnErrorDeDedo('escobn', 'escobon')).toBe(true);
    expect(aUnErrorDeDedo('escobonn', 'escobon')).toBe(true);
    expect(aUnErrorDeDedo('escoban', 'escobon')).toBe(true);
    expect(aUnErrorDeDedo('ecsobon', 'escobon')).toBe(true);
    expect(aUnErrorDeDedo('ecsoban', 'escobon')).toBe(false);
    expect(aUnErrorDeDedo('escb', 'escobon')).toBe(false);
  });

  it('lo de FUERA del folio (lo movido) se encuentra, por nombre y por cualquiera de sus códigos', () => {
    expect(ids(buscarEnCatalogoLocal(CAT, 'abuelita', null))).toEqual(['g']);
    const r = buscarEnCatalogoLocal(CAT, '17507000000077', null);
    expect(ids(r)).toEqual(['g']);
    expect(r.productos[0]).toMatchObject({ por: 'codigo', barcode: '17507000000077', fuera_del_folio: true, marca: 'Nestle' });
    expect(r.productos[0].presentaciones).toEqual([{ unidad: 'PZA', factor: 1, es_nativa: true }]);
  });

  it('lo del folio va antes que lo de fuera, aunque lo de fuera case mejor; el mismo producto, UNA vez y con los datos del folio', () => {
    const r = buscarEnCatalogoLocal(CAT, 'choc', null);
    expect(ids(r)).toEqual(['b', 'g']);
    expect(r.productos[0]).toMatchObject({ product_id: 'b', fuera_del_folio: false, location: 'TC071 · BA053' });
    expect(buscarEnCatalogoLocal(CAT, 'kinder', null).total).toBe(1);
  });

  it('sin texto, hojear el anaquel NO trae lo de fuera del folio', () => {
    const r = buscarEnCatalogoLocal(CAT, '', anaquel('TC0'));
    expect(ids(r)).not.toContain('g');
    expect(r.productos.every((p) => !p.fuera_del_folio)).toBe(true);
  });
});
