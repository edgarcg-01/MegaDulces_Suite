import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { ConfirmarRenglonDto } from './ligar-renglon';
import type { AvisoSucursal, DevueltasResumen, EntradasSinOcResumen, ExpedienteConteos, ExpedienteHallazgo, ExpedienteResumenFila, FacturaCompartidaLiga, IdentificacionEntrada, IdentificarLectura, LigaCompartidaCreada, LigaCompartidaDeshecha, MismaFactura, MismaFacturaDuplicado, ReceiptExpediente, SegundaLecturaResumen } from '@megadulces/contracts';

/**
 * CC (extensión) — cliente de Comprobantes de Orden de Entrada (proyecto Compras).
 * Lista las órdenes de entrada de Kepler (X-A-40) y les adjunta la remisión/factura
 * del proveedor (**sólo PDF** desde 2026-08-27) con OCR. No escribe a Kepler. Backend en `libs/finance`
 * (las evidencias viven en el schema `finance`), ruta `/finance/goods-receipts`.
 */

export type ProofStatus = 'recibido' | 'validado' | 'rechazado';

export interface EntradaRow {
  /** `[RE.35.5]` Veredicto del expediente de la fila (null si ya se decidió). */
  expediente?: ExpedienteResumenFila | null;
  sucursal: string;
  folio: string;
  receipt_date: string | null;
  proveedor_code: string | null;
  proveedor_nombre: string | null;
  proveedor_rfc: string | null;
  oc_folio: string | null;
  /**
   * `[PQ.81]` El folio de la ORDEN DE ENTRADA (X-A-40) de la que viene esta entrada. `folio` es el de
   * la aplicación (X-A-20): Kepler los numera aparte y casi nunca coinciden. Ausente = API anterior.
   */
  orden_entrada_folio?: string | null;
  concepto: string | null;
  source_branch: string | null; // md_* = Kepler, wincaja_* = Wincaja (define el set de docs requeridos)
  monto: number;
  deposits: number;
  /** `[RE.86]` Ligada con motivo a una factura compartida: su documento es la factura de otra entrada. */
  factura_compartida?: boolean;
  /** `[RE.87]` El proveedor es la propia empresa: movimiento interno, no lleva factura. */
  interna?: boolean;
  deposit_id: string | null;
  deposit_status: ProofStatus | null;
  monto_match: boolean;
  /** `[RE.43]` Sólo en `/match`: por qué salió — nuestro folio, el del proveedor (`referencia`) o el importe. */
  match_via?: 'folio' | 'referencia' | 'sufijo' | 'monto' | null;
  /** `[RE.43]` El folio del proveedor como lo capturó Kepler (`30-0666`: plaza + folio). */
  referencia?: string | null;
  /**
   * `[RE.25]` — **el cuadre del DOCUMENTO**: importe Y proveedor, no sólo el importe.
   *   `cuadra`        → los dos concuerdan; no necesita ojo humano.
   *   `revisar`       → algo no concuerda; `cuadre_motivo` dice qué.
   *   `sin_datos`     → el OCR no leyó nada comparable: se re-escanea, no se revisa.
   *   `sin_evidencia` → todavía no hay remisión adjunta.
   * `prov_score` es el parecido de nombres 0..1 y `prov_rfc_match` sólo CORROBORA (el RFC
   * acierta el 49%: Kepler lo trae en la mitad de las entradas y viene sucio de los dos lados).
   */
  cuadre: 'cuadra' | 'revisar' | 'sin_datos' | 'sin_evidencia' | null;
  cuadre_motivo: string | null;
  prov_score: number | null;
  prov_rfc_match: boolean | null;
  /** ¿El paquete trae NUESTRA hoja interna? Informa, no decide el cuadre. */
  paquete_ok: boolean | null;
  /**
   * `[RE.26]` El folio impreso en NUESTRA hoja interna, crudo (`XA2001-0000353`), y si es el de
   * esta entrada. Detecta la evidencia pegada a la orden equivocada. `null` = no se pudo
   * comparar (no vino la hoja, o el OCR no le leyó folio) — que no es `false`.
   */
  folio_interno: string | null;
  folio_interno_ok: boolean | null;
  /** fecha capturada adelante de hoy: el renglón se ordena como si fuera de hoy y se marca */
  fecha_futura: boolean;
  /**
   * `[RE.1]` — cuándo se debe. `fecha_vence` la dice el ERP (`c18`); **no se deriva** de
   * `condicion_pago`, porque "30 días" en Kepler es un mes de calendario y da 31 o 28 según el
   * mes de origen. `dias_para_vencer` negativo = ya venció. `dias_credito` puede venir negativo
   * en un puñado de documentos: es calidad de dato del ERP, no un plazo.
   */
  fecha_vence?: string | null;
  condicion_pago?: string | null;
  dias_credito?: number | null;
  dias_para_vencer?: number | null;
  // RE.13.0 — los dos relojes del proceso + el veredicto de atraso ya resuelto por el server.
  /** días desde la recepción, acotados a hoy (una fecha futura cuenta 0, no negativo). */
  dias: number;
  /** días que la evidencia lleva esperando decisión (null si no hay evidencia). */
  dias_espera: number | null;
  /** pasó el SLA que le aplica: captura si no tiene evidencia, revisión si la tiene. */
  atrasada: boolean;
  /** |factura − entrada| de la última evidencia (null si no hay OCR con importe). */
  discrepancy_amount: number | null;
  // RE.13.2 — quién subió (segregación de funciones: el revisor no valida lo propio) y por
  // qué se devolvió (la sucursal lo necesita en su worklist).
  deposit_by: string | null;
  motivo_rechazo: string | null;
  motivo_codigo: string | null;
  // RE.14.3 — la MISMA recepción está capturada dos veces: en el Kepler de la sucursal y en el
  // de oficinas (9.95, sucursal '00'). `origen` dice de qué servidor salió esta fila; los
  // `gemela_*` describen la otra copia, cuando la hay.
  origen?: 'sucursal' | 'oficinas';
  /** folio con el que oficinas capturó la misma recepción (null si no está apareada). */
  gemela_folio: string | null;
  gemela_date: string | null;
  gemela_monto: number | null;
  /** oficinas − sucursal: la diferencia entre nuestras dos capturas, no con el proveedor. */
  gemela_delta: number | null;
  gemela_regla: string | null;
  gemela_score: number | null;
  // RE.20.3 — sólo vienen con `estado=descartada`: por qué esta entrada salió del proceso.
  // Una descartada sin el porqué a la vista es una fila que desapareció sin explicación.
  descarte_motivo?: string | null;
  descarte_nota?: string | null;
  descarte_por?: string | null;
  descarte_at?: string | null;
  // RE.20.1 — sólo con `lente=dinero`: lo que absorbió de Compras 360. `factura` es `monto` con
  // el nombre que usa la pregunta contable; `neto` = factura − ajuste ligado.
  vale_folio?: string | null;
  factura?: number;
  ajuste?: number;
  n_ajuste?: number;
  /** El ajuste partido: 3 de cada 4 son beneficio negociado, no un problema. */
  ajuste_comercial?: number;
  ajuste_operativo?: number;
  neto?: number;
  /**
   * `[DM.19]` — **de qué PLAZA es la compra.** ⚠️ No confundir con `origen`, que dice en qué
   * servidor se capturó (`oficinas` | `sucursal`). Son dos preguntas distintas.
   *
   * Lo dice el propio Kepler (`kdm1.c12` = centro de compra, catálogo `kdxv`). En la sucursal
   * `00` sólo 2,267 de 9,326 órdenes son del CEDIS: 5,820 por $219,380,811 son de otras siete
   * plazas. `plaza_nombre` llega `null` cuando el ERP nombra la plaza pero la evidencia no
   * alcanza para resolverla — ahí se muestra `plaza_centro`, que es lo que el ERP escribió.
   */
  plaza_veredicto?: 'propio' | 'otra_plaza' | 'otra_plaza_sin_nombre' | 'sin_centro'
    | 'centro_no_dice_plaza' | 'centro_fuera_de_catalogo' | 'sucursal_sin_centro_propio'
    | 'sin_dato_kepler' | null;
  plaza_nombre?: string | null;
  plaza_centro?: string | null;
  plaza_centro_code?: string | null;
  /** Segundo testigo: la plaza que declara la referencia del proveedor (`c11`). Coincide 99.7%. */
  plaza_testigo?: string | null;
  plaza_concuerdan?: boolean | null;
}

