import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';

/**
 * `[ICR.Z1.6]` El contrato de la compuerta tal como lo publica
 * `libs/commercial/.../compuerta/compuerta.service.ts`. Se declara acá (y no en `libs/contracts`)
 * porque el inventario físico todavía no tiene contrato compartido: deuda con nombre, la misma que
 * declara `InventoryCountItemRow` en el servicio. ⛔ Sin cantidades: la compuerta es ciega.
 */
export type EstadoDeCondicion = 'cumplida' | 'falta' | 'no_medida';

export interface PendienteDeCompuerta {
  clave: string;
  rotulo: string;
  detalle: string;
  estado: string;
  lista?: 'pasan_a_cero' | 'falto_en_una_ubicacion' | 'negativo_sin_contar';
  product_id?: string;
  ubicacion_id?: string;
  vendio_desde_ultimo_conteo?: boolean | null;
  ubicaciones_posibles?: number;
  item_id?: string;
  donde_buscar?: { ubicacion_id: string; codigo: string }[];
  no_debe_recontar?: string[];
  zonas?: string[];
}

export interface CondicionDeCompuerta {
  numero: 1 | 2 | 3 | 4 | 5;
  clave: 'ubicaciones_cerradas' | 'pasan_a_cero_recontados' | 'sobrantes_revisados' | 'fuera_de_recorrido' | 'muestra_por_zona';
  nombre: string;
  estado: EstadoDeCondicion;
  cumplida: boolean;
  estado_texto: string;
  cifra: { hechas: number | null; de: number | null; texto: string };
  universo: string;
  faltan: { total: number; mostrados: number; items: PendienteDeCompuerta[] };
  texto: string;
  trabajo: string | null;
  no_medido: string[];
}

export interface CompuertaDelFolio {
  folio: { id: string; folio: string; tipo: string; status: string } | null;
  leida_en: string | null;
  puede_aplicar_cero: boolean;
  veredicto: { cumplidas: number; de: 5; titular: string; texto: string };
  frescura: { estado: 'fresca' | 'vieja' | 'fallida'; edad_seg: number | null; texto: string };
  bloqueos: string[];
  condiciones: CondicionDeCompuerta[];
  no_medido: string[];
  /** `[ICR.Z1.24]` Revisiones que NO frenan la firma y quedan escritas en el acta como no hechas. */
  pendientes_informativos?: string[];
  recuentos: {
    id: string;
    item_id: string;
    producto: string;
    lista: 'pasan_a_cero' | 'falto_en_una_ubicacion' | 'negativo_sin_contar' | 'sobrante';
    ubicacion: string | null;
    resultado: 'encontrado' | 'no_esta';
    recontado_por: string;
    registrado_por: string | null;
    en: string;
    valido: boolean;
  }[];
  fuera_de_recorrido: { tipo: 'transito' | 'camionetas' | 'terceros'; declarado_por: string; en: string; nota: string; evidencia: string[] }[];
  muestras: { zona: string; ronda: number; revisadas: number; fallas: number; resultado: 'aprobada' | 'fallo' | 'pendiente'; de: number }[];
  acta: { firmada: boolean; firmas?: { vuelta: number; firmado_por: string; firmado_en: string; leida_en: string }[]; no_medido?: string };
  alcance: { rol: 'capitan' | 'supervisor'; zonas: string[] | null; aviso: string | null };
  mapa: { id: string; codigo: string; zona: string }[];
}

export interface RenglonDeMuestra {
  direccion: 'anaquel_a_captura' | 'captura_a_anaquel';
  elegido: 'azar' | 'dirigida';
  ubicacion_id: string;
  ubicacion: string;
  item_id: string;
  producto: string;
  sku: string | null;
  en_anaquel: boolean | null;
}

export interface MuestraPropuesta {
  zona: string;
  ronda: number;
  ronda_anterior_fallo: boolean;
  renglones: RenglonDeMuestra[];
  revisadas: number;
  fallas: number;
  resultado: 'aprobada' | 'fallo' | 'pendiente';
  de: number;
  max_fallas: number;
  nota: string | null;
}

export interface ProductoEnAnaquel {
  item_id: string;
  producto: string;
  sku: string | null;
  unidades: string[];
  /** `null` = vuelta abierta: conteo ciego. */
  cantidades: { cantidad: number; unidad: string }[] | null;
  por: string[];
}

export interface VueltaDelAnaquel {
  vuelta: number;
  estado: 'sin_fila' | 'libre' | 'tomada' | 'cerrada' | 'vacio_confirmado';
  ciega: boolean;
  tiene: string | null;
  tomada_en: string | null;
  cerrada_en: string | null;
  cerro: string | null;
  vacio: { por: string | null; en: string } | null;
  liberada: { en: string; motivo: string | null } | null;
  pasaron: string[];
  capturas: number;
  ultima_captura: string | null;
  capturados: ProductoEnAnaquel[];
  sin_capturar: { item_id: string; producto: string; sku: string | null; presentacion: string | null }[];
}

export interface DetalleDeAnaquel {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  vueltas: VueltaDelAnaquel[];
  mapa_medido: boolean;
  vacio_medido: boolean;
}

