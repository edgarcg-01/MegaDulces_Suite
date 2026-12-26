import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';
import { catchError, retry } from 'rxjs/operators';
import { throwError, timer } from 'rxjs';
import { loginUrlTree } from '../auth/login-redirect';
import { enRutaPublica } from '../auth/rutas-publicas';

/**
 * `[ICR.M21]` ¿La persona está parada en la pantalla de login? Acepta la URL con query (viene
 * siempre con `?returnUrl=` o `?reason=`), con hash y con el outlet del panel, igual que
 * `esRutaPublica`. Se mira **la pantalla**, no la URL de la petición: el 401 lo provoca una
 * llamada de fondo (telemetría, accesos), no el formulario.
 */
export function esPantallaDeLogin(url: string | null | undefined): boolean {
  return String(url ?? '').replace(/^\/+/, '').split(/[/?#(;]/)[0] === 'login';
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);

  // Skip open routes: legacy /auth/login + multi-tenant /auth-mt/login.
  // Sin esto, un 401 en /auth-mt/login (credenciales incorrectas en portal) gatillaría
  // el redirect global a /login y el usuario nunca vería el error inline.
  // GX.9 — la captura de gasto por link es PÚBLICA y se autoriza con el token de la URL.
  // Va acá por dos motivos, y los dos muerden:
  //   1. Si el celular arrastra un token viejo en localStorage, este interceptor lo pegaría
  //      en la petición; el `TenantContextInterceptor` del servidor sólo pasa de largo cuando
  //      NO hay header — con uno inválido tira 401. O sea: un token vencido que no le importa
  //      a nadie rompería una ruta pública.
  //   2. Ese 401 dispararía el logout + redirect de abajo, y el trabajador terminaría en un
  //      /login que no puede usar porque no tiene cuenta.
  // `[RH.2.4]` La bolsa de trabajo (`/hr/talent/public`) es pública por lo mismo: quien se postula no tiene cuenta.
  if (req.url.includes('/auth/login') || req.url.includes('/auth-mt/login')
      || req.url.includes('/finance/captura') || req.url.includes('/hr/talent/public')
      // `[CC.20]` El cliente que sube su ficha de depósito tampoco tiene cuenta.
      || req.url.includes('/finance/deposito')
      // `[MCP.36]` Quien escanea la etiqueta de un pedido (chofer, cliente) tampoco tiene cuenta.
      || req.url.includes('/commercial/pedido-publico')
      // `[PDV.VAL]` R1d Quien pide la factura desde el QR de su ticket tampoco tiene cuenta.
      || req.url.includes('/commercial/factura/')) {
    return next(req);
  }

  // ⭐⭐ `[CG.203]` **En una pantalla pública no hay sesión que pegar ni que perder.** La excepción
  // de arriba mira la URL de la PETICIÓN; ésta mira la PANTALLA, que es lo que faltaba: el 401
  // que mandaba al login desde `/firmar` lo provocaba el arranque, no la pantalla. Sin token y sin
  // redirect — y sin `logout()`, que en el teléfono del cajero le cerraría la Suite por escanear
  // un QR. Lista única en `rutas-publicas.ts`.
  if (enRutaPublica()) {
    return next(req);
  }

  const token = authService.token();
  let modifiedReq = req;

  if (token) {
    modifiedReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }

  return next(modifiedReq).pipe(
    // ⭐ `[ICR.UI.9]` 429 = «espera un momento», no «falló». Medido en prod el 2-dic: el panel del
    // supervisor dispara sus lecturas de golpe al abrir, una chocaba con el límite del servidor y la
    // pantalla pintaba «No se pudo leer…» en rojo. Sólo LECTURAS (GET): reintentar una escritura
    // podría duplicarla. Hasta 2 veces, respetando Retry-After (tope 4 s).
    retry({
      count: 2,
      delay: (error: unknown, intento: number) => {
        const e = error as HttpErrorResponse;
        if (req.method !== 'GET' || e?.status !== 429) return throwError(() => error);
        const pide = Number(e.headers?.get?.('Retry-After'));
        const ms = Number.isFinite(pide) && pide > 0 ? Math.min(pide * 1000, 4000) : 800 * intento;
        return timer(ms);
      },
    }),
    catchError((error: HttpErrorResponse) => {
      // 401 → se cayó la sesión. Antes esto era logout + /login MUDO: se veía
      // idéntico a cerrar sesión a propósito, sin decir que había expirado y
      // perdiendo dónde estabas. Ahora se lleva el motivo y la ruta de vuelta.
      if (error.status === 401) {
        const from = router.url;
        /*
          ⛔⛔ `[ICR.M21]` **Si ya estás en el login, un 401 NO vuelve a navegar — te BORRA lo que
          estás tecleando.**

          Medido el 2026-11-30 con la pantalla viva: al abrir `/login`, la telemetría de uso
          dispara `GET /api/telemetry/suite` sin sesión (todavía no hay), eso contesta **401**, y
          este bloque navegaba a `/login?reason=expired`. Esa navegación **recrea el componente**,
          así que el usuario y la contraseña a medio escribir se pierden. El síntoma se ve como
          «el campo no acepta lo que escribo», que manda a buscar el defecto donde no está.

          Es la ironía de `[CG.203]`: ahí el 401 del arranque mandaba al login desde una pantalla
          pública; acá manda al login **desde el login**. La lista `RUTAS_PUBLICAS` no cubre este
          caso a propósito —`login` no es una pantalla pública, es LA puerta—, así que la guarda
          va acá, que es donde se decide navegar.

          ⛔ Tampoco se hace `logout()`: no hay sesión que cerrar, y llamarlo limpia el
          `localStorage` en medio del tecleo. El error igual se propaga: quien pidió esa petición
          decide qué mostrar.
        */
        if (esPantallaDeLogin(from)) return throwError(() => error);
        // `[COT.50]` Involuntario: la cotización a medias se queda para cuando vuelva a entrar.
        authService.logout({ involuntario: true });
        // La regla de "a dónde volver" vive en 'login-redirect', compartida con
        // los guards. Estaba escrita sólo acá y por eso los guards no la tenían.
        router.navigateByUrl(loginUrlTree(router, from, 'expired'));
      }
      return throwError(() => error);
    })
  );
};
