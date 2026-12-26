import { ApplicationConfig, ErrorHandler, LOCALE_ID, inject, isDevMode, provideAppInitializer, provideZonelessChangeDetection } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';

// Sin esto, CurrencyPipe/DatePipe/DecimalPipe caen a en-US en silencio (DESIGN.md §10).
registerLocaleData(localeEsMx);

const isCapacitorNative = (): boolean =>
  typeof window !== 'undefined' &&
  (window.location.protocol === 'capacitor:' ||
    !!(window as any).Capacitor?.isNativePlatform?.());

import { provideRouter, withPreloading, withRouterConfig } from '@angular/router';
import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
import { routes } from './app.routes';
import { GlobalErrorHandler } from './core/errors/global-error-handler';
import { authInterceptor } from './core/http/auth.interceptor';
import { AuthService } from './core/services/auth.service';
import { UsoService } from './core/services/uso.service';
import { diagnosticsInterceptor } from './core/http/diagnostics.interceptor';
import { SelectivePreloadStrategy } from './core/strategies/selective-preload.strategy';

import { providePrimeNG } from 'primeng/config';
import { PRIMENG_ES } from './core/i18n/primeng-es';
import { OperationsPreset } from './core/theme/operations-preset';
import { ConfirmationService } from 'primeng/api';
import { enRutaPublica } from './core/auth/rutas-publicas';

export const appConfig: ApplicationConfig = {
  providers: [
    // Zoneless (Angular 22). NOTA: el stack overflow de /compras/pedido NO es de zoneless
    // (se reproduce igual bajo zone.js) — es una recursión real de render; ver diagnóstico en
    // compras-pedido-real (money() guard). Migración zoneless COMPLETA: zone.js removido de
    // polyfills (~13 kB menos + arranque más rápido); NgZone queda como NoopNgZone.
    provideZonelessChangeDetection(),
    { provide: LOCALE_ID, useValue: 'es-MX' },
    // `[ID.30]` Los permisos se resuelven ANTES de la primera navegación.
    // Hasta acá el único refresco era fire-and-forget desde el `ngOnInit` del
    // componente raíz, que corre DESPUÉS de que el router ya resolvió la ruta:
    // los guards decidían con lo que trajera el token. Mientras el mapa viaje
    // en el JWT da igual, pero es la ventana que hace imposible sacarlo.
    // Siempre resuelve y nunca cuelga el arranque (timeout duro + fallback al
    // snapshot del token) — ver `resolverAccesoInicial`.
    provideAppInitializer(() => inject(AuthService).resolverAccesoInicial()),
    // `[DS.7]` Core Web Vitals de campo. DESIGN.md §17 declara BINDING que INP < 200ms es
    // criterio de aceptación y que "se mide, no se estima"; hasta el 2026-10-03 `web-vitals`
    // estaba cableado SÓLO en el portal, o sea que la app de las tablas densas no medía nada.
    // No devuelve promesa a propósito: no debe demorar el arranque ni un milisegundo.
    provideAppInitializer(() => { inject(UsoService).medirWebVitals(); }),
    // Sin esto una excepción no capturada dejaba la pantalla en blanco: nada
    // que ver, nada que reportar, nada registrado.
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    // v22 cambió el default de paramsInheritanceStrategy a 'always'; preservamos
    // 'emptyOnly' (comportamiento Angular 18) para no heredar params de rutas padre.
    provideRouter(
      routes,
      withPreloading(SelectivePreloadStrategy),
      withRouterConfig({ paramsInheritanceStrategy: 'emptyOnly' }),
    ),
    provideHttpClient(withXhr(), 
      withInterceptors([authInterceptor, diagnosticsInterceptor])
    ),
    providePrimeNG({
      // PrimeNG 22 (PrimeUI) exige license key offline; Community tier (dev).
      // Renovación anual confirmando elegibilidad. Sin key → banner "Invalid PrimeUI License".
      license: 'eyJpZCI6ImZiNDJlODllLTU1MDktNGExYy1iNjM3LTg1MmI3MDkwMmY4ZSIsInByb2R1Y3QiOiJwcmltZXVpIiwidGllciI6ImNvbW11bml0eSIsInR5cGUiOiJkZXYiLCJpYXQiOjE3ODUzNjQxMDIsImV4cCI6MTgxNjkwMDEwMn0.7e5-4WbCFb7qYfs15Y4P471RfDf0mNqncOetfI_JwmQLHfpfYTINngD9SsYybbdvNj9kfCXHfjZQkcim1VUnBQ',
      theme: {
        preset: OperationsPreset,
        options: {
          darkModeSelector: '.theme-monochrome'
        }
      },
      // Textos de PrimeNG en español (calendarios, filtros, listas vacías). Sin esto decían «November 2026».
      translation: PRIMENG_ES,
    }),
    ConfirmationService,
    provideServiceWorker('ngsw-worker.js', {
      // [PDV.VAL] R1d: quien entra por una pantalla pública (el QR de un ticket, un enlace) no es personal: sin service
      // worker, su teléfono no se baja la Suite entera (medido el 2026-12-19: 677 archivos, 7.5 MB, en la página de factura).
      enabled: !isDevMode() && !isCapacitorNative() && !enRutaPublica(),
      registrationStrategy: 'registerWhenStable:30000'
    })
  ]
};