/** Un renglón contado en caja o paquete sin piezas por caja (`GET …/items?status=sin_equivalencia`). */
export interface RenglonSinEquivalencia {
  id: string;
  sku: string | null;
  product_name: string | null;
  count_1_unit?: string | null;
  count_2_unit?: string | null;
  /** `[ICR.UI.13]` El 2.º conteo: en ciego, sin él el servidor no deja fijar la cantidad (409). */
  count_2?: number | string | null;
  sin_equivalencia?: boolean;
  sin_equivalencia_pendiente?: boolean;
  /** `[ICR.UI.10]` La unidad base de Kepler: la cantidad que se fija va en ESTA unidad, no en «piezas». */
  unidad_base?: string | null;
}

/** Las zonas de los supervisores del folio. `medido: false` = falta la migración. */
export interface ZonasDelFolio {
  medido: boolean;
  zonas_del_mapa: string[];
  supervisores: { user_id: string; nombre: string; zonas: string[] }[];
}

export interface PersonaDelFolio {
  user_id: string;
  assignment_role: 'counter' | 'supervisor';
  username: string | null;
  nombre: string | null;
}

@Injectable({ providedIn: 'root' })
export class InventoryGateApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  gate(countId: string, limite = 500) {
    return this.http.get<CompuertaDelFolio>(`${this.base}/${countId}/gate`, { params: { limite: String(limite) } });
  }
  sign(countId: string) {
    return this.http.post<{ ok: true; firmado_por: string; firmado_en: string; compuerta: CompuertaDelFolio }>(`${this.base}/${countId}/gate/sign`, {});
  }
  recount(
    countId: string,
    body: { item_id: string; ubicacion_id?: string | null; lista: 'pasan_a_cero' | 'falto_en_una_ubicacion' | 'negativo_sin_contar' | 'sobrante'; resultado: 'encontrado' | 'no_esta'; recontado_por?: string | null; nota?: string | null },
  ) {
    return this.http.post<{ ok: true; id: string }>(`${this.base}/${countId}/gate/recounts`, body);
  }
  outOfRoute(countId: string, body: { tipo: 'transito' | 'camionetas' | 'terceros'; nota: string; evidencia?: string[] }) {
    return this.http.post<{ ok: true }>(`${this.base}/${countId}/gate/out-of-route`, body);
  }
  sample(countId: string, zona: string) {
    return this.http.get<MuestraPropuesta>(`${this.base}/${countId}/gate/sample`, { params: { zona } });
  }
  saveSample(countId: string, body: { zona: string; ronda: number; renglones: { direccion: string; elegido: string; ubicacion_id: string; item_id: string; en_anaquel: boolean }[] }) {
    return this.http.post<MuestraPropuesta>(`${this.base}/${countId}/gate/sample`, body);
  }
  rack(countId: string, aisleId: string | null) {
    return this.http.get<DetalleDeAnaquel>(`${this.base}/${countId}/gate/rack/${aisleId ?? 'sin-rack'}`);
  }
  release(countId: string, aisleId: string | null, pass: number, reason: string) {
    return this.http.post<{ ok: true }>(`${this.base}/${countId}/rack/release`, { aisle_id: aisleId, pass, reason });
  }
  /** `[ICR.8E.8]` Pasa el anaquel a otra persona (`todo`) o le manda a ayudar con la mitad de los niveles que faltan. */
  handOver(countId: string, aisleId: string | null, pass: number, toUserId: string, part: 'todo' | 'mitad') {
    return this.http.post<{ ok: true; a: { user_id: string; nombre: string }; niveles: string[] | null }>(`${this.base}/${countId}/rack/hand-over`, { aisle_id: aisleId, pass, to_user_id: toUserId, part });
  }
  sinEquivalencia(countId: string) {
    return this.http.get<RenglonSinEquivalencia[]>(`${this.base}/${countId}/items`, { params: { status: 'sin_equivalencia' } });
  }
  reasons() {
    return this.http.get<{ code: string; label: string }[]>(`${this.base}/variance-reasons`);
  }
  fijar(countId: string, itemId: string, body: { final_qty: number; reason_code: string; notes?: string }) {
    return this.http.post<{ ok: boolean }>(`${this.base}/${countId}/items/${itemId}/resolve`, body);
  }
  zones(countId: string) {
    return this.http.get<ZonasDelFolio>(`${this.base}/${countId}/supervisor-zones`);
  }
  setZones(countId: string, userId: string, zonas: string[]) {
    return this.http.post<ZonasDelFolio>(`${this.base}/${countId}/supervisor-zones`, { user_id: userId, zonas });
  }
  /** `[ICR.Z1.10]` La segunda firma del ajuste de un total (agente D). */
  approveAdjustment(countId: string, notes?: string) {
    return this.http.post<{ ok: boolean }>(`${this.base}/${countId}/approve-adjustment`, { notes });
  }
  people(countId: string) {
    return this.http.get<PersonaDelFolio[]>(`${this.base}/${countId}/assignments`);
  }
}
