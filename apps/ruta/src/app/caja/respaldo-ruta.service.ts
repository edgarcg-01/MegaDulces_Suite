/**
 * `[RD.CAJA.4]` El respaldo de la caja de ruta: sube su libro a la central por la MISMA puerta que la caja de tienda
 * (`commercial/pos/devices`), sin tablas ni endpoints nuevos. Lo que sube va marcado de práctica: la oficina lo ve aparte.
 *
 * Sube al abrir, cada 30 segundos, al volver la señal y después de cada acto. Si la central no contesta no se pierde nada:
 * sigue en el equipo y sale en la siguiente vuelta. Vender nunca espera al respaldo.
 */
import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import type { EventoCaja, RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import type { LlavesDeAutorizacion, RespuestaAutorizacion } from '@megadulces/contracts/pos/autorizacion-caja';
import { nombreDeEquipo } from '@megadulces/contracts/pos/ruta-directa';
import { AutorizadorCaja, type LibroCaja } from '@megadulces/ui-web/caja';
import { environment } from '../../environments/environment';
import { esSinSenal } from '@megadulces/ui-web/campo';

export type CausaSinRespaldo = 'sin_red' | 'sin_sesion' | 'sin_permiso' | 'falla';
export interface EstadoRespaldo { registrada: boolean; pendientes: number; rechazados: number; causa: CausaSinRespaldo | null; ultimo: Date | null }
export interface AvisoRespaldo { tono: 'bien' | 'espera' | 'mal'; texto: string }

const CADA_MS = 30_000;
const ESPERA_MS = 20_000;

export function causaDelFallo(e: unknown, enLinea?: boolean): CausaSinRespaldo {
  if (esSinSenal(e, enLinea) || (e as { name?: string })?.name === 'TimeoutError') return 'sin_red';
  const st = (e as { status?: number })?.status;
  return st === 401 ? 'sin_sesion' : st === 403 ? 'sin_permiso' : 'falla';
}

/** Qué hacer con ese fallo, según su causa. «Revisa la señal» sólo si de verdad no hubo señal. */
export function queHacer(e: unknown): string {
  switch (causaDelFallo(e)) {
    case 'sin_red': return 'No hay señal: conéctate e intenta otra vez.';
    case 'sin_sesion': return 'Tu sesión venció: entra otra vez.';
    case 'sin_permiso': return 'Tu usuario no tiene permiso: avisa a Sistemas.';
    default: return 'El sistema no contestó bien. Intenta otra vez; si sigue, avisa a Sistemas.';
  }
}

const movs = (n: number): string => n + (n === 1 ? ' movimiento' : ' movimientos');

/** Una línea para quien vende: si lo suyo ya está a salvo, y si no, qué hacer. */
export function avisoDelRespaldo(e: EstadoRespaldo): AvisoRespaldo {
  if (e.rechazados) return { tono: 'mal', texto: movs(e.rechazados) + ' sin respaldo. Avisa a Sistemas y no borres nada de este equipo.' };
  if (!e.registrada) return { tono: 'espera', texto: 'Este equipo no está registrado: lo que vendas se guarda sólo aquí.' };
  if (!e.pendientes) return { tono: 'bien', texto: 'Todo respaldado' };
  const n = movs(e.pendientes) + ' por respaldar. ';
  switch (e.causa) {
    case 'sin_sesion': return { tono: 'mal', texto: n + 'Tu sesión venció: puedes seguir vendiendo; con señal, entra otra vez.' };
    case 'sin_permiso': return { tono: 'mal', texto: n + 'Tu usuario no puede respaldar: avisa a Sistemas.' };
    case 'sin_red': return { tono: 'espera', texto: n + 'Se suben solos al volver la señal.' };
    default: return { tono: 'espera', texto: n + 'Se suben solos.' };
  }
}

@Injectable()
export class RespaldoRutaService implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly url = environment.apiUrl + '/commercial/pos/devices';
  /** Comprueba a quien recibe el corte, con las reglas de la caja de tienda. Sin señal, con las llaves que bajó este equipo. */
  readonly autorizador = new AutorizadorCaja({
    llaves: (suc) => firstValueFrom(this.http.get<LlavesDeAutorizacion>(environment.apiUrl + '/commercial/pos/approvals/keys', { params: { warehouse_code: suc } }).pipe(timeout(8000))),
    autorizar: (p) => firstValueFrom(this.http.post<RespuestaAutorizacion>(environment.apiUrl + '/commercial/pos/approvals', p).pipe(timeout(8000))),
  }, () => crypto.randomUUID());
  private libro: LibroCaja | null = null;
  private reloj: ReturnType<typeof setInterval> | null = null;
  private causa: CausaSinRespaldo | null = null;
  private subiendo: Promise<void> | null = null;
  private otra = false;

  readonly estado = signal<EstadoRespaldo>({ registrada: false, pendientes: 0, rechazados: 0, causa: null, ultimo: null });
  readonly aviso = computed(() => avisoDelRespaldo(this.estado()));

  /** Lo que el libro usa para subir un lote. */
  readonly enviar = async (deviceId: string, events: EventoCaja[]): Promise<RespuestaLoteCaja> => {
    try {
      return await firstValueFrom(this.http.post<RespuestaLoteCaja>(this.url + '/' + encodeURIComponent(deviceId) + '/events', { events }).pipe(timeout(ESPERA_MS)));
    } catch (e) { this.causa = causaDelFallo(e); throw e; }
  };

  async conectar(libro: LibroCaja): Promise<void> {
    this.libro = libro;
    await this.leer();
    this.reloj ??= setInterval(this.vuelta, CADA_MS);
    globalThis.addEventListener?.('online', this.vuelta);
    this.vuelta();
  }

  ngOnDestroy(): void {
    if (this.reloj) clearInterval(this.reloj);
    globalThis.removeEventListener?.('online', this.vuelta);
  }

  private readonly vuelta = (): void => { void this.subir(); };

  /** Una subida a la vez. Si entró otro acto o volvió la señal mientras subía, al terminar da otra vuelta. Nunca lanza. */
  subir(): Promise<void> {
    if (this.subiendo) { this.otra = true; return this.subiendo; }
    return (this.subiendo = this.vueltas());
  }

  private async vueltas(): Promise<void> {
    do { this.otra = false; await this.unaVuelta(); } while (this.otra);
    this.subiendo = null; // en el mismo paso que la última pregunta: lo que llegue después empieza otra subida
  }

  private async unaVuelta(): Promise<void> {
    if (!this.libro) return;
    try {
      this.causa = null;
      const r = await this.libro.subirPendientes();
      this.estado.update((e) => ({ ...e, causa: r.estado === 'sin_respuesta' ? this.causa ?? 'falla' : null, ultimo: r.estado === 'subido' ? new Date() : e.ultimo }));
    } catch { this.estado.update((e) => ({ ...e, causa: 'falla' })); }
    await this.leer().catch(() => undefined);
  }

  async leer(): Promise<void> {
    if (!this.libro) return;
    const [id, c] = [await this.libro.identidad(), await this.libro.conteo()];
    this.estado.update((e) => ({ ...e, registrada: id.registrada, pendientes: (c.pendiente ?? 0) + (c.reintentar ?? 0) + (c.esperar_registro ?? 0), rechazados: c.alarma ?? 0 }));
  }

  /** Las rutas de Ruta Directa que salen de una sucursal. */
  rutas(sucursal: string): Promise<string[]> {
    return firstValueFrom(this.http.get<string[]>(environment.apiUrl + '/commercial/pos/route/trucks', { params: { warehouse_code: sucursal } }).pipe(timeout(ESPERA_MS)));
  }

  /** Alta de este equipo en su ruta. El nombre dice cuál es («Ruta 21»). La central decide si quien lo pide puede. */
  async registrar(sucursal: string, ruta: string): Promise<string> {
    if (!this.libro) throw new Error('La caja no está abierta.');
    const id = await this.libro.identidad();
    const cajas = await firstValueFrom(this.http.get<{ label: string }[]>(this.url, { params: { warehouse_code: sucursal } }).pipe(timeout(ESPERA_MS)));
    const label = nombreDeEquipo(ruta, cajas.map((c) => c.label));
    await firstValueFrom(this.http.post(this.url, { device_id: id.device_id, warehouse_code: sucursal, label }).pipe(timeout(ESPERA_MS)));
    await this.libro.registrada(sucursal, label);
    await this.leer();
    this.vuelta();
    return label;
  }
}
