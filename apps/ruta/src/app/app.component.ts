import { ChangeDetectionStrategy, Component, NgZone, inject } from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';
import { AtrasService } from './atras.service';
import { SesionService } from './sesion/sesion.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet />`,
  host: { '(window:resize)': 'mostrarCampo()' },
})
export class AppComponent {
  /** Al abrirse el teclado la pantalla se encoge y tapaba el campo donde se escribe (visto en el N60). */
  mostrarCampo(): void {
    const e = document.activeElement;
    if (e instanceof HTMLInputElement) e.scrollIntoView({ block: 'center' });
  }

  constructor() {
    const router = inject(Router), sesion = inject(SesionService), zona = inject(NgZone);
    // El botón «atrás» de Android. En la caja decide ella; en «entrar» y «tu cuenta» regresa a la caja.
    inject(AtrasService).escuchar(() => zona.run(() => {
      if (router.url.startsWith('/cuenta') || (router.url.startsWith('/entrar') && sesion.token())) { void router.navigateByUrl('/'); return true; }
      return false;
    }));
  }
}
