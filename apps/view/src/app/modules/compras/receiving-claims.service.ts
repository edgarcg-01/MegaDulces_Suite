import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  CerrarReclamoRequest, DecidirReclamoRequest, DecisionDeReclamo, EsperanAComprasResponse, EstadoDeReclamo, ReclamoDeRecepcion, ReclamosSinDecidirResponse, TipoDeReclamo,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * WMS-REC.8 (ADR-053) — cliente de la bandeja de **reclamos de recepción**.
 *
 * Vive en `modules/compras` porque el que la abre todos los días es el comprador, pero
 * pega contra `commercial/receiving/*` (el dominio es la recepción, no el reabasto), así
 * que va aparte de `ComprasService` en vez de forzarle otra base URL.
 */

export type ClaimKind = TipoDeReclamo;
export type ClaimStatus = EstadoDeReclamo;
export type ClaimResponsibleKind = 'supplier' | 'branch';

export type ReceivingClaim = ReclamoDeRecepcion;

export interface ReceivingClaimKpis {
  open_count: number;
  /** Los que nadie ha decidido. */
  undecided: number;
  /** Con impuestos; sin lo que llegó de más. */
  open_amount: number;
  /** Los que sólo traen importe sin impuestos (vales de la Suite). */
  open_amount_net: number;
  open_without_amount: number;
  /** Días que lleva el más viejo de los que nadie ha decidido. */
  oldest_undecided_days: number;
  suppliers_open: number;
  transfer_open: number;
  transfer_without_owner: number;
  needs_qty: number;
}

export interface ReceivingClaimsPage {
  data: ReceivingClaim[];
  total: number;
  page: number;
  pageSize: number;
  /** Los códigos de las sucursales con algún reclamo, para el filtro. */
  warehouses: string[];
  kpis: ReceivingClaimKpis;
}

export interface TransferOriginMapped {
  code: string;
  warehouse_id: string;
  warehouse_code: string | null;
  warehouse_name: string | null;
  note: string | null;
  updated_at: string;
}
export interface TransferOriginPending {
  code: string;
  doc_label: string | null;
  claims: number;
}

export interface ClaimsQuery {
  status?: string;                        // 'abiertos' | 'cerrados' | open | claimed | accepted | discarded | written_off
  responsible_kind?: ClaimResponsibleKind;
  kind?: ClaimKind;
  supplier_id?: string;
  warehouse_id?: string;
  warehouse_code?: string;
  date_from?: string;
  date_to?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

@Injectable({ providedIn: 'root' })
export class ReceivingClaimsService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/receiving/claims`;

  list(q: ClaimsQuery = {}): Observable<ReceivingClaimsPage> {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
    const qs = p.toString();
    return this.http.get<ReceivingClaimsPage>(`${this.base}${qs ? '?' + qs : ''}`);
  }

  detail(id: string): Observable<ReceivingClaim> {
    return this.http.get<ReceivingClaim>(`${this.base}/${id}`);
  }

  /** Qué se hace con lo que no cuadró. */
  decide(id: string, body: DecidirReclamoRequest): Observable<ReceivingClaim> {
    return this.http.post<ReceivingClaim>(`${this.base}/${id}/decide`, body);
  }

  /** Cantidad de un dañado / producto incorrecto (el andén no la tiene). */
  setQty(id: string, qty: number): Observable<ReceivingClaim> {
    return this.http.post<ReceivingClaim>(`${this.base}/${id}/qty`, { qty_claimed: qty });
  }

  resolve(id: string, body: CerrarReclamoRequest): Observable<ReceivingClaim> {
    return this.http.post<ReceivingClaim>(`${this.base}/${id}/resolve`, body);
  }

  /** Cuántos esperan que Compras decida: lo que dice la campana. */
  undecided(): Observable<ReclamosSinDecidirResponse> {
    return this.http.get<ReclamosSinDecidirResponse>(`${this.base}/undecided`);
  }

  /** `[PQ.112.23]` Lo que la recepción le dejó a Compras además de los reclamos: órdenes que no avanzan y avisos. */
  waiting(): Observable<EsperanAComprasResponse> {
    return this.http.get<EsperanAComprasResponse>(`${this.base}/waiting`);
  }

  /** Un aviso ya atendido sale de la lista. Una orden detenida no: sale cuando se resuelve. */
  attended(id: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/waiting/${encodeURIComponent(id)}/attended`, {});
  }

  transferOrigins(): Observable<{ mapped: TransferOriginMapped[]; pending: TransferOriginPending[] }> {
    return this.http.get<{ mapped: TransferOriginMapped[]; pending: TransferOriginPending[] }>(`${this.base}/transfer-origins`);
  }

  /** Captura del dueño de un traspaso: decisión humana, el ERP no la puede deducir. */
  setTransferOrigin(code: string, warehouseId: string, note?: string): Observable<{ code: string; warehouse_id: string; claims_reassigned: number }> {
    return this.http.post<{ code: string; warehouse_id: string; claims_reassigned: number }>(
      `${this.base}/transfer-origins`, { code, warehouse_id: warehouseId, note });
  }
}
