import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  BultoContenidoResponse,
  ConsolaSurtidoAlmacen,
  EmbarqueAcomodoResponse,
  EmbarqueAltaPosicionesResult,
  EmbarqueCarga,
  EmbarqueEscaneoResponse,
  EmbarquePedidosSinUnidadResponse,
  EmbarquePosicionesResponse,
  EmbarqueUnidadesResponse,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[GP.14]` `[GP.15]` `[GP.ST.6]` La carga del camión por escaneo (`/almacen/embarque`). Todo con
 * `ALMACEN_EMBARQUE_GESTIONAR`, incluida la lista de sucursales. Los cuerpos son los mismos que ejerce la prueba
 * de integración del servidor (`embarque-carga.it.spec.ts`).
 */
@Injectable({ providedIn: 'root' })
export class EmbarqueService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/almacen/embarque`;

  almacenes(): Observable<ConsolaSurtidoAlmacen[]> {
    return this.http.get<ConsolaSurtidoAlmacen[]>(`${this.base}/almacenes`);
  }

  unidades(warehouseId: string): Observable<EmbarqueUnidadesResponse> {
    return this.http.get<EmbarqueUnidadesResponse>(`${this.base}/unidades`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  definirEstibas(vehicleId: string, estibas: number): Observable<{ id: string; estibas: number }> {
    return this.http.put<{ id: string; estibas: number }>(`${this.base}/unidades/${vehicleId}/estibas`, { estibas });
  }

  abrirCarga(warehouseId: string, vehicleId: string): Observable<EmbarqueCarga> {
    return this.http.post<EmbarqueCarga>(`${this.base}/cargas`, { warehouse_id: warehouseId, vehicle_id: vehicleId });
  }

  carga(loadId: string): Observable<EmbarqueCarga> {
    return this.http.get<EmbarqueCarga>(`${this.base}/cargas/${loadId}`);
  }

  sinUnidad(loadId: string): Observable<EmbarquePedidosSinUnidadResponse> {
    return this.http.get<EmbarquePedidosSinUnidadResponse>(`${this.base}/cargas/${loadId}/sin-unidad`);
  }

  asignar(loadId: string, checkId: string): Observable<EmbarqueCarga> {
    return this.http.post<EmbarqueCarga>(`${this.base}/cargas/${loadId}/pedidos`, { check_id: checkId });
  }

  quitar(loadId: string, loadOrderId: string): Observable<EmbarqueCarga> {
    return this.http.post<EmbarqueCarga>(`${this.base}/cargas/${loadId}/pedidos/${loadOrderId}/quitar`, {});
  }

  escanear(loadId: string, codigo: string, estiba: number | null): Observable<EmbarqueEscaneoResponse> {
    return this.http.post<EmbarqueEscaneoResponse>(`${this.base}/cargas/${loadId}/escanear`, { codigo, estiba });
  }

  deshacer(loadId: string, scanId: string): Observable<EmbarqueCarga> {
    return this.http.post<EmbarqueCarga>(`${this.base}/cargas/${loadId}/escaneos/${scanId}/deshacer`, {});
  }

  terminar(loadId: string): Observable<EmbarqueCarga> {
    return this.http.post<EmbarqueCarga>(`${this.base}/cargas/${loadId}/terminar`, {});
  }

  posiciones(warehouseId: string): Observable<EmbarquePosicionesResponse> {
    return this.http.get<EmbarquePosicionesResponse>(`${this.base}/posiciones`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  altaPosiciones(warehouseId: string, desde: number, hasta: number): Observable<EmbarqueAltaPosicionesResult> {
    return this.http.post<EmbarqueAltaPosicionesResult>(`${this.base}/posiciones`, { warehouse_id: warehouseId, desde, hasta });
  }

  acomodar(warehouseId: string, posicion: string, codigo: string): Observable<EmbarqueAcomodoResponse> {
    return this.http.post<EmbarqueAcomodoResponse>(`${this.base}/posiciones/acomodar`, { warehouse_id: warehouseId, posicion, codigo });
  }

  /** `[GP.ST.11]` Qué lleva un bulto, por su etiqueta (sólo lee; lo abre también quien checa). */
  contenidoDeBulto(warehouseId: string, codigo: string): Observable<BultoContenidoResponse> {
    return this.http.get<BultoContenidoResponse>(`${environment.apiUrl}/almacen/bulto/contenido`, {
      params: new HttpParams().set('warehouse_id', warehouseId).set('codigo', codigo),
    });
  }
}
