import { indexarMapa, paradasDeLaTarea, paradasQueFaltan, type UbicacionDelMapa } from './recorrido';

/**
 * `[ICR.SEG.19]` **Cuando la sucursal no tiene mapa de productos, el recorrido usa dónde SÍ se encontró.**
 *
 * ⛔ Medido en prod el 2026-12-28 sobre 8 Esquinas (INV-2026-00031): **cero** productos con lugar en el mapa,
 * y los **538** con diferencia sin recontar sí tienen guardado dónde los encontró el inventario. Sin este
 * respaldo, los 538 caerían en el único paso «Lo que no tiene lugar» y nadie sabría dónde ir a buscar.
 *
 * ⛔ `[ICR.SEG.28]` Los dos orígenes se SUMAN (Edgar, 2026-12-29). Hasta ese día el mapa mandaba y lo contado era sólo el
 * respaldo: en Padre Hidalgo, con un mapa sólo de tienda, el recuento cerraba sin que nadie fuera a la bodega.
 */
const MAPA: UbicacionDelMapa[] = [
  { code: 'TA011', zona: 'T', pasillo: 'A', pick_sequence: 20011 },
  { code: 'TA033', zona: 'T', pasillo: 'A', pick_sequence: 20033 },
  { code: 'BA012', zona: 'B', pasillo: 'A', pick_sequence: 1020012 },
];
const mapa = indexarMapa(MAPA);

describe('[ICR.SEG.19] el recorrido sin mapa de productos', () => {
  it('⛔ EL CASO DE 8 ESQUINAS: sin lugar en el mapa, lleva a donde se contó', () => {
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [], counted_bins: ['TA011', 'BA012'] }, mapa))
      .toEqual(['TA011', 'BA012']);
  });

  it('⛔ EL CASO DE PADRE HIDALGO: el mapa sólo trae la tienda y el inventario lo encontró en la bodega; va a los dos y no cierra sin la bodega', () => {
    const t = { task_id: 't', map_bins: ['TA033'], counted_bins: ['ta033', 'BA012'] };
    expect(paradasDeLaTarea(t, mapa)).toEqual(['TA033', 'BA012']);
    expect(paradasQueFaltan(t, mapa, [{ task_id: 't', bin_code: 'TA033' }])).toEqual(['BA012']);
  });

  it('sin mapa y sin lugar donde se contó: sigue el paso «Lo que no tiene lugar»', () => {
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [], counted_bins: [] }, mapa)).toEqual([null]);
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [] }, mapa)).toEqual([null]);
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [], counted_bins: null }, mapa)).toEqual([null]);
  });

  it('un lugar contado que este almacén no tiene no inventa una parada', () => {
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [], counted_bins: ['NO-EXISTE'] }, mapa)).toEqual([null]);
  });

  it('no repite, y respeta cómo escribe el código el mapa', () => {
    expect(paradasDeLaTarea({ task_id: 't', map_bins: [], counted_bins: [' ta011 ', 'TA011', 'ta011'] }, mapa))
      .toEqual(['TA011']);
  });

  it('⭐ el cierre usa las MISMAS paradas: contar las dos de lo contado cierra la tarea', () => {
    const t = { task_id: 't', map_bins: [], counted_bins: ['TA011', 'BA012'] };
    expect(paradasQueFaltan(t, mapa, [])).toEqual(['TA011', 'BA012']);
    expect(paradasQueFaltan(t, mapa, [{ task_id: 't', bin_code: 'ta011' }])).toEqual(['BA012']);
    expect(paradasQueFaltan(t, mapa, [{ task_id: 't', bin_code: 'TA011' }, { task_id: 't', bin_code: 'BA012' }])).toEqual([]);
  });
});
