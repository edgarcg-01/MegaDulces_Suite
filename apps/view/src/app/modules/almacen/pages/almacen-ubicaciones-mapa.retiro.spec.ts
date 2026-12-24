import { textoDeConfirmarRetiro, textoDeRetiro } from './almacen-ubicaciones-mapa.component';

/**
 * `[UB.PL.20]` Lo que se dice antes y después de retirar un mueble, desde D-R6.2 (firmada el 2026-12-21):
 * sus ubicaciones se quedan con su código y sin mueble, y se dice cuántas. Lo que dice un servidor anterior
 * (sin `ubicaciones_sin_mueble`) sigue en `almacen-ubicaciones-mapa.spec.ts`, sin cambios.
 */
describe('[UB.PL.20] lo que se dice después de retirar un mueble con ubicaciones', () => {
  it('dice cuántas siguen con su código, sin mueble, en singular y plural', () => {
    expect(textoDeRetiro({ id: 'x', nombre: 'Cabecera E', caras: 1, ubicaciones_de_baja: 0, ubicaciones_sin_mueble: 6 }))
      .toBe('Cabecera E salió del croquis con su cara. Sus 6 ubicaciones siguen con su código, sin mueble.');
    expect(textoDeRetiro({ id: 'x', nombre: 'Isla F', caras: 1, ubicaciones_de_baja: 0, ubicaciones_sin_mueble: 1 }))
      .toBe('Isla F salió del croquis con su cara. Su ubicación sigue con su código, sin mueble.');
  });

  it('con bajas y activas, dice las dos', () => {
    expect(textoDeRetiro({ id: 'x', nombre: 'Pasillo A', caras: 2, ubicaciones_de_baja: 3, ubicaciones_sin_mueble: 8 }))
      .toBe('Pasillo A salió del croquis con sus 2 caras. Sus 8 ubicaciones siguen con su código, sin mueble. También 3 dadas de baja se quedan sin mueble.');
  });

  it('⛔ una caja, sin ubicaciones, no inventa la frase', () => {
    expect(textoDeRetiro({ id: 'x', nombre: 'Caja 1', caras: 1, ubicaciones_de_baja: 0, ubicaciones_sin_mueble: 0 })).toBe('Caja 1 salió del croquis con su cara.');
  });
});

describe('[UB.PL.20] la pregunta antes de retirar', () => {
  it('habla de ubicaciones sólo si el mueble las tiene, y cuenta las caras en singular y plural', () => {
    expect(textoDeConfirmarRetiro('Cabecera E', 1, true)).toBe('Se retira Cabecera E del croquis con su cara. Sus ubicaciones se quedan con su código, sin mueble.');
    expect(textoDeConfirmarRetiro('Pasillo A', 2, true)).toBe('Se retira Pasillo A del croquis con sus 2 caras. Sus ubicaciones se quedan con su código, sin mueble.');
    expect(textoDeConfirmarRetiro('Caja 1', 1, false)).toBe('Se retira Caja 1 del croquis con su cara.');
  });
});
