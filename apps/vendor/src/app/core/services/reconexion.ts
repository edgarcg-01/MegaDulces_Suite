/**
 * `[VTK.32]` Cuándo una pantalla se pone al corriente sola al volver la señal — la regla, sin Angular.
 *
 * Medido el 2026-11-23 (David, en el emulador): la cola sin señal SÍ subía sola al volver la red (evento
 * `online` + 2 s en `OfflineSyncService`), pero ninguna pantalla se enteraba: «Mi ruta» seguía diciendo
 * «Sin señal: es tu ruta como estaba a las…» hasta tocar Reintentar. Se sentía manual.
 *
 * Reglas:
 *  - Sólo el CAMBIO de sin señal a con señal refresca; con señal todo el tiempo no hace nada (sin bucles,
 *    aunque la red parpadee: cada parpadeo es un cambio y vuelve a pedir una sola vez).
 *  - Después de ese cambio, cuando la cola termina de subir lo pendiente, se refresca UNA vez más para que
 *    se vean las visitas y pedidos ya subidos.
 */
export interface EstadoReconexion {
  sinRed: boolean;
  esperandoSubida: boolean;
}

export function crearEstadoReconexion(enLinea: boolean): EstadoReconexion {
  return { sinRed: !enLinea, esperandoSubida: false };
}

export function alCambiarRed(e: EstadoReconexion, enLinea: boolean): { estado: EstadoReconexion; refrescar: boolean } {
  if (!enLinea) return { estado: { ...e, sinRed: true }, refrescar: false };
  if (!e.sinRed) return { estado: e, refrescar: false };
  return { estado: { sinRed: false, esperandoSubida: true }, refrescar: true };
}

export function alTerminarSubida(e: EstadoReconexion): { estado: EstadoReconexion; refrescar: boolean } {
  if (!e.esperandoSubida || e.sinRed) return { estado: e, refrescar: false };
  return { estado: { ...e, esperandoSubida: false }, refrescar: true };
}
