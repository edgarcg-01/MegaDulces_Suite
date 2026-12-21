/**
 * `[PDV.R1]` Arma el libro de la caja en el navegador: Dexie como almacén, la API como central, Web Locks como candado
 * y la huella con respaldo. La pantalla sólo llama `anotar`, `registrar` y lee `resumen`.
 *
 * Sube sola: al iniciar, cada 30 s, al volver la red (`online`) y después de cada acto. Una subida que no tiene
 * respuesta no es un error de la caja: lo anotado sigue en el equipo y sale en la siguiente vuelta.
 */
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { EventoCaja, RespuestaLoteCaja } from '@megadulces/contracts/pos/protocolo-caja';
import { environment } from '../../../../environments/environment';
import { uuidV4 } from '../../../core/utils/uuid';
import { AlmacenDexie } from './almacen-dexie';
import { siguienteNombreDeCaja } from './aviso-libro';
import { sha256Hex } from './huella';
import { LibroCaja, type Acto, type DestinoEvento, type IdentidadCaja, type ResultadoSubida } from './libro-caja';
import type { TurnoDelLibro } from './turno-del-libro';

export interface ResumenLibro {
  identidad: IdentidadCaja | null;
  conteo: Partial<Record<DestinoEvento, number>>;
  ultimaSubida: ResultadoSubida | null;
  /** Hora del equipo de la última vez que la central contestó. */
  ultimaRespuestaAt: Date | null;
  subiendo: boolean;
  /** Por qué no contestó la central la última vez: no es lo mismo no tener red que no tener la llave. */
  sinRespuesta: CausaSinRespuesta | null;
}

export type CausaSinRespuesta = 'sin_red' | 'sin_permiso' | 'sin_sesion' | 'falla';

/**
 * ⚠️ Sin red, la petición casi nunca llega con estado 0: el service worker de la Suite la contesta él mismo con
 * 504. Medido en prod el 2026-12-12 con Playwright: sin red, la caja decía «se reintenta solo» en vez de «Sin
 * conexión». Un 504 del servidor también es «no contestó», y para la cajera significa lo mismo.
 */
export function causaSinRespuesta(e: unknown, enLinea: boolean = globalThis.navigator?.onLine ?? true): CausaSinRespuesta {
  const st = e instanceof HttpErrorResponse ? e.status : (e as { status?: number })?.status;
  if (!enLinea || st === 0 || st === undefined || st === 504) return 'sin_red';
  if (st === 401) return 'sin_sesion';
  if (st === 403) return 'sin_permiso';
  return 'falla';
}

const CADA_MS = 30_000;

/**
 * Exclusión mutua entre pestañas. Web Locks sólo existe en un contexto seguro: en `http://` (el nodo de la LAN) cae a
 * un candado de esta pestaña, y la otra capa —el almacén rechaza un consecutivo repetido— frena el doble entre dos.
 */
export function candadoDelNavegador(locks: LockManager | undefined = globalThis.navigator?.locks) {
  let cola: Promise<unknown> = Promise.resolve();
  return <T>(nombre: string, fn: () => Promise<T>): Promise<T> => {
    if (locks?.request) return locks.request(nombre, { mode: 'exclusive' }, fn) as Promise<T>;
    const corre = cola.then(fn, fn);
    cola = corre.catch(() => undefined);
    return corre;
  };
}

/** ¿Falló porque otra pestaña ya escribió ese consecutivo? Entonces se vuelve a armar con el último nuevo. */
export function esConsecutivoTomado(e: unknown): boolean {
  const n = (e as { name?: string; inner?: { name?: string } })?.name;
  return n === 'ConstraintError' || (e as { inner?: { name?: string } })?.inner?.name === 'ConstraintError';
}

