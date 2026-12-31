import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** Cada cuánto se vuelve a intentar mientras no hay señal. */
const REINTENTO_MS = 15_000;

/** La petición no llegó al servidor, o nunca contestó: no es un «no» suyo. */
export function sinRespuesta(e: unknown): boolean {
  const x = e as { status?: number; name?: string } | null;
  return x?.status === 0 || x?.name === 'TimeoutError';
}

/**
 * `[PQ.112.23]` Si «Recibir compra» tiene señal, y desde qué hora no (DR46). Lo dice la última petición, no sólo el navegador: en la
 * bodega el equipo sigue conectado al wifi y el servidor no contesta. Mientras no hay, `intento` avanza para que quien tenga algo
 * por mandar o por leer lo vuelva a pedir.
 */
@Injectable({ providedIn: 'root' })
export class SenalDelAndenService {
  /** La hora desde la que no hay señal; `null` si la hay. */
  readonly sinDesde = signal<number | null>(null);
  readonly intento = signal(0);
  private reloj: ReturnType<typeof setInterval> | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    const seFue = (): void => this.seFue();
    // Volvió la red, no necesariamente el servidor: se pregunta antes de decir que ya hay señal.
    const volvio = (): void => this.intento.update((n) => n + 1);
    window.addEventListener('offline', seFue);
    window.addEventListener('online', volvio);
    if (navigator.onLine === false) this.seFue();
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('offline', seFue);
      window.removeEventListener('online', volvio);
      this.parar();
    });
  }

  /** El servidor contestó, aunque fuera un error. */
  contesto(): void {
    if (this.sinDesde() == null) return;
    this.sinDesde.set(null);
    this.parar();
  }

  /** Falló una petición: `true` si fue por falta de señal. */
  fallo(e: unknown): boolean {
    if (!sinRespuesta(e)) { this.contesto(); return false; }
    this.seFue();
    return true;
  }

  private seFue(): void {
    if (this.sinDesde() == null) this.sinDesde.set(Date.now());
    this.reloj ??= setInterval(() => this.intento.update((n) => n + 1), REINTENTO_MS);
  }

  private parar(): void {
    if (this.reloj) clearInterval(this.reloj);
    this.reloj = null;
  }
}
