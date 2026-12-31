import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

/**
 * ⭐ `[ICR.SEG.4]` El contrato del seguimiento del inventario tal como lo publica
 * `libs/commercial/.../seguimiento/seguimiento.service.ts` (C2). Declarado aquí y no en `libs/contracts` por la misma
 * deuda con nombre que `trece-mas-trece.api.ts`: el inventario físico todavía no tiene contrato compartido.
 *
 * Toda cantidad viaja en la unidad BASE de la ficha de Kepler de la sucursal (`unit_base`); las unidades en que se
 * puede capturar y su factor salen de la misma ficha, verificada en el ODS. Todo monto es sin IVA.
 * ⛔ Lo de la sucursal (`MyFollowUpTask`) es ciego: ni el teórico, ni lo que contó el inventario, ni la diferencia.
 */
export interface Persona { user_id: string; name: string | null }
export interface FollowUpUnit { unit: string; factor: number; native: boolean }
export type Veredicto = 'cuadra' | 'no_cuadra';
export type Hallazgo = 'mal_conteo' | 'diferencia';

export interface FollowUpListSummary {
  followup_id: string;
  count_id: string;
  folio: string;
  warehouse_id: string;
  warehouse: string | null;
  status: 'abierta' | 'terminada';
  close_reason: string | null;
  due_at: string;
  expired: boolean;
  assignees: Persona[];
  products: { search: number; recount: number };
  tasks: { pending: number; taken: number; done: number; cancelled: number };
  done: { matches: number; mismatches: number; not_measured: number };
  // ⚠️ Los cuatro de abajo son OPCIONALES a propósito: la pantalla puede llegar a prod antes que la API
  // que los manda. Si faltan, no se afirma nada del pulso (no se pinta un cero ni un verde): no hay aviso.
  /** Quién responde por la lista (DS22): el encargado de esa sucursal. Vacío = no hay encargado anotado. */
  owners?: Persona[];
  /** Tareas con captura real. Designar NO cuenta como trabajo. */
  captured?: number;
  pulse?: PulsoDeLaLista;
  /** Días cumplidos desde que venció; `null` si todavía no vence. Nunca se pinta como cero. */
  days_overdue?: number | null;
}

/** Cómo está la lista. `vencida_sin_empezar` es el caso de La Piedad: venció sin una sola captura. */
export type PulsoDeLaLista = 'terminada' | 'sin_empezar' | 'en_curso' | 'vencida_sin_empezar' | 'vencida_a_medias';

export interface FollowUpInbox {
  lists: FollowUpListSummary[];
  unseeded: { count_id: string; folio: string; warehouse: string | null; reconciled_at: string | null; is_test: boolean }[];
}

export interface FollowUpRecount {
  quantity: number;
  typed_quantity: number | null;
  unit: string | null;
  unit_factor: number | null;
  unit_factor_source: string | null;
  found_bin: string | null;
  counted_by: Persona;
  counted_at: string | null;
  kepler_at_recount: number | null;
  kepler_read_at: string | null;
}

/**
 * `[ICR.SEG.32]` Una unidad que la sucursal encontró y la ficha de Kepler no tiene (DS27): «¿cuántas `held_unit` trae una `holder_unit`?».
 * `said` = lo que dijo la sucursal; vacío = nadie supo.
 */
export interface FollowUpUnitDoubt { unit: string; holder_unit: string; held_unit: string; said: number[] }
/** Lo contado en un lugar, como lo encontraron. `factor` nulo = la unidad que falta. */
export interface FollowUpPlaceCount {
  bin_code: string | null;
  parts: { unit: string; quantity: number; factor: number | null }[];
  counted_by: Persona;
  counted_at: string | null;
}
export interface FollowUpUnitConfirmation {
  task_id: string;
  status: string;
  quantity: number | null;
  pending_units: string[];
  repeated: boolean;
  list_closed: boolean;
}

