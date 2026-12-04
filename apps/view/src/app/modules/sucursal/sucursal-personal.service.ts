import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  HrPreregistroBody, HrPreregistroNuevaBody, HrPreregistroResponse, HrPreregistroResultadoDto,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[AU.46]` Personal de la sucursal (`[RH.23]`): quienes checan en el checador de MI sucursal sin registro, y el alta a
 * mano de quien todavía no checa. El alcance a la sucursal lo pone el servidor con la sucursal de la cuenta.
 */
@Injectable({ providedIn: 'root' })
export class SucursalPersonalService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/hr/attendance/enrollments`;

  pendientes(): Observable<HrPreregistroResponse> {
    return this.http.get<HrPreregistroResponse>(`${this.base}/preregistro`);
  }

  completar(enrollmentId: string, body: HrPreregistroBody): Observable<HrPreregistroResultadoDto> {
    return this.http.post<HrPreregistroResultadoDto>(`${this.base}/preregistro/${encodeURIComponent(enrollmentId)}`, body);
  }

  nueva(body: HrPreregistroNuevaBody): Observable<HrPreregistroResultadoDto> {
    return this.http.post<HrPreregistroResultadoDto>(`${this.base}/preregistro-nueva`, body);
  }
}
