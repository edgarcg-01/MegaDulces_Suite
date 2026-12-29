/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — Contrato de **«Ajuste y exportación»** de un inventario físico TOTAL
 * (etapa 7 del plan `FASE_ICR_PLAN_CUADRE_A_CERO.md`).
 *
 * Un folio `full` reconciliado produce hasta TRES lotes, cada uno un documento de Kepler:
 *   · `folio` · `N-A-30` (entrada inventario físico): sobrantes y negativos que suben a lo contado.
 *   · `folio` · `N-D-30` (salida inventario físico): faltantes y lo que «pasa a cero».
 *   · `negativos_fuera_del_folio` · `N-A-30`: negativos del libro que el folio no tenía (a1).
 * La cantidad se calcula contra la FOTO del corte (`conteo − foto`, K2), nunca contra el Kepler vivo.
 *
 * ⛔ Todo importe es a COSTO NETO de Kepler, **SIN IVA**. Un renglón sin costo coherente lleva
 * `costo_unitario: null` y `importe_sin_iva: null`: se DECLARA, nunca vale $0 y no se suma.
 * ⛔ Toda cantidad está en la **unidad base de Kepler** (`unidad` del renglón).
 */

/**
 * `seguimiento` (`[ICR.SEG.5]`): las rectificaciones de Prevención después del inventario, producto por producto,
 * contra lo que Kepler tenía al recontar. No las produce el cálculo del cierre: sus lotes los arma el seguimiento.
 */
/**
 * `complemento` (`[ICR.13+13.O15.4]`): en un 13+13 ya cerrado, lo que el cierre dejó como Kepler y Dirección manda a lo
 * contado después («salida a cero y entrada con lo contado», Edgar 2026-12-18). Un solo par vivo por folio, fechado al corte.
 */
/**
 * `prevencion` (`[ICR.8E.44]`): la rectificación de lo que revisó Prevención en un folio que cerró con «salida de todo y
 * entrada de lo contado» (Edgar, 2026-12-29): salida de lo viejo y entrada de lo rectificado, sólo de lo que cambió. Se arma
 * sola cuando terminan su lista; con su acuse se cierra el inventario.
 */
export type AjusteSeccion = 'folio' | 'negativos_fuera_del_folio' | 'seguimiento' | 'complemento' | 'prevencion';
/**
 * `[ICR.8E.34]` Cómo se escribe el ajuste: sólo la `diferencia` (folios cerrados antes del 2026-12-28), o
 * `salida_y_entrada`: sale todo lo que Kepler tenía al corte y entra lo contado.
 */
export type AjusteForma = 'diferencia' | 'salida_y_entrada';
export type AjusteDocumento = 'N-A-30' | 'N-D-30';
export type AjusteLoteEstado = 'generado' | 'exportado' | 'acusado' | 'contraajustado';

/**
 * De dónde sale el renglón:
 *  · `sobrante` / `faltante` — contado contra foto.
 *  · `no_contado_pasa_a_cero` — en el folio, sin captura, foto > 0: sale todo lo de la foto.
 *  · `negativo_no_contado` — en el folio, sin captura, foto < 0: sube a 0 (a2).
 *  · `negativo_aplastado_no_contado` / `negativo_aplastado_contado` — foto 0 porque la siembra
 *    aplastó un negativo (a3 / a5): se suma |libro al generar|.
 *  · `negativo_fuera_del_folio` — el libro lo tiene negativo y el folio no lo tenía (a1).
 *  · `salida_total` / `entrada_del_cierre` — `[ICR.8E.34]` un folio que sale completo: lo que Kepler tenía al corte y lo contado.
 *  · `salida_de_lo_viejo` / `entrada_de_prevencion` — `[ICR.8E.44]` la rectificación: lo que había con el primer conteo y lo que
 *    contó Prevención. En los dos renglones `foto` es lo viejo y `contado` lo rectificado.
 */
