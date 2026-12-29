import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

/**
 * ⭐ `[ICR.13+13.O6.C3]` El contrato del recuento 13+13 tal como lo publica
 * `libs/commercial/.../trece-mas-trece/recuento13.service.ts`. Declarado aquí (y no en `libs/contracts`) por la misma
 * deuda con nombre que `inventory-gate.api.ts` e `inventory-supervisor-lectura.api.ts`: el inventario físico todavía
 * no tiene contrato compartido.
 *
 * ⛔ Ciego por contrato: ninguna respuesta de recuento ni del estado trae el teórico, el primer conteo ni cantidades
 * de nadie. La única excepción es `teorico`, que el servidor registra ANTES de responder (regla 6).
 */

/** `[ICR.RD3c]` `diferencia`: el reconteo ciego de una ubicación (flujo de diferencias); en el piso se dice como un recuento en un nivel. */
export type TipoTarea13 = 'dirigido' | 'tercer_conteo' | 'busqueda' | 'muestra' | 'recuento_completo' | 'escalamiento' | 'anaquel' | 'barrido' | 'diferencia';

export interface Lugar13 {
  id: string;
  codigo: string | null;
}

/** `[ICR.13+13.E12]` Un lugar a donde ir, como se lee en la etiqueta del anaquel. ⛔ Sin cantidades. */
export interface Parada13 {
  /** El anaquel por su código (`TE04`); `null` si la ubicación no cuelga de un anaquel. */
  anaquel: string | null;
  /** El número de nivel; `null` = el anaquel entero, o la ubicación no lo trae. */
  nivel: number | null;
  /** La etiqueta de la ubicación (`TE048`), para cuando no hay anaquel o nivel que decir. */
  ubicacion: string | null;
  /** `T` tienda · `B` bodega · `null` sin zona. */
  zona: string | null;
  por: 'tarea' | 'anotado' | 'barrido' | 'mapa';
}

export interface TareaCiega13 {
  tarea_id: string;
  tipo: TipoTarea13;
  pide: 'cantidad' | 'encontrado' | 'vistos';
  /**
   * `unidad` = la nativa de Kepler, en la que se pide el número; `null` = el servidor no la pudo resolver.
   * `[ICR.R2a]` `unidades`: en cuáles se puede recontar, con el factor que el servidor aplica (la nativa primero). Opcional:
   * un servidor anterior no la manda, y la pantalla pide sólo la nativa.
   */
  producto: {
    item_id: string;
    product_id: string | null;
    sku: string | null;
    nombre: string | null;
    unidad: string | null;
    /** `[ICR.RD13]` `factor: null`: se ofrece sin equivalencia (reconteo de diferencias); lo recontado así pasa a Prevención. */
    unidades?: { unidad: string; factor: number | null }[];
    /** `[ICR.UM.2]` Las demás unidades, detrás de «Otra» (reconteo de diferencias). Opcional: un servidor anterior no las manda. */
    otras_unidades?: { unidad: string; factor: number | null }[];
  } | null;
  anaquel: Lugar13 | null;
  nivel: Lugar13 | null;
  donde_se_anoto: Lugar13[];
  /** `[ICR.13+13.O5]` Donde un barrido vio el producto y nadie lo había anotado. Opcional: un servidor anterior no lo manda. */
  donde_lo_vio_el_barrido?: Lugar13[];
  niveles: Lugar13[];
  /**
   * `[ICR.13+13.E12]` A dónde ir, en el orden del recorrido: el nivel de la tarea, el anaquel del barrido, o todos los
   * lugares conocidos del producto (anotado, visto en un barrido, en el mapa; bodega incluida). Opcional: un servidor
   * anterior no lo manda, y la pantalla cae a `donde_se_anoto` y al anaquel de la tarea.
   */
  ir_a?: Parada13[];
  tomada_desde: string | null;
  /** `[ICR.FL.RD2]` Quien pregunta anotó este producto en este nivel en el primer conteo (sólo pasa con excepción autorizada). Opcional: un servidor anterior no lo manda. */
  counted_by_me?: boolean;
}

