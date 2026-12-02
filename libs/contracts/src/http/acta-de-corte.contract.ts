/**
 * `[ICR.Z0.4]` — **El acta de corte de un inventario físico TOTAL** (etapa 3 del plan
 * `FASE_ICR_PLAN_CUADRE_A_CERO.md`): contra qué cifra se compara lo contado y qué documentos quedan
 * fuera, para que ninguno se cuente dos veces ni se pierda.
 *
 * Lo arma `leerActaDeCorte` (`libs/commercial/.../acta-de-corte.ts`) sobre
 * `analytics.v_inventory_cut_documents`; lo publica `GET commercial/inventory/counts/:id/cut-act`
 * y lo imprime `database/scripts/icr/acta-de-corte.js`. Mismo primitivo para los dos (ADR-056).
 *
 * ⛔ Cada sección dice si se pudo medir (`medido`). Una sección que falló NO es una sección vacía:
 * «sin tránsito» y «no se pudo leer el tránsito» son cosas distintas (regla 11).
 */

/** Clase de documento que mueve inventario (columna `doc_class` de la vista). */
export type ClaseDocumentoCorte =
  | 'venta'
  | 'recepcion_compra'
  | 'traspaso_salida'
  | 'traspaso_entrada'
  | 'devolucion_de_cliente'
  | 'devolucion_a_proveedor'
  | 'ajuste'
  | 'inventario_fisico'
  | 'carga_ruta'
  | 'embarque';

/** Una sección del acta: medida (con filas, que pueden ser cero) o NO MEDIDA (con el motivo). */
export type SeccionActa<T> = { medido: true; filas: T[] } | { medido: false; error: string };

/** Sección 0 · qué tan fresco está el ODS de la sucursal al generar el acta. */
export interface FrescuraActa {
  /** Captura más reciente vista de la sucursal (últimos 3 días), hora local `YYYY-MM-DD HH:MM`. */
  ultima_captura_vista: string | null;
  ultima_venta_vista: string | null;
  /** Documentos capturados desde el corte. 0 = «primero después» todavía no existe o no llegó. */
  documentos_despues_del_corte: number;
}

/** Sección 1 · último documento antes del corte y primero después, por tipo y caja/serie. */
export interface AntesDespuesActa {
  doc_class: ClaseDocumentoCorte | string;
  /** `U-D-10`, `X-A-40`… */
  doc_type: string;
  /** Caja (venta POS) o serie del documento. */
  serie: number;
  antes_doc: string | null;
  antes_fecha: string | null;
  antes_captura: string | null;
  despues_doc: string | null;
  despues_fecha: string | null;
  despues_captura: string | null;
  /** Documentos capturados en el MISMO minuto del corte: hay que decidir a mano de qué lado van. */
  en_el_minuto_del_corte: number;
}

/** Sección 2 · tránsito al corte: embarques entre sucursales sin recepción viva antes del corte. */
export interface TransitoActa {
  sentido: 'entrante' | 'saliente';
  origen: string;
  destino: string | null;
  embarque: string;
  fecha_doc: string | null;
  capturado: string | null;
  recepciones_vivas: number | null;
  recepcion_folio: string | null;
  /** Con fecha = se recibió DESPUÉS del corte. */
  recepcion_capturada: string | null;
}

/** Sección 3 · documentos con fecha anterior al día del corte, capturados después. */
export interface TardioActa {
  doc_class: ClaseDocumentoCorte | string;
  doc_label: string;
  fecha_doc: string | null;
  capturado: string | null;
  direction: 'entrada' | 'salida' | string;
}

/** El acta completa. */
export interface ActaDeCorte {
  /** Clave de Kepler de la sucursal (`04`). */
  kepler_code: string;
  /** Hora de corte en hora LOCAL de la sucursal, `YYYY-MM-DD HH:MM` (precisión de minuto, como Kepler). */
  corte: string;
  /** Ventana de búsqueda hacia atrás, en días. */
  ventana_dias: number;
  frescura: SeccionActa<FrescuraActa>;
  antes_despues: SeccionActa<AntesDespuesActa>;
  transito: SeccionActa<TransitoActa>;
  tardios: SeccionActa<TardioActa>;
}

/** Orden y nombre de cada clase en el acta. */
export const CLASES_ACTA_DE_CORTE: ReadonlyArray<readonly [ClaseDocumentoCorte, string]> = [
  ['venta', 'Venta POS (por caja = serie)'],
  ['recepcion_compra', 'Recepción de compra (orden de entrada)'],
  ['traspaso_salida', 'Traspaso de salida (embarque a otra sucursal)'],
  ['traspaso_entrada', 'Traspaso de entrada (recepción de traspaso)'],
  ['devolucion_de_cliente', 'Devolución de cliente (nota de crédito)'],
  ['devolucion_a_proveedor', 'Devolución a proveedor'],
  ['ajuste', 'Ajuste de inventario (entrada / salida)'],
  ['inventario_fisico', 'Inventario físico (sobrante / faltante)'],
  ['carga_ruta', 'Carga a camioneta de ruta'],
  ['embarque', 'Embarque a cliente u otro destino'],
];

/** El acta de un FOLIO: el acta más el folio, su capitán y de dónde salió la hora de corte. */
export interface ActaDeCorteDelFolio extends ActaDeCorte {
  count_id: string;
  folio: string;
  warehouse_code: string;
  warehouse_name: string | null;
  /** Instante exacto del corte (ISO, UTC). */
  cut_at: string;
  /**
   * `corte` = el folio guardó su hora de corte al abrirse (`cut_at`).
   * `apertura` = folio anterior a `[ICR.Z0.4]`: se usa `started_at` y se DECLARA.
   */
  corte_origen: 'corte' | 'apertura';
  captain_user_id: string | null;
  captain_name: string | null;
}
