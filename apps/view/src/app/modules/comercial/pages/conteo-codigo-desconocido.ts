/**
 * ⭐ `[ICR.Z1.29]` El texto de un código que no es de ningún producto, y qué ofrecer primero.
 *
 * Medido en prod el 2-dic (INV-2026-00023): en 1 h 30 se juntaron 28 capturas «sin nombre», ninguna resuelta,
 * y 15 de 15 códigos no existen en Kepler ni en el catálogo; seis son de 8 dígitos (11271680, 44026837…),
 * típicos de la etiqueta de precio o de una lectura mal hecha. Cada «sin nombre» frena la firma del acta.
 * Por eso lo primero que se ofrece es BUSCAR el producto por nombre; «sin nombre» queda para cuando de verdad
 * no aparece. Puro (lo prueba conteo-codigo-desconocido.spec.ts).
 */
export interface TextoCodigoDesconocido {
  /** Una línea: qué pasó y qué hacer. */
  texto: string;
  /** `true` si el código tiene menos de 12 dígitos: casi seguro una etiqueta interna o de precio. */
  probableEtiqueta: boolean;
}

/** Un EAN-13/UPC-A de producto tiene 12 o 13 dígitos; menos (EAN-8, etiquetas internas) es sospechoso. */
export function esProbableEtiquetaInterna(codigo: string | null | undefined): boolean {
  const c = String(codigo ?? '').trim();
  return /^\d+$/.test(c) && c.length < 12;
}

export function textoCodigoDesconocido(codigo: string | null | undefined): TextoCodigoDesconocido {
  const probableEtiqueta = esProbableEtiquetaInterna(codigo);
  return {
    probableEtiqueta,
    texto: probableEtiqueta
      ? 'Este código no es de ningún producto: parece una etiqueta de precio. Busca el producto por nombre.'
      : 'Este código no es de ningún producto. ¿Escaneaste la etiqueta de precio? Busca el producto por nombre.',
  };
}
