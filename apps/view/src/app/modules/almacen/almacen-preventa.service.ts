import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  LoadGuideLiquidationPreview,
  LoadGuideLiquidationsResponse,
  LoadGuidesResponse,
  PresaleLiquidateRequest,
  PresaleCandidatesResponse,
  PresaleCustomerBranchKeyRequest,
  PresaleCustomerBranchKeyResponse,
  PresaleDetail,
  PresaleKeplerTicketPreview,
  PresaleKeplerTicketRequest,
  PresaleKeplerTicketResponse,
  PresaleLinkResponse,
  PresaleListResponse,
  PresaleRegisterCut,
  PresaleRegisterOpenRequest,
  PresaleRegisterOpenResponse,
  PresaleRegisterStatus,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[MCP.2]` Cliente de la Mesa de Control de Preventa (`/almacen/pedidos/preventa`).
 * Contrato en `libs/contracts/src/http/warehouse-presale.contract.ts`; API en
 * `libs/commercial/src/lib/presale-control/`.
 */
@Injectable({ providedIn: 'root' })
export class AlmacenPreventaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/warehouse/presale`;
  private readonly guias = `${environment.apiUrl}/warehouse/presale-guides`;
  private readonly caja = `${environment.apiUrl}/warehouse/presale-register`;

  /** Pedidos vivos + cerrados de los últimos `closedDays` días (el servidor usa 7 si no se manda). */
  list(closedDays?: number): Observable<PresaleListResponse> {
    let p = new HttpParams();
    if (closedDays != null) p = p.set('closed_days', String(closedDays));
    return this.http.get<PresaleListResponse>(this.base, { params: p });
  }

  detail(id: string): Observable<PresaleDetail> {
    return this.http.get<PresaleDetail>(`${this.base}/${id}`);
  }

  candidates(id: string): Observable<PresaleCandidatesResponse> {
    return this.http.get<PresaleCandidatesResponse>(`${this.base}/${id}/candidates`);
  }

  /** `[MCP.40.3.1]` ¿Se puede cobrar este pedido en Kepler ahora, y qué se escribiría? No escribe nada. */
  keplerTicketPreview(id: string, weights: NonNullable<PresaleKeplerTicketRequest['weights']> = []): Observable<PresaleKeplerTicketPreview> {
    // [MCP.40.3.1b] Con el peso real del granel, el servidor devuelve el importe ya recalculado.
    const params = weights.length ? new HttpParams().set('weights', weights.map((w) => `${w.line_id}:${w.kg}`).join(',')) : undefined;
    return this.http.get<PresaleKeplerTicketPreview>(`${this.base}/${id}/kepler-ticket`, { params });
  }

  /** `[MCP.40.3.1]` Escribe en Kepler el ticket del pedido revisado y su factura no fiscal, y lo liga. */
  /** `[MCP.74]` `paymentMethod`: con qué pagó el cliente. Ligar un ticket que Kepler ya tiene no lo manda. */
  keplerTicketCharge(
    id: string, weights: NonNullable<PresaleKeplerTicketRequest['weights']> = [], paymentMethod?: PresaleKeplerTicketRequest['payment_method'],
    /** `[MCP.89]` El registro elegido, si el cliente tiene más de uno. */
    customerCode?: string,
  ): Observable<PresaleKeplerTicketResponse> {
    const body: PresaleKeplerTicketRequest = { ...(weights.length ? { weights } : {}), ...(paymentMethod ? { payment_method: paymentMethod } : {}),
      ...(customerCode ? { customer_code: customerCode } : {}) };
    return this.http.post<PresaleKeplerTicketResponse>(`${this.base}/${id}/kepler-ticket`, body);
  }

  /** `[MCP.71]` Cómo está en Kepler la caja de la ruta. Sin sucursal, la de su alcance. No escribe nada. */
  registerStatus(branch: string | null): Observable<PresaleRegisterStatus> {
    const params = branch ? new HttpParams().set('warehouse_codes', branch) : undefined;
    return this.http.get<PresaleRegisterStatus>(this.caja, { params });
  }

  /** `[MCP.71] F2b` El corte del turno abierto, antes de hacerlo: lo esperado contra lo que contó la cajera. No escribe. */
  registerCut(branch: string | null): Observable<PresaleRegisterCut> {
    const params = branch ? new HttpParams().set('warehouse_codes', branch) : undefined;
    return this.http.get<PresaleRegisterCut>(`${this.caja}/cut`, { params });
  }

  /** `[MCP.71]` Abre en Kepler la caja de la ruta. Repetir el mismo `request_id` no abre otra. */
  registerOpen(body: PresaleRegisterOpenRequest): Observable<PresaleRegisterOpenResponse> {
    return this.http.post<PresaleRegisterOpenResponse>(`${this.caja}/open`, body);
  }

  link(id: string, folioDigital: string): Observable<PresaleLinkResponse> {
    return this.http.post<PresaleLinkResponse>(`${this.base}/${id}/link`, { folio_digital: folioDigital });
  }

  /** `[MCP.72.2]` `code`: sólo si el ticket lo cobró la Suite. */
  unlink(id: string, reason: string, code?: string): Observable<PresaleLinkResponse> {
    return this.http.post<PresaleLinkResponse>(`${this.base}/${id}/unlink`, code ? { reason, authorization_code: code } : { reason });
  }

  /** `[MCP.3.13]` Liga la clave de Kepler del cliente en otra sucursal (las claves son por sucursal). */
  linkBranchKey(req: PresaleCustomerBranchKeyRequest): Observable<PresaleCustomerBranchKeyResponse> {
    return this.http.post<PresaleCustomerBranchKeyResponse>(`${this.base}/customer-branch-key`, req);
  }

  // ── [MCP.5] Guías de carga (la caja) ─────────────────────────────────────────────────────────

  /** Guías del día (`YYYY-MM-DD`, default hoy) de las sucursales del alcance. */
  listGuides(date?: string): Observable<LoadGuidesResponse> {
    let p = new HttpParams();
    if (date) p = p.set('date', date);
    return this.http.get<LoadGuidesResponse>(this.guias, { params: p });
  }

  /**
   * Imprime (o reimprime) una guía. Llega como blob con su folio en un header: la primera vez la
   * congela el servidor; después devuelve la misma foto marcada REIMPRESIÓN.
   */
  printGuide(id: string, paper: 'ticket' | 'letter' = 'ticket'): Observable<HttpResponse<Blob>> {
    return this.http.post(`${this.guias}/${id}/print`, {}, { params: { paper }, responseType: 'blob', observe: 'response' });
  }

  /** Un pedido de una guía impresa regresó sin entregarse: queda libre para salir otro día. */
  returnOrder(guideId: string, orderId: string, reason: string, date?: string): Observable<LoadGuidesResponse> {
    let p = new HttpParams();
    if (date) p = p.set('date', date);
    return this.http.post<LoadGuidesResponse>(`${this.guias}/${guideId}/return`, { order_id: orderId, reason }, { params: p });
  }

  // ── [MCP.7] Liquidación contra la guía ───────────────────────────────────────────────────────

  /** Lo que se espera al liquidar estas guías (un regreso) y si se puede. */
  previewLiquidation(guideIds: string[]): Observable<LoadGuideLiquidationPreview> {
    return this.http.post<LoadGuideLiquidationPreview>(`${this.guias}/liquidation/preview`, { guide_ids: guideIds });
  }

  /** Liquida con el arqueo y devuelve el comprobante en PDF (folio en el header X-Liquidacion-Folio). */
  liquidate(req: PresaleLiquidateRequest): Observable<HttpResponse<Blob>> {
    return this.http.post(`${this.guias}/liquidate`, req, { params: { paper: 'ticket' }, responseType: 'blob', observe: 'response' });
  }

  /** Liquidaciones del día (`YYYY-MM-DD`, default hoy). */
  listLiquidations(date?: string): Observable<LoadGuideLiquidationsResponse> {
    let p = new HttpParams();
    if (date) p = p.set('date', date);
    return this.http.get<LoadGuideLiquidationsResponse>(`${this.guias}/liquidations`, { params: p });
  }

  /** Reimprime el comprobante de una liquidación (marcado REIMPRESIÓN). */
  reprintLiquidation(id: string, paper: 'ticket' | 'letter' = 'ticket'): Observable<HttpResponse<Blob>> {
    return this.http.post(`${this.guias}/liquidations/${id}/print`, {}, { params: { paper }, responseType: 'blob', observe: 'response' });
  }
}