export interface Siguiente13 {
  estado: 'asignada' | 'ya_era_tuya' | 'sin_tareas';
  tarea: TareaCiega13 | null;
  motivo: string | null;
  rechazos: Record<string, number>;
  /** `[ICR.FL.RD2]` Sin tareas, pero con anaqueles todavía por cerrar: después pueden salir más. */
  racks_open?: boolean;
}

export interface VistoDelBarrido {
  bin_id: string;
  product_id: string;
  cantidad: number;
}

export interface HacerRecuento13 {
  cantidad?: number;
  encontrado?: number;
  /** `[ICR.R2a]` La unidad en que se recontó, sólo si no es la nativa (el servidor la convierte). */
  unidad?: string;
  vistos?: VistoDelBarrido[];
  /** ⭐ `[ICR.R2d]` Se tocó «No hay» (D16): sin número; la tarea queda hecha con 0 y marcada. No en el barrido. */
  none_found?: boolean;
  /** ⭐ `[ICR.8E.19]` «Es otro producto»: el de la tarea no está ahí y éste sí, en el mismo nivel. Va solo. Sólo en `diferencia`. */
  otro_producto?: { product_id: string; cantidad: number; unidad?: string };
}

/** `[ICR.8E.19]` Un producto que al recontar resultó ser otro. ⛔ Sin cantidades: la pantalla del supervisor es ciega. */
export interface ProductoCorregido13 {
  tarea_id: string;
  lugar: string | null;
  antes: { sku: string | null; producto: string | null };
  despues: { sku: string | null; producto: string | null };
  por: string | null;
  en: string;
}

/** `[ICR.8E.9]` Lo que el supervisor agregó en un nivel ya cerrado. ⛔ Sin cantidades. */
export interface ProductoAgregado13 {
  envio: string;
  lugar: string | null;
  producto: string | null;
  sku: string | null;
  motivo: string;
  por: string | null;
  en: string;
}

export interface Hecho13 {
  hecho: { tarea_id: string; tipo: TipoTarea13 };
  motor: 'al_dia' | 'NO_MEDIDO';
  siguiente: Siguiente13;
}

export interface FolioDondeRecuento {
  id: string;
  folio: string;
  status: string;
  sucursal: string | null;
  es_prueba: boolean;
  /** `[ICR.13+13.E9]` `counter` sólo llega cuando ese contador ya terminó lo suyo y puede recontar lo ajeno. */
  papeles: ('recounter' | 'supervisor' | 'counter')[];
  /** `[ICR.13+13.E9]` Recuenta como contador del folio (sin papel de recontador). Opcional: un servidor anterior no lo manda. */
  recuenta_como_contador?: boolean;
  /** `[ICR.FL.E1]` Recuentos que esta persona puede hacer ahora, y anaqueles sin cerrar. */
  recounts_ready?: number;
  racks_open?: number;
}

export interface CondicionActa13 {
  numero: 1 | 2 | 3 | 4 | 5;
  nombre: string;
  medida: boolean;
  cumple: boolean;
  detalle: string;
  /** `[ICR.RD14]` Un reporte (la exactitud del recuento de diferencias): se muestra y no frena la firma. */
  informativa?: boolean;
}

/** `[ICR.8E.15]` `[ICR.8E.23]` Lo que se mira antes de que la gente se vaya. ⛔ Sin cantidades: cuántos PRODUCTOS. */
export interface PorRevisar13 {
  /** `false` = quedan anaqueles sin tomar: `marcas` viene vacía porque lo que falta puede estar ahí. */
  listo: boolean;
  anaqueles_sin_tomar: number;
  marcas: { marca: string; esperados: number; faltan: number; completa: boolean }[];
  iguales: { a: string; b: string; productos: number }[];
  apartados: Apartado13[];
}
export interface Apartado13 {
  product_id: string;
  producto: string | null;
  sku: string | null;
  motivo: string;
  por: string | null;
  en: string;
}

