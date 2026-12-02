import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, type Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { normalizarDesglose, normalizarEnVivo, normalizarGente } from './inventory-supervisor-lectura.normalizar';

/**
 * `[ICR.UI.S]` El contrato de las lecturas del supervisor tal como lo publica
 * `libs/commercial/.../supervisor/supervisor-lectura.ts`. Declarado aquí (y no en `libs/contracts`)
 * por la misma deuda con nombre que `inventory-gate.api.ts`: el inventario físico todavía no tiene
 * contrato compartido. ⛔ Ciego: `cantidades`/`cantidad` vienen `null` mientras el conteo del
 * anaquel está abierto.
 */
export type FuenteDeHora = 'telefono' | 'llegada';

export interface ProductoDelNivel {
  item_id: string;
  producto: string;
  sku: string | null;
  unidades: string[];
  cantidades: { cantidad: number; unidad: string }[] | null;
  por: string[];
}

export interface ProductoDelMapa {
  item_id: string;
  producto: string;
  sku: string | null;
  presentacion: string | null;
}

export type EstadoDelNivel = 'contado' | 'vacio' | 'lo_cuenta_otro' | 'pendiente';

export interface NivelDelDesglose {
  bin_id: string;
  codigo: string;
  nivel: number | null;
  estado: EstadoDelNivel;
  vacio: { por: string | null; en: string } | null;
  capturados: ProductoDelNivel[];
  sin_capturar: ProductoDelMapa[];
  lo_cuenta_otro: { item_id: string; producto: string; dejado_por: string | null; en: string; ya_lo_conto_otra_persona: boolean }[];
  dueno: { nombre: string; desde: string; cerrado_en: string | null; es_ayuda: boolean } | null;
  ultima_captura: { hora: string; fuente: FuenteDeHora } | null;
}

export interface VueltaDelDesglose {
  vuelta: number;
  estado: 'sin_fila' | 'libre' | 'tomada' | 'cerrada' | 'vacio_confirmado';
  ciega: boolean;
  tiene: string | null;
  desde: string | null;
  niveles: NivelDelDesglose[];
  sin_nivel: ProductoDelNivel[];
  sin_nivel_sin_capturar: ProductoDelMapa[];
  resumen: { de: number; contados: number; vacios: number; lo_cuenta_otro: number; pendientes: number };
}

export interface DesgloseDelAnaquel {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  leida_en: string;
  vueltas: VueltaDelDesglose[];
  niveles_medidos: boolean;
  mapa_medido: boolean;
  ayudantes_medidos: boolean;
  no_medido: string[];
}

export interface CapturaEnVivo {
  scan_uuid: string;
  hora: string;
  fuente_hora: FuenteDeHora;
  llego: string;
  vuelta: number;
  persona: string;
  producto: string;
  sku: string | null;
  nivel: string | null;
  tipo: 'suma' | 'reemplaza' | 'deshace';
  deshecha: boolean;
  cantidad: { cantidad: number; unidad: string } | null;
}

export interface CapturasEnVivo {
  folio: string;
  anaquel: { id: string | null; codigo: string; zona: string | null };
  leida_en: string;
  vueltas_abiertas: number[];
  capturas: CapturaEnVivo[];
  total: number;
  no_medido: string[];
}

export interface TramoDelRecorrido {
  aisle_id: string | null;
  codigo: string;
  zona: string | null;
  vuelta: number;
  inicio: string | null;
  fin: string | null;
  estado: 'contando' | 'cerrado' | 'dejado';
  capturas: number;
  niveles: string[];
  ayuda: boolean;
}

export interface PersonaDelPiso {
  user_id: string;
  nombre: string;
  ahora: { aisle_id: string | null; codigo: string; zona: string | null; vuelta: number; desde: string | null; nivel: { codigo: string; nivel: number | null } | null; ayuda: boolean } | null;
  ultima_captura: { hora: string; fuente: FuenteDeHora; minutos: number } | null;
  capturas_hoy: number;
  con_hora_del_telefono: number;
  por_hora: { hora: string; capturas: number }[];
  ritmo: number | null;
  recorrido: TramoDelRecorrido[];
  zonas: string[];
}

export interface GenteDelFolio {
  folio: string;
  leida_en: string;
  dia: string;
  alcance: { rol: 'capitan' | 'supervisor'; zonas: string[] | null };
  personas: PersonaDelPiso[];
  no_medido: string[];
}

@Injectable({ providedIn: 'root' })
export class InventorySupervisorLecturaApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  // ⛔ Cada lectura pasa por su normalizador: una forma inesperada se vuelve ERROR de lectura (la
  // sección dice «No se pudo leer…»), nunca una excepción en la plantilla.
  people(countId: string): Observable<GenteDelFolio> {
    return this.http.get<unknown>(`${this.base}/${countId}/supervisor/people`).pipe(map((x) => conForma(normalizarGente(x), 'la gente')));
  }
  rack(countId: string, aisleId: string | null): Observable<DesgloseDelAnaquel> {
    return this.http.get<unknown>(`${this.base}/${countId}/supervisor/rack/${aisleId ?? 'sin-rack'}`).pipe(map((x) => conForma(normalizarDesglose(x), 'el anaquel')));
  }
  live(countId: string, aisleId: string | null, limite = 20): Observable<CapturasEnVivo> {
    return this.http
      .get<unknown>(`${this.base}/${countId}/supervisor/rack/${aisleId ?? 'sin-rack'}/live`, { params: { limite: String(limite) } })
      .pipe(map((x) => conForma(normalizarEnVivo(x), 'las capturas en vivo')));
  }
}

/** Una respuesta sin la forma mínima es un error de lectura (lo atrapa el `error:` de quien lee). */
export function conForma<T>(x: T | null, que: string): T {
  if (x === null) throw new Error(`El servidor no devolvió ${que} con la forma esperada.`);
  return x;
}
