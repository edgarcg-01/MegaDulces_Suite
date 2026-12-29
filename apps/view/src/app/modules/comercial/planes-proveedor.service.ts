import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import type {
  AjusteAgregado,
  BandejaDePlanes,
  BorradorGuardado,
  CambioDeEstadoDelPlan,
  CatalogosDelPlan,
  DetalleDelPlan,
  EvidenciaDelPlan,
  EvidenciaPlanTipo,
  PlanAbierto,
  RenglonCancelado,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/**
 * `[PAM.1.7]` R1.3 · C3 — El plan anual del proveedor (`commercial/supplier-plans`, C2a). Los tipos son los del contrato
 * (`libs/contracts/src/http/supplier-plans.contract.ts`): el dinero viaja en centavos enteros como texto, antes de IVA,
 * y sólo a quien gestiona Acuerdos; quien sólo ve recibe conteos y porcentajes. Lo decide el servidor, no la pantalla.
 *
 * Las reglas no se repiten aquí: el servidor contesta 400 (dato mal mandado, con `indice` si es un renglón) o 409 (algo
 * cambió en la base: «recarga») con la frase que ve la persona, y la pantalla la muestra con `motivoHttp`.
 */
@Injectable({ providedIn: 'root' })
export class PlanesProveedorService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/supplier-plans`;

  /** Los planes del año, la tira y los acuerdos del plan sin renglón. */
  listar(anio: number): Observable<BandejaDePlanes> {
    return this.http.get<BandejaDePlanes>(this.base, { params: { year: String(anio) } });
  }

  /** Las listas para capturar un renglón (sólo quien gestiona Acuerdos). */
  catalogos(): Observable<CatalogosDelPlan> {
    return this.http.get<CatalogosDelPlan>(`${this.base}/catalogs`);
  }

  obtener(id: string): Observable<DetalleDelPlan> {
    return this.http.get<DetalleDelPlan>(`${this.base}/${encodeURIComponent(id)}`);
  }

  /** Abre el plan de un proveedor para un año; si ya había uno vigente, devuelve ése (`created: false`). */
  abrir(supplierId: string, anio: number): Observable<PlanAbierto> {
    return this.http.post<PlanAbierto>(this.base, { supplier_id: supplierId, plan_year: anio });
  }

  /** El borrador entero: lo que no viene se quita. 409 si otra persona guardó antes (la versión no coincide). */
  guardarRenglones(id: string, version: number, lines: Array<Record<string, string | null>>): Observable<BorradorGuardado> {
    return this.http.put<BorradorGuardado>(`${this.base}/${encodeURIComponent(id)}/lines`, { version, lines });
  }

  /** UN archivo por envío (multipart: `file` + `kind`). La aceptación del proveedor o la evidencia de un ajuste. */
  subirEvidencia(id: string, file: File, kind: EvidenciaPlanTipo, extra: { note?: string | null; line_id?: string | null } = {}): Observable<EvidenciaDelPlan> {
    const fd = new FormData();
    fd.append('file', file, file.name);
    fd.append('kind', kind);
    if (extra.note) fd.append('note', extra.note);
    if (extra.line_id) fd.append('line_id', extra.line_id);
    return this.http.post<EvidenciaDelPlan>(`${this.base}/${encodeURIComponent(id)}/files`, fd);
  }

  /** URL firmada (10 min) para abrir una evidencia. */
  urlEvidencia(fileId: string): Observable<{ url: string; expira_en_s: number }> {
    return this.http.get<{ url: string; expira_en_s: number }>(`${this.base}/files/${encodeURIComponent(fileId)}/url`);
  }

  // ── La jefatura (D48) ─────────────────────────────────────────────────────────────────────────

  comprometer(id: string): Observable<CambioDeEstadoDelPlan> {
    return this.http.post<CambioDeEstadoDelPlan>(`${this.base}/${encodeURIComponent(id)}/commit`, {});
  }

  /** Agregar un renglón a un plan comprometido, con motivo y llave de idempotencia (D47). */
  agregarEnAjuste(id: string, renglon: Record<string, string | null>, motivo: string, llave: string): Observable<AjusteAgregado> {
    return this.http.post<AjusteAgregado>(`${this.base}/${encodeURIComponent(id)}/adjustments`, {
      renglon,
      adjust_reason: motivo,
      idempotency_key: llave,
    });
  }

  cancelarRenglon(id: string, lineId: string, motivo: string): Observable<RenglonCancelado> {
    return this.http.post<RenglonCancelado>(`${this.base}/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}/cancel`, { reason: motivo });
  }

  cerrar(id: string): Observable<CambioDeEstadoDelPlan> {
    return this.http.post<CambioDeEstadoDelPlan>(`${this.base}/${encodeURIComponent(id)}/close`, {});
  }

  cancelar(id: string, motivo: string): Observable<CambioDeEstadoDelPlan> {
    return this.http.post<CambioDeEstadoDelPlan>(`${this.base}/${encodeURIComponent(id)}/cancel`, { reason: motivo });
  }
}