export interface FollowUpRow {
  task_id: string;
  item_id: string;
  product_id: string | null;
  sku: string | null;
  name: string | null;
  abc_class: string | null;
  kind: 'buscar' | 'recontar';
  close_class: string | null;
  follow_up_group: string;
  unit_base: string | null;
  units: FollowUpUnit[];
  expected_qty: number | null;
  counted_qty: number | null;
  counted_source: string | null;
  variance_qty: number | null;
  unit_cost: number | null;
  variance_value: number | null;
  /** La existencia que el inventario dio por buena al cerrar, en la unidad base. `null` = no se contó. */
  final_qty: number | null;
  status: string;
  owner: Persona | null;
  map_bins: string[];
  counted_bins: string[];
  recount: FollowUpRecount | null;
  verdict: Veredicto | null;
  rectification: number | null;
  rectification_value: number | null;
  finding: Hallazgo | null;
  cancel_reason: string | null;
  /** `[ICR.SEG.5]` Quién la rectificó y en qué lote del ajuste a Kepler. Opcional: una API anterior no lo manda. */
  rectified?: FollowUpRectified | null;
  /** `[ICR.SEG.32]` Lo que Prevención confirma antes de que el conteo valga, y lo contado en cada lugar. Una API anterior no los manda. */
  unit_doubts?: FollowUpUnitDoubt[];
  place_counts?: FollowUpPlaceCount[];
}

/** `[ICR.SEG.5]` La rectificación ya guardada: va al lote del ajuste del inventario (N-A-30 entrada, N-D-30 salida). */
export interface FollowUpRectified {
  at: string;
  by: Persona;
  batch_id: string;
  document: string;
  /** `generado` = todavía no sale a Kepler y se puede deshacer; `exportado`/`acusado` = ya salió. */
  batch_status: string;
  kepler_folio: string | null;
}

export interface FollowUpRectification {
  task_id: string;
  status: 'rectificada' | 'sin_rectificar';
  repeated: boolean;
  batch_id: string | null;
  document: string | null;
  rectification: number | null;
  batch_deleted?: boolean;
}

export interface FollowUpRecountAgain {
  /** La tarea nueva, la que hay que contar. */
  task_id: string;
  status: string;
  replaced_task_id: string;
  /** Ya se había pedido: no se repitió nada. */
  repeated: boolean;
}

/** `[ICR.SEG.29]` Los negativos de Kepler que se mandarían a contar. */
export interface FollowUpNegatives {
  /** Con salida en Kepler desde este día (`YYYY-MM-DD`). */
  since: string;
  total: number;
  /** Sin ficha de Kepler en la sucursal: no se mandan. */
  without_unit: number;
  /** La lista ya había terminado: al mandarlos se vuelve a abrir. */
  list_closed: boolean;
}

export interface FollowUpNegativesSent {
  sent: number;
  without_unit: number;
  reopened: boolean;
  due_at: string;
}

export interface FollowUpRemoval {
  task_id: string;
  status: 'cancelada';
  repeated: boolean;
  /** Era lo último que faltaba: la lista terminó. */
  list_closed: boolean;
}

export interface FollowUpList {
  list: FollowUpListSummary;
  rows: FollowUpRow[];
  /** `[ICR.SEG.27]` ¿Se leyeron fichas de Kepler de la sucursal? Sin eso, `unit_base` nulo no dice que falte la ficha. */
  kepler_items_read?: boolean;
}
export interface FollowUpItem { row: FollowUpRow; counted_by: Persona[]; excluded: Persona[]; history: string[] }

export interface FollowUpCandidate {
  user_id: string;
  name: string | null;
  assigned: boolean;
  same_branch: boolean;
  in_count: boolean;
  excluded_tasks: number;
}

export type Siembra =
  | { estado: 'sembrada' | 'ya_estaba'; seguimiento_id: string; buscar: number; recontar: number; vence: string }
  | { estado: 'sin_sembrar'; motivo: string };

export interface Designacion { personas: string[]; carga: Record<string, number>; movidas: number; sin_quien: string[] }

export interface MyFollowUpTask {
  task_id: string;
  count_id: string;
  folio: string;
  warehouse: string | null;
  kind: 'buscar' | 'recontar';
  sku: string | null;
  name: string | null;
  map_bins: string[];
  unit_base: string | null;
  units: FollowUpUnit[];
  due_at: string;
}