export type AjusteCaso =
  | 'sobrante'
  | 'faltante'
  | 'no_contado_pasa_a_cero'
  | 'negativo_no_contado'
  | 'negativo_aplastado_no_contado'
  | 'negativo_aplastado_contado'
  | 'negativo_fuera_del_folio'
  | 'salida_total'
  | 'entrada_del_cierre'
  | 'salida_de_lo_viejo'
  | 'entrada_de_prevencion';

/**
 * `foto` = la del corte; `libro_al_generar` = el libro de Kepler cuando se generó el lote (NO es foto).
 * `recuento_menos_kepler_al_recontar` (sección `seguimiento`): en el renglón, `foto` es lo que Kepler tenía al recontar y
 * `contado` lo que la sucursal encontró; la cantidad es su diferencia, ya con las ventas posteriores al corte.
 * `cierre` (`[ICR.8E.34]`): lo que dejó el cierre del folio para ese producto. `cierre_y_movimientos` (`[ICR.8E.44]`): eso más lo que
 * se movió en Kepler hasta que lo recontaron. `recuento`: lo que contó Prevención, completo.
 */
export type AjusteFuenteCantidad =
  | 'foto' | 'foto_y_libro_al_generar' | 'libro_al_generar' | 'recuento_menos_kepler_al_recontar' | 'cierre' | 'cierre_y_movimientos' | 'recuento';

export interface AjusteRenglon {
  renglon: number;
  product_id: string | null;
  sku: string;
  nombre: string | null;
  /** Unidad base de Kepler en que está `cantidad`. */
  unidad: string;
  caso: AjusteCaso;
  foto: number | null;
  contado: number | null;
  libro_al_generar: number | null;
  fuente_cantidad: AjusteFuenteCantidad;
  /** Siempre > 0; el signo lo da el documento. */
  cantidad: number;
  /** Costo neto unitario SIN IVA. `null` = sin costo coherente (declarado). */
  costo_unitario: number | null;
  costo_fuente: string | null;
  costo_veredicto: string | null;
  /** `cantidad × costo_unitario`, SIN IVA. `null` si no hay costo. */
  importe_sin_iva: number | null;
}

export interface AjusteLote {
  id: string | null;
  seccion: AjusteSeccion;
  documento: AjusteDocumento;
  /** Nombre del documento como lo nombra `kepler_ods.kdmm`. */
  documento_nombre: string;
  estado: AjusteLoteEstado | 'sin_generar';
  fecha_documento: string;
  huella: string;
  renglones: number;
  cantidad_total: number;
  importe_sin_iva: number;
  renglones_sin_costo: number;
  via: 'archivo' | 'escritor' | null;
  exportado_at: string | null;
  exportado_por: string | null;
  kepler_folio: string | null;
  acusado_at: string | null;
  acusado_por: string | null;
  contraajuste_de: string | null;
  /** El lote guardado ya no coincide con lo que da el cálculo de hoy (sólo se dice; no se toca). */
  difiere_del_calculo: boolean;
  detalle?: AjusteRenglon[];
}

/**
 * `[ICR.Z7]` La ACCIÓN de una causa del catálogo `commercial.inventory_variance_causes` (columna
 * `accion`, agente D) que saca el renglón del ajuste: la diferencia se explica con un documento que
 * falta CAPTURAR en Kepler (traspaso o recepción sin capturar), no con un ajuste de inventario.
 */
export const ACCION_CAUSA_CAPTURAR_DOCUMENTO = 'capturar_documento';

/**
 * ⛔ `[ICR.Z.PRUEBA]` La marca de los lotes de un **folio de prueba por anaqueles**: se muestran para
 * ensayar el proceso, pero NO se exportan ni se capturan en Kepler (el servidor lo niega con
 * `409 FOLIO_DE_PRUEBA`). UNA constante para la pantalla, el informe y el error.
 */