/** RE.14.3 — un par de la misma recepción capturada dos veces, con los dos lados a la vista. */
export interface TwinPair {
  cedis_folio: string;
  sucursal: string;
  folio: string;
  suc_date: string | null;
  cedis_date: string | null;
  suc_monto: number | null;
  cedis_monto: number | null;
  suc_prov: string | null;
  cedis_prov: string | null;
  delta_monto: number | null;
  delta_dias: number | null;
  match_rule: string | null;
  match_score: number | null;
  status: 'propuesto' | 'auto' | 'confirmado' | 'rechazado';
  decided_by: string | null;
  decided_at: string | null;
  // RE.17.3 — cuántos renglones tiene cada lado. Es la señal que decide de un vistazo: la copia
  // de sucursal lista productos (12–20) y la de oficinas suele traer uno de concepto.
  suc_lineas: number | null;
  cedis_lineas: number | null;
}

/** RE.17.3 — los renglones de un lado del par (los de Kepler, no los del OCR). */
export interface TwinSideLines {
  sucursal: string;
  folio: string;
  lineas: EntradaLinea[];
}

export interface TwinLines {
  sucursal: TwinSideLines;
  oficinas: TwinSideLines;
}

/** RE.14.6 — lo que encontró una corrida del motor de apareo. */
export interface TwinScanResult {
  nuevas: number;
  marcadas: number;
  propuestas: number;
  obsoletas: number;
  ms: number;
}

export interface TwinsReport {
  rows: TwinPair[];
  /** `monto_propuesto` = lo que hoy se cuenta dos veces por falta de dictamen. */
  kpis: { propuestos: number; vigentes: number; monto_propuesto: number };
  total: number;
  alcance?: EntradasAlcance;
}

/** RE.13.2 — una decisión en la cadena del expediente. */
export interface ProofHistoryEntry {
  status_from: string | null;
  status_to: string;
  motivo_codigo: string | null;
  motivo: string | null;
  changed_by: string | null;
  changed_at: string;
}

/** RE.13.0 — parámetros del proceso (los define el tenant, no el código). */
export interface ReceiptSettings {
  reception_start: string;
  match_tolerance: number;
  sla_capture_days: number;
  sla_review_days: number;
  bulk_max_files: number;
}

/** RE.13.0 — qué sucursales puede ver el usuario. `null` = todas (alcance `all`). */
export interface EntradasAlcance {
  sucursales: string[] | null;
  total_visibles: number | null;
}

/**
 * `[RE.20.2]` — las claves de orden que entiende el endpoint. Es un tipo con nombre y no un
 * union suelto para que el encabezado clickeable de las dos pantallas ordene por lo MISMO: un
 * `'provedor'` mal tecleado tiene que ser error de compilación y no una lista que vuelve en el
 * orden de siempre sin decir por qué.
 */
export type OrdenEntradas = 'antiguedad' | 'reciente' | 'monto' | 'riesgo' | 'fecha' | 'proveedor';

