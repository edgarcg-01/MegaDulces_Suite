import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  CargosSinContratoResponse, CatalogoKeplerDeGasto, ConfirmarContratoCargoBody, GuardarPlantillaKeplerBody, PlantillaKeplerDelContratoResponse, ContratoCargoEscrito, ContratosCargoResponse, CrearContratoCargoBody,
  DocumentoContratoCargoBody, DocumentoContratoCargoUrl, EditarContratoCargoBody, MotivoContratoCargoBody, PaymentOriginAccount,
  ResultadoPropuestaContratos,
} from '@megadulces/contracts';

/**
 * `[PGP.214]` La pantalla de contratos de cargos del banco contra `finance/charge-contracts` (`[PGP.213]`). Ver = la clave de
 * Pagos; todo lo que escribe = `FINANCE_CHARGE_CONTRACTS_GESTIONAR`. Las cuentas para dar de alta son las de origen del
 * Calendario (activas, sin la caja).
 */
@Injectable({ providedIn: 'root' })
export class ContratosCargoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/charge-contracts`;

  listar(): Observable<ContratosCargoResponse> {
    return this.http.get<ContratosCargoResponse>(this.base);
  }

  /** El tope va por nombre: la pantalla mira `has_more` y lo dice (Cruce 1). */
  sinContrato(q: { desde: string; hasta: string; limit: number }): Observable<CargosSinContratoResponse> {
    const params = new HttpParams().set('desde', q.desde).set('hasta', q.hasta).set('limit', String(q.limit));
    return this.http.get<CargosSinContratoResponse>(`${this.base}/sin-contrato`, { params });
  }

  documento(id: string): Observable<DocumentoContratoCargoUrl> {
    return this.http.get<DocumentoContratoCargoUrl>(`${this.base}/${encodeURIComponent(id)}/documento`);
  }

  proponer(): Observable<ResultadoPropuestaContratos> {
    return this.http.post<ResultadoPropuestaContratos>(`${this.base}/proponer`, {});
  }

  crear(body: CrearContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.post<ContratoCargoEscrito>(this.base, body);
  }

  editar(id: string, body: EditarContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.patch<ContratoCargoEscrito>(`${this.base}/${encodeURIComponent(id)}`, body);
  }

  confirmar(id: string, body: ConfirmarContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.post<ContratoCargoEscrito>(`${this.base}/${encodeURIComponent(id)}/confirmar`, body);
  }

  terminar(id: string, body: MotivoContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.post<ContratoCargoEscrito>(`${this.base}/${encodeURIComponent(id)}/terminar`, body);
  }

  rechazar(id: string, body: MotivoContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.post<ContratoCargoEscrito>(`${this.base}/${encodeURIComponent(id)}/rechazar`, body);
  }

  subirDocumento(id: string, body: DocumentoContratoCargoBody): Observable<ContratoCargoEscrito> {
    return this.http.post<ContratoCargoEscrito>(`${this.base}/${encodeURIComponent(id)}/documento`, body);
  }

  /** `[PGP.216.1]` Cómo se escribe en Kepler cada concepto del contrato, según la historia, y lo ya confirmado. */
  plantillaKepler(id: string): Observable<PlantillaKeplerDelContratoResponse> {
    return this.http.get<PlantillaKeplerDelContratoResponse>(`${this.base}/${encodeURIComponent(id)}/plantilla-kepler`);
  }

  /** `[PGP.216.1]` Tesorería confirma la plantilla de UN concepto; devuelve la del contrato como quedó. */
  guardarPlantillaKepler(id: string, body: GuardarPlantillaKeplerBody): Observable<PlantillaKeplerDelContratoResponse> {
    return this.http.put<PlantillaKeplerDelContratoResponse>(`${this.base}/${encodeURIComponent(id)}/plantilla-kepler`, body);
  }

  /** `[PGP.216.1]` Los conceptos, proyectos y departamentos de gasto de Kepler de esa sucursal, para elegir. */
  catalogoKepler(sucursal: string): Observable<CatalogoKeplerDeGasto> {
    return this.http.get<CatalogoKeplerDeGasto>(`${this.base}/kepler-catalogo`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  cuentas(): Observable<PaymentOriginAccount[]> {
    return this.http.get<PaymentOriginAccount[]>(`${environment.apiUrl}/finance/payment-calendar/origin-accounts`);
  }
}
