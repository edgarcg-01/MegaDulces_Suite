import { Injectable } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

/**
 * [RD.CAJA.9] El botón «atrás» del equipo. Sin esto, Android cierra la app a media venta.
 * Cada pantalla puede atenderlo (`true` = ya lo atendí). Si nadie lo atiende, la app se va al fondo: nunca se cierra.
 */
@Injectable({ providedIn: 'root' })
export class AtrasService {
  /** El de la pantalla abierta. Va primero. */
  pantalla: (() => boolean) | null = null;

  escuchar(respaldo: () => boolean): void {
    if (!Capacitor.isNativePlatform()) return;
    void App.addListener('backButton', () => { if (!this.atender(respaldo)) void App.minimizeApp(); });
  }

  atender(respaldo: () => boolean): boolean { return (this.pantalla?.() ?? false) || respaldo(); }
}
