import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  CobroAllocationDto, CobrosClientesDto, CobrosDeClienteDto, CobrosEscritosPorSuiteDto, CobrosSinTimbreDto, PagosPendientesDto, RegistroCobroClienteDto,
} from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/**
 * `[CAU.1.4]` Los cobros de clientes que el banco prueba (`finance/bank/cobros-clientes`). Lee la bandeja y, desde CAU.1.3, registra el cobro; antes era la semana en
 * sombra de CAU.1.5. La forma es el contrato de `@megadulces/contracts`: la misma que arma el servidor.
 */
@Injectable({ providedIn: 'root' })
export class CobrosClientesApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/cobros-clientes`;

  /** Los depósitos del rango (fecha del banco, 62 días a lo más) con su propuesta y lo que tecleó la persona. */
  leer(desde: string, hasta: string): Observable<CobrosClientesDto> {
    return this.http.get<CobrosClientesDto>(this.base, { params: { date_from: desde, date_to: hasta } });
  }

  /**
   * `[CAU.1.3]` Registra en Kepler el cobro de un depósito listo (timbra ante el SAT). Repetirlo no duplica: el servidor
   * revisa su bitácora y lo que Kepler ya tiene antes de dar de alta. `ensayo` sólo prepara, sin escribir.
   */
  registrar(renglon: string, ensayo = false, allocation: CobroAllocationDto | null = null): Observable<RegistroCobroClienteDto> {
    // `[CAU.4.5]` Con `allocation`, el reparto entre facturas que escogió la persona: el servidor lo vuelve a revisar todo.
    return this.http.post<RegistroCobroClienteDto>(`${this.base}/${encodeURIComponent(renglon)}/registrar`, allocation ? { ensayo, allocation } : { ensayo });
  }

  /** `[CAU.1.6]` Los cobros que la Suite registró y Kepler no timbró en 48 h (para la campana). */
  sinTimbre(): Observable<CobrosSinTimbreDto> {
    return this.http.get<CobrosSinTimbreDto>(`${this.base}/sin-timbre`);
  }

  /** `[CAU.1.7]` Los depósitos de UN cliente de los últimos 30 días, para el detalle del cliente en Crédito. */
  delCliente(sucursal: string, cliente: string): Observable<CobrosDeClienteDto> {
    return this.http.get<CobrosDeClienteDto>(`${this.base}/cliente/${encodeURIComponent(sucursal)}/${encodeURIComponent(cliente.trim())}`);
  }

  /** `[CAU.1.7]` Los clientes con pagos del banco por registrar (30 días), para la lista de Crédito. Tarda lo que la bandeja. */
  pendientes(): Observable<PagosPendientesDto> {
    return this.http.get<PagosPendientesDto>(`${this.base}/pendientes`);
  }

  /** `[CAU.1.8]` Lo que la Suite registró (o intentó) en Kepler en los últimos `dias`, sola o con clic, y el tope de hoy. */
  escritas(dias = 30): Observable<CobrosEscritosPorSuiteDto> {
    return this.http.get<CobrosEscritosPorSuiteDto>(`${this.base}/escritas`, { params: { dias } });
  }
}
