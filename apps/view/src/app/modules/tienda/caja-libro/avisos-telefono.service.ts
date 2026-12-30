import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** `instalar`: iPhone, que sólo avisa con la Suite en su pantalla de inicio. `no`: este navegador no puede. */
export type EstadoAvisos = 'prendidos' | 'apagados' | 'bloqueados' | 'instalar' | 'no';

/**
 * `[PDV.DIS]` DL — El permiso para que este teléfono suene cuando una caja pide autorización, aunque la Suite esté cerrada.
 * Usa los avisos que la central ya manda a los vendedores de ruta (`/push`); cada app guarda su propio registro.
 */
@Injectable({ providedIn: 'root' })
export class AvisosTelefonoService {
  private readonly sw = inject(SwPush, { optional: true });
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/push`;
  readonly estado = signal<EstadoAvisos>('no');

  /** Al abrir. Si ya estaban prendidos los registra otra vez: el teléfono pudo cambiar de dueño o el navegador, de llave. */
  async revisar(): Promise<void> {
    if (/iPhone|iPad/i.test(navigator.userAgent) && !('PushManager' in window)) { this.estado.set('instalar'); return; }
    if (!this.sw?.isEnabled || typeof Notification === 'undefined') { this.estado.set('no'); return; }
    if (Notification.permission === 'denied') { this.estado.set('bloqueados'); return; }
    try {
      const s = await firstValueFrom(this.sw.subscription.pipe(timeout(5000)));
      if (s && Notification.permission === 'granted') { await this.registrar(s); this.estado.set('prendidos'); } else this.estado.set('apagados');
    } catch { this.estado.set('apagados'); }
  }

  /** Va en un toque de la persona: el navegador no pregunta de otro modo. */
  async prender(): Promise<void> {
    if (!this.sw?.isEnabled) return;
    const k = await firstValueFrom(this.http.get<{ publicKey: string; enabled: boolean }>(this.url + '/public-key').pipe(timeout(10_000)));
    if (!k.enabled || !k.publicKey) throw new Error('sin-avisos');
    try { await this.registrar(await this.sw.requestSubscription({ serverPublicKey: k.publicKey })); this.estado.set('prendidos'); }
    catch (e) { if (Notification.permission === 'denied') { this.estado.set('bloqueados'); return; } throw e; }
  }

  private async registrar(s: PushSubscription): Promise<void> {
    await firstValueFrom(this.http.post(this.url + '/subscribe', { subscription: s.toJSON() }).pipe(timeout(10_000)));
  }
}
