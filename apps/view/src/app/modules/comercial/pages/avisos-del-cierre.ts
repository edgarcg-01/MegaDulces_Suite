/**
 * `[ICR.8E.13]` `[ICR.8E.17]` Lo que el servidor pregunta antes de cerrar un anaquel
 * (`libs/commercial/.../avisos-al-cerrar.ts`). ⛔ Sin cantidades: el conteo es ciego.
 */
export interface AvisoAlCerrar {
  clave: string;
  tipo: 'igual_a_otro' | 'nivel_vacio_con_mapa' | string;
  texto: string;
  productos?: string[];
}

/** Las preguntas que trae el rechazo; vacío = es otro error. */
export function avisosDelCierre(e: unknown): AvisoAlCerrar[] {
  const cuerpo = (e as { error?: { code?: string; avisos?: unknown } } | null)?.error;
  if (cuerpo?.code !== 'CONFIRMA_EL_CIERRE' || !Array.isArray(cuerpo.avisos)) return [];
  return (cuerpo.avisos as Partial<AvisoAlCerrar>[]).filter((a): a is AvisoAlCerrar => !!a?.clave && !!a?.texto);
}

/** El botón dice lo que se afirma, no «Aceptar». */
export function textoDeConfirmarCierre(avisos: readonly AvisoAlCerrar[]): string {
  const tipos = new Set(avisos.map((a) => a.tipo));
  if (tipos.size === 1 && tipos.has('igual_a_otro')) return 'Sí, es otra mercancía';
  if (tipos.size === 1 && tipos.has('nivel_vacio_con_mapa')) return avisos.length === 1 ? 'Sí, está vacío' : 'Sí, están vacíos';
  return 'Sí, así está: cerrar';
}
