import { Injectable, BadRequestException, ForbiddenException, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, CloudinaryService, ObjectStorageService, applySmartSearch, ScopeService, todayMx } from '@megadulces/platform-core';
import { textoDelFrenoDelRegistro, type MotivoNorma } from '@megadulces/contracts/finance/norma-fiscal-cfdi';
import { leerFrenosDelRegistro } from '../shared/norma-fiscal-del-registro.sql';
import { LlmExtractorService, OcrReadingsService, RemisionFields, RemisionLine } from '@megadulces/platform-core';
// `[RE.25]` El cuadre del documento. Puro y medido — ver el encabezado de `receipt-match.ts`.
// `CUADRE_SQL` vive allá y no acá a propósito: es la MISMA regla que `evaluarCuadre()`, y
// tenerlas pegadas es lo que hace visible cambiar una sin la otra.
import { GoodsReceiptExpedienteService, enPares } from './goods-receipt-expediente.service';
import { REGLA_EXPEDIENTE } from './expediente-verdict';
import { fechaDeCalendario } from './fecha-de-calendario';
import { resumenSegundaLectura } from './segunda-lectura';
import type { ExpedienteConteos, ExpedienteHallazgo, ExpedienteResumenFila, FacturaCompartidaLiga, LigaCompartidaCreada, LigaCompartidaDeshecha, MismaFactura, MismaFacturaDuplicado } from '@megadulces/contracts';
import { armarMismaFactura, citaFactura } from './misma-factura';
import { MOTIVO_LIGA_MIN, armarMismaFacturaDuplicado, hayLigaCompartida, tieneLigaCompartidaSql } from './liga-compartida';
import { esEntradaInternaSql } from './entrada-interna';
import { cuadraDentroDeTolerancia, evidenciaCuadra, sqlEvidenciaCuadra, paqueteSoloHojaKepler, MENSAJE_SOLO_HOJA_KEPLER } from '@megadulces/contracts';
import {
  parecidoNombre, rfcComparable, rfcBienFormado, evaluarPaquete, evaluarFolioInterno,
  HOJAS_INTERNAS, CUADRE_SQL, CUADRE_MOTIVO_SQL,
} from './receipt-match';
import { AJUSTES_KEPLER_POR_ENTRADA_SQL } from './ajustes-kepler';
// `[RE.42]` Si un papel ya se subió: emisor + folio, nunca el folio solo. Puro y medido.
import {
  folioNucleo, folioQuemado, masGrave, mensajeDuplicado, papelesDeFila, veredictoDuplicado, SQL_CANDIDATOS_DUPLICADO,
  type FilaCandidataDup, type FuenteEmisor, type MotivoDuplicado, type PapelProveedor, type VeredictoDuplicado,
} from './documento-duplicado';
// `[RE.43]` De qué entrada es un papel: el folio del proveedor va contra `referencia`. Puro y medido.
import { llaveDelFolio, ordenarCandidatas, sqlNucleoReferencia, sqlSufijoReferencia } from './emparejar-papel';
import { aprendibles, conciliarRenglones, normCodigo, normStr, type RenglonKepler } from './conciliar-renglones';
// `[RE.55]` De dónde salen los renglones: XML del CFDI, u OCR sólo si su lectura es confiable.
import { conceptosDelCfdi, lecturaConfiable, porPrecedencia, rfcsDelProveedor, type FuenteRenglones, type RfcsDelProveedor } from './fuente-renglones';

/**
 * Fase CC (extensión) — Comprobantes de ORDEN DE ENTRADA. Adjunta la REMISIÓN/
 * FACTURA del proveedor (imagen/PDF) a una orden de entrada de Kepler (documento
 * `X-A-40` "Orden de entrada", enriquecida con su vale `X-A-37`), le corre OCR de
 * remisión y guarda la evidencia en `finance.goods_receipt_proofs` ligada por
 * `(sucursal, folio)`. NO escribe a Kepler: las entradas se leen del espejo
 * `analytics.erp_goods_receipts`. Flujo `recibido → validado | rechazado`.
 */

// Set de evidencia de una recepción: lo normal son 3–4 fotos (remisión/factura del
// proveedor + vale de recepción firmado + Aplica Orden Entrada de Kepler + ticket de compra).
// `evidencia_1` se mantiene por compatibilidad con registros viejos.
export const RECEIPT_FILE_ROLES = ['remision', 'factura', 'vale', 'orden_entrada', 'orden_recepcion', 'ticket', 'evidencia', 'evidencia_1'] as const;
export type ReceiptFileRole = (typeof RECEIPT_FILE_ROLES)[number];

/**
 * RE.13.2 — catálogo de motivos de rechazo. Con texto libre no se puede contestar "¿por qué
 * se devuelve el 30% de lo que sube la sucursal 01?", que es justo el dato que le dice a la
 * sucursal qué corregir. El front tiene su propia copia para las etiquetas.
 */
export const MOTIVOS_RECHAZO = ['ilegible', 'no_corresponde', 'total_no_cuadra', 'falta_hoja', 'duplicada', 'otro'] as const;
export type MotivoRechazo = (typeof MOTIVOS_RECHAZO)[number];

/**
 * `[RE.20.3]` — catálogo de motivos de **descarte**. Distinto del de rechazo, y a propósito:
 * *Devuelta* rebota a la sucursal para que suba algo que sí existe; *Descartada* dice que **no
 * existe ni va a existir** una factura de proveedor para esa entrada. Confundirlos deja a la
 * sucursal persiguiendo un papel que nadie va a emitir.
 */
export const MOTIVOS_DESCARTE = ['traspaso', 'cancelada_erp', 'duplicada', 'sin_costo', 'otro'] as const;
export type MotivoDescarte = (typeof MOTIVOS_DESCARTE)[number];
// RE.13.0 — estos dos eran constantes de módulo y son decisiones de NEGOCIO: la fecha de
// arranque del proceso (mover el rezago fuera del SLA) y cuándo se considera que la factura
// cuadra. Viven en `finance.receipt_settings` por tenant; acá quedan sólo como default para
// que el service funcione antes de la migración o si falta la fila.
const TOLERANCIA_DEFAULT = 1.0; // pesos: cuadra si el total (o subtotal) de la remisión ≈ el valor Kepler
// El proceso de recepción arranca en AGOSTO 2026: las entradas de Kepler anteriores son
// histórico que nunca tendrá comprobante y no debe listarse/contarse ni enlazarse.
const RECEPTION_START_DEFAULT = '2026-08-01';
const SLA_CAPTURE_DEFAULT = 3; // días sin evidencia antes de marcar atrasada (semáforo del capturista)
const SLA_REVIEW_DEFAULT = 3;  // días esperando decisión antes de marcar atrasada (semáforo del revisor)

/** Parámetros del proceso de recepción, resueltos por tenant (`finance.receipt_settings`). */
export interface ReceiptSettings {
  reception_start: string;
  match_tolerance: number;
  sla_capture_days: number;
  sla_review_days: number;
  bulk_max_files: number;
}

const SETTINGS_DEFAULT: ReceiptSettings = {
  reception_start: RECEPTION_START_DEFAULT,
  match_tolerance: TOLERANCIA_DEFAULT,
  sla_capture_days: SLA_CAPTURE_DEFAULT,
  sla_review_days: SLA_REVIEW_DEFAULT,
  bulk_max_files: 50,
};
const SETTINGS_TTL_MS = 60_000;

/**
 * Normaliza una columna `date` de Postgres a `'AAAA-MM-DD'`.
 *
 * `node-pg` devuelve `date` como **objeto `Date`** (no como string), así que el
 * `String(row.reception_start).slice(0, 10)` que vivía acá producía `'Sat Aug 01'` — y ese
 * texto volvía al SQL como parámetro de fecha: `22007 la sintaxis de entrada no es válida para
 * tipo date`, con toda la lista de entradas devolviendo 500. Pasó desapercibido porque mientras
 * `finance.receipt_settings` no tuvo fila, `settings()` caía al default (que ya era un string).
 *
 * Se arma con los componentes **locales**, no con `toISOString()`: pg parsea el `date` como
 * medianoche local, y en un huso positivo el ISO devolvería el día anterior.
 */
