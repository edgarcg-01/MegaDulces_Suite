import { Injectable, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { io, type Socket } from 'socket.io-client';
import type { EtiquetasParaLaPc } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';

/**
 * `[PQ.112.13]` E2b (DR16) — el canal entre los equipos de quien recibe: el teléfono escanea y la PC del andén imprime.
 *
 * Namespace `/recepcion` (path `/reports/socket.io`). La PC se conecta como `impresora` y le llegan, por `etiquetas$`,
 * las etiquetas de cada producto que su persona guarde en cualquier equipo. El teléfono se conecta para saber cuántas
 * PC suyas están abiertas (`pcs`), y así avisar antes de escanear si no hay ninguna.
 */
@Injectable({ providedIn: 'root' })
export class RecepcionEtiquetasSocketService {
  private readonly auth = inject(AuthService);
  private socket: Socket | null = null;
  private usuarios = 0;

  /** `null` = todavía no se sabe (sin conexión); un número = cuántas PC de esta persona imprimen. */
  readonly pcs = signal<number | null>(null);
  readonly etiquetas$ = new Subject<EtiquetasParaLaPc>();

  conectar(impresora: boolean): void {
    this.usuarios += 1;
    if (this.socket) {
      if (impresora) this.socket.emit('impresora');
      return;
    }
    const token = this.auth.token();
    if (!token) return;
    const s = io(`${this.baseUrl()}/recepcion`, {
      path: '/reports/socket.io',
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 1500,
    });
    // Al reconectar, la PC se vuelve a anunciar: el servidor no recuerda equipos.
    s.on('connect', () => { if (impresora) s.emit('impresora'); });
    s.on('disconnect', () => this.pcs.set(null));
    s.on('pcs', (e: { pcs: number }) => this.pcs.set(Number(e?.pcs) || 0));
    s.on('etiquetas', (e: EtiquetasParaLaPc) => this.etiquetas$.next(e));
    this.socket = s;
  }

  /** Cada pantalla que conecta, desconecta: el canal se cierra cuando ya nadie lo usa. */
  desconectar(): void {
    this.usuarios = Math.max(0, this.usuarios - 1);
    if (this.usuarios || !this.socket) return;
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.socket = null;
    this.pcs.set(null);
  }

  private baseUrl(): string {
    const apiUrl = environment.apiUrl;
    if (apiUrl.startsWith('http')) return apiUrl.replace(/\/api$/, '');
    return `${window.location.protocol}//${window.location.host}`;
  }
}
