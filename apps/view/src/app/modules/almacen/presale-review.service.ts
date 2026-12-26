import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  PresaleReviewDetail,
  PresaleReviewFinishRequest,
  PresaleReviewFinishResponse,
  PresaleReviewInboxResponse,
  PresaleReviewSearchResponse,
  PresaleReviewTicketLookup,
  PresaleSubstituteResponse, PresaleReviewAddCandidatesResponse,
  PresaleOtherUnitsResponse,
  PresaleStagingPlacesResponse,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[MCP.10]` Revisión en caja de los pedidos de preventa surtidos. */
@Injectable({ providedIn: 'root' })
export class PresaleReviewService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/warehouse/presale-review`;

  /** `[MCP.24]` Sin `date`, la bandeja viva; con `date` (`YYYY-MM-DD`), lo surtido ese día, revisado o no. */
  inbox(date?: string): Observable<PresaleReviewInboxResponse> {
    return this.http.get<PresaleReviewInboxResponse>(this.base, date ? { params: { date } } : {});
  }

  detail(orderId: string): Observable<PresaleReviewDetail> {
    return this.http.get<PresaleReviewDetail>(`${this.base}/${orderId}`);
  }

  /** `[MCP.10.3]` ¿En qué pedido por revisar de mi sucursal está este producto? Código, SKU o nombre. */
  search(q: string): Observable<PresaleReviewSearchResponse> {
    return this.http.get<PresaleReviewSearchResponse>(`${this.base}/search`, { params: { q } });
  }

  /** `[MCP.57]` El ticket de Kepler de un pedido por su folio (QR), de cualquier día. */
  ticketOf(folio: string): Observable<PresaleReviewTicketLookup> {
    return this.http.get<PresaleReviewTicketLookup>(`${this.base}/ticket/${encodeURIComponent(folio)}`);
  }

  /** `[MCP.46]` Qué poner en lugar de un faltante (el mismo buscador del surtidor): nombre, SKU o código. */
  substitutes(orderId: string, lineId: string, q = ''): Observable<PresaleSubstituteResponse> {
    return this.http.get<PresaleSubstituteResponse>(`${this.base}/${orderId}/lines/${lineId}/substitutes`, q.trim() ? { params: { q: q.trim() } } : {});
  }

  /** `[MCP.77]` Qué se puede agregar al pedido desde la caja, aunque no falte nada: nombre, SKU o código. */
  addCandidates(orderId: string, q: string): Observable<PresaleReviewAddCandidatesResponse> {
    return this.http.get<PresaleReviewAddCandidatesResponse>(`${this.base}/${orderId}/add-candidates`, { params: { q: q.trim() } });
  }

  /** `[MCP.50]` Las presentaciones más chicas del mismo producto, para contar en otra unidad lo que no llegó completo. */
  otherUnits(orderId: string, lineId: string): Observable<PresaleOtherUnitsResponse> {
    return this.http.get<PresaleOtherUnitsResponse>(`${this.base}/${orderId}/lines/${lineId}/other-units`);
  }

  /** `[MCP.54]` Los lugares de espera de mi sucursal por nivel, con cuántos pedidos revisados esperan en cada uno. */
  places(): Observable<PresaleStagingPlacesResponse> {
    return this.http.get<PresaleStagingPlacesResponse>(`${this.base}/places`);
  }

  /** `[MCP.54]` Dar de alta lugares de un nivel (los siguientes códigos libres E01–E99). Pide `ALMACEN_UBICACIONES_GESTIONAR`. */
  addPlaces(nivel: 1 | 2 | 3, cuantas: number): Observable<PresaleStagingPlacesResponse> {
    return this.http.post<PresaleStagingPlacesResponse>(`${this.base}/places`, { nivel, cuantas });
  }

  finish(orderId: string, body: PresaleReviewFinishRequest): Observable<PresaleReviewFinishResponse> {
    return this.http.post<PresaleReviewFinishResponse>(`${this.base}/${orderId}/finish`, body);
  }
}
