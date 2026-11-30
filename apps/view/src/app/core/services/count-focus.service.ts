import { Injectable, computed, signal } from '@angular/core';

/**
 * ⭐⭐ Modo foco del conteo físico. Dos señales, porque son dos cosas distintas y confundirlas
 * costó la mitad del defecto que `[ICR.M22]` arregla.
 *
 * ── Qué pasaba ──────────────────────────────────────────────────────────────────────────────
 *
 * El comentario original decía «el layout oculta el nav», y lo que ocultaba era **una** de las
 * cuatro piezas del marco: la barra inferior del celular. Medido el 2026-11-30 en la pantalla
 * viva, con la jornada YA activa, quedaban **6 controles** que no son contar —la hamburguesa
 * (que abre los 12 destinos del almacén), «Levantar productos», «Reportar un problema»,
 * notificaciones, el menú de usuario y la miga—; y **antes** de iniciar la jornada eran **10 de
 * 12** en celular y **22 de 24** en computadora.
 *
 * Y la intención ya estaba escrita en `app.routes.ts`: *«Cuelgan FUERA del shell de área a
 * propósito: NO llevan barra de tabs. Una barra acá invita al operario a irse a otra pantalla a
 * media tarima.»* La barra de **tabs** se quitó; el marco **global** se quedó. Ninguna compuerta
 * lo vio: todas verifican que las piezas estén, no que sobren.
 *
 * Edgar, 2026-11-30, mirando la pantalla del contador: *«está viendo demasiada información»*.
 *
 * ── Por qué DOS señales ─────────────────────────────────────────────────────────────────────
 *
 * `contando` gobierna además el `countFocusGuard` (CanDeactivate): si se usara también para
 * ocultar el marco al ENTRAR, la pantalla preguntaría «¿seguro que quieres salir?» a alguien que
 * sólo se asomó y no ha contado nada — un diálogo que no protege nada y enseña a ignorarlos.
 */
@Injectable({ providedIn: 'root' })
export class CountFocusService {
  /**
   * Hay una jornada de conteo **activa**: se está capturando. Gobierna el CanDeactivate y, con
   * él, la pregunta antes de abandonar la pantalla.
   */
  readonly active = signal(false);

  /**
   * La persona está **parada en una pantalla de foco**, haya empezado o no. Sólo gobierna el
   * marco: entrar no compromete a nada, así que salir no pregunta.
   */
  readonly enPantalla = signal(false);

  /**
   * ⭐ Lo que el layout mira para no pintar el marco (barra lateral, topbar, migas y barra
   * inferior). Basta con cualquiera de las dos: quien está contando no puede perder la pantalla,
   * y quien apenas entró tampoco necesita doce destinos para elegir un folio.
   */
  readonly sinMarco = computed(() => this.active() || this.enPantalla());

  /** Empieza la jornada: foco + el guard de salida. */
  start() {
    this.active.set(true);
  }

  stop() {
    this.active.set(false);
  }

  /** Entra a la pantalla de foco (sin comprometerse a nada). */
  entrar() {
    this.enPantalla.set(true);
  }

  /**
   * ⛔ Sale de la pantalla de foco. **Se llama siempre al destruir el componente**, pase lo que
   * pase: si no, el marco queda oculto en toda la suite y la persona se queda sin navegación en
   * cualquier pantalla a la que vaya después.
   */
  salir() {
    this.enPantalla.set(false);
  }
}