@Injectable({ providedIn: 'root' })
export class LibroCajaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/pos/devices`;
  private readonly libro = new LibroCaja(new AlmacenDexie(), {
    sha256: sha256Hex,
    uuid: uuidV4,
    ahora: () => new Date(),
    candado: candadoDelNavegador(),
    subir: async (deviceId: string, events: EventoCaja[]) => {
      try {
        return await firstValueFrom(this.http.post<RespuestaLoteCaja>(`${this.base}/${encodeURIComponent(deviceId)}/events`, { events }));
      } catch (e) {
        this.causa = causaSinRespuesta(e);
        throw e;
      }
    },
  });
  private causa: CausaSinRespuesta | null = null;

  readonly resumen = signal<ResumenLibro>({ identidad: null, conteo: {}, ultimaSubida: null, ultimaRespuestaAt: null, subiendo: false, sinRespuesta: null });
  private iniciado = false;

  /** Una vez por pestaña. Pide que el navegador no borre la base por espacio, y arranca la subida periódica. */
  async iniciar(destroy: DestroyRef): Promise<void> {
    if (this.iniciado) return;
    this.iniciado = true;
    try { await globalThis.navigator?.storage?.persist?.(); } catch { /* sin permiso: la base sigue, sólo sin la garantía */ }
    await this.refrescar();
    const t = setInterval(() => void this.subir(), CADA_MS);
    const alVolver = () => void this.subir();
    globalThis.addEventListener?.('online', alVolver);
    destroy.onDestroy(() => { clearInterval(t); globalThis.removeEventListener?.('online', alVolver); this.iniciado = false; });
    void this.subir();
  }

  /** Escribe el acto en el equipo y regresa el evento sellado. La pantalla confirma DESPUÉS de esto, nunca antes. */
  async anotar(acto: Acto): Promise<EventoCaja> {
    let ultimoError: unknown;
    for (let intento = 0; intento < 3; intento++) {
      try {
        const ev = await this.libro.anotar(acto);
        await this.refrescar();
        void this.subir();
        return ev;
      } catch (e) {
        if (!esConsecutivoTomado(e)) throw e;
        ultimoError = e;
      }
    }
    throw ultimoError;
  }

  /** `[PDV.AUT]` AUT.2 — El turno abierto de esta caja según su libro; null si no hay. */
  turnoAbierto(): Promise<TurnoDelLibro | null> {
    return this.libro.turnoAbierto();
  }

  /** El número del siguiente folio de ticket de esta caja, según su libro: al recargar no vuelve a `P-000001`. */
  siguienteFolio(): Promise<number> {
    return this.libro.siguienteFolio();
  }

  /** `[PDV.SEG]` D9 — Los actos del turno de esta caja, para la lista de tickets que se pueden devolver o reimprimir. */
  eventosDelTurno(): Promise<EventoCaja[]> {
    return this.libro.eventosDelTurno();
  }

  /** Registra esta caja en una sucursal (encargada). Si ya estaba en esa sucursal, no pasa nada. */
  async registrar(warehouseCode: string, label: string): Promise<IdentidadCaja> {
    const id = await this.libro.identidad();
    await firstValueFrom(this.http.post<{ nuevo: boolean }>(this.base, { device_id: id.device_id, warehouse_code: warehouseCode, label }));
    const r = await this.libro.registrada(warehouseCode, label);
    await this.refrescar();
    void this.subir();
    return r;
  }

  /** Registra esta caja en la sucursal con el nombre que sigue («Caja 3»): lo que el sistema ya sabe no se pregunta. */
  async registrarEn(warehouseCode: string): Promise<IdentidadCaja> {
    const cajas = await firstValueFrom(this.http.get<{ label: string }[]>(this.base, { params: { warehouse_code: warehouseCode } }));
    return this.registrar(warehouseCode, siguienteNombreDeCaja(cajas.map((c) => c.label)));
  }

  async subir(): Promise<ResultadoSubida | null> {
    if (this.resumen().subiendo) return null;
    this.resumen.update((r) => ({ ...r, subiendo: true }));
    try {
      this.causa = null;
      const res = await this.libro.subirPendientes();
      const contesto = res.estado === 'subido';
      const sinRespuesta = res.estado === 'sin_respuesta' ? this.causa ?? 'falla' : null;
      this.resumen.update((r) => ({ ...r, ultimaSubida: res, ultimaRespuestaAt: contesto ? new Date() : r.ultimaRespuestaAt, sinRespuesta }));
      return res;
    } finally {
      this.resumen.update((r) => ({ ...r, subiendo: false }));
      await this.refrescar();
    }
  }

  private async refrescar(): Promise<void> {
    const [identidad, conteo] = await Promise.all([this.libro.identidad(), this.libro.conteo()]);
    this.resumen.update((r) => ({ ...r, identidad, conteo }));
  }
}