export interface Estado13 {
  /** `null` = el folio ya terminó; sin el campo, un servidor anterior: no se ofrece. */
  por_revisar?: PorRevisar13 | null;
  folio: { id: string; folio: string; status: string; sucursal: string | null; es_prueba: boolean };
  pausa: { hasta: string; motivo: string | null } | null;
  acta: {
    cumple: boolean;
    condiciones: CondicionActa13[];
    exactitud: { medida: boolean; inferior: number | null; verificados: number; sin_verificar: number; universo: number; muestra: { aciertos: number; revisados: number } };
  };
  veredictos: { user_id: string; nombre: string | null; ronda: 1 | 2; errores: number; veredicto: string }[];
  tareas: { tipo: string; pendiente: number; tomada: number; hecha: number; cancelada: number }[];
  tomadas: { tarea_id: string; tipo: string; user_id: string; nombre: string | null; desde: string | null }[];
  /** `[ICR.FL.R7]` Códigos que nadie reconoce, sin nombre todavía. Opcional: una API vieja no lo manda. */
  sin_nombre?: number | null;
  /** `renglones` (`[ICR.13+13.SIM]`): cuántos anotó; 0 = terminó sin anotar productos. Opcional: una API vieja no lo manda. */
  contadores: { user_id: string; nombre: string | null; termino: string | null; renglones?: number }[];
  recontadores: { user_id: string; nombre: string | null }[];
  supervisores: { user_id: string; nombre: string | null }[];
  motor: { al_dia: boolean; faltan: number; sobran: number };
  inconsistencias: { codigo: string; motivo: string; entrada: string; ref: string | null }[];
  no_modelado: string[];
  capturas_vs_count_1: { renglones: number; no_cuadran: string[] };
  /**
   * `[ICR.13+13.RC]` El recuento completo de quien contó poco lo ORDENA el supervisor, persona por persona (Edgar, 2026-12-07).
   * `automatico` = el folio se abrió con la regla vieja (todo el que contó `hasta` o menos se recuenta solo). Opcional: una API
   * de antes de RC no lo manda, y entonces no se ofrece nada.
   */
  recuento_completo?: { hasta: number; automatico: boolean; elegibles: { user_id: string; nombre: string | null; renglones: number }[] };
  /**
   * `[ICR.13+13.F]` La firma del acta (D-FIRMA, Edgar 2026-12-08): el capitán del folio o Dirección, una sola firma. Opcional: una
   * API de antes de F no la manda, y entonces la pantalla no ofrece firmar.
   */
  firma?: Firma13;
  /** `[ICR.13+13.O15]` El cierre con su ajuste (sin el campo: servidor anterior, no se ofrece). */
  cierre?: Cierre13Estado;
  /**
   * ⭐ `[ICR.13+13.E14]` Recuentos que nadie del equipo puede hacer sin romper «quien contó algo no lo recuenta»: `candidatos`
   * son quienes lo contaron y podrían hacerlo con una excepción (vacío = ni así). Opcional: una API de antes no lo manda.
   */
  atoradas?: Atorada13[];
  /** ⭐ `[ICR.13+13.E14]` Las excepciones autorizadas: quién, a quién, cuándo y por qué. Nunca se esconden. */
  excepciones?: Excepcion13[];
  /** ⭐ `[ICR.13+13.E14]` Quien mira puede autorizar la excepción (supervisor del folio o capitán, con el folio contándose). */
  puede_autorizar_excepcion?: boolean;
  /**
   * `[ICR.RD3b]` Sólo en un folio de conteo y reconteo de diferencias (`null` en los demás; sin el campo: servidor anterior).
   */
  diferencias?: Diferencias13 | null;
  /** `[ICR.8E.19]` Lo que al recontar resultó ser otro producto. Opcional: un servidor anterior no lo manda. */
  corregidos?: ProductoCorregido13[];
  /** `[ICR.8E.9]` Lo que se agregó en un nivel ya cerrado. Opcional: un servidor anterior no lo manda. */
  agregados?: ProductoAgregado13[];
}

/** `[ICR.RD3b]` (D33) Los motivos por los que un producto pasa a Prevención y se queda como Kepler. */
export type MotivoPrevencion13 = 'reconteo_no_cuadra' | 'no_se_encontro' | 'sobrante' | 'corte' | 'sin_equivalencia';

