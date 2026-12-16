import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type { HrCostoNominaDto, HrPersonasCostoDto } from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** La celda que se pide al servidor: la misma llave que arma el tablero (mes, sucursal, área, sin asignar). */
export interface ConsultaPersonasCosto {
  mes: string;
  sucursal: string | null;
  area: string | null;
  sinAsignar: boolean;
}

/**
 * `[NE.3.4]` R2 — El costo de nómina (`hr/nomina/costo`). Sólo lee, todo detrás de
 * `HR_NOMINA_COSTO_VER`.
 *
 * ⚠️ El tablero tarda de 2 a 5 s (la vista de movimientos no tiene índice por periodo): la pantalla
 * lo pide UNA vez, sin rango, y filtra el periodo en el navegador.
 */
@Injectable({ providedIn: 'root' })
export class CostoNominaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/nomina/costo`;

  /** Todos los meses desde 2026 si no se dice el rango (`AAAA-MM`). */
  tablero(desde?: string, hasta?: string): Observable<HrCostoNominaDto> {
    let params = new HttpParams();
    if (desde) params = params.set('desde', desde);
    if (hasta) params = params.set('hasta', hasta);
    return this.http.get<HrCostoNominaDto>(this.base, { params });
  }

  /** Las personas de UNA celda, con sus semanas y sus recibos. Su total es el de la celda. */
  personas(q: ConsultaPersonasCosto): Observable<HrPersonasCostoDto> {
    let params = new HttpParams().set('mes', q.mes);
    if (q.sucursal !== null) params = params.set('sucursal', q.sucursal);
    if (q.area !== null) params = params.set('area', q.area);
    if (q.sinAsignar) params = params.set('sinAsignar', '1');
    return this.http.get<HrPersonasCostoDto>(`${this.base}/personas`, { params });
  }
}
