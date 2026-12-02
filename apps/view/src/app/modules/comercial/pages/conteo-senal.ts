/**
 * `[ICR.Z1.3]` Las señales de la pantalla del contador (criterio de Edgar, 2026-12-02: gente sin
 * capacitación, con lector y mirando el anaquel, no la pantalla). Cada tipo suena y vibra DISTINTO,
 * para que se distinga sin mirar: «reconocido» (el código existe), «anotado» (la captura quedó),
 * «pregunta» (hay que contestar algo antes de seguir) y «error».
 *
 * La vibración web (`navigator.vibrate`) no existe en iOS: en la app nativa vibra `@capacitor/haptics`
 * (vía `HapticService`); en Safari web sólo queda el tono y lo visual.
 */
export type TipoDeSenal = 'reconocido' | 'anotado' | 'pregunta' | 'error';

export interface Senal {
  /** Patrón de `navigator.vibrate` (ms). */
  vibrar: number | number[];
  /** Tonos en orden: [frecuencia Hz, duración ms]. */
  tonos: [number, number][];
  /** Lo que se pide a `HapticService` en la app nativa. */
  haptic: 'light' | 'medium' | 'success' | 'warning' | 'error';
}

export const SENALES: Readonly<Record<TipoDeSenal, Senal>> = {
  reconocido: { vibrar: 40, tonos: [[1320, 70]], haptic: 'light' },
  anotado: { vibrar: [30, 40, 60], tonos: [[880, 60], [1320, 90]], haptic: 'success' },
  pregunta: { vibrar: [60, 80, 60, 80], tonos: [[660, 120], [660, 120]], haptic: 'warning' },
  error: { vibrar: [120, 60, 120], tonos: [[220, 260]], haptic: 'error' },
};
