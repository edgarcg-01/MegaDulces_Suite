/**
 * `[ICR.Z1.21]` Preferencias del TELÉFONO del contador (no del conteo).
 *
 * ⛔ Aquí sólo van gustos del aparato, como «usa el teclado de la app» (con lector Eyoyo, Android
 * esconde el teclado de la pantalla). NUNCA la fase, el folio, el anaquel ni nada del conteo: eso
 * lo da el servidor y guardarlo en el equipo ya causó capturas en la vuelta equivocada
 * (`[ICR.T0]`, candado en comercial-inventory-count.defectos-t0.spec.ts).
 */
const TECLADO_APP = 'ic-teclado-app';

export function leerTecladoDeLaApp(): boolean {
  try { return localStorage.getItem(TECLADO_APP) === '1'; } catch { return false; }
}

export function guardarTecladoDeLaApp(activo: boolean): void {
  try { localStorage.setItem(TECLADO_APP, activo ? '1' : '0'); } catch { /* sin almacenamiento: dura esta sesión */ }
}
