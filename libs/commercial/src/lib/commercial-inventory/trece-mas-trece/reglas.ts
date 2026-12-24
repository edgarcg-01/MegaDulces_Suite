/**
 * `[ICR.13+13.O2]` Las reglas del Inventario 13+13, puras (sin base, sin reloj, sin azar propio).
 *
 * Fuente: `docs/IMPLEMENTACION/FASES/FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md` §2 y el anexo de
 * fiabilidad (pasos 2 a 6). Cada constante cita la decisión de Edgar que la fija. Si una regla cambia,
 * cambia AQUÍ y en la especificación, y las pruebas del modelo lo dicen.
 *
 * ⛔ Este archivo NO es la máquina de estados de producción (eso es deuda con nombre, §7 de la especificación):
 * es la especificación ejecutable contra la que se verifican el simulador, los servicios reales y los
 * scripts de plan B.
 */

export const PARAMETROS_13_13 = {
  /** D-F2: tolerancia ±2 % o 1 pieza (la mayor de las dos). */
  tolerancia_pct: 0.02,
  tolerancia_min_piezas: 1,
  /** D-F6: 13 renglones por ronda; 1 error abre la segunda ronda; 2 errores escalan. */
  muestra_por_ronda: 13,
  errores_para_escalar: 2,
  /** Anexo, paso 4.5: quien contó 26 renglones o menos PUEDE recontarse completo. */
  recuento_completo_hasta: 26,
  /**
   * `[ICR.13+13.RC]` ¿El recuento completo de quien contó poco es automático (1) o lo ordena el supervisor (0)?
   * Edgar, 2026-12-07: *«consideremos opcional que si contó menos de tantos renglones se recuente todo; es decisión
   * del supervisor»*, persona por persona. Con 0, esa persona lleva su muestra normal y el supervisor puede ordenar
   * «Recontar todo lo suyo» desde el panel. Un número (no un booleano) porque `method_params` sólo guarda números.
   * ⛔ Los folios abiertos antes (`method_params.version` 1) no traen este parámetro y se leen con 1: así se abrieron.
   */
  recuento_completo_automatico: 0 as 0 | 1,
  /** Paso 5: un anaquel con 2 errores se recuenta completo. */
  errores_para_recontar_anaquel: 2,
  /** Paso 5 de la especificación: barrido de 1 de cada 10 anaqueles cerrados. */
  barrido_cada: 10,
  /** D-F10: si 4 de los primeros 5 contadores escalan, se pausa 15 minutos la asignación. */
  alto_primeros: 5,
  alto_escalados: 4,
  alto_pausa_min: 15,
  /** D-F3: exactitud del inventario, límite inferior ≥ 95 %. `[ICR.RD14]` Sólo en el flujo 0: el de diferencias la reporta y no la exige. */
  meta_exactitud: 0.95,
  /**
   * ⭐ `[ICR.RD1]` (D30–D33, Edgar 2026-12-14) ¿Qué flujo sigue el folio?
   *  · 0 — el 13+13 de La Piedad: muestra de 13 por contador, escalamiento, anaquel completo, búsqueda, barrido y tercer
   *    conteo. Es lo que significan los folios de las versiones 1 y 2 del método.
   *  · 1 — **conteo y reconteo de diferencias**: lo que no cuadra contra Kepler se recuenta a ciegas UNA vez, ubicación por
   *    ubicación, por otra persona. Si el reconteo da lo del conteo o lo de Kepler, queda resuelto; si no, lo no
   *    encontrado y los sobrantes, pasan a Prevención sin moverse. La calidad del conteo sale de esos reconteos.
   * *Medido en La Piedad (INV-2026-00027): el flujo 0 generó ~3,000 tareas, se hicieron 534 y 2,284 se cancelaron al
   * cerrar; 665 productos no cuadraron, en 1,000 ubicaciones.*
   */
  flujo_diferencias: 0 as 0 | 1,
} as const;

export type Parametros13 = typeof PARAMETROS_13_13;

/** `[ICR.RD1]` Los parámetros con que se abre un folio desde la versión 3 del método: conteo y reconteo de diferencias. */
export const PARAMETROS_DIFERENCIAS: Parametros13 = { ...PARAMETROS_13_13, flujo_diferencias: 1 };

/** La tolerancia en piezas para una cantidad de referencia (D-F2). */
export function tolerancia(referencia: number, p: Pick<Parametros13, 'tolerancia_pct' | 'tolerancia_min_piezas'> = PARAMETROS_13_13): number {
  return Math.max(Math.abs(referencia) * p.tolerancia_pct, p.tolerancia_min_piezas);
}

/** Dos cantidades «coinciden» si su diferencia cabe en la tolerancia de la mayor (simétrica a propósito). */
export function coinciden(a: number, b: number, p: Pick<Parametros13, 'tolerancia_pct' | 'tolerancia_min_piezas'> = PARAMETROS_13_13): boolean {
  return Math.abs(a - b) <= tolerancia(Math.max(Math.abs(a), Math.abs(b)), p);
}

