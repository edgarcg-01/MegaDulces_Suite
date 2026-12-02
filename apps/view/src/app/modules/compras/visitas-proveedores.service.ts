import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ContactoVisita, CrearOfertaVisitaDto, HorarioVisitas, HuecosVisita, ListaVisitas, OfertaVisita, RangoVisitas, ReunionGuardada, TipoReunion,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp: `/api/compras/proveedores/visitas`. Con las llaves de
 * Citas: leer pide `COMPRAS_CITAS_VER` o `COMPRAS_CITAS_AGENDAR`; guardar el horario, ofrecer, elegir y cancelar, sólo
 * agendar.
 */
@Injectable({ providedIn: 'root' })
export class VisitasProveedoresService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/proveedores/visitas`;

  lista(): Observable<ListaVisitas> {
    return this.http.get<ListaVisitas>(this.base);
  }

  horario(userId?: string | null): Observable<HorarioVisitas> {
    return this.http.get<HorarioVisitas>(`${this.base}/horario`, { params: userId ? { user_id: userId } : {} });
  }

  guardarHorario(rangos: RangoVisitas[]): Observable<HorarioVisitas> {
    return this.http.post<HorarioVisitas>(`${this.base}/horario`, { rangos });
  }

  huecos(host: string | null, kind: TipoReunion): Observable<HuecosVisita> {
    return this.http.get<HuecosVisita>(`${this.base}/huecos`, { params: { kind, ...(host ? { host } : {}) } });
  }

  contacto(codigo: string): Observable<ContactoVisita> {
    return this.http.get<ContactoVisita>(`${this.base}/ejecutivo/${encodeURIComponent(codigo)}`);
  }

  ofrecer(dto: CrearOfertaVisitaDto): Observable<OfertaVisita> {
    return this.http.post<OfertaVisita>(this.base, dto);
  }

  elegir(id: string, slotId: string): Observable<ReunionGuardada & { oferta: OfertaVisita }> {
    return this.http.post<ReunionGuardada & { oferta: OfertaVisita }>(`${this.base}/${encodeURIComponent(id)}/elegir`, { slot_id: slotId });
  }

  cancelar(id: string, note: string): Observable<OfertaVisita> {
    return this.http.post<OfertaVisita>(`${this.base}/${encodeURIComponent(id)}/cancelar`, { note });
  }
}
