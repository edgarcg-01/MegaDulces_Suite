import { esProbableEtiquetaInterna, textoCodigoDesconocido } from './conteo-codigo-desconocido';

/** `[ICR.Z1.29]` Casos reales del 2-dic (INV-2026-00023). */
describe('[ICR.Z1.29] código que no es de ningún producto', () => {
  it('8 dígitos (11271680) = probable etiqueta de precio, y lo dice', () => {
    const t = textoCodigoDesconocido('11271680');
    expect(t.probableEtiqueta).toBe(true);
    expect(t.texto).toBe('Este código no es de ningún producto: parece una etiqueta de precio. Busca el producto por nombre.');
  });

  it('13 dígitos (7501060406243) = código de producto que no conocemos: pregunta y manda a buscar', () => {
    const t = textoCodigoDesconocido('7501060406243');
    expect(t.probableEtiqueta).toBe(false);
    expect(t.texto).toBe('Este código no es de ningún producto. ¿Escaneaste la etiqueta de precio? Busca el producto por nombre.');
  });

  it('⛔ NEGATIVA: 12 dígitos (UPC-A) no es etiqueta; texto o vacío tampoco', () => {
    expect(esProbableEtiquetaInterna('750106040624')).toBe(false);
    expect(esProbableEtiquetaInterna('CHOCOLATE')).toBe(false);
    expect(esProbableEtiquetaInterna('')).toBe(false);
    expect(esProbableEtiquetaInterna(null)).toBe(false);
  });
});
