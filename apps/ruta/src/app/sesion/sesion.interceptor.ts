import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '../../environments/environment';
import { SesionService } from './sesion.service';

/** Pone el pase sólo en lo que va a la Suite. Un «no autorizado» NO saca a quien vende: la caja le dice que entre otra vez. */
export const sesionInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(SesionService).token();
  if (!token || !req.url.startsWith(environment.apiUrl + '/') || req.url.includes('/auth-mt/login')) return next(req);
  return next(req.clone({ setHeaders: { Authorization: 'Bearer ' + token } }));
};
