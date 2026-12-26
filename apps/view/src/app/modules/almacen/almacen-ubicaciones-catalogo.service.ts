import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  AcomodoPlanoBody,
  PartirCaraBody,
  PlanoResponse,
  UnirCarasBody,
  ActividadResponse,
  BulkAssignmentsBody,
  BulkAssignmentsPreview,
  BulkAssignmentsResult,
  CreateAssignmentBody,
  ProductAssignment,
  ClaveDeKepler,
  ProductLocationDetail,
  ProductLocationFilter,
  ProductLocationOrder,
  ProductLocationsList,
  UpdateAssignmentBody,
  BulkLocationsBody,
  BulkLocationsPreview,
  BulkLocationsResult,
  CreateWarehouseLocationBody,
  LocationCaptureBatch,
  UndoLocationBatchResult,
  WarehouseLocationRow,
  WarehouseLocationsResponse,
  AcomodoCarasBody,
  CaraBody,
  PiezaBody,
  FixtureFace,
  CroquisResponse,
  CrearPiezaBody,
  DerivarPiezasResult,
  RetirarPiezaResult,
  AltaDePiezaResult,
  SimularAltaResult,
  LocationZone,
  WarehouseFixture,
  LabelPrintsResponse,
  RegisterLabelPrintsBody,
  RegisterLabelPrintsResult,
  SetInventoryClassBody,
  SetInventoryClassResult,
  SetLocationEstadoBody,
  SetLocationEstadoResult,
  MapReviewDeactivateResult,
  MapReviewFinishBody,
  MapReviewRack,
  MapReviewResponse,
  MapReviewVerdictBody,
} from '@megadulces/contracts';
import { environment } from '../../../environments/environment';

