import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import type { FichaDeVenta, FichaRevision, FijarPeriodicidadDto, ListaRevision, PeriodicidadGuardada } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión: `/api/compras/proveedores/revision`. Leer pide `COMPRAS_CITAS_VER` o
 * `COMPRAS_CITAS_AGENDAR` (agendar la revisión ES agendar una cita); fijar la periodicidad, `COMPRAS_CALENDARIO_CICLO`.
 */
@Injectable({ providedIn: 'root' })
export class RevisionProveedoresService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/compras/proveedores/revision`;

  lista(): Observable<ListaRevision> {
    return this.http.get<ListaRevision>(this.base);
  }

  ficha(codigo: string): Observable<FichaRevision> {
    return this.http.get<FichaRevision>(`${this.base}/${encodeURIComponent(codigo)}`);
  }

  /** [PQ.3.30] El lado venta de la ficha, aparte (tarda 1–4 s): misma llave que la ficha. */
  venta(codigo: string): Observable<FichaDeVenta> {
    return this.http.get<FichaDeVenta>(`${this.base}/${encodeURIComponent(codigo)}/venta`);
  }

  fijar(codigo: string, dto: FijarPeriodicidadDto): Observable<PeriodicidadGuardada> {
    return this.http.put<PeriodicidadGuardada>(`${this.base}/${encodeURIComponent(codigo)}/periodicidad`, dto);
  }
}
