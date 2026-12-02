import { DATE_PRESET_OPTIONS } from '../../shared/util/date-presets.util';

/**
 * `[RE.91]` **El periodo con que abre Revisión de facturas.** Francisco (2026-12-01): «por default periodo
 * (últimos 7 días), una interfaz más rápida». Medido ese día en prod: la lista y sus conteos recorrían
 * 4,506 entradas desde el arranque; los últimos 7 días son 228 (5 %).
 *
 * Función pura (sin reloj ni router): la usa el constructor de la pantalla y la prueba la ejerce sola.
 *
 * Qué manda, en orden:
 *  1. `?periodo=arranque` → desde el arranque (lo eligió la persona y viaja en la URL: F5 no lo pierde).
 *  2. `?periodo=<rápido>` (`d7`, `mes`…) → ese rango, recalculado HOY (un link de «últimos 7 días» pegado
 *     la semana pasada sigue diciendo los últimos 7 días, no los de entonces).
 *  3. `?from`/`?to` → el rango a mano, como siempre (`[RE.29]`).
 *  4. Sin nada de eso, en la puerta de Revisión → los últimos 7 días.
 *  5. Todo lo demás → desde el arranque, como antes. ⛔ Es a propósito para los links que PROMETEN un
 *     conteo de toda la historia: la campana («3 facturas devueltas», `bandeja=devueltas`), el «ver todo»
 *     de una sucursal (`suc`) y los links viejos con `estado`. Abrirlos en 7 días escondería lo que el
 *     link contó. Y el Listado de Control (`/compras/entradas/control/ordenes`, sin `lente`) es «tengo el
 *     papel y no sé de qué entrada es»: buscar ahí en 7 días contestaría «no existe» de algo que sí.
 */
export type PeriodoInicial =
  | { modo: 'arranque' }
  | { modo: 'rapido'; clave: string }
  | { modo: 'rango'; from: string | null; to: string | null };

export const PERIODO_POR_DEFECTO_REVISION = 'd7';
/** El valor del menú (y de `?periodo=`) para «Desde el arranque». */
export const PERIODO_ARRANQUE = 'arranque';

/** ¿Es una de las opciones rápidas del menú? (`rango` y `rezago` no son rangos que se calculen solos). */
export function esPeriodoRapido(clave: string | null | undefined): clave is string {
  return !!clave && DATE_PRESET_OPTIONS.some((o) => o.value === clave);
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function periodoInicial(q: { get(k: string): string | null }, puertaRevision: boolean): PeriodoInicial {
  const periodo = q.get('periodo');
  if (periodo === PERIODO_ARRANQUE) return { modo: 'arranque' };
  if (esPeriodoRapido(periodo)) return { modo: 'rapido', clave: periodo };
  const from = q.get('from'), to = q.get('to');
  // Una fecha que no es fecha se ignora (como `fromIso`): un `?from=ayer` no se vuelve un filtro vacío.
  const f = from && FECHA.test(from) ? from : null;
  const t = to && FECHA.test(to) ? to : null;
  if (f || t) return { modo: 'rango', from: f, to: t };
  const deLink = !!q.get('estado') || !!q.get('suc') || q.get('bandeja') === 'devueltas';
  if (puertaRevision && !deLink) return { modo: 'rapido', clave: PERIODO_POR_DEFECTO_REVISION };
  return { modo: 'arranque' };
}

/**
 * Lo que va a la URL. Con un rango rápido viaja la CLAVE (no las fechas, que caducan); con uno a mano,
 * las fechas; «desde el arranque» se escribe sólo en la puerta de Revisión, donde no es el default.
 */
export function periodoEnUrl(s: { preset: string; from?: string; to?: string; rezago: boolean; puertaRevision: boolean }):
  { periodo: string | null; from: string | null; to: string | null } {
  if (s.rezago) return { periodo: null, from: null, to: null };
  if (esPeriodoRapido(s.preset)) return { periodo: s.preset, from: null, to: null };
  if (s.from || s.to) return { periodo: null, from: s.from ?? null, to: s.to ?? null };
  return { periodo: s.puertaRevision ? PERIODO_ARRANQUE : null, from: null, to: null };
}