function soloFecha(v: unknown, fallback: string): string {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const p = (n: number) => String(n).padStart(2, '0');
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  const s = String(v ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback;
}

/**
 * Cómo se elige "la última evidencia" de una entrada. **No es cosmético**: de esto sale si la
 * entrada está en la cola del revisor, si el capturista la ve como devuelta y qué motivo se le
 * muestra.
 *
 * El desempate existe porque `created_at` **empata de verdad**: `now()` en Postgres es el
 * instante de INICIO DE LA TRANSACCIÓN, y en esta app **todo el request corre en una sola
 * transacción**, así que dos evidencias insertadas en el mismo request comparten `created_at`
 * al microsegundo y `ORDER BY created_at DESC` queda indefinido — verificado: devolvía
 * 'rechazado' para una entrada que acababa de recibir una recaptura.
 *
 * En empate gana la **pendiente**: una evidencia esperando decisión tiene que quedar en la
 * cola. El `id` cierra el orden para que la respuesta sea siempre la misma.
 */
const PROOF_ORDER = `created_at DESC, (status = 'recibido') DESC, id DESC`;

/**
 * `[RE.14.3]` — **La misma recepción está capturada dos veces**: en el Kepler de la sucursal y
 * otra vez en el servidor de oficinas (9.95, sucursal `'00'`). La canónica es la de sucursal —
 * es la que trae los productos; la de oficinas es la captura contable (un renglón de concepto
 * con el total).
 *
 * Estos son los estados de par que **valen como espejo**: `'propuesto'` (el detector duda) y
 * `'rechazado'` (una persona dijo que no lo es) NO cuentan, porque tratar un par dudoso como
 * espejo esconde una compra que sí existe. Ver `analytics.erp_goods_receipt_dedup`.
 */
const PAR_VIGENTE = ['auto', 'confirmado'];
/** Columnas del par + de qué servidor viene la fila. Se comparten entre la lista y el enlace. */
const GEMELA_SELECT = [
  'gem.cedis_folio AS gemela_folio',
  'gem.cedis_date AS gemela_date',
  'gem.cedis_monto::numeric AS gemela_monto',
  'gem.delta_monto::numeric AS gemela_delta',
  'gem.match_rule AS gemela_regla',
  'gem.match_score::numeric AS gemela_score',
];
/** Sin la tabla de pares al día (prod puede correr el código antes de la migración) → NULLs. */
const GEMELA_NULLS = [
  'NULL::text AS gemela_folio', 'NULL::date AS gemela_date', 'NULL::numeric AS gemela_monto',
  'NULL::numeric AS gemela_delta', 'NULL::text AS gemela_regla', 'NULL::numeric AS gemela_score',
];
const ORIGEN_SELECT = `(CASE WHEN c.sucursal = '00' THEN 'oficinas' ELSE 'sucursal' END) AS origen`;

/**
 * `[DM.19]` — **de qué PLAZA es la compra.** Viene de `analytics.erp_goods_receipts`, que desde
 * la mig 20261001290000 trae el centro de compra del propio Kepler (`kdm1.c12` ⋈ `kdxv`).
 *
 * ⚠️ Se llama `plaza_*` y no `origen_*` **a propósito**: en esta API `origen` ya significa otra
 * cosa (de qué servidor salió la fila, `oficinas` | `sucursal`). Son dos preguntas distintas y
 * mezclar los nombres es cómo se lee mal una pantalla. En la base la columna sí se llama
 * `origen_*`, donde no hay con qué confundirla.
 */
const PLAZA_SELECT = [
  `c.origen_veredicto AS plaza_veredicto`,
  `c.origen_warehouse_name AS plaza_nombre`,
  `c.centro_desc AS plaza_centro`,
  `c.centro_code AS plaza_centro_code`,
  // El segundo testigo, aparte: la plaza que declara la referencia del proveedor (`c11`).
  // Se publica junto al veredicto para que la fila pueda mostrar en qué se apoya.
  `c.testigo_warehouse_name AS plaza_testigo`,
  `c.testigos_concuerdan AS plaza_concuerdan`,
];

/** Los veredictos que significan "esta compra NO es de la sucursal donde Kepler la registró". */
const PLAZA_AJENA = `c.origen_veredicto LIKE 'otra_plaza%'`;
/**
 * Lo que el documento NO dice. ⛔ Nunca se mezcla con "es propia": el hueco es un vacío de
 * DATOS, y darlo por propio es justo el error que esta fase existe para no cometer (ADR-056).
 */
const PLAZA_SIN_DECLARAR = `c.origen_veredicto IN ('sin_centro','centro_no_dice_plaza','centro_fuera_de_catalogo','sucursal_sin_centro_propio','sin_dato_kepler')`;


export interface ReceiptFile {
  role: string; url: string; public_id?: string; kind?: string; name?: string;
  // Por-archivo (RE.5.2): hash del contenido (anti-hoja-duplicada) + OCR propio (cada hoja se lee).
  sha256?: string;
  ocr_folio?: string | null;
  ocr_total?: number | null;
  ocr_fecha?: string | null;
  ocr_rfc?: string | null;
  /** `[RE.42]` Posible duplicado que no se pudo probar: no frenó, y se deja escrito para el revisor. */
  dup_aviso?: { sucursal: string; folio: string; motivo: MotivoDuplicado; mensaje: string };
}

/** Coincidencia de duplicado (misma hoja por hash, o folio ya subido). */
/**
 * ⭐ `[RE.31]` Una hoja repetida, y **si la entrada donde ya vive sigue existiendo en Kepler**.
 *
 * `vigente: false` = la evidencia está pegada a una entrada que el ERP ya BORRÓ. Ese duplicado no
 * protege nada: es un fantasma, y bloquear contra él le impide al capturista pegar la factura en
 * la entrada nueva que la reemplazó.
 *
 * Caso real (2026-09-25, prod): la entrada `08/0000018` de DULCES LAS DELICIAS se borró en Kepler
 * y la misma factura se recapturó como `08/0000054`. El espejo ya no tiene la 18, pero su
 * evidencia sí, así que la pantalla decía *"Este PDF ya está subido en la entrada 08/0000018"* y
 * no dejaba subirlo. Medido: **3 de 329 evidencias (0.9%)** apuntan a una entrada que ya no está.
 */
export interface DuplicateHit {
  reason: 'file' | 'folio';
  /**
   * ⭐ `[RE.42]` Qué tan seguro es. `bloquea` = misma hoja, o mismo folio del MISMO emisor probado.
   * `avisa` = mismo folio sin poder probar el emisor: se muestra, NO frena. La decisión vive en el
   * servidor (`documento-duplicado.ts`) para que las pantallas no la reimplementen cada una.
   */
  nivel: 'bloquea' | 'avisa';
  motivo: MotivoDuplicado;
  /** Con qué se decidió quién emitió el papel (`null` = no se pudo). */
  emisor: FuenteEmisor | null;
  /** Texto listo para la pantalla. */
  mensaje: string;
  sucursal: string;
  folio: string;
  proveedor?: string | null;
  /** Total leído del papel que ya estaba. */
  monto?: number | null;
  /** `false` = la entrada ya no existe en el espejo de Kepler. No bloquea; se avisa. */
  vigente: boolean;
  /** `[RE.88]` La otra entrada cita la MISMA factura en Kepler: no es un error, la mercancía llegó en dos entradas. */
  misma_factura?: MismaFacturaDuplicado | null;
}

export interface ListReceiptsQuery {
  /**
   * `pendiente` = sin evidencia · `por_validar` = evidencia esperando decisión (la cola del
   * revisor) · `descartada` = RE.20.3, las que nunca van a tener factura. Las descartadas salen
   * de todos los demás estados: sólo se ven pidiéndolas por su nombre.
   */
  estado?: 'pendiente' | 'con_comprobante' | 'por_validar' | 'validado' | 'rechazado' | 'descartada' | string;
  from?: string;
  to?: string;
  search?: string;
  limit?: number;
  /** RE.13.0 — alcance: códigos de sucursal ya intersectados con lo que el usuario puede ver. */
  warehouse_codes?: string[] | null;
  /** Antigüedad mínima en días (worklist del capturista: "mostrame lo atrasado"). */
  dias_min?: number;
  /**
   * `[RE.25]` — **el cuadre del documento**, eje distinto del `estado`.
   *   `cuadra`        → importe Y proveedor concuerdan: no necesita ojo humano.
   *   `revisar`       → algo no concuerda, y `cuadre_motivo` dice qué.
   *   `sin_datos`     → el OCR no leyó nada comparable: se re-escanea, no se revisa.
   *   `sin_evidencia` → todavía no hay remisión adjunta.
   */
  cuadre?: 'cuadra' | 'revisar' | 'sin_datos' | 'sin_evidencia' | string;
  /** `[RE.35.5]` La Bandeja: el veredicto del expediente (sólo las que tienen documento). */
  bandeja?: 'auto' | 'revisar' | 'sin_cfdi_aun';
  /** `[RE.35.5]` El Hallazgo: qué hacer y con quién. */
  hallazgo?: ExpedienteHallazgo;
  /**
   * `[RE.51]` De qué entradas se calcula el expediente. `todo` (default) = todo el universo, con los
   * conteos de la Bandeja · `pagina` = sólo los renglones de la página, y `expediente` (los conteos)
   * sale nulo: se piden aparte. Con `bandeja` o `hallazgo` se calcula todo igual — filtran por él.
   */
  expediente_lote?: 'pagina' | 'todo';
  /** `rezago` = lo anterior a `reception_start` · `al_dia` (default) = de la fecha de arranque en adelante. */
  carril?: 'al_dia' | 'rezago' | 'todo';
  /**
   * `antiguedad` (default) = lo más viejo primero, que es el orden de trabajo ·
   * `reciente` = el orden anterior · `monto` · `riesgo` = descuadre y monto primero (cola del revisor).
   *
   * RE.20.2 — `fecha` y `proveedor` son las que se alternan desde el encabezado de la tabla.
   * `antiguedad`/`reciente` son las dos direcciones de `fecha` con nombre propio: quedan porque
   * las pide el control segmentado y viven en estado guardado.
   */
  orden?: 'antiguedad' | 'reciente' | 'monto' | 'riesgo' | 'fecha' | 'proveedor';
  /**
   * Dirección del orden. Sin esto un encabezado clickeable **miente**: dibuja la flecha de
   * "descendente" y no puede invertirse. Si no viene, cada clave usa la suya
   * (fecha↑ · proveedor↑ · monto↓ · riesgo↓).
   */
  dir?: 'asc' | 'desc';
  /**
   * `[RE.20.1]` — **el lente**: las MISMAS filas contestando dos preguntas distintas.
   *   `proceso` (default) → *¿tengo el papel?* — evidencia, días, gemela, descarte.
   *   `dinero`            → *¿cuánto pagamos?* — OC, vale, factura, ajuste ligado y **neto**.
   *
   * Era una pantalla aparte (*Compras 360*): misma fila, misma entidad, dos listas globales y
   * nadie sabía cuál abrir. El join de ajustes es caro, así que sólo se paga con `dinero`.
   */
  lente?: 'proceso' | 'dinero';
  /** Sólo con `lente=dinero`. `con`/`sin` = tiene ajuste ligado · `operativo`/`comercial` = de qué tipo. */
  ajuste?: 'con' | 'sin' | 'operativo' | 'comercial';
  /** Sólo con `lente=dinero`. Entradas que se ligaron (o no) a una orden de compra. */
  con_oc?: 'con' | 'sin';
  /**
   * `[DM.19]` — **de qué PLAZA es la compra**, que no es lo mismo que en qué servidor se
   * capturó (eso es `origen`: `oficinas` | `sucursal`).
   *
   * En la sucursal `00` sólo **2,267 de 9,326** órdenes de entrada son del CEDIS; **5,820 por
   * $219,380,811 son de otras siete plazas**, y lo dice el propio Kepler en `kdm1.c12` ⋈
   * `kepler_ods.kdxv`. Sin este filtro, el CEDIS carga compras que no le corresponden.
   *
   *   `propia`       → el centro de compra es el de esta misma sucursal.
   *   `otra`         → es de otra plaza (nombrada cuando la evidencia alcanza).
   *   `sin_declarar` → el documento no dice de quién es. **No es lo mismo que "es del CEDIS"**:
   *                    son 1,239 por $91.5M, concentrados en nov-2025 → ene-2026.
   */
  plaza?: 'propia' | 'otra' | 'sin_declarar';
  page?: number;
  pageSize?: number;
}

/**
 * `[RE.20.1]` — categorías de ajuste que son **beneficio negociado**, no un problema. 3 de cada
 * 4 ajustes son de éstas; el resto (faltante, mal estado, no solicitado…) sí es algo que salió
 * mal. Se parten para que la pantalla deje de pintar de rojo un apoyo de marca.
 *
 * Duplicado a propósito de `purchase-adjustments.service` (libs/commercial): son dos dominios
 * leyendo la MISMA tabla de `analytics.*`, y acoplar `finance` → `commercial` por una lista de
 * tres strings es peor que repetirla. Si crece, sube a `platform-core`.
 */
// `[RE.35.5]` La lista vive en receipt-match.ts (la comparte el expediente).

export interface AttachReceiptDto {
  sucursal?: string;
  folio?: string;
  files?: ReceiptFile[];
  ocr?: Partial<RemisionFields> & { ocr_status?: string };
  comentarios?: string;
}

/** RE.11.2 — un renglón conciliado. `[RE.53]` El tipo, las tolerancias y el emparejamiento viven en el motor puro. */
export type { ReconciledLine } from './conciliar-renglones';

/**
 * `[RE.50]` La fila **CRUDA** que devuelve la consulta de comprobantes, antes de convertirla.
 *
 * ⚠️ Cada importe es `string | number`, nunca `number`: los `numeric` de Postgres llegan como
 * **texto** por el driver, y por eso cada uno pasa por `Number(...)` en el `map` de abajo. Si
 * alguien los declarara `number`, el tipo diría que la conversión sobra — y sin ella la tabla
 * suma dinero concatenando (`[RE.20.1]`).
 *
 * El índice de cadena existe porque el `map` hace `...r`: la consulta trae más columnas de las
 * que se nombran acá (y `dinero` agrega otras cinco), y todas viajan al renglón de salida.
 */
type FilaComprobanteCruda = {
  sucursal: string;
  folio: string;
  /** Cuántos comprobantes tiene el renglón. `0` = todavía sin documento. */
  deposits: number;
  /** `[RE.86]` Ligada con motivo a una factura compartida: su documento es la factura de otra entrada. */
  factura_compartida?: boolean;
  /** `[RE.87]` El proveedor es la propia empresa: movimiento interno, no lleva factura. */
  interna?: boolean;
  monto: string | number;
  dias: string | number;
  dias_espera: string | number | null;
  gemela_monto: string | number | null;
  gemela_delta: string | number | null;
  gemela_score: string | number | null;
  discrepancy_amount: string | number | null;
  /** Sólo con el lente de dinero (`dinero`); si no, no vienen. */
  factura?: string | number;
  ajuste?: string | number;
  neto?: string | number;
  n_ajuste?: string | number;
  ajuste_comercial?: string | number;
  ajuste_operativo?: string | number;
  [columna: string]: unknown;
};

/**
 * `[PQ.81]` **El folio de la ORDEN DE ENTRADA (X-A-40) de la que viene esta entrada.** La lista es de
 * aplicaciones (X-A-20, «Aplica Orden Entrada») y Kepler numera las dos por separado: medido el
 * 2026-11-06, en 3,198 de 3,391 aplicaciones de 90 días el folio NO es el de su orden. Edgar buscó
 * «1062» pensando en la orden de entrada 0001062 (la de 800 paquetes) y la pantalla le dio la
 * aplicación 0001062, que viene de la orden 0001065: la tomó por corregida. La vista no publica
 * `ap.c39` (la usa para llegar al vale), así que se lee aquí, por el índice `idx_kdm1_xa_doc`.
 * Correlacionada con el alias `c` (`analytics.erp_goods_receipts`).
 */
const ORDEN_ENTRADA_SQL = `(SELECT NULLIF(btrim(oe.c39), '') FROM kepler_ods.kdm1 oe
  WHERE oe.sucursal = c.sucursal AND oe.c2 = 'X' AND oe.c3 = 'A' AND btrim(oe.c4::text) = '20'
    AND btrim(oe.c6) = c.folio AND btrim(oe.c37::text) = '40' LIMIT 1)`;

/**
 * `[PGP.227]` El freno de un CFDI ya leído (`leerFrenosDelRegistro`): el texto, o `null` si se puede usar para la compra.
 * Función y no método: las pruebas de integración llaman los métodos del servicio con su propio `this`.
 */
function textoFrenoNorma(uuid: string, frenos: Map<string, MotivoNorma | null>): string | null {
  const k = uuid.trim().toLowerCase();
  if (!frenos.has(k)) return `No se pudo revisar la norma fiscal de la factura ${uuid.toUpperCase()}: no está en los CFDI descargados`;
  const m = frenos.get(k);
  return m ? `La factura ${uuid.toUpperCase()} no sirve para la compra: ${textoDelFrenoDelRegistro(m)}` : null;
}

@Injectable()
export class GoodsReceiptProofsService {
  private readonly logger = new Logger(GoodsReceiptProofsService.name);

  /**
   * La lectura que el servidor hizo de la hoja FISCAL del paquete: primero factura o
   * remisión, y dentro de ésas la que traiga importe. La preferencia es de dominio y por
   * eso vive acá; el almacén de lecturas es compartido (`OcrReadingsService`).
   */
  private pickVerifiedReading(files: ReceiptFile[]) {
    const scope = this.tenantCtx.requireTenantId();
    const esFiscal = (f: ReceiptFile) => f.role === 'factura' || f.role === 'remision';
    const orden = [...files.filter(esFiscal), ...files.filter((f) => !esFiscal(f))];
    let suplente: { fields: RemisionFields; status: string } | null = null;
    for (const f of orden) {
      const hit = this.readings.recall<RemisionFields>(scope, f.sha256);
      if (!hit) continue;
      if (hit.fields.total != null || hit.fields.subtotal != null) return hit;
      if (!suplente) suplente = hit;
    }
    return suplente;
  }

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly cloudinary: CloudinaryService,
    private readonly storage: ObjectStorageService,
    private readonly ocr: LlmExtractorService,
    private readonly readings: OcrReadingsService,
    private readonly scope: ScopeService,
    // `[RE.35.5]` El veredicto del expediente por lote: la Bandeja y el Hallazgo del listado.
    private readonly expediente: GoodsReceiptExpedienteService,
  ) {}

  // ─────────────────── RE.13.0 — parámetros del proceso ───────────────────

  /** Cache por tenant con TTL corto: esto se lee en cada request y cambia una vez al mes. */
  private settingsCache = new Map<string, { at: number; v: ReceiptSettings }>();

  /**
   * Parámetros del tenant. Si la tabla no existe todavía (entorno sin la migración) o no hay
   * fila, devuelve los defaults — nunca revienta. El `hasTable` evita el `try/catch` que
   * envenenaría la transacción del request (gotcha 25P02).
   */
  private async settings(trx: any): Promise<ReceiptSettings> {
    const tenantId = this.tenantCtx.requireTenantId();
    const hit = this.settingsCache.get(tenantId);
    if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.v;
    let v = SETTINGS_DEFAULT;
    if (await trx.schema.withSchema('finance').hasTable('receipt_settings')) {
      const row = await trx('finance.receipt_settings').where({ tenant_id: tenantId }).first();
      if (row) {
        v = {
          reception_start: soloFecha(row.reception_start, RECEPTION_START_DEFAULT),
          match_tolerance: Number(row.match_tolerance),
          sla_capture_days: Number(row.sla_capture_days),
          sla_review_days: Number(row.sla_review_days),
          bulk_max_files: Number(row.bulk_max_files),
        };
      }
    }
    this.settingsCache.set(tenantId, { at: Date.now(), v });
    return v;
  }

  /** Para el front: los parámetros vigentes (semáforo, tolerancia, tope de lote). */
  async getSettings(): Promise<ReceiptSettings> {
    return this.tk.run(async (trx) => this.settings(trx));
  }

  /**
   * Guarda los parámetros del proceso. Existía el GET desde RE.13.0 pero **no el PUT**: la
   * fecha de arranque y el SLA sólo se podían mover con un UPDATE a mano en la DB, contra la
   * regla de que el dato operativo se administra desde la interfaz. Esto es la pestaña
   * "Ajustes" del Centro de control.
   *
   * Los rangos se validan acá porque cada uno rompe algo distinto si se va de rango:
   * `reception_start` hacia atrás mete el rezago histórico (que nunca tendrá comprobante) al
   * % de cobertura y el número deja de servir para exigirle a nadie; una tolerancia grande
   * hace que "cuadra" deje de significar algo.
   */
  async saveSettings(p: Partial<ReceiptSettings>, actor?: string): Promise<ReceiptSettings> {
    const tenantId = this.tenantCtx.requireTenantId();
    const cur = await this.getSettings();
    const next: ReceiptSettings = {
      reception_start: (p.reception_start ?? cur.reception_start).slice(0, 10),
      match_tolerance: p.match_tolerance != null ? Number(p.match_tolerance) : cur.match_tolerance,
      sla_capture_days: p.sla_capture_days != null ? Number(p.sla_capture_days) : cur.sla_capture_days,
      sla_review_days: p.sla_review_days != null ? Number(p.sla_review_days) : cur.sla_review_days,
      bulk_max_files: p.bulk_max_files != null ? Number(p.bulk_max_files) : cur.bulk_max_files,
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next.reception_start)) {
      throw new BadRequestException('reception_start debe ser una fecha AAAA-MM-DD');
    }
    const rango = (v: number, min: number, max: number, campo: string) => {
      if (!Number.isFinite(v) || v < min || v > max) {
        throw new BadRequestException(`${campo} fuera de rango (${min}–${max})`);
      }
    };
    rango(next.match_tolerance, 0, 500, 'match_tolerance');
    rango(next.sla_capture_days, 1, 60, 'sla_capture_days');
    rango(next.sla_review_days, 1, 60, 'sla_review_days');
    rango(next.bulk_max_files, 1, 200, 'bulk_max_files');

    await this.tk.run(async (trx) => {
      await trx('finance.receipt_settings')
        .insert({ tenant_id: tenantId, ...next, updated_at: trx.fn.now(), updated_by: actor || null })
        .onConflict('tenant_id')
        .merge();
    });
    // El cache es por proceso y tiene TTL de 1 min; se invalida acá para que el cambio se vea
    // en el mismo click (en varias instancias, el TTL cierra la diferencia).
    this.settingsCache.delete(tenantId);
    this.logger.log(`receipt_settings actualizados por ${actor || 'sistema'}: arranque=${next.reception_start} tol=${next.match_tolerance} sla=${next.sla_capture_days}/${next.sla_review_days} lote=${next.bulk_max_files}`);
    return next;
  }

  /**
   * ¿Existe la columna/tabla? Cacheado por proceso. Sirve para que el código funcione en un
   * entorno donde la migración de la fase todavía no corrió, **sin** un `try/catch` que
   * envenenaría la transacción del request (25P02).
   */
  private objCache = new Map<string, boolean>();
  private async existeCol(trx: any, schema: string, table: string, col: string): Promise<boolean> {
    const k = `${schema}.${table}.${col}`;
    const hit = this.objCache.get(k);
    if (hit !== undefined) return hit;
    const v = await trx.schema.withSchema(schema).hasColumn(table, col);
    this.objCache.set(k, v);
    return v;
  }
  /**
   * `[RE.14.3]` — ¿está la tabla de pares con las columnas de RE.14? Si no (prod desplegado
   * antes de la migración), las vistas siguen funcionando sin la columna de gemela en vez de
   * tronar con «column gem.cedis_monto does not exist».
   */
  private async hayPares(trx: any): Promise<boolean> {
    return this.existeCol(trx, 'analytics', 'erp_goods_receipt_dedup', 'cedis_monto');
  }

  /**
   * LEFT JOIN al par de la misma recepción capturada en oficinas. Alias `gem`, colgado de la
   * CANÓNICA (`c` = la de sucursal). No abre filas: el índice único parcial
   * `ux_grd_canonica_viva` garantiza a lo más un par vigente por canónica.
   */
  private conGemela(qb: any, trx: any, tenantId: string) {
    return qb.leftJoin('analytics.erp_goods_receipt_dedup as gem', (j: any) => {
      j.on('gem.dup_of_sucursal', 'c.sucursal')
        .andOn('gem.dup_of_folio', 'c.folio')
        .andOn('gem.tenant_id', trx.raw('?', [tenantId]))
        .andOnIn('gem.status', PAR_VIGENTE);
    });
  }

  private async existeTabla(trx: any, schema: string, table: string): Promise<boolean> {
    const k = `${schema}.${table}`;
    const hit = this.objCache.get(k);
    if (hit !== undefined) return hit;
    const v = await trx.schema.withSchema(schema).hasTable(table);
    this.objCache.set(k, v);
    return v;
  }

  /**
   * RE.13.2 — deja la decisión en el historial append-only. Best-effort a propósito: si la
   * tabla no existe (entorno sin la migración), la decisión igual se aplica. Perder una línea
   * de historial es malo; no poder validar una factura es peor.
   */
  private async registrarHistorial(
    trx: any,
    // RE.20.3 — `proof_id` puede ser null: descartar una entrada es una decisión sobre la
    // ENTRADA, no sobre una evidencia subida (y justo se descarta lo que nunca va a tener una).
    p: { proof_id: string | null; sucursal: string; folio: string; status_from?: string | null; status_to: string; motivo_codigo?: string | null; motivo?: string | null; actor?: string },
  ): Promise<void> {
    if (!(await this.existeTabla(trx, 'finance', 'goods_receipt_proof_history'))) return;
    await trx('finance.goods_receipt_proof_history').insert({
      tenant_id: trx.raw('public.current_tenant_id()'),
      proof_id: p.proof_id ?? null, sucursal: p.sucursal, folio: p.folio,
      status_from: p.status_from ?? null, status_to: p.status_to,
      motivo_codigo: p.motivo_codigo ?? null, motivo: p.motivo ?? null,
      changed_by: p.actor ?? null,
    });
  }

  /**
   * `[PQ.81]` Las entradas (aplicación X-A-20) cuya ORDEN DE ENTRADA (X-A-40) termina en estos 4
   * dígitos, como llaves (sucursal, folio). Va en un paso aparte y no como `OR` dentro de la
   * consulta: con el `OR` el planificador deja de empujar el filtro adentro de la vista y la
   * búsqueda pasaba de 0.1 s a 1.5 s (medido en prod el 2026-11-06). Así: 25–80 ms + la lista igual.
   * El alcance por sucursal lo sigue aplicando la consulta de la lista.
   */
  private async entradasPorOrden(trx: Knex.Transaction, suf: string): Promise<[string, string][]> {
    const { rows } = await trx.raw(`
      SELECT oe.sucursal, btrim(oe.c6) AS folio FROM kepler_ods.kdm1 oe
       WHERE oe.c2 = 'X' AND oe.c3 = 'A' AND btrim(oe.c4::text) = '20' AND btrim(oe.c37::text) = '40'
         AND right(regexp_replace(oe.c39, '\\D', '', 'g'), 4) = ?
       LIMIT 200`, [suf]);
    return (rows as { sucursal: string; folio: string }[]).map((r) => [r.sucursal, r.folio]);
  }

  /**
   * Sucursales que el usuario puede LEER, ya intersectadas con lo que pidió por query param.
   * `null` = sin filtro (alcance `all` y no pidió nada) · `[]` = no ve ninguna (fail-closed).
   *
   * Se resuelve FUERA de `tk.run`: `ScopeService` usa su propia conexión y no tiene sentido
   * tenerla dentro de la transacción del request.
   */
  private async sucursalesVisibles(pedido?: string[] | null): Promise<string[] | null> {
    const s = await this.scope.current();
    return this.scope.intersect(s, 'warehouse', pedido ?? null);
  }

  /**
   * ⛔ **Dos preguntas distintas que se contestaban con el mismo número**, y por eso el selector
   * de sucursal desaparecía al usarlo.
   *
   *  · `visibles` — *¿qué PUEDE ver esta persona?* No depende del filtro. Es lo que la pantalla
   *    necesita para decidir si ofrece el selector y con qué opciones lo llena.
   *  · `filtrado` — *¿qué está viendo AHORA?* = lo anterior recortado a lo que pidió. Va al WHERE.
   *
   * La respuesta publicaba `filtrado` bajo el nombre `alcance`, así que al elegir una sucursal
   * el front recibía una lista de UNO. Con eso: `variasSucursales()` (`length > 1`) daba false y
   * **escondía el control entero**, y `sucursalOpts()` se quedaba con esa única opción. El filtro
   * seguía puesto, sin control para cambiarlo ni para soltarlo — y como viaja en la URL
   * (`?suc=`), recargar tampoco rescataba: la única salida era editar la barra de direcciones.
   * Pasaba en las TRES pantallas que leen este campo (listado, pendientes y revisión).
   *
   * El nombre ya decía cuál de las dos correspondía: *alcance* es lo que alcanzás a ver, no lo
   * que estás mirando. Y `total_visibles` —la longitud— queda bien por el mismo cambio.
   */
  private async alcanceSucursales(pedido?: string[] | null): Promise<{
    visibles: string[] | null;
    filtrado: string[] | null;
  }> {
    const s = await this.scope.current();
    return {
      visibles: this.scope.intersect(s, 'warehouse', null),
      filtrado: this.scope.intersect(s, 'warehouse', pedido ?? null),
    };
  }

  /**
   * `[RE.20.6]` — **el alcance también manda al ESCRIBIR.** El permiso dice *qué* podés hacer;
   * el alcance dice *sobre qué*. Tener `_VALIDAR` no es tener `_VALIDAR sobre CEDIS`.
   *
   * `validate`, `reject` y `descartar` recibían el id (o la sucursal) por la ruta y escribían
   * donde les dijeran: los filtros de las LISTAS estaban scopeados, pero **nadie pasa por la
   * lista para hacer un POST**. Auditado 2026-08-29: **9 `encargado_tienda` tienen `_VALIDAR`
   * con alcance `own`** — gente real, con permiso acotado y ninguna barrera. En `descartar` el
   * incentivo es directo: descartar **saca la fila del denominador de cobertura**, que es el
   * número por el que se le exige a esa sucursal.
   *
   * Delega en `scope.assertCanWrite` y NO en `sucursalesVisibles`, que es el alcance de
   * LECTURA: `mode_write` es lo que permite "ve las 3 de su zona, captura sólo en la suya", y
   * usar el de lectura para autorizar una escritura afloja el control sin que se note.
   * `attach` ya lo hacía así — esto lo vuelve la regla y no la excepción.
   */
  private async exigirAlcance(sucursal: string): Promise<void> {
    await this.scope.assertCanWrite('warehouse', String(sucursal));
  }

  /**
   * Lista las órdenes de entrada de Kepler (espejo `analytics.erp_goods_receipts`)
   * con el estado de su remisión adjunta (LEFT JOIN a `finance.goods_receipt_proofs`).
   *
   * RE.13.0 — tres cosas que antes no hacía y que sostienen las tres vistas:
   *   1. **Alcance**: filtra por las sucursales que el usuario puede ver (`ScopeService`).
   *      El de Yurécuaro (16 entradas) ya no navega entre las 815 de CEDIS.
   *   2. **Paginación real** con `total`: antes cortaba en 300 filas en silencio mientras
   *      el KPI contaba 1,096 — el usuario no tenía forma de saber qué le faltaba.
   *   3. **Antigüedad y orden de trabajo**: `dias` + `atrasada` por fila, y el orden por
   *      defecto pasa a ser lo MÁS VIEJO primero (una worklist), no lo más reciente.
   */
  async listReceipts(q: ListReceiptsQuery) {
    const tenantId = this.tenantCtx.requireTenantId();
    // `filtrado` filtra; `visibles` se PUBLICA. Ver `alcanceSucursales()`: confundirlos escondía
    // el selector de sucursal justo al usarlo.
    const { visibles, filtrado: alcance } = await this.alcanceSucursales(q.warehouse_codes);
    const pageSize = Math.min(1000, Math.max(1, Number(q.pageSize) || Number(q.limit) || 300));
    const page = Math.max(1, Number(q.page) || 1);
    // `[RE.50]` La frescura corre en PARALELO, en su propia conexión: no depende de la lista.
    const frescuraP = this.frescuraCacheada(tenantId);
    frescuraP.catch(() => undefined); // si la lista truena antes de esperarla, no queda colgada

    return this.tk.run(async (trx) => {
      /*
       * ⛔ `[RE.50]` La temporal de abajo exige una transacción de lectura-escritura, y las cuentas
       * personales que leen prod desde desarrollo abren en sólo lectura por default: la lista
       * respondía 500 en ~20 ms. Se pide aquí, ANTES de cualquier consulta (después ya no se puede;
       * el `SET LOCAL` del tenant no cuenta como consulta). No abre escrituras: esas cuentas no
       * tienen privilegio sobre ninguna tabla real (medido: 0 de 802), y el control negativo —un
       * UPDATE en esta misma transacción— responde «permission denied». En prod es un no-op.
       */
      await trx.raw('SET TRANSACTION READ WRITE');
      const cfg = await this.settings(trx);
      const conMotivoCol = await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'motivo_codigo');
      // `[RE.25]` Sin la migración aplicada la lista sigue viva: el cuadre queda en `sin_datos`
      // (que es la verdad — nadie lo evaluó) en vez de tronar con «column does not exist».
      const conMatchCols = await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'prov_score');
      // `[RE.26.2]` El folio interno se pregunta APARTE, aunque llegó en la misma migración.
      // Prod aplicó esa migración cuando traía 3 columnas; después le agregué estas 2, y Knex ya
      // la tenía registrada, así que nunca corrieron. Un solo `existeCol` para los dos grupos dio
      // por presentes columnas que no estaban → 500 en toda la lista. Cada grupo que puede llegar
      // en un despliegue distinto se prueba solo.
      const conFolioCols = await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'folio_interno');
      const hayPares = await this.hayPares(trx);
      const hayDesc = await this.hayDescartes(trx);
      // `[RE.86]` «Tiene papel» = un comprobante subido O una factura compartida ligada (con motivo): su documento
      // ES la factura original. La misma expresión en el filtro, la fila y los conteos.
      const ligaComp = tieneLigaCompartidaSql(await hayLigaCompartida(trx));
      const conPapel = `(d.n IS NOT NULL OR ${ligaComp})`;
      // `[RE.87]` La entrada INTERNA (el proveedor es la propia empresa): no lleva factura. Sale de lo que se pide y
      // de los conteos, y se cuenta aparte; se ve pidiéndola por su nombre (`estado=interna`), con su motivo.
      const internaSql = esEntradaInternaSql(await this.existeCol(trx, 'catalog', 'suppliers', 'is_internal'));
      // [PQ.81] las entradas cuya ORDEN DE ENTRADA termina en esos dígitos (ver entradasPorOrden)
      const terminoFolio = (q.search || '').trim();
      const porOrden = /^\d{1,4}$/.test(terminoFolio) ? await this.entradasPorOrden(trx, terminoFolio.padStart(4, '0')) : [];
      // RE.20.1 — el lente del dinero. El join de ajustes es caro (agrupa toda la tabla de
      // devoluciones/notas), así que sólo entra cuando alguien lo pide.
      const dinero = q.lente === 'dinero';

      /**
       * ⭐ `[RE.49]` La vista `analytics.erp_goods_receipts` se evalúa UNA vez por petición.
       *
       * Es viva sobre el ODS y cuesta ~300 ms por evaluación (mediana de 5 corridas en prod,
       * 2026-10-21: 342/291/293/296/300 ms). Esta petición la evaluaba hasta 7 veces EN SERIE —
       * llaves de la bandeja, entradas del expediente, filas, total, totales de dinero, KPIs—, y
       * en `pg_stat_statements` cada una salía en 330 a 1,300 ms: varios segundos de carga.
       *
       * Ahora el universo (tenant + sin copia CEDIS + alcance + carril + rango, lo que las tres
       * consultas tienen en común) se vuelca a una tabla TEMPORAL de la transacción y todas leen de
       * ahí. Cada consulta conserva TODOS sus filtros: sólo cambia la fuente, no el SQL de negocio.
       * `ON COMMIT DROP` la borra al cerrar la transacción; el nombre es único por si la misma
       * transacción pide la lista dos veces.
       *
       * ⛔ El `ANALYZE` es OBLIGATORIO (~65 ms). Sin estadísticas, el planificador estima que los
       * filtros que cada consulta conserva no dejan casi nada, elige nested loop y recalcula el
       * agregado de evidencias POR FILA: medido, salía MÁS LENTO que antes (2.7–3.4 s contra
       * 2.2–2.4 s). Con `ANALYZE`, misma corrida, alternado, 3 veces — la secuencia de 5 consultas
       * de esta petición: antes 2,101 / 1,997 / 2,048 ms → después 392 / 521 / 495 ms.
       *
       * ⛔ No es una copia de la tabla (regla 2): vive lo que dura la petición y se arma de la vista
       * viva en cada una — la frescura es la misma de antes (ADR de «al momento» intacto).
       */
      /*
       * ⛔ `[RE.50]` En una transacción de SÓLO LECTURA Postgres rechaza todo `CREATE`, también el
       * de una temporal: «cannot execute CREATE TABLE AS in a read-only transaction». Las cuentas
       * personales que leen prod desde desarrollo (`edgar`, `david`… — REP.0.6) abren así por
       * default, y la lista entera respondía 500 en ~20 ms (medido el 2026-10-27). No se apaga el
       * candado: sin temporal, cada consulta lee la vista con sus mismos filtros (lo de antes de
       * RE.49 — más lento, igual de correcto). En prod (`app_runtime`) la temporal sigue.
       */
      const soloLectura = Boolean((await trx.raw(`SELECT current_setting('transaction_read_only') = 'on' AS ro`)).rows?.[0]?.ro);
      let universo = 'analytics.erp_goods_receipts';
      if (!soloLectura) {
        universo = `tmp_gr_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
        const uq = trx('analytics.erp_goods_receipts as c').select('c.*')
          .where('c.tenant_id', tenantId).whereRaw('c.dup_of_folio IS NULL');
        if (alcance) { if (alcance.length) uq.whereIn('c.sucursal', alcance); else uq.whereRaw('false'); }
        if (q.carril === 'rezago') uq.where('c.receipt_date', '<', cfg.reception_start);
        else if (q.carril !== 'todo') uq.where('c.receipt_date', '>=', cfg.reception_start);
        if (q.from) uq.where('c.receipt_date', '>=', q.from);
        if (q.to) uq.where('c.receipt_date', '<=', q.to);
        const { sql: uSql, bindings: uBind } = uq.toSQL();
        /*
         * ⭐ `[RE.50]` Sin ciclos anidados SÓLO al armar el universo. El planificador estima 1 fila
         * donde la vista da ~3,000 y recorre el CTE `pc` (148 filas) una vez POR ENTRADA. Medido
         * contra prod el 2026-10-27, alternado 3+3: 514/438/389 ms → 246/201/244 ms, con el MISMO
         * resultado (md5 de las 3,002 filas idéntico en los dos modos; control: dos corridas del mismo
         * modo empatan). Se regresa al default enseguida: las consultas de abajo leen la temporal, que
         * ya tiene `ANALYZE`, y no se tocan.
         */
        await trx.raw('SET LOCAL enable_nestloop = off');
        await trx.raw(`CREATE TEMP TABLE ?? ON COMMIT DROP AS ${uSql}`, [universo, ...uBind]);
        await trx.raw('SET LOCAL enable_nestloop = on');
        await trx.raw('ANALYZE ??', [universo]);
      }
      const fuente = `${universo} as c`;

      /**
       * Ajustes LIGADOS a la entrada: devoluciones (X-D-40) y notas de crédito (X-D-55).
       *
       * ⚠️ Se liga por **(sucursal, entrada_folio)** y NO sólo por folio: el folio de Kepler
       * **no es único entre sucursales** (1,106 folios viven en más de una), y con el join
       * pelado una devolución de la 00 se le pegaba a las entradas 02 y 03 del mismo folio,
       * atribuyéndole el ajuste a OTRO proveedor. Verificado 2026-08-25 (folio `0000505`).
       */
      //
      // `[RE.64]` La fuente es `AJUSTES_KEPLER_SQL` (lo que `kdxf` aplicó a la entrada + lo que nombra su entrada
      // en c39, sin canceladas) y NO `analytics.erp_purchase_adjustments`: ése ligaba por c39, vacío en el 100 %
      // de las X-D-55, y la columna salía «—» en 3,449 compras. Es el MISMO primitivo que lee el expediente:
      // la columna y el panel no pueden contar distinto. La llave sigue siendo (sucursal, folio).
      //
      // ⭐ Como el universo (RE.49): la consulta entra a `base()`, que corre hasta tres veces por petición
      // (filas, total, totales de dinero), y cada una cuesta ~90 ms (medido 2026-11-10: la consulta de totales
      // pasó de 417–437 a 509–532 ms con el subquery directo). Se agrega UNA vez a una temporal de la
      // transacción con `ANALYZE`; en sólo lectura (cuentas de desarrollo, RE.50) se queda el subquery.
      let adj = trx.raw(`(${AJUSTES_KEPLER_POR_ENTRADA_SQL}) AS a`);
      if (dinero && !soloLectura) {
        const tAdj = `tmp_adj_${process.pid}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
        await trx.raw(`CREATE TEMP TABLE ?? ON COMMIT DROP AS ${AJUSTES_KEPLER_POR_ENTRADA_SQL}`, [tAdj]);
        await trx.raw('ANALYZE ??', [tAdj]);
        adj = trx.raw('?? AS a', [tAdj]);
      }
      // TODOS los `array_agg` de este subquery comparten EL MISMO orden (`PROOF_ORDER`): si
      // cada campo se ordenara por su cuenta, la fila podía decir "Rechazado" y traer el
      // `monto_match` de otro depósito. Y el desempate no es cosmético — ver `PROOF_ORDER`.
      const dep = trx('finance.goods_receipt_proofs')
        .select('sucursal', 'folio')
        .count('* as n')
        .select(trx.raw(`(array_agg(id ORDER BY ${PROOF_ORDER}))[1] AS last_id`))
        .select(trx.raw(`(array_agg(status ORDER BY ${PROOF_ORDER}))[1] AS last_status`))
        .select(trx.raw(`(array_agg(created_at ORDER BY ${PROOF_ORDER}))[1] AS last_at`))
        .select(trx.raw(`(array_agg(discrepancy_amount ORDER BY ${PROOF_ORDER}))[1] AS last_disc`))
        // Quién la subió (para la segregación de funciones: el revisor no valida lo propio) y
        // por qué se devolvió (la sucursal necesita ver el motivo en su worklist).
        .select(trx.raw(`(array_agg(created_by ORDER BY ${PROOF_ORDER}))[1] AS last_by`))
        .select(trx.raw(`(array_agg(motivo_rechazo ORDER BY ${PROOF_ORDER}))[1] AS last_motivo`))
        .select(trx.raw(conMotivoCol
          ? `(array_agg(motivo_codigo ORDER BY ${PROOF_ORDER}))[1] AS last_motivo_codigo`
          : `NULL::text AS last_motivo_codigo`))
        // `[RE.79]` Cuadra DERIVADO de lo guardado con la regla de Francisco (`sqlEvidenciaCuadra`), no el `monto_match` de ±$1.
        .select(trx.raw(`bool_or(${sqlEvidenciaCuadra()}) AS any_match`))
        // `[RE.25]` Las señales del proveedor viajan con EL MISMO `PROOF_ORDER` que el resto:
        // si se ordenaran por su cuenta, la fila podría mostrar el importe de un comprobante y
        // el proveedor de otro. `bool_or` sería peor todavía — bastaría un intento viejo con el
        // RFC bien leído para declarar corroborado al proveedor de un comprobante que no lo está.
        .select(trx.raw(conMatchCols
          ? `(array_agg(prov_score ORDER BY ${PROOF_ORDER}))[1] AS prov_score`
          : `NULL::numeric AS prov_score`))
        .select(trx.raw(conMatchCols
          ? `(array_agg(prov_rfc_match ORDER BY ${PROOF_ORDER}))[1] AS prov_rfc_match`
          : `NULL::boolean AS prov_rfc_match`))
        .select(trx.raw(conMatchCols
          ? `(array_agg(paquete_ok ORDER BY ${PROOF_ORDER}))[1] AS paquete_ok`
          : `NULL::boolean AS paquete_ok`))
        .select(trx.raw(conFolioCols
          ? `(array_agg(folio_interno ORDER BY ${PROOF_ORDER}))[1] AS folio_interno`
          : `NULL::text AS folio_interno`))
        .select(trx.raw(conFolioCols
          ? `(array_agg(folio_interno_ok ORDER BY ${PROOF_ORDER}))[1] AS folio_interno_ok`
          : `NULL::boolean AS folio_interno_ok`))
        .groupBy('sucursal', 'folio')
        .as('d');

      /**
       * `[RE.35.5]` El veredicto del expediente, por lote, sobre el UNIVERSO del listado (alcance +
       * carril + periodo, sólo los documentos ESPERANDO DECISIÓN —subidos, ni validados ni devueltos— y
       * no descartados: es la bandeja de trabajo, así los conteos coinciden con las filas). Da los conteos de la
       * Bandeja y del Hallazgo, y si se pidió una de las dos, las llaves que pasan el filtro — se
       * aplican ANTES de paginar, o la página 2 contaría otra cosa que la 1.
       */
      let resumen: { filas: Map<string, ExpedienteResumenFila>; conteos: ExpedienteConteos } | null = null;
      let filtroLlaves: string[][] | null = null;
      /*
       * ⭐ `[RE.51]` Con `expediente_lote=pagina` (y sin filtrar por Bandeja ni Hallazgo) el expediente
       * se calcula SÓLO para los renglones de la página: el de cada entrada no depende del lote (ve sólo
       * los CFDI de su ventana). Medido en frío el 2026-10-27: el lote completo (~1,400 entradas) eran
       * ~5 s de los ~5.3 de la petición. Los conteos de la Bandeja, que sí necesitan todo, se piden
       * aparte y aquí salen nulos — no unos conteos de la página que se leerían como los de todo.
       */
      // `[RE.101]` También en el lente de proceso: Captura pide el expediente de su página para la marca del SAT de
      // cada renglón, sin pagar el join de ajustes del lente de dinero. Sin `expediente_lote=pagina` nada cambia.
      const expPorPagina = q.expediente_lote === 'pagina' && !q.bandeja && !q.hallazgo;
      /** Las llaves que juzga el expediente: universo + esperando decisión + no descartadas. */
      const llavesDelExpediente = () => {
        const u = trx(fuente)
          .join(dep, (j) => { j.on('c.sucursal', 'd.sucursal').andOn('c.folio', 'd.folio'); })
          .where('c.tenant_id', tenantId).whereRaw('c.dup_of_folio IS NULL')
          .whereRaw(`d.last_status = 'recibido'`)
          .whereRaw(`NOT ${internaSql}`); // [RE.87] la interna no espera decisión
        if (alcance) { if (alcance.length) u.whereIn('c.sucursal', alcance); else u.whereRaw('false'); }
        if (q.carril === 'rezago') u.where('c.receipt_date', '<', cfg.reception_start);
        else if (q.carril !== 'todo') u.where('c.receipt_date', '>=', cfg.reception_start);
        if (q.from) u.where('c.receipt_date', '>=', q.from);
        if (q.to) u.where('c.receipt_date', '<=', q.to);
        if (hayDesc) {
          u.whereNotExists(trx('finance.goods_receipt_discards as x').whereRaw('x.tenant_id = c.tenant_id AND x.sucursal = c.sucursal AND x.folio = c.folio'));
        }
        return u;
      };
      if (dinero && !expPorPagina) {
        const llaves = (await llavesDelExpediente().select('c.sucursal', 'c.folio')) as { sucursal: string; folio: string }[];
        // `[RE.49]` Las llaves salen del universo: el expediente lee sus entradas de la misma temporal.
        resumen = await this.expediente.resumenLote(trx, tenantId, llaves, universo);
        if (q.bandeja || q.hallazgo) {
          filtroLlaves = [];
          for (const [k, v] of resumen.filas) {
            if (q.bandeja && v.cubo !== q.bandeja) continue;
            if (q.hallazgo && !v.hallazgos.includes(q.hallazgo)) continue;
            const i = k.indexOf('/'); filtroLlaves.push([k.slice(0, i), k.slice(i + 1)]);
          }
        }
      }

      /** Todos los filtros, sin select ni orden: lo comparten las filas, el total y los KPIs. */
      const base = () => {
        const b = trx(fuente)
          .leftJoin(dep, (j) => { j.on('c.sucursal', 'd.sucursal').andOn('c.folio', 'd.folio'); })
          .where('c.tenant_id', tenantId)
          .whereRaw('c.dup_of_folio IS NULL'); // RE.12 — oculta la copia CEDIS ('00'); evidencia una sola vez en la canónica
        // RE.14.3 — el par entra en el `base()` y no sólo en el select porque **también se busca
        // por él**: el usuario tiene en la mano el folio de oficinas tan seguido como el suyo.
        if (hayPares) this.conGemela(b, trx, tenantId);
        // RE.20.1 — el ajuste entra al `base()` (no sólo al select) porque también FILTRA:
        // "sólo las que tienen nota de crédito" es la pregunta con la que se abre este lente.
        if (dinero) {
          b.leftJoin(adj, (j: any) => { j.on('c.sucursal', 'a.sucursal').andOn('c.folio', 'a.entrada_folio'); });
          // "Con ajuste" = tiene ajuste LIGADO aunque el monto sea $0: los X-D-40 de faltante
          // se capturan en 0 y son justo los que hay que mirar. Filtrar por monto ≠ 0 se comía
          // 3 de cada 12.
          if (q.ajuste === 'con') b.whereRaw('COALESCE(a.n_ajuste,0) > 0');
          else if (q.ajuste === 'sin') b.whereRaw('COALESCE(a.n_ajuste,0) = 0');
          else if (q.ajuste === 'operativo') b.whereRaw('COALESCE(a.ajuste_operativo,0) <> 0');
          else if (q.ajuste === 'comercial') b.whereRaw('COALESCE(a.ajuste_comercial,0) <> 0');
          if (q.con_oc === 'con') b.whereRaw(`COALESCE(c.oc_folio,'') <> ''`);
          else if (q.con_oc === 'sin') b.whereRaw(`COALESCE(c.oc_folio,'') = ''`);
        }
        // Alcance: `null` = sin filtro (alcance `all`) · `[]` = no ve ninguna (fail-closed).
        if (alcance) { if (alcance.length) b.whereIn('c.sucursal', alcance); else b.whereRaw('false'); }
        // `[RE.35.5]` Bandeja / Hallazgo: las llaves que pasaron el veredicto (ver arriba).
        if (filtroLlaves) { if (filtroLlaves.length) b.whereIn(['c.sucursal', 'c.folio'], filtroLlaves); else b.whereRaw('false'); }
        // `[DM.19]` — de qué plaza es la compra. Entra al `base()` y no sólo al select porque
        // la pregunta con la que se abre esta vista es "mostrame lo que NO es mío".
        if (q.plaza === 'otra') b.whereRaw(PLAZA_AJENA);
        else if (q.plaza === 'propia') b.whereRaw(`c.origen_veredicto = 'propio'`);
        else if (q.plaza === 'sin_declarar') b.whereRaw(PLAZA_SIN_DECLARAR);
        // Carril: el rezago anterior al arranque se trabaja aparte para que el semáforo del
        // día siga significando algo (ver §7.1 del plan de la fase).
        if (q.carril === 'rezago') b.where('c.receipt_date', '<', cfg.reception_start);
        else if (q.carril !== 'todo') b.where('c.receipt_date', '>=', cfg.reception_start);
        if (q.from) b.where('c.receipt_date', '>=', q.from);
        if (q.to) b.where('c.receipt_date', '<=', q.to);
        // RE.20.3 — las descartadas salen de TODAS las vistas de trabajo. Se ven pidiéndolas
        // por su nombre (`estado=descartada`), que es lo que hace auditable el descarte: si
        // desaparecieran del todo, "descartar" sería la forma rápida de llegar al 100%.
        //
        // JOIN y no subconsulta porque la fila también necesita MOSTRAR el motivo: una
        // descartada sin el porqué a la vista es una fila que desapareció sin explicación.
        if (hayDesc) {
          b.leftJoin('finance.goods_receipt_discards as x', (j: any) => {
            j.on('x.tenant_id', 'c.tenant_id').andOn('x.sucursal', 'c.sucursal').andOn('x.folio', 'c.folio');
          });
          if (q.estado === 'descartada') b.whereNotNull('x.folio'); else b.whereNull('x.folio');
        } else if (q.estado === 'descartada') {
          b.whereRaw('false'); // sin la migración no hay descartadas que mostrar
        }
        // `[RE.87]` Las internas salen de TODAS las vistas de trabajo, como las descartadas, y se ven por su nombre.
        if (q.estado === 'interna') b.whereRaw(internaSql);
        else if (q.estado !== 'descartada') b.whereRaw(`NOT ${internaSql}`);
        if (q.estado === 'pendiente') b.whereRaw(`NOT ${conPapel}`);
        else if (q.estado === 'con_comprobante') b.whereRaw(conPapel);
        else if (q.estado === 'por_validar') b.whereRaw(`d.last_status = 'recibido'`);
        // `[RE.86]` Ligarla a una factura compartida (con motivo) ES la decisión de quien valida.
        else if (q.estado === 'validado') b.whereRaw(`(d.last_status = 'validado' OR ${ligaComp})`);
        else if (q.estado === 'rechazado') b.whereRaw(`d.last_status = 'rechazado'`);
        // `[RE.25]` El cuadre es un eje APARTE del estado del comprobante: `validado` habla del
        // trámite (alguien decidió), `cuadra` habla del documento (los números concuerdan). Una
        // entrada puede estar validada a mano y no cuadrar, y ése es justo el caso a mirar.
        if (q.cuadre) b.whereRaw(`${CUADRE_SQL} = ?`, [String(q.cuadre)]);
        // Antigüedad acotada a hoy: una entrada con fecha futura no tiene días negativos.
        if (Number(q.dias_min) > 0) {
          b.whereRaw('(current_date - LEAST(c.receipt_date, current_date)) >= ?', [Number(q.dias_min)]);
        }
        // Prioridad de identificación: los ÚLTIMOS 4 DÍGITOS del folio de la orden de entrada.
        // Un término de 1–4 dígitos matchea el sufijo del folio (exacto); lo demás va al buscador
        // difuso (proveedor/RFC/OC).
        const term = (q.search || '').trim();
        if (/^\d{1,4}$/.test(term)) {
          // Los últimos 4 dígitos matchean el folio de la sucursal **o el de oficinas**: los dos
          // son "el folio de esa orden" para quien pregunta. Paréntesis obligatorios — sin ellos
          // el OR se lleva por delante el resto de los filtros del WHERE.
          const suf = term.padStart(4, '0');
          // [PQ.81] …o el de su ORDEN DE ENTRADA (X-A-40), que casi nunca es el mismo número
          b.where((w: Knex.QueryBuilder) => {
            w.whereRaw(
              hayPares
                ? `(right(regexp_replace(c.folio, '\\D', '', 'g'), 4) = ? OR right(regexp_replace(gem.cedis_folio, '\\D', '', 'g'), 4) = ?)`
                : `right(regexp_replace(c.folio, '\\D', '', 'g'), 4) = ?`,
              hayPares ? [suf, suf] : [suf],
            );
            if (porOrden.length) w.orWhereIn(['c.sucursal', 'c.folio'], porOrden);
          });
        } else {
          applySmartSearch(b, q.search, {
            // RE.20.1 — `vale_folio` y `concepto` venían del buscador de Compras 360: al
            // fusionar, quien buscaba por el vale de entrada tiene que seguir encontrándolo.
            columns: ['c.proveedor_nombre', 'c.proveedor_code', 'c.proveedor_rfc', 'c.folio', 'c.oc_folio',
              'c.vale_folio', 'c.concepto',
              ...(hayPares ? ['gem.cedis_folio'] : [])],
            numeric: ['c.monto'],
          });
        }
        return b;
      };

      const b = base()
        .select(
          'c.sucursal', 'c.folio', 'c.receipt_date', 'c.proveedor_code', 'c.proveedor_nombre',
          'c.proveedor_rfc', 'c.oc_folio', 'c.concepto', 'c.source_branch', trx.raw('c.monto::numeric AS monto'),
          trx.raw(`${ORDEN_ENTRADA_SQL} AS orden_entrada_folio`), // [PQ.81]
          trx.raw('COALESCE(d.n, 0)::int AS deposits'),
          trx.raw(`${ligaComp} AS factura_compartida`), // [RE.86]
          trx.raw(`${internaSql} AS interna`), // [RE.87]
          trx.raw('d.last_id AS deposit_id'),
          trx.raw('d.last_status AS deposit_status'),
          trx.raw('COALESCE(d.any_match, false) AS monto_match'),
          trx.raw('d.last_disc::numeric AS discrepancy_amount'),
          trx.raw('d.last_by AS deposit_by'),
          // `[RE.25]` El cuadre del documento y su porqué. La evidencia viaja con la etiqueta
          // para que la fila pueda mostrar en qué se apoya y no sólo el veredicto.
          trx.raw(`${CUADRE_SQL} AS cuadre`),
          trx.raw(`${CUADRE_MOTIVO_SQL} AS cuadre_motivo`),
          trx.raw('d.prov_score::numeric AS prov_score'),
          trx.raw('d.prov_rfc_match AS prov_rfc_match'),
          trx.raw('d.paquete_ok AS paquete_ok'),
          trx.raw('d.folio_interno AS folio_interno'),
          trx.raw('d.folio_interno_ok AS folio_interno_ok'),
          trx.raw('d.last_motivo AS motivo_rechazo'),
          trx.raw('d.last_motivo_codigo AS motivo_codigo'),
          trx.raw('(c.receipt_date > current_date) AS fecha_futura'),
          // `[RE.1]` — cuándo se debe. `fecha_vence` la dice el ERP (`c18`) y NO se deriva de la
          // condición: "30 días" en Kepler es un mes de calendario, así que da 31 o 28 según el
          // mes. `dias_para_vencer` es el reloj de la deuda — negativo = ya venció.
          'c.fecha_vence', 'c.condicion_pago',
          trx.raw('c.dias_credito::int AS dias_credito'),
          trx.raw('(c.fecha_vence - current_date)::int AS dias_para_vencer'),
          // Días de antigüedad de la recepción (acotados a hoy) y días que la evidencia
          // lleva esperando decisión: son los dos relojes del proceso.
          trx.raw('(current_date - LEAST(c.receipt_date, current_date))::int AS dias'),
          trx.raw(`(current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date)::int AS dias_espera`),
          // RE.14.3 — de qué servidor salió la fila y, si la recepción está capturada dos veces,
          // el folio y el importe de la otra copia. Sin esto el usuario ve un folio que no
          // reconoce y no tiene con qué saber que es la misma orden.
          trx.raw(ORIGEN_SELECT),
          // `[DM.19]` — de qué PLAZA es la compra (distinto de `origen`, que es el servidor).
          ...PLAZA_SELECT.map((c) => trx.raw(c)),
          ...(hayPares ? GEMELA_SELECT : GEMELA_NULLS).map((c) => trx.raw(c)),
          // RE.20.3 — por qué se descartó y quién. Sólo viene con `estado=descartada` (en el
          // resto el JOIN filtra por NULL), pero se selecciona siempre para no ramificar el select.
          ...(hayDesc ? [
            trx.raw('x.motivo_codigo AS descarte_motivo'),
            trx.raw('x.motivo AS descarte_nota'),
            trx.raw('x.descartado_por AS descarte_por'),
            trx.raw('x.descartado_at AS descarte_at'),
          ] : []),
          // RE.20.1 — el lente del dinero. `factura` es el monto de Kepler con otro nombre: en
          // este lente la pregunta es contable y "monto" no dice de qué lado está.
          ...(dinero ? [
            trx.raw('c.vale_folio'),
            trx.raw('c.monto::numeric AS factura'),
            trx.raw('COALESCE(a.ajuste, 0)::numeric AS ajuste'),
            trx.raw('COALESCE(a.n_ajuste, 0)::int AS n_ajuste'),
            trx.raw('COALESCE(a.ajuste_comercial, 0)::numeric AS ajuste_comercial'),
            trx.raw('COALESCE(a.ajuste_operativo, 0)::numeric AS ajuste_operativo'),
            trx.raw('(c.monto::numeric - COALESCE(a.ajuste, 0))::numeric AS neto'),
          ] : []),
        )
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      // El orden ES la herramienta de trabajo, así que es explícito por vista:
      //  - antiguedad (default) → worklist del capturista: lo más viejo primero.
      //  - riesgo               → cola del revisor: el descuadre más grande primero.
      //
      // RE.20.2 — `dir` llega del encabezado clickeable. NUNCA entra a la SQL el string del
      // usuario: el ternario resuelve a uno de dos literales, y lo demás cae en el default de
      // la columna. Cada clave tiene el suyo porque el primer clic útil no es el mismo:
      // en dinero se busca lo más grande, en un nombre se busca la A.
      const asc = (porDefecto: 'ASC' | 'DESC') =>
        q.dir === 'asc' ? 'ASC' : q.dir === 'desc' ? 'DESC' : porDefecto;

      // Las de fecha futura van SIEMPRE al final, en las dos direcciones. Hay una de CEDIS con
      // 29/12/2026 mal capturada en el ERP, y `LEAST(receipt_date, current_date)` la aplasta a
      // hoy — o sea, al primer lugar del orden descendente.
      //
      // RE.19 puso el flag de futuro como DESEMPATE, y eso sólo la baja si además hay entradas
      // de HOY con las que empatar. Verificado 2026-08-29: la más reciente de verdad era del 26,
      // así que la de diciembre llevaba tres días encabezando la pantalla de los dos que suben.
      // Como PRIMERA clave no depende de que exista con qué empatar.
      const porFecha = (d: 'ASC' | 'DESC') => {
        b.orderByRaw('(c.receipt_date > current_date) ASC')
          .orderByRaw(`LEAST(c.receipt_date, current_date) ${d}`);
      };

      if (q.orden === 'monto') b.orderByRaw(`c.monto::numeric ${asc('DESC')}`);
      else if (q.orden === 'proveedor') {
        // Sin proveedor al final en las dos direcciones: un dato ausente no compite por el
        // primer lugar. `lower()` y no una colación con nombre: `es-MX` depende de que el
        // servidor tenga ICU y un nombre que no falla en local puede ser un 500 en Railway.
        b.orderByRaw(`lower(NULLIF(TRIM(c.proveedor_nombre), '')) ${asc('ASC')} NULLS LAST`);
        porFecha('ASC');
      } else if (q.orden === 'riesgo') {
        b.orderByRaw(`COALESCE(ABS(d.last_disc), 0) ${asc('DESC')}`)
          .orderByRaw('c.monto::numeric DESC');
        porFecha('ASC');
      } else if (q.orden === 'reciente') porFecha(asc('DESC'));
      else porFecha(asc('ASC')); // `antiguedad` (default) y `fecha`
      b.orderBy('c.folio', 'desc');

      const crudas = await b as FilaComprobanteCruda[];
      if (expPorPagina) {
        // `[RE.51]` Las llaves de la página que el expediente juzga: la misma consulta de siempre,
        // restringida a estos renglones (así «esperando decisión / no descartada» se decide igual).
        const pares = crudas.filter((r) => r.deposits > 0).map((r) => [String(r.sucursal), String(r.folio)]);
        const llaves = pares.length
          ? ((await enPares(llavesDelExpediente(), 'c.sucursal', 'c.folio', pares).select('c.sucursal', 'c.folio')) as { sucursal: string; folio: string }[])
          : [];
        resumen = await this.expediente.resumenLote(trx, tenantId, llaves, universo);
      }
      const rows = crudas.map((r) => ({
        ...r,
        monto: Number(r.monto),
        gemela_monto: r.gemela_monto == null ? null : Number(r.gemela_monto),
        gemela_delta: r.gemela_delta == null ? null : Number(r.gemela_delta),
        gemela_score: r.gemela_score == null ? null : Number(r.gemela_score),
        discrepancy_amount: r.discrepancy_amount == null ? null : Number(r.discrepancy_amount),
        dias: Number(r.dias),
        dias_espera: r.dias_espera == null ? null : Number(r.dias_espera),
        // `[RE.35.5]` El veredicto de la fila (el mismo cálculo que el panel lateral).
        // Sólo los que esperan decisión tienen veredicto; validados y devueltos ya se decidieron.
        // `[RE.86]` Ligada a una factura compartida: ya se decidió (como validada), sin veredicto pendiente.
        // `[RE.87]` La interna no lleva papel ni veredicto: no es una compra.
        expediente: r.interna ? null
          : r.deposits > 0 || r.factura_compartida
          ? (resumen?.filas.get(`${r.sucursal}/${r.folio}`) ?? null)
          : { cubo: 'sin_documento', hallazgos: [], motivo: null },
        // Un solo lugar decide "atrasada": el reloj que aplica según tenga o no evidencia.
        atrasada: r.factura_compartida || r.interna ? false
          : r.deposits > 0
          ? (r.dias_espera != null && Number(r.dias_espera) > cfg.sla_review_days)
          : Number(r.dias) > cfg.sla_capture_days,
        // RE.20.1 — `numeric` de Postgres llega como STRING por el driver; sin esto la tabla
        // suma dinero concatenando.
        ...(dinero ? {
          factura: Number(r.factura), ajuste: Number(r.ajuste), neto: Number(r.neto),
          n_ajuste: Number(r.n_ajuste),
          ajuste_comercial: Number(r.ajuste_comercial), ajuste_operativo: Number(r.ajuste_operativo),
        } : {}),
      }));

      const [{ total }] = await base().count({ total: '*' });

      // RE.20.1 — totales del lente sobre TODO lo filtrado, no sobre la página. La pregunta
      // "¿cuánto pagamos?" no se contesta con las 100 filas de enfrente.
      const totales = dinero
        ? await base().first(
            trx.raw('COALESCE(SUM(c.monto::numeric), 0)::numeric AS factura'),
            trx.raw('COALESCE(SUM(a.ajuste), 0)::numeric AS ajuste'),
            trx.raw('COALESCE(SUM(c.monto::numeric - COALESCE(a.ajuste, 0)), 0)::numeric AS neto'),
            trx.raw('COALESCE(SUM(a.ajuste_comercial), 0)::numeric AS ajuste_comercial'),
            trx.raw('COALESCE(SUM(a.ajuste_operativo), 0)::numeric AS ajuste_operativo'),
          )
        : null;

      // KPIs = el universo del alcance + carril + rango de fecha (NO se le aplica `estado`
      // ni `search`: son el denominador contra el que se lee la lista filtrada).
      // `[RE.87]` `internas` = las que el proveedor es la propia empresa: fuera de los conteos de trabajo, contadas aparte.
      const kpiBase = (internas = false) => {
        const k = trx(fuente)
          .leftJoin(dep, (j) => { j.on('c.sucursal', 'd.sucursal').andOn('c.folio', 'd.folio'); })
          .where('c.tenant_id', tenantId)
          .whereRaw('c.dup_of_folio IS NULL') // RE.12 — KPIs sobre canónicas (sin doble conteo CEDIS)
          .whereRaw(internas ? internaSql : `NOT ${internaSql}`);
        if (alcance) { if (alcance.length) k.whereIn('c.sucursal', alcance); else k.whereRaw('false'); }
        if (q.carril === 'rezago') k.where('c.receipt_date', '<', cfg.reception_start);
        else if (q.carril !== 'todo') k.where('c.receipt_date', '>=', cfg.reception_start);
        if (q.from) k.where('c.receipt_date', '>=', q.from);
        if (q.to) k.where('c.receipt_date', '<=', q.to);
        return k;
      };
      const [k] = await kpiBase().select(
        trx.raw('COUNT(*)::int AS entradas'),
        trx.raw(`COUNT(*) FILTER (WHERE ${conPapel})::int AS con_comprobante`),
        trx.raw(`COUNT(*) FILTER (WHERE d.last_status='validado' OR ${ligaComp})::int AS validados`),
        trx.raw(`COUNT(*) FILTER (WHERE d.last_status='recibido')::int AS por_validar`),
        trx.raw(`COUNT(*) FILTER (WHERE d.last_status='rechazado')::int AS rechazados`),
        // `[RE.25]` El reparto del cuadre. `cuadran` es lo que NO necesita ojo humano, y por eso
        // es el número que dice si el motor está sirviendo de algo.
        trx.raw(`COUNT(*) FILTER (WHERE ${CUADRE_SQL} = 'cuadra')::int AS cuadran`),
        // `[RE.74]` «Por revisar» es trabajo pendiente: lo que ya se validó no cuenta aunque su OCR no case
        // (contaba 849 con 107 ya validadas, medido en prod el 2026-11-14).
        trx.raw(`COUNT(*) FILTER (WHERE ${CUADRE_SQL} = 'revisar' AND d.last_status = 'recibido')::int AS por_revisar`),
        // Se cuenta aparte de `por_revisar` a propósito: no es un descuadre, es una hoja que no
        // se pudo leer. Se arregla re-escaneando, no revisando — y mezclarlos esconde un
        // problema de captura detrás de uno de conciliación.
        trx.raw(`COUNT(*) FILTER (WHERE ${CUADRE_SQL} = 'sin_datos')::int AS sin_datos`),
        // Cuántos paquetes NO traen nuestra hoja interna, de los que se pudo saber. Informativo:
        // no entra al cuadre (ver `receipt-match.ts`), pero es lo que empuja a mejorar la captura.
        trx.raw(`COUNT(*) FILTER (WHERE d.paquete_ok IS FALSE)::int AS sin_hoja_interna`),
        trx.raw(`COALESCE(SUM(c.monto::numeric) FILTER (WHERE NOT ${conPapel}), 0)::numeric AS monto_pendiente`),
        trx.raw(
          `COUNT(*) FILTER (WHERE NOT ${conPapel} AND (current_date - LEAST(c.receipt_date, current_date)) > ?)::int AS atrasadas`,
          [cfg.sla_capture_days],
        ),
        // El SLA del REVISOR: evidencia esperando decisión más de lo permitido. Es el número
        // que le dice a la bandeja si va al día, y no se puede derivar del anterior.
        trx.raw(
          `COUNT(*) FILTER (WHERE d.last_status = 'recibido'
             AND (current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date) > ?)::int AS por_validar_atrasadas`,
          [cfg.sla_review_days],
        ),
        // `[DM.19]` El reparto por PLAZA. Va en los KPIs y NO sólo en la tabla porque es una
        // cifra que hay que ver aunque no se esté filtrando por ella: el CEDIS cargaba
        // $219,380,811 de otras siete plazas y nada en pantalla lo decía.
        trx.raw(`COUNT(*) FILTER (WHERE ${PLAZA_AJENA})::int AS plaza_ajena`),
        trx.raw(`COALESCE(SUM(c.monto::numeric) FILTER (WHERE ${PLAZA_AJENA}), 0)::numeric AS monto_plaza_ajena`),
        // ⛔ Se cuenta APARTE de lo propio, nunca sumado: es un vacío de datos, no un veredicto
        // de que la compra sea de esta sucursal (ADR-056).
        trx.raw(`COUNT(*) FILTER (WHERE ${PLAZA_SIN_DECLARAR})::int AS plaza_sin_declarar`),
        trx.raw(`COALESCE(SUM(c.monto::numeric) FILTER (WHERE ${PLAZA_SIN_DECLARAR}), 0)::numeric AS monto_plaza_sin_declarar`),
      );
      const [ki] = await kpiBase(true).select(trx.raw('COUNT(*)::int AS internas'), trx.raw('COALESCE(SUM(c.monto::numeric), 0)::numeric AS monto_internas'));

      return {
        kpis: {
          entradas: Number(k.entradas), con_comprobante: Number(k.con_comprobante),
          validados: Number(k.validados), por_validar: Number(k.por_validar),
          rechazados: Number(k.rechazados), monto_pendiente: Number(k.monto_pendiente),
          atrasadas: Number(k.atrasadas), por_validar_atrasadas: Number(k.por_validar_atrasadas),
          // `[RE.25]` El reparto del cuadre del documento.
          cuadran: Number(k.cuadran), por_revisar: Number(k.por_revisar),
          sin_datos: Number(k.sin_datos), sin_hoja_interna: Number(k.sin_hoja_interna),
          // `[DM.19]` Lo que NO es de esta sucursal, y lo que el documento no alcanza a decir.
          plaza_ajena: Number(k.plaza_ajena),
          monto_plaza_ajena: Number(k.monto_plaza_ajena),
          plaza_sin_declarar: Number(k.plaza_sin_declarar),
          monto_plaza_sin_declarar: Number(k.monto_plaza_sin_declarar),
          // `[RE.87]` Fuera de `entradas` (no llevan factura), pero a la vista: un número que crece es una señal.
          internas: Number(ki?.internas ?? 0), monto_internas: Number(ki?.monto_internas ?? 0),
        },
        // El alcance viaja al front para que la vista sepa si mostrar el selector de
        // sucursal (más de una) o el aviso de "no tenés sucursal asignada" (ninguna).
        alcance: { sucursales: visibles, total_visibles: visibles ? visibles.length : null },
        settings: cfg,
        // RE.20.1 — sólo con `lente=dinero`; el lente de proceso no paga el join ni lo recibe.
        totales: totales ? {
          factura: Number(totales.factura), ajuste: Number(totales.ajuste), neto: Number(totales.neto),
          ajuste_comercial: Number(totales.ajuste_comercial), ajuste_operativo: Number(totales.ajuste_operativo),
        } : null,
        total: Number(total), page, pageSize,
        // `[RE.35.5]` Conteos de la Bandeja y del Hallazgo. Las que no tienen documento se cuentan
        // desde los KPIs (no pasan por el motor: no hay papel que juzgar).
        // `[RE.51]` Con el expediente de la página, los conteos NO se publican (serían los de 100 renglones).
        expediente_lote: expPorPagina ? 'pagina' : 'todo',
        expediente: resumen && !expPorPagina ? {
          ...resumen.conteos,
          por_cubo: { ...resumen.conteos.por_cubo, sin_documento: Math.max(0, Number(k.entradas) - Number(k.con_comprobante)) },
        } : null,
        frescura: await frescuraP,
        rows,
      };
    });
  }

  /**
   * `[RE.13.4]` — **Cobertura por sucursal**: la tabla que contesta *"¿quién no está subiendo?"*.
   *
   * Un `%` de evidencia global no sirve para actuar: con CEDIS pesando el 74% del volumen, la
   * red puede verse "al 70%" mientras una sucursal chica lleva tres semanas sin subir nada.
   * Acá cada sucursal responde por lo suyo, con la **antigüedad p50/p90 de lo pendiente** —
   * el promedio esconde justo la cola larga que hay que perseguir.
   *
   * Respeta el alcance: un revisor local ve su renglón, el central ve la red.
   */
  /**
   * Quién puede subir en cada sucursal, resuelto igual que `ScopeService` pero para TODOS a
   * la vez: rol con `COMPRAS_ENTRADAS_GESTIONAR` × alcance de escritura sobre `warehouse`
   * (override del usuario > default del rol; `own` = su propia sucursal).
   *
   * Por qué está en el Centro de control y no es cosmético: una sucursal con 0% de cobertura
   * y **cero responsables** no es gente que no trabaja, es un permiso que falta — y son dos
   * conversaciones completamente distintas. Sin esta columna, el tablero acusa al inocente.
   *
   * Los de alcance `red` (mode `all`) se cuentan aparte: aparecen en las 7 sucursales y si
   * se mezclan, ninguna se ve nunca huérfana.
   */
  private async responsablesPorSucursal(trx: Knex.Transaction): Promise<Map<string, { username: string; nombre: string | null; alcance: 'propio' | 'asignado' }[]> & { red?: number; redUsuarios?: Map<string, { username: string; nombre: string | null }> }> {
    const tenantId = this.tenantCtx.requireTenantId();
    /**
     * ⭐ `[RE.46]` Quién PUEDE subir se resuelve igual que el guard (`RolesGuard`), no sólo con el
     * rol base: la UNIÓN de roles (`identity.user_roles`, perfil base + complementos — `[ID.13]`) y
     * encima el permiso puesto a mano por persona (`identity.user_permissions`, `allow` gana).
     *
     * Medido en prod (2026-10-21): CEDIS salía «nadie con permiso» mientras `estefania_mendez`
     * —rol base `facturacion`, complemento `auxiliar_compras`, alcance {00, 01}— había subido 175
     * evidencias en 30 días. El rótulo mandaba a pedir un permiso que ya existía. Con la unión, los
     * de alcance de red pasan de 15 a 18.
     *
     * `permissions -> 'KEY'` y NO el operador `?` de JSONB: knex no lo escapa (42P18).
     */
    const r = await trx.raw(`
      WITH puede_rol AS (
        SELECT lower(role_name) AS rn
          FROM identity.role_permissions
         WHERE tenant_id = ?
           AND (permissions -> 'COMPRAS_ENTRADAS_GESTIONAR')::text = 'true'
      ), roles AS (
        SELECT u.id, lower(u.role_name) AS rn FROM identity.users u WHERE u.tenant_id = ?
        UNION
        SELECT ur.user_id, lower(ur.role_name) FROM identity.user_roles ur WHERE ur.tenant_id = ?
      ), por_rol AS (
        SELECT DISTINCT r.id FROM roles r JOIN puede_rol p ON p.rn = r.rn
      ), ov AS (
        SELECT user_id, allow FROM identity.user_permissions
         WHERE tenant_id = ? AND permission_key = 'COMPRAS_ENTRADAS_GESTIONAR'
      )
      SELECT u.username, u.nombre, u.warehouse_code,
             COALESCE(us.mode_write, us.mode, rs.mode_write, rs.mode, 'none') AS modo,
             COALESCE(us.values, rs.values)                                   AS vals
        FROM identity.users u
        LEFT JOIN ov ON ov.user_id = u.id
        LEFT JOIN identity.user_scopes us
               ON us.tenant_id = u.tenant_id AND us.user_id = u.id AND us.dimension = 'warehouse'
        LEFT JOIN identity.role_scopes rs
               ON rs.tenant_id = u.tenant_id AND lower(rs.role_name) = lower(u.role_name) AND rs.dimension = 'warehouse'
       WHERE u.tenant_id = ? AND u.activo AND u.deleted_at IS NULL
         AND COALESCE(ov.allow, u.id IN (SELECT id FROM por_rol))
       ORDER BY u.username`,
      [tenantId, tenantId, tenantId, tenantId, tenantId]);

    const out = new Map<string, { username: string; nombre: string | null; alcance: 'propio' | 'asignado' }[]>() as any;
    const redUsuarios = new Map<string, { username: string; nombre: string | null }>();
    let red = 0;
    const push = (suc: string, x: any, alcance: 'propio' | 'asignado') => {
      const k = String(suc).trim();
      if (!k) return;
      if (!out.has(k)) out.set(k, []);
      out.get(k).push({ username: x.username, nombre: x.nombre ?? null, alcance });
    };
    for (const x of r.rows || []) {
      if (x.modo === 'all') {
        red++;
        // Por username y por nombre: `created_by` guarda el que haya traído el token.
        const u = { username: x.username, nombre: x.nombre ?? null };
        redUsuarios.set(x.username, u);
        if (x.nombre) redUsuarios.set(x.nombre, u);
        continue;
      }
      if (x.modo === 'own') { if (x.warehouse_code) push(x.warehouse_code, x, 'propio'); continue; }
      if (x.modo === 'listed') { for (const v of x.vals || []) push(v, x, 'asignado'); }
    }
    out.red = red;
    out.redUsuarios = redUsuarios;
    return out;
  }

  /**
   * `[RE.46]` Quién SUBE de verdad en cada sucursal con alcance de RED (últimos 30 días).
   *
   * Una sucursal sin nadie asignado no siempre está huérfana: en Morelia Abastos la sube toda
   * `janette_garcia` (281 evidencias en 30 días) con el alcance de red de su rol. «Nadie con
   * permiso» ahí es cierto y no sirve: la acción no es «dar un permiso», es **asignarle la
   * sucursal** a quien ya la trabaja — que además acota su búsqueda (ADR-098).
   */
  private async subenConRed(
    trx: Knex.Transaction, redUsuarios: Map<string, { username: string; nombre: string | null }>,
  ): Promise<Map<string, { username: string; nombre: string | null; n: number }[]>> {
    const out = new Map<string, { username: string; nombre: string | null; n: number }[]>();
    if (!redUsuarios.size) return out;
    const r = await trx.raw(
      `SELECT sucursal, created_by, count(*)::int AS n
         FROM finance.goods_receipt_proofs
        WHERE tenant_id = ? AND created_at >= now() - interval '30 days' AND created_by IS NOT NULL
        GROUP BY 1, 2`, [this.tenantCtx.requireTenantId()]);
    for (const x of r.rows || []) {
      const u = redUsuarios.get(String(x.created_by));
      if (!u) continue;
      const k = String(x.sucursal).trim();
      if (!out.has(k)) out.set(k, []);
      out.get(k)!.push({ ...u, n: Number(x.n) });
    }
    for (const l of out.values()) l.sort((a, b) => b.n - a.n);
    return out;
  }

  /**
   * `[RE.3]` — **Qué vence.** El calendario de pago a proveedores, sobre `fecha_vence` (RE.1).
   *
   * ⚠️ **Esto NO es "cuentas por pagar", y la diferencia importa.** No existe la liga
   * recepción→pago: `analytics.erp_supplier_payments` (4,436 pagos) no trae folio de entrada, y
   * `analytics.expense_doc_chain` —que sí lo tendría— está vacía. Sin eso **no se puede saber qué
   * ya se pagó**.
   *
   * Medido: 11,845 de 12,200 recepciones tienen vencimiento pasado, por **$522M**. Un aging
   * ingenuo publicaría esos $522M como deuda vencida; casi todo está pagado (los datos arrancan
   * en ago-2024). Por eso este endpoint devuelve **sólo lo que todavía no vence** — donde la
   * pregunta "¿ya se pagó?" casi no aplica— y lo vencido va como **un número declarado, sin
   * lista**: listarlo mandaría a cobrar facturas ya pagadas, que es daño operativo real.
   *
   * Cuando exista RE.8 (liga a pago, heurística), lo vencido se puede abrir de verdad.
   */
  async aging(q: { warehouse_codes?: string[] | null; dias?: number } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const alcance = await this.sucursalesVisibles(q.warehouse_codes);
    // Ventana de planeación. 30 días cubre el 99% de lo por vencer (los plazos son ≤30d).
    const dias = Math.min(90, Math.max(1, Number(q.dias) || 30));
    return this.tk.run(async (trx) => {
      const vacio = {
        ventana_dias: dias,
        buckets: { hoy: { n: 0, monto: 0 }, semana: { n: 0, monto: 0 }, ventana: { n: 0, monto: 0 } },
        rows: [] as any[],
        vencido_sin_confirmar: { n: 0, monto: 0, dias: 30 },
      };
      if (alcance && !alcance.length) return vacio;

      const excluirDescartes = (await this.hayDescartes(trx))
        ? ` AND NOT EXISTS (SELECT 1 FROM finance.goods_receipt_discards x
              WHERE x.tenant_id = c.tenant_id AND x.sucursal = c.sucursal AND x.folio = c.folio)`
        : '';
      const filtroAlcance = alcance ? ` AND c.sucursal = ANY(?)` : '';
      const pAlcance = alcance ? [alcance] : [];

      // Lo que todavía no vence: la única franja donde el dato es honesto sin liga a pago.
      const rows = (await trx.raw(`
        SELECT c.sucursal, c.folio, c.receipt_date, c.fecha_vence, c.condicion_pago,
               c.proveedor_code, c.proveedor_nombre,
               c.monto::numeric AS monto,
               (c.fecha_vence - current_date)::int AS dias_para_vencer
          FROM analytics.erp_goods_receipts c
         WHERE c.tenant_id = ?
           AND c.dup_of_folio IS NULL
           AND c.fecha_vence IS NOT NULL
           AND c.fecha_vence >= current_date
           AND c.fecha_vence < current_date + ?::int
           ${filtroAlcance} ${excluirDescartes}
         ORDER BY c.fecha_vence ASC, c.monto DESC
         LIMIT 500`, [tenantId, dias, ...pAlcance])).rows;

      const num = (v: any) => Number(v) || 0;
      const acc = (pred: (r: any) => boolean) => rows.reduce(
        (a: { n: number; monto: number }, r: any) => (pred(r) ? { n: a.n + 1, monto: a.monto + num(r.monto) } : a),
        { n: 0, monto: 0 });

      // Lo vencido se CUENTA pero no se lista, y se dice por qué.
      const venc = (await trx.raw(`
        SELECT count(*)::int AS n, COALESCE(sum(c.monto), 0)::numeric AS monto
          FROM analytics.erp_goods_receipts c
         WHERE c.tenant_id = ?
           AND c.dup_of_folio IS NULL
           AND c.fecha_vence IS NOT NULL
           AND c.fecha_vence < current_date
           AND c.fecha_vence >= current_date - 30
           ${filtroAlcance} ${excluirDescartes}`, [tenantId, ...pAlcance])).rows[0];

      return {
        ventana_dias: dias,
        buckets: {
          hoy: acc((r) => r.dias_para_vencer === 0),
          semana: acc((r) => r.dias_para_vencer <= 7),
          ventana: acc(() => true),
        },
        rows: rows.map((r: any) => ({ ...r, monto: num(r.monto) })),
        vencido_sin_confirmar: { n: Number(venc.n) || 0, monto: num(venc.monto), dias: 30 },
      };
    });
  }

  async coverage(q: { warehouse_codes?: string[] | null; from?: string; to?: string } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const alcance = await this.sucursalesVisibles(q.warehouse_codes);
    return this.tk.run(async (trx) => {
      const cfg = await this.settings(trx);
      // RE.20.3 — las descartadas salen del DENOMINADOR: una sucursal no puede quedar en 60%
      // por traspasos que nadie va a facturar. Pero se cuentan aparte y vuelven en `descartadas`
      // — si el descarte sólo restara, "descartar todo" sería el camino corto al 100%.
      const internaSql = esEntradaInternaSql(await this.existeCol(trx, 'catalog', 'suppliers', 'is_internal'));
      // `[RE.87]` Las internas (el proveedor es la propia empresa) también salen del denominador —nunca van a tener
      // factura— y se cuentan aparte en `internas`, igual que las descartadas. Sin `?`: no corre los parámetros.
      const excluirDescartes = ((await this.hayDescartes(trx))
        ? ` AND NOT EXISTS (SELECT 1 FROM finance.goods_receipt_discards x
              WHERE x.tenant_id = c.tenant_id AND x.sucursal = c.sucursal AND x.folio = c.folio)`
        : '') + ` AND NOT ${internaSql}`;
      // Los `?` van en el orden en que aparecen en la SQL:
      //   sla_captura → sla_revision ×3 → tenant → arranque → filtros.
      // Son posicionales, así que agregar una columna en medio del SELECT corre TODO lo de
      // abajo sin que nada falle: la query sigue corriendo con los parámetros cambiados de
      // lugar. Por eso las tres de `[RE.28.2]` se pusieron al FINAL del SELECT.
      let filtro = '';
      const filtroParams: any[] = [];
      if (alcance) {
        if (!alcance.length) return { settings: cfg, rows: [], rezago: { entradas: 0, monto: 0 } };
        filtro += ` AND c.sucursal = ANY(?)`; filtroParams.push(alcance);
      }
      if (q.from) { filtro += ` AND c.receipt_date >= ?`; filtroParams.push(q.from); }
      if (q.to) { filtro += ` AND c.receipt_date <= ?`; filtroParams.push(q.to); }
      // `[RE.86]` La factura compartida (con motivo) cuenta como evidencia, igual que en la lista. Sin `?`: no corre
      // el orden de los parámetros posicionales.
      const sinPapel = `(d.n IS NULL AND NOT ${tieneLigaCompartidaSql(await hayLigaCompartida(trx))})`;

      const r = await trx.raw(`
        WITH d AS (
          SELECT sucursal, folio, count(*) AS n,
                 (array_agg(status ORDER BY created_at DESC))[1] AS last_status,
                 -- [RE.28.2] Cuándo llegó la última evidencia: sin esto no se puede medir el
                 -- plazo del REVISOR, que era el que no estaba en ninguna pantalla.
                 -- (sin comillas invertidas acá dentro: esto vive en un template literal)
                 (array_agg(created_at ORDER BY created_at DESC))[1] AS last_at
            FROM finance.goods_receipt_proofs GROUP BY sucursal, folio
        )
        SELECT c.sucursal,
               COUNT(*)::int                                                     AS entradas,
               COUNT(*) FILTER (WHERE NOT ${sinPapel})::int                     AS con_evidencia,
               COUNT(*) FILTER (WHERE d.last_status = 'validado')::int            AS validadas,
               COUNT(*) FILTER (WHERE d.last_status = 'recibido')::int            AS por_validar,
               COUNT(*) FILTER (WHERE d.last_status = 'rechazado')::int           AS rechazadas,
               COALESCE(SUM(c.monto::numeric), 0)::numeric                        AS monto,
               COALESCE(SUM(c.monto::numeric) FILTER (WHERE ${sinPapel}), 0)::numeric AS monto_pendiente,
               COUNT(*) FILTER (
                 WHERE ${sinPapel}
                   AND (current_date - LEAST(c.receipt_date, current_date)) > ?
               )::int                                                            AS atrasadas,
               -- p50/p90 de la ANTIGÜEDAD de lo que falta subir. El promedio esconde la cola
               -- larga, que es exactamente lo que hay que perseguir.
               COALESCE(percentile_disc(0.5) WITHIN GROUP (
                 ORDER BY (current_date - LEAST(c.receipt_date, current_date))
               ) FILTER (WHERE ${sinPapel}), 0)::int                              AS dias_p50,
               COALESCE(percentile_disc(0.9) WITHIN GROUP (
                 ORDER BY (current_date - LEAST(c.receipt_date, current_date))
               ) FILTER (WHERE ${sinPapel}), 0)::int                              AS dias_p90,
               -- [RE.28.2] El plazo del REVISOR. La columna atrasadas (arriba) ya era el SLA de
               -- CAPTURA; el de revisión no estaba en ninguna pantalla: por_validar es el conteo
               -- total, sin plazo, así que una cola de 27 días se veía igual que una de ayer.
               -- Se agrega acá y no en un endpoint aparte para no calcular dos veces lo que ya
               -- se calcula: la mitad de captura estaría duplicada.
               COUNT(*) FILTER (
                 WHERE d.last_status = 'recibido'
                   AND (current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date) > ?
               )::int                                                            AS por_validar_vencidas,
               COALESCE(MAX(current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date)
                 FILTER (WHERE d.last_status = 'recibido'
                   AND (current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date) > ?), 0)::int
                                                                                 AS dias_peor_revision,
               COALESCE(SUM(c.monto::numeric) FILTER (
                 WHERE d.last_status = 'recibido'
                   AND (current_date - (d.last_at AT TIME ZONE 'America/Mexico_City')::date) > ?
               ), 0)::numeric                                                     AS monto_revision
          FROM analytics.erp_goods_receipts c
          LEFT JOIN d ON d.sucursal = c.sucursal AND d.folio = c.folio
         WHERE c.tenant_id = ? AND c.dup_of_folio IS NULL
           AND c.receipt_date >= ?${excluirDescartes}${filtro}
         GROUP BY c.sucursal
         ORDER BY c.sucursal`,
        [
          cfg.sla_capture_days,
          cfg.sla_review_days, cfg.sla_review_days, cfg.sla_review_days,
          tenantId, cfg.reception_start, ...filtroParams,
        ]);

      // `[RE.87]` Cuántas internas por sucursal en el mismo carril (desde el arranque, no descartadas).
      const intPorSuc = new Map<string, number>();
      for (const x of (await trx.raw(`
        SELECT c.sucursal, COUNT(*)::int AS n FROM analytics.erp_goods_receipts c
         WHERE c.tenant_id = ? AND c.dup_of_folio IS NULL AND c.receipt_date >= ? AND ${internaSql}
           ${alcance ? 'AND c.sucursal = ANY(?)' : ''}
         GROUP BY c.sucursal`, alcance ? [tenantId, cfg.reception_start, alcance] : [tenantId, cfg.reception_start])).rows as Array<{ sucursal: string; n: number }>) {
        intPorSuc.set(String(x.sucursal), Number(x.n));
      }

      // Cuántas se descartaron por sucursal (y con qué motivo). Se pide en la MISMA transacción.
      const desc = await this.descartesPorSucursal(trx, alcance);
      const descPorSuc = new Map<string, { total: number; motivos: Record<string, number> }>();
      for (const d of desc) {
        if (!descPorSuc.has(d.sucursal)) descPorSuc.set(d.sucursal, { total: 0, motivos: {} });
        const e = descPorSuc.get(d.sucursal)!;
        e.total += d.n; e.motivos[d.motivo_codigo] = (e.motivos[d.motivo_codigo] ?? 0) + d.n;
      }

      // El rezago (anterior al arranque) va aparte y NO se mezcla: si entra al mismo `%` de
      // cobertura, el número deja de servir para exigirle a nadie.
      const resp = await this.responsablesPorSucursal(trx);
      const subenRed = await this.subenConRed(trx, resp.redUsuarios ?? new Map());

      // RE.20.3/RE.20.6 — el rezago descuenta descartadas por la misma razón que el carril vivo,
      // y acá pesa MÁS: los 1,176 traspasos `TI*` (que nunca van a tener factura) viven todos
      // en el rezago. Sin esto, descartarlos no movía el contador y se leía como que el descarte
      // no había hecho nada.
      const rez = await trx.raw(`
        SELECT COUNT(*)::int AS entradas, COALESCE(SUM(monto::numeric), 0)::numeric AS monto
          FROM analytics.erp_goods_receipts c
         WHERE c.tenant_id = ? AND c.dup_of_folio IS NULL AND c.receipt_date < ?
           ${excluirDescartes}
           ${alcance ? 'AND c.sucursal = ANY(?)' : ''}`,
        alcance ? [tenantId, cfg.reception_start, alcance] : [tenantId, cfg.reception_start]);

      return {
        settings: cfg,
        // `responsables_red` es uno solo para todo el tablero: son los que ven la red entera.
        responsables_red: (resp as any).red ?? 0,
        rows: (r.rows || []).map((x: any) => ({
          sucursal: x.sucursal,
          responsables: resp.get(String(x.sucursal)) ?? [],
          // `[RE.46]` Los de alcance de red que de hecho subieron aquí (30 días), mayor primero.
          suben_red: subenRed.get(String(x.sucursal)) ?? [],
          // RE.20.3 — fuera del denominador de arriba, pero a la vista: un motivo que crece es
          // una señal (el ERP volvió a emitir traspasos, alguien descarta de más), no una fila menos.
          descartadas: descPorSuc.get(String(x.sucursal))?.total ?? 0,
          descartes_motivos: descPorSuc.get(String(x.sucursal))?.motivos ?? {},
          // `[RE.87]` Fuera del denominador, a la vista: el proveedor es la propia empresa (no llevan factura).
          internas: intPorSuc.get(String(x.sucursal)) ?? 0,
          entradas: Number(x.entradas),
          con_evidencia: Number(x.con_evidencia),
          validadas: Number(x.validadas),
          por_validar: Number(x.por_validar),
          rechazadas: Number(x.rechazadas),
          monto: Number(x.monto),
          monto_pendiente: Number(x.monto_pendiente),
          atrasadas: Number(x.atrasadas),
          dias_p50: Number(x.dias_p50),
          dias_p90: Number(x.dias_p90),
          pct_evidencia: Number(x.entradas) ? Math.round((Number(x.con_evidencia) / Number(x.entradas)) * 100) : 0,
          pct_validadas: Number(x.entradas) ? Math.round((Number(x.validadas) / Number(x.entradas)) * 100) : 0,
        })),
        rezago: { entradas: Number(rez.rows?.[0]?.entradas || 0), monto: Number(rez.rows?.[0]?.monto || 0) },
      };
    });
  }

  /**
   * Frescura POR FUENTE de la lista de entradas.
   *
   * La pantalla mezcla dos orígenes (Kepler ODS, al segundo · Wincaja, copia periódica desde los
   * .mdb) y no distinguía **"esta sucursal no recibió nada"** de **"su feed dejó de traer datos"**.
   * El 24/08/2026 eso costó medio día de diagnóstico: Wincaja se veía "3 días atrás" y en realidad
   * el archivo estaba fresco y no había habido recepciones.
   *
   * El umbral es POR FUENTE, no global: cada rama tiene su propia cadencia (CEDIS recibe a diario,
   * una sucursal chica cada varios días). Se compara los días sin recepción contra la **mediana de
   * su propio hueco** en 90 días, con piso de 3 días, así una rama de bajo volumen no grita sola.
   */
  /**
   * ⭐ `[RE.50]` La frescura vuelve a evaluar la vista viva entera (90 días, todas las sucursales):
   * medida contra prod el 2026-10-27, 566–794 ms — más que todo el resto de la lista junto. Es una
   * medida en DÍAS por fuente, así que:
   *   · se calcula sin ciclos anidados (416–464 ms, resultado idéntico en 6 corridas alternadas);
   *   · en su propia transacción, en paralelo con la lista (no lee la temporal ni sus filtros);
   *   · y se guarda 60 s por tenant: en un minuto no cambia cuántos días lleva una fuente sin datos.
   * Una falla no se guarda: la siguiente petición la vuelve a intentar.
   */
  private readonly frescuraCache = new Map<string, { at: number; v: ReturnType<GoodsReceiptProofsService['frescuraPorFuente']> }>();
  private frescuraCacheada(tenantId: string): ReturnType<GoodsReceiptProofsService['frescuraPorFuente']> {
    const hit = this.frescuraCache.get(tenantId);
    if (hit && Date.now() - hit.at < 60_000) return hit.v;
    const v = this.tk.run(async (trx) => {
      await trx.raw('SET LOCAL enable_nestloop = off');
      return this.frescuraPorFuente(trx, tenantId);
    });
    this.frescuraCache.set(tenantId, { at: Date.now(), v });
    v.catch(() => this.frescuraCache.delete(tenantId));
    return v;
  }

  private async frescuraPorFuente(trx: any, tenantId: string) {
    const r = await trx.raw(`
      WITH d AS (
        SELECT source_branch, receipt_date::date AS f
          FROM analytics.erp_goods_receipts
         WHERE tenant_id = ? AND dup_of_folio IS NULL
           AND receipt_date <= current_date          -- las fechas futuras no cuentan como frescura
           AND receipt_date >= current_date - 90
         GROUP BY 1, 2
      ), gaps AS (
        SELECT source_branch, f - lag(f) OVER (PARTITION BY source_branch ORDER BY f) AS gap FROM d
      ), cadencia AS (
        SELECT source_branch,
               COALESCE(percentile_disc(0.5) WITHIN GROUP (ORDER BY gap), 1) AS gap_mediano
          FROM gaps WHERE gap IS NOT NULL GROUP BY 1
      )
      SELECT d.source_branch,
             max(d.f) AS ultima,
             (current_date - max(d.f))::int AS dias,
             COALESCE(c.gap_mediano, 1)::int AS cadencia_dias,
             GREATEST(3, COALESCE(c.gap_mediano, 1) * 2)::int AS tolerancia_dias,
             ((current_date - max(d.f)) > GREATEST(3, COALESCE(c.gap_mediano, 1) * 2)) AS atrasada
        FROM d LEFT JOIN cadencia c USING (source_branch)
       GROUP BY d.source_branch, c.gap_mediano
       ORDER BY d.source_branch`, [tenantId]);
    return (r.rows || []).map((x: any) => ({
      source_branch: x.source_branch,
      origen: String(x.source_branch || '').startsWith('md_') ? 'kepler' : 'wincaja',
      ultima: x.ultima,
      dias: Number(x.dias),
      cadencia_dias: Number(x.cadencia_dias),
      tolerancia_dias: Number(x.tolerancia_dias),
      atrasada: !!x.atrasada,
    }));
  }

  /**
   * FOTO-PRIMERO — dado el OCR de la **Aplica Orden Entrada** (folio + total), busca la(s)
   * entrada(s) de Kepler que le corresponden, para enlazar sin elegir a mano. Match por
   * FOLIO (tolerante a ceros: "8625"="0008625") ∪ por MONTO (±$2). Si `search` viene (pick
   * manual), busca por proveedor/folio/OC. Prioriza las que aún NO tienen comprobante.
   */
  async matchByOcr(q: {
    folio?: string; total?: number; fecha?: string; search?: string; limit?: number;
    /** `[RE.43]` Qué es la hoja: decide si el folio leído es nuestro o del proveedor. */
    role?: string; rfc?: string; proveedor?: string;
  }): Promise<{ entradas: Record<string, unknown>[] }> {
    const tenantId = this.tenantCtx.requireTenantId();
    const limit = Math.min(30, Math.max(1, Number(q.limit) || 15));
    // RE.13.0 — el enlace también se scopea: no se le puede colgar evidencia a la entrada
    // de otra sucursal por escribir su folio en el buscador.
    // ⭐ `[RE.43]` Con el alcance de CAPTURA, no el de lectura: enlazar es escribir. Quien tiene su
    // sucursal busca sólo en ella; quien es global, en todas (`null` = sin filtro).
    const alcance = this.scope.intersectWrite(await this.scope.current(), 'warehouse', null);
    const folio = (q.folio || '').trim();
    const total = q.total != null && isFinite(Number(q.total)) ? Number(q.total) : null;
    const search = (q.search || '').trim();
    if (!folio && total == null && !search) return { entradas: [] as any[] };
    // candidatos de folio (igualdad tolerante a ceros; dedup filter+indexOf, NO Set-spread)
    const cands: string[] = [];
    if (folio) {
      const stripped = folio.replace(/^0+/, '') || folio;
      const forms = [folio, stripped, stripped.padStart(6, '0'), stripped.padStart(7, '0'), stripped.padStart(8, '0')];
      for (const v of forms) if (v && cands.indexOf(v) < 0) cands.push(v);
    }
    return this.tk.run(async (trx) => {
      const cfg = await this.settings(trx);
      const dep = trx('finance.goods_receipt_proofs')
        .select('sucursal', 'folio').count('* as n')
        .select(trx.raw(`(array_agg(id ORDER BY ${PROOF_ORDER}))[1] AS last_id`))
        .select(trx.raw(`(array_agg(status ORDER BY ${PROOF_ORDER}))[1] AS last_status`))
        .groupBy('sucursal', 'folio').as('d');
      const hayPares = await this.hayPares(trx);
      const sel = () => {
        const qb = trx('analytics.erp_goods_receipts as c')
          .leftJoin(dep, (j) => { j.on('c.sucursal', 'd.sucursal').andOn('c.folio', 'd.folio'); })
          .where('c.tenant_id', tenantId)
          .whereRaw('c.dup_of_folio IS NULL') // RE.12 — enlaza a la CANÓNICA (sucursal), no a la copia CEDIS
          .where('c.receipt_date', '>=', cfg.reception_start) // no enlazar a histórico previo al arranque
          .select('c.sucursal', 'c.folio', 'c.receipt_date', 'c.proveedor_code', 'c.proveedor_nombre',
            'c.proveedor_rfc', 'c.oc_folio', 'c.concepto', 'c.source_branch', 'c.referencia', trx.raw('c.monto::numeric AS monto'),
            trx.raw(`${ORDEN_ENTRADA_SQL} AS orden_entrada_folio`), // [PQ.81]
            trx.raw('COALESCE(d.n,0)::int AS deposits'), trx.raw('d.last_id AS deposit_id'),
            trx.raw('d.last_status AS deposit_status'), trx.raw(ORIGEN_SELECT),
            ...(hayPares ? GEMELA_SELECT : GEMELA_NULLS).map((c) => trx.raw(c)));
        // RE.14.3 — el par viaja en el enlace porque el folio y el importe de oficinas son llaves
        // de búsqueda tan válidas como los de la sucursal: la factura que tiene el capturista en
        // la mano puede casar con cualquiera de las dos capturas.
        if (hayPares) this.conGemela(qb, trx, tenantId);
        if (alcance) { if (alcance.length) qb.whereIn('c.sucursal', alcance); else qb.whereRaw('false'); }
        return qb;
      };
      const order = (qb: Knex.QueryBuilder, n = limit): Knex.QueryBuilder => qb.orderByRaw('COALESCE(d.n,0) ASC').orderBy('c.receipt_date', 'desc').limit(n);
      let rows: any[] = [];
      let via: 'folio' | 'referencia' | 'sufijo' | 'monto' | null = null;
      if (search) {
        const b = sel();
        // Prioridad: últimos 4 dígitos del folio (término de 1–4 dígitos = sufijo exacto).
        if (/^\d{1,4}$/.test(search)) {
          const suf = search.padStart(4, '0');
          // [PQ.81] …o el de su orden de entrada
          const porOrdenOcr = await this.entradasPorOrden(trx, suf);
          b.where((w: Knex.QueryBuilder) => {
            w.whereRaw(
              hayPares
                ? `(right(regexp_replace(c.folio, '\\D', '', 'g'), 4) = ? OR right(regexp_replace(gem.cedis_folio, '\\D', '', 'g'), 4) = ?)`
                : `right(regexp_replace(c.folio, '\\D', '', 'g'), 4) = ?`,
              hayPares ? [suf, suf] : [suf],
            );
            if (porOrdenOcr.length) w.orWhereIn(['c.sucursal', 'c.folio'], porOrdenOcr);
          });
        } else {
          applySmartSearch(b, search, {
            columns: ['c.proveedor_nombre', 'c.proveedor_code', 'c.proveedor_rfc', 'c.folio', 'c.oc_folio',
              ...(hayPares ? ['gem.cedis_folio'] : [])],
            numeric: ['c.monto'],
          });
        }
        rows = await order(b);
      } else {
        // FOLIO primero (preciso, evita falsos positivos). Solo si NO hay match por folio, cae a MONTO (±$2).
        // El folio y el importe se buscan en las DOS capturas de la misma recepción (la de
        // sucursal y la de oficinas): si no, una factura que casa con la copia de oficinas no
        // encuentra nada y el capturista concluye que "la orden no existe".
        //
        // ⭐ `[RE.43]` El folio de una FACTURA es del proveedor, y Kepler lo guarda en `referencia`
        // (`30-0666`), no en `c.folio` (nuestra orden). Compararlo contra `c.folio` mandó la nota
        // 0666 de EL FAROLITO a la entrada 0000666 de otro proveedor; medido sobre 878 papeles,
        // esa llave cae en la entrada de OTRO proveedor en el 32%. Ver `emparejar-papel.ts`.
        const llave = llaveDelFolio(q.role, folio);
        const nucleo = folioNucleo(folio);
        if (cands.length && llave !== 'proveedor') {
          rows = await order(sel().where((w: any) => {
            w.whereIn('c.folio', cands);
            if (hayPares) w.orWhereIn('gem.cedis_folio', cands);
          }));
          if (rows.length) via = 'folio';
        }
        if (!rows.length && nucleo && llave !== 'nuestro') {
          // 50 y no `limit`: el número se repite entre proveedores, y el desempate va después.
          rows = await order(sel().whereRaw(`${sqlNucleoReferencia('c.referencia')} = ?`, [nucleo]), 50);
          if (rows.length) via = 'referencia';
        }
        // Kepler a veces guarda sólo la cola del folio (`IC - 3384616` ↔ `10-4616`).
        if (!rows.length && nucleo && llave !== 'nuestro') {
          rows = await order(sel().whereRaw(sqlSufijoReferencia('c.referencia'), [nucleo, nucleo]), 50);
          if (rows.length) via = 'sufijo';
        }
        if (!rows.length && total != null) {
          rows = await order(sel().where((w: any) => {
            w.whereRaw('c.monto BETWEEN ? AND ?', [total - 2, total + 2]);
            if (hayPares) w.orWhereRaw('gem.cedis_monto BETWEEN ? AND ?', [total - 2, total + 2]);
          }), 50);
          if (rows.length) via = 'monto';
        }
        // Nuestro folio es exacto y no se reordena. Lo del proveedor se desempata por proveedor,
        // fecha e importe; si queda más de una, la pantalla pregunta (nunca elige sola).
        if (via === 'referencia' || via === 'sufijo' || via === 'monto') {
          const emisora = await trx('fiscal.issuer_config')
            .where({ tenant_id: tenantId, active: true }).orderBy('is_default', 'desc').first('rfc');
          rows = ordenarCandidatas(rows, { rfc: q.rfc, proveedor: q.proveedor, fecha: q.fecha, total }, emisora?.rfc ?? null)
            .slice(0, limit);
        }
      }
      const entradas = rows.map((r: any) => ({
        ...r, monto: Number(r.monto), monto_match: false,
        gemela_monto: r.gemela_monto == null ? null : Number(r.gemela_monto),
        gemela_delta: r.gemela_delta == null ? null : Number(r.gemela_delta),
        gemela_score: r.gemela_score == null ? null : Number(r.gemela_score),
        folio_match: cands.length
          ? (cands.indexOf(String(r.folio).trim()) >= 0 || cands.indexOf(String(r.gemela_folio || '').trim()) >= 0)
          : false,
        total_match: total != null
          ? (Math.abs(Number(r.monto) - total) <= 2
            || (r.gemela_monto != null && Math.abs(Number(r.gemela_monto) - total) <= 2))
          : false,
        // `[RE.43]` Por qué salió: `folio` (nuestra hoja) · `referencia`/`sufijo` (folio del proveedor) · `monto`.
        match_via: via,
      }));
      return { entradas };
    });
  }

  /**
   * Sube UN archivo (remisión/factura/evidencia) al bucket privado. **Sólo PDF.**
   *
   * Historia de la decisión, porque va y viene: RE.13.1 lo abrió a imágenes (`putFile`)
   * pensando en el capturista con el papel en la mano y sólo un celular. **2026-08-27 se
   * vuelve a cerrar a PDF por decisión de Edgar**: todos los que capturan trabajan en lap
   * con el escáner al lado, el expediente sostiene un pago (una foto torcida de una hoja
   * de tres no lo sostiene) y el PDF junta las hojas en UN archivo. La cámara no se pierde:
   * la app de Archivos/Cámara del celular escanea a PDF, endereza y agrupa.
   *
   * El rechazo vive en TRES lugares a propósito — `accept` del input (sugerencia), el front
   * (mensaje que dice la salida) y acá (la única frontera que no se puede saltar).
   */
  async uploadFile(dataUri: string, role = 'remision'): Promise<ReceiptFile> {
    const tenantId = this.tenantCtx.requireTenantId();
    if (!dataUri) throw new BadRequestException('archivo requerido');
    if (!RECEIPT_FILE_ROLES.includes(role as ReceiptFileRole)) throw new BadRequestException(`role inválido: ${role}`);
    try {
      // Bucket PRIVADO. Se guarda la KEY en public_id; la URL de lectura es prefirmada al
      // mostrar (signFiles), no permanente.
      // putPdf ya rechaza cualquier cosa que no sea PDF con 400 "Solo se aceptan archivos PDF."
      const f = await this.storage.putPdf(dataUri, `finance/${tenantId}/goods-receipts`);
      // url = key (placeholder truthy para no romper filtros `f.url`); la lectura la firma (signFiles).
      return { role, url: f.key, public_id: f.key, kind: f.kind };
    } catch (e: any) {
      if (e?.status === 400) throw e; // "no configurado" → mensaje directo al usuario
      this.logger.error(`fallo subiendo remisión (${role}): ${e?.message || e}`);
      throw new BadRequestException('no se pudo subir el archivo');
    }
  }

  /**
   * Corre OCR sobre la hoja (**sólo PDF**, igual que `uploadFile`) — cada archivo se lee, no solo la ★.
   * Además detecta DUPLICADOS: la misma hoja (hash de contenido) o un folio de remisión/factura
   * ya subido antes. Preview, no guarda. `role` afina el dedup de folio (solo remisión/factura).
   */
  async runOcr(
    dataUri: string, role?: string, destino?: { sucursal?: string | null; folio?: string | null } | null,
  ): Promise<RemisionFields & { ocr_status: string; sha256: string; duplicate: DuplicateHit | null }> {
    this.tenantCtx.requireTenantId();
    if (!dataUri) throw new BadRequestException('archivo requerido');
    const { mediaType, base64 } = this.parseDataUri(dataUri);
    // Mismo criterio que `uploadFile`: si no se va a poder guardar, no se gasta una llamada
    // a Claude leyéndolo. El mensaje dice la salida, no sólo el "no".
    if (mediaType !== 'application/pdf') {
      throw new BadRequestException('Solo se aceptan PDF. Escanea la factura a PDF y vuelve a subirla.');
    }
    const sha256 = createHash('sha256').update(base64).digest('hex');
    let fields: RemisionFields;
    let ocr_status: string;
    if (!process.env.ANTHROPIC_API_KEY) {
      fields = { folio: null, fecha: null, proveedor: null, rfc: null, subtotal: null, iva: null, total: null, documents_present: [], lines: [] };
      ocr_status = 'sin_key';
    } else {
      fields = await this.ocr.extractRemision(base64, mediaType);
      const any = fields.total != null || fields.folio || fields.proveedor || fields.rfc;
      ocr_status = any ? 'ok' : 'ilegible';
    }
    // Queda registrada para que `attach` guarde ESTO y no lo que traiga el request.
    this.readings.remember(this.tenantCtx.requireTenantId(), sha256, fields, ocr_status);
    // El dedup por FOLIO aplica al documento del proveedor (remisión/factura); el de HASH, a cualquier hoja.
    const checkFolio = !role || role === 'remision' || role === 'factura';
    const duplicate = await this.findDuplicate(
      // `[RE.42.3]` El folio fiscal va SIEMPRE, aunque la hoja no sea remisión/factura: si los dos
      // papeles lo traen, decide él y no hace falta confiar en el folio impreso.
      { sha256, folio: checkFolio ? fields.folio : null, uuid: fields.uuid ?? null, rfc: fields.rfc, nombre: fields.proveedor, total: fields.total },
      destino,
    );
    return { ...fields, ocr_status, sha256, duplicate };
  }

  /**
   * `[RE.42.2]` Vuelve a revisar el duplicado de una hoja YA LEÍDA, ahora con la entrada destino.
   *
   * La vista previa corre antes de saber a qué entrada va el papel (se enlaza después, por
   * coincidencia), así que sin destino sólo puede avisar. Con él decide por el proveedor de Kepler:
   * medido en el caso que lo motivó, el aviso contra BOTANAS PAU (`CB013`) se va solo al enlazar
   * EL FAROLITO (`CE011`). No vuelve a leer el PDF: usa lo que ya se leyó.
   */
  async checkDuplicate(b: {
    sha256?: string; folio?: string | null; uuid?: string | null; rfc?: string | null; proveedor?: string | null;
    total?: number | null; role?: string; entrada_sucursal?: string; entrada_folio?: string;
  }): Promise<{ duplicate: DuplicateHit | null }> {
    const fiscal = !b?.role || b.role === 'remision' || b.role === 'factura';
    const total = b?.total != null && Number.isFinite(Number(b.total)) ? Number(b.total) : null;
    const duplicate = await this.findDuplicate(
      { sha256: b?.sha256, folio: fiscal ? b?.folio : null, uuid: b?.uuid ?? null, rfc: b?.rfc, nombre: b?.proveedor, total },
      { sucursal: b?.entrada_sucursal, folio: b?.entrada_folio },
    );
    return { duplicate };
  }

  /**
   * ¿Esta hoja ya se subió? Devuelve dónde vive la otra y QUÉ TAN SEGURO es (`nivel`), o null.
   *
   * ⭐ `[RE.42]` La identidad de un papel del proveedor es **emisor + folio**, no el folio solo:
   * la regla, las señales y lo que midió cada una están en `documento-duplicado.ts`. Acá sólo se
   * juntan los candidatos (mismo hash o mismo núcleo de folio) con lo que se sabe de su emisor.
   *
   * `destino` = la entrada a la que va el papel, cuando ya se sabe (al adjuntar siempre; en la
   * vista previa, si se soltó sobre una fila). Aporta la señal más fuerte: el `proveedor_code` de
   * Kepler. Sin ella, la vista previa puede quedarse en `avisa` y el `attach` decide con ella.
   */
  private async findDuplicate(
    nuevo: PapelProveedor,
    destino?: { sucursal?: string | null; folio?: string | null } | null,
  ): Promise<DuplicateHit | null> {
    const sha = (nuevo.sha256 || '').trim();
    const nucleo = folioNucleo(nuevo.folio) ?? '';
    if (!sha && !nucleo) return null;
    const tid = this.tenantCtx.requireTenantId();
    return this.tk.run(async (trx) => {
      // ⚠️ `analytics.*` lleva el tenant EXPLÍCITO: ahí el RLS no manda (mismo criterio que `attach`).
      const dSuc = (destino?.sucursal || '').trim();
      const dFol = (destino?.folio || '').trim();
      const dest = dSuc && dFol
        ? await trx('analytics.erp_goods_receipts').where({ tenant_id: tid, sucursal: dSuc, folio: dFol })
          .first('proveedor_code', 'proveedor_nombre')
        : null;
      const papel: PapelProveedor = {
        ...nuevo,
        proveedorCode: dest?.proveedor_code ?? nuevo.proveedorCode ?? null,
        proveedorNombre: dest?.proveedor_nombre ?? nuevo.proveedorNombre ?? null,
      };
      // Nuestro RFC: leído en un papel es el RECEPTOR. Sale de `fiscal.issuer_config`, nunca de una constante.
      const emisora = await trx('fiscal.issuer_config')
        .where({ tenant_id: tid, active: true }).orderBy('is_default', 'desc').first('rfc');
      // Candidatos (mismo hash o mismo núcleo de folio) con el proveedor de su entrada. El SQL y
      // por qué está armado así (11.7 s → 129 ms) viven en `documento-duplicado.ts`.
      const { rows } = await trx.raw(SQL_CANDIDATOS_DUPLICADO, [sha, sha, nucleo, nucleo, nucleo, nucleo, tid]);
      /**
       * `[RE.42.3]` ¿Ese número identifica una factura, o es del membrete? Se mide con los candidatos
       * que ya están en la mano: si el mismo núcleo de folio cubre papeles de importes distintos, no
       * identifica nada y deja de bloquear (sigue avisando). Se cuenta sobre los VIGENTES y sumando el
       * importe del papel nuevo, porque el que se está subiendo también es evidencia.
       */
      const candidatos = (rows || []) as FilaCandidataDup[];
      const quemado = nucleo !== '' && folioQuemado([
        papel.total,
        ...candidatos.filter((r) => r.vigente === true && folioNucleo(r.p_folio) === nucleo).map((r) => r.p_total),
      ], TOLERANCIA_DEFAULT);
      const opts = { rfcPropio: emisora?.rfc ?? null, tolerancia: TOLERANCIA_DEFAULT, folioQuemado: quemado };
      const hits: { v: VeredictoDuplicado; r: FilaCandidataDup; p: PapelProveedor; nivel: VeredictoDuplicado['nivel'] }[] = [];
      for (const r of candidatos) {
        for (const p of papelesDeFila(r)) {
          const v = veredictoDuplicado(papel, p, opts);
          if (v.nivel !== 'distinto') hits.push({ v, r, p, nivel: v.nivel });
        }
      }
      /**
       * ⛔ Gana la entrada VIVA: si la misma hoja está en una viva y en una borrada, el fantasma no
       * puede tapar al duplicado de verdad (`[RE.31]`). Entre vivas, el más grave.
       */
      const peor = masGrave(hits.filter((h) => h.r.vigente === true)) ?? masGrave(hits);
      if (!peor) return null;
      const { v, r, p } = peor;
      /**
       * `[RE.42.3]` **Por qué este renglón existe.** El 2026-12-15 el folio 002777 seguía frenando
       * capturas en prod, y los tres instrumentos que había —el SQL corrido a mano con el rol de la
       * app (11 candidatos vigentes, 11 importes distintos), el binario del pod (trae el arreglo) y
       * la función ejercida con esos datos (`avisa`)— decían que NO debía frenar. Deducir dónde se
       * rompe sin ver lo que el servidor tuvo en la mano es adivinar: cuando el veredicto frena por
       * el folio impreso, se declara la medición que lo decidió.
       */
      if (v.nivel === 'bloquea' && v.motivo === 'mismo_emisor_mismo_folio') {
        const delNucleo = candidatos.filter((c) => folioNucleo(c.p_folio) === nucleo);
        const importes = new Set(delNucleo.filter((c) => c.vigente === true).map((c) => c.p_total).filter((t) => t != null));
        this.logger.warn(
          `[RE.42.3] frena por folio ${nucleo}: ${candidatos.length} candidatos, ${delNucleo.length} del nucleo, `
          + `${delNucleo.filter((c) => c.vigente === true).length} vigentes, ${importes.size} importes distintos `
          + `(+ el nuevo ${papel.total ?? 'sin total'}) -> quemado=${quemado}. Otra: ${r.sucursal}/${r.folio}, emisor por ${v.emisor ?? 'nada'}.`,
        );
      }
      // `[RE.88]` Sólo cuando frena de verdad y la otra entrada no es la misma: ¿citan las dos la misma factura?
      const misma = dSuc && dFol && r.vigente === true && v.nivel === 'bloquea' && !(r.sucursal === dSuc && r.folio === dFol)
        ? await trx.transaction((sp) => this.mismaFacturaDeDuplicado(sp, tid, { sucursal: dSuc, folio: dFol }, { sucursal: r.sucursal, folio: r.folio }, p.total ?? null))
          // Es un dato de más: si falla, el duplicado se decide igual que antes (el savepoint deja viva la transacción).
          .catch((e: unknown) => { this.logger.warn(`[RE.88] misma factura no medida para ${dSuc}/${dFol}: ${(e as Error)?.message}`); return null; })
        : null;
      return {
        misma_factura: misma,
        reason: v.motivo === 'misma_hoja' ? 'file' as const : 'folio' as const,
        nivel: v.nivel as 'bloquea' | 'avisa',
        motivo: v.motivo,
        emisor: v.emisor,
        sucursal: r.sucursal, folio: r.folio, proveedor: r.proveedor_nombre,
        monto: p.total ?? null,
        vigente: r.vigente === true,
        mensaje: mensajeDuplicado({
          motivo: v.motivo, sucursal: r.sucursal, folio: r.folio, proveedor: r.proveedor_nombre,
          folioPapel: nuevo.folio ?? null, monto: p.total ?? null, montoNuevo: nuevo.total ?? null,
          folioFiscal: v.motivo === 'mismo_cfdi' ? p.uuid ?? null : null,
        }),
      };
    });
  }

  /**
   * `[RE.88]` Lee lo que `armarMismaFacturaDuplicado` necesita: las dos entradas, la factura (el CFDI ligado a la
   * hermana, o el UUID que leyó el OCR de su PDF) y las otras entradas ya ligadas a ella con motivo. Sólo lee.
   */
  private async mismaFacturaDeDuplicado(
    trx: Knex.Transaction, tid: string, destino: { sucursal: string; folio: string }, otra: { sucursal: string; folio: string },
    papelTotal: number | null,
  ): Promise<MismaFacturaDuplicado | null> {
    // `referencia` llegó a la vista con RE.32: una base sin ella no puede saber si citan la misma factura.
    if (!(await this.existeCol(trx, 'analytics', 'erp_goods_receipts', 'referencia'))) return null;
    const fila = (suc: string, fol: string) => trx('analytics.erp_goods_receipts')
      .where({ tenant_id: tid, sucursal: suc, folio: fol }).whereNull('dup_of_folio')
      .first('proveedor_code', 'proveedor_rfc', 'referencia', trx.raw('monto::float8 AS monto')) as Promise<
        { proveedor_code: string | null; proveedor_rfc: string | null; referencia: string | null; monto: number } | undefined>;
    const [e, h] = await Promise.all([fila(destino.sucursal, destino.folio), fila(otra.sucursal, otra.folio)]);
    if (!e || !h) return null;
    // Barato primero: si no citan la misma factura del mismo proveedor, no se busca el CFDI.
    if (!armarMismaFacturaDuplicado({ entrada: e, hermana: { ...otra, ...h }, otras: [], cfdi: null, papelTotal, entradaYaLigada: false })) return null;
    const ligada = (await trx('fiscal.cfdi_assignments')
      .where({ tenant_id: tid, sucursal: otra.sucursal, doc_folio: otra.folio }).whereIn('status', ['confirmed', 'auto'])
      .first('cfdi_uuid')) as { cfdi_uuid: string } | undefined;
    const leida = ligada ? null : (await trx('finance.goods_receipt_proofs')
      .where({ tenant_id: tid, sucursal: otra.sucursal, folio: otra.folio })
      .first(trx.raw(`upper(btrim(ocr_raw->>'uuid')) AS uuid`))) as { uuid: string | null } | undefined;
    const uuid = (ligada?.cfdi_uuid || leida?.uuid || '').trim().toUpperCase();
    const cfdi = uuid ? (await trx('fiscal.cfdis')
      .where({ tenant_id: tid, uuid, rol: 'recibidas', tipo_comprobante: 'I' })
      .whereRaw(`COALESCE(estatus_sat, '') NOT ILIKE 'cancel%'`)
      .first('uuid', 'emisor_rfc', trx.raw('total::float8 AS total'))) as { uuid: string; emisor_rfc: string | null; total: number } | undefined : undefined;
    const otras = cfdi && (await hayLigaCompartida(trx)) ? (await trx('fiscal.cfdi_assignments as a')
      .join('analytics.erp_goods_receipts as g', function () {
        this.on('g.tenant_id', '=', 'a.tenant_id').andOn('g.sucursal', '=', 'a.sucursal').andOn('g.folio', '=', 'a.doc_folio');
      })
      .where({ 'a.tenant_id': tid, 'a.cfdi_uuid': cfdi.uuid, 'a.status': 'confirmed' }).whereNotNull('a.shared_reason').whereNull('g.dup_of_folio')
      .whereNot(function () { this.where({ 'a.sucursal': destino.sucursal, 'a.doc_folio': destino.folio }); })
      .whereNot(function () { this.where({ 'a.sucursal': otra.sucursal, 'a.doc_folio': otra.folio }); })
      .select('a.sucursal', 'a.doc_folio as folio', trx.raw('g.monto::float8 AS monto'))) as { sucursal: string; folio: string; monto: number }[] : [];
    const yaLigada = !!(await trx('fiscal.cfdi_assignments')
      .where({ tenant_id: tid, sucursal: destino.sucursal, doc_folio: destino.folio }).whereIn('status', ['confirmed', 'auto']).first('id'));
    return armarMismaFacturaDuplicado({
      entrada: e, hermana: { ...otra, ...h }, otras, papelTotal, entradaYaLigada: yaLigada,
      cfdi: cfdi ? { uuid: cfdi.uuid, total: Number(cfdi.total), emisor_rfc: cfdi.emisor_rfc } : null,
    });
  }

  /** Crea el registro de evidencia ligado a la entrada Kepler. Calcula `monto_match`. */
  async attach(dto: AttachReceiptDto, actor?: string) {
    this.tenantCtx.requireTenantId();
    const sucursal = (dto.sucursal || '').trim();
    const folio = (dto.folio || '').trim();
    const files = Array.isArray(dto.files) ? dto.files.filter((f) => f && f.url && f.role) : [];
    if (!sucursal || !folio) throw new BadRequestException('sucursal y folio de la entrada requeridos');
    if (!files.length) throw new BadRequestException('se requiere al menos la remisión/factura');
    // RE.13.0 — alcance de ESCRITURA: `_GESTIONAR` dice que puede capturar evidencia, no que
    // pueda capturarla en cualquier sucursal. `mode_write` es lo que permite "ve las 3 de su
    // zona, captura sólo en la suya". 403 explicando la dimensión y el valor, no un Forbidden mudo.
    await this.scope.assertCanWrite('warehouse', sucursal);

    // `[RE.82]` La hoja de Kepler sola no es evidencia: trae el mismo total que la entrada y «cuadra»
    // siempre (114 así en 60 días). Se decide con la lectura que hizo ESTE servidor (por hash), no con
    // lo que diga el request; si alguna hoja no tiene lectura en memoria (otra réplica, reinicio), no
    // se puede probar y pasa al revisor.
    const tidLectura = this.tenantCtx.requireTenantId();
    const tiposPorHoja = files.map((f) => {
      const leida = f.sha256 ? this.readings.recall<RemisionFields>(tidLectura, f.sha256) : null;
      return leida ? (leida.fields.documents_present || []).map((d) => d?.type) : null;
    });
    if (paqueteSoloHojaKepler(tiposPorHoja)) {
      throw new BadRequestException(MENSAJE_SOLO_HOJA_KEPLER);
    }

    // Backstop server-side: rechaza si alguna hoja ya se había subido (misma imagen, o mismo folio
    // del MISMO emisor — `[RE.42]`). Aquí la entrada destino siempre se conoce, así que el emisor
    // se decide con el `proveedor_code` de Kepler, la señal más fuerte.
    const tid = this.tenantCtx.requireTenantId();
    for (const f of files) {
      // La lectura del modelo (por hash) manda sobre lo que trae el request, igual que en el cuadre.
      const leida = this.readings.recall<RemisionFields>(tid, f.sha256)?.fields;
      const fiscal = f.role === 'remision' || f.role === 'factura';
      const dup = await this.findDuplicate({
        sha256: f.sha256,
        folio: fiscal ? (leida?.folio ?? f.ocr_folio) : null,
        // `[RE.42.3]` El folio fiscal va SIEMPRE (no sólo en hojas fiscales): es la llave que no se
        // confunde, y éste es el camino que de verdad frena al capturista.
        uuid: leida?.uuid ?? null,
        rfc: leida?.rfc ?? f.ocr_rfc,
        nombre: leida?.proveedor ?? null,
        total: leida?.total ?? f.ocr_total,
      }, { sucursal, folio });
      /**
       * ⭐ `[RE.31]` Sólo bloquea un duplicado **vigente**. Si la entrada donde ya vive la hoja
       * fue BORRADA en Kepler, el duplicado es un fantasma: bloquear contra él le impide al
       * capturista pegar la factura en la entrada que la reemplazó, que es justo lo que tiene
       * que pasar. Caso real: `08/0000018` borrada y recapturada como `08/0000054`.
       *
       * ⚠️ No se borra nada acá. La evidencia vieja queda huérfana y se DECLARA en el log, para
       * que quede rastro de que hay dos registros con la misma hoja. Limpiarla es otra decisión.
       */
      if (dup && !dup.vigente) {
        this.logger.warn(
          `[RE.31] hoja repetida contra ${dup.sucursal}/${dup.folio}, que ya NO existe en el espejo de Kepler. `
          + `Se deja pasar hacia ${sucursal}/${folio}; la evidencia vieja queda huérfana.`,
        );
      }
      if (dup?.vigente && dup.nivel === 'bloquea') {
        throw new BadRequestException(`${dup.mensaje} Quita esa hoja.`);
      }
      /**
       * `[RE.42]` Lo que no se pudo probar NO frena: el expediente pasa igual por el revisor, que
       * es la compuerta humana. Pero no se calla — queda escrito EN la hoja, para que quien
       * revise vea contra qué otra entrada se parece y por qué no se decidió solo.
       */
      if (dup?.vigente && dup.nivel === 'avisa') {
        this.logger.warn(`[RE.42] posible duplicado ${sucursal}/${folio} ↔ ${dup.sucursal}/${dup.folio} (${dup.motivo}); pasa al revisor.`);
        f.dup_aviso = { sucursal: dup.sucursal, folio: dup.folio, motivo: dup.motivo, mensaje: dup.mensaje };
      }
    }

    return this.tk.run(async (trx) => {
      const cfg = await this.settings(trx);
      const entrada = await trx('analytics.erp_goods_receipts')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), sucursal, folio })
        .first('proveedor_nombre', 'proveedor_rfc', 'oc_folio', 'receipt_date', trx.raw('monto::numeric AS monto'));
      if (!entrada) throw new BadRequestException(`entrada ${sucursal}/${folio} no existe en el espejo de Kepler`);

      // La lectura del modelo manda sobre lo que venga en el request: de `o` salen
      // `ocr_monto`, `monto_match` y el descuadre, o sea el control entero. Ver
      // `OcrReadingsService` para el porqué y para la caída cuando no hay lectura.
      const verificada = this.pickVerifiedReading(files);
      const o: Partial<RemisionFields> & { ocr_status?: string } =
        verificada ? { ...verificada.fields, ocr_status: verificada.status } : (dto.ocr || {});
      if (!verificada && dto.ocr) {
        this.logger.warn(`entrada ${sucursal}/${folio}: sin lectura verificada en memoria; se usa la del request`);
      }
      const receiptMonto = Number(entrada.monto) || 0;
      const ocrTotal = o.total != null ? Number(o.total) : null;
      const ocrSubtotal = o.subtotal != null ? Number(o.subtotal) : null;
      // RE.14.3 — **el cuadre es contra las DOS capturas.** La misma recepción está en el Kepler
      // de la sucursal y en el de oficinas, y los dos importes no siempre coinciden al centavo
      // (HERSHEY: $79,009.21 vs $79,007.79). Si la factura casa con cualquiera de los dos, el
      // documento cuadra: la diferencia es entre nuestras dos capturas, no con el proveedor, y
      // no tiene por qué frenarle la subida a la sucursal.
      const gem = (await this.hayPares(trx))
        ? await trx('analytics.erp_goods_receipt_dedup')
            .where({ tenant_id: this.tenantCtx.requireTenantId(), dup_of_sucursal: sucursal, dup_of_folio: folio })
            .whereIn('status', PAR_VIGENTE)
            .first('cedis_folio', trx.raw('cedis_monto::numeric AS cedis_monto'))
        : null;
      const gemelaMonto = gem?.cedis_monto != null ? Number(gem.cedis_monto) : null;
      // Cuadra si el total O el subtotal de la remisión ≈ el valor Kepler (IVA
      // puede o no estar incluido según el producto — dulce a granel suele ser 0%).
      const cerca = (v: number | null, ref: number | null) =>
        // `[RE.79]` La regla de Francisco (contracts), no ±`match_tolerance`: la misma que el panel y el expediente.
        v != null && ref != null && cuadraDentroDeTolerancia(v - ref, ref);
      const hayLectura = ocrTotal != null || ocrSubtotal != null;
      const cuadraCanonica = hayLectura ? (cerca(ocrTotal, receiptMonto) || cerca(ocrSubtotal, receiptMonto)) : null;
      const cuadraGemela = hayLectura ? (cerca(ocrTotal, gemelaMonto) || cerca(ocrSubtotal, gemelaMonto)) : null;
      const montoMatch = cuadraCanonica === null ? null : (cuadraCanonica || cuadraGemela === true);
      // RE.2 — clasifica y persiste el descuadre factura-vs-entrada (antes solo en vivo).
      // RE.14.3 — cuando cuadra sólo con la copia de oficinas, el descuadre contra la de sucursal
      // NO se borra: se etiqueta `gemela` con su monto, que es lo que le dice al revisor "esto no
      // es problema de la factura, es que nuestras dos capturas difieren".
      const disc = (cuadraCanonica === false && cuadraGemela === true)
        ? { kind: 'gemela', amount: Math.min(...[ocrTotal, ocrSubtotal].filter((v): v is number => v != null).map((v) => Math.abs(v - receiptMonto))) }
        : this.classifyDiscrepancy(receiptMonto, ocrTotal, ocrSubtotal, montoMatch);

      /**
       * `[RE.25]` — **quién** emitió el papel, no sólo por cuánto.
       *
       * El importe ya se evaluaba arriba (y sigue igual: alimenta `discrepancy_kind`, que
       * necesita distinguir "cuadró con la gemela" de "cuadró con la canónica"). Lo que faltaba
       * era el proveedor: `ocr_proveedor`/`ocr_rfc` se guardaban desde el inicio y **nunca se
       * comparaban contra nada**, así que una factura del proveedor equivocado con el importe
       * correcto pasaba como cuadrada.
       *
       * Se usan las primitivas puras y no `evaluarCuadre()` completo justamente para no tener
       * dos lógicas del importe: acá se persisten las SEÑALES, y el bucket se deriva al leer.
       * El criterio de cada una está medido y documentado en `receipt-match.ts`.
       */
      const conMatchCols = await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'prov_score');
      // `[RE.26.2]` Aparte del anterior: llegaron en la misma migración pero en despliegues
      // distintos (ver la nota en `list()`). Colgar los dos grupos del mismo probe rompía el
      // INSERT — o sea, la sucursal no habría podido adjuntar su evidencia.
      const conFolioCols = await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'folio_interno');
      const provScore = parecidoNombre(o.proveedor, entrada.proveedor_nombre);
      const rfcPapel = rfcBienFormado(o.rfc) ? rfcComparable(o.rfc) : null;
      const rfcKepler = rfcBienFormado(entrada.proveedor_rfc) ? rfcComparable(entrada.proveedor_rfc) : null;
      const provRfcMatch = rfcPapel && rfcKepler ? rfcPapel === rfcKepler : null;
      // El **rol que el capturista le puso a cada hoja** manda sobre lo que el OCR adivinó.
      // Medido: el rol encuentra la hoja interna en 93 de 161 comprobantes, `documents_present`
      // en 7 — o sea que el paquete SÍ la trae y lo que falla es el reconocimiento. Construir
      // el control sobre el OCR reprobaba al capturista por un error del modelo.
      const paqueteOk = evaluarPaquete(
        files.map((f) => f.role),
        (o.documents_present || []).map((d) => d?.type),
      );
      // `[RE.26]` El folio impreso en NUESTRA hoja: detecta la evidencia pegada a la orden
      // equivocada. Se toma el primero que traiga folio entre las hojas internas del paquete.
      const folioInterno = files.find((f) => HOJAS_INTERNAS.has(String(f.role)) && f.ocr_folio)?.ocr_folio ?? null;
      const folioInternoOk = evaluarFolioInterno(folioInterno, folio);

      const [row] = await trx('finance.goods_receipt_proofs')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          sucursal, folio,
          proveedor_nombre: entrada.proveedor_nombre || null,
          proveedor_rfc: entrada.proveedor_rfc || null,
          oc_folio: entrada.oc_folio || null,
          receipt_date: entrada.receipt_date || null,
          receipt_monto: receiptMonto,
          files: JSON.stringify(files),
          ocr_folio: o.folio || null,
          // Sólo una fecha que EXISTE: «2024-04-31» leído por el OCR tumbaba el INSERT entero (08/0422).
          ocr_fecha: fechaDeCalendario(o.fecha),
          ocr_proveedor: o.proveedor || null,
          ocr_rfc: o.rfc || null,
          ocr_subtotal: ocrSubtotal,
          ocr_iva: o.iva != null ? Number(o.iva) : null,
          ocr_monto: ocrTotal,
          ocr_raw: o ? JSON.stringify(o) : null,
          ocr_status: (o.ocr_status as string) || 'manual',
          monto_match: montoMatch,
          discrepancy_kind: disc.kind,
          discrepancy_amount: disc.amount,
          // `[RE.25]` Señales del proveedor y del paquete. Condicionadas a que la migración
          // esté aplicada, para que un ambiente sin ella siga pudiendo adjuntar: la evidencia
          // del capturista no se frena por una columna de análisis que falta.
          ...(conMatchCols ? {
            prov_score: provScore, prov_rfc_match: provRfcMatch, paquete_ok: paqueteOk,
          } : {}),
          ...(conFolioCols ? {
            folio_interno: folioInterno, folio_interno_ok: folioInternoOk,
          } : {}),
          comentarios: (dto.comentarios || '').trim() || null,
          created_by: actor || null,
        })
        .returning(['id', 'sucursal', 'folio', 'status', 'monto_match']);
      this.logger.log(
        `remisión adjunta a entrada ${sucursal}/${folio} (match=${montoMatch}` +
        `${gem ? `, gemela oficinas 00/${gem.cedis_folio}${cuadraCanonica === false ? ' — cuadró con ella' : ''}` : ''}) por ${actor || '?'}`,
      );
      return row;
    });
  }

  /** Detalle: la entrada + sus remisiones adjuntas. */
  async detail(sucursal: string, folio: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    // RE.14.3 — **se puede pedir por el folio de oficinas.** La misma recepción está capturada
    // dos veces y el usuario llega con el folio que tiene en la mano; si es el de oficinas ('00')
    // y es espejo de una canónica, el detalle es el de la canónica (la que trae los productos y
    // la que lleva la evidencia). `redirigido_de` deja dicho de dónde vino, para que la pantalla
    // pueda explicar "el 00/0009136 que buscaste es el 03/0000909 de 8 Esquinas".
    let redirigido_de: { sucursal: string; folio: string } | null = null;
    // El alcance se resuelve FUERA de `tk.run` (regla del repo: `ScopeService` no vive dentro de
    // la transacción con RLS). El chequeo se hace más abajo, cuando ya sabemos qué entrada es.
    const alcance = await this.scope.current();
    return this.tk.run(async (trx) => {
      if (sucursal === '00' && await this.hayPares(trx)) {
        const par = await trx('analytics.erp_goods_receipt_dedup')
          .where({ tenant_id: tenantId, cedis_folio: folio })
          .whereIn('status', PAR_VIGENTE)
          .first('dup_of_sucursal', 'dup_of_folio');
        if (par?.dup_of_folio) {
          redirigido_de = { sucursal, folio };
          sucursal = par.dup_of_sucursal;
          folio = par.dup_of_folio;
        }
      }
      // RE.13.0 — el detalle es una URL adivinable (`/:sucursal/:folio`): sin esto, el alcance de
      // la lista era decorativo. `canRead` es la misma resolución que filtra la lista.
      if (!this.scope.canRead(alcance, 'warehouse', sucursal)) {
        // El mensaje dice a dónde apuntaba el folio de oficinas: sin eso, el capturista de CEDIS
        // ve un 403 sobre una sucursal que él no escribió en ningún lado.
        throw new BadRequestException(redirigido_de
          ? `la orden ${redirigido_de.sucursal}/${redirigido_de.folio} de oficinas es copia de ${sucursal}/${folio}, que no está en tu alcance`
          : `la entrada ${sucursal}/${folio} no está en tu alcance`);
      }
      const entrada = await trx('analytics.erp_goods_receipts as c')
        .where({ 'c.tenant_id': tenantId, 'c.sucursal': sucursal, 'c.folio': folio })
        .first('sucursal', 'folio', 'receipt_date', 'proveedor_code', 'proveedor_nombre', 'proveedor_rfc',
          'oc_folio', 'vale_folio', 'concepto', trx.raw('monto::numeric AS monto'),
          // [PQ.81] de qué orden de entrada viene y con qué remisión: lo que dice el papel
          trx.raw(`${ORDEN_ENTRADA_SQL} AS orden_entrada_folio`), 'referencia',
          // `[RE.1]` — el vencimiento va en el expediente: es la mitad de la decisión de pago.
          'fecha_vence', 'condicion_pago',
          trx.raw('dias_credito::int AS dias_credito'),
          trx.raw('(fecha_vence - current_date)::int AS dias_para_vencer'));
      if (!entrada) throw new BadRequestException('entrada no encontrada');
      // Detalle por renglón (auditoría): qué SKU/cantidad/costo entró en este documento.
      const lineasRaw = await trx('analytics.erp_goods_receipt_lines')
        .where({ tenant_id: tenantId, sucursal, folio })
        .orderByRaw(`NULLIF(regexp_replace(linea, '[^0-9]', '', 'g'), '')::int NULLS LAST, linea`)
        .select('linea', 'sku', 'nombre', 'unidad',
          trx.raw('cantidad::numeric AS cantidad'),
          trx.raw('costo_unitario::numeric AS costo_unitario'),
          trx.raw('importe::numeric AS importe'));
      const lineas = lineasRaw.map((l: any) => ({
        ...l, cantidad: Number(l.cantidad), costo_unitario: Number(l.costo_unitario), importe: Number(l.importe),
      }));
      const deposits = await trx('finance.goods_receipt_proofs')
        .where({ sucursal, folio })
        .orderBy('created_at', 'desc')
        .select('id', 'files', 'ocr_folio', 'ocr_fecha', 'ocr_proveedor', 'ocr_rfc',
          trx.raw('ocr_subtotal::numeric AS ocr_subtotal'), trx.raw('ocr_iva::numeric AS ocr_iva'),
          trx.raw('ocr_monto::numeric AS ocr_monto'), 'ocr_status', 'ocr_raw', 'monto_match',
          'discrepancy_kind', trx.raw('discrepancy_amount::numeric AS discrepancy_amount'), 'status',
          'comentarios', 'validated_by', 'validated_at', 'motivo_rechazo', 'created_by', 'created_at');
      // URL de lectura prefirmada (bucket privado). Legacy Cloudinary (url http) se deja como está.
      // RE.11 — expone los renglones OCR (persistidos en ocr_raw.lines) para la conciliación por línea.
      const depSigned = await Promise.all(deposits.map(async (d: any) => {
        const files = typeof d.files === 'string' ? JSON.parse(d.files || '[]') : (d.files || []);
        let ocr_lines: RemisionLine[] = [];
        try {
          const raw = typeof d.ocr_raw === 'string' ? JSON.parse(d.ocr_raw || '{}') : (d.ocr_raw || {});
          if (Array.isArray(raw?.lines)) ocr_lines = raw.lines;
        } catch { /* ocr_raw no-JSON legacy → sin líneas */ }
        // `[RE.95]` Lo que dijo la segunda lectura con IA (si la hubo), para que el panel lo diga junto al total.
        const segunda_lectura = resumenSegundaLectura(d.ocr_raw);
        const { ocr_raw: _omit, ...rest } = d;
        return { ...rest, ocr_lines, segunda_lectura, files: await this.storage.signFiles(files) };
      }));
      // RE.12 — copia(s) CEDIS ('00') que son espejo de esta canónica: se muestran en su vista
      // (misma recepción, otra póliza) para que no se pida evidencia por separado.
      // RE.14.3 — sale de la tabla de pares y no de la vista, por dos razones: la vista sólo
      // expone `dup_of_*` de los pares VIGENTES (una propuesta sin dictaminar no aparecería, y es
      // justo la que hay que poder confirmar acá), y los importes/fechas ya están denormalizados
      // → no hay que volver a barrer la vista viva sobre `kepler_ods`.
      const pares = (await this.hayPares(trx))
        ? await trx('analytics.erp_goods_receipt_dedup')
            .where({ tenant_id: tenantId, dup_of_sucursal: sucursal, dup_of_folio: folio })
            .whereNot('status', 'rechazado')
            .select('cedis_folio', 'cedis_date', 'match_rule', 'status', 'decided_by', 'decided_at',
              trx.raw('cedis_monto::numeric AS cedis_monto'),
              trx.raw('delta_monto::numeric AS delta_monto'),
              trx.raw('match_score::numeric AS match_score'), 'delta_dias')
        : [];
      const cedis_twins = pares.map((p: any) => ({
        sucursal: '00', folio: p.cedis_folio, receipt_date: p.cedis_date,
        oc_folio: null, vale_folio: null,
        monto: p.cedis_monto == null ? null : Number(p.cedis_monto),
        delta_monto: p.delta_monto == null ? null : Number(p.delta_monto),
        delta_dias: p.delta_dias == null ? null : Number(p.delta_dias),
        match_rule: p.match_rule, match_score: p.match_score == null ? null : Number(p.match_score),
        status: p.status, decided_by: p.decided_by, decided_at: p.decided_at,
      }));
      // RE.13.2 — la cadena de decisiones. El expediente que justifica un pago necesita el
      // recorrido (quién subió, quién devolvió y por qué, quién validó), no el último estado.
      const history = (await this.existeTabla(trx, 'finance', 'goods_receipt_proof_history'))
        ? await trx('finance.goods_receipt_proof_history')
            .where({ tenant_id: tenantId, sucursal, folio })
            .orderBy('changed_at', 'asc')
            .select('status_from', 'status_to', 'motivo_codigo', 'motivo', 'changed_by', 'changed_at')
        : [];
      // `[RE.85]` La misma factura citada por otras entradas del proveedor: la cadena, con el motivo de cada movimiento.
      const misma_factura = await this.mismaFactura(trx, tenantId, entrada);
      // `[RE.86]` Si esta entrada está ligada (con motivo) a una factura compartida: cuál, por qué y quién.
      const factura_compartida: FacturaCompartidaLiga | null = (await hayLigaCompartida(trx))
        ? ((await trx('fiscal.cfdi_assignments as a')
            .join('fiscal.cfdis as f', function () { this.on('f.id', '=', 'a.cfdi_id').andOn('f.tenant_id', '=', 'a.tenant_id'); })
            .where({ 'a.tenant_id': tenantId, 'a.sucursal': sucursal, 'a.doc_folio': folio, 'a.status': 'confirmed' })
            .whereNotNull('a.shared_reason')
            .first('f.uuid as cfdi_uuid', 'f.serie', 'f.folio', 'a.shared_reason as motivo', 'a.created_by_username as por',
              trx.raw(`to_char(a.created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS fecha`))) as FacturaCompartidaLiga | undefined) ?? null
        : null;
      return {
        entrada: { ...entrada, monto: Number(entrada.monto), origen: sucursal === '00' ? 'oficinas' : 'sucursal' },
        lineas, deposits: depSigned, cedis_twins, history, redirigido_de, misma_factura, factura_compartida,
      };
    });
  }

  /**
   * `[RE.85]` Si la referencia de la entrada nombra una factura (`0-F-319`) y otra entrada del mismo proveedor
   * en la misma sucursal la cita también: las entradas, las devoluciones y notas que Kepler les aplicó (la vista
   * de ajustes, el mismo primitivo de RE.64), lo descontado por devolución renglón por renglón (para reconocer
   * lo que vuelve a entrar) y el CFDI ligado a alguna. Medido en prod (CEDIS 0010302): ~300 ms las tres
   * lecturas; sólo corre en las entradas que citan una factura compartida (22 en 90 días).
   */
  private async mismaFactura(
    trx: Knex.Transaction, tenantId: string,
    e: { sucursal: string; folio: string; proveedor_code: string | null; referencia: string | null },
  ): Promise<MismaFactura | null> {
    if (!e.proveedor_code || !e.referencia || !citaFactura(e.referencia)) return null;
    const entradas = (await trx('analytics.erp_goods_receipts')
      .where({ tenant_id: tenantId, sucursal: e.sucursal, proveedor_code: e.proveedor_code, referencia: e.referencia })
      .whereNull('dup_of_folio')
      .orderBy([{ column: 'receipt_date' }, { column: 'folio' }])
      .select('folio', 'concepto', trx.raw(`to_char(receipt_date, 'YYYY-MM-DD') AS fecha`), trx.raw('monto::float8 AS monto'))) as
      Array<{ folio: string; concepto: string | null; fecha: string | null; monto: number }>;
    if (entradas.length < 2) return null;
    const folios = entradas.map((x) => x.folio);
    // Las devoluciones (X-D-40) y notas (X-D-55) aplicadas a esas entradas: por `kdxf` o porque la nombran (c39).
    const ajustes = (await trx.raw(
      `SELECT v.kepler_c4 AS tipo, v.folio, to_char(v.adjustment_date, 'YYYY-MM-DD') AS fecha, v.monto::float8 AS monto,
              v.motivo, v.entrada_folio,
              (SELECT btrim(x.c9) FROM kepler_ods.kdxf x
                WHERE x.sucursal = v.sucursal AND x.c1 = v.kepler_c1 AND x.c2 = v.kepler_c10 AND x.c4 = v.kepler_c4
                  AND x.c5 = v.kepler_c5 AND x.c6 = v.kepler_c6 AND x.c7 = '20' LIMIT 1) AS aplicada_a
         FROM analytics.v_purchase_adjustments v
        WHERE v.sucursal = ? AND v.proveedor_code = ? AND v.grupo <> 'traslado'
          AND (v.entrada_folio = ANY(?) OR EXISTS (
                SELECT 1 FROM kepler_ods.kdxf x
                 WHERE x.sucursal = v.sucursal AND x.c1 = v.kepler_c1 AND x.c2 = v.kepler_c10 AND x.c4 = v.kepler_c4
                   AND x.c5 = v.kepler_c5 AND x.c6 = v.kepler_c6 AND x.c7 = '20' AND btrim(x.c9) = ANY(?)))`,
      [e.sucursal, e.proveedor_code, folios, folios])).rows as
      Array<{ tipo: '40' | '55'; folio: string; fecha: string | null; monto: number; motivo: string | null; entrada_folio: string | null; aplicada_a: string | null }>;
    const devs = ajustes.filter((a) => a.tipo === '40').map((a) => a.folio);
    const renglonesDev = devs.length
      ? ((await trx.raw(
          `SELECT btrim(d.c6) AS folio, btrim(d.c8) AS sku, btrim(d.c10) AS nombre, d.c9::float8 AS cantidad, btrim(d.c11) AS unidad
             FROM kepler_ods.kdm2 d
            WHERE d.sucursal = ? AND d.c1 = ? AND d.c2 = 'X' AND d.c3 = 'D' AND btrim(d.c4::text) = '40' AND btrim(d.c6) = ANY(?)`,
          [e.sucursal, e.sucursal, devs])).rows as Array<{ folio: string; sku: string | null; nombre: string | null; cantidad: number; unidad: string | null }>)
      : [];
    // Los renglones de TODAS las entradas de la cadena: el motivo deducido acompaña a cada una, se vea desde donde se vea.
    const renglonesEntradas = (await trx('analytics.erp_goods_receipt_lines')
      .where({ tenant_id: tenantId, sucursal: e.sucursal }).whereIn('folio', folios)
      .select('folio', 'sku', 'nombre', 'unidad', trx.raw('cantidad::float8 AS cantidad'))) as
      Array<{ folio: string; sku: string | null; nombre: string | null; unidad: string | null; cantidad: number }>;
    const renglones: Record<string, Array<{ sku: string | null; nombre: string | null; cantidad: number; unidad: string | null }>> = {};
    for (const r of renglonesEntradas) (renglones[r.folio] ??= []).push({ sku: r.sku, nombre: r.nombre, cantidad: Number(r.cantidad), unidad: r.unidad });
    // El CFDI: el que el expediente liga a alguna de las entradas (la primera con liga), no uno buscado por folio.
    const lote = await this.expediente.calcularLote(trx, tenantId, folios.map((folio) => ({ sucursal: e.sucursal, folio })));
    const conCfdi = folios.map((f) => lote.get(`${e.sucursal}/${f}`)?.cfdi).find((c) => !!c) ?? null;
    return armarMismaFactura({
      referencia: e.referencia, folioEsta: e.folio, entradas,
      ajustes: ajustes.map((a) => ({
        tipo: a.tipo, folio: a.folio, fecha: a.fecha, monto: Number(a.monto), motivo: a.motivo,
        entrada_folio: a.aplicada_a ?? a.entrada_folio,
        renglones: renglonesDev.filter((r) => r.folio === a.folio).map((r) => ({ sku: r.sku, nombre: r.nombre, cantidad: Number(r.cantidad), unidad: r.unidad })),
      })),
      renglones,
      cfdi: conCfdi ? { uuid: conCfdi.uuid, serie: conCfdi.serie, folio: conCfdi.folio, total: Number(conCfdi.total) } : null,
    });
  }

  /**
   * `[RE.14.3]` — **Los pares sucursal ↔ oficinas**: la lista de la misma recepción capturada dos
   * veces, con el importe de cada lado y la regla con la que se apareó.
   *
   * Es a la vez una vista de consulta ("¿cuál es el de oficinas de esta orden?") y una bandeja de
   * trabajo: los `'propuesto'` son los que el detector NO se animó a dar por espejo —importe y
   * fecha casan pero el proveedor no coincide entre catálogos, o la copia de oficinas trae
   * productos propios— y mientras nadie dictamine, **esa recepción se sigue contando dos veces**.
   *
   * Se sirve de la tabla de pares y no de la vista: los importes, fechas y proveedores de los dos
   * lados están denormalizados ahí, así que la bandeja no vuelve a barrer `kepler_ods`.
   *
   * Alcance: se filtra por la **canónica** (la de sucursal), que es la dueña del documento.
   */
  async twins(q: { estado?: 'propuesto' | 'vigente' | 'todos'; warehouse_codes?: string[] | null; search?: string; limit?: number } = {}) {
    const tenantId = this.tenantCtx.requireTenantId();
    const { visibles, filtrado: alcance } = await this.alcanceSucursales(q.warehouse_codes);
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));
    return this.tk.run(async (trx) => {
      if (!(await this.hayPares(trx))) return { rows: [], kpis: { propuestos: 0, vigentes: 0, monto_propuesto: 0 }, total: 0 };
      const base = () => {
        const b = trx('analytics.erp_goods_receipt_dedup as p')
          .where('p.tenant_id', tenantId)
          .whereNotNull('p.dup_of_folio');
        if (alcance) { if (alcance.length) b.whereIn('p.dup_of_sucursal', alcance); else b.whereRaw('false'); }
        if (q.estado === 'propuesto') b.where('p.status', 'propuesto');
        else if (q.estado === 'vigente') b.whereIn('p.status', PAR_VIGENTE);
        else b.whereNot('p.status', 'rechazado');
        applySmartSearch(b, q.search, {
          columns: ['p.cedis_folio', 'p.dup_of_folio', 'p.suc_prov', 'p.cedis_prov'],
          numeric: ['p.cedis_monto'],
        });
        return b;
      };
      const rows = (await base()
        .select('p.cedis_folio', 'p.dup_of_sucursal as sucursal', 'p.dup_of_folio as folio',
          'p.suc_date', 'p.cedis_date', 'p.suc_prov', 'p.cedis_prov', 'p.match_rule', 'p.status',
          'p.decided_by', 'p.decided_at', 'p.delta_dias',
          trx.raw('p.suc_monto::numeric AS suc_monto'), trx.raw('p.cedis_monto::numeric AS cedis_monto'),
          trx.raw('p.delta_monto::numeric AS delta_monto'), trx.raw('p.match_score::numeric AS match_score'))
        // Lo dudoso primero, y dentro de eso el dinero más grande: es el orden en que conviene
        // gastar la atención de la persona que dictamina.
        .orderByRaw(`(p.status = 'propuesto') DESC`)
        .orderByRaw('ABS(p.cedis_monto) DESC NULLS LAST')
        .limit(limit))
        .map((r: any) => ({
          ...r,
          suc_monto: r.suc_monto == null ? null : Number(r.suc_monto),
          cedis_monto: r.cedis_monto == null ? null : Number(r.cedis_monto),
          delta_monto: r.delta_monto == null ? null : Number(r.delta_monto),
          match_score: r.match_score == null ? null : Number(r.match_score),
          delta_dias: r.delta_dias == null ? null : Number(r.delta_dias),
        }));
      const [k] = await base().select(
        trx.raw(`COUNT(*) FILTER (WHERE p.status = 'propuesto')::int AS propuestos`),
        trx.raw(`COUNT(*) FILTER (WHERE p.status IN ('auto','confirmado'))::int AS vigentes`),
        trx.raw(`COALESCE(SUM(p.cedis_monto::numeric) FILTER (WHERE p.status = 'propuesto'), 0)::numeric AS monto_propuesto`),
        trx.raw('COUNT(*)::int AS total'),
      );
      // RE.17.3 — cuántos renglones tiene cada lado. Es **el** dato de la decisión y no estaba:
      // la copia de sucursal trae los productos (12–20 renglones) y la de oficinas casi siempre
      // uno solo de concepto. Va en UNA consulta agregada sobre los folios de la página, no un
      // conteo por fila (serían 400 viajes contra el ODS).
      const conteos = await this.renglonesPorFolio(trx, tenantId, [
        ...rows.map((r: any) => [String(r.sucursal), String(r.folio)] as [string, string]),
        ...rows.map((r: any) => ['00', String(r.cedis_folio)] as [string, string]),
      ]);
      for (const r of rows as any[]) {
        r.suc_lineas = conteos.get(`${r.sucursal}|${r.folio}`) ?? null;
        r.cedis_lineas = conteos.get(`00|${r.cedis_folio}`) ?? null;
      }
      return {
        rows,
        kpis: {
          propuestos: Number(k.propuestos), vigentes: Number(k.vigentes),
          // Lo que hoy está contado dos veces por falta de dictamen. Es el costo de no decidir.
          monto_propuesto: Number(k.monto_propuesto),
        },
        total: Number(k.total),
        alcance: { sucursales: visibles, total_visibles: visibles ? visibles.length : null },
      };
    });
  }

  /**
   * `[RE.17.3]` — Cuenta renglones de varios documentos de una sola pasada. Row-constructor
   * `(sucursal, folio) IN ((?,?),…)`: una consulta agrupada en vez de un `count` por fila.
   */
  private async renglonesPorFolio(trx: any, tenantId: string, claves: [string, string][]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const únicas = [...new Map(claves.filter(([s, f]) => s && f).map((k) => [`${k[0]}|${k[1]}`, k])).values()];
    if (!únicas.length) return out;
    const tuplas = únicas.map(() => '(?,?)').join(',');
    const r = await trx.raw(
      `SELECT sucursal, folio, COUNT(*)::int AS n
         FROM analytics.erp_goods_receipt_lines
        WHERE tenant_id = ? AND (sucursal, folio) IN (${tuplas})
        GROUP BY sucursal, folio`,
      [tenantId, ...únicas.flat()],
    );
    for (const x of r.rows || []) out.set(`${x.sucursal}|${x.folio}`, Number(x.n));
    return out;
  }

  /**
   * `[RE.17.3]` — **Los renglones de los dos lados de un par**, para dictaminarlo mirando la
   * evidencia y no un score. La pantalla pedía decidir si dos capturas son la misma compra
   * mostrando folio, importe, fecha y proveedor — y lo que lo resuelve está un nivel más abajo:
   * la copia de sucursal lista los productos y la de oficinas suele traer un único renglón de
   * concepto (`VENTAS AL 0 %`) con el total. Se pide al expandir la fila, no con la lista.
   */
  async twinLines(cedisFolio: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const folio = (cedisFolio || '').trim();
    if (!folio) throw new BadRequestException('folio requerido');
    return this.tk.run(async (trx) => {
      if (!(await this.hayPares(trx))) throw new BadRequestException('el apareo no está disponible en este entorno');
      const par = await trx('analytics.erp_goods_receipt_dedup')
        .where({ tenant_id: tenantId, cedis_folio: folio })
        .first('cedis_folio', 'dup_of_sucursal', 'dup_of_folio');
      if (!par?.dup_of_folio) throw new BadRequestException(`no hay par para el folio ${folio}`);
      // El alcance se comprueba sobre la canónica, igual que en la lista: la dueña del documento
      // es la sucursal, no oficinas.
      const alcance = await this.sucursalesVisibles(null);
      if (alcance && !alcance.includes(String(par.dup_of_sucursal))) {
        throw new ForbiddenException('esa recepción no está en tu alcance de sucursal');
      }
      const lineas = async (sucursal: string, f: string) =>
        trx('analytics.erp_goods_receipt_lines')
          .where({ tenant_id: tenantId, sucursal, folio: f })
          .orderBy('linea')
          .limit(200)
          .select('linea', 'sku', 'nombre', 'unidad',
            trx.raw('cantidad::numeric AS cantidad'),
            trx.raw('costo_unitario::numeric AS costo_unitario'),
            trx.raw('importe::numeric AS importe'));
      const num = (rs: any[]) => rs.map((l) => ({
        ...l, cantidad: Number(l.cantidad), costo_unitario: Number(l.costo_unitario), importe: Number(l.importe),
      }));
      const [suc, ofi] = await Promise.all([
        lineas(String(par.dup_of_sucursal), String(par.dup_of_folio)),
        lineas('00', folio),
      ]);
      return {
        sucursal: { sucursal: String(par.dup_of_sucursal), folio: String(par.dup_of_folio), lineas: num(suc) },
        oficinas: { sucursal: '00', folio, lineas: num(ofi) },
      };
    });
  }

  /**
   * `[RE.14.3]` — Dictamina un par: **sí es la misma recepción** (`confirmar`) o **no lo es**
   * (`rechazar`). Confirmar oculta la copia de oficinas del conteo; rechazar la devuelve a la
   * lista como compra propia y **la saca de la rueda del detector**, que no la vuelve a proponer.
   *
   * Es una decisión sobre dinero (mueve lo que se cuenta), así que va con `_VALIDAR` y queda
   * firmada. El alcance de ESCRITURA se exige sobre la canónica: la orden es de esa sucursal.
   */
  async decideTwin(cedisFolio: string, decision: 'confirmar' | 'rechazar', actor?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const folio = (cedisFolio || '').trim();
    if (!folio) throw new BadRequestException('folio de oficinas requerido');
    if (decision !== 'confirmar' && decision !== 'rechazar') throw new BadRequestException('decisión inválida');
    const par = await this.tk.run(async (trx) => (await this.hayPares(trx))
      ? trx('analytics.erp_goods_receipt_dedup')
          .where({ tenant_id: tenantId, cedis_folio: folio })
          .first('dup_of_sucursal', 'dup_of_folio', 'status')
      : null);
    if (!par) throw new BadRequestException(`no hay par registrado para la orden de oficinas 00/${folio}`);
    await this.scope.assertCanWrite('warehouse', par.dup_of_sucursal);
    return this.tk.run(async (trx) => {
      const [row] = await trx('analytics.erp_goods_receipt_dedup')
        .where({ tenant_id: tenantId, cedis_folio: folio })
        .update({
          status: decision === 'confirmar' ? 'confirmado' : 'rechazado',
          decided_by: actor || null,
          decided_at: trx.fn.now(),
        })
        .returning(['cedis_folio', 'dup_of_sucursal', 'dup_of_folio', 'status']);
      this.logger.log(`par 00/${folio} ↔ ${par.dup_of_sucursal}/${par.dup_of_folio}: ${row.status} por ${actor || '?'}`);
      return row;
    });
  }

  /**
   * `[RE.13.3]` — Adjunta VARIOS expedientes de una pasada (captura por lote de CEDIS).
   *
   * CEDIS son ~30 entradas/día hábil (74% del volumen de la red) y las facturas llegan ya
   * digitales. Con el flujo de a una —dos pasos, diálogo modal, buscar el folio a mano— son
   * unas 8 interacciones por entrada: **240 al día**. Acá el humano suelta el bonche, el
   * servidor lo enlaza por folio y él sólo confirma.
   *
   * **Cada item en su propia transacción**, a propósito: si el archivo 12 trae un duplicado o
   * un folio que no existe, los 11 anteriores tienen que quedar guardados. Devuelve el
   * resultado por item — el capturista tiene que ver qué se quedó afuera y por qué.
   *
   * Reusa `attach()` tal cual (dedup por hash, alcance de escritura, cuadre con la tolerancia
   * del tenant): el lote no es un camino paralelo con reglas propias, es el mismo camino N veces.
   */
  async attachBulk(items: AttachReceiptDto[], actor?: string) {
    this.tenantCtx.requireTenantId();
    const lista = Array.isArray(items) ? items.filter((i) => i && i.sucursal && i.folio) : [];
    if (!lista.length) throw new BadRequestException('no llegó ningún expediente');
    const cfg = await this.tk.run(async (trx) => this.settings(trx));
    if (lista.length > cfg.bulk_max_files) {
      throw new BadRequestException(`el lote no puede pasar de ${cfg.bulk_max_files} archivos (llegaron ${lista.length})`);
    }
    const detalle: { sucursal: string; folio: string; ok: boolean; monto_match?: boolean; motivo?: string }[] = [];
    for (const item of lista) {
      const ref = { sucursal: String(item.sucursal), folio: String(item.folio) };
      try {
        const r = await this.attach(item, actor);
        detalle.push({ ...ref, ok: true, monto_match: !!r.monto_match });
      } catch (e: any) {
        detalle.push({ ...ref, ok: false, motivo: e?.message || 'no se pudo adjuntar' });
      }
    }
    const guardadas = detalle.filter((d) => d.ok);
    return {
      guardadas: guardadas.length,
      omitidas: detalle.length - guardadas.length,
      cuadran: guardadas.filter((d) => d.monto_match).length,
      detalle,
    };
  }

  /**
   * RE.11.2 — Conciliación POR LÍNEA: empata cada renglón de la remisión del proveedor
   * (OCR) contra las líneas de la orden de entrada de Kepler (`erp_goods_receipt_lines`,
   * que ya traen el SKU interno + nombre + cantidad). Resuelve el SKU en cascada:
   *
   *   1. ALIAS aprendido  — su código (`[PQ.148]`) o su descripción ya confirmados para este proveedor.
   *   2. CÓDIGO DE BARRAS  — EAN impreso en el renglón → catalog.product_barcodes → SKU.
   *   3. HISTORIA          — `[PQ.148]` su código cayó siempre en ese SKU en facturas ya aplicadas.
   *   4. DESCRIPCIÓN       — similitud de tokens contra el `nombre` de las líneas Kepler.
   *
   * Asignación greedy (cada línea Kepler se consume una sola vez), priorizando alias/barcode
   * (certeros) y luego descripción por score. La cantidad se normaliza a PIEZAS con el
   * box_factor canónico (`analytics.v_product_box_factor`) para que caja↔pieza cuadre.
   * NO escribe nada; devuelve el resultado para el panel + los sobrantes (huérfanos).
   */
  async reconcileLines(sucursal: string, folio: string, ocrLines: RemisionLine[]) {
    const tenantId = this.tenantCtx.requireTenantId();
    const suc = (sucursal || '').trim();
    const fol = (folio || '').trim();
    if (!suc || !fol) throw new BadRequestException('sucursal y folio requeridos');
    const leidas = Array.isArray(ocrLines) ? ocrLines.filter((l) => l && l.descripcion) : [];

    return this.tk.run(async (trx) => {
      const entrada = await trx('analytics.erp_goods_receipts')
        .where({ tenant_id: tenantId, sucursal: suc, folio: fol })
        .first('proveedor_rfc', 'proveedor_nombre');
      if (!entrada) throw new BadRequestException(`entrada ${suc}/${fol} no existe en el espejo de Kepler`);

      // `[RE.55]` La fuente de los renglones: los conceptos del CFDI ligado (el mismo que muestra el
      // expediente) y, sin CFDI, el OCR sólo si su lectura pasa las pruebas de `lecturaConfiable`.
      const fuente = await this.fuenteRenglones(trx, tenantId, suc, fol, leidas);
      const remLines = fuente.usar;

      // `[PQ.150]` El código es de quien FACTURA: alias e historia se buscan con el RFC de la factura ligada
      // primero y el del acreedor en Kepler después (falta en 42 % de las entradas, o es otro), y se aprende
      // bajo el de la factura. Sin factura ligada, como antes: el de Kepler.
      const quien = rfcsDelProveedor(entrada.proveedor_rfc, fuente.rfcFactura);
      const rfc = quien.aprender ?? '';

      // [RE.100] Conserva la vista de recepciones y lee la presentación del mismo renglón XA2001.
      const numeroCapturado = (valor: string | number | null): number | null => {
        if (valor == null || String(valor).trim() === '') return null;
        const numero = Number(valor);
        return Number.isFinite(numero) ? numero : null;
      };
      const kepRaw = await trx('analytics.erp_goods_receipt_lines as r')
        .leftJoin('kepler_ods.kdm2 as d', function () {
          this.on('d.sucursal', '=', 'r.sucursal')
            .andOn(trx.raw("btrim(d.c1::text) = r.sucursal AND d.c2 = 'X' AND d.c3 = 'A' AND btrim(d.c4::text) = '20'"))
            .andOn(trx.raw('d.c6 = r.folio AND btrim(d.c7::text) = r.linea'));
        })
        .where({ 'r.tenant_id': tenantId, 'r.sucursal': suc, 'r.folio': fol })
        .orderByRaw(`NULLIF(regexp_replace(r.linea, '[^0-9]', '', 'g'), '')::int NULLS LAST, r.linea`)
        .select('r.linea', 'r.sku', 'r.nombre', 'r.unidad', 'r.cantidad', 'r.costo_unitario', 'r.importe',
          'd.c56 as cantidad_capturada', 'd.c58 as factor_capturado', trx.raw("NULLIF(btrim(d.c55::text), '') AS unidad_capturada"));
      const kepler: RenglonKepler[] = kepRaw.map((l: {
        linea: string; sku: string | null; nombre: string | null; unidad: string | null;
        cantidad: string | number; costo_unitario: string | number; importe: string | number;
        unidad_capturada: string | null; cantidad_capturada: string | number | null; factor_capturado: string | number | null;
      }) => ({
        presentacion: l.unidad_capturada ? {
          unidad: l.unidad_capturada,
          cantidad: numeroCapturado(l.cantidad_capturada),
          factor: numeroCapturado(l.factor_capturado),
        } : null,
        linea: l.linea, sku: l.sku, nombre: l.nombre, unidad: l.unidad,
        cantidad: Number(l.cantidad), costo_unitario: Number(l.costo_unitario), importe: Number(l.importe),
      }));

      // box_factor canónico por SKU de las líneas (para normalizar cantidad a piezas).
      const skus = kepler.map((k) => k.sku).filter((s): s is string => !!s);
      const bfMap = new Map<string, number>();
      if (skus.length) {
        const bf = await trx.raw(
          `SELECT p.sku, vbf.box_factor::numeric AS box_factor
             FROM catalog.products p
             JOIN analytics.v_product_box_factor vbf
               ON vbf.tenant_id = p.tenant_id AND vbf.product_id = p.id
            WHERE p.tenant_id = ? AND p.sku = ANY(?) AND vbf.box_factor > 0`, [tenantId, skus]);
        // `[RE.72]` Sólo el factor MEDIDO: sin él el motor no supone 1 (una caja no es una pieza).
        for (const r of bf.rows || []) if (Number(r.box_factor) > 0) bfMap.set(String(r.sku), Number(r.box_factor));
      }

      // Lo aprendido de este proveedor: alias (`[RE.53]`, `[PQ.148]`) e historia (`[PQ.148]`), con los RFC de `quien`.
      const { aliasMap, aliasPorCodigo, historiaPorCodigo } = await this.equivalenciasDe(trx, tenantId, quien);

      // Barcodes → sku (solo los que aparecen en la remisión).
      const barcodes = remLines.map((l) => (l.codigo_barras || '').trim()).filter((b) => b.length >= 8);
      const bcMap = new Map<string, string>();
      if (barcodes.length) {
        const bc = await trx('catalog.product_barcodes')
          .where({ tenant_id: tenantId }).whereNull('deleted_at').whereIn('barcode', barcodes)
          .select('barcode', 'sku');
        for (const r of bc) if (!bcMap.has(r.barcode)) bcMap.set(r.barcode, r.sku);
      }

      // `[RE.53]` Emparejar es del motor puro: global (nombre + cantidad + importe) y con la base
      // de IVA del documento. Aquí sólo se cargan los datos.
      const c = conciliarRenglones({ remision: remLines, kepler, aliases: aliasMap, aliasesPorCodigo: aliasPorCodigo, historiaPorCodigo, barcodes: bcMap, boxFactor: bfMap });
      const results = c.lines;
      const totals = {
        lineas_remision: results.length,
        lineas_kepler: kepler.length,
        cuadran: results.filter((r) => r.status === 'cuadra').length,
        difieren: results.filter((r) => r.status === 'difiere_cantidad' || r.status === 'difiere_precio').length,
        sin_match: results.filter((r) => r.status === 'sin_match').length,
        // `[RE.56]` renglones que juntos forman UN renglón de Kepler
        agrupados: results.filter((r) => r.status === 'agrupado').length,
        revisar: results.filter((r) => r.status === 'revisar').length,
        kepler_orphans: c.kepler_orphans.length,
        // `[RE.60]` leído como renglón, sin cantidad ni importe: no se concilia y se declara
        no_producto: c.no_producto.length,
      };

      return {
        sucursal: suc, folio: fol, proveedor_rfc: rfc || null, proveedor_nombre: entrada.proveedor_nombre || null,
        // `[PQ.150]` De dónde salió el RFC con que se buscó y se aprende: se dice, no se supone.
        proveedor_rfc_fuente: quien.fuente,
        lines: results, kepler_orphans: c.kepler_orphans, base_precio: c.base_precio, no_producto: c.no_producto, totals,
        lectura: fuente.lectura,
      };
    });
  }

  /**
   * `[PQ.150]` Lo aprendido de un proveedor, buscado con TODOS sus RFC (`quien.buscar`): el de la factura y el
   * del acreedor en Kepler. Si los dos traen el mismo código o la misma descripción, gana el que va primero
   * (el de la factura: es quien escribe el código).
   *  · Alias confirmados (`commercial.supplier_item_aliases`): por descripción (`[RE.53]`) y por código (`[PQ.148]`).
   *  · Historia (`commercial.v_supplier_item_code_history`, sólo los códigos que cayeron siempre en el mismo
   *    SKU). Va en su propio savepoint: si la vista no se puede leer, la conciliación sigue sin ella —esos
   *    renglones caen a la descripción, como antes— y queda en el log; no se inventa nada.
   */
  private async equivalenciasDe(trx: Knex.Transaction, tenantId: string, quien: RfcsDelProveedor) {
    type Equivalencia = { sku: string; nombre_interno: string | null; box_factor: number | null };
    const aliasMap = new Map<string, Equivalencia>();
    const aliasPorCodigo = new Map<string, Equivalencia>();
    const historiaPorCodigo = new Map<string, Equivalencia>();
    if (!quien.buscar.length) return { aliasMap, aliasPorCodigo, historiaPorCodigo };

    const al = await trx('commercial.supplier_item_aliases')
      .where({ tenant_id: tenantId }).whereIn('proveedor_rfc', quien.buscar).whereNull('deleted_at')
      .select('proveedor_rfc', 'descripcion_norm', 'codigo_proveedor', 'sku', 'nombre_interno', trx.raw('box_factor::numeric AS box_factor'));
    for (const a of porPrecedencia(al, quien.buscar)) {
      const v = { sku: a.sku, nombre_interno: a.nombre_interno, box_factor: a.box_factor != null ? Number(a.box_factor) : null };
      aliasMap.set(a.descripcion_norm, v);
      if (a.codigo_proveedor) aliasPorCodigo.set(a.codigo_proveedor, v);
    }

    try {
      const hs = await trx.transaction((sp) => sp('commercial.v_supplier_item_code_history')
        .where({ tenant_id: tenantId, estable: true }).whereIn('proveedor_rfc', quien.buscar)
        .select('proveedor_rfc', 'codigo_proveedor', 'sku', 'nombre_kepler'));
      for (const h of porPrecedencia(hs, quien.buscar)) historiaPorCodigo.set(h.codigo_proveedor, { sku: h.sku, nombre_interno: h.nombre_kepler, box_factor: null });
    } catch (err) {
      this.logger.warn(`[PQ.148] la historia de códigos de ${quien.buscar.join('/')} no se pudo leer; se concilia sin ella: ${(err as Error).message}`);
    }
    return { aliasMap, aliasPorCodigo, historiaPorCodigo };
  }

  /**
   * `[RE.55]` Qué renglones del proveedor se concilian. El CFDI gana si la entrada tiene uno ligado
   * con XML; si no, el OCR, salvo que su lectura no sea confiable (entonces no se concilia nada y se
   * dice por qué: pintar «sin match» sobre renglones inventados es afirmar lo que no es).
   */
  private async fuenteRenglones(trx: Knex.Transaction, tenantId: string, suc: string, fol: string, leidas: RemisionLine[]) {
    const x = (await this.expediente.calcularLote(trx, tenantId, [{ sucursal: suc, folio: fol }])).get(`${suc}/${fol}`);
    // `[PQ.150]` El RFC de quien factura, aunque el XML no esté: con él se buscan las equivalencias.
    let rfcFactura: string | null = null;
    if (x?.cfdi) {
      const row = await trx('fiscal.cfdis').where({ tenant_id: tenantId, id: x.cfdi.id }).first('xml', 'emisor_rfc');
      rfcFactura = row?.emisor_rfc ?? null;
      const conceptos = conceptosDelCfdi(row?.xml);
      if (conceptos.length) {
        return {
          rfcFactura,
          usar: conceptos,
          // `[RE.59]` Si la liga es sólo SUGERENCIA (nombre + importe, RFC + importe…), la conciliación lo dice:
          // sirve para confirmarla, no la da por buena.
          lectura: { fuente: 'cfdi' as FuenteRenglones, confiable: true, motivos: [] as string[], uuid: x.cfdi.uuid, renglones_leidos: conceptos.length, liga_sugerida: !x.liga?.exacta },
        };
      }
    }
    // Subtotal y total del papel que trae los renglones (el último con renglones, como la pantalla).
    const proofs = await trx('finance.goods_receipt_proofs').where({ sucursal: suc, folio: fol })
      .orderBy('created_at', 'desc').select(trx.raw('ocr_raw::text AS ocr_raw'));
    let doc = { subtotal: null as number | null, total: null as number | null };
    for (const p of proofs) {
      try {
        const raw = JSON.parse(p.ocr_raw || '{}');
        if (Array.isArray(raw?.lines) && raw.lines.length) {
          doc = { subtotal: Number(raw.subtotal) || null, total: Number(raw.total) || null };
          break;
        }
      } catch { /* ocr_raw legacy no-JSON */ }
    }
    const l = lecturaConfiable(leidas, doc);
    const sinCfdi = x?.cfdi ? ['el CFDI ligado todavía no tiene su XML'] : [];
    return {
      rfcFactura,
      usar: l.confiable ? leidas : [],
      lectura: { fuente: 'ocr' as FuenteRenglones, confiable: l.confiable, motivos: [...l.motivos, ...sinCfdi], uuid: null as string | null, renglones_leidos: leidas.length, liga_sugerida: false },
    };
  }

  /**
   * RE.11.4 — APRENDER un match: el humano confirmó (o corrigió) que la descripción del
   * proveedor corresponde a un SKU interno. UPSERT en `commercial.supplier_item_aliases`
   * por `(tenant, proveedor_rfc, descripcion_norm)`: +1 veces_confirmado, confianza sube,
   * refresca `last_seen`. La próxima remisión del mismo proveedor resuelve sola.
   */
  async confirmLineMatch(
    // `[RE.92]` Los opcionales aceptan `null`: es lo que manda la pantalla cuando no hay nombre, unidad o código
    // único (`payloadLigar`), y el cuerpo ya los trataba igual (`?? null`, `|| null`).
    dto: { proveedor_rfc?: string; descripcion?: string; sku?: string; nombre_interno?: string | null; unidad_proveedor?: string | null; box_factor?: number | null; codigo_proveedor?: string | null },
    actor?: string,
  ) {
    this.tenantCtx.requireTenantId();
    const rfc = (dto.proveedor_rfc || '').trim().toUpperCase();
    const descRaw = (dto.descripcion || '').trim();
    const sku = (dto.sku || '').trim();
    if (!rfc || !descRaw || !sku) throw new BadRequestException('proveedor_rfc, descripcion y sku requeridos');
    const descNorm = normStr(descRaw);
    if (!descNorm) throw new BadRequestException('descripcion vacía tras normalizar');

    return this.tk.run(async (trx) => {
      const bf = dto.box_factor != null && isFinite(Number(dto.box_factor)) ? Number(dto.box_factor) : null;
      const row = await this.upsertAlias(trx, rfc, {
        descripcion: descRaw, sku, nombre_interno: dto.nombre_interno || null,
        unidad_proveedor: (dto.unidad_proveedor || '').toUpperCase() || null, box_factor: bf,
        codigo_proveedor: dto.codigo_proveedor ?? null,
      });
      this.logger.log(`alias aprendido: [${rfc}] "${descNorm}" → SKU ${sku} (x${row?.veces_confirmado}) por ${actor || '?'}`);
      return { id: row?.id, sku: row?.sku, veces_confirmado: Number(row?.veces_confirmado), confianza: Number(row?.confianza) };
    });
  }

  /**
   * `[RE.53]` UPSERT de una equivalencia en `commercial.supplier_item_aliases`. ⛔ `created_by` y
   * `updated_by` son `uuid`: el camino de RE.11.4 les pasaba el NOMBRE de la persona, así que el
   * INSERT no podía pasar (la tabla tiene 0 filas desde que existe, medido en prod 2026-10-29).
   * Quién validó queda en el historial de la evidencia y en el log; aquí van nulos.
   */
  private async upsertAlias(trx: Knex.Transaction, rfc: string, a: { descripcion: string; sku: string; nombre_interno: string | null; unidad_proveedor: string | null; box_factor: number | null; codigo_proveedor?: string | null }) {
    const descNorm = normStr(a.descripcion);
    if (!descNorm) return null;
    const cod = normCodigo(a.codigo_proveedor);
    // `[PQ.148]` 1) Si el CÓDIGO del proveedor ya tiene equivalencia, ésa es la que se refuerza, aunque
    //    la descripción haya cambiado de una factura a otra (que es justo por qué el código va primero).
    //    Misma regla de refuerzo que la de abajo: en el SET, `veces_confirmado` es el valor ANTERIOR.
    if (cod) {
      const porCodigo = await trx.raw(
        `UPDATE commercial.supplier_item_aliases SET
           sku = ?,
           nombre_interno = COALESCE(?, nombre_interno),
           unidad_proveedor = COALESCE(?, unidad_proveedor),
           box_factor = COALESCE(?, box_factor),
           veces_confirmado = veces_confirmado + 1,
           confianza = LEAST(1.0, 0.6 + 0.1 * (veces_confirmado + 1)),
           last_seen = now(), updated_at = now()
         WHERE tenant_id = public.current_tenant_id() AND proveedor_rfc = ? AND codigo_proveedor = ? AND deleted_at IS NULL
         RETURNING id, sku, veces_confirmado, confianza::numeric AS confianza`,
        [a.sku, a.nombre_interno, a.unidad_proveedor, a.box_factor, rfc, cod],
      );
      if (porCodigo.rows?.length) return porCodigo.rows[0];
    }
    // 2) Por descripción, como `[RE.53]`. El código se anota si la fila no tenía uno; uno distinto que
    //    ya traía NO se pisa (dos presentaciones con el mismo nombre se distinguen por su código).
    const res = await trx.raw(
      `INSERT INTO commercial.supplier_item_aliases
         (tenant_id, proveedor_rfc, descripcion_norm, descripcion_raw, sku, nombre_interno, unidad_proveedor, box_factor, codigo_proveedor, veces_confirmado, confianza, last_seen, created_by, updated_by)
       VALUES (public.current_tenant_id(), ?, ?, ?, ?, ?, ?, ?, ?, 1, 0.7, now(), NULL, NULL)
       ON CONFLICT (tenant_id, proveedor_rfc, descripcion_norm) WHERE deleted_at IS NULL
       DO UPDATE SET
         sku = EXCLUDED.sku,
         nombre_interno = COALESCE(EXCLUDED.nombre_interno, commercial.supplier_item_aliases.nombre_interno),
         unidad_proveedor = COALESCE(EXCLUDED.unidad_proveedor, commercial.supplier_item_aliases.unidad_proveedor),
         box_factor = COALESCE(EXCLUDED.box_factor, commercial.supplier_item_aliases.box_factor),
         codigo_proveedor = COALESCE(commercial.supplier_item_aliases.codigo_proveedor, EXCLUDED.codigo_proveedor),
         veces_confirmado = commercial.supplier_item_aliases.veces_confirmado + 1,
         confianza = LEAST(1.0, 0.6 + 0.1 * (commercial.supplier_item_aliases.veces_confirmado + 1)),
         last_seen = now(), updated_at = now()
       RETURNING id, sku, veces_confirmado, confianza::numeric AS confianza`,
      [rfc, descNorm, a.descripcion, a.sku, a.nombre_interno, a.unidad_proveedor, a.box_factor, cod],
    );
    return res.rows?.[0] ?? null;
  }

  /**
   * `[RE.53]` Al dar por buena una factura, el sistema aprende SOLO las equivalencias de sus
   * renglones que pasan el umbral de `aprendibles` (cantidad e importe cuadran, nombre ≥ 50 % o
   * código de barras, SKU sin repetir). Sin botón: nadie usó «Aprender» y el que había no guardaba.
   * Va DESPUÉS de validar y en su propia transacción: si aprender falla, la validación no se
   * deshace — se registra y sigue.
   */
  private async aprenderAlValidar(proofId: string, actor?: string): Promise<number> {
    try {
      const p = await this.tk.run((trx) => trx('finance.goods_receipt_proofs').where({ id: proofId }).first('sucursal', 'folio', 'ocr_raw'));
      if (!p) return 0;
      const raw = typeof p.ocr_raw === 'string' ? JSON.parse(p.ocr_raw || '{}') : (p.ocr_raw || {});
      const lineas: RemisionLine[] = Array.isArray(raw?.lines) ? raw.lines : [];
      // `[RE.55]` Sin renglones de OCR igual se concilia: la fuente puede ser el CFDI.
      const r = await this.reconcileLines(p.sucursal, p.folio, lineas);
      const rfc = r.proveedor_rfc;
      const a = aprendibles(r);
      if (!rfc || !a.length) return 0;
      await this.tk.run(async (trx) => { for (const x of a) await this.upsertAlias(trx, rfc, x); });
      this.logger.log(`[RE.53] ${a.length} equivalencia(s) aprendida(s) al validar ${p.sucursal}/${p.folio} (validó ${actor || '?'}): ${a.map((x) => `"${x.descripcion}"${x.codigo_proveedor ? ` [${x.codigo_proveedor}]` : ''} → ${x.sku}`).join(', ')}`);
      return a.length;
    } catch (e: unknown) {
      this.logger.warn(`[RE.53] no se aprendió de la evidencia ${proofId}: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }

  /**
   * El revisor valida la evidencia. Auditado + historial.
   *
   * RE.13.2 — **segregación de funciones**: quien subió la evidencia no puede validarla. Dejó
   * de ser un lujo cuando se aceptó que hay revisor POR SUCURSAL además del central: en una
   * sucursal chica el que sube y el que revisa son el mismo puñado de gente, y sin esto el
   * control documental no existe.
   *
   * La comparación es por el nombre con el que se firmó el `attach` (`created_by` es texto,
   * no FK a usuario). Es lo que hay hoy; cuando `identity.people` esté (Fase ID.11) esto
   * debería comparar ids.
   */
  async validate(id: string, actor?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const validada = await this.tk.run(async (trx) => {
      const prev = await trx('finance.goods_receipt_proofs').where({ id })
        .first('id', 'status', 'created_by', 'sucursal', 'folio');
      if (!prev) throw new BadRequestException('evidencia no encontrada');
      // RE.20.6 — el permiso dice qué; el alcance dice sobre qué. Un revisor de tienda no
      // valida el expediente de otra sucursal aunque tenga el id.
      await this.exigirAlcance(prev.sucursal);
      if (prev.status === 'validado') throw new BadRequestException('esta evidencia ya está validada');
      if (this.mismaPersona(prev.created_by, actor)) {
        throw new ForbiddenException('No puedes validar la evidencia que tú mismo subiste — que la revise otra persona.');
      }
      // `[PGP.227]` Dar por buena la compra con una factura fuera de la norma fiscal es usarla: se frena antes de escribir.
      const freno = (await this.frenosNormaDeEntradas(trx, tenantId, [{ id, sucursal: prev.sucursal, folio: prev.folio }])).get(id);
      if (freno) throw new BadRequestException(freno);
      const [row] = await trx('finance.goods_receipt_proofs').where({ id }).whereIn('status', ['recibido', 'rechazado'])
        .update({ status: 'validado', validated_by: actor || null, validated_at: trx.fn.now(), motivo_rechazo: null, updated_at: trx.fn.now() })
        .returning(['id', 'status']);
      // Otra sesión decidió entre el SELECT y el UPDATE (revisor central + local mirando la
      // misma fila). No es un 500: es "alguien te ganó", y la UI avanza a la siguiente.
      if (!row) throw new BadRequestException('otra persona ya decidió sobre esta evidencia');
      await this.registrarHistorial(trx, {
        proof_id: id, sucursal: prev.sucursal, folio: prev.folio,
        status_from: prev.status, status_to: 'validado', actor,
      });
      return row;
    });
    // `[RE.53]` Dada por buena: aprende las equivalencias que pasan el umbral (no frena si falla).
    await this.aprenderAlValidar(id, actor);
    return validada;
  }

  /**
   * `[PGP.227]` **La norma fiscal de la factura de cada entrada** (anexo NF): por id de evidencia, el texto del freno
   * o `null` si se puede dar por buena. La factura es la que liga el expediente (la misma que ve el panel); la regla,
   * `frenoDelRegistro` de `libs/contracts` con las decisiones de Administración o Contabilidad, por el lector
   * compartido. Detiene la cancelada, la S01 y el régimen distinto del 612 sin decisión, y la decidida «no se usa».
   *
   * Sin CFDI ligado (una remisión, o la factura que todavía no llega) no hay factura que juzgar y no se detiene: la
   * misma regla que el Calendario (D-NF6). Un CFDI ligado cuya norma no se pudo leer NO pasa: se dice.
   *
   * De una sola vez para todo el lote (un `calcularLote` y una lectura de la norma), no por evidencia.
   */
  private async frenosNormaDeEntradas(
    trx: Knex.Transaction, tenantId: string, entradas: { id: string; sucursal: string; folio: string }[],
  ): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (!entradas.length) return out;
    const exps = await this.expediente.calcularLote(trx, tenantId, entradas.map((e) => ({ sucursal: e.sucursal, folio: e.folio })));
    const uuidDe = new Map(entradas.map((e) => [e.id, exps.get(`${e.sucursal}/${e.folio}`)?.cfdi?.uuid ?? null]));
    const frenos = await leerFrenosDelRegistro(trx, tenantId, [...uuidDe.values()], 'compra', todayMx());
    for (const [id, uuid] of uuidDe) out.set(id, uuid ? textoFrenoNorma(uuid, frenos) : null);
    return out;
  }

  /** ¿El actor es quien subió? Normaliza espacios/caso porque los dos lados son texto libre. */
  private mismaPersona(a?: string | null, b?: string | null): boolean {
    const n = (v?: string | null) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
    return !!n(a) && n(a) === n(b);
  }

  /**
   * Rechaza (con motivo TIPIFICADO). Auditado + historial.
   *
   * RE.13.2 — el motivo pasa a ser del catálogo: con texto libre no se puede contestar
   * "¿por qué se devuelve el 30% de lo que sube la 01?", que es justo lo que le dice a la
   * sucursal qué corregir. El texto libre sigue existiendo como detalle.
   */
  async reject(id: string, actor?: string, motivo?: string, motivoCodigo?: string) {
    this.tenantCtx.requireTenantId();
    const code = (motivoCodigo || '').trim() || null;
    if (code && !MOTIVOS_RECHAZO.includes(code as MotivoRechazo)) {
      throw new BadRequestException(`motivo inválido: ${code}`);
    }
    const texto = (motivo || '').trim();
    if ((!code || code === 'otro') && !texto) {
      throw new BadRequestException('hace falta el motivo: elige uno del catálogo o escríbelo.');
    }
    return this.tk.run(async (trx) => {
      const prev = await trx('finance.goods_receipt_proofs').where({ id })
        .first('id', 'status', 'sucursal', 'folio');
      if (!prev) throw new BadRequestException('evidencia no encontrada');
      // RE.20.6 — devolver una factura le devuelve el trabajo a una sucursal: no lo decide
      // alguien fuera de su alcance.
      await this.exigirAlcance(prev.sucursal);
      if (prev.status === 'rechazado') throw new BadRequestException('esta evidencia ya está rechazada');
      const patch: Record<string, unknown> = {
        status: 'rechazado', validated_by: actor || null, validated_at: trx.fn.now(),
        motivo_rechazo: texto || null, updated_at: trx.fn.now(),
      };
      if (code && await this.existeCol(trx, 'finance', 'goods_receipt_proofs', 'motivo_codigo')) {
        patch['motivo_codigo'] = code;
      }
      const [row] = await trx('finance.goods_receipt_proofs').where({ id }).whereIn('status', ['recibido', 'validado'])
        .update(patch).returning(['id', 'status']);
      if (!row) throw new BadRequestException('otra persona ya decidió sobre esta evidencia');
      await this.registrarHistorial(trx, {
        proof_id: id, sucursal: prev.sucursal, folio: prev.folio,
        status_from: prev.status, status_to: 'rechazado', motivo_codigo: code, motivo: texto || null, actor,
      });
      return row;
    });
  }

  // ─────────────────── RE.20.3: descartar una entrada ───────────────────

  /** ¿Está la migración de descartes? Sin ella el proceso sigue igual que antes, sin romperse. */
  private async hayDescartes(trx: any): Promise<boolean> {
    return this.existeTabla(trx, 'finance', 'goods_receipt_discards');
  }

  /**
   * `[RE.20.3]` — saca del proceso una entrada que **nunca va a tener factura de proveedor**.
   *
   * Hasta acá la única salida era *Devuelta*, que rebota a la sucursal. Un traspaso entre
   * sucursales (`proveedor_code` `TI*`) o una entrada en $0 no tienen proveedor externo que
   * facture: se quedaban *Sin factura* para siempre, contando como atraso de esa sucursal.
   *
   * Lo decide `_VALIDAR` y no `_GESTIONAR`: si el que tiene que subir la factura pudiera
   * declarar que no hace falta, el indicador de cobertura se vuelve autoevaluación.
   */
  /**
   * `[RE.86]` Liga esta entrada a una factura (CFDI) que ya cita otra entrada del mismo proveedor — la mercancía
   * llegó en dos partes, o lo que faltó llegó después — **sólo con motivo** (Edgar, 2026-11-23). La base lo hace
   * cumplir: una liga con `shared_reason` queda fuera del índice único por CFDI, y el CHECK exige ≥ 10 caracteres.
   * Lo decide `_VALIDAR` (como descartar): quien sube no declara por sí mismo que no hace falta su papel.
   */
  async ligarFacturaCompartida(sucursal: string, folio: string, body: { cfdi_uuid?: string; motivo?: string }, actor?: string): Promise<LigaCompartidaCreada> {
    const tenantId = this.tenantCtx.requireTenantId();
    const suc = (sucursal || '').trim();
    const fol = (folio || '').trim();
    const uuid = String(body?.cfdi_uuid || '').trim().toUpperCase();
    const motivo = String(body?.motivo || '').trim();
    if (!suc || !fol) throw new BadRequestException('faltan sucursal y folio');
    if (!/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(uuid)) throw new BadRequestException('falta el UUID de la factura');
    if (motivo.length < MOTIVO_LIGA_MIN) throw new BadRequestException(`escribe por qué esta entrada es parte de esa factura (al menos ${MOTIVO_LIGA_MIN} caracteres)`);
    await this.exigirAlcance(suc);
    return this.tk.run(async (trx: Knex.Transaction) => {
      if (!(await hayLigaCompartida(trx))) throw new BadRequestException('falta la migración de facturas compartidas (RE.86) en esta base');
      const entrada = (await trx('analytics.erp_goods_receipts')
        .where({ tenant_id: tenantId, sucursal: suc, folio: fol }).whereNull('dup_of_folio')
        .first('proveedor_rfc', trx.raw('monto::float8 AS monto'))) as { proveedor_rfc: string | null; monto: number } | undefined;
      if (!entrada) throw new BadRequestException(`no existe la entrada ${suc}/${fol}`);
      const cfdi = (await trx('fiscal.cfdis')
        .where({ tenant_id: tenantId, uuid, rol: 'recibidas', tipo_comprobante: 'I' })
        .whereRaw(`COALESCE(estatus_sat, '') NOT ILIKE 'cancel%'`)
        .first('id', 'uuid', 'emisor_rfc', trx.raw('total::float8 AS total'))) as { id: string; uuid: string; emisor_rfc: string; total: number } | undefined;
      if (!cfdi) throw new BadRequestException('esa factura no está en ContPAQi como recibida vigente');
      // `[PGP.227]` Ligarla es usarla para la compra: fuera de la norma fiscal, no (la cancelada ya la dejó fuera el SELECT).
      const frenoNorma = textoFrenoNorma(cfdi.uuid, await leerFrenosDelRegistro(trx, tenantId, [cfdi.uuid], 'compra', todayMx()));
      if (frenoNorma) throw new BadRequestException(frenoNorma);
      const rfcEntrada = String(entrada.proveedor_rfc || '').trim().toUpperCase();
      if (!rfcEntrada || rfcEntrada !== String(cfdi.emisor_rfc || '').trim().toUpperCase()) {
        throw new BadRequestException(`la factura es de ${cfdi.emisor_rfc} y la entrada es de ${rfcEntrada || 'un proveedor sin RFC en Kepler'}`);
      }
      const viva = (await trx('fiscal.cfdi_assignments')
        .where({ tenant_id: tenantId, sucursal: suc, doc_folio: fol }).whereIn('status', ['confirmed', 'auto'])
        .first('cfdi_id')) as { cfdi_id: string } | undefined;
      if (viva) throw new BadRequestException(viva.cfdi_id === cfdi.id ? 'esta entrada ya está ligada a esa factura' : 'esta entrada ya tiene otra factura ligada');
      const ctx = this.tenantCtx.get();
      const [fila] = await trx('fiscal.cfdi_assignments').insert({
        tenant_id: tenantId, cfdi_id: cfdi.id, cfdi_uuid: cfdi.uuid, rfc: rfcEntrada,
        sucursal: suc, doc_tipo: 'XA2001', doc_folio: fol,
        importe_cfdi: cfdi.total, importe_operacion: entrada.monto, diff_importe: Math.abs(cfdi.total - entrada.monto),
        status: 'confirmed', match_source: 'compartida', shared_reason: motivo, note: motivo,
        created_by: ctx?.userId ?? null, created_by_username: actor || ctx?.username || null, updated_at: trx.fn.now(),
      }).returning(['id', 'cfdi_uuid', 'shared_reason', 'created_by_username']);
      return { id: fila.id as string, cfdi_uuid: fila.cfdi_uuid as string, motivo: fila.shared_reason as string, por: (fila.created_by_username as string | null) ?? null };
    });
  }

  /**
   * `[RE.86]` Deshace la liga compartida de esta entrada, también con motivo. No se borra: pasa a `rejected` con
   * el porqué en `note` — la decisión de ligarla y la de deshacerla quedan las dos.
   */
  async desligarFacturaCompartida(sucursal: string, folio: string, motivo: string, actor?: string): Promise<LigaCompartidaDeshecha> {
    const tenantId = this.tenantCtx.requireTenantId();
    const suc = (sucursal || '').trim();
    const fol = (folio || '').trim();
    const texto = String(motivo || '').trim();
    if (!suc || !fol) throw new BadRequestException('faltan sucursal y folio');
    if (texto.length < MOTIVO_LIGA_MIN) throw new BadRequestException(`escribe por qué se deshace la liga (al menos ${MOTIVO_LIGA_MIN} caracteres)`);
    await this.exigirAlcance(suc);
    return this.tk.run(async (trx: Knex.Transaction) => {
      if (!(await hayLigaCompartida(trx))) throw new BadRequestException('falta la migración de facturas compartidas (RE.86) en esta base');
      const n = await trx('fiscal.cfdi_assignments')
        .where({ tenant_id: tenantId, sucursal: suc, doc_folio: fol, status: 'confirmed' }).whereNotNull('shared_reason')
        .update({ status: 'rejected', note: `Desligada por ${actor || this.tenantCtx.get()?.username || 'alguien'}: ${texto}`, updated_at: trx.fn.now() });
      if (!n) throw new BadRequestException('esta entrada no tiene una factura compartida ligada');
      return { desligadas: n };
    });
  }

  async descartar(sucursal: string, folio: string, motivoCodigo: string, motivo?: string, actor?: string) {
    this.tenantCtx.requireTenantId();
    const suc = (sucursal || '').trim();
    const fol = (folio || '').trim();
    if (!suc || !fol) throw new BadRequestException('faltan sucursal y folio');
    const code = (motivoCodigo || '').trim();
    if (!MOTIVOS_DESCARTE.includes(code as MotivoDescarte)) {
      throw new BadRequestException(`motivo inválido: ${code || '(vacío)'}`);
    }
    const texto = (motivo || '').trim();
    // Igual que en `reject`: 'otro' sin explicación es un descarte que nadie puede auditar
    // después — y descartar es justamente lo que saca una fila del número que se vigila.
    if (code === 'otro' && !texto) {
      throw new BadRequestException('con motivo "otro" hace falta escribir por qué.');
    }
    // RE.20.6 — descartar saca la fila del denominador de cobertura de ESA sucursal: el alcance
    // es lo que impide mejorar el número de otro. Va ANTES de `tk.run` —como en `attach`— porque
    // la sucursal viene de la ruta: no hace falta abrir una transacción para saber que no.
    await this.exigirAlcance(suc);

    return this.tk.run(async (trx) => {
      if (!(await this.hayDescartes(trx))) {
        throw new BadRequestException('falta la migración de descartes en esta base');
      }
      const entrada = await trx('analytics.erp_goods_receipts')
        .where({ tenant_id: this.tenantCtx.requireTenantId(), sucursal: suc, folio: fol })
        .whereRaw('dup_of_folio IS NULL')
        .first('sucursal', 'folio', 'proveedor_code');
      if (!entrada) throw new BadRequestException(`no existe la entrada ${suc}/${fol}`);

      // Con evidencia YA subida no se descarta: si alguien mandó la factura, la respuesta es
      // validarla o devolverla — descartarla borraría del tablero un expediente que sí existe.
      const conEvidencia = await trx('finance.goods_receipt_proofs')
        .where({ sucursal: suc, folio: fol }).first('id');
      if (conEvidencia) {
        throw new BadRequestException('esta entrada ya tiene factura subida: valídala o devuélvela, no la descartes.');
      }

      const [row] = await trx('finance.goods_receipt_discards')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          sucursal: suc, folio: fol,
          motivo_codigo: code, motivo: texto || null, descartado_por: actor || null,
        })
        .onConflict(['tenant_id', 'sucursal', 'folio']).ignore()
        .returning(['id', 'motivo_codigo']);
      // `ignore()` no devuelve fila cuando ya existía: otra persona la descartó en el medio.
      if (!row) throw new BadRequestException('esta entrada ya estaba descartada');

      await this.registrarHistorial(trx, {
        proof_id: null, sucursal: suc, folio: fol,
        status_from: null, status_to: 'descartada', motivo_codigo: code, motivo: texto || null, actor,
      });
      return { sucursal: suc, folio: fol, motivo_codigo: code };
    });
  }

  /**
   * `[RE.20.3]` — deshace un descarte y la entrada vuelve al proceso. Pasa de verdad: se
   * descarta como traspaso y después aparece la factura. El descarte se borra (no se versiona),
   * pero las dos decisiones quedan en el historial, que es append-only.
   */
  async reactivar(sucursal: string, folio: string, actor?: string) {
    this.tenantCtx.requireTenantId();
    const suc = (sucursal || '').trim();
    const fol = (folio || '').trim();
    if (!suc || !fol) throw new BadRequestException('faltan sucursal y folio');
    // RE.20.6 — mismo motivo que al descartar: reactivar devuelve la fila al denominador de esa
    // sucursal, y eso tampoco lo decide alguien de afuera. Antes de abrir la transacción.
    await this.exigirAlcance(suc);

    return this.tk.run(async (trx) => {
      if (!(await this.hayDescartes(trx))) {
        throw new BadRequestException('falta la migración de descartes en esta base');
      }
      const prev = await trx('finance.goods_receipt_discards')
        .where({ sucursal: suc, folio: fol }).first('motivo_codigo');
      if (!prev) throw new BadRequestException(`la entrada ${suc}/${fol} no está descartada`);
      await trx('finance.goods_receipt_discards').where({ sucursal: suc, folio: fol }).del();
      await this.registrarHistorial(trx, {
        proof_id: null, sucursal: suc, folio: fol,
        status_from: 'descartada', status_to: 'pendiente',
        motivo_codigo: prev?.motivo_codigo ?? null, actor,
      });
      return { sucursal: suc, folio: fol };
    });
  }

  /**
   * `[RE.20.3]` — cuántas se descartaron y por qué motivo, para el tablero de Control.
   *
   * El descarte **no puede esconder el problema**: sale del denominador de cobertura, pero si
   * nadie ve el conteo, "descartar todo" pasa a ser la forma más rápida de llegar al 100%.
   * Acá se cuenta aparte, por sucursal y por motivo.
   */
  async descartes(q: { warehouse_codes?: string[] | null } = {}) {
    const alcance = await this.sucursalesVisibles(q.warehouse_codes);
    return this.tk.run(async (trx) => {
      const rows = await this.descartesPorSucursal(trx, alcance);
      return { motivos: MOTIVOS_DESCARTE, rows, total: rows.reduce((a, r) => a + r.n, 0) };
    });
  }

  /**
   * El conteo de descartes, crudo. Va aparte de `descartes()` porque lo necesita también
   * `coverage()` **dentro de su propia transacción**: anidar `tk.run` deja la query de adentro
   * sin el tenant del CLS y devuelve 0 filas en silencio.
   */
  private async descartesPorSucursal(
    trx: any, alcance: string[] | null,
  ): Promise<{ sucursal: string; motivo_codigo: string; n: number }[]> {
    if (!(await this.hayDescartes(trx))) return [];
    if (alcance && !alcance.length) return [];
    const b = trx('finance.goods_receipt_discards as x')
      .where('x.tenant_id', this.tenantCtx.requireTenantId())
      .groupBy('x.sucursal', 'x.motivo_codigo')
      .orderBy('x.sucursal')
      .select('x.sucursal', 'x.motivo_codigo')
      .count({ n: '*' });
    if (alcance) b.whereIn('x.sucursal', alcance);
    return (await b).map((r: any) => ({ sucursal: String(r.sucursal), motivo_codigo: String(r.motivo_codigo), n: Number(r.n) }));
  }

  /**
   * `[RE.21.2]` — ¿el descuadre lo explica un ajuste que **Kepler mismo liga** a esta entrada?
   *
   * Es la barra más alta de las tres de `forEntrada`: no basta que un ajuste del proveedor tenga
   * el tamaño del hueco (eso es evidencia circunstancial y la decide una persona) — acá se pide
   * que `entrada_folio` apunte a ESTA recepción **y** que la magnitud case. Es el ~4% de los
   * ajustes, y es el único caso con liga estructural.
   *
   * Se consulta acá y no vía `PurchaseAdjustmentsService` para no acoplar `finance` →
   * `commercial`: las dos leen la MISMA tabla de `analytics.*`, que no tiene RLS.
   *
   * Devuelve el ajuste (para dejarlo escrito en el historial) o `null`.
   */
  private async ajusteLigadoQueExplica(
    trx: any, p: { sucursal: string; folio: string; delta: number; tolerancia: number },
  ): Promise<{ doctype: string; folio: string; monto: number; categoria: string | null; adjustment_date: string } | null> {
    const delta = Math.abs(Number(p.delta) || 0);
    if (!delta) return null;
    // [RE.68] La vista del ODS en vez del importer. La liga sigue siendo la ESCRITA en el documento (`c39`,
    // `entrada_c39`), no la derivada de `kdxf`: una compuerta que aprueba sin revisión no se amplía por cambiar
    // de fuente (D2 de RE.65). Cambia lo que ya no debía contar: canceladas y el traslado al CEDIS.
    if (!(await this.existeTabla(trx, 'analytics', 'v_purchase_adjustments'))) return null;
    const r = await trx('analytics.v_purchase_adjustments')
      .where({ tenant_id: this.tenantCtx.requireTenantId(), sucursal: p.sucursal, entrada_c39: p.folio })
      .whereNot('grupo', 'traslado')
      // Magnitud, no signo: la dirección contable no es estable (el ajuste va del 0% al 100% de
      // la entrada, y algunos son la recepción entera revertida). Ver §4.ter del plan RE.20.
      .whereRaw('ABS(ABS(monto::numeric) - ?) <= ?', [delta, Math.max(0.01, p.tolerancia)])
      .orderByRaw('ABS(ABS(monto::numeric) - ?) ASC', [delta])
      .first('doctype', 'folio', trx.raw('monto::numeric AS monto'), 'categoria', 'adjustment_date');
    return r ? { ...r, monto: Number(r.monto) } : null;
  }

  /**
   * RE.13.2 — valida VARIAS de una pasada, pero **sólo el caso limpio**: la factura cuadra al
   * peso (tolerancia del tenant) y no la subió el propio revisor. El server vuelve a
   * comprobarlo por id — la UI no es la que decide qué es "limpio". Devuelve el resultado por
   * id, no un booleano: el revisor tiene que poder ver qué se saltó y por qué.
   *
   * `[RE.21.2]` — "limpio" ahora incluye **cuadra con ajuste**: hasta acá una recepción con una
   * devolución legítima **nunca** se podía aprobar en lote (el gate pedía `monto_match === true`)
   * y se iba a revisión manual para siempre, aunque Kepler ya tuviera el X-D-40 que la explica.
   * Se afloja **sólo** para el caso con liga estructural (ver `ajusteLigadoQueExplica`); el match
   * por monto a secas y los ambiguos siguen yendo a mano, que es donde deben ir.
   *
   * `[RE.35.6]` — tercera puerta: **el expediente pasa solo** (`cubo = 'auto'`, regla vigente): el CFDI
   * de ContPAQi está ligado de forma exacta, cuadra con Kepler dentro de la tolerancia y pasó los
   * checks fiscales, OC y fecha. Decisión de Francisco (2026-10-06): el OCR es una herramienta
   * adicional; si leyó mal el total del papel pero el CFDI y la entrada coinciden, va para adelante.
   */
  async validateBulk(ids: string[], actor?: string) {
    const tenantId = this.tenantCtx.requireTenantId();
    const lista = (ids || []).map(String).filter(Boolean).slice(0, 200);
    if (!lista.length) throw new BadRequestException('no llegó ninguna evidencia');
    // `[PGP.227]` La norma fiscal de la factura de cada entrada, de una vez para todo el lote. Vale para las TRES puertas
    // (cuadra al peso, ajuste ligado, expediente que pasa solo): las dos primeras no miraban la factura en absoluto. Se
    // dice dentro de cada una, después del alcance: a quien no le toca la sucursal no se le muestra su factura.
    const frenosNorma = await this.tk.run(async (trx) => this.frenosNormaDeEntradas(trx, tenantId,
      (await trx('finance.goods_receipt_proofs').whereIn('id', lista).select('id', 'sucursal', 'folio'))
        .map((p: { id: string; sucursal: string; folio: string }) => ({ id: String(p.id), sucursal: p.sucursal, folio: p.folio }))));
    const out: { id: string; ok: boolean; motivo?: string }[] = [];
    for (const id of lista) {
      try {
        // Cada una en su propia trx: un descuadre en la 7ª no puede tumbar las 6 anteriores.
        await this.tk.run(async (trx) => {
          const prev = await trx('finance.goods_receipt_proofs').where({ id })
            .first('id', 'status', 'created_by', 'sucursal', 'folio', 'monto_match',
              trx.raw('discrepancy_amount::numeric AS discrepancy_amount'),
              trx.raw('ocr_monto::numeric AS ocr_monto'), trx.raw('ocr_subtotal::numeric AS ocr_subtotal'), trx.raw('receipt_monto::numeric AS receipt_monto'));
          if (!prev) throw new BadRequestException('no existe');
          // RE.20.6 — el lote NO pasa por `validate()`: reimplementa la lógica acá, así que
          // también reimplementaba la ausencia del alcance. Es el peor caso de los cuatro —
          // hasta 200 expedientes de una pasada. El motivo vuelve por `out`, no tira el lote.
          await this.exigirAlcance(prev.sucursal);
          if (prev.status !== 'recibido') throw new BadRequestException(`ya está ${prev.status}`);

          // RE.21.2 — el gate era `monto_match === true` a secas, y con eso una recepción con
          // devolución legítima no se podía aprobar en lote NUNCA. Ahora hay una segunda puerta,
          // más angosta: que Kepler ligue un ajuste a esta entrada y su magnitud sea el hueco.
          let ajuste: Awaited<ReturnType<typeof this.ajusteLigadoQueExplica>> = null;
          let cfdiAuto: string | null = null;
          // `[RE.62]` Si cuadró descontando una nota de crédito, el historial la nombra: sin el UUID de la
          // nota, una aprobación con factura mayor que la entrada no se puede defender después.
          let notaAuto: { uuid: string; total: number } | null = null;
          // `[RE.79]` El lote usa la MISMA regla que la lista: la de Francisco, derivada de lo guardado.
          const cuadraMonto = prev ? evidenciaCuadra(prev) : null;
          if (cuadraMonto !== true) {
            // `[RE.35.6]` Primero el expediente: si pasa solo, el CFDI manda sobre el OCR. Sólo si ESTE
            // papel es el único vigente de la entrada: el expediente se arma con el papel más reciente, y
            // con dos se podría aprobar uno por el veredicto del otro.
            const vigentes = await trx('finance.goods_receipt_proofs')
              .where({ sucursal: prev.sucursal, folio: prev.folio }).whereNot('status', 'rechazado').count<{ n: string }[]>('* as n');
            const exp = Number(vigentes[0]?.n ?? 0) !== 1 ? undefined : (await this.expediente.calcularLote(trx, tenantId, [{ sucursal: prev.sucursal, folio: prev.folio }]))
              .get(`${prev.sucursal}/${prev.folio}`);
            if (exp?.veredicto.cubo === 'auto' && exp.cfdi) {
              cfdiAuto = exp.cfdi.uuid;
              notaAuto = exp.veredicto.notaCredito ?? null;
            }
          }
          if (cuadraMonto !== true && !cfdiAuto) {
            const cfgB = await this.settings(trx);
            ajuste = prev.discrepancy_amount != null
              ? await this.ajusteLigadoQueExplica(trx, {
                  sucursal: prev.sucursal, folio: prev.folio,
                  delta: Number(prev.discrepancy_amount), tolerancia: cfgB.match_tolerance,
                })
              : null;
            if (!ajuste) {
              throw new BadRequestException(
                cuadraMonto === null
                  ? 'sin lectura del documento — se revisa a mano'
                  : 'el total no cuadra y ningún ajuste ligado lo explica — se revisa a mano');
            }
          }
          if (this.mismaPersona(prev.created_by, actor)) throw new BadRequestException('la subiste tú');
          const freno = frenosNorma.get(id);
          if (freno) throw new BadRequestException(freno);
          const [row] = await trx('finance.goods_receipt_proofs').where({ id }).where('status', 'recibido')
            .update({ status: 'validado', validated_by: actor || null, validated_at: trx.fn.now(), motivo_rechazo: null, updated_at: trx.fn.now() })
            .returning(['id']);
          if (!row) throw new BadRequestException('otra persona ya decidió');
          // RE.21.2 — el motivo dice CUÁL ajuste lo explicó, no sólo que se aprobó en lote. Sin
          // el folio del X-D-40/55 escrito, una aprobación con descuadre es indefendible después.
          await this.registrarHistorial(trx, {
            proof_id: id, sucursal: prev.sucursal, folio: prev.folio,
            status_from: prev.status, status_to: 'validado', actor,
            motivo: cfdiAuto
              ? `aprobación en lote — cuadra con su CFDI de ContPAQi ${cfdiAuto}${notaAuto ? ` descontando la nota de crédito ${notaAuto.uuid} por $${notaAuto.total.toFixed(2)}` : ''} (expediente ${REGLA_EXPEDIENTE}; el OCR no manda)`
              : ajuste
              ? `aprobación en lote — cuadra con ajuste ${ajuste.doctype} ${ajuste.folio} de $${ajuste.monto.toFixed(2)}${ajuste.categoria ? ` (${ajuste.categoria})` : ''}`
              : 'aprobación en lote (cuadra al peso)',
          });
        });
        out.push({ id, ok: true });
        await this.aprenderAlValidar(id, actor);
      } catch (e: any) {
        out.push({ id, ok: false, motivo: e?.message || 'no se pudo validar' });
      }
    }
    return { validadas: out.filter((r) => r.ok).length, omitidas: out.filter((r) => !r.ok).length, detalle: out };
  }

  /**
   * RE.2 — clasifica el descuadre factura/remisión vs valor de la entrada (Kepler),
   * a partir de lo que hoy ya se calcula al adjuntar (no llama al auto-explain de
   * ajustes, que es un paso aparte). Devuelve el `kind` + el monto de la diferencia:
   *   - sin OCR (montoMatch null)     → sin clasificar (null/null)
   *   - cuadra                        → 'cuadra', 0
   *   - Δ ≈ 16% del valor             → 'iva'   (remisión con/ sin IVA vs entrada)
   *   - Δ > 70% del valor             → 'typo'  (error de captura grueso)
   *   - resto                         → 'otro'  (faltante/devolución/descuento → auto-explain)
   */
  private classifyDiscrepancy(receipt: number, ocrTotal: number | null, ocrSubtotal: number | null, montoMatch: boolean | null): { kind: string | null; amount: number | null } {
    if (montoMatch === null) return { kind: null, amount: null };
    if (montoMatch === true) return { kind: 'cuadra', amount: 0 };
    const cands = [ocrTotal, ocrSubtotal].filter((v): v is number => v != null);
    if (!cands.length) return { kind: null, amount: null };
    const amount = Math.min(...cands.map((v) => Math.abs(v - receipt)));
    const ratio = receipt > 0 ? amount / receipt : 0;
    if (ratio >= 0.14 && ratio <= 0.175) return { kind: 'iva', amount };
    if (ratio > 0.7) return { kind: 'typo', amount };
    return { kind: 'otro', amount };
  }

  private parseDataUri(dataUri: string): { mediaType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf'; base64: string } {
    const m = /^data:([^;,]+)[;,]/.exec(dataUri || '');
    const raw = (m ? m[1] : 'image/jpeg').toLowerCase();
    const base64 = String(dataUri || '').replace(/^data:[^,]*,/, '');
    const mediaType = raw === 'application/pdf' ? 'application/pdf'
      : /^image\/(jpeg|png|webp|gif)$/.test(raw) ? (raw as any) : 'image/jpeg';
    return { mediaType, base64 };
  }
}