export const MARCA_FOLIO_DE_PRUEBA = 'PRUEBA — no capturar en Kepler';
/** `[ICR.Z.PRUEBA]` El código del 409 con que se niega la salida a Kepler de un folio de prueba. */
export const CODIGO_FOLIO_DE_PRUEBA = 'FOLIO_DE_PRUEBA';

/** Un renglón que NO va a la N-A-30/N-D-30: se resuelve capturando el documento en Kepler. */
export interface AjustePorCapturar {
  sku: string;
  nombre: string | null;
  unidad: string;
  /** `contado − foto` con signo, en la unidad base de Kepler. */
  diferencia: number;
  causa: string;
  causa_nombre: string | null;
}

/** Un documento del corte que puede explicar la diferencia (`analytics.v_inventory_cut_documents`). */
export interface AjusteDocumentoCandidato {
  tipo: string;
  serie: string | null;
  folio: string;
  clase: string;
  capturado: string | null;
  fecha_documento: string | null;
  contraparte: string | null;
}

/**
 * `[ICR.Z7]` El CONTROL: en un folio cerrado con cuadre a cero la cantidad sale de
 * `inventory_count_items.adjustment_qty` (UNA sola fuente, la del cierre); el cálculo propio
 * contra la foto sólo la verifica. Si difieren, el lote NO se genera (409 `AJUSTE_CONTROL_DIFIERE`).
 */
export interface AjusteControlDifiere {
  sku: string;
  /** `adjustment_qty` del renglón; `null` = el cierre no lo dejó. */
  ajuste_del_cierre: number | null;
  /** Lo que da `contado − foto` con la acción de su causa. */
  control: number;
}

export interface AjusteBloqueo {
  sku: string;
  motivo: string;
}

export interface AjusteEscritorEstado {
  /** ⛔ Nace apagado. Encenderlo lo decide Edgar (fila en `kepler_push_switch` + variable). */
  puede_escribir: boolean;
  interruptor_sucursal: boolean | null;
  variable_de_entorno: boolean;
  motivos: string[];
}