/** `[ICR.SEG.13]` Con `parts` («1 caja + 2 paquetes»), el servidor no lee `quantity` ni `unit`: guarda la suma en la base. */
export interface CountFollowUpTask { quantity?: number; unit?: string; bin_code?: string; parts?: { unit: string; quantity: number }[] }
export interface CountedFollowUpTask {
  done: { task_id: string; quantity: number; unit: string; unit_factor: number; repeated: boolean };
  list: { status: 'abierta' | 'terminada'; close_reason: string | null };
  next: MyFollowUpTask | null;
}

/**
 * `[ICR.SEG.14]` El recorrido (DS13–DS15): toda la tienda, luego la bodega, pasillo por pasillo, y al final «Lo que no
 * tiene lugar» (`key` termina en `SIN-LUGAR`, `bin_code: null`). Sólo trae lo que falta contar.
 */
export interface FollowUpRouteStop { bin_code: string | null; task_ids: string[] }
export interface FollowUpRouteStep { key: string; zone: string | null; aisle: string | null; stops: FollowUpRouteStop[] }
export interface FollowUpCountedStop {
  task_id: string;
  bin_code: string | null;
  /** `null` = contado en una unidad que Kepler no conoce: falta que Prevención diga cuánto trae. */
  quantity: number | null;
  unit: string;
  unit_factor_source: string | null;
  counted_by: string;
}
export interface MyFollowUpRoute { tasks: MyFollowUpTask[]; steps: FollowUpRouteStep[]; counted: FollowUpCountedStop[] }
/**
 * `bin_code: null` = «Lo que no tiene lugar» (sólo un producto sin ubicación en el mapa).
 * `[ICR.SEG.32]` `holds`: con una unidad fuera de la ficha, cuántas trae según la persona; sin él, no supo.
 */
export interface CountFollowUpStop {
  bin_code: string | null;
  quantity?: number;
  unit?: string;
  holds?: number;
  parts?: { unit: string; quantity: number; holds?: number }[];
  /** `[ICR.SEG.31]` Las otras ubicaciones donde también está: se guardan con ésta, o no se guarda ninguna. */
  also?: { bin_code: string; quantity?: number; unit?: string; holds?: number; parts?: { unit: string; quantity: number; holds?: number }[] }[];
}
/** `[ICR.SEG.31]` Una ubicación de la sucursal: `zone` = `T` tienda, `B` bodega. */
export interface FollowUpPlace { code: string; zone: string | null; aisle: string | null }
export interface CountedFollowUpStop {
  stop: { task_id: string; bin_code: string | null; quantity: number | null; unit: string; unit_factor: number | null; repeated: boolean };
  /** `hecha` con la suma cuando ya se contaron todas sus ubicaciones; si no, las que faltan. */
  task: { status: string; quantity: number | null; pending_stops: (string | null)[] };
  list: { status: 'abierta' | 'terminada'; close_reason: string | null };
  route: MyFollowUpRoute;
}

