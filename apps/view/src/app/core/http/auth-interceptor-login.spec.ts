import { describe, expect, it } from 'vitest';
import { esPantallaDeLogin } from './auth.interceptor';

/**
 * ⛔⛔ `[ICR.M21]` — **Un 401 estando en el login NO debe volver a navegar al login.**
 *
 * El caso, medido con la pantalla viva el 2026-11-30: al abrir `/login` la telemetría de uso
 * llama al servidor sin sesión, eso contesta **401**, y el interceptor navegaba a
 * `/login?reason=expired`. Esa navegación **recrea el componente** y se lleva el usuario y la
 * contraseña a medio teclear. El síntoma que ve la persona es «el campo no acepta lo que
 * escribo», que manda a buscar el defecto donde no está.
 *
 * Acá se prueba la decisión —¿estoy parado en el login?— que es la parte pura. El efecto
 * (no navegar, no cerrar sesión) se verificó en la pantalla viva, en los dos sentidos:
 * tecleando en `/login` el texto **se conserva**, y con un token roto una pantalla protegida
 * **sigue mandando** al login con su `returnUrl`.
 */
describe('[ICR.M21] esPantallaDeLogin', () => {
  it('reconoce el login con sus formas reales (siempre llega con query)', () => {
    for (const url of [
      '/login',
      'login',
      '/login?reason=expired',
      '/login?reason=required&returnUrl=%2Falmacen%2Finventory%2Fsessions',
      '/login#algo',
      '/login(panel:ayuda)',
      '/login;x=1',
      '//login',
    ]) {
      expect(esPantallaDeLogin(url), url).toBe(true);
    }
  });

  /**
   * ⭐ El control NEGATIVO, que es el que importa: si esto diera `true` de más, un 401 real
   * dejaría a la persona dentro de una pantalla que ya no puede leer, sin mandarla al login.
   * `/login-algo` y `/almacen/login` están a propósito: parten del mismo texto y NO son el login.
   */
  it('no confunde ninguna otra pantalla con el login', () => {
    for (const url of [
      '/',
      '/projects',
      '/almacen/inventory/count',
      '/almacen/inventory/sessions',
      '/login-algo',
      '/loginx',
      '/almacen/login',
      '/firmar',
      '',
      null,
      undefined,
    ]) {
      expect(esPantallaDeLogin(url), String(url)).toBe(false);
    }
  });
});