export interface AjusteResumen {
  count_id: string;
  folio: string;
  tipo: string;
  estado_folio: string;
  kepler_code: string | null;
  fecha_corte: string;
  /** `created_at` = el folio todavía no tiene hora de corte propia: se usa su apertura y se declara. */
  fecha_corte_fuente: 'cut_at' | 'created_at';
  fecha_documento: string;
  /** La foto trae negativos (siembra sin piso): a1/a3/a5 no se calculan contra el libro. */
  siembra_con_negativos: boolean;
  /** ¿Se pudo leer el libro de Kepler (`analytics.v_inventory_count_book`)? Si no, a1 NO está medido. */
  libro_medido: boolean;
  bruto: { entradas_sin_iva: number; salidas_sin_iva: number };
  neto_sin_iva: number;
  renglones_sin_costo: number;
  lotes: AjusteLote[];
  /**
   * `[ICR.SEG.7]` Los lotes de las rectificaciones de Prevención (sección `seguimiento`), aparte del cierre: no suman
   * al bruto, al neto ni a «falta». Se exportan (eso los congela y les pone la fecha del día) y se acusan igual que los
   * del cierre. Opcional: una API anterior no lo manda.
   */
  seguimiento?: AjusteLote[];
  /**
   * `[ICR.13+13.O15.4]` Los lotes del complemento «todo a lo contado» (sección `complemento`), aparte del cierre: no suman
   * al bruto ni al neto del cierre, pero sí a «falta» (se exportan y se acusan). Opcional: una API anterior no lo manda.
   */
  complemento?: AjusteLote[];
  /** `[ICR.13+13.O15.4]` ¿Este folio admite el complemento? (13+13 cerrado, no de prueba). Opcional como el anterior. */
  complemento_disponible?: boolean;
  bloqueos: AjusteBloqueo[];
  /** `adjustment_qty` = folio cerrado con cuadre a cero (manda el cierre); `calculo` = folio viejo. */
  fuente_del_ajuste: 'adjustment_qty' | 'calculo';
  control_difiere: AjusteControlDifiere[];
  /** Renglones cuya causa tiene la acción «capturar el documento»: fuera de los lotes. */
  se_resuelve_capturando: AjustePorCapturar[];
  /**
   * Documentos de traspaso en camino al corte (hacia o desde la sucursal). ⚠️ Son CANDIDATOS del folio,
   * no del SKU: la vista no lee los renglones (kdm2). `null` = la vista no existe en esta base.
   */
  documentos_candidatos: AjusteDocumentoCandidato[] | null;
  /** ¿El catálogo de causas trae la columna `accion`? Si no, el filtro NO se aplicó (declarado). */
  filtro_por_accion_medido: boolean;
  declarado: string[];
  escritor: AjusteEscritorEstado;
  /** «Hasta el acuse el inventario no está terminado»: todos los lotes vivos acusados y nada pendiente. */
  terminado: boolean;
  /** `[ICR.8E.33]` El folio cerró con su ajuste inicial: falta lo que revise Prevención. Ausente en un servidor anterior. */
  ajuste_inicial?: boolean;
  falta: string[];
  /** `[ICR.8E.34]` Ausente en un servidor anterior: se lee como `diferencia`. */
  forma?: AjusteForma;
  /**
   * `[ICR.8E.44]` Lo que entró con su primer conteo y todavía revisa Prevención. `sin_iva` es lo que entró menos lo que salió de
   * esos productos: no se da por bueno, así que `neto_sin_iva` NO lo cuenta y la pantalla lo dice aparte. A costo SIN IVA; lo que
   * no tiene costo no se suma.
   */
  espera_a_prevencion?: { productos: number; sin_iva: number };
  /** `[ICR.8E.34]` Lo que movió el cierre, sin lo de Prevención, a costo SIN IVA. Sólo con `salida_y_entrada`. */
  neto_del_cierre_sin_iva?: number;
  /**
   * `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: sus lotes llevan `MARCA_FOLIO_DE_PRUEBA` y no se
   * exportan (409). Opcional: un servidor anterior no lo manda (se lee como «no es de prueba»).
   */
  es_prueba?: boolean;
}

export interface AjusteGenerarRespuesta {
  resumen: AjusteResumen;
  creados: number;
  actualizados: number;
  sin_cambio: number;
  /** Lotes ya exportados cuyo cálculo cambió: no se tocan; se corrigen con contraajuste. */
  requieren_contraajuste: string[];
}

/** `[ICR.13+13.O15.4]` Lo que pide quien genera el complemento. `simular: true` calcula y no escribe nada. */
export interface AjusteComplementoDto {
  simular?: boolean;
}

/** `[ICR.13+13.O15.4]` El complemento calculado (y guardado, si no fue simulación). */
export interface AjusteComplementoRespuesta {
  simulado: boolean;
  /** Los lotes como quedarían (simulación) o como quedaron. */
  lotes: AjusteLote[];
  /** Cuántos productos entran, por clase del cierre. */
  por_clase: Record<string, number>;
  /** Cuántos se quedan fuera, por clase (U y N los revisa Prevención). */
  fuera: Record<string, number>;
  /** Renglones cuya clase del cierre ya no coincide con el modelo de hoy: con uno solo, no se genera nada. */
  bloqueos: AjusteBloqueo[];
  declarado: string[];
  creados: number;
  actualizados: number;
  sin_cambio: number;
  resumen: AjusteResumen;
}

export interface AjusteArchivo {
  nombre: string;
  tipo: 'text/csv';
  contenido: string;
}

export interface AjusteExportarRespuesta {
  lote: AjusteLote;
  archivo: AjusteArchivo;
}

export interface AjusteAcuseDto {
  kepler_folio: string;
  notas?: string;
}

export interface AjusteContraajusteDto {
  motivo: string;
}
