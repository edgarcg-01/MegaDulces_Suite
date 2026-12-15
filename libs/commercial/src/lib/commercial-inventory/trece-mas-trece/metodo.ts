/**
 * `[ICR.13+13.O6.C1]` El método 13+13 tal como queda escrito en el folio.
 *
 * Al abrir, el folio congela sus parámetros (`inventory_counts.method_params`) y su semilla
 * (`sample_seed`): el sorteo y las tolerancias de ESE folio no cambian aunque mañana cambie el código.
 * ⛔ Al leerlos no se rellena nada con los de hoy: un parámetro que falta es un folio que no se puede
 * reconstruir, y se dice.
 *
 * `[ICR.13+13.RC]` Versiones:
 *  · 1 — hasta el 2026-12-07: quien contaba 26 renglones o menos se recontaba completo, solo. No guardaba
 *    `recuento_completo_automatico`; se lee con 1 porque así se abrió (no es relleno: es lo que la versión 1 significa).
 *  · 2 — desde el 2026-12-07 (Edgar): ese recuento lo ordena el supervisor; el parámetro viaja escrito.
 *  · 3 — `[ICR.RD1]` desde el 2026-12-14 (Edgar, D30–D33): conteo y reconteo de diferencias (`flujo_diferencias` = 1).
 *    Las versiones 1 y 2 no guardaban el parámetro: se leen con 0, porque así se abrieron.
 */
import { Rechazo } from './modelo';
import { PARAMETROS_13_13, type Parametros13 } from './reglas';

export const METODO_13_13 = 'trece_mas_trece' as const;

export interface ParametrosDelMetodo {
  version: 1 | 2 | 3;
  parametros: Parametros13;
  /** El firmante que se fijó al abrir. ⛔ Ya no decide quién firma: desde D-FIRMA (2026-12-08) firma el capitán del folio o Dirección (`[ICR.13+13.F]`). */
  firmante_user_id: string | null;
}

/**
 * Lo que se escribe en `method_params` al abrir el folio. La versión sale del flujo: 3 si es conteo y reconteo de
 * diferencias (`[ICR.RD1]`), 2 si es el 13+13 de La Piedad.
 * ⛔ Por omisión sigue el 2: el flujo de diferencias se abre a propósito (`PARAMETROS_DIFERENCIAS`) hasta que el cierre
 * y la bandeja de Prevención estén listos (RD2, RD3). Ley 15: lo nuevo se puede apagar.
 */
export function parametrosParaAbrir(firmanteUserId: string | null, p: Parametros13 = PARAMETROS_13_13): ParametrosDelMetodo {
  return { version: p.flujo_diferencias === 1 ? 3 : 2, parametros: { ...p }, firmante_user_id: firmanteUserId };
}

/** Lee `method_params` de un folio 13+13. Sin relleno: lo que falta, se rechaza. */
export function leerParametrosDelMetodo(raw: unknown): ParametrosDelMetodo {
  const o = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<ParametrosDelMetodo> | null;
  if (!o || typeof o !== 'object') throw new Rechazo('METODO_SIN_PARAMETROS', 'el folio 13+13 no tiene method_params');
  if (o.version !== 1 && o.version !== 2 && o.version !== 3) throw new Rechazo('METODO_VERSION', `method_params.version = ${String(o.version)}`);
  const leido = o.parametros as Record<string, unknown> | undefined;
  // La versión 1 no conocía el parámetro: su regla era la automática.
  const v1 = o.version === 1 && leido && typeof leido === 'object' && !('recuento_completo_automatico' in leido) ? { ...leido, recuento_completo_automatico: 1 } : leido;
  // `[ICR.RD1]` Las versiones 1 y 2 no conocían el flujo de diferencias: su flujo era el 0. La 3 lo trae escrito.
  const p = o.version !== 3 && v1 && typeof v1 === 'object' && !('flujo_diferencias' in v1) ? { ...v1, flujo_diferencias: 0 } : v1;
  const faltan = Object.keys(PARAMETROS_13_13).filter((k) => typeof p?.[k] !== 'number' || !Number.isFinite(p[k] as number));
  if (faltan.length) throw new Rechazo('METODO_PARAMETROS_INCOMPLETOS', `faltan o no son número: ${faltan.join(', ')}`);
  return { version: o.version, parametros: p as unknown as Parametros13, firmante_user_id: o.firmante_user_id ?? null };
}
