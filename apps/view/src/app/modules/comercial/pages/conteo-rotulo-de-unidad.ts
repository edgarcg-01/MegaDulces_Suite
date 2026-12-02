/**
 * `[ICR.T0]` **Los rótulos que acompañan al selector de unidad en la pantalla del contador.**
 *
 * ## Por qué vive fuera del componente
 *
 * El commit `653273696` (`[ICR.M46]`) hizo que el selector de unidad saliera siempre y, para
 * retirar el chip que repetía la unidad, cambió `@else if (unidad())` por `@if (false)`. La
 * rama `@else` quedó sin condición: el chip «sin unidad» se pintaba en **todos** los productos
 * reconocidos, al lado del selector que mostraba la unidad (Estándar 1.1: un rótulo dice lo
 * que su contenido muestra). De paso quedó muerto el chip «falta equivalencia» de `[ICR.M55]`,
 * que se escribió dentro de la rama `@if (false)`.
 *
 * La decisión se saca de la plantilla para que se pueda ejercer: un `@if` en una plantilla no
 * se prueba sin montar la pantalla, y la pantalla arrastra `@zxing/browser` y Capacitor.
 *
 * ## Las tres reglas
 *
 * - **«sin unidad»** sólo cuando el SERVIDOR contestó por este producto y no trae unidad.
 * - ⛔ **Si el producto salió del catálogo descargado** (sin red, o porque la consulta al
 *   servidor falló con 5xx o tiempo agotado), la unidad no se sabe: ese catálogo no guarda
 *   unidades (`[ICR.M33]`). Se dice «unidad sin confirmar». Decide **de dónde salió el
 *   producto**, no si hay señal ahora: al volver la señal no se convierte en «sin unidad» sin
 *   una lectura nueva del servidor.
 * - **«falta equivalencia»** cuando se cuenta en una unidad cuyo factor no se conoce
 *   (`[ICR.M55]`): la captura vale, la conversión falta.
 */

export type ClaveDeRotuloDeUnidad = 'sin-unidad' | 'sin-confirmar' | 'falta-equivalencia';

export interface RotuloDeUnidad {
  clave: ClaveDeRotuloDeUnidad;
  /** Lo que se lee en el chip. */
  texto: string;
  /** Lo que lee el lector de pantalla: la frase completa, no la abreviatura. */
  aria: string;
}

export interface EstadoDeLaUnidad {
  /** La unidad elegida en el selector; `null` = el producto no trajo ninguna. */
  unidad: string | null;
  /** `true` si la unidad elegida no tiene equivalencia conocida (`[ICR.M55]`). */
  sinEquivalencia: boolean;
  /**
   * `true` sólo si el producto lo contestó el servidor en esta búsqueda. `false` si salió del
   * catálogo descargado: ahí la ausencia de unidad no se puede afirmar.
   */
  confirmadaPorElServidor: boolean;
}

export function rotulosDeUnidad(e: EstadoDeLaUnidad): RotuloDeUnidad[] {
  const unidad = typeof e.unidad === 'string' && e.unidad.trim() ? e.unidad : null;
  if (unidad === null) {
    return e.confirmadaPorElServidor
      ? [{
          clave: 'sin-unidad',
          texto: 'Este producto no dice en qué viene: cuenta en piezas y avisa al supervisor',
          aria: 'Este producto no dice en qué viene: cuenta en piezas y avisa al supervisor',
        }]
      : [{
          clave: 'sin-confirmar',
          texto: 'Sin señal no sé en qué viene: cuenta como venga y elige la unidad',
          aria: 'Sin señal no sé en qué viene este producto: cuenta como venga y elige la unidad',
        }];
  }
  if (e.sinEquivalencia) {
    return [{
      clave: 'falta-equivalencia',
      // [ICR.Z1.3] Texto del piso (criterio de Edgar, 2026-12-02): qué pasa y qué hacer, sin jerga.
      texto: 'No sé cuántas piezas trae: avisa al supervisor',
      // Sin el nombre de la unidad: con «Otra unidad…» elegida, `unidad` es un valor interno.
      aria: 'No se sabe a cuántas piezas equivale esta unidad: la captura vale y la conversión la pone el supervisor',
    }];
  }
  return [];
}
