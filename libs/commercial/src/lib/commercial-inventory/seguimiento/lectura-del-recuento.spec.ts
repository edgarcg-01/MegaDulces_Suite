/**
 * `[ICR.SEG.3]` Cómo se lee un recuento del seguimiento (regla confirmada por Edgar el 2026-12-09):
 * rectificación = recuento − Kepler al recontar; hallazgo = recuento contra lo que contó el inventario.
 * Los esperados están hechos a mano, no salen de la función.
 */
import { leerRecuento } from './seguimiento';

describe('[ICR.SEG.3] leerRecuento', () => {
  it('sin recuento no hay nada que leer', () => {
    expect(leerRecuento(null, 10, 8)).toEqual({ veredicto: null, rectificacion: null, hallazgo: null });
  });

  it('la sucursal encuentra lo que Kepler tiene al recontar: cuadra, sin rectificar', () => {
    // Inventario contó 8, Kepler al recontar dice 10 y la sucursal encuentra 10: el inventario se contó mal.
    expect(leerRecuento(10, 10, 8)).toEqual({ veredicto: 'cuadra', rectificacion: 0, hallazgo: 'mal_conteo' });
  });

  it('la sucursal confirma lo que contó el inventario y Kepler sigue distinto: diferencia, se rectifica', () => {
    // Inventario 8, sucursal 8, Kepler al recontar 13 (vendió 2 desde el corte de 15): hay que quitar 5.
    expect(leerRecuento(8, 13, 8)).toEqual({ veredicto: 'no_cuadra', rectificacion: -5, hallazgo: 'diferencia' });
  });

  it('lo escrito a cero aparece: mal conteo y se suma lo encontrado sobre lo que Kepler tenga', () => {
    // Nadie lo encontró (0), Kepler quedó en −1 por una venta después del cierre, la sucursal encuentra 4: +5.
    expect(leerRecuento(4, -1, 0)).toEqual({ veredicto: 'no_cuadra', rectificacion: 5, hallazgo: 'mal_conteo' });
  });

  it('sin el número de Kepler al recontar no hay veredicto ni rectificación, pero sí hallazgo', () => {
    expect(leerRecuento(7, null, 7)).toEqual({ veredicto: null, rectificacion: null, hallazgo: 'diferencia' });
  });

  it('sin lo que contó el inventario no hay hallazgo', () => {
    expect(leerRecuento(3, 5, null)).toEqual({ veredicto: 'no_cuadra', rectificacion: -2, hallazgo: null });
  });

  it('el kilo admite gramos y el ruido de la conversión no rompe el cuadre', () => {
    // 0.1 + 0.2 en binario no es 0.3: 3 bolsas de 0.1 kg contra 0.3 kg en Kepler cuadran.
    expect(leerRecuento(0.1 + 0.2, 0.3, 0.3)).toEqual({ veredicto: 'cuadra', rectificacion: 0, hallazgo: 'diferencia' });
    expect(leerRecuento(1.25, 1.5, 1)).toEqual({ veredicto: 'no_cuadra', rectificacion: -0.25, hallazgo: 'mal_conteo' });
  });
});