/** RE.13.0 — filtros del listado. `warehouse_codes` es el nombre canónico ([ID.5]). */
export interface EntradasQuery {
  /** `descartada` (RE.20.3) sale de todos los demás estados: sólo se ve pidiéndola por su nombre. */
  /** `[RE.87]` `interna` = el proveedor es la propia empresa (no lleva factura): se ve sólo pidiéndola. */
  estado?: 'pendiente' | 'con_comprobante' | 'por_validar' | 'validado' | 'rechazado' | 'descartada' | 'interna' | '';
  // (`[RE.83]` 'rechazado' es la bandeja «Devueltas».)
  from?: string;
  to?: string;
  search?: string;
  warehouse_codes?: string[];
  dias_min?: number;
  /** `[RE.25]` El cuadre del documento — eje APARTE de `estado`, que habla del trámite. */
  cuadre?: 'cuadra' | 'revisar' | 'sin_datos' | 'sin_evidencia' | '';
  carril?: 'al_dia' | 'rezago' | 'todo';
  /** `antiguedad`/`reciente` = las dos direcciones de `fecha` con nombre propio (las pide el
   *  segmentado de la cabina de Revisión). `fecha`/`proveedor`/`monto` son las del encabezado. */
  orden?: OrdenEntradas;
  /** RE.20.2 — sin esto el encabezado no puede invertirse y la flecha miente. */
  dir?: 'asc' | 'desc';
  /** `[RE.20.1]` — `dinero` trae factura/ajuste/neto (lo que era *Compras 360*). Default `proceso`. */
  lente?: 'proceso' | 'dinero';
  ajuste?: 'con' | 'sin' | 'operativo' | 'comercial';
  con_oc?: 'con' | 'sin';
  /** `[RE.35.5]` Bandeja por veredicto del expediente (documentos esperando decisión). */
  bandeja?: 'auto' | 'revisar' | 'sin_cfdi_aun';
  /** `[RE.35.5]` Hallazgo calculado por el expediente. */
  hallazgo?: ExpedienteHallazgo;
  /**
   * `[DM.19]` De qué plaza es la compra. ⛔ `sin_declarar` NO es "del CEDIS": es que el
   * documento no lo dice (1,239 por $91.5M, casi todos de nov-2025 a ene-2026).
   */
  plaza?: 'propia' | 'otra' | 'sin_declarar' | '';
  /**
   * `[RE.51]` `pagina` = el expediente sólo de los renglones de la página; los conteos de la
   * Bandeja salen nulos y se piden aparte (con `todo`). Sin filtrar por Bandeja ni Hallazgo.
   */
  expediente_lote?: 'pagina' | 'todo';
  page?: number;
  pageSize?: number;
}

/** RE.16 — quién tiene permiso de subir en una sucursal. `propio` = su ficha la apunta ahí. */
export interface CoverageResponsable {
  username: string;
  nombre: string | null;
  alcance: 'propio' | 'asignado';
}

/** RE.13.4 — cobertura del proceso por sucursal (la tabla de "¿quién no está subiendo?"). */
export interface CoverageRow {
  sucursal: string;
  /**
   * RE.16 — quiénes pueden subir acá. Vacío NO es "nadie trabaja": es un permiso que falta,
   * y son dos conversaciones distintas. Sin esto el tablero acusa al inocente.
   */
  responsables: CoverageResponsable[];
  /**
   * `[RE.46]` Quienes SUBEN aquí con alcance de red (últimos 30 días), mayor primero. Con
   * `responsables` vacío distingue «nadie la trabaja» (falta un permiso) de «la trabaja alguien de
   * red sin tenerla asignada» (falta asignarla). Opcional: una API vieja no lo manda.
   */
  suben_red?: { username: string; nombre: string | null; n: number }[];
  entradas: number;
  con_evidencia: number;
  validadas: number;
  por_validar: number;
  rechazadas: number;
  monto: number;
  monto_pendiente: number;
  /** Fuera del plazo de CAPTURA (`sla_capture_days`): entradas sin que nadie suba el papel. */
  atrasadas: number;
  /** antigüedad de lo PENDIENTE: el promedio esconde la cola larga, que es la que hay que perseguir */
  dias_p50: number;
  dias_p90: number;
  /**
   * `[RE.28.2]` Fuera del plazo del REVISOR (`sla_review_days`): evidencia subida que nadie
   * dictaminó. No estaba en ninguna pantalla — `por_validar` es el conteo total, sin plazo, así
   * que una cola de 27 días se veía igual que una de ayer. Medido al agregarlo: 144 comprobantes
   * vencidos en 9 sucursales.
   */
  por_validar_vencidas: number;
  dias_peor_revision: number;
  monto_revision: number;
  pct_evidencia: number;
  pct_validadas: number;
  /**
   * `[RE.20.3]` — las que NUNCA van a tener factura (traspaso, $0, canceladas en el ERP).
   * Salen del denominador de `pct_evidencia`, pero se muestran: si el descarte sólo restara,
   * descartar sería el camino más corto al 100%.
   */
  descartadas?: number;
  descartes_motivos?: Record<string, number>;
  /** `[RE.87]` Entradas cuyo proveedor es la propia empresa: fuera del %, contadas aparte. */
  internas?: number;
}

/** `[RE.20.3]` — motivos por los que una entrada nunca va a tener factura de proveedor. */
export type MotivoDescarte = 'traspaso' | 'cancelada_erp' | 'duplicada' | 'sin_costo' | 'otro';

/** `[RE.20.3]` — el contrapeso del descarte: cuántas y por qué, por sucursal. */
export interface DescartesReport {
  motivos: readonly string[];
  rows: { sucursal: string; motivo_codigo: string; n: number }[];
  total: number;
}

export interface CoverageReport {
  settings: ReceiptSettings;
  rows: CoverageRow[];
  /** Lo anterior al arranque, aparte: mezclarlo al % lo vuelve inservible para exigir. */
  rezago: { entradas: number; monto: number };
  /** RE.16 — cuántos ven/suben en la red entera. Aparte, o ninguna sucursal se ve huérfana. */
  responsables_red?: number;
}

