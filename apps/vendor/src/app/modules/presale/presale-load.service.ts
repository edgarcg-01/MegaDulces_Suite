import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type {
  MeContext,
  PresaleExpenseRequest,
  PresaleDeliverRequest,
  PresaleFieldOrderDetail,
  PresaleFieldResponse,
  PresaleGuideSearchResponse,
  PresaleNotDeliveredRequest,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** Una sucursal del alcance de quien reparte: la llave de 2 dígitos y su nombre. */
export interface SucursalDeReparto { value: string; label: string }

/**
 * `[MCP.5]` Pescar pedidos de preventa desde el celular (repartidor o vendedor).
 * `[MCP.6]` Y entregarlos de conformidad.
 * API en `libs/commercial/src/lib/presale-control/load-guide.controller.ts` (`/field/presale`).
 *
 * `[MCP.40.4.7]` `sucursal` es la que eligió quien reparte para varias (el CEDIS): viaja en TODAS las llamadas
 * porque cada una contesta con la lista para llevar, y esa lista tiene que seguir siendo la de esa sucursal.
 * El servidor la cruza con su alcance: pedir una que no le toca da la lista vacía, no la de otra.
 */
@Injectable({ providedIn: 'root' })
export class PresaleLoadService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/field/presale`;

  private params(sucursal?: string | null): { params?: { warehouse_codes: string } } {
    return sucursal ? { params: { warehouse_codes: sucursal } } : {};
  }

  campo(sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.get<PresaleFieldResponse>(this.base, this.params(sucursal));
  }

  /** `[MCP.84]` Mis guías de cualquier día que coinciden con lo escrito. */
  buscarGuias(q: string): Observable<PresaleGuideSearchResponse> {
    return this.http.get<PresaleGuideSearchResponse>(`${this.base}/guides`, { params: { q } });
  }

  cargar(orderIds: string[], sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.post<PresaleFieldResponse>(`${this.base}/load`, { order_ids: orderIds }, this.params(sucursal));
  }

  quitar(orderId: string, sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.post<PresaleFieldResponse>(`${this.base}/unload`, { order_id: orderId }, this.params(sucursal));
  }

  /** `[MCP.6]` Un pedido de mi guía para entregarlo: renglones y documentos de Kepler del cliente. */
  detalle(orderId: string): Observable<PresaleFieldOrderDetail> {
    return this.http.get<PresaleFieldOrderDetail>(`${this.base}/orders/${orderId}`);
  }

  /** `[MCP.6]` Entrega de conformidad: documento de Kepler, resultado y lo cobrado. */
  entregar(req: PresaleDeliverRequest, sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.post<PresaleFieldResponse>(`${this.base}/deliver`, req, this.params(sucursal));
  }

  /** `[MCP.6]` No se pudo entregar: el pedido queda libre para otro día. */
  noEntregado(req: PresaleNotDeliveredRequest, sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.post<PresaleFieldResponse>(`${this.base}/not-delivered`, req, this.params(sucursal));
  }

  /** `[MCP.83]` Un gasto de ruta con la foto de su comprobante. Repetir el mismo `id` no lo duplica. */
  gasto(g: PresaleExpenseRequest, foto: File, sucursal?: string | null): Observable<PresaleFieldResponse> {
    const fd = new FormData();
    for (const [k, v] of Object.entries(g)) fd.append(k, String(v));
    fd.append('file', foto, foto.name);
    return this.http.post<PresaleFieldResponse>(`${this.base}/expense`, fd, this.params(sucursal));
  }

  anularGasto(id: string, sucursal?: string | null): Observable<PresaleFieldResponse> {
    return this.http.post<PresaleFieldResponse>(`${this.base}/expense/${id}/void`, {}, this.params(sucursal));
  }

  /**
   * `[MCP.40.4.7]` Las sucursales que le tocan a quien entra, de `GET /users/me/scope`: el mismo alcance con el que
   * el servidor recorta la lista. La app del vendedor no tiene el `DataScopeService` de la Suite (vive en
   * `apps/view`), así que lee aquí la misma respuesta. `[]` = no tiene ninguna.
   */
  misSucursales(): Observable<SucursalDeReparto[]> {
    return this.http
      .get<{ dimensions?: { warehouse?: { options?: SucursalDeReparto[] } } }>(`${environment.apiUrl}/users/me/scope`)
      .pipe(map((r) => r?.dimensions?.warehouse?.options ?? []));
  }

  /**
   * `[MCP.40.4.7]` La sucursal de su ficha (`GET /users/me/context`, una sola consulta y sin permiso): es la que se
   * le propone si tiene varias y no ha elegido. No es su alcance; si no está entre sus sucursales, no se usa.
   */
  miSucursalDeFicha(): Observable<string | null> {
    return this.http.get<MeContext>(`${environment.apiUrl}/users/me/context`).pipe(map((c) => c?.warehouse_code ?? null));
  }
}