/** `[ICR.RD3b]` Lo que el supervisor ve del reconteo de diferencias: su cierre, lo que pasó a Prevención y la calidad del conteo. */
export interface Diferencias13 {
  /** Quién cerró el reconteo y cuándo; `null` mientras sigue abierto. */
  corte: { en: string; user_id: string; nombre: string | null } | null;
  /** Quien mira puede cerrar el reconteo ahora. */
  puede_cortar: boolean;
  /** Por qué no puede, en palabras; `null` si puede o si ya se cerró. */
  no_corta: string | null;
  prevencion: { total: number; por_motivo: Partial<Record<MotivoPrevencion13, number>> };
  /** (D32) Por contador: ubicaciones que le recontaron y en cuántas coincidió. */
  calidad: { user_id: string; nombre: string | null; revisados: number; aciertos: number }[];
}

/** `[ICR.13+13.E14]` Una persona del folio por su nombre. */
export interface PersonaDelFolio13 {
  user_id: string;
  nombre: string | null;
}

/** `[ICR.13+13.E14]` Un recuento pendiente que nadie puede hacer sin excepción. ⛔ Sin cantidades. */
export interface Atorada13 {
  tarea_id: string;
  tipo: string;
  /** El producto y su ubicación (o el anaquel, en un barrido). */
  que: string | null;
  candidatos: PersonaDelFolio13[];
  autorizados: PersonaDelFolio13[];
}

/** `[ICR.13+13.E14]` Una excepción a «quien contó algo no lo recuenta», autorizada. */
export interface Excepcion13 {
  tarea_id: string;
  tipo: string;
  que: string | null;
  estado: string | null;
  user_id: string;
  nombre: string | null;
  por: string;
  por_nombre: string | null;
  motivo: string;
  en: string;
}

/** `[ICR.13+13.F]` Quién firmó el acta, o por qué esta persona todavía no puede firmarla (`motivo`, en palabras del piso). */
export interface Firma13 {
  firmada: boolean;
  firmado_por: string | null;
  firmado_en: string | null;
  como: 'capitan' | 'direccion' | null;
  puede_firmar: boolean;
  motivo: string | null;
  capitan: string | null;
  /** `[ICR.13+13.F.S]` Dirección puede cerrar un acta que NO cumple declarando por qué (las salvedades). */
  puede_firmar_con_salvedades: boolean;
  /** La firma se dio sobre un acta que no cumplía; `salvedades` dice por qué. */
  con_salvedades: boolean;
  salvedades: string | null;
}

/** `[ICR.13+13.O15]` El cierre con su ajuste, como lo ve el panel: después de la firma. */
export interface Cierre13Estado {
  cerrado: boolean;
  puede_cerrar: boolean;
  /** Por qué quien mira no puede cerrar todavía; `null` si puede o si ya está cerrado. */
  motivo: string | null;
  /** `[ICR.8E.33]` Sin el campo o `null`: sin cerrar, o cerrado sin lista de Prevención. */
  etapa?: EtapaDelCierre13 | null;
}

/** `[ICR.13+13.O15.3]` Cómo se cierra: sólo lo confirmado, o tal cual salió el inventario (Edgar, 2026-12-09). */
/**
 * ⭐ `[ICR.RD7]` Un producto que pasó a Prevención (`GET :id/trece/prevencion`). Las cantidades vienen `null` mientras
 * alguien todavía puede contar; con el recuento cerrado y sin tareas vivas, en `unidad` (la del producto en Kepler).
 */
export interface ProductoDePrevencion13 {
  item_id: string;
  motivo: MotivoPrevencion13;
  producto: string | null;
  sku: string | null;
  lugares: string[];
  unidad: string | null;
  contado: number | null;
  recontado: number | null;
  kepler: number | null;
  /** Lo recontado en una unidad sin equivalencia, tal cual se tecleó. */
  tal_cual: { cantidad: number; unidad: string }[] | null;
}

export interface Prevencion13 {
  cantidades: boolean;
  productos: ProductoDePrevencion13[];
}

/** `[ICR.8E.33]` En qué va un folio cerrado: Prevención sigue, terminó, o se le venció el plazo. */
export interface EtapaDelCierre13 {
  etapa: 'parcial' | 'finalizado' | 'vencido';
  abierta: boolean;
  total: number;
  contados: number;
  sin_rectificar: number;
  vence: string | null;
}