/** Frescura de UNA fuente (rama Kepler o sucursal Wincaja) de la lista de entradas. */
export interface EntradaFrescura {
  source_branch: string;
  origen: 'kepler' | 'wincaja';
  ultima: string;
  dias: number;
  /** hueco mediano de esa fuente en 90 días — su cadencia normal */
  cadencia_dias: number;
  tolerancia_dias: number;
  atrasada: boolean;
}

export interface EntradasReport {
  /** `[RE.35.5]` Conteos de la Bandeja y del Hallazgo (sólo con lente dinero). */
  expediente?: ExpedienteConteos | null;
  /** `[RE.51]` `pagina` = `expediente` viene nulo a propósito: los conteos se piden aparte. */
  expediente_lote?: 'pagina' | 'todo';
  kpis: {
    entradas: number; con_comprobante: number; validados: number; monto_pendiente: number;
    /** `[RE.87]` Fuera de `entradas`: el proveedor es la propia empresa y no llevan factura. Se cuentan aparte. */
    internas?: number; monto_internas?: number;
    // RE.13.0 — lo que las vistas nuevas necesitan contar sin traerse las filas.
    por_validar: number; rechazados: number; atrasadas: number;
    /** SLA del REVISOR: evidencia esperando decisión más de lo permitido. */
    por_validar_atrasadas: number;
    /**
     * `[RE.25]` — el reparto del cuadre. `cuadran` es lo que NO necesita ojo humano, y por eso
     * es el número que dice si el motor sirve. `sin_datos` se cuenta APARTE de `por_revisar`:
     * no es un descuadre, es una hoja ilegible, y se arregla re-escaneando.
     */
    cuadran: number; por_revisar: number; sin_datos: number;
    /** Paquetes sin nuestra hoja interna, de los que se pudo saber. Informativo. */
    sin_hoja_interna: number;
    /**
     * `[DM.19]` — lo que NO es de esta sucursal, y lo que el documento no alcanza a decir.
     * Se cuentan por separado a propósito: `sin_declarar` es un vacío de DATOS, y sumarlo a lo
     * propio sería justo el error que esta medición existe para no cometer.
     */
    plaza_ajena: number; monto_plaza_ajena: number;
    plaza_sin_declarar: number; monto_plaza_sin_declarar: number;
  };
  frescura: EntradaFrescura[];
  rows: EntradaRow[];
  /**
   * `[RE.20.1]` — totales del lente del dinero sobre **todo lo filtrado**, no sobre la página:
   * "¿cuánto pagamos?" no se contesta con las 100 filas de enfrente. `null` en `lente=proceso`.
   */
  totales: { factura: number; ajuste: number; neto: number; ajuste_comercial: number; ajuste_operativo: number } | null;
  /** total del universo filtrado: antes la lista cortaba en 300 sin decirlo. */
  total: number;
  page: number;
  pageSize: number;
  alcance: EntradasAlcance;
  settings: ReceiptSettings;
}

/**
 * Un archivo ya subido a una entrada (o su duplicado) — para reportar dónde ya vive.
 *
 * ⭐ `[RE.31]` `vigente: false` = esa entrada ya NO existe en Kepler (el ERP la borró). Un
 * duplicado así no frena: es un fantasma, y frenar contra él impide pegar la factura en la
 * entrada que la reemplazó. Medido en prod: 3 de 329 evidencias apuntan a una entrada muerta.
 *
 * ⚠️ Opcional a propósito: una API vieja que no lo mande deja `undefined`, y la pantalla trata
 * `undefined` como vigente — que es el comportamiento seguro (seguir bloqueando).
 */
export interface DuplicateHit {
  reason: 'file' | 'folio';
  sucursal: string;
  folio: string;
  proveedor?: string | null;
  vigente?: boolean;
  /**
   * ⭐ `[RE.42]` Qué tan seguro es, decidido en el SERVIDOR (`documento-duplicado.ts`): `bloquea` =
   * misma hoja o mismo folio del MISMO proveedor; `avisa` = mismo folio sin poder probar quién lo
   * emitió — se muestra, no frena. Opcional por API vieja: sin él se trata como `bloquea`.
   */
  nivel?: 'bloquea' | 'avisa';
  motivo?: string;
  /** Texto listo para pintar (dice dónde vive la otra hoja y por qué). */
  mensaje?: string;
  monto?: number | null;
  /** `[RE.88]` La otra entrada cita la MISMA factura en Kepler: se ofrece ligarla con motivo, no es un error. */
  misma_factura?: MismaFacturaDuplicado | null;
}

/**
 * `[RE.42]` La ÚNICA lectura de un duplicado en el front. Antes cada pantalla decidía a su modo y
 * no coincidían: `compras-entradas` bloqueaba hasta los de entradas que Kepler borró (RE.31), las
 * otras dos no. Una entrada borrada (`vigente: false`) nunca frena.
 */
export function duplicadoBloquea(d?: DuplicateHit | null): boolean {
  return !!d && d.vigente !== false && (d.nivel ?? 'bloquea') === 'bloquea';
}
/** Posible duplicado que NO frena: se muestra para que la persona lo mire antes de enviar. */
export function duplicadoAvisa(d?: DuplicateHit | null): boolean {
  return !!d && d.vigente !== false && d.nivel === 'avisa';
}
/** El texto del duplicado: el del servidor, o uno armado si la API es vieja. */
export function duplicadoMensaje(d: DuplicateHit): string {
  return d.mensaje || `Ya está subido en la entrada ${d.sucursal}/${d.folio}${d.proveedor ? ` (${d.proveedor})` : ''}.`;
}

/** RE.11.0 — un renglón de producto extraído de la remisión (materia prima del match por línea). */
export interface RemisionLine {
  descripcion: string | null;
  cantidad: number | null;
  unidad: string | null;
  sku_proveedor: string | null;
  codigo_barras: string | null;
  precio_unitario: number | null;
  importe: number | null;
}

