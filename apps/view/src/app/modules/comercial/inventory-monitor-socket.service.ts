import { Injectable, signal, inject } from '@angular/core';
import { Subject } from 'rxjs';
import { io, Socket } from 'socket.io-client';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

export interface InventoryMonitorEvent {
  type: 'count' | 'session' | 'phase' | 'interruption';
  folio_id: string;
  at: string;
  [k: string]: any;
}

/**
 * `[ICR.SEG.16]` Lo que llega del seguimiento: qué producto cambió de mano y quién lo tiene.
 * Deliberadamente pobre — sin cantidades y sin Kepler, porque quien recuenta trabaja a ciegas.
 */
export interface FollowUpLiveEvent {
  type: 'followup';
  count_id: string;
  task_id: string;
  state: 'tomada' | 'hecha' | 'libre';
  by_name: string | null;
  at: string;
}

/**
 * Cliente WS del namespace /inventory: monitoreo en vivo de un folio para el
 * supervisor. Conecta on-demand, sigue un folio con `watch(folioId)` y emite
 * cada evento (conteo, jornada, fase, interrupción) por `event$`.
 *
 * Path `/reports/socket.io` (mismo io server del backend que /alerts).
 */
@Injectable({ providedIn: 'root' })
export class InventoryMonitorSocketService {
  private socket: Socket | null = null;
  private readonly auth = inject(AuthService);

  readonly connected = signal(false);
  readonly event$ = new Subject<InventoryMonitorEvent>();
  readonly lastEvent = signal<InventoryMonitorEvent | null>(null);
  /** `[ICR.SEG.16]` Los avisos del seguimiento, aparte de los del conteo: ver `watchFollowUp`. */
  readonly followUp$ = new Subject<FollowUpLiveEvent>();

  connect(folioId: string): void {
    const token = this.auth.token();
    if (!token) return;
    if (this.socket?.connected) {
      this.socket.emit('watch', { folio_id: folioId });
      return;
    }

    this.socket = io(`${this.baseUrl()}/inventory`, {
      path: '/reports/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1500,
    });

    this.socket.on('connect', () => {
      this.connected.set(true);
      this.socket?.emit('watch', { folio_id: folioId });
    });
    this.socket.on('disconnect', () => this.connected.set(false));
    this.socket.on('inventory_event', (e: InventoryMonitorEvent) => {
      this.lastEvent.set(e);
      this.event$.next(e);
    });
  }

  /**
   * `[ICR.SEG.16]` **Oír el seguimiento de un folio** (R2, 2026-12-28): qué producto quedó apartado o contado y
   * por quién, para que dos personas de la misma sucursal no caminen al mismo lugar.
   *
   * ⛔ **Es otro cuarto que `connect()`, y eso es el punto.** En el del folio viajan los eventos del conteo, que
   * dicen qué y cuánto se contó; quien recuenta trabaja **a ciegas**, así que oír eso rompería la pantalla entera.
   * Acá sólo llega la tarea, en qué quedó y un nombre.
   */
  watchFollowUp(countId: string): void {
    const token = this.auth.token();
    if (!token) return;
    if (this.socket?.connected) {
      this.socket.emit('watch_followup', { count_id: countId });
      return;
    }
    this.socket = io(`${this.baseUrl()}/inventory`, {
      path: '/reports/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1500,
    });
    this.socket.on('connect', () => {
      this.connected.set(true);
      // Al reconectar se vuelve a pedir: sin esto, una caída de red deja la pantalla sorda sin avisar.
      this.socket?.emit('watch_followup', { count_id: countId });
    });
    this.socket.on('disconnect', () => this.connected.set(false));
    this.socket.on('followup_event', (e: FollowUpLiveEvent) => this.followUp$.next(e));
  }

  disconnect(): void {
    if (!this.socket) return;
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
    this.connected.set(false);
  }

  private baseUrl(): string {
    const apiUrl = environment.apiUrl;
    if (apiUrl.startsWith('http')) return apiUrl.replace(/\/api$/, '');
    return `${window.location.protocol}//${window.location.host}`;
  }
}
