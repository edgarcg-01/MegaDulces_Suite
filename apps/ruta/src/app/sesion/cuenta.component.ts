import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Permission } from '@megadulces/contracts/authz/permissions';
import { ConnectivityService, PermissionsService, cuandoEs } from '@megadulces/ui-web/campo';
import { ALMACEN_DE_LA_CAJA } from '../caja/almacen-de-la-caja';
import { SesionService } from './sesion.service';

/**
 * Ficha de pantalla: /cuenta (tipo detalle)
 * 1. Ve, en orden: quién está usando el equipo, si su sesión sigue vigente y qué falta por respaldar.
 * 2. No ve: ventas ni dinero; eso está en la caja.
 * 3. Alcance: un toque desde la caja; dice la versión, que es lo primero que pregunta Sistemas.
 * 4. Ligas: a la caja y a entrar otra vez.
 * 5. Le toca: sí. No deja cerrar la sesión con ventas sin respaldar ni sin señal: ya no se podría volver a entrar.
 */
@Component({
  selector: 'app-cuenta',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'cr' },
  template: `
    <header class="cr-cab">
      @if (conCaja) { <a class="cr-volver" routerLink="/" aria-label="Volver a la caja"><i class="pi pi-arrow-left" aria-hidden="true"></i></a> }
      <h1>Tu cuenta</h1>
    </header>
    <div class="cr-cuerpo">
      <div><h2 class="cr-t2">{{ sesion.user()?.username }}</h2><p class="cr-mini">{{ vigencia() }}</p></div>
      @if (!conCaja) { <p class="cr-aviso cr-fijo" role="alert">Tu usuario todavía no puede usar la caja de ruta. Pide a Sistemas que te dé el permiso y entra otra vez.</p> }
      @if (porque(); as p) { <p class="cr-aviso cr-fijo" role="status">{{ p }}</p> }
      <p class="cr-mini">{{ version() }}</p>
    </div>
    <div class="cr-pie">
      <a [class]="!conCaja || vencida() ? 'cr-cta' : 'cr-sec cr-ancho cr-otro'" routerLink="/entrar">Entrar otra vez</a>
      <button type="button" class="cr-sec cr-ancho" [disabled]="!!porque() || sinSubir() === null" (click)="salir()">Cerrar sesión</button>
    </div>`,
})
export class CuentaComponent implements OnInit {
  protected readonly sesion = inject(SesionService);
  private readonly red = inject(ConnectivityService);
  private readonly router = inject(Router);
  private readonly almacen = inject(ALMACEN_DE_LA_CAJA);
  protected readonly conCaja = inject(PermissionsService).has(Permission.STORE_POS_LIBRO_SUBIR);
  readonly version = signal('Versión de desarrollo');
  /** Movimientos que faltan por subir (los que la central rechazó no suben entrando otra vez: los avisa la caja). `null` = no se ha podido leer. */
  readonly sinSubir = signal<number | null>(null);
  readonly noSeLee = signal(false);
  readonly vencida = computed(() => (this.sesion.vence()?.getTime() ?? Infinity) < Date.now());
  readonly vigencia = computed(() => {
    const v = this.sesion.vence();
    if (!v) return 'Sesión abierta';
    return (this.vencida() ? 'Tu sesión venció: ' : 'Tu sesión vence: ') + cuandoEs(v.toISOString()).texto;
  });
  /** Por qué no conviene cerrar la sesión ahora. Vacío = se puede. */
  readonly porque = computed(() => {
    const n = this.sinSubir();
    if (this.noSeLee()) return 'No se pudo leer lo guardado en este equipo. No cierres la sesión y avisa a Sistemas.';
    if (n) return (n === 1 ? 'Falta 1 movimiento' : 'Faltan ' + n + ' movimientos') + ' por respaldar. ' + (this.conCaja ? 'Para cerrar la sesión, abre la caja con señal y espera a que diga «Todo respaldado».' : 'No cierres la sesión: suben cuando tengas el permiso y abras la caja con señal.');
    return this.red.offline() ? 'Sin señal no puedes cerrar la sesión: no podrías volver a entrar.' : '';
  });

  async ngOnInit(): Promise<void> {
    if (Capacitor.isNativePlatform()) void App.getInfo().then((i) => this.version.set('Versión ' + i.version + ' (' + i.build + ')')).catch(() => undefined);
    try {
      // Un equipo sin registrar no respalda nunca: esperar a que suba sería esperar para siempre.
      const registrado = (await this.almacen.identidad())?.registrada, c = await this.almacen.conteo();
      this.sinSubir.set(registrado ? (c.pendiente ?? 0) + (c.reintentar ?? 0) + (c.esperar_registro ?? 0) : 0);
    } catch { this.noSeLee.set(true); }
  }

  async salir(): Promise<void> { this.sesion.salir(); await this.router.navigateByUrl('/entrar'); }
}