/** Campos que devuelve el OCR de la remisión/factura (preview antes de guardar). */
export interface RemisionOcr {
  folio: string | null;
  fecha: string | null;
  proveedor: string | null;
  rfc: string | null;
  subtotal: number | null;
  iva: number | null;
  total: number | null;
  ocr_status: string;
  sha256?: string;               // hash del contenido (anti-hoja-duplicada)
  duplicate?: DuplicateHit | null; // ya subida antes (misma hoja o folio)
  // RE (#4/pkt.1) — documentos detectados en el archivo, anclados a evidencia (página + prueba).
  documents_present?: DocPresence[];
  // RE.11.0 — renglones extraídos (para conciliación por línea).
  lines?: RemisionLine[];
  // [RE.35.7] Folio fiscal y la prueba de la entrega: sello de recibido y firma (null = no se distingue).
  uuid?: string | null;
  sello_recibido?: boolean | null;
  firma_recibido?: boolean | null;
  sello_evidencia?: string | null;
}

/** RE.11.2 — un renglón conciliado: remisión ↔ línea Kepler ↔ SKU resuelto. */
export interface ReconciledLine {
  idx: number;
  remision: RemisionLine;
  kepler: { linea: string; sku: string | null; nombre: string | null; unidad: string | null; cantidad: number; costo_unitario: number; importe: number;
    presentacion?: { cantidad: number | null; unidad: string; factor: number | null } | null;
  } | null;
  resolved_sku: string | null;
  resolved_nombre: string | null;
  /** `[PQ.148]` `historia` = el código del proveedor cayó siempre en ese SKU en facturas ya aplicadas (propuesta, no confirmación). */
  method: 'alias' | 'barcode' | 'historia' | 'descripcion' | 'numeros' | 'sin_match';
  score: number;
  /** `[RE.72]` Factor de caja MEDIDO; `null` si no hay. */
  box_factor: number | null;
  /** La cantidad de la remisión en la unidad base de Kepler (`kepler.unidad`), no necesariamente piezas. */
  qty_remision_pz: number | null;
  qty_kepler: number | null;
  qty_match: boolean | null;
  estado_unidad?: 'equivalencia' | 'por_confirmar';
  price_match: boolean | null;
  status: 'cuadra' | 'difiere_cantidad' | 'difiere_precio' | 'revisar' | 'agrupado' | 'sin_match';
  alias_hit: boolean;
  /** `[RE.56]` Parte de un grupo: varios renglones del proveedor forman UNA línea de Kepler. */
  grupo?: { linea: string; renglones: number } | null;
}

export interface ReconcileResult {
  sucursal: string;
  folio: string;
  proveedor_rfc: string | null;
  /** `[PQ.150]` De dónde salió `proveedor_rfc`: el de la factura ligada (gana) o el del acreedor en Kepler. */
  proveedor_rfc_fuente?: 'factura' | 'kepler' | null;
  proveedor_nombre: string | null;
  lines: ReconciledLine[];
  kepler_orphans: { linea: string; sku: string | null; nombre: string | null; unidad: string | null; cantidad: number; costo_unitario: number; importe: number }[];
  /** `[RE.53]` Si los importes de la remisión traen IVA; se decide por documento, no se supone. */
  base_precio?: 'sin_iva' | 'con_iva' | 'sin_medir';
  /** `[RE.60]` Lo leído como renglón sin cantidad ni importe (una nota a mano, la plaza): no se concilia. */
  no_producto?: ReconciledLine['remision'][];
  totals: { lineas_remision: number; lineas_kepler: number; cuadran: number; difieren: number; sin_match: number; revisar: number; kepler_orphans: number; agrupados?: number; no_producto?: number };
  /**
   * `[RE.55]` De dónde salieron los renglones del proveedor: los conceptos del CFDI ligado, o el OCR
   * del papel. Un OCR que no pasa las pruebas (dígito verificador, suma contra el total) no se
   * concilia: `confiable: false` y `motivos` dicen por qué.
   */
  lectura?: { fuente: 'cfdi' | 'ocr'; confiable: boolean; motivos: string[]; uuid: string | null; renglones_leidos: number; liga_sugerida?: boolean };
}

/** RE.pkt.1 — un documento detectado dentro del paquete, con su página y prueba. */
export interface DocPresence {
  type: string;              // aplica_orden_entrada|factura|remision|ticket|orden_recepcion|vale|otro
  page: number | null;       // página 1-based (null si imagen suelta)
  evidence: string | null;   // folio/título/línea distintiva que lo identifica
}

export interface ProofFile {
  role: string; url: string; public_id?: string; kind?: string; name?: string;
  sha256?: string; ocr_folio?: string | null; ocr_total?: number | null; ocr_fecha?: string | null; ocr_rfc?: string | null;
  /** `[RE.42]` Posible duplicado que no se pudo probar: no frenó la subida y queda para que el revisor lo vea. */
  dup_aviso?: { sucursal: string; folio: string; motivo: string; mensaje: string } | null;
}

/** Línea de detalle de una orden de entrada (kdm2) para auditar renglón por renglón. */
export interface EntradaLinea {
  linea: string;
  sku: string | null;
  nombre: string | null;
  unidad: string | null;
  cantidad: number;
  costo_unitario: number;
  importe: number;
}

/** Una remisión/factura adjunta (archivos + OCR + estado) — devuelta por detail(). */
export interface ReceiptDeposit {
  id: string;
  files: ProofFile[];
  ocr_folio: string | null;
  ocr_fecha: string | null;
  ocr_proveedor: string | null;
  ocr_rfc: string | null;
  ocr_subtotal: number | null;
  ocr_iva: number | null;
  ocr_monto: number | null;
  ocr_status: string;
  ocr_lines?: RemisionLine[];        // RE.11.0 — renglones OCR persistidos (para conciliar)
  /** `[RE.95]` La segunda lectura con IA, si la hubo (corre sola cuando el total leído no cuadra con Kepler). */
  segunda_lectura?: SegundaLecturaResumen | null;
  monto_match: boolean | null;
  discrepancy_kind: string | null;   // RE.2 — cuadra/iva/typo/otro (clasificación del descuadre)
  discrepancy_amount: number | null; // RE.2 — |factura − entrada|
  status: ProofStatus;
  comentarios: string | null;
  validated_by: string | null;
  validated_at: string | null;
  motivo_rechazo: string | null;
  created_by: string | null;
  created_at: string;
}