/** `[ICR.8E.33]` `inicial`: lo más caro sin confirmar pasa a Prevención y lo demás se ajusta (Edgar, 2026-12-27). */
export type ModoDeCierre13 = 'solo_confirmado' | 'tal_cual' | 'inicial';

/** `[ICR.13+13.O15]` Lo que devuelve el cierre: totales, sin la cantidad de ningún producto. */
export interface Cierre13 {
  folio: string;
  /** `ready_to_reconcile` cuando es una simulación (`[O15.3]`): no cambió nada. */
  status: 'reconciled' | 'ready_to_reconcile';
  /** Productos confirmados que mueven Kepler. */
  ajustan: number;
  confirmados: number;
  /** Productos con diferencia que se quedan como Kepler. */
  salvedades: number;
  por_clase: Record<string, number>;
  /** Neto del ajuste a costo, sin IVA. */
  neto_sin_iva: number;
  sin_costo: number;
  terceros_releidos: { con_bodega: number; tal_cual: number; ambiguos: number };
  /** `[O15.3]` Opcionales: una API de antes no los manda. */
  modo?: ModoDeCierre13;
  simulado?: boolean;
  /** `[ICR.8E.33]` Sólo en el modo «inicial». `parte`: de 0 a 1. */
  inicial?: { a_prevencion: number; a_prevencion_sin_iva: number; parte: number; parte_de: 'respuesta' | 'decision'; a_cero: number };
  /** La lista de Prevención que creó el cierre, o por qué no se creó. No viene en una simulación. */
  seguimiento?: { estado: 'sembrada' | 'ya_estaba' } | { estado: 'sin_sembrar'; motivo: string };
  /** Lo que mueve Kepler por clase (D = a cero en «tal cual»): productos y neto a costo, sin IVA. */
  mueven_por_clase?: Record<string, { productos: number; neto_sin_iva: number; sin_costo: number }>;
  venta_tras_corte?: { medida: boolean; ultimo_ticket: string | null };
}

/** `[ICR.13+13.RC]` La respuesta de ordenar un recuento completo. */
export interface OrdenDeRecuento13 {
  ordenado: true;
  user_id: string;
  motor: 'al_dia' | 'NO_MEDIDO';
}

export interface Teorico13 {
  product_id: string;
  renglones: { item_id: string; sku: string | null; esperado: number; unidad: string | null }[];
  aviso: string;
  soltadas: number;
}

/** `[ICR.13+13.O6.C3]` El 403 del supervisor de un 13+13 en una pantalla que revela el teórico de su folio. */
export const CODIGO_SUPERVISOR_DEL_13_13 = 'SUPERVISOR_CIEGO_DEL_13_13' as const;
/** El método del folio 13+13 (`inventory_counts.method`). */
export const METODO_13_13 = 'trece_mas_trece' as const;

