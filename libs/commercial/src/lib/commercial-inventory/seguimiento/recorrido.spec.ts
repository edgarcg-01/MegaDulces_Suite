import { armarRecorrido, indexarMapa, PASO_SIN_LUGAR, paradasDeLaTarea, paradasQueFaltan, type UbicacionDelMapa } from './recorrido';
import { LISTA_PARADA, LISTAS_SEGUIMIENTO, SQL_LISTAS_SEGUIMIENTO } from './seguimiento';

/**
 * `[ICR.SEG.14]` El recorrido. Los números del mapa son los de La Piedad Abastos (sucursal 02, medido el 18-dic): la tienda
 * va de `pick_sequence` 20011 (pasillo A) a 140011 (G), la bodega de 1020011 (A) a 1120011 (F). El orden NO se le pide a
 * `pick_sequence` solo: en otra sucursal podría numerar la bodega primero, y DS14 dice tienda primero.
 */
const MAPA: UbicacionDelMapa[] = [
  { code: 'TA033', zona: 'T', pasillo: 'A', pick_sequence: 20033 },
  { code: 'TA011', zona: 'T', pasillo: 'A', pick_sequence: 20011 },
  { code: 'TF123', zona: 'T', pasillo: 'F', pick_sequence: 120123 },
  { code: 'BA012', zona: 'B', pasillo: 'A', pick_sequence: 1020012 },
  // Una bodega numerada ANTES que la tienda: el orden sigue siendo tienda primero.
  { code: 'BC001', zona: 'B', pasillo: 'C', pick_sequence: 5 },
];
const mapa = indexarMapa(MAPA);

describe('[ICR.SEG.14] el recorrido por pasillos', () => {
  it('⭐ la tienda completa y luego la bodega; dentro, por pasillo y en el orden del mapa (DS14)', () => {
    const pasos = armarRecorrido(
      [
        { task_id: 'choc', map_bins: ['BA012', 'TA033'] },
        { task_id: 'chicle', map_bins: ['tf123 '] },
        { task_id: 'paleta', map_bins: ['TA011', 'BC001'] },
      ],
      mapa,
      [],
    );
    expect(pasos.map((p) => p.clave)).toEqual(['T-A', 'T-F', 'B-A', 'B-C']);
    expect(pasos[0].paradas).toEqual([
      { bin_code: 'TA011', task_ids: ['paleta'] },
      { bin_code: 'TA033', task_ids: ['choc'] },
    ]);
    // El producto que está en las dos zonas aparece en las dos paradas (DS13).
    expect(pasos.flatMap((p) => p.paradas).filter((s) => s.task_ids.includes('choc')).map((s) => s.bin_code)).toEqual(['TA033', 'BA012']);
  });

  it('lo que no tiene lugar en el mapa, o cuyo lugar no existe en este almacén, va al último paso (DS15)', () => {
    const pasos = armarRecorrido(
      [
        { task_id: 'sin-mapa', map_bins: [] },
        { task_id: 'de-otro-almacen', map_bins: ['ZZ999'] },
        { task_id: 'choc', map_bins: ['TA033'] },
      ],
      mapa,
      [],
    );
    expect(pasos.map((p) => p.clave)).toEqual(['T-A', PASO_SIN_LUGAR]);
    expect(pasos[1].paradas).toEqual([{ bin_code: null, task_ids: ['sin-mapa', 'de-otro-almacen'] }]);
  });

  it('una parada contada sale del recorrido; un paso sin nada pendiente no aparece', () => {
    const tareas = [{ task_id: 'choc', map_bins: ['TA033', 'BA012'] }];
    expect(armarRecorrido(tareas, mapa, [{ task_id: 'choc', bin_code: 'ta033' }]).map((p) => p.clave)).toEqual(['B-A']);
    expect(armarRecorrido(tareas, mapa, [{ task_id: 'choc', bin_code: 'TA033' }, { task_id: 'choc', bin_code: 'BA012' }])).toEqual([]);
  });

  it('⛔ la tarea cierra sólo cuando TODAS las ubicaciones de su mapa tienen parada; una parada en otro lugar no la cierra', () => {
    const choc = { task_id: 'choc', map_bins: ['TA033', 'BA012', 'TA033'] };
    expect(paradasDeLaTarea(choc, mapa)).toEqual(['TA033', 'BA012']);
    expect(paradasQueFaltan(choc, mapa, [{ task_id: 'choc', bin_code: 'TA033' }])).toEqual(['BA012']);
    // «Lo vi en otro lugar» (TF123) no cuenta como la bodega.
    expect(paradasQueFaltan(choc, mapa, [{ task_id: 'choc', bin_code: 'TA033' }, { task_id: 'choc', bin_code: 'TF123' }])).toEqual(['BA012']);
    // La parada de OTRO producto en la misma ubicación tampoco.
    expect(paradasQueFaltan(choc, mapa, [{ task_id: 'choc', bin_code: 'TA033' }, { task_id: 'paleta', bin_code: 'BA012' }])).toEqual(['BA012']);
    expect(paradasQueFaltan(choc, mapa, [{ task_id: 'choc', bin_code: 'TA033' }, { task_id: 'choc', bin_code: 'BA012' }])).toEqual([]);
  });

  it('sin lugar, cierra con su única parada sin ubicación', () => {
    const t = { task_id: 'x', map_bins: [] };
    expect(paradasQueFaltan(t, mapa, [])).toEqual([null]);
    expect(paradasQueFaltan(t, mapa, [{ task_id: 'x', bin_code: null }])).toEqual([]);
  });
});

describe('[ICR.SEG.14] las paradas, apartadas del inventario', () => {
  it('⛔ no son tareas (no se toman ni se vencen), pero la compuerta y el informe del folio sí las apartan', () => {
    expect(LISTAS_SEGUIMIENTO).not.toContain(LISTA_PARADA);
    // `[ICR.SEG.28]` La tarea que se mandó contar otra vez tampoco es un recuento del inventario.
    expect(SQL_LISTAS_SEGUIMIENTO.split(', ')).toEqual(["'seguimiento_buscar'", "'seguimiento_recontar'", "'seguimiento_parada'", "'seguimiento_sustituida'"]);
  });
});