@Injectable({ providedIn: 'root' })
export class SeguimientoApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/inventory/follow-ups`;
  private readonly tareas = `${environment.apiUrl}/commercial/inventory/follow-up-tasks`;

  bandeja(): Observable<FollowUpInbox> {
    return this.http.get<FollowUpInbox>(this.base);
  }
  lista(countId: string): Observable<FollowUpList> {
    return this.http.get<FollowUpList>(`${this.base}/${countId}`);
  }
  ficha(countId: string, itemId: string): Observable<FollowUpItem> {
    return this.http.get<FollowUpItem>(`${this.base}/${countId}/items/${itemId}`);
  }
  candidatos(countId: string): Observable<FollowUpCandidate[]> {
    return this.http.get<FollowUpCandidate[]>(`${this.base}/${countId}/candidates`);
  }
  sembrar(countId: string): Observable<Siembra> {
    return this.http.post<Siembra>(`${this.base}/${countId}/seed`, {});
  }
  designar(countId: string, userIds: string[], reason: string): Observable<Designacion> {
    return this.http.post<Designacion>(`${this.base}/${countId}/assignees`, { user_ids: userIds, reason });
  }
  /** `[ICR.SEG.5]` Rectificar un producto: su diferencia contra Kepler al recontar entra al lote del ajuste. */
  rectificar(countId: string, taskId: string): Observable<FollowUpRectification> {
    return this.http.post<FollowUpRectification>(`${this.base}/${countId}/tasks/${taskId}/rectification`, {});
  }
  /** Deshacer, mientras el lote no salga a Kepler; después se corrige con contraajuste. */
  deshacerRectificacion(countId: string, taskId: string): Observable<FollowUpRectification> {
    return this.http.delete<FollowUpRectification>(`${this.base}/${countId}/tasks/${taskId}/rectification`);
  }
  /** `[ICR.SEG.27]` Sacar de la lista un producto sin ficha de Kepler, con su motivo: la sucursal no lo puede contar. */
  sacarDeLaLista(countId: string, taskId: string, reason: string): Observable<FollowUpRemoval> {
    return this.http.post<FollowUpRemoval>(`${this.base}/${countId}/tasks/${taskId}/removal`, { reason });
  }
  /** `[ICR.SEG.28]` Volver a contar un producto ya contado, con su motivo: lo cuenta otra persona. */
  volverAContar(countId: string, taskId: string, reason: string): Observable<FollowUpRecountAgain> {
    return this.http.post<FollowUpRecountAgain>(`${this.base}/${countId}/tasks/${taskId}/recount-again`, { reason });
  }
  /** `[ICR.SEG.32]` Prevención dice cuánto trae una unidad que Kepler no conoce; con eso el conteo empieza a valer. */
  confirmarUnidad(countId: string, taskId: string, unit: string, holds: number): Observable<FollowUpUnitConfirmation> {
    return this.http.post<FollowUpUnitConfirmation>(`${this.base}/${countId}/tasks/${taskId}/unit`, { unit, holds });
  }
  /** `[ICR.SEG.29]` Cuántos negativos de Kepler se mandarían a contar. Sin fecha, desde el día del corte del inventario. */
  negativos(countId: string, since: string | null): Observable<FollowUpNegatives> {
    return this.http.get<FollowUpNegatives>(`${this.base}/${countId}/negatives`, { params: since ? { since } : {} });
  }
  mandarNegativos(countId: string, since: string): Observable<FollowUpNegativesSent> {
    return this.http.post<FollowUpNegativesSent>(`${this.base}/${countId}/negatives`, { since });
  }
  misTareas(): Observable<MyFollowUpTask[]> {
    return this.http.get<MyFollowUpTask[]>(`${this.tareas}/mine`);
  }
  contar(taskId: string, body: CountFollowUpTask): Observable<CountedFollowUpTask> {
    return this.http.post<CountedFollowUpTask>(`${this.tareas}/${taskId}/count`, body);
  }
  /** `[ICR.SEG.14]` Mi recorrido: los pasos en orden, con lo que falta contar en cada lugar. */
  miRecorrido(): Observable<MyFollowUpRoute> {
    return this.http.get<MyFollowUpRoute>(`${this.tareas}/mine/route`);
  }
  /** `[ICR.SEG.14]` Contar un producto en un lugar; la respuesta trae el recorrido que queda. */
  contarParada(taskId: string, body: CountFollowUpStop): Observable<CountedFollowUpStop> {
    return this.http.post<CountedFollowUpStop>(`${this.tareas}/${taskId}/stops`, body);
  }
  /** `[ICR.SEG.31]` Las ubicaciones de la sucursal del producto, para agregar otra. */
  lugares(taskId: string): Observable<FollowUpPlace[]> {
    return this.http.get<FollowUpPlace[]>(`${this.tareas}/${taskId}/places`);
  }
  /**
   * ⛔⛔ `[ICR.SEG.21]` **Apartar el producto que la pantalla acaba de mostrar** (DS21).
   *
   * El servidor sabía apartar desde `[ICR.SEG.15]` y **esta pantalla nunca lo llamaba**: el recorrido es el mismo
   * orden para todos, así que las cuatro personas que medí en 8 Esquinas veían el MISMO producto primero
   * (TA014, CHOC ROMPOPE) y caminaban al mismo anaquel. El filtro de apartados ya funcionaba; lo que faltaba era
   * que alguien apartara. El defecto vivía en la frontera entre el servidor y la pantalla, no dentro de ninguno.
   */
  tomar(taskId: string): Observable<MyFollowUpTask[]> {
    return this.http.post<MyFollowUpTask[]>(`${this.tareas}/${taskId}/take`, {});
  }
}
