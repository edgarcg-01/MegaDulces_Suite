import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type {
  AcreedorDeGasto, BandejaDeFacturasSat, CatalogoDeLaSolicitud, CrearSolicitudGastoDto, DescartarFacturaSatDto, DetalleDeFacturaSat,
  DetalleDeLaSolicitud, DisponibilidadDeLaSolicitud, DuplicadoProbable, EstadoKeplerDeLaSolicitud, FacturaDescartada, LecturaDelComprobante, LecturaDelFormatoDePago,
  PrecargaDeLaSolicitud, SolicitudGastoCreada, SucursalesAbiertasDeLaSolicitud,
  CancelacionDeSolicitudDisponible, SolicitudKeplerCancelada, ReciboDeLaFactura, CorregirProyectoDto, ProyectoCorregido, ProyectosParaCorregir,
} from '@megadulces/contracts';

/**
 * `[PGP.122]` — La solicitud de gasto que nace en la Suite (`/finance/expenses/solicitudes`). Las formas
 * viajan con los tipos del contrato compartido: son las mismas que valida el backend.
 */
@Injectable({ providedIn: 'root' })
export class SolicitudGastoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/expenses/solicitudes`;

  disponibilidad(sucursal: string): Observable<DisponibilidadDeLaSolicitud> {
    return this.http.get<DisponibilidadDeLaSolicitud>(`${this.base}/disponibilidad`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  /** Las sucursales donde hoy se puede pedir: la pestaña sólo aparece donde hay algo que abrir. */
  abiertas(): Observable<SucursalesAbiertasDeLaSolicitud> {
    return this.http.get<SucursalesAbiertasDeLaSolicitud>(`${this.base}/abiertas`);
  }

  /** Lo que se escribe en Kepler al firmarla: Aprobación lo muestra antes del botón. */
  detalle(id: string): Observable<DetalleDeLaSolicitud> {
    return this.http.get<DetalleDeLaSolicitud>(`${this.base}/${encodeURIComponent(id)}/detalle`);
  }

  catalogo(sucursal: string): Observable<CatalogoDeLaSolicitud> {
    return this.http.get<CatalogoDeLaSolicitud>(`${this.base}/catalogo`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  acreedores(sucursal: string, q: string, limit = 20): Observable<AcreedorDeGasto[]> {
    return this.http.get<AcreedorDeGasto[]>(`${this.base}/acreedores`, { params: new HttpParams().set('sucursal', sucursal).set('q', q).set('limit', String(limit)) });
  }

  /** `registro`: `[PGP.122.19]` en un impuesto, el registro o establecimiento leído: el reparto se busca primero en ese (DS66). */
  precarga(sucursal: string, acreedor: string, registro?: string | null): Observable<PrecargaDeLaSolicitud> {
    let params = new HttpParams().set('sucursal', sucursal).set('acreedor', acreedor);
    if (registro) params = params.set('registro', registro);
    return this.http.get<PrecargaDeLaSolicitud>(`${this.base}/precarga`, { params });
  }

  duplicados(sucursal: string, acreedor: string, total: number, fecha: string): Observable<DuplicadoProbable[]> {
    return this.http.get<DuplicadoProbable[]>(`${this.base}/duplicados`, {
      params: new HttpParams().set('sucursal', sucursal).set('acreedor', acreedor).set('total', String(total)).set('fecha', fecha),
    });
  }

  leerComprobante(sucursal: string, archivo: { public_id?: string; url?: string; kind?: string }): Observable<LecturaDelComprobante> {
    return this.http.post<LecturaDelComprobante>(`${this.base}/leer-comprobante`, { sucursal, archivo });
  }

  /** `[PGP.122.20]` (DS69) ¿La factura de la bandeja es el recibo de un impuesto ya pagado? La misma regla del 400 de crear. */
  reciboDeImpuesto(sucursal: string, uuid: string): Observable<ReciboDeLaFactura> {
    return this.http.get<ReciboDeLaFactura>(`${this.base}/recibo-de-impuesto`, { params: new HttpParams().set('sucursal', sucursal).set('uuid', uuid) });
  }

  /** `[PGP.122.19]` (DS65) Lee el documento de pago de la autoridad ya subido. Sólo con `FINANCE_EXPENSES_IMPUESTOS`. */
  leerFormatoDePago(sucursal: string, archivo: { public_id?: string; url?: string; kind?: string }): Observable<LecturaDelFormatoDePago> {
    return this.http.post<LecturaDelFormatoDePago>(`${this.base}/leer-formato-de-pago`, { sucursal, archivo });
  }

  crear(dto: CrearSolicitudGastoDto): Observable<SolicitudGastoCreada> {
    return this.http.post<SolicitudGastoCreada>(this.base, dto);
  }

  /**
   * `[PGP.122.24]` Lo que ofrece «Corregir proyecto»: los proyectos de la sucursal de ESA solicitud, marcados contra su
   * fecha. Es de quien autoriza gastos: el catálogo de «Pedir un gasto» pide el alcance de quien pide.
   */
  proyectosParaCorregir(id: string): Observable<ProyectosParaCorregir> {
    return this.http.get<ProyectosParaCorregir>(`${this.base}/${encodeURIComponent(id)}/proyectos`);
  }

  /**
   * `[PGP.122.24]` Corrige el proyecto de los renglones de una solicitud que no llegó a Kepler (otro año, o uno que esa base
   * ya no tiene). Si ya está firmada, el servidor la reintenta en el acto y devuelve cómo quedó en Kepler.
   */
  corregirProyecto(id: string, dto: CorregirProyectoDto): Observable<ProyectoCorregido> {
    return this.http.post<ProyectoCorregido>(`${this.base}/${encodeURIComponent(id)}/corregir-proyecto`, dto);
  }

  reintentarKepler(id: string): Observable<EstadoKeplerDeLaSolicitud | null> {
    return this.http.post<EstadoKeplerDeLaSolicitud | null>(`${this.base}/${id}/reintentar-kepler`, {});
  }

  /** `[PGP.122]` F3 (DS40): cancela en Kepler la solicitud que escribió la Suite y cierra el vale. */
  cancelarEnKepler(id: string, motivo: string): Observable<EstadoKeplerDeLaSolicitud> {
    return this.http.post<EstadoKeplerDeLaSolicitud>(`${this.base}/${id}/cancelar-en-kepler`, { motivo });
  }

  /** `[PGP.122.6]` Las sucursales donde hoy se puede cancelar una solicitud desde la Suite (interruptor encendido). */
  cancelacionDisponible(): Observable<CancelacionDeSolicitudDisponible> {
    return this.http.get<CancelacionDeSolicitudDisponible>(`${this.base}/cancelacion`);
  }

  /** `[PGP.122.6]` «Cancela sol gasto»: la X-A-15 de esa sucursal y folio (también la capturada en Kepler). */
  cancelarSolicitudKepler(sucursal: string, folio: string, motivo: string): Observable<SolicitudKeplerCancelada> {
    return this.http.post<SolicitudKeplerCancelada>(`${this.base}/kepler/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/cancelar`, { motivo });
  }

  // ── S.13 · La bandeja de facturas del SAT por registrar ─────────────────────────────────────────
  facturasSat(sucursal: string): Observable<BandejaDeFacturasSat> {
    return this.http.get<BandejaDeFacturasSat>(`${this.base}/facturas-sat`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  facturaSat(uuid: string, sucursal: string): Observable<DetalleDeFacturaSat> {
    return this.http.get<DetalleDeFacturaSat>(`${this.base}/facturas-sat/${encodeURIComponent(uuid)}`, { params: new HttpParams().set('sucursal', sucursal) });
  }

  /** El XML tal cual (se descarga con el permiso de la bandeja de ESA sucursal, no con el de `/fiscal/cfdi`). */
  xmlDeFacturaSat(uuid: string, sucursal: string): Observable<Blob> {
    return this.http.get(`${this.base}/facturas-sat/${encodeURIComponent(uuid)}/xml`, { params: new HttpParams().set('sucursal', sucursal), responseType: 'blob' });
  }

  descartarFacturaSat(uuid: string, dto: DescartarFacturaSatDto): Observable<FacturaDescartada> {
    return this.http.post<FacturaDescartada>(`${this.base}/facturas-sat/${encodeURIComponent(uuid)}/descartar`, dto);
  }

  restaurarFacturaSat(uuid: string, sucursal: string): Observable<{ uuid: string; restaurada: true }> {
    return this.http.post<{ uuid: string; restaurada: true }>(`${this.base}/facturas-sat/${encodeURIComponent(uuid)}/restaurar`, { sucursal });
  }
}