/** `[RE.3]` — una recepción que todavía no vence. */
export interface VencimientoRow {
  sucursal: string; folio: string;
  receipt_date: string | null; fecha_vence: string | null;
  condicion_pago: string | null;
  proveedor_code: string | null; proveedor_nombre: string | null;
  monto: number; dias_para_vencer: number;
}
/**
 * `[RE.3]` — el calendario de pago. **No es cuentas por pagar**, y la diferencia es el contrato
 * de esta pantalla: no existe la liga recepción→pago, así que **no se sabe qué ya se pagó**.
 * Por eso `rows` trae SÓLO lo que todavía no vence, y lo vencido viene como un número declarado
 * (`vencido_sin_confirmar`) **sin lista** — listarlo mandaría a perseguir facturas ya pagadas.
 */
export interface VencimientosReport {
  ventana_dias: number;
  buckets: {
    hoy: { n: number; monto: number };
    semana: { n: number; monto: number };
    ventana: { n: number; monto: number };
  };
  rows: VencimientoRow[];
  vencido_sin_confirmar: { n: number; monto: number; dias: number };
}

export interface EntradaDetail {
  entrada: {
    sucursal: string; folio: string; receipt_date: string | null;
    proveedor_code: string | null; proveedor_nombre: string | null; proveedor_rfc: string | null;
    oc_folio: string | null; vale_folio: string | null; concepto: string | null; monto: number;
    /** `[PQ.81]` La orden de entrada (X-A-40) de la que viene, y la remisión que trae el papel. */
    orden_entrada_folio?: string | null; referencia?: string | null;
    // `[RE.1]` — el vencimiento es la mitad de la decisión de pago; va en el expediente.
    fecha_vence?: string | null; condicion_pago?: string | null;
    dias_credito?: number | null; dias_para_vencer?: number | null;
  };
  lineas: EntradaLinea[];
  deposits: ReceiptDeposit[];
  // RE.12/RE.14 — copia(s) de OFICINAS ('00') de esta misma recepción, con la regla del apareo y
  // su estado: `propuesto` todavía no cuenta como espejo (espera dictamen).
  cedis_twins?: {
    sucursal: string; folio: string; receipt_date: string | null;
    oc_folio: string | null; vale_folio: string | null; monto: number | null;
    delta_monto?: number | null; delta_dias?: number | null;
    match_rule?: string | null; match_score?: number | null;
    status?: 'propuesto' | 'auto' | 'confirmado' | 'rechazado';
    decided_by?: string | null; decided_at?: string | null;
  }[];
  /** RE.14.3 — se pidió por el folio de oficinas y el server resolvió a la canónica. */
  redirigido_de?: { sucursal: string; folio: string } | null;
  /** RE.13.2 — cadena de decisiones (quién subió, quién devolvió y por qué, quién validó). */
  history?: ProofHistoryEntry[];
  /** `[RE.85]` La misma factura citada por otras entradas del proveedor; `null` si sólo ésta la cita. */
  misma_factura?: MismaFactura | null;
  /** `[RE.86]` La factura compartida a la que esta entrada está ligada (con motivo); `null` si no. */
  factura_compartida?: FacturaCompartidaLiga | null;
}

export interface AttachReceipt {
  sucursal: string;
  folio: string;
  files: ProofFile[];
  ocr?: Partial<RemisionOcr>;
  comentarios?: string;
}

/** RE.13.3 — resultado del lote: por expediente, no un booleano. */
export interface AttachBulkResult {
  guardadas: number;
  omitidas: number;
  cuadran: number;
  detalle: { sucursal: string; folio: string; ok: boolean; monto_match?: boolean; motivo?: string }[];
}

