import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ConnectivityService, esSinSenal } from '@megadulces/ui-web/campo';
import { SesionService } from './sesion.service';

/**
 * Ficha de pantalla: /entrar (tipo captura)
 * 1. Ve, en orden: usuario, contraseña y «Entrar».
 * 2. No ve: registro ni recuperación; eso lo resuelve Sistemas.
 * 3. Alcance: sin señal lo dice antes de intentar; si ya había sesión, puede regresar a la caja sin perderla.
 * 4. Ligas: viene de abrir la app o de «Tu cuenta»; va a la caja.
 * 5. Le toca: sí, la app se instala sola y no hereda la entrada de otra.
 */
@Component({
  selector: 'app-entrar',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'cr' },
  template: `
    <header class="cr-cab">
      @if (sesion.token()) { <a class="cr-volver" routerLink="/" aria-label="Volver"><i class="pi pi-arrow-left" aria-hidden="true"></i></a> }
      <h1>Ruta Directa</h1>
    </header>
    <form class="cr-form" (submit)="entrar($event, u.value, p.value)">
      <div class="cr-cuerpo">
        <img src="assets/logos/mega-dulces-logo-96.webp" alt="Mega Dulces" width="96" height="96" />
        <h2 class="cr-t2">{{ sesion.token() ? 'Entra otra vez' : 'Entra con tu usuario' }}</h2>
        @if (red.offline()) { <p class="cr-aviso cr-fijo" role="status">Sin señal: para entrar necesitas internet.</p> }
        <label for="usuario">Usuario</label>
        <input #u id="usuario" class="cr-campo" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" [value]="sesion.user()?.username ?? ''" />
        <label for="clave">Contraseña</label>
        <div class="cr-escaneo">
          <input #p id="clave" class="cr-campo" [type]="verla() ? 'text' : 'password'" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" />
          <button type="button" class="cr-sec" [attr.aria-pressed]="verla()" (click)="verla.set(!verla())">{{ verla() ? 'Ocultar' : 'Ver' }}</button>
        </div>
        @if (error(); as e) { <p class="cr-aviso cr-fijo cr-malo" role="alert">{{ e }}</p> }
      </div>
      <div class="cr-pie"><button type="submit" class="cr-cta" [disabled]="entrando()">{{ entrando() ? 'Entrando…' : 'Entrar' }}</button></div>
    </form>`,
})
export class EntrarComponent {
  protected readonly sesion = inject(SesionService);
  protected readonly red = inject(ConnectivityService);
  private readonly router = inject(Router);
  readonly verla = signal(false);
  readonly entrando = signal(false);
  readonly error = signal('');

  async entrar(e: Event, usuario: string, clave: string): Promise<void> {
    e.preventDefault();
    if (this.entrando()) return;
    if (!usuario.trim() || !clave) return this.error.set('Escribe tu usuario y tu contraseña.');
    this.entrando.set(true); this.error.set('');
    try {
      await this.sesion.entrar(usuario.trim(), clave);
      await this.router.navigateByUrl('/');
    } catch (err) {
      const st = (err as { status?: number })?.status;
      this.error.set(st === 401 ? 'El usuario o la contraseña no coinciden.'
        : esSinSenal(err) || (err as { name?: string })?.name === 'TimeoutError' ? 'No hay conexión. Busca señal e intenta otra vez.'
        : st === 429 ? 'Demasiados intentos. Espera un minuto.' : 'No se pudo entrar. Intenta otra vez; si sigue, avisa a Sistemas.');
    } finally { this.entrando.set(false); }
  }
}
