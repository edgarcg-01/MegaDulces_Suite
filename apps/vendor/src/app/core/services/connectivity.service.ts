import { Injectable, computed, signal } from '@angular/core';

/**
 * Estado de conexión reactivo para la UI (signals). Fuente única que consumen
 * las pantallas para decidir si operan online o en modo offline. El disparo del
 * sync al reconectar lo maneja OfflineSyncService por su cuenta — esto es solo
 * el flag que el front lee.
 */
@Injectable({ providedIn: 'root' })
export class ConnectivityService {
  private readonly _online = signal<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  readonly online = this._online.asReadonly();
  readonly offline = computed(() => !this._online());

  /**
   * `[VTK.32]` Cuándo terminó el último ciclo de la cola sin señal (epoch ms; 0 = ninguno). Lo marca
   * `OfflineSyncService`; las pantallas lo leen para ponerse al corriente sin inyectar ese servicio.
   */
  private readonly _ultimaSubida = signal<number>(0);
  readonly ultimaSubida = this._ultimaSubida.asReadonly();
  marcarSubida(): void {
    this._ultimaSubida.set(Date.now());
  }

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this._online.set(true));
      window.addEventListener('offline', () => this._online.set(false));
    }
  }

  /** Snapshot puntual (para lógica fuera de un contexto reactivo). */
  isOnline(): boolean {
    return typeof navigator !== 'undefined' ? navigator.onLine : this._online();
  }
}
