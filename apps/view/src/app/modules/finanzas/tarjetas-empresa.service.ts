import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { AsignarTarjetaBody, BajaDeTarjetaBody, GuardarTarjetaDto, PersonaParaTarjetaDto, TarjetasDeEmpresaDto } from '@megadulces/contracts';

import { environment } from '../../../environments/environment';

/** `[CB.118]` Qué tarjeta es cada una, de qué sucursal y quién la trae (`finance/bank/tarjetas`). */
@Injectable({ providedIn: 'root' })
export class TarjetasEmpresaApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/bank/tarjetas`;

  leer(): Observable<TarjetasDeEmpresaDto> { return this.http.get<TarjetasDeEmpresaDto>(this.base); }

  /** Quién trabaja hoy aquí según la nómina. Pide la llave de confirmar: a quien sólo mira no se le piden. */
  personas(): Observable<PersonaParaTarjetaDto[]> { return this.http.get<PersonaParaTarjetaDto[]>(`${this.base}/personas`); }

  asignar(body: AsignarTarjetaBody): Observable<GuardarTarjetaDto> { return this.http.post<GuardarTarjetaDto>(`${this.base}/asignar`, body); }

  darDeBaja(body: BajaDeTarjetaBody): Observable<GuardarTarjetaDto> { return this.http.post<GuardarTarjetaDto>(`${this.base}/baja`, body); }
}