@Injectable({ providedIn: 'root' })
export class TreceMasTreceApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/commercial/inventory/counts`;

  /** Los folios 13+13 donde recuento (recontador de fuera, supervisor del folio o contador que ya terminó lo suyo). */
  misFolios(): Observable<FolioDondeRecuento[]> {
    return this.http.get<FolioDondeRecuento[]>(`${this.base}/trece/mios`);
  }

  siguiente(countId: string): Observable<Siguiente13> {
    return this.http.post<Siguiente13>(`${this.base}/${countId}/trece/recuento/siguiente`, {});
  }

  hacer(countId: string, tareaId: string, dto: HacerRecuento13): Observable<Hecho13> {
    return this.http.post<Hecho13>(`${this.base}/${countId}/trece/recuento/${tareaId}/hacer`, dto);
  }

  soltar(countId: string, tareaId: string): Observable<{ soltada: true; tarea_id: string }> {
    return this.http.post<{ soltada: true; tarea_id: string }>(`${this.base}/${countId}/trece/recuento/${tareaId}/soltar`, {});
  }

  estado(countId: string): Observable<Estado13> {
    return this.http.get<Estado13>(`${this.base}/${countId}/trece/estado`);
  }

  /** ⭐ `[ICR.RD7]` Lo que pasó a Prevención, producto por producto. Se pide al abrir un motivo, no en cada refresco. */
  prevencion(countId: string): Observable<Prevencion13> {
    return this.http.get<Prevencion13>(`${this.base}/${countId}/trece/prevencion`);
  }

  /** `[ICR.13+13.RC]` El supervisor del folio ordena recontar TODO lo que contó una persona (la muestra que tuviera se cancela). */
  recuentoCompleto(countId: string, userId: string): Observable<OrdenDeRecuento13> {
    return this.http.post<OrdenDeRecuento13>(`${this.base}/${countId}/trece/recuento-completo`, { user_id: userId });
  }

  /** `[ICR.13+13.F]` Firma el acta: el servidor la recalcula al firmar; el folio deja de contarse. No ajusta existencias. */
  /**
   * `[ICR.13+13.O15]` Cerrar el folio con su ajuste (Dirección o `RECONCILIAR`). `[O15.3]` `modo`: sólo lo confirmado
   * o tal cual; `simular` responde lo mismo sin escribir nada.
   */
  cerrar(countId: string, modo: ModoDeCierre13, simular = false): Observable<Cierre13> {
    return this.http.post<Cierre13>(`${this.base}/${countId}/trece/cerrar`, simular ? { modo, simular: true } : { modo });
  }

  /**
   * `[ICR.RD2]` (D33) Cerrar el reconteo de diferencias: lo que no se recontó pasa a Prevención y se queda como Kepler. Un
   * supervisor del folio o el capitán, con todos los anaqueles cerrados; una sola vez.
   */
  cerrarReconteo(countId: string): Observable<{ cortado: true; en: string; motor: string }> {
    return this.http.post<{ cortado: true; en: string; motor: string }>(`${this.base}/${countId}/trece/reconteo/corte`, {});
  }

  firmarActa(countId: string, salvedades?: string): Observable<Firma13> {
    // `[ICR.13+13.F.S]` Con `salvedades`, sólo Dirección, y sólo sobre un acta que no cumple; el servidor exige al menos 10 caracteres.
    return this.http.post<Firma13>(`${this.base}/${countId}/trece/acta/firmar`, salvedades ? { salvedades } : {});
  }

  /**
   * `[ICR.13+13.E14]` Autoriza que `userId`, que contó eso, haga ESE recuento porque nadie más puede. El servidor lo vuelve a
   * medir con el folio bloqueado (409 si ya hay quien lo haga o si la tarea ya no espera).
   */
  autorizarExcepcion(countId: string, tareaId: string, userId: string): Observable<Excepcion13> {
    return this.http.post<Excepcion13>(`${this.base}/${countId}/trece/recuento/${tareaId}/excepcion`, { persona: userId });
  }

  /** `[ICR.8E.9]` Agrega un producto que se saltaron en un nivel ya cerrado. Repetir el mismo `envio` no lo duplica. */
  agregarFaltante(countId: string, dto: { nivel: string; product_id: string; cantidad: number; unidad?: string; motivo: string; envio: string }) {
    return this.http.post<{ agregados: ProductoAgregado13[]; motor: 'al_dia' | 'NO_MEDIDO'; repetido: boolean }>(`${this.base}/${countId}/trece/faltante`, dto);
  }

  /** `[ICR.8E.23]` Aparta un producto dudoso con motivo (el cierre no lo ajusta: pasa a Prevención), o lo regresa. */
  apartar(countId: string, productId: string, motivo: string | null): Observable<Apartado13[]> {
    return this.http.post<Apartado13[]>(`${this.base}/${countId}/trece/apartar`, motivo === null ? { product_id: productId, quitar: true } : { product_id: productId, motivo });
  }

  /** ⛔ Deja huella antes de responder: quien lo ve ya no puede recontar ese producto. */
  teorico(countId: string, productId: string): Observable<Teorico13> {
    return this.http.post<Teorico13>(`${this.base}/${countId}/trece/teorico`, { product_id: productId, source: 'pantalla/supervisor-13+13' });
  }
}
