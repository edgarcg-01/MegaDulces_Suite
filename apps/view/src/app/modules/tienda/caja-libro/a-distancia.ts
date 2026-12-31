/**
 * `[PDV.DIS]` DL — La caja pide la autorización a quien no está en la tienda y espera su respuesta.
 *
 * Una solicitud viva a la vez. Mientras espera, el QR y el PIN siguen sirviendo: vale lo primero que llegue. La central
 * manda: aquí sólo se pregunta cada dos segundos en qué va, y si no contesta se sigue preguntando hasta que venza.
 */
import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import type { ActoADistancia, DetalleSolicitud, PedirADistancia, RespuestaPedir, SolicitudEnCaja } from '@megadulces/contracts/pos/autorizacion-a-distancia';
import { environment } from '../../../../environments/environment';
import { uuidV4 } from '../../../core/utils/uuid';
import type { LineaCaja } from '../caja-motor';
import { importeRenglon, pesos } from '../caja-motor';
import type { Sello } from './autorizacion-caja';

export const PREGUNTA_CADA_MS = 2000;

/** Lo que la ventana de la caja está esperando que alguien autorice. */
export interface PorAutorizar { acto: ActoADistancia; detalle: DetalleSolicitud }

export interface EsperaViva {
  id: string; acto: ActoADistancia;
  /** Lo que se pidió, exacto: si la ventana ya pide otra cosa, la solicitud se anula. */
  clave: string;
  a_quien: string[]; vence_ms: number;
  /** La última pregunta no tuvo respuesta. */
  sin_red: boolean;
}
export type FinDeEspera =
  | { fin: 'autorizada'; sello: Sello }
  | { fin: 'rechazada'; quien: string }
  | { fin: 'vencida' }
  | { fin: 'anulada' };

export const claveDe = (p: PorAutorizar): string => JSON.stringify([p.acto, p.detalle]);

/** Un renglón como lo lee quien autoriza: cuánto, qué y su importe con impuestos. */
export const renglonEnTexto = (l: LineaCaja): string =>
  (l.granel ? l.cantidad.toFixed(3) + ' kg' : l.cantidad + ' ' + l.unidad) + ' ' + l.nombre + ' · ' + pesos(importeRenglon(l));

/** «Ivette Cruz y Ramón Rodríguez». */
export function enPalabras(nombres: string[]): string {
  return nombres.length < 2 ? (nombres[0] ?? '') : nombres.slice(0, -1).join(', ') + ' y ' + nombres[nombres.length - 1];
}

export const selloADistancia = (id: string, q: { username: string; nombre: string | null }): Sello =>
  ({ autorizacion: 'a_distancia', authorized_by: q.username, quien: 'autorizó a distancia ' + (q.nombre ?? q.username), extra: { autorizacion_id: id } });

/** Se provee en la pantalla de la caja: al salir de ella, la solicitud viva se anula. */
@Injectable()
export class EsperaADistancia implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.apiUrl}/commercial/pos/remote-approvals`;
  private readonly ahora = signal(Date.now());
  private reloj?: ReturnType<typeof setInterval>;
  private pregunta?: ReturnType<typeof setTimeout>;

  readonly viva = signal<EsperaViva | null>(null);
  readonly pidiendo = signal(false);
  /** «4:32». */
  readonly falta = computed(() => {
    const v = this.viva();
    if (!v) return '';
    const s = Math.max(0, Math.ceil((v.vence_ms - this.ahora()) / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  });

  ngOnDestroy(): void { this.anular(); }

  /** `null` si quedó pedida; si no, por qué. `alTerminar` se llama una vez, y nunca después de {@link anular}. */
  async pedir(p: PorAutorizar, en: { suc: string; deviceId: string | null }, alTerminar: (f: FinDeEspera) => void): Promise<string | null> {
    if (this.viva() || this.pidiendo()) return null;
    const id = uuidV4(), cuerpo: PedirADistancia = { id, warehouse_code: en.suc, device_id: en.deviceId, acto: p.acto, detalle: p.detalle };
    this.pidiendo.set(true);
    try {
      const r = await firstValueFrom(this.http.post<RespuestaPedir>(this.url, cuerpo).pipe(timeout(8000)));
      if (!r.ok) return r.mensaje;
      this.viva.set({ id, acto: p.acto, clave: claveDe(p), a_quien: r.a_quien, vence_ms: Date.now() + r.vence_en_s * 1000, sin_red: false });
      this.ahora.set(Date.now());
      this.reloj = setInterval(() => this.ahora.set(Date.now()), 1000);
      this.programar(id, alTerminar);
      return null;
    } catch (e) {
      // Pudo haber llegado aunque la respuesta no: se anula para que nadie conteste algo que la caja no espera.
      void this.mandarAnular(id);
      return e instanceof HttpErrorResponse && e.status >= 400 && e.status < 500
        ? 'La Suite no aceptó la solicitud. Vuelve a entrar con tu usuario, o usa el QR o el PIN.'
        : 'Sin conexión con la Suite: no se pudo pedir. Usa el QR o el PIN de quien autoriza.';
    } finally { this.pidiendo.set(false); }
  }

  private programar(id: string, alTerminar: (f: FinDeEspera) => void): void {
    this.pregunta = setTimeout(() => void this.preguntar(id, alTerminar), PREGUNTA_CADA_MS);
  }

  private async preguntar(id: string, alTerminar: (f: FinDeEspera) => void): Promise<void> {
    let s: SolicitudEnCaja | null = null;
    try { s = await firstValueFrom(this.http.get<SolicitudEnCaja>(this.url + '/' + id, { headers: { 'ngsw-bypass': 'true' } }).pipe(timeout(5000))); } catch { /* se vuelve a preguntar */ }
    const v = this.viva();
    if (v?.id !== id) return; // la anularon mientras preguntaba
    if (s && s.estado !== 'pendiente') {
      this.cerrar();
      alTerminar(s.estado === 'autorizada' && s.contesto ? { fin: 'autorizada', sello: selloADistancia(id, s.contesto) }
        : s.estado === 'rechazada' ? { fin: 'rechazada', quien: s.contesto?.nombre ?? s.contesto?.username ?? 'quien autoriza' }
          : { fin: s.estado === 'vencida' ? 'vencida' : 'anulada' });
      return;
    }
    // Sin respuesta de la central, vence por el reloj de la caja: la espera nunca se queda sin salida.
    if (!s && Date.now() > v.vence_ms) { this.cerrar(); alTerminar({ fin: 'vencida' }); return; }
    this.viva.set(s ? { ...v, a_quien: s.a_quien, vence_ms: Date.now() + s.vence_en_s * 1000, sin_red: false } : { ...v, sin_red: true });
    this.programar(id, alTerminar);
  }

  /** La caja ya no la espera. No espera a la central: si no llega, la solicitud vence sola. */
  anular(): boolean {
    const v = this.viva();
    if (!v) return false;
    this.cerrar();
    void this.mandarAnular(v.id);
    return true;
  }

  private cerrar(): void { clearTimeout(this.pregunta); clearInterval(this.reloj); this.viva.set(null); }
  private async mandarAnular(id: string): Promise<void> {
    try { await firstValueFrom(this.http.post(this.url + '/' + id + '/cancel', {}).pipe(timeout(8000))); } catch { /* vence sola a los 5 minutos */ }
  }
}
