import { Injectable, inject } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { environment } from '../../../environments/environment';
import { VENDOR_CLIENT_BUILD } from '../client-build';
import { AuthService } from '../services/auth.service';
import {
  ENV_VENDOR,
  crearCola,
  devolver,
  encolar,
  nombreDeFallaHttp,
  rutaApi,
  tomarLotes,
  type EventoVendor,
} from './telemetria';

/** Cada cuánto se juntan los eventos en un solo envío. */
const ESPERA_ENVIO_MS = 10_000;

/**
 * `[VTK.29]` Envía a `POST /telemetry/portal` (público, `env = 'vendor'`) lo que le falla al vendedor.
 * La regla vive en `telemetria.ts`; aquí sólo el envío.
 *
 * - Sale por `HttpBackend`, SIN el interceptor: no lleva token y su propia falla no puede disparar
 *   el manejo del 401 (un reporte de «sesión vencida» que vuelve a vencer sería un bucle).
 * - Sólo `Content-Type`: el preflight de CORS del APK no admite encabezados propios
 *   (docs/MODULOS/vendedor-apk.md, «CORS»).
 * - Nunca lanza: la telemetría jamás debe romper una pantalla.
 */
@Injectable({ providedIn: 'root' })
export class TelemetriaService {
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly auth = inject(AuthService);
  private readonly cola = crearCola();
  private readonly sesion = idDeSesion();
  private readonly plataforma = Capacitor.isNativePlatform() ? 'apk' : 'pwa';
  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private enviando = false;

  constructor() {
    // Lo que no salió por falta de señal se manda cuando vuelve, sin reintentar a ciegas cada 10 s.
    if (typeof window !== 'undefined') window.addEventListener('online', () => this.enviarYa());
  }

  /** Una petición al API falló. Lo que no es falla (400/404/409) se ignora. */
  fallaHttp(f: { url: string; metodo: string; status: number; ms: number; esLogin: boolean; sinSenal?: boolean }): void {
    // [VTK.31] Sin red el teléfono recibe un 504 SIN cuerpo (medido en el emulador el 2026-11-23): no es el
    // servidor. Con la regla de la app (`esSinSenal`) se reporta como sin respuesta, no como falla del servidor.
    const nombre = f.sinSenal && f.status !== 401 ? 'sin_respuesta' : nombreDeFallaHttp(f.status);
    if (!nombre) return;
    // En el login, un 401 es «contraseña equivocada», no una sesión que venció.
    if (f.esLogin && f.status === 401) return;
    const props: Record<string, unknown> = {
      ruta: rutaApi(f.url),
      metodo: f.metodo,
      status: f.status,
      en_linea: typeof navigator !== 'undefined' ? navigator.onLine : null,
    };
    if (nombre === 'sesion_vencida') Object.assign(props, this.edadDeSesion());
    this.reportar('error', f.esLogin ? `login_${nombre}` : nombre, props, f.ms);
    if (nombre === 'sesion_vencida') this.enviarYa();
  }

  /** Un evento de pantalla (p. ej. `catalogo_no_bajo`). */
  reportar(kind: 'error' | 'event', name: string, props: Record<string, unknown> = {}, value?: number): void {
    try {
      const u = this.auth.user() as (Record<string, unknown> & { sub?: string }) | null;
      const ev: EventoVendor = {
        kind,
        name,
        value: typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : undefined,
        props: { ...props, plataforma: this.plataforma },
        // La pantalla SIN ids (`vendor/order/:id`): no viaja a qué cliente se atendía.
        url: typeof location !== 'undefined' ? rutaApi(location.pathname) : undefined,
        ts: Date.now(),
        env: ENV_VENDOR,
        release: VENDOR_CLIENT_BUILD,
        session_id: this.sesion,
        tenant_id: typeof u?.['tenant_id'] === 'string' ? (u['tenant_id'] as string) : null,
        user_id: typeof u?.sub === 'string' ? u.sub : null,
      };
      if (encolar(this.cola, ev, Date.now()) === 'encolado') this.programar();
    } catch {
      /* la telemetría nunca rompe al que la llama */
    }
  }

  /** Envía lo pendiente ahora (antes de que el 401 borre la sesión con la que se atribuye). */
  enviarYa(): void {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = null;
    void this.enviar();
  }

  private programar(): void {
    if (this.temporizador) return;
    this.temporizador = setTimeout(() => {
      this.temporizador = null;
      void this.enviar();
    }, ESPERA_ENVIO_MS);
  }

  private async enviar(): Promise<void> {
    if (this.enviando) return;
    this.enviando = true;
    try {
      for (const lote of tomarLotes(this.cola)) {
        const events = lote.events.map(({ tenant_id: _t, user_id: _u, ...ev }) => ev);
        try {
          await new Promise<void>((ok, mal) =>
            this.http
              .post(`${environment.apiUrl}/telemetry/portal`, {
                events,
                ...(lote.tenant_id ? { tenant_id: lote.tenant_id } : {}),
                ...(lote.user_id ? { user_id: lote.user_id } : {}),
              })
              .subscribe({ next: () => ok(), error: mal }),
          );
        } catch {
          devolver(this.cola, lote.events); // sin señal: se intenta en el próximo envío
        }
      }
    } finally {
      this.enviando = false;
    }
  }

  /** Cuánto duraba la sesión y hace cuánto venció: con esto se mide el `JWT_EXPIRES_IN` real. */
  private edadDeSesion(): Record<string, unknown> {
    const u = this.auth.user();
    if (!u?.exp || !u?.iat) return {};
    return {
      horas_de_sesion: Math.round(((u.exp - u.iat) / 3600) * 10) / 10,
      vencio_hace_min: Math.round((Date.now() / 1000 - u.exp) / 60),
    };
  }
}

function idDeSesion(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    /* WebView viejo */
  }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
