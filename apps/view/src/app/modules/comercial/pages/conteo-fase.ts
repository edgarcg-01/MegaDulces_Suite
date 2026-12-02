/**
 * `[ICR.T0]` **En qué vuelta va una captura, sin suponerla.**
 *
 * ## El defecto
 *
 * `currentPass = progress()?.current_pass ?? 1`: sin lectura del avance la pantalla decía
 * «Fase 1» y la captura viajaba con `capture_pass: 1`. En la segunda vuelta eso la pone en
 * `count_1` y **pisa el primer conteo** (`[ICR.M8b]`). Guardar la última fase leída en el equipo
 * tampoco sirve: la fase sólo SUBE, así que una fase guardada sólo puede estar atrasada — el
 * mismo daño por otra puerta.
 *
 * ## La regla
 *
 * 1. La vuelta **del rack** que la cola entregó (es la que manda, `[ICR.M8b]`).
 * 2. Si no hay rack, la vuelta **leída** del folio, sólo si la lectura es FRESCA (de los últimos
 *    `FRESCURA_DE_LA_FASE_MS`) y la última consulta no falló.
 * 3. Si no: `null`. La captura se guarda igual con la fase sin resolver y espera en la cola a una
 *    lectura fresca (`InventoryOfflineService.asignarFase`). Nunca se envía con una supuesta.
 */

/** Una lectura del avance más vieja que esto ya no dice en qué vuelta va el folio. */
export const FRESCURA_DE_LA_FASE_MS = 5 * 60_000;

export interface FuentesDeLaFase {
  /** La vuelta del rack que la cola entregó, si hay rack. */
  delRack?: number | null;
  /** La vuelta del folio según la última lectura buena del avance. */
  leida?: number | null;
  /** Hace cuánto (ms) llegó esa lectura. `null` = nunca llegó. */
  leidaHaceMs?: number | null;
  /** La última consulta del avance falló: lo leído antes ya no se da por bueno. */
  falloLaUltima?: boolean;
}

function vuelta(v: unknown): number | null {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isInteger(n) && n >= 1 ? n : null;
}

export function faseDeLaCaptura(f: FuentesDeLaFase): number | null {
  const rack = vuelta(f.delRack);
  if (rack !== null) return rack;
  const edad = f.leidaHaceMs;
  const fresca = typeof edad === 'number' && Number.isFinite(edad) && edad >= 0 && edad <= FRESCURA_DE_LA_FASE_MS;
  return fresca && !f.falloLaUltima ? vuelta(f.leida) : null;
}
