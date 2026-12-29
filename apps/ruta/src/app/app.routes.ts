import { Routes } from '@angular/router';
import type { CajaRutaComponent } from './caja/caja-ruta.component';
import { conCaja, conSesion } from './sesion/sesion.guard';

/** [RD.CAJA.9] La app de Ruta Directa: entrar, la caja y tu cuenta. Todo viaja dentro de la app instalada. */
export const appRoutes: Routes = [
  { path: 'entrar', loadComponent: () => import('./sesion/entrar.component').then((m) => m.EntrarComponent) },
  { path: 'cuenta', canActivate: [conSesion], loadComponent: () => import('./sesion/cuenta.component').then((m) => m.CuentaComponent) },
  {
    path: '',
    pathMatch: 'full',
    canActivate: [conSesion, conCaja],
    canDeactivate: [(c: CajaRutaComponent) => c.puedeSalir()],
    loadComponent: () => import('./caja/caja-ruta.component').then((m) => m.CajaRutaComponent),
  },
  { path: '**', redirectTo: '' },
];
