import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { PresaleTicketReprint, PresaleTicketsResponse } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';
import type { TicketVenta } from '../comercial/ticket-venta';

/** `[MCP.94]` Los tickets de los pedidos de preventa de la sucursal, para reimprimirlos. Sólo lee. */
@Injectable({ providedIn: 'root' })
export class PresaleTicketsService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/warehouse/presale-tickets`;

  /** Los cobrados un día (`YYYY-MM-DD`); sin día, hoy. */
  delDia(date: string | null): Observable<PresaleTicketsResponse> {
    return this.http.get<PresaleTicketsResponse>(this.base, date ? { params: { date } } : {});
  }

  /** Por folio, pedido o cliente, de cualquier día. */
  buscar(q: string): Observable<PresaleTicketsResponse> {
    return this.http.get<PresaleTicketsResponse>(this.base, { params: { q } });
  }

  ticket(folio: string): Observable<PresaleTicketReprint<TicketVenta>> {
    return this.http.get<PresaleTicketReprint<TicketVenta>>(`${this.base}/${encodeURIComponent(folio)}`);
  }
}
