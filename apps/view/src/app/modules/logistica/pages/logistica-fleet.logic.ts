/**
 * FCO.R.3 — Flotilla › Nueva unidad / Editar unidad: ¿hay algo tecleado que se perdería al cerrar?
 *
 * Línea base medida el 2026-12-05 (prueba visual, antes del arreglo): con «ABC-1234» en la placa, Esc, la X y
 * «Cancelar» cerraban la ventana SIN preguntar y al reabrir la placa estaba vacía — 3 de 3.
 *
 * Se compara contra cómo se ABRIÓ la ventana, no con el `dirty` de Angular: teclear y borrar no es un cambio, y
 * abrir «Editar» y no tocar nada tampoco. Espacios sueltos y campo vacío valen lo mismo que nada.
 */

/** Lo que importa de un valor de formulario: texto sin espacios de más, y vacío ≡ nada. */
function normal(v: unknown): unknown {
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  return v === undefined ? null : v;
}

/** La huella del formulario: mismas claves, mismo orden, valores normalizados. */
export function huellaDeFormulario(valor: Record<string, unknown>): string {
  return JSON.stringify(Object.keys(valor).sort().map((k) => [k, normal(valor[k])]));
}

/** ¿El formulario cambió contra la huella que tenía al abrirse? */
export function hayCambios(huellaInicial: string, actual: Record<string, unknown>): boolean {
  return huellaDeFormulario(actual) !== huellaInicial;
}
