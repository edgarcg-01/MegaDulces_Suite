import { HttpInterceptorFn, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { Router } from '@angular/router';
import { catchError } from 'rxjs/operators';
import { throwError } from 'rxjs';
import { TelemetriaService } from '../telemetria/telemetria.service';
import { destinoTrasVencer } from './sesion-vencida';
import { esSinSenal } from './sin-senal';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const telemetria = inject(TelemetriaService);

  // Login: legacy /auth/login + multi-tenant /auth-mt/login. No lleva token y su 401 es
  // «credenciales incorrectas» (el login lo muestra inline): no dispara el redirect global.
  // `[VTK.29]` Pero su 429/5xx/sin respuesta SÍ se reporta: es la mitad de «no puedo entrar».
  const esLogin = req.url.includes('/auth/login') || req.url.includes('/auth-mt/login');
  const inicio = Date.now();

  const token = esLogin ? null : authService.token();
  const modifiedReq = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

  return next(modifiedReq).pipe(
    catchError((error: HttpErrorResponse) => {
      telemetria.fallaHttp({
        url: req.url,
        metodo: req.method,
        status: Number(error?.status ?? 0),
        ms: Date.now() - inicio,
        esLogin,
        sinSenal: esSinSenal(error),
      });
      // 401 → la sesión venció. `[VTK.29]` Se sale UNA vez (varias peticiones en vuelo dan 401 a la
      // vez) y el login sabe por qué y a dónde regresar: antes mandaba al inicio sin decir nada.
      const yaEnLogin = router.url.startsWith('/login') || router.url.startsWith('/portal/login');
      if (!esLogin && error.status === 401 && !yaEnLogin) {
        const destino = destinoTrasVencer(router.url);
        authService.logout();
        router.navigate([destino.ruta], { queryParams: destino.queryParams });
      }
      return throwError(() => error);
    }),
  );
};
