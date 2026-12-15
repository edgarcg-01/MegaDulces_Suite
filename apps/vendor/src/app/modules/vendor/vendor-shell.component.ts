import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Capacitor } from '@capacitor/core';
import { NavigationEnd, Router, RouterModule, RouterOutlet } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { PermissionsService } from '../../core/services/permissions.service';
import { Permission } from '../../core/constants/permissions';
import { ThemeService } from '../../core/services/theme.service';
import { RoutePingService } from '../../core/services/route-ping.service';
import { PushService } from '../../core/services/push.service';
import { OfflineOrderService } from '../../core/services/offline-order.service';
import { OfflineSyncService } from '../../core/services/offline-sync.service';
import { PresaleStatusService } from './presale-status.service';
import { VendorService } from './vendor.service';
import { ChecadorPreciosService } from './checador-precios.service';
import { sucursalDelChecador } from './checador-precios';
import { VendorChecadorPreciosComponent } from './pages/vendor-checador-precios.component';
import { VendorCotizarEncabezadoComponent } from './components/cotizar-encabezado.component';

interface DiagProbe {
  build: { commit: string; ts: string };
  displayMode: { standalone_mq: boolean; navigator_standalone: boolean | null };
  safeAreaInset: { top: string; right: string; bottom: string; left: string };
  viewport: { innerW: number; innerH: number; screenW: number; screenH: number; dpr: number };
  visualViewport: { w: number; h: number; offsetTop: number; offsetLeft: number } | null;
  bottomNav: { top: number; bottom: number; height: number; gapToScreenBottom: number } | null;
  bgColors: { html: string; body: string; shell: string; nav: string; main: string };
  navPaddingBottom: string;
  bottomViewportGap: number;
  elementAt: { navMid: string; navBottom: string; viewportBottom: string };
  ua: string;
}

/**
 * Shell del modo vendedor — mobile-first.
 * Header compacto + bottom nav (estilo nativo). Sin sidebar.
 */
