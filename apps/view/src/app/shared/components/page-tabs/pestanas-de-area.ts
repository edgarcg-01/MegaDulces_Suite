import type { Permission } from '../../../core/constants/permissions';
import type { PageTab } from './page-tabs.component';

/**
 * `[GX.80]` — **Un área con pestañas: una sola entrada en el menú, sus pantallas arriba.**
 *
 * La barra de pestañas (`app-page-tabs`) y la entrada del menú lateral miran la MISMA lista de
 * pestañas. Si cada una decidiera por su lado quién ve qué, el menú podría ofrecer una entrada
 * que lleva a una pantalla que la barra no muestra (o al revés). Por eso las tres preguntas
 * viven acá y las usan los dos.
 */

/** ¿Esta persona ve la pestaña? `anyOf` gana sobre `permission`; sin ninguno, la ve cualquiera. */
export function pestanaVisible(t: PageTab, tiene: (p: Permission) => boolean): boolean {
  if (t.anyOf?.length) return t.anyOf.some(tiene);
  return !t.permission || tiene(t.permission);
}

/**
 * A dónde lleva la entrada del menú: la PRIMERA pestaña que la persona ve, en el orden de la
 * barra. `null` = no ve ninguna, y entonces la entrada no se pinta.
 */
export function primeraPestanaVisible(
  tabs: readonly PageTab[],
  tiene: (p: Permission) => boolean,
): PageTab | null {
  return tabs.find((t) => pestanaVisible(t, tiene)) ?? null;
}

/**
 * ¿La URL es una de las pantallas del área? Por SEGMENTO: `/finanzas/expediente/123` sí,
 * `/finanzas/expediente-viejo` no. Cuenta también las rutas de `alsoActiveOn`.
 */
export function urlEnPestanas(url: string, tabs: readonly PageTab[]): boolean {
  return coberturaEnPestanas(url, tabs) >= 0;
}

/**
 * `[NAV.7]` Cuánto de la URL cubre el área: el largo de la ruta MÁS LARGA de sus pestañas que la contiene
 * (por segmento, como `urlEnPestanas`), o -1 si ninguna la contiene.
 */
export function coberturaEnPestanas(url: string, tabs: readonly PageTab[]): number {
  const u = String(url ?? '').split(/[?#]/)[0];
  let largo = -1;
  for (const t of tabs) {
    for (const r of [t.route, ...(t.alsoActiveOn ?? [])]) {
      if ((u === r || u.startsWith(r + '/')) && r.length > largo) largo = r.length;
    }
  }
  return largo;
}

/**
 * `[NAV.7]` De varias áreas del menú, la que se queda con la URL: la que la contiene con la ruta más larga.
 * Dos áreas pueden contener la misma URL cuando la ruta de una es prefijo de la otra (Vale de entrada vive en
 * `/compras/entradas` y Orden de entrada en `/compras/entradas/control/…`): sin esto el menú encendía las dos.
 * Empate: la primera, en el orden del menú. `null` si ninguna la contiene.
 */
export function areaDeLaUrl<T extends readonly PageTab[]>(url: string, areas: readonly T[]): T | null {
  let gana: T | null = null;
  let largo = -1;
  for (const a of areas) {
    const n = coberturaEnPestanas(url, a);
    if (n > largo) { largo = n; gana = a; }
  }
  return gana;
}
