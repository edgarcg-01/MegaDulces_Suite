import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  ClienteDeKepler, ColaDeDeposito, DepositosIdentificadosDto, DepositosPorIdentificarDto, DepositosPorImporteDto, DeshacerIdentificacionDto, IdentificarDepositosDto,
  PasarDepositosDto, ResultadoDeDeshacerDto, ResultadoDeIdentificarDto,
} from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/** `[CSU.51]` R1 — Depósitos por identificar (`finance/bank/deposit-identification`). Las formas son el contrato compartido con el servidor. */
@Injectable({ providedIn: 'root' })
export class DepositosPorIdentificarApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/deposit-identification`;

  /** Los que nadie ha identificado, de una lista. Sin fechas, el último mes. */
  porIdentificar(f: { cola?: ColaDeDeposito; desde?: string | null; hasta?: string | null }): Observable<DepositosPorIdentificarDto> {
    return this.http.get<DepositosPorIdentificarDto>(this.base, { params: { ...(f.cola ? { queue: f.cola } : {}), ...this.fechas(f) } });
  }

  /** Los ya identificados de sus listas. Sin fechas, la última semana. */
  identificados(f: { desde?: string | null; hasta?: string | null }): Observable<DepositosIdentificadosDto> {
    return this.http.get<DepositosIdentificadosDto>(`${this.base}/identified`, { params: this.fechas(f) });
  }

  /** Los que están en otra lista, por su importe exacto. */
  porImporte(importe: number): Observable<DepositosPorImporteDto> {
    return this.http.get<DepositosPorImporteDto>(`${this.base}/search`, { params: { amount: importe.toFixed(2) } });
  }

  clientes(q: string): Observable<ClienteDeKepler[]> {
    return this.http.get<ClienteDeKepler[]>(`${this.base}/customers`, { params: { q } });
  }

  identificar(dto: IdentificarDepositosDto): Observable<ResultadoDeIdentificarDto> {
    return this.http.post<ResultadoDeIdentificarDto>(`${this.base}/identify`, dto);
  }

  pasar(dto: PasarDepositosDto): Observable<ResultadoDeIdentificarDto> {
    return this.http.post<ResultadoDeIdentificarDto>(`${this.base}/pass`, dto);
  }

  deshacer(dto: DeshacerIdentificacionDto): Observable<ResultadoDeDeshacerDto> {
    return this.http.post<ResultadoDeDeshacerDto>(`${this.base}/undo`, dto);
  }

  private fechas(f: { desde?: string | null; hasta?: string | null }): Record<string, string> {
    return { ...(f.desde ? { date_from: f.desde } : {}), ...(f.hasta ? { date_to: f.hasta } : {}) };
  }
}
