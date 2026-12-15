/**
 * `[VTK.29]` Qué pasa cuando la sesión vence (401) — la regla, sin Angular.
 *
 * Antes: el interceptor cerraba la sesión y mandaba a `/login`, y al volver a entrar el login
 * llevaba a `/vendor` (el inicio). El vendedor no sabía por qué lo sacaron y perdía el lugar:
 * tenía que buscar otra vez al cliente que estaba atendiendo. Lo capturado no se perdía (en línea,
 * cada renglón ya está en el borrador del servidor; sin señal, en la cola de Dexie, que `logout()`
 * no toca), pero nada se lo decía.
 *
 * Ahora: el login dice que la sesión venció y, al entrar, regresa a la pantalla donde estaba.
 */

/** A dónde mandar tras un 401 estando en `url`. El portal B2B (también en esta app) tiene su login. */
export function destinoTrasVencer(url: string): { ruta: string; queryParams: Record<string, string> } {
  if (String(url ?? '').startsWith('/portal')) return { ruta: '/portal/login', queryParams: {} };
  const volver = volverSeguro(url);
  return { ruta: '/login', queryParams: volver ? { vence: '1', volver } : { vence: '1' } };
}

/**
 * A dónde volver después de entrar otra vez. Sólo pantallas de la app (`/vendor…`), nunca otra cosa:
 * el valor llega por la URL y no se le cree.
 */
export function volverSeguro(valor: string | null | undefined): string | null {
  const v = String(valor ?? '').trim();
  if (!/^\/vendor(?:[/?#]|$)/.test(v)) return null;
  if (v.includes('//') || v.includes('\\') || /[\u0000-\u001f]/.test(v)) return null;
  return v.slice(0, 500);
}

/** El aviso del login cuando llega por una sesión vencida. */
export const AVISO_SESION_VENCIDA =
  'Tu sesión venció. Entra de nuevo para seguir donde ibas: lo que ya guardaste no se perdió.';
