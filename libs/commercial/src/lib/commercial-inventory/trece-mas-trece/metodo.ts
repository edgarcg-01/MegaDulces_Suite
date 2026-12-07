/**
 * `[ICR.13+13.O6.C1]` El método 13+13 tal como queda escrito en el folio.
 *
 * Al abrir, el folio congela sus parámetros (`inventory_counts.method_params`) y su semilla
 * (`sample_seed`): el sorteo y las tolerancias de ESE folio no cambian aunque mañana cambie el código.
 * ⛔ Al leerlos no se rellena nada con los de hoy: un parámetro que falta es un folio que no se puede
 * reconstruir, y se dice.
 */
import { Rechazo } from './modelo';
import { PARAMETROS_13_13, type Parametros13 } from './reglas';

export const METODO_13_13 = 'trece_mas_trece' as const;

export interface ParametrosDelMetodo {
  version: 1;
  parametros: Parametros13;
  /** Quién firma el acta (D-F13: Edgar). */
  firmante_user_id: string | null;
}

/** Lo que se escribe en `method_params` al abrir el folio. */
export function parametrosParaAbrir(firmanteUserId: string | null, p: Parametros13 = PARAMETROS_13_13): ParametrosDelMetodo {
  return { version: 1, parametros: { ...p }, firmante_user_id: firmanteUserId };
}

/** Lee `method_params` de un folio 13+13. Sin relleno: lo que falta, se rechaza. */
export function leerParametrosDelMetodo(raw: unknown): ParametrosDelMetodo {
  const o = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<ParametrosDelMetodo> | null;
  if (!o || typeof o !== 'object') throw new Rechazo('METODO_SIN_PARAMETROS', 'el folio 13+13 no tiene method_params');
  if (o.version !== 1) throw new Rechazo('METODO_VERSION', `method_params.version = ${String(o.version)}`);
  const p = o.parametros as Record<string, unknown> | undefined;
  const faltan = Object.keys(PARAMETROS_13_13).filter((k) => typeof p?.[k] !== 'number' || !Number.isFinite(p[k] as number));
  if (faltan.length) throw new Rechazo('METODO_PARAMETROS_INCOMPLETOS', `faltan o no son número: ${faltan.join(', ')}`);
  return { version: 1, parametros: p as unknown as Parametros13, firmante_user_id: o.firmante_user_id ?? null };
}
