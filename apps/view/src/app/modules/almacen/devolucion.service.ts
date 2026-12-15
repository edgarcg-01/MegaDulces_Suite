import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ConsolaSurtidoAlmacen,
  Devolucion,
  DevolucionCerrarResponse,
  DevolucionPorRegresarResponse,
  DevolucionResolverDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[GP.16]` «Por regresar»: la devolución de un pedido cancelado en Kepler a medio camino
 * (`/almacen/devoluciones`). Todo con `ALMACEN_EMBARQUE_GESTIONAR`, igual que Embarque, de donde se reusa la
 * lista de sucursales. Los cuerpos son los mismos que ejerce `devolucion.it.spec.ts` del servidor.
 * Nada de esto escribe en Kepler.
 */
@Injectable({ providedIn: 'root' })
export class DevolucionService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/almacen/devoluciones`;

  almacenes(): Observable<ConsolaSurtidoAlmacen[]> {
    return this.http.get<ConsolaSurtidoAlmacen[]>(`${environment.apiUrl}/almacen/embarque/almacenes`);
  }

  porRegresar(warehouseId: string): Observable<DevolucionPorRegresarResponse> {
    return this.http.get<DevolucionPorRegresarResponse>(`${this.base}/por-regresar`, {
      params: new HttpParams().set('warehouse_id', warehouseId),
    });
  }

  /** Abre la devolución; si ya existe, regresa la misma (idempotente). */
  abrir(warehouseId: string, orderId: string): Observable<Devolucion> {
    return this.http.post<Devolucion>(this.base, { warehouse_id: warehouseId, order_id: orderId });
  }

  detalle(id: string): Observable<Devolucion> {
    return this.http.get<Devolucion>(`${this.base}/${id}`);
  }

  resolver(id: string, lineId: string, body: DevolucionResolverDto): Observable<Devolucion> {
    return this.http.post<Devolucion>(`${this.base}/${id}/renglones/${lineId}`, body);
  }

  deshacer(id: string, lineId: string): Observable<Devolucion> {
    return this.http.post<Devolucion>(`${this.base}/${id}/renglones/${lineId}/deshacer`, {});
  }

  todoRegresado(id: string): Observable<Devolucion> {
    return this.http.post<Devolucion>(`${this.base}/${id}/todo-regresado`, {});
  }

  etiquetasRetiradas(id: string): Observable<Devolucion> {
    return this.http.post<Devolucion>(`${this.base}/${id}/etiquetas`, {});
  }

  cerrar(id: string): Observable<DevolucionCerrarResponse> {
    return this.http.post<DevolucionCerrarResponse>(`${this.base}/${id}/cerrar`, {});
  }
}
