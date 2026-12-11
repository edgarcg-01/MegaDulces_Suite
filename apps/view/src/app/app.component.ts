import { Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet, Router, NavigationEnd } from '@angular/router';
import { DiagnosticsRecorderService } from './core/errors/diagnostics-recorder.service';
import { SwUpdate, VersionReadyEvent, UnrecoverableStateEvent } from '@angular/service-worker';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs/operators';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { PwaInstallService } from './core/services/pwa-install.service';
import { StatusBarService } from './core/services/status-bar.service';
import { AppErrorOutletComponent } from './core/errors/app-error-outlet.component';
import { repararYRecargar, yaSeReparo } from './core/errors/rescate';
import { alCambiarEnOtraVentana } from './core/utils/cross-tab';
import { loginUrlTree } from './core/auth/login-redirect';
import { enRutaPublica } from './core/auth/rutas-publicas';
import { recargaAutomaticaBloqueada } from './core/services/recarga-segura';
import { AppUpdateState } from './core/services/app-update-state.service';
import { AuthService } from './core/services/auth.service';
import { ArqueoDueService } from './modules/tienda/arqueo-due.service';
import { ServiceDeskAvisoToastComponent } from './modules/dashboard/layout/service-desk-aviso-toast.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ConfirmDialogModule, AppErrorOutletComponent, ServiceDeskAvisoToastComponent],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {
  title = 'frontend';
  private pwaInstallService = inject(PwaInstallService);
  private swUpdate = inject(SwUpdate);
  private diag = inject(DiagnosticsRecorderService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  // Side-effect: StatusBarService se suscribe al ThemeService al instanciarse.
  // Inyectarlo acá garantiza que el effect arranque al boot de la app.
  private statusBar = inject(StatusBarService);
  /** SM.23 — el aviso "haz tu arqueo" vive en la raíz: tiene que llegar esté en la pantalla que esté. */
  readonly arqueoDue = inject(ArqueoDueService);
  private auth = inject(AuthService);
  /**
   * `[MS.AVISO]` El aviso de solicitud nueva vive en la raíz, como el del arqueo: en el layout no
   * salía en «Mi trabajo» (`/projects`), que queda fuera de él y es donde aterriza la gente al
   * entrar. Se monta con sesión (sin token el socket no abre) y se vuelve a montar si cambia el
   * usuario, así el socket se reconecta con el token nuevo.
   */
  readonly sesionAbierta = computed(() => !!this.auth.token());
  /** `[CG.203]` En una pantalla pública no: abriría un socket con la sesión que el equipo arrastre. */
  readonly enRutaPublica = enRutaPublica;

  private updatePending = false;
  /**
   * `[AUD.8]` El mismo "hay versión staged", pero legible desde fuera de este componente: el
   * `GlobalErrorHandler` lo lee para clasificar una falla de carga como `stale-version` sin
   * preguntarle al servidor por el archivo. Se mantiene en espejo con `updatePending`.
   */
  private readonly updateState = inject(AppUpdateState);
  private static readonly UPDATE_POLL_MS = 30 * 60 * 1000;
  /**
   * `[SW.1]` **Piso entre dos consultas de actualización, sea cual sea el disparador.**
   *
   * ⛔ Medido en una traza de red real (2026-09-22) al buscar un folio en `/comercial/tickets`:
   * **`ngsw.json` pedido SEIS veces en una sola interacción**, entre **189 y 450 ms cada una**
   * — cerca de **1.6 s** de espera. La petición de la pantalla, al lado, tardó **224 ms**. O sea
   * que lo que el usuario sentía como «la búsqueda tarda» no era la búsqueda: era el service
   * worker revisando si había versión nueva, una y otra vez.
   *
   * La culpa es del disparador de `focus`: se revisa en CADA vuelta de foco a la ventana. Hacer
   * clic en el campo, alt-tab, volver del PDF — cada uno pedía `ngsw.json` completo, y ese
   * archivo NO se cachea (`ngsw-cache-bust` le pone un query aleatorio a propósito).
   *
   * ⚠️ El `focus` NO se quita: es lo que hace que alguien que dejó la pestaña abierta toda la
   * tarde se entere del deploy al volver. Lo que se quita es revisarlo *seis veces seguidas*.
   * Con 5 minutos de piso, una ráfaga colapsa a UNA sola consulta y el caso que el `focus` existe
   * para cubrir —volver después de un rato— sigue funcionando igual.
   */
  private static readonly UPDATE_MIN_GAP_MS = 5 * 60 * 1000;
  private ultimaRevision = 0;

  /**
   * `[SW.1]` Única puerta a `checkForUpdate()`. Los tres disparadores (boot, foco, intervalo)
   * pasan por acá; sin esta puerta cada uno pedía por su cuenta y se pisaban entre ellos.
   *
   * `force` lo usa el arranque: la primera revisión de la sesión sí tiene que salir siempre —
   * es justo cuando el usuario acaba de entrar y puede estar con la versión vieja.
   */
  private revisarActualizacion(force = false): void {
    const ahora = Date.now();
    if (!force && ahora - this.ultimaRevision < AppComponent.UPDATE_MIN_GAP_MS) return;
    this.ultimaRevision = ahora;
    this.swUpdate.checkForUpdate().catch(() => {});
  }
  /**
   * Cuánto se espera a que el usuario navegue solo antes de ofrecerle el botón.
   * Una pantalla de trabajo (la etiquetera, el monitor de tienda) puede pasar el día entero
   * sin cambiar de ruta: ahí la actualización nunca se aplicaba y el equipo se quedaba con
   * la versión vieja aunque el deploy hubiera salido hace horas.
   */
  /**
   * ⭐ `[SW.2]` **Aplica la versión nueva. Sólo se llama con la pestaña FUERA DE LA VISTA.**
   *
   * Antes esto colgaba de un botón («Hay una versión nueva · Actualizar») que salía después de
   * cada despliegue. Edgar lo hizo quitar el 2026-10-20.
   *
   * ⛔ **Y no se podía quitar sin poner otra cosa.** Sin aviso ni auto-aplicación, la gente se
   * queda en la versión vieja hasta que recargue por su cuenta — y después de un *hotfix*, que
   * es justo cuando importa que todos tengan el código nuevo, nadie se enteraría.
   *
   * ⛔ **Tampoco se podía volver a recargar al navegar**: eso ya estuvo y era un defecto medido
   * —recargaba encima de la navegación recién pedida, la pantalla alcanzaba a montar y lanzar
   * sus peticiones, y se tiraba todo; desde la silla del usuario es indistinguible de un cuelgue.
   *
   * ⭐ Con la pestaña oculta no hay nada que interrumpir: nadie está mirando ni tecleando, y se
   * vuelve a una app ya fresca. En una jornada normal pasa seguido (cambiar de pestaña,
   * minimizar, bloquear la pantalla, cambiar de app en la tablet).
   *
   * ⚠️ **Lo que esto NO cubre, dicho:** quien deje la pestaña visible y encima durante horas
   * sigue con la versión vieja. No se le interrumpe a propósito — era el pedido— y el sondeo de
   * `UPDATE_POLL_MS` deja la nueva lista para el primer momento en que se oculte.
   */
  private applyUpdate(): void {
    if (!this.updatePending) return;
    this.updatePending = false;
    this.updateState.pending.set(false);
    this.swUpdate.activateUpdate()
      .then(() => document.location.reload())
      // Si falla la activación se queda pendiente: se reintenta la próxima vez que se oculte.
      .catch(() => { this.updatePending = true; this.updateState.pending.set(true); });
  }

  /** Lleva a contar el corte que toca y saca ese de la barra; si quedan otros, siguen. */
  irAlArqueo(): void {
    const folio = this.arqueoDue.pendiente()?.folio;
    this.router.navigate(['/tienda/arqueo']);
    this.arqueoDue.descartar(folio);
  }

  ngOnInit() {
    // Primero la grabadora: si algo se cuelga al arrancar, queremos tenerlo registrado.
    this.diag.start();
    // SM.23 — abre el canal del aviso "haz tu arqueo" (no-op si el usuario no captura).
    // `[CG.203]` No en una pantalla pública: abriría un socket con la sesión que el teléfono
    // arrastre, y el aviso de arqueo no es de quien vino a firmar.
    if (!enRutaPublica()) this.arqueoDue.iniciar();
    // `[ID.21]` Permisos frescos al arrancar: los del JWT pueden tener horas y
    // ahora se editan por persona. Sin esto, quitarle un permiso a alguien no se
    // ve en el menú hasta que vuelva a entrar. Best-effort — si falla, queda el
    // snapshot del token.
    this.auth.refreshAccess();
    this.setupPwaInstall();
    this.setupAutoUpdate();
    this.setupCierreEnOtraVentana();
  }

  /**
   * `[MT.2]` Cerrar sesión en una ventana cierra TODAS.
   *
   * Sin esto, la Suite abierta dos veces son dos apps que no se hablan: te vas en
   * una y la otra sigue pintando una pantalla viva con un token muerto hasta que
   * su próxima petición dé 401 — y hasta ahí, alguien que se levantó de la
   * computadora la dejó con la sesión de otro a la vista. Medido antes de MT.2:
   * **cero** listeners de 'storage' en toda la app.
   *
   * Se escucha la clave del token: 'removeItem' también dispara 'storage'.
   */
  private setupCierreEnOtraVentana(): void {
    const dejar = alCambiarEnOtraVentana('auth_token', (valor) => {
      // Sólo el borrado. Si llega un token NUEVO (otro usuario entró en otra
      // ventana) no se toca nada: recargar bajo las manos de alguien que está
      // capturando es peor que la incoherencia, y su próxima petición ya lo
      // resuelve con el 401 y su `returnUrl` (`[SN.31]`).
      if (valor !== null) return;
      if (!this.auth.isAuthenticated) return;
      // `[CG.203]` Quien está en `/firmar` no tiene una sesión que cerrar: llevarlo al login
      // porque el cajero salió en otra pestaña del mismo teléfono sería el mismo defecto.
      if (enRutaPublica()) return;
      // `[COT.50]` Involuntario PARA ESTA pestaña: si la otra cerró a propósito, su propia
      // limpieza ya borró el trabajo; si fue un 401, éste no tiene por qué borrar lo que aquélla
      // conservó.
      this.auth.logout({ involuntario: true });
      void this.router.navigateByUrl(loginUrlTree(this.router, this.router.url, 'required'));
    });
    this.destroyRef.onDestroy(dejar);
  }

  private setupPwaInstall(): void {
    this.pwaInstallService.installPrompt$.subscribe(canShow => {
      if (canShow) this.pwaInstallService.showInstallNotification();
    });
    // `[ICR]` Al entrar a una ruta de conteo, el aviso de instalar se quita (no se da por descartado).
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe((e) => this.pwaInstallService.retirarAvisoEnRutaDeConteo(e.urlAfterRedirects));
  }

  /**
   * Auto-update por deploy:
   * - ngsw detecta hash manifest nuevo y emite VERSION_READY.
   * - Marcamos pending y aplicamos la actualización en la PRÓXIMA navegación
   *   (así no interrumpimos al usuario en mitad de un formulario).
   * - Si no hay nav en X minutos, igual chequeamos por updates con el polling
   *   y el próximo VERSION_READY resetea el ciclo.
   * - Foco de ventana también dispara un check (común si dejan la pestaña
   *   abierta por horas).
   */
  private setupAutoUpdate(): void {
    if (!this.swUpdate.isEnabled) return;

    this.swUpdate.versionUpdates
      .pipe(
        filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => { this.updatePending = true; this.updateState.pending.set(true); });

    /**
     * ⭐ `[SW.2]` **El único disparador: la pestaña deja de estar a la vista.**
     *
     * Acá colgaban dos cosas que se retiraron con el botón: un `setTimeout` de un minuto que
     * lo sacaba a pantalla, y un suscriptor de `NavigationEnd` que lo adelantaba al navegar.
     * Los dos existían para ELEGIR EL MOMENTO de molestar; sin botón no hay momento que elegir.
     *
     * ⚠️ `visibilitychange` y no `blur`: `blur` se dispara también al pasar a otra ventana con
     * la pestaña todavía visible al lado —y recargarle la pantalla a alguien que la está
     * mirando es exactamente lo que esto evita.
     */
    //
    // ⛔ `[CG.203]` **Salvo en una pantalla pública.** En el teléfono de la firma «oculta» es
    // BLOQUEAR LA PANTALLA, que es el caso normal: con una versión pendiente —11 despliegues en
    // 4 días, medido el 2026-10-23— recargaba y se llevaba el trazo ya dibujado. La persona
    // firmaba otra vez. Ahí la versión nueva llega en la próxima carga, que es la próxima firma.
    document.addEventListener('visibilitychange', () => {
      // `[CG.205]` Y tampoco con trabajo en vuelo declarado (una firma del teléfono esperando).
      if (document.visibilityState === 'hidden' && !enRutaPublica() && !recargaAutomaticaBloqueada()) this.applyUpdate();
    });

    /**
     * `unrecoverable`: el service worker entró en estado roto —se evictó la caché a mitad de
     * un fetch, o el hash de un archivo no casa con su manifiesto.
     *
     * ⛔⛔ **Acá decía «single fix: reload», y recargar NO lo arregla** (`[AUD.7]`, 2026-11-13).
     * El service worker sobrevive a la recarga con su caché rota incluida, así que vuelve a
     * servir exactamente lo mismo: el usuario recarga, falla, recarga, falla. Lo que rompe el
     * ciclo es dar de baja el registro y vaciar las cachés ANTES de volver a cargar.
     *
     * `yaSeReparo` pone el tope de un intento por pestaña: si después de limpiar sigue roto,
     * la causa es otra y se deja ver el error en vez de recargar para siempre.
     */
    this.swUpdate.unrecoverable
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((evt: UnrecoverableStateEvent) => {
        console.error('[SW] unrecoverable state:', evt.reason);
        if (yaSeReparo()) return;
        void repararYRecargar();
      });

    // La primera de la sesión sale siempre: el usuario acaba de entrar.
    this.revisarActualizacion(true);
    // ⚠️ Las dos de abajo pasan por el piso de `UPDATE_MIN_GAP_MS`. Ver su comentario: sin eso,
    // una sola interacción disparaba SEIS descargas de `ngsw.json` de hasta 450 ms cada una.
    window.addEventListener('focus', () => this.revisarActualizacion());
    setInterval(() => this.revisarActualizacion(), AppComponent.UPDATE_POLL_MS);
  }
}