@Injectable({ providedIn: 'root' })
export class EntradasService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/finance/goods-receipts`;

  list(q: EntradasQuery = {}): Observable<EntradasReport> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) {
      if (v == null || v === '') continue;
      // `warehouse_codes=01,03` — el backend acepta CSV o repetido; CSV mantiene la URL corta.
      params = params.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
    return this.http.get<EntradasReport>(this.base, { params });
  }
  /** RE.13.4 — cobertura por sucursal (respeta el alcance del usuario). */
  coverage(q: { from?: string; to?: string; warehouse_codes?: string[] } = {}): Observable<CoverageReport> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) {
      if (v == null || v === '') continue;
      params = params.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
    return this.http.get<CoverageReport>(`${this.base}/coverage`, { params });
  }
  /** `[RE.3]` — qué vence en los próximos N días (respeta el alcance del usuario). */
  vencimientos(q: { dias?: number; warehouse_codes?: string[] } = {}): Observable<VencimientosReport> {
    let params = new HttpParams();
    if (q.dias) params = params.set('dias', String(q.dias));
    if (q.warehouse_codes?.length) params = params.set('warehouse_codes', q.warehouse_codes.join(','));
    return this.http.get<VencimientosReport>(`${this.base}/aging`, { params });
  }
  /** Parámetros vigentes del proceso (arranque, tolerancia, SLA, tope de lote). */
  /**
   * RE.14.3 — pares de la misma recepción capturada dos veces. `estado='propuesto'` trae los que
   * esperan dictamen: mientras nadie decida, esa recepción se sigue contando dos veces.
   */
  twins(q: { estado?: 'propuesto' | 'vigente' | 'todos'; search?: string; limit?: number; warehouse_codes?: string[] } = {}): Observable<TwinsReport> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(q)) {
      if (v == null || v === '') continue;
      params = params.set(k, Array.isArray(v) ? v.join(',') : String(v));
    }
    return this.http.get<TwinsReport>(`${this.base}/twins`, { params });
  }
  /**
   * RE.14.6 — corre el motor de apareo ahora. El cron ya lo hace cada 5 minutos; esto es para
   * cuando alguien está mirando la bandeja y quiere ver lo de este momento.
   */
  scanTwins(): Observable<TwinScanResult | null> {
    return this.http.post<TwinScanResult | null>(`${this.base}/twins/scan`, {});
  }
  /**
   * RE.17.3 — los renglones de los DOS lados del par. Se pide al expandir la fila y no con la
   * lista: son dos consultas contra el ODS por par, y la bandeja trae hasta 200.
   */
  twinLines(cedisFolio: string): Observable<TwinLines> {
    return this.http.get<TwinLines>(`${this.base}/twins/${encodeURIComponent(cedisFolio)}/lines`);
  }
  /** Dictamina el par: `confirmar` (es la misma recepción) o `rechazar` (es compra de oficinas). */
  decideTwin(cedisFolio: string, decision: 'confirmar' | 'rechazar'): Observable<{ cedis_folio: string; status: string }> {
    return this.http.post<{ cedis_folio: string; status: string }>(
      `${this.base}/twins/${encodeURIComponent(cedisFolio)}/decide`, { decision });
  }

  settings(): Observable<ReceiptSettings> {
    return this.http.get<ReceiptSettings>(`${this.base}/settings`);
  }
  /**
   * RE.16 — guarda los parámetros del proceso (pestaña Ajustes del Centro de control). Hasta
   * ahora sólo existía el GET: la fecha de arranque y el SLA se movían con un UPDATE a mano.
   */
  saveSettings(p: Partial<ReceiptSettings>): Observable<ReceiptSettings> {
    return this.http.put<ReceiptSettings>(`${this.base}/settings`, p);
  }
  /** `[RE.86]` Liga la entrada a una factura que ya citan otras entradas. Sin motivo el servidor la rechaza. */
  ligarFacturaCompartida(sucursal: string, folio: string, cfdiUuid: string, motivo: string): Observable<LigaCompartidaCreada> {
    return this.http.post<LigaCompartidaCreada>(
      `${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/factura-compartida`, { cfdi_uuid: cfdiUuid, motivo });
  }
  /** `[RE.86]` Deshace esa liga, también con motivo (queda rechazada con el porqué, no se borra). */
  desligarFacturaCompartida(sucursal: string, folio: string, motivo: string): Observable<LigaCompartidaDeshecha> {
    return this.http.delete<LigaCompartidaDeshecha>(
      `${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/factura-compartida`, { body: { motivo } });
  }
  /** Detalle de la entrada + sus líneas (kdm2) para auditar renglón por renglón. */
  detail(sucursal: string, folio: string): Observable<EntradaDetail> {
    return this.http.get<EntradaDetail>(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}`);
  }
  /**
   * `[RE.35]` El expediente de la factura: el CFDI de ContPAQi ligado a la entrada, los checks y el
   * veredicto (pasa sola / revisar / sin CFDI aún). Sólo lectura.
   */
  expediente(sucursal: string, folio: string): Observable<ReceiptExpediente> {
    return this.http.get<ReceiptExpediente>(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/expediente`);
  }
  /** `[RE.35.3]` Entradas sin orden de compra por sucursal y por quién las capturó en Kepler. */
  sinOc(from: string, to: string): Observable<EntradasSinOcResumen> {
    return this.http.get<EntradasSinOcResumen>(`${this.base}/sin-oc`, { params: new HttpParams().set('from', from).set('to', to) });
  }
  /** Corre OCR sobre una hoja (data URI, **sólo PDF**) — preview, no guarda. Devuelve
   *  también el hash + si es duplicada (misma hoja o folio ya subido). `role` afina el dedup.
   *  `[RE.42]` `destino` = la entrada a la que va, si ya se sabe: con su proveedor el dedup decide
   *  en vez de sólo avisar. */
  ocr(file_base64: string, role?: string, destino?: { sucursal: string; folio: string } | null): Observable<RemisionOcr> {
    return this.http.post<RemisionOcr>(`${this.base}/ocr`, {
      file_base64, role, entrada_sucursal: destino?.sucursal, entrada_folio: destino?.folio,
    });
  }
  /**
   * [RE.35.7] Captura por lote: con lo leído de UN papel, su CFDI de ContPAQi y las entradas que
   * cuadran. Sólo lectura: la persona confirma y guarda con attach().
   */
  identificar(lectura: IdentificarLectura): Observable<IdentificacionEntrada> {
    return this.http.post<IdentificacionEntrada>(`${this.base}/identificar`, lectura);
  }
  /** FOTO-PRIMERO: enlaza por OCR de la Aplica Orden Entrada (folio/total) o busca manual. */
  /**
   * `[RE.43]` `role` dice si el folio leído es NUESTRO (orden de entrada) o del PROVEEDOR (factura,
   * remisión): el del proveedor se busca en `referencia` de Kepler. `rfc`/`proveedor` desempatan.
   * La búsqueda se acota a donde la persona puede CAPTURAR; si es global, busca en todas.
   */
  matchByOcr(q: {
    folio?: string; total?: number; fecha?: string; search?: string;
    role?: string; rfc?: string | null; proveedor?: string | null;
  }): Observable<{ entradas: EntradaRow[] }> {
    let p = new HttpParams();
    if (q.folio) p = p.set('folio', q.folio);
    if (q.total != null) p = p.set('total', String(q.total));
    if (q.fecha) p = p.set('fecha', q.fecha);
    if (q.search) p = p.set('search', q.search);
    if (q.role) p = p.set('role', q.role);
    if (q.rfc) p = p.set('rfc', q.rfc);
    if (q.proveedor) p = p.set('proveedor', q.proveedor);
    return this.http.get<{ entradas: EntradaRow[] }>(`${this.base}/match`, { params: p });
  }
  /** `[RE.42.2]` Revisa el duplicado de una hoja ya leída, con la entrada destino ya elegida. */
  duplicateCheck(b: {
    sha256?: string; folio?: string | null; rfc?: string | null; proveedor?: string | null; total?: number | null;
    /**
     * `[RE.42.3]` El folio fiscal del timbre. Va SIEMPRE: cuando los dos papeles lo traen, decide él
     * y no hay que confiar en el folio impreso. El servidor lo acepta desde el 2026-12-14, pero este
     * camino —el re-chequeo con la entrada ya elegida, el que de verdad frena al capturista— no lo
     * mandaba, así que el arreglo del folio fiscal nunca se ejercía donde más hace falta.
     */
    uuid?: string | null;
    role?: string; entrada_sucursal: string; entrada_folio: string;
  }): Observable<{ duplicate: DuplicateHit | null }> {
    return this.http.post<{ duplicate: DuplicateHit | null }>(`${this.base}/duplicate-check`, b);
  }
  /** Sube la remisión (**sólo PDF**) al bucket privado y devuelve su referencia. */
  uploadFile(file_base64: string, role = 'remision'): Observable<ProofFile> {
    return this.http.post<ProofFile>(`${this.base}/upload`, { file_base64, role });
  }
  /** Adjunta la evidencia a la entrada (archivos ya subidos + OCR). */
  attach(body: AttachReceipt): Observable<{ id: string; sucursal: string; folio: string; status: string; monto_match: boolean }> {
    return this.http.post<{ id: string; sucursal: string; folio: string; status: string; monto_match: boolean }>(`${this.base}/attach`, body);
  }
  /**
   * RE.13.3 — adjunta varios expedientes de una pasada (lote de CEDIS). Cada uno va en su
   * propia transacción del lado del server: un duplicado en el archivo 12 no tira los 11
   * anteriores, y la respuesta dice qué quedó afuera y por qué.
   */
  attachBulk(items: AttachReceipt[]): Observable<AttachBulkResult> {
    return this.http.post<AttachBulkResult>(`${this.base}/attach-bulk`, { items });
  }
  validate(id: string): Observable<any> { return this.http.post(`${this.base}/${id}/validate`, {}); }
  /** `aviso.destinatarios`: a cuántas personas de la sucursal les llegó (`null` = no se pudo medir). `[RE.83]` */
  reject(id: string, motivo?: string, motivo_codigo?: string): Observable<{ id: string; status: string; aviso?: { destinatarios: number | null } }> {
    return this.http.post<{ id: string; status: string; aviso?: { destinatarios: number | null } }>(`${this.base}/${id}/reject`, { motivo, motivo_codigo });
  }
  /** `[RE.83]` Lo devuelto que espera papel nuevo, donde la persona puede subir. Lo lee la campana. */
  devueltas(): Observable<DevueltasResumen> {
    return this.http.get<DevueltasResumen>(`${this.base}/devueltas`);
  }
  /** `[RE.83]` «Avisar a la sucursal»: recuerda sus devueltas a quien puede subir ahí. */
  avisarDevueltas(sucursales: string[]): Observable<AvisoSucursal[]> {
    return this.http.post<AvisoSucursal[]>(`${this.base}/devueltas/avisar`, { sucursales });
  }
  /**
   * `[RE.20.3]` — saca del proceso una entrada que nunca va a tener factura de proveedor.
   * Gateado con `_VALIDAR`: no lo decide quien tiene que subirla.
   */
  descartar(sucursal: string, folio: string, motivo_codigo: MotivoDescarte, motivo?: string): Observable<any> {
    return this.http.post(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/discard`,
      { motivo_codigo, motivo });
  }
  /** `[RE.20.3]` — deshace el descarte: apareció la factura de algo que se dio por perdido. */
  reactivar(sucursal: string, folio: string): Observable<any> {
    return this.http.delete(`${this.base}/${encodeURIComponent(sucursal)}/${encodeURIComponent(folio)}/discard`);
  }
  /** `[RE.20.3]` — cuántas se descartaron por sucursal y motivo (el contrapeso del descarte). */
  descartes(warehouse_codes?: string[]): Observable<DescartesReport> {
    let params = new HttpParams();
    if (warehouse_codes?.length) params = params.set('warehouse_codes', warehouse_codes.join(','));
    return this.http.get<DescartesReport>(`${this.base}/discards`, { params });
  }

  /** RE.13.2 — valida varias; el server revalida cada id y dice qué omitió y por qué. */
  validateBulk(ids: string[]): Observable<{ validadas: number; omitidas: number; detalle: { id: string; ok: boolean; motivo?: string }[] }> {
    return this.http.post<{ validadas: number; omitidas: number; detalle: { id: string; ok: boolean; motivo?: string }[] }>(`${this.base}/validate-bulk`, { ids });
  }
  /** RE.11.2 — concilia los renglones de la remisión contra las líneas Kepler de la entrada. */
  reconcile(sucursal: string, folio: string, lines: RemisionLine[]): Observable<ReconcileResult> {
    return this.http.post<ReconcileResult>(`${this.base}/reconcile`, { sucursal, folio, lines });
  }
  /**
   * `[RE.92]` Aprende «este renglón de la factura ES este producto» (`confirm-line`, el UPSERT de `[RE.53]` en
   * `commercial.supplier_item_aliases`). Sólo cuando la persona lo dice en un renglón que lo pide (✓, o ✗ y
   * elegir): lo demás se sigue aprendiendo solo al dar la factura por buena. El cuerpo lo arma `payloadLigar`.
   */
  confirmLine(dto: ConfirmarRenglonDto): Observable<{ id: string; sku: string; veces_confirmado: number; confianza: number }> {
    return this.http.post<{ id: string; sku: string; veces_confirmado: number; confianza: number }>(`${this.base}/confirm-line`, dto);
  }
}
