/**
 * `[ICR.UM.1]` El servidor decide con la tabla del contrato: si alguien cambia el tipo de una unidad en la tabla, el rechazo
 * cambia con ella y no hace falta tocar nada más. Es lo que evita que el servidor y el teléfono vuelvan a discrepar.
 */
import { UNIDADES_DE_MEDIDA } from '@megadulces/contracts';
import { cantidadInvalida, FRACCION_EN_UNIDAD_ENTERA } from './presentaciones';

describe('[ICR.UM.1] cantidadInvalida lee la tabla', () => {
  it.each(UNIDADES_DE_MEDIDA.map((u) => [u.codigo, u.tipo] as const))('%s (%s): 2.5 vale sólo si es decimal; 2 vale siempre', (codigo, tipo) => {
    expect(cantidadInvalida(codigo, 2.5)).toBe(tipo === 'decimal' ? null : FRACCION_EN_UNIDAD_ENTERA);
    expect(cantidadInvalida(codigo, 2)).toBeNull();
  });
  it('⛔ sin unidad, una fracción no entra', () => {
    expect(cantidadInvalida(null, 2.5)).toBe(FRACCION_EN_UNIDAD_ENTERA);
  });
});
