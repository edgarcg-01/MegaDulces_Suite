/**
 * ⭐ `[ICR.R5c]` (D42, Edgar 2026-12-16) — **No se empieza a contar sin el catálogo.**
 *
 * Medido en main: al tocar «Iniciar conteo» la descarga del catálogo y el pedido del anaquel salían a la vez. Se podía
 * contar sin catálogo y, si después se iba la señal, ningún código se reconocía (Yurécuaro, §1b-2). Ahora «Iniciar»
 * baja primero el catálogo y la jornada (con su anaquel) arranca cuando está listo.
 *
 * Esta regla decide qué sigue mientras se espera; la pantalla sólo la obedece.
 */

/** En qué va la descarga del catálogo del folio (la misma que la pantalla ya lleva). */
export type EstadoDelCatalogo = 'sin_red' | 'bajando' | 'listo' | 'fallo';

/**
 * - `entrar`: ya hay catálogo (o la persona eligió contar con señal): arranca la jornada y se pide el anaquel.
 * - `esperar`: se está bajando: «Iniciar» sigue cargando.
 * - `elegir`: con señal, la descarga falló: «Reintentar» o «Contar con señal».
 * - `no_empezar`: sin señal y sin catálogo: no se empieza, y se dice por qué.
 */
export type PasoAlEmpezar = 'entrar' | 'esperar' | 'elegir' | 'no_empezar';

export interface AntesDeEmpezar {
  online: boolean;
  /** Productos del catálogo guardados en el teléfono para este folio; `null` = no se pudo medir. */
  catalogoLocal: number | null;
  estado: EstadoDelCatalogo;
  /** La persona tocó «Contar con señal» después de una descarga fallida. */
  contarConSenal: boolean;
}

export function pasoAlEmpezar(v: AntesDeEmpezar): PasoAlEmpezar {
  // Lo que ya está en el teléfono sirve desde ya (aunque sea de una jornada anterior): la descarga lo refresca de fondo.
  if ((v.catalogoLocal ?? 0) > 0) return 'entrar';
  // Sin señal y sin nada guardado no hay cómo reconocer un código, diga lo que diga el estado (el de arranque es «listo»).
  if (!v.online) return 'no_empezar';
  if (v.estado === 'listo') return 'entrar';
  if (v.estado === 'fallo') return v.contarConSenal ? 'entrar' : 'elegir';
  return 'esperar';
}