@Component({
  selector: 'app-vendor-shell',
  standalone: true,
  imports: [CommonModule, RouterModule, RouterOutlet, ButtonModule, ToastModule, VendorChecadorPreciosComponent, VendorCotizarEncabezadoComponent],
  providers: [MessageService],
  template: `
    <div class="vendor-shell">
      <p-toast position="top-center"></p-toast>
      <header class="vendor-header">
        <div class="vendor-brand">
          <i class="pi pi-briefcase"></i>
          <span>Vendedor</span>
        </div>
        <!-- [VTK.17] El checador de precios VIVE en el encabezado, en todas las pantallas, como el buscador del
             arqueo (David, 2026-11-09: «lo quiero siempre al alcance, sin importar en qué ventana esté»).
             Se escribe o se escanea aquí mismo y el precio baja bajo el encabezado, sin salir de lo que se
             hace. Antes: una pastilla arriba («escondido») y luego un panel desde la barra («otra ventana»). -->
        <app-vendor-checador-precios class="hdr-precios" [compacto]="true" />
        <div class="vendor-user">
          <!-- [MCP.16] «Cotizar» a la mano en todas las pantallas, como el checador (David, 2026-11-10: «disponible
               y a la mano 24/7»). El botón, su ventana y quién lo ve viven en el componente. -->
          <app-vendor-cotizar-encabezado />
          <a
            pButton

            severity="secondary"
            size="small"
            text
            routerLink="search"
            routerLinkActive="header-active"
            aria-label="Buscar cliente"
          ><span class="p-button-icon p-button-icon-left pi pi-search" aria-hidden="true"></span></a>
          <a
            pButton

            severity="secondary"
            size="small"
            text
            routerLink="notifications"
            routerLinkActive="header-active"
            aria-label="Notificaciones"
          ><span class="p-button-icon p-button-icon-left pi pi-bell" aria-hidden="true"></span></a>
          <button
            pButton
           
            severity="secondary"
            size="small"
            text
            (click)="settingsOpen.set(!settingsOpen())"
            aria-label="Configuración"
          ><span class="p-button-icon p-button-icon-left pi pi-cog" aria-hidden="true"></span></button>
        </div>
      </header>
    
      <!-- Aviso de salud del tracking: el GPS puede cortarse con la pantalla bloqueada -->
      @if (routePing.trackingHealth() === 'permission' || routePing.trackingHealth() === 'inactive') {
        <button
          class="bg-banner"
          (click)="openBgHelp()"
          >
          <i class="pi pi-exclamation-triangle"></i>
          @if (routePing.trackingHealth() === 'permission') {
            <span>
              Tu ubicación deja de registrarse al bloquear. Falta permiso <b>"Permitir todo el tiempo"</b>. <u>Arreglar</u>
            </span>
          }
          @if (routePing.trackingHealth() === 'inactive') {
            <span>
              El rastreo en segundo plano no está activo. <u>Arreglar</u>
            </span>
          }
        </button>
      }
    
      <!-- Transacciones muertas: dinero/visita real que NO se sincronizó (invisible sin esto) -->
      @if (deadCount() > 0) {
        <div class="dead-banner">
          <i class="pi pi-exclamation-circle"></i>
          <span>{{ deadCount() }} {{ deadCount() === 1 ? 'transacción quedó' : 'transacciones quedaron' }} sin enviar.</span>
          <button type="button" [disabled]="retryingDead()" (click)="retryDead()">
            <i class="pi" [ngClass]="retryingDead() ? 'pi-spin pi-spinner' : 'pi-refresh'"></i> Reintentar
          </button>
        </div>
      }

      <!-- [VTK.26] Lo que otra persona dejó sin subir en este teléfono: sólo ella lo puede subir. -->
      @if (pendientesAjenos(); as aviso) {
        <div class="ajenos-banner" role="status">
          <i class="pi pi-users" aria-hidden="true"></i>
          <span>{{ aviso }}</span>
        </div>
      }

      <!-- Panel de configuración (modo oscuro + cerrar sesión) -->
      @if (settingsOpen()) {
        <div class="settings-backdrop" (click)="settingsOpen.set(false)"></div>
      }
      @if (settingsOpen()) {
        <div class="settings-panel">
          <button class="set-row" (click)="theme.toggleMonochrome()">
            <i class="pi" [ngClass]="theme.isMonochrome() ? 'pi-moon' : 'pi-sun'"></i>
            <span class="lbl">Modo oscuro</span>
            <span class="switch" [class.on]="theme.isMonochrome()"><span class="knob"></span></span>
          </button>
          <button class="set-row" (click)="openBgHelp()">
            <i class="pi pi-map-marker"></i>
            <span class="lbl">Ubicación y batería</span>
          </button>
          <button class="set-row" (click)="openDiag()">
            <i class="pi pi-info-circle"></i>
            <span class="lbl">Diagnóstico PWA</span>
          </button>
          @if (push.supported) {
            <button class="set-row" (click)="enablePush()" [disabled]="pushBusy()">
              <i class="pi pi-bell"></i>
              <span class="lbl">{{ push.permission() === 'granted' ? 'Avisos activados' : 'Activar avisos de cierre' }}</span>
              <i class="pi" [ngClass]="pushBusy() ? 'pi-spin pi-spinner' : (push.permission() === 'granted' ? 'pi-check' : 'pi-chevron-right')"></i>
            </button>
          }
          <button class="set-row danger" (click)="logout()">
            <i class="pi pi-sign-out"></i>
            <span class="lbl">Cerrar sesión</span>
          </button>
        </div>
      }
    
      <main class="vendor-main">
        <router-outlet></router-outlet>
      </main>
    
      <nav class="vendor-bottom-nav">
        <a routerLink="route-home" routerLinkActive="active">
          <i class="pi pi-map"></i>
          <span>Mi ruta</span>
        </a>
        <!-- [MCP.8] El avance de sus pedidos de preventa: surtidor, faltantes, cobro.
             [MCP.19] Y el recuento del día: «Mi día» se juntó aquí (David, 2026-11-10). El globito suma lo
             que está en el celular sin enviar y los reportes de surtido sin ver; la etiqueta dice cuál es cuál. -->
        <a routerLink="mis-pedidos" routerLinkActive="active" class="has-badge" [attr.aria-label]="etiquetaPedidos()">
          <i class="pi pi-list-check" aria-hidden="true"></i>
          @if (globitoPedidos() > 0) {
            <span class="nav-badge" aria-hidden="true">{{ globitoPedidos() }}</span>
          }
          <span>Pedidos</span>
        </a>
        @if (canCarga) {
          <a routerLink="carga" routerLinkActive="active">
            <i class="pi pi-truck"></i>
            <span>Carga</span>
          </a>
        }
        @if (canVerEquipo) {
          <!-- [SUP.2] El supervisor ve a su equipo del día (vendedor_ruta no tiene la llave). -->
          <a routerLink="supervisor/equipo" routerLinkActive="active">
            <i class="pi pi-users"></i>
            <span>Equipo</span>
          </a>
        }
        <!-- [MCP.21] Lo de una vez al día (Cierre, asignar Rutas) y lo que casi no se usa (Por entregar: 0 «Aprobar» y 1
             «Marcar entregado» en 30 días) va en «Más»: la barra queda con lo de todos los días. -->
        <button type="button" class="nav-mas" [class.active]="masOpen() || enMas()" [attr.aria-expanded]="masOpen()"
                aria-controls="vendor-mas" (click)="masOpen.set(!masOpen())">
          <i class="pi pi-ellipsis-h" aria-hidden="true"></i>
          <span>Más</span>
        </button>
      </nav>
      @if (masOpen()) {
        <div class="settings-backdrop" (click)="masOpen.set(false)"></div>
        <div class="settings-panel mas-panel" id="vendor-mas" role="menu" aria-label="Más">
          @if (canCierre) {
            <a class="set-row" role="menuitem" routerLink="close-route" (click)="masOpen.set(false)">
              <i class="pi pi-receipt" aria-hidden="true"></i><span class="lbl">Cierre</span>
            </a>
          }
          @if (canAssignRoutes) {
            <a class="set-row" role="menuitem" routerLink="supervisor/routes" (click)="masOpen.set(false)">
              <i class="pi pi-directions" aria-hidden="true"></i><span class="lbl">Rutas</span>
            </a>
          }
          <a class="set-row" role="menuitem" routerLink="pending" (click)="masOpen.set(false)">
            <i class="pi pi-inbox" aria-hidden="true"></i><span class="lbl">Por entregar (pedidos de campo)</span>
          </a>        </div>
      }

      <!-- Overlay de diagnóstico PWA (Ajustes → Diagnóstico PWA): la verdad del device -->
      @if (diagOpen()) {
        <div class="diag-overlay" (click)="closeDiag()">
          <div class="diag-panel" (click)="$event.stopPropagation()">
            <div class="diag-head">
              <b>Diagnóstico PWA</b>
              <span class="diag-actions">
                <button type="button" (click)="copyDiag()">{{ copied() ? '✓ Copiado' : 'Copiar' }}</button>
                <button type="button" (click)="closeDiag()">Cerrar</button>
              </span>
            </div>
            @if (diag(); as d) {
              <div class="diag-key">
                <div>build <b>{{ d.build.commit }}</b> · {{ d.build.ts }}</div>
                <div>standalone <b [class.bad]="!d.displayMode.standalone_mq">{{ d.displayMode.standalone_mq }}</b></div>
                <div>safe-area bottom <b>{{ d.safeAreaInset.bottom }}</b></div>
                <div>nav gap <b [class.bad]="d.bottomNav && d.bottomNav.gapToScreenBottom > 2">{{ d.bottomNav?.gapToScreenBottom }}px</b></div>
                <div>innerH {{ d.viewport.innerH }} · screenH {{ d.viewport.screenH }} · dpr {{ d.viewport.dpr }}</div>
                <div>nav bg <b>{{ d.bgColors.nav }}</b> · pad-b <b>{{ d.navPaddingBottom }}</b></div>
                <div>viewport gap <b [class.bad]="d.bottomViewportGap > 2">{{ d.bottomViewportGap }}px</b></div>
                <div>borde inf: {{ d.elementAt.viewportBottom }}</div>
              </div>
            }
            <pre class="diag-json">{{ diag() | json }}</pre>
          </div>
        </div>
      }
    
      <!-- Guía de ubicación en segundo plano (onboarding + banner + ajustes) -->
      @if (bgHelpOpen()) {
        <div class="diag-overlay" (click)="bgHelpOpen.set(false)">
          <div class="diag-panel bg-help" (click)="$event.stopPropagation()">
            <div class="diag-head">
              <b>Ubicación en segundo plano</b>
              <span class="diag-actions"><button type="button" (click)="bgHelpOpen.set(false)">Cerrar</button></span>
            </div>
            <p class="bg-intro">Para que tu recorrido se siga registrando con la pantalla bloqueada, revisa estos 3 puntos en tu teléfono:</p>
            <ol class="bg-steps">
              <li><b>Permiso de ubicación:</b> elige <b>"Permitir todo el tiempo"</b> (no solo "mientras se usa la app").</li>
              <li><b>Batería:</b> pon la app en <b>"Sin restricciones"</b> / desactiva el ahorro de batería para Vendedor.</li>
              <li><b>Inicio automático</b> (Xiaomi, Huawei, Oppo, Vivo, Honor): activa <b>"Autostart"</b> para esta app.</li>
            </ol>
            <button class="bg-cta" (click)="openLocationSettings()">
              <i class="pi pi-cog"></i>&nbsp;Abrir ajustes de la app
            </button>
            <p class="bg-note">En la pantalla de ajustes: <b>Permisos → Ubicación</b> y <b>Batería</b>. Después vuelve a la app.</p>
            @if (routePing.bgError(); as err) {
              <p class="bg-diag">Diagnóstico: <code>{{ err }}</code></p>
            }
            @if (!routePing.bgError() && routePing.bgActive()) {
              <p class="bg-diag">Estado: rastreo en segundo plano <b>activo</b>.</p>
            }
          </div>
        </div>
      }
    </div>
    `,
  styles: [
    `
      .vendor-shell {
        /* MODELO DE SCROLL DE DOCUMENTO (igual que apps/view/Trade): el <html>
           scrollea (overflow-y:scroll en styles.css). El shell solo fija el alto
           MÍNIMO (para que páginas cortas llenen) y el fondo — SIN height fijo ni
           overflow:hidden. Así iOS maneja las safe-areas como página normal y no
           queda la franja vacía abajo del patrón 100dvh. */
        min-height: 100dvh;
        display: flex;
        flex-direction: column;
        background: var(--layout-bg);
      }
      .vendor-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: max(0.75rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) 0.75rem max(1rem, env(safe-area-inset-left));
        background: var(--card-bg);
        border-bottom: 1px solid var(--border-color);
        position: sticky;
        top: 0;
        /* [VTK.17] 45 y no 10: lo que el checador abre (su ventana y la cámara) vive dentro del encabezado y
           tiene que quedar por encima de la barra de abajo (10) y de las barras de acción de las pantallas
           (40). Los paneles modales de las pantallas (50+) lo siguen tapando. */
        z-index: 45;
        gap: var(--sp-2);
      }
      /* [VTK.17] La caja de precios toma el espacio que queda entre la marca y los iconos. */
      .hdr-precios { flex: 1 1 auto; min-width: 0; max-width: 32rem; }
      /* En el celular la marca queda sólo con su icono: el espacio es para la caja de precios. */
      @media (max-width: 40rem) { .vendor-brand span { display: none; } }
      .vendor-brand {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-weight: 700;
        color: var(--brand-700);
      }
      .vendor-brand i { font-size: 1.25rem; }
      .vendor-user { display: flex; align-items: center; gap: 0.25rem; }
      .vendor-user a.header-active { color: var(--brand-700); }
      .vendor-main {
        flex: 1;
        /* El scroll lo lleva el DOCUMENTO (no main) → sin overflow propio. main
           solo crece con su contenido; flex:1 hace que llene el viewport en
           páginas cortas. padding-bottom reserva el alto de la bottom-nav (fixed)
           + la safe-area para que el último contenido no quede tapado. */
        padding: 1rem;
        padding-bottom: calc(5rem + env(safe-area-inset-bottom));
        max-width: 800px;
        width: 100%;
        margin: 0 auto;
        box-sizing: border-box;
      }
      .vendor-bottom-nav {
        /* Fixed al fondo del viewport (modelo scroll-de-documento, como las tabs
           nativas iOS). Con el <html> scrolleando normal + viewport-fit=cover,
           bottom:0 llega al borde físico y el padding-bottom rellena la safe-area
           del home indicator — sin la franja vacía del patrón 100dvh. */
        position: fixed;
        bottom: 0;
        left: 0;
        right: 0;
        /* Fondo = el de la PÁGINA (no --card-bg): así la nav + la franja del
           home indicator se funden con el contenido y no se ve un bloque de
           otro tono ("borde") abajo. La separación la da solo el border-top. */
        background: var(--layout-bg);
        border-top: 1px solid var(--border-color);
        display: flex;
        justify-content: space-around;
        /* La BARRA reserva la safe-area con su propio padding-bottom:
           env(safe-area-inset-bottom) → su background llena la zona del home
           indicator hasta el borde físico. Requiere viewport-fit=cover (index.html). */
        padding: 0 0 env(safe-area-inset-bottom);
        z-index: 10;
        box-shadow: 0 -2px 8px rgba(0, 0, 0, 0.04);
      }
      .vendor-bottom-nav a {
        flex: 1;
        max-width: 110px;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.125rem;
        justify-content: center;
        text-decoration: none;
        color: var(--text-muted);
        /* La safe-area la reserva la barra (padding-bottom: env) → acá padding
           normal. El ícono/label queda arriba de la zona del home indicator. */
        padding: 0.6rem 0.25rem;
        font-size: 0.72rem;
        white-space: nowrap;
      }
      .vendor-bottom-nav a i { font-size: 1.4rem; }
      /* [MCP.21] «Más»: se ve igual que las demás pestañas, pero abre el panel de lo de una vez al día. */
      .vendor-bottom-nav .nav-mas {
        flex: 1; max-width: 110px; display: flex; flex-direction: column; align-items: center; gap: 0.125rem;
        justify-content: center; border: 0; background: none; color: var(--text-muted); padding: 0.6rem 0.25rem;
        font-family: inherit; font-size: 0.72rem; white-space: nowrap; cursor: pointer;
      }
      .vendor-bottom-nav .nav-mas i { font-size: 1.4rem; }
      .vendor-bottom-nav .nav-mas.active { color: var(--brand-700); font-weight: 600; }
      .vendor-bottom-nav .nav-mas:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }
      /* [VTK.33] .settings-panel.mas-panel y no .mas-panel solo: .settings-panel va más abajo con la misma
         especificidad y le volvía a fijar top, así que con top y bottom fijos el menú de 3 opciones se estiraba
         del encabezado a la barra (medido en el emulador, cualquier ancho). */
      .settings-panel.mas-panel { top: auto; bottom: calc(env(safe-area-inset-bottom) + 4.6rem); }
      .mas-panel a.set-row { text-decoration: none; min-height: var(--tap-min); }
      .vendor-bottom-nav a.active {
        color: var(--brand-700);
        font-weight: 600;
      }
      /* Globito de «Pedidos»: lo que está sin enviar en el celular + los reportes de surtido sin ver. */
      .vendor-bottom-nav a.has-badge { position: relative; }
      .vendor-bottom-nav .nav-badge {
        position: absolute; top: 0.35rem; left: 50%; margin-left: 0.35rem;
        min-width: 1.05rem; height: 1.05rem; padding: 0 0.25rem; border-radius: 999px;
        background: var(--warn-fg, #d97706); color: #fff; font-size: 0.62rem; font-weight: 800;
        display: grid; place-items: center; pointer-events: none; font-variant-numeric: tabular-nums; box-sizing: border-box;
      }

      /* Panel de configuración */
      .settings-backdrop { position: fixed; inset: 0; z-index: 40; }
      .settings-panel {
        position: fixed; top: calc(env(safe-area-inset-top) + 3.4rem); right: max(0.75rem, env(safe-area-inset-right));
        z-index: 41; min-width: 13.5rem; background: var(--card-bg); border: 1px solid var(--border-color);
        border-radius: var(--r-md, 12px); box-shadow: 0 14px 34px -10px rgba(0,0,0,0.4); padding: 0.35rem;
        display: flex; flex-direction: column; gap: 0.15rem; animation: setpop 0.14s var(--ease, ease);
      }
      .settings-panel .set-row {
        display: flex; align-items: center; gap: 0.65rem; width: 100%; border: none; background: none;
        color: var(--text-main); padding: 0.65rem 0.6rem; border-radius: var(--r-sm, 8px); text-align: left;
        font-family: var(--font-body); font-size: 0.9rem; font-weight: 600; cursor: pointer;
      }
      .settings-panel .set-row:active { background: var(--surface-ground); }
      .settings-panel .set-row > .pi { width: 1.25rem; text-align: center; color: var(--text-muted); font-size: 1rem; }
      .settings-panel .set-row .lbl { flex: 1; }
      .settings-panel .set-row.danger { color: var(--bad-fg); }
      .settings-panel .set-row.danger > .pi { color: var(--bad-fg); }
      .settings-panel .switch { width: 2.2rem; height: 1.3rem; border-radius: 999px; background: var(--border-color); position: relative; transition: background 0.15s var(--ease, ease); flex-shrink: 0; }
      .settings-panel .switch.on { background: var(--action); }
      .settings-panel .switch .knob { position: absolute; top: 0.15rem; left: 0.15rem; width: 1rem; height: 1rem; border-radius: 50%; background: #fff; transition: transform 0.15s var(--ease, ease); }
      .settings-panel .switch.on .knob { transform: translateX(0.9rem); }
      @keyframes setpop { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }

      /* Overlay de diagnóstico PWA */
      .diag-overlay { position: fixed; inset: 0; z-index: 100; background: rgba(0,0,0,0.55); display: flex; align-items: flex-start; justify-content: center; padding: max(1rem, env(safe-area-inset-top)) 0.75rem max(1rem, env(safe-area-inset-bottom)); overflow-y: auto; }
      .diag-panel { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: var(--r-md, 12px); max-width: 30rem; width: 100%; padding: 0.9rem; box-shadow: 0 18px 40px -12px rgba(0,0,0,0.5); }
      .diag-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem; }
      .diag-head b { font-size: 0.95rem; color: var(--text-main); }
      .diag-actions { display: flex; gap: 0.4rem; flex-shrink: 0; }
      .diag-actions button { border: 1px solid var(--border-color); background: var(--surface-ground); color: var(--text-main); border-radius: var(--r-pill, 999px); padding: 0.35rem 0.7rem; font-size: 0.78rem; font-weight: 700; cursor: pointer; }
      .diag-key { display: flex; flex-direction: column; gap: 0.25rem; font-family: var(--font-mono, monospace); font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.6rem; }
      .diag-key b { color: var(--text-main); }
      .diag-key b.bad { color: var(--bad-fg, #dc2626); }
      .diag-json { font-family: var(--font-mono, monospace); font-size: 0.7rem; line-height: 1.35; color: var(--text-muted); background: var(--surface-ground); border-radius: var(--r-sm, 8px); padding: 0.6rem; white-space: pre-wrap; word-break: break-all; max-height: 50vh; overflow-y: auto; margin: 0; }
      @media (prefers-reduced-motion: reduce) { .settings-panel, .settings-panel .switch, .settings-panel .switch .knob { animation: none; transition: none; } }

      /* Banner de salud del tracking */
      .bg-banner {
        display: flex; align-items: center; gap: 0.55rem; width: 100%; border: 0; text-align: left; cursor: pointer;
        padding: 0.55rem max(0.9rem, env(safe-area-inset-left)) 0.55rem max(0.9rem, env(safe-area-inset-right));
        background: var(--warn-bg, #fffbeb); color: var(--warn-fg, #92400e);
        border-bottom: 1px solid var(--warn-border, #fde68a); font-family: var(--font-body); font-size: 0.78rem; line-height: 1.3;
      }
      .bg-banner > .pi { font-size: 1rem; flex-shrink: 0; }
      .bg-banner u { text-underline-offset: 2px; font-weight: 700; }

      /* Banner de transacciones muertas (sin sincronizar) */
      .dead-banner {
        display: flex; align-items: center; gap: 0.55rem;
        padding: 0.55rem max(0.9rem, env(safe-area-inset-left)) 0.55rem max(0.9rem, env(safe-area-inset-right));
        background: var(--bad-soft-bg, #fee2e2); color: var(--bad-soft-fg, #991b1b);
        border-bottom: 1px solid var(--bad-border, #fecaca); font-size: 0.8rem; line-height: 1.3;
      }
      .dead-banner > .pi { font-size: 1rem; flex-shrink: 0; }
      .dead-banner span { flex: 1; min-width: 0; }
      .dead-banner button {
        flex-shrink: 0; display: inline-flex; align-items: center; gap: 0.35rem;
        border: 1px solid var(--bad-fg, #dc2626); background: transparent; color: var(--bad-fg, #dc2626);
        border-radius: var(--r-pill, 999px); padding: 0.35rem 0.7rem; font-weight: 700; font-size: var(--fs-xs); cursor: pointer;
      }
      .dead-banner button:disabled { opacity: 0.6; }

      /* [VTK.26] Pendientes de otra persona en este teléfono: atención, no error (nada está mal para quien está en sesión). */
      .ajenos-banner {
        display: flex; align-items: center; gap: 0.55rem;
        padding: 0.55rem max(0.9rem, env(safe-area-inset-left)) 0.55rem max(0.9rem, env(safe-area-inset-right));
        background: var(--warn-soft-bg); color: var(--warn-soft-fg);
        border-bottom: 1px solid var(--warn-border); font-size: 0.8rem; line-height: 1.3;
      }
      .ajenos-banner > .pi { font-size: 1rem; flex-shrink: 0; }
      .ajenos-banner span { flex: 1; min-width: 0; }

      /* Guía de ubicación en segundo plano */
      .bg-help .bg-intro { font-size: 0.85rem; color: var(--text-main); margin: 0 0 0.7rem; line-height: 1.4; }
      .bg-steps { margin: 0 0 0.9rem; padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.5rem; }
      .bg-steps li { font-size: 0.82rem; color: var(--text-muted); line-height: 1.4; }
      .bg-steps li b { color: var(--text-main); }
      .bg-cta {
        display: inline-flex; align-items: center; justify-content: center; width: 100%; border: 0; cursor: pointer;
        background: var(--action); color: #fff; border-radius: var(--r-md, 10px); padding: 0.7rem 1rem;
        font-family: var(--font-body); font-size: 0.9rem; font-weight: 700;
      }
      .bg-note { font-size: 0.74rem; color: var(--text-muted); margin: 0.6rem 0 0; line-height: 1.4; }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VendorShellComponent {
  private readonly auth = inject(AuthService);
  private readonly perms = inject(PermissionsService);
  private readonly router = inject(Router);
  /** ¿Es supervisor con plan de ruta? → muestra el item "Rutas" (asignar rutas). */
  readonly canAssignRoutes = this.perms.has(Permission.TRADE_ROUTE_PLAN_GESTIONAR);
  /** [SUP.2] ¿Supervisa vendedores vecinales? → muestra «Equipo». */
  readonly canVerEquipo = this.perms.has(Permission.COMMERCIAL_MONITOREO_VECINAL_VER);
  /** Nav 'Cierre' / 'Carga' solo para quien puede usarlos (no 403 al abrir). */
  readonly canCierre = this.perms.has(Permission.ROUTE_TICKET_CAPTURE);
  readonly canCarga = this.perms.has(Permission.COMMERCIAL_CARGA_GESTIONAR);
  readonly theme = inject(ThemeService);
  protected readonly routePing = inject(RoutePingService);
  readonly push = inject(PushService);
  private readonly toast = inject(MessageService);
  private readonly offlineApi = inject(OfflineOrderService);
  private readonly sync = inject(OfflineSyncService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly presaleStatus = inject(PresaleStatusService);
  private readonly vendorApi = inject(VendorService);
  private readonly checador = inject(ChecadorPreciosService);

  private static readonly BG_ONBOARD_KEY = 'vendorBgGeoOnboarded';

  readonly settingsOpen = signal(false);
  /** `[MCP.21]` El panel «Más» de la barra de abajo, y si la pantalla actual es una de las suyas (se marca la pestaña). */
  readonly masOpen = signal(false);
  private readonly urlActual = signal('');
  readonly enMas = computed(() => /\/vendor\/(close-route|supervisor\/routes|pending)(\/|\?|$)/.test(this.urlActual()));
  readonly pushBusy = signal(false);
  readonly diagOpen = signal(false);
  readonly diag = signal<DiagProbe | null>(null);
  readonly copied = signal(false);
  readonly bgHelpOpen = signal(false);
  /** Pedidos confirmados offline sin sincronizar (globito en «Pedidos»). */
  readonly pendingOrders = signal(0);
  /** `[MCP.8]` Reportes de surtido que la vendedora no ha visto (globito en «Pedidos»). */
  readonly unseenReports = signal(0);
  /** `[MCP.19]` Un solo globito en «Pedidos» (ahí viven los dos); el número es la suma. */
  readonly globitoPedidos = computed(() => this.pendingOrders() + this.unseenReports());
  /** Lo que el lector de pantalla dice del globito: cuántos de cada cosa. */
  readonly etiquetaPedidos = computed(() => {
    const partes = [
      this.pendingOrders() ? `${this.pendingOrders()} sin enviar` : '',
      this.unseenReports() ? `${this.unseenReports()} ${this.unseenReports() === 1 ? 'reporte nuevo' : 'reportes nuevos'}` : '',
    ].filter(Boolean);
    return partes.length ? `Pedidos: ${partes.join(' y ')}` : 'Pedidos';
  });
  /** Transacciones muertas (visitas+pedidos al tope de reintentos) — dinero/visita real invisible. */
  readonly deadCount = signal(0);
  readonly retryingDead = signal(false);
  /** [VTK.26] Aviso de lo que otra persona dejó sin subir en este teléfono; null = no hay. */
  readonly pendientesAjenos = signal<string | null>(null);

  constructor() {
    // Tracking de jornada: arranca al entrar al modo vendedor.
    this.routePing.startShift();

    // Badge de pedidos sin enviar: refrescar al entrar y en cada navegación
    // (captura volver de tomar un pedido offline y el drenado del sync).
    this.refreshPendingBadge();
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.refreshPendingBadge(); this.urlActual.set(this.router.url); this.masOpen.set(false); });
    this.urlActual.set(this.router.url);
    // Onboarding one-time de ubicación en segundo plano (solo nativo): explica
    // los 3 ajustes que hacen que el GPS siga con la pantalla bloqueada.
    if (Capacitor.isNativePlatform() && !this.bgOnboarded()) {
      setTimeout(() => { this.bgHelpOpen.set(true); this.markBgOnboarded(); }, 1200);
    }
    // [VTK.17] La copia de precios del checador se guarda CON señal, para que sirva SIN ella: si sólo
    // se bajara al abrir el checador, el vendedor que lo abre por primera vez en una tienda sin señal
    // no tendría nada. Una vez al día por teléfono (~500 KB comprimida, medido el 2026-11-09), y sólo
    // si falta o no es de hoy. Espera unos segundos para no competir con la carga de la ruta.
    if (typeof navigator === 'undefined' || navigator.onLine) {
      const t = setTimeout(() => this.precalentarCopiaDePrecios(), 8000);
      this.destroyRef.onDestroy(() => clearTimeout(t));
    }
  }

  /** [VTK.17] Deja lista la copia de precios de la sucursal de surtido. Si falla, el checador lo dice. */
  private precalentarCopiaDePrecios(): void {
    this.vendorApi.myStockSources().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (f) => {
        const s = sucursalDelChecador(f?.sucursal ?? null);
        if (s.ok) void this.checador.asegurarCopia(s.codigo).catch(() => void 0);
      },
      error: () => void 0,
    });
  }

  /** Refresca el contador de pedidos offline sin sincronizar (globito de «Pedidos») + muertos. */
  private refreshPendingBadge(): void {
    void this.offlineApi.count().then((n) => this.pendingOrders.set(n)).catch(() => void 0);
    void this.sync.getDeadCount().then((n) => this.deadCount.set(n)).catch(() => void 0);
    void this.sync.avisoDePendientesAjenos().then((t) => this.pendientesAjenos.set(t)).catch(() => void 0);
    // Una consulta chica (sin ODS). Sin señal falla en silencio y el globito se queda como estaba.
    if (typeof navigator === 'undefined' || navigator.onLine) {
      this.presaleStatus.unseen().pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (r) => this.unseenReports.set(r.unseen_reports), error: () => void 0 });
    }
  }

  /** "Reintentar": revive lo muerto y fuerza sync. Lo invisible vuelve a intentarse. */
  retryDead(): void {
    if (this.retryingDead()) return;
    this.retryingDead.set(true);
    void this.sync
      .retryAllDead()
      .then((n) => {
        this.toast.add(
          n > 0
            ? { severity: 'success', summary: 'Reintentando', detail: `${n} transacción${n === 1 ? '' : 'es'} en cola de envío.` }
            : { severity: 'info', summary: 'Nada pendiente' },
        );
      })
      .catch(() => this.toast.add({ severity: 'error', summary: 'No se pudo reintentar' }))
      .finally(() => {
        this.retryingDead.set(false);
        this.refreshPendingBadge();
      });
  }

  /** Pide permiso + suscribe a push (recordatorio de cierre de ruta). */
  async enablePush(): Promise<void> {
    if (this.pushBusy()) return;
    if (this.push.permission() === 'granted') {
      this.toast.add({ severity: 'info', summary: 'Avisos ya activados' });
      return;
    }
    this.pushBusy.set(true);
    const ok = await this.push.enable();
    this.pushBusy.set(false);
    this.toast.add(
      ok
        ? { severity: 'success', summary: 'Avisos activados', detail: 'Te recordaremos subir tu cierre.' }
        : { severity: 'warn', summary: 'No se activaron', detail: 'Permite las notificaciones en tu navegador.' },
    );
  }

  /** Abre la guía de ubicación en segundo plano (desde el banner o ajustes). */
  openBgHelp(): void {
    this.settingsOpen.set(false);
    this.bgHelpOpen.set(true);
  }

  /** Manda a los ajustes de la app (permisos / batería). */
  openLocationSettings(): void {
    void this.routePing.openSettings();
  }

  private bgOnboarded(): boolean {
    try { return localStorage.getItem(VendorShellComponent.BG_ONBOARD_KEY) === '1'; } catch { return false; }
  }
  private markBgOnboarded(): void {
    try { localStorage.setItem(VendorShellComponent.BG_ONBOARD_KEY, '1'); } catch { /* noop */ }
  }

  logout(): void {
    this.settingsOpen.set(false);
    this.routePing.endShift();
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }

  // ─── Diagnóstico PWA (la verdad del device: deploy-vs-cache + safe-area) ───
  openDiag(): void {
    this.settingsOpen.set(false);
    this.copied.set(false);
    // Esperar a que el settings-backdrop (fixed, inset:0) se desmonte ANTES de
    // leer: si no, elementFromPoint() lo golpea a él en vez del nav/fondo real.
    setTimeout(() => {
      this.diag.set(this.readProbes());
      this.diagOpen.set(true);
    }, 80);
  }

  closeDiag(): void {
    this.diagOpen.set(false);
  }

  copyDiag(): void {
    const txt = JSON.stringify(this.diag(), null, 2);
    navigator.clipboard?.writeText(txt).then(
      () => this.copied.set(true),
      () => void 0,
    );
  }

  private readProbes(): DiagProbe {
    // safe-area insets COMPUTADOS (no el token CSS): elemento sonda + getComputedStyle
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);';
    document.body.appendChild(probe);
    const cs = getComputedStyle(probe);
    const safeAreaInset = {
      top: cs.paddingTop,
      right: cs.paddingRight,
      bottom: cs.paddingBottom,
      left: cs.paddingLeft,
    };
    probe.remove();

    const navEl = document.querySelector('.vendor-bottom-nav') as HTMLElement | null;
    const r = navEl?.getBoundingClientRect();
    const vv = (window as Window & { visualViewport?: VisualViewport }).visualViewport;
    const w = window as unknown as { __BUILD_VERSION__?: string; __BUILD_TIMESTAMP__?: string };

    // Colores computados + qué elemento hay en cada punto del fondo (decisivo:
    // dice si la "banda" es el respiro del nav, un hueco de viewport, o qué bg).
    const shellEl = document.querySelector('.vendor-shell');
    const mainEl = document.querySelector('.vendor-main');
    const navAnchor = navEl?.querySelector('a') as HTMLElement | null;
    const bg = (el: Element | null) => (el ? getComputedStyle(el).backgroundColor : 'n/a');
    const at = (x: number, y: number): string => {
      const el = document.elementFromPoint(x, y);
      if (!el) return 'null (fuera del viewport)';
      const cls = typeof el.className === 'string' ? el.className.split(' ')[0] : '';
      return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} bg=${getComputedStyle(el).backgroundColor}`;
    };
    const cx = Math.round(window.innerWidth / 2);

    return {
      build: { commit: w.__BUILD_VERSION__ || 'n/a', ts: w.__BUILD_TIMESTAMP__ || 'n/a' },
      displayMode: {
        standalone_mq: window.matchMedia('(display-mode: standalone)').matches,
        navigator_standalone: (navigator as Navigator & { standalone?: boolean }).standalone ?? null,
      },
      safeAreaInset,
      viewport: {
        innerW: window.innerWidth,
        innerH: window.innerHeight,
        screenW: screen.width,
        screenH: screen.height,
        dpr: window.devicePixelRatio,
      },
      visualViewport: vv
        ? { w: Math.round(vv.width), h: Math.round(vv.height), offsetTop: Math.round(vv.offsetTop), offsetLeft: Math.round(vv.offsetLeft) }
        : null,
      bottomNav: r
        ? {
            top: Math.round(r.top),
            bottom: Math.round(r.bottom),
            height: Math.round(r.height),
            gapToScreenBottom: Math.round(window.innerHeight - r.bottom),
          }
        : null,
      bgColors: {
        html: bg(document.documentElement),
        body: bg(document.body),
        shell: bg(shellEl),
        nav: bg(navEl),
        main: bg(mainEl),
      },
      navPaddingBottom: navAnchor ? getComputedStyle(navAnchor).paddingBottom : 'n/a',
      bottomViewportGap: window.screen.height - window.innerHeight,
      elementAt: {
        navMid: r ? at(cx, Math.round((r.top + r.bottom) / 2)) : 'n/a',
        navBottom: r ? at(cx, Math.round(r.bottom) - 2) : 'n/a',
        viewportBottom: at(cx, window.innerHeight - 2),
      },
      ua: navigator.userAgent,
    };
  }
}