/**
 * Paso 2 · El reparto del TOTAL del producto contra Kepler (nunca el anaquel solo: Kepler no sabe de anaqueles).
 *
 *  - `aceptado`: coincide con Kepler (provisional: si aparece más en otro anaquel, se reclasifica).
 *  - `recontar`: contó de MÁS (ya), o de menos cuando ya no puede aparecer más.
 *  - `sobrante_por_verificar`: Kepler ≤ 0 y se encontró algo.
 *  - `espera`: contó de menos y quedan anaqueles abiertos (lo que falta puede estar ahí).
 *  - `buscar`: Kepler tiene, nadie encontró nada y ya cerró todo. ⛔ Nada pasa a cero sin búsqueda (G4).
 *  - `cero_solo`: Kepler ≤ 0 y no hay nada, con todo cerrado. Se resuelve sin trabajo humano.
 */
export type Cajon = 'aceptado' | 'recontar' | 'sobrante_por_verificar' | 'espera' | 'buscar' | 'cero_solo';

export function clasificar(contado: number, kepler: number, todoCerrado: boolean, p: Parametros13 = PARAMETROS_13_13): Cajon {
  if (kepler <= 0) {
    if (contado > 0) return 'sobrante_por_verificar';
    return todoCerrado ? 'cero_solo' : 'espera';
  }
  // ⛔ Hallazgo del modelo (2026-12-04): con Kepler en 1 y nada encontrado, la diferencia es de 1 pieza y «cabe» en
  // la tolerancia de D-F2: se ACEPTABA y pasaba a cero sin que nadie lo buscara (regla 2, G4). Cero encontrado contra
  // Kepler positivo nunca se acepta por tolerancia: espera o se busca.
  if (contado === 0) return todoCerrado ? 'buscar' : 'espera';
  if (coinciden(contado, kepler, p)) return 'aceptado';
  if (contado > kepler) return 'recontar';
  if (!todoCerrado) return 'espera';
  return contado === 0 ? 'buscar' : 'recontar';
}

/**
 * Paso 3 · Tres testigos: primer conteo (X), recuento ciego (Z), Kepler (Y). Si hace falta, tercer conteo (T).
 *  - Z coincide con X → diferencia REAL: vale X; no es error de quien contó.
 *  - Z coincide con Y → el primero estaba mal: vale Y; SÍ es error de quien contó.
 *  - si no → tercer conteo del supervisor; manda la mayoría. Si T no coincide con nadie, vale T y se declara.
 */
export type DecisionTestigos =
  | { tipo: 'decidido'; valor: number; error_del_primero: boolean; por: 'recuento_igual_al_primero' | 'recuento_igual_a_kepler' | 'mayoria' | 'tercero_sin_mayoria' }
  | { tipo: 'tercer_conteo' };

export function tresTestigos(x: number, z: number, y: number, t: number | null, p: Parametros13 = PARAMETROS_13_13): DecisionTestigos {
  if (coinciden(z, x, p)) return { tipo: 'decidido', valor: x, error_del_primero: false, por: 'recuento_igual_al_primero' };
  // «Vale Kepler» nunca deja un número físico negativo: con Kepler en −1 y un recuento de 0, vale 0.
  if (coinciden(z, y, p)) return { tipo: 'decidido', valor: Math.max(0, y), error_del_primero: true, por: 'recuento_igual_a_kepler' };
  if (t === null) return { tipo: 'tercer_conteo' };
  if (coinciden(t, x, p)) return { tipo: 'decidido', valor: x, error_del_primero: false, por: 'mayoria' };
  if (coinciden(t, y, p)) return { tipo: 'decidido', valor: Math.max(0, y), error_del_primero: true, por: 'mayoria' };
  if (coinciden(t, z, p)) return { tipo: 'decidido', valor: z, error_del_primero: true, por: 'mayoria' };
  return { tipo: 'decidido', valor: t, error_del_primero: true, por: 'tercero_sin_mayoria' };
}

/** Un renglón revisado es «error» si se sale de la tolerancia de lo que anotó quien contó (D-F2). */
export function esError(capturado: number, revisado: number, p: Parametros13 = PARAMETROS_13_13): boolean {
  return !coinciden(capturado, revisado, p);
}

/**
 * Paso 4 · La muestra 13+13 de UNA persona: qué sigue con lo revisado hasta ahora.
 * Se corta en cuanto aparece el segundo error (no se esperan las 13).
 */
export type VeredictoMuestra = 'en_curso' | 'segunda_ronda' | 'aprobado' | 'escalado' | 'recuento_completo';

export function veredictoMuestra(
  args: { renglones: number; ronda: 1 | 2; revisados_en_ronda: number; sorteados_en_ronda: number; errores_total: number },
  p: Parametros13 = PARAMETROS_13_13,
): VeredictoMuestra {
  if (p.recuento_completo_automatico === 1 && args.renglones <= p.recuento_completo_hasta) return 'recuento_completo';
  if (args.errores_total >= p.errores_para_escalar) return 'escalado';
  if (args.revisados_en_ronda < args.sorteados_en_ronda) return 'en_curso';
  if (args.ronda === 1 && args.errores_total === 1) return 'segunda_ronda';
  return 'aprobado';
}

/** Paso 7 · Alto temprano (D-F10): con los veredictos en orden de llegada, ¿se pausa la asignación? */
export function altoTemprano(veredictosEnOrden: readonly ('aprobado' | 'escalado')[], p: Parametros13 = PARAMETROS_13_13): boolean {
  const primeros = veredictosEnOrden.slice(0, p.alto_primeros);
  return primeros.filter((v) => v === 'escalado').length >= p.alto_escalados;
}