/** `[UB.1]`/`[UB.2]` Cliente del catálogo de ubicaciones (`/almacen/ubicaciones`, Fase UB). */
@Injectable({ providedIn: 'root' })
export class AlmacenUbicacionesCatalogoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/warehouse/locations`;

  list(warehouseId?: string | null): Observable<WarehouseLocationsResponse> {
    let p = new HttpParams();
    if (warehouseId) p = p.set('warehouse_id', warehouseId);
    return this.http.get<WarehouseLocationsResponse>(this.base, { params: p });
  }

  create(body: CreateWarehouseLocationBody): Observable<WarehouseLocationRow> {
    return this.http.post<WarehouseLocationRow>(this.base, body);
  }

  // ── [UB.2] captura masiva ──
  preview(body: BulkLocationsBody): Observable<BulkLocationsPreview> {
    return this.http.post<BulkLocationsPreview>(`${this.base}/bulk/preview`, body);
  }

  apply(body: BulkLocationsBody): Observable<BulkLocationsResult> {
    return this.http.post<BulkLocationsResult>(`${this.base}/bulk`, body);
  }

  batches(warehouseId: string): Observable<LocationCaptureBatch[]> {
    return this.http.get<LocationCaptureBatch[]>(`${this.base}/batches`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  undo(batchId: string): Observable<UndoLocationBatchResult> {
    return this.http.post<UndoLocationBatchResult>(`${this.base}/batches/${batchId}/undo`, {});
  }

  // ── [UB.PL] el croquis de la sucursal ──

  /** Las piezas de un almacén y zona, y cuántas ubicaciones todavía no cuelgan de ninguna. */
  croquis(warehouseId: string, zona: LocationZone): Observable<CroquisResponse> {
    return this.http.get<CroquisResponse>(`${this.base}/fixtures`, {
      params: new HttpParams().set('warehouse_id', warehouseId).set('zona', zona),
    });
  }

  /**
   * `[UB.CR.4.4]` Cuánto se trabaja cada mueble de la zona, en 90 días. Se pide **aparte** del
   * croquis: el dibujo no espera a la venta.
   */
  actividad(warehouseId: string, zona: LocationZone): Observable<ActividadResponse> {
    return this.http.get<ActividadResponse>(`${this.base}/fixtures/actividad`, {
      params: new HttpParams().set('warehouse_id', warehouseId).set('zona', zona),
    });
  }

  /** `[UB.PL.2]` Deriva las piezas del catálogo que ya existe. No crea ni borra ubicaciones. */
  derivarPiezas(warehouseId: string): Observable<DerivarPiezasResult> {
    return this.http.post<DerivarPiezasResult>(`${this.base}/fixtures/derivar`, { warehouse_id: warehouseId });
  }

  /**
   * `[UB.PL.20]` Agrega un mueble y crea los códigos que le falten. Con la misma llave (`id`) dos veces,
   * el servidor devuelve el mismo mueble y no crea nada.
   */
  crearPieza(body: CrearPiezaBody): Observable<AltaDePiezaResult> {
    return this.http.post<AltaDePiezaResult>(`${this.base}/fixtures`, body);
  }

  /** `[UB.PL.20]` Cuántos códigos crearía ese mueble y cuántos ya existen. No escribe nada. */
  simularPieza(body: CrearPiezaBody): Observable<SimularAltaResult> {
    return this.http.post<SimularAltaResult>(`${this.base}/fixtures/simular`, body);
  }

  /**
   * `[UB.PL.11]` Suelta una **cara** en una celda de la planta: un arrastre, una petición. Lo que
   * se mueve lo calcula `acomodarCara` del contrato. No toca ninguna ubicación ni ningún código.
   */
  acomodarCroquis(body: AcomodoCarasBody): Observable<{ movidas: number; caras: FixtureFace[] }> {
    return this.http.put<{ movidas: number; caras: FixtureFace[] }>(`${this.base}/fixtures/acomodo`, body);
  }

  // ── `[UB.PL.26]` El plano libre en cuadros: mover, girar, partir y unir ──

  /** Suelta una o varias caras en el plano, todo o nada. Mover o girar el mueble entero viaja aquí. */
  acomodarPlano(body: AcomodoPlanoBody): Observable<PlanoResponse> {
    return this.http.put<PlanoResponse>(`${this.base}/fixtures/plano/acomodo`, body);
  }

  /** Parte una cara en un rack: de ahí en adelante es una cara nueva del mismo mueble. */
  partirCara(id: string, body: PartirCaraBody): Observable<PlanoResponse> {
    return this.http.post<PlanoResponse>(`${this.base}/fixtures/caras/${id}/partir`, body);
  }

  /** Une dos tramos del mismo mueble en una cara; la otra se retira. */
  unirCaras(body: UnirCarasBody): Observable<PlanoResponse> {
    return this.http.post<PlanoResponse>(`${this.base}/fixtures/caras/unir`, body);
  }

  // ── `[UB.PL.12]` Configurar el mueble y sus caras desde la pantalla ──

  /** Agrega una cara a un mueble (hasta 4), diciendo qué racks lleva. */
  agregarCara(body: CaraBody): Observable<FixtureFace[]> {
    return this.http.post<FixtureFace[]>(`${this.base}/fixtures/caras`, body);
  }

  /** Cambia qué racks lleva una cara, o cómo se llama. */
  cambiarCara(id: string, body: CaraBody): Observable<FixtureFace[]> {
    return this.http.patch<FixtureFace[]>(`${this.base}/fixtures/caras/${id}`, body);
  }

  /** Quita una cara del mueble. Se retira, no se borra. */
  quitarCara(id: string): Observable<FixtureFace[]> {
    return this.http.delete<FixtureFace[]>(`${this.base}/fixtures/caras/${id}`);
  }

  /** Renombra un mueble o le cambia el tipo, los racks o los niveles. No crea ubicaciones. */
  editarPieza(id: string, body: PiezaBody): Observable<WarehouseFixture> {
    return this.http.put<WarehouseFixture>(`${this.base}/fixtures/${id}`, body);
  }

  /**
   * `[UB.CR.3.19]` Retira un mueble del croquis, con sus caras. El servidor **se niega** si alguna de
   * sus ubicaciones tiene producto asignado o existencia, y dice cuáles. Sus códigos se quedan, sin
   * mueble: esto no da de baja ningún código (`[UB.PL.20]`, D-R6.2).
   */
  quitarPieza(id: string): Observable<RetirarPiezaResult> {
    return this.http.delete<RetirarPiezaResult>(`${this.base}/fixtures/${id}`);
  }

  /** Mueve una pieza en el croquis o la renombra. No toca ninguna ubicación ni ningún código. */
  moverPieza(id: string, body: { fila?: number | null; columna?: number | null; label?: string | null }): Observable<WarehouseFixture> {
    return this.http.patch<WarehouseFixture>(`${this.base}/fixtures/${id}`, body);
  }

  // ── [UB.3] asignación por producto y presentación ──
  /** Una página de productos: `limit` va SIEMPRE (la pantalla pagina contra `total`, no acepta el default del servidor). */
  products(warehouseId: string, opts: { q: string; filtro: ProductLocationFilter; limit: number; offset: number; orden?: ProductLocationOrder; rack?: string }): Observable<ProductLocationsList> {
    const { q, filtro, limit, offset, orden, rack } = opts;
    let p = new HttpParams().set('warehouse_id', warehouseId).set('filtro', filtro).set('limit', limit).set('offset', offset);
    if (q) p = p.set('q', q);
    if (orden) p = p.set('orden', orden); // [UB.RF.11] `venta`: lo más vendido primero
    if (rack) p = p.set('rack', rack); // [UB.RF.15] sólo lo que ya tiene lugar en ese rack
    return this.http.get<ProductLocationsList>(`${this.base}/products`, { params: p });
  }

  /**
   * `[UB.RF.33]` Cuando una clave no aparece en la lista: ¿Kepler la tiene aquí, y por qué no se puede
   * ubicar? Se pregunta SÓLO cuando la búsqueda no devolvió nada, así que no cuesta nada en el camino
   * normal. Medido en prod el 2026-11-30: 617 claves por sucursal caen en ese hueco.
   */
  claveDeKepler(warehouseId: string, sku: string): Observable<ClaveDeKepler> {
    return this.http.get<ClaveDeKepler>(`${this.base}/products/kepler/${encodeURIComponent(sku)}`, {
      params: new HttpParams().set('warehouse_id', warehouseId),
    });
  }

  productDetail(warehouseId: string, productId: string): Observable<ProductLocationDetail> {
    return this.http.get<ProductLocationDetail>(`${this.base}/products/${productId}`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  createAssignment(body: CreateAssignmentBody): Observable<ProductAssignment> {
    return this.http.post<ProductAssignment>(`${this.base}/assignments`, body);
  }

  updateAssignment(id: string, body: UpdateAssignmentBody): Observable<ProductAssignment> {
    return this.http.patch<ProductAssignment>(`${this.base}/assignments/${id}`, body);
  }

  removeAssignment(id: string): Observable<{ id: string; quitada: true }> {
    return this.http.delete<{ id: string; quitada: true }>(`${this.base}/assignments/${id}`);
  }

  // ── `[ICR.Z0.2]` La revisión del mapa contra el piso ──
  mapReview(warehouseId: string): Observable<MapReviewResponse> {
    return this.http.get<MapReviewResponse>(`${this.base}/map-review`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  startMapReview(warehouseId: string): Observable<MapReviewResponse> {
    return this.http.post<MapReviewResponse>(`${this.base}/map-review`, { warehouse_id: warehouseId });
  }

  setRackVerdict(reviewId: string, rack: string, body: MapReviewVerdictBody): Observable<MapReviewRack> {
    return this.http.put<MapReviewRack>(`${this.base}/map-review/${reviewId}/racks/${encodeURIComponent(rack)}`, body);
  }

  deactivateRack(reviewId: string, rack: string): Observable<MapReviewDeactivateResult> {
    return this.http.post<MapReviewDeactivateResult>(`${this.base}/map-review/${reviewId}/racks/${encodeURIComponent(rack)}/deactivate`, { confirmo: true });
  }

  finishMapReview(reviewId: string, body: MapReviewFinishBody): Observable<MapReviewResponse> {
    return this.http.post<MapReviewResponse>(`${this.base}/map-review/${reviewId}/finish`, body);
  }

  /** `[ICR.Z1.7]` El tipo para el inventario de racks enteros o niveles sueltos. */
  setInventoryClass(body: SetInventoryClassBody): Observable<SetInventoryClassResult> {
    return this.http.patch<SetInventoryClassResult>(`${this.base}/inventory-class`, body);
  }

  /**
   * `[UB.VN.3]` `[UB.VN.4]` Baja, bloqueo y alta de nuevo: pasillos enteros, racks enteros o
   * niveles sueltos, en una sola transacción. La baja exige motivo y `confirmo`.
   */
  setEstado(body: SetLocationEstadoBody): Observable<SetLocationEstadoResult> {
    return this.http.patch<SetLocationEstadoResult>(`${this.base}/estado`, body);
  }

  assignmentsPreview(body: BulkAssignmentsBody): Observable<BulkAssignmentsPreview> {
    return this.http.post<BulkAssignmentsPreview>(`${this.base}/assignments/bulk/preview`, body);
  }

  assignmentsApply(body: BulkAssignmentsBody): Observable<BulkAssignmentsResult> {
    return this.http.post<BulkAssignmentsResult>(`${this.base}/assignments/bulk`, body);
  }

  /** `[ICR.Z.P2]` Qué etiquetas de nivel ya salieron impresas en el almacén. */
  labelPrints(warehouseId: string): Observable<LabelPrintsResponse> {
    return this.http.get<LabelPrintsResponse>(`${environment.apiUrl}/warehouse/label-prints`, { params: new HttpParams().set('warehouse_id', warehouseId) });
  }

  /** `[ICR.Z.P2]` Anotar las etiquetas que se acaban de mandar a imprimir. */
  registerLabelPrints(body: RegisterLabelPrintsBody): Observable<RegisterLabelPrintsResult> {
    return this.http.post<RegisterLabelPrintsResult>(`${environment.apiUrl}/warehouse/label-prints`, body);
  }
}
