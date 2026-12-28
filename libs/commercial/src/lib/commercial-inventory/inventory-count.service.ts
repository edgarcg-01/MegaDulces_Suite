import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import {
  TenantKnexService,
  TenantContextService,
  applySmartSearch,
} from '@megadulces/platform-core';
// `[ICR.M48]` → `[ICR.Z1.18]` La consulta por nombre (applySmartSearch + smartSearchRank +
// SINONIMOS_CATALOGO) vive en `buscador-del-folio.ts`: la comparten `resolveProduct` y el
// buscador de la hoja «Buscar producto». No se duplica (regla 16 / ADR-056).
import { buscarEnElFolio, consultaPorNombreEnElFolio, type ResultadoDelBuscador } from './buscador-del-folio';
import { InventoryMonitorGateway } from './inventory-monitor.gateway';
// `[ICR.Z1.3]` El nivel de la captura: se valida contra el rack de la persona (agente H).
import { horaDelTelefono, laColaTeDioElAnaquel, LO_CUENTA_OTRO, registrarLoCuentaOtro, validarNivelDeLaCaptura } from './niveles-del-rack';
// `[ICR.Z1.16]` Ayuda por niveles: en un anaquel partido, cada nivel tiene un solo dueño (agente L).
import { anotadaAntesDelCambio, ayudaPorNivelesLista, nivelEsDeOtro, rechazoNivelDeOtro } from './inventory-level-help.service';
// `[ICR.UI.1]` El acta de cobertura (sin dependencias: la compuerta importa de este servicio).
import { actaDeCoberturaFirmada } from './compuerta/acta';
import { aplicarEncontrados } from './mapa-del-conteo';
import { leerLoContadoPorTipo } from './tipo-de-ubicacion.lectura';
import { separarLoContado } from './efecto-de-ubicacion';
import type { CountedByClass, CountedByClassPart } from '@megadulces/contracts';
import { costosDelInventario, RESOLVEDOR_DEL_COSTO } from './costo-del-inventario';
// `[ICR.Z1]` Las reglas del cuadre a cero (a quién aplica, el ajuste contra la foto, el catálogo
// único de causas y la segunda firma), puras y probadas aparte.
import {
  esCuadreACero,
  noEsFolioDePrueba,
  LINEA_PROMOCIONES_MKT,
  ajusteContraLaFoto,
  CAUSAS_DE_DIFERENCIA,
  CAUSA_NO_ENCONTRADO,
  CAUSA_NEGATIVO_KEPLER,
  calificarRenglon,
  esSobranteSobreLibroNoPositivo,
  ajusteAplicado,
  type AccionDeCausa,
  causaValida,
  necesitaSegundaFirma,
  firmaDelAjuste,
  DEFINICION_UMBRAL_APROBACION,
  TABLA_ACTA_DE_COBERTURA,
  type CausaDeDiferencia,
  type LecturaDelActa,
  type UmbralDeAprobacion,
} from './cuadre-a-cero';
// `[ICR.Z1.10]` El umbral de la segunda firma es una definición de negocio (Fase DP): la regla de
// cuál respuesta rige es la del contrato, la misma que leen su pantalla y los demás consumidores.
import { resolverDefinicion, type RespuestaDefinicion } from '@megadulces/contracts';
import { CODIGO_FOLIO_DE_PRUEBA } from '@megadulces/contracts';
import { anaquelesSinCerrar, leerAnaquelesParaPrueba, leerProductosDeLosRacks, leerRacksElegidos } from './folio-de-prueba.sql';
import {
  CAPITAN_NO_CUENTA, capitanEntraAContar, MENSAJE_SIN_CAPITAN, mensajeCapitanACuenta, mensajeContadorACapitan, motivoParaNoSerCapitan,
  type CapitanDelFolio,
} from './capitan-del-folio';
// `[ICR.Z1.8]` La causa que investiga abre su expediente con la MISMA función que `fromCount`.
import { abrirExpedientesDeRenglones } from './inventory-investigation.service';
import { capturasVivasConNivel } from './niveles-del-rack';
// `[ICR.Z1.17]` El código escaneado va a la bitácora (códigos cruzados).
import { codigoEscaneadoParaLaBitacora, motivoDelDescarte } from './sin-nombre/sin-nombre.sql';
import { cantidadInvalida, FRACCION_EN_UNIDAD_ENTERA, derivarFactorDelTotal, factorGuardable, MOTIVO_DE_UNIDAD, resumirVueltas, unidadCanonica, unidadesPendientes } from './presentaciones/presentaciones';
import { capturasDelRenglon, noAplica, registrarPresentacionVerificada, type ResultadoDePresentacion } from './presentaciones/presentaciones.lectura';
// `[ICR.Z0.3]` + `[ICR.Z1.4]` El factor VERIFICADO antes que cualquier relleno, y la captura mixta (agente N2; enganche del agente L).
import { expresarCapturaMixta, type CapturaMixta, type FactorVerificado, type ParteDelDesglose, type ResolucionDelFactor } from './presentaciones/presentaciones';
import { factorVerificadoSiHayEscalera, hayColumnaDeDesglose } from './presentaciones/presentaciones.lectura';
import { rotuloDeKepler } from '@megadulces/contracts';
import { fichaDeLaSucursal, unidadesDelProducto } from './catalogo-del-telefono';
import { cambiarEstado, historialDeEstados, todayMx, transicionPermitida } from '@megadulces/platform-core';
// `[ICR.13+13.O6.C1]` El método 13+13: sus parámetros se congelan en el folio al abrirlo.
import { METODO_13_13, parametrosParaAbrir } from './trece-mas-trece/metodo';
import { PARAMETROS_DIFERENCIAS } from './trece-mas-trece/reglas';
import { reservaExiste } from './reserva-por-tipo';
import { equiposExisten, pasillosDelFolio, type PasilloDelFolio } from './equipos-por-pasillo';
import { INVENTORY_CLASSES } from '@megadulces/contracts';
import { es1313, negarEn1313 } from './trece-mas-trece/no-aplica-al-13';
import {
  enPreconteo, exigirNivelDeLaReserva, rechazoDeSello, sembrarFotoDelLibro, validarPedidoDeSello,
  SELLO_NO_PRECONTEADO, SELLO_PROPIO, SELLO_SIN_CORTE, SELLO_YA_REVISADO,
} from './preconteo';
import { selloExiste } from './trece-mas-trece/entradas-de-la-base';
import {
  CODIGO_INVENTARIO_REAL_APAGADO, inventarioRealPermite, leerInventarioReal, mensajeInventarioRealApagado,
  TIPO_INVENTARIO_REAL, type EstadoDeLaSucursal,
} from './inventario-real';
import { cancelarRecuentosVivos, MOTIVO_FOLIO_CANCELADO, MOTIVO_FOLIO_CERRADO, reconciliar13 } from './trece-mas-trece/reconciliador';
import { etapaDe } from './trece-mas-trece/etapa-del-cierre';

/**
 * El mismo escaneo (mismo `scan_uuid`) llegó otra vez: no se aplica. `[ICR.Z1.17]` dice a qué producto
 * entró, para que el teléfono lo saque de su bandeja si el supervisor ya le puso nombre.
 */
export interface CapturaRepetida {
  ok: true;
  duplicate: true;
  item_id: string;
  slot: string;
  quantity: number;
  product_id: string | null;
  product_name: string | null;
}

/** Lo que `submitCount` responde al aplicar una captura. ⛔ Conteo ciego: aquí nunca va lo que dice Kepler. */
export interface CapturaAplicada {
  ok: boolean;
  item_id: string;
  slot: string;
  scan_uuid: string | null;
  capture_uuid: string;
  aisle_id: string | null;
  aisle_code: string | null;
  bin_id: string | null;
  partes: { completa: boolean; base_total: number; desglose: ParteDelDesglose[]; pendientes: string[] } | null;
  factor_origen: string | null;
  capture_mode: 'first' | 'correction' | 'summed' | 'added';
  capture_kind: 'replace' | 'add';
  none_found: boolean;
  previous_own_qty: number | null;
  own_total: number | null;
  own_parts: number[];
  other_captures: { aisle_id: string | null; aisle_code: string | null; counted_by: string | null; counted_by_name: string | null; counted_at: string | Date }[];
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  location: string | null;
  quantity: number;
  unit: string | null;
  unit_factor: number | null;
  unit_factor_declarado: boolean;
  conversion_pendiente: boolean;
  quantity_native: number;
  units_available: UnidadDeConteo[];
  scanned_unit: string | null;
  scanned_unit_factor: number | null;
  scanned_code_is_native: boolean | null;
}

/**
 * `[IC.15]` Los estados en los que un folio está VIVO, o sea que ocupa su lugar en la llave
 * `(almacén, ritmo)` y sus SKUs no pueden estar en otro folio. Es la MISMA lista que el índice
 * parcial `commercial_inv_counts_one_open_per_wh_ritmo`: si las dos se separan, el servicio
 * dejaría pasar lo que la base rechaza (o al revés), y el error saldría como una violación de
 * índice sin explicación en vez de como un mensaje que se entiende.
 */
const VIVOS = ['open', 'counting', 'review', 'ready_to_reconcile'] as const;

/** `[ICR.13+13.E6]` El nivel de la escalera que reconoce un SKU exacto y vivo del catálogo al capturar. */
export const SKU_EXACTO_DEL_CATALOGO = 'catalogo-sku-exacto';

/**
 * ⭐ `[ICR.13+13.E5]` El lugar de un folio de PRUEBA en la llave (almacén, ritmo): uno que ningún folio real usa, para
 * que la prueba conviva con el real (ver `openCount`). Deuda con nombre: un ritmo `prueba` propio pide migración.
 */
export const RITMO_DEL_FOLIO_DE_PRUEBA = 'trimestral';

/**
 * Un renglón de la lista del supervisor, tal como sale de `listItems`. Se declara acá y no en
 * `libs/contracts` porque todavía no hay contrato de inventario físico: es **deuda con nombre**
 * (ADR-056), no un tipo inventado para callar la compuerta. Cuando el contrato exista, esto se
 * borra y se importa de ahí.
 */
export interface InventoryCountItemRow {
  id: string;
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  /** `[ICR.UI.10]` Sólo con `status=sin_equivalencia`: la unidad base de Kepler en que se fija la cantidad. */
  unidad_base?: string | null;
  brand_name: string | null;
  /** `[IC.UB1]` Del catálogo de `/almacen/ubicaciones`, no de `public.products`. */
  location: string | null;
  /**
   * `[ICR.0.3]` El pedazo de recorrido donde el producto se encuentra **primero** al caminar
   * (`zona-pasillo`: `T-A`). `null` = no tiene ubicación asignada — el tramo «sin ubicar», que es
   * trabajo real y hoy se lleva la enorme mayoría del folio.
   */
  tramo: string | null;
  /**
   * `[ICR.0.4]` Cuántos tramos distintos ocupa. `0` = ninguno. ⭐ **`> 1` importa**: contar sólo
   * donde dice `tramo` dejaría mercancía del mismo producto sin contar en otra parte.
   */
  tramos: number;
  expected_qty: string | number | null;
  count_1: string | number | null;
  count_2: string | number | null;
  count_3: string | number | null;
  final_qty: string | number | null;
  variance: string | number | null;
  status: string;
  notes: string | null;
  reason_code: string | null;
  cost_base: string | number | null;
  /**
   * `[IC.F24]` En qué unidad DIJO contar cada persona. `count_N` ya viene normalizado a la
   * unidad del teórico; esto es el testigo de la conversión. `null` = no se declaró.
   */
  count_1_unit: string | null;
  count_2_unit: string | null;
  count_3_unit: string | null;
  /**
   * `[ICR.T0]` Alguna captura viva de este renglón está en una unidad cuyo factor a piezas no se
   * conoce: su `count_N` está crudo (10 CJA guardadas como 10) y no se compara contra el teórico.
   * Misma definición que el bloqueo `sin_equivalencia` del cierre (`SIN_EQUIVALENCIA`).
   */
  sin_equivalencia: boolean;
  /**
   * `[ICR.T0]` `sin_equivalencia` y nadie fijó todavía su cantidad final a mano: es lo que bloquea
   * el cierre y lo que la lista ordena ARRIBA. `false` en uno sin equivalencia = ya lo resolvió una
   * persona (con motivo).
   */
  sin_equivalencia_pendiente: boolean;
}

/**
 * Lo mínimo que `codigosDeUbicacion` necesita de la transacción. Se tipa estructuralmente en vez
 * de `any` para que el compilador vea la forma de lo que devuelve `raw` — que es de dónde sale el
 * `codigos` de más abajo.
 */
interface TrxConRaw {
  raw(sql: string, bindings?: unknown[]): Promise<{ rows?: { codigos: string | null }[] }>;
}

/**
 * `[ICR.M10]` Lo mínimo que `resolverProductoPorCodigo` le pide a la transacción, tipado
 * estructuralmente en vez de `any` para que el compilador vea la forma de lo que devuelve
 * (igual que `TrxConRaw`, y por el mismo motivo: ADR-052 / el boundary gate).
 */
export interface FilaDeProducto {
  id: string;
  sku: string | null;
  nombre: string | null;
  barcode: string | null;
  /** `[ICR.M11]` Sólo cuando la fila salió de `catalog.product_barcodes`. */
  unit?: string | null;
  factor?: string | number | null;
  is_primary?: boolean | null;
  /** `[ICR.13+13.E6]` Sólo en las consultas al catálogo: la fila de `public.products` está borrada (un gemelo viejo). */
  producto_borrado?: string | Date | null;
}

/**
 * `[ICR.M11]` Lo que se sabe del código que se escaneó, no sólo a qué producto apunta.
 *
 * ⭐ `unidad_del_codigo` es lo que vuelve contable una CAJA: el código de la caja **dice** que
 * es una caja. Pero el factor casi nunca está (medido: **248 de 254** códigos `CJA` del folio de
 * Yurécuaro tienen `factor` NULL), así que esto se **informa y no se aplica**.
 */
export interface CodigoResuelto {
  product_id: string;
  fuente: string;
  unidad_del_codigo: string | null;
  factor_del_codigo: number | null;
  /** `true` = es el código que viene con el SKU, o sea la unidad NATIVA. `null` = no se sabe. */
  es_codigo_nativo: boolean | null;
}

/** El sub-builder que arma el `WHERE` de un nivel de resolución. */
export interface FiltroDeCodigoBuilder {
  where(columna: string, valor: unknown): FiltroDeCodigoBuilder;
  orWhere(columna: string, valor: unknown): FiltroDeCodigoBuilder;
  whereRaw(sql: string, bindings: unknown[]): FiltroDeCodigoBuilder;
}
export type FiltroDeCodigo = (qb: FiltroDeCodigoBuilder) => unknown;

interface ConsultaDeProductos {
  join(tabla: string, a: string, b: string): ConsultaDeProductos;
  where(columnaOFiltro: string | FiltroDeCodigo, valor?: unknown): ConsultaDeProductos;
  andWhere(filtro: FiltroDeCodigo): ConsultaDeProductos;
  whereNull(columna: string): ConsultaDeProductos;
  orderBy(columna: string, direccion?: string): ConsultaDeProductos;
  distinct(...columnas: string[]): Promise<FilaDeProducto[]>;
}
export type TrxConsultable = (tabla: string) => ConsultaDeProductos;

/**
 * ⛔⛔ `[IC.UB1]` **La ubicación que se publica sale del catálogo de `/almacen/ubicaciones`,
 * no de `public.products.location`.**
 *
 * Medido en prod el 2026-11-27: `public.products.location` tiene **UN SOLO valor distinto**
 * en los 11,816 productos que la traen — la cadena `Z000` — y el folio la copiaba al abrir:
 * **3,005 de los 3,364 artículos de `INV-2026-00010` decían `Z000`**. O sea que la columna
 * «Ubic.» del supervisor y el renglón que ve el contador no mostraban una ubicación: mostraban
 * una constante con cara de dato. Es el defecto del rótulo que miente (Cruce 2), agravado
 * porque la columna se veía **llena** y por eso nadie la cuestionaba.
 *
 * El catálogo real existe y es el de la fase UB (ADR-090): **476 ubicaciones** en
 * `commercial.warehouse_bins` (471 de Padre Hidalgo) y **52 asignaciones** producto↔ubicación
 * en `commercial.bin_assignments`. De las 51 vivas, **0 coincidían** con `p.location` y 50
 * discrepaban (`Z000` contra `TA011`, por ejemplo): no eran dos versiones del mismo dato,
 * eran un dato y un relleno.
 *
 * ⚠️ El cambio BAJA la cobertura aparente de 3,005 a 51, y así debe ser (regla 11): lo que
 * no está asignado se declara vacío en vez de dibujarse. El trabajo de asignar las otras
 * 3,313 es de `/almacen/ubicaciones/asignacion`, y ahora se ve cuánto falta.
 *
 * Un producto puede estar en varias ubicaciones (medido: 5 en dos y 3 en tres), así que se
 * devuelven todas, en el orden en que se recorre el almacén (`pick_sequence`).
 *
 * ── `[ICR.0.2]` De dónde sale ahora ──────────────────────────────────────────────────────
 * De la vista `commercial.v_product_bin_location`, no de las dos tablas: la consulta de acá se
 * había escrito aparte de la del surtido y ya se estaban separando —ésta **no excluía las
 * ubicaciones dadas de baja**—, que es lo que ADR-056 cobra. Hoy no cambia ningún número (476 de
 * 476 están `activa`); la que cambiaba era la siguiente.
 *
 * ── `[ICR.0.3][ICR.0.4]` El tramo, y por qué se declara en vez de resolverse ─────────────
 * `tramo` es el pedazo de recorrido donde el producto **se encuentra primero al caminar**
 * (`pick_sequence` más chico), y `tramos` **cuántos pedazos distintos** ocupa. Se publican los dos
 * a propósito: con `tramos > 1`, decir sólo el primero escondería que hay mercancía del mismo
 * producto en otra parte, y quien contara ese tramo reportaría de menos sin saberlo. El renglón
 * **dice** que está en dos lugares; repartir el conteo por ubicación en vez de por producto es
 * `[ICR.1.1]`, y hasta que esa decisión se tome, esto no se resuelve en silencio (regla 11).
 *
 * ⛔ Acá NO se aplica la prioridad de `papel` (lugar fijo > exhibición > reserva). Esa regla vive
 * en `warehouse-locations/ubicacion-del-producto.ts` y sirve para decidir **a dónde mandar a
 * alguien**; el conteo no manda a un lugar: tiene que recorrerlos todos.
 */
const UBICACION_DEL_PRODUCTO = `
  SELECT string_agg(v.bin_code, ' · ' ORDER BY v.pick_sequence NULLS LAST, v.bin_code) AS codigos,
         (array_agg(v.tramo ORDER BY v.pick_sequence NULLS LAST, v.bin_code))[1] AS tramo,
         count(DISTINCT v.tramo)::int AS tramos
    FROM commercial.v_product_bin_location v
   WHERE v.warehouse_id = ?::uuid
`;

/**
 * ⭐⭐ `[ICR.T1.D2][ICR.T1.D3]` **UNA sola definición de «contado en una unidad sin equivalencia»**
 * (alias `i` = `commercial.inventory_count_items`). La leen el avance del supervisor, el cierre,
 * «calcular diferencias» y la calificación al capturar: antes cada uno la armaba con lo que traía
 * a mano, y el avance —que no traía las columnas— decía «se puede cerrar» sobre un folio que el
 * cierre rechazaba con 409.
 *
 * Un renglón está sin equivalencia si alguna vuelta suya incluye una captura VIVA en una unidad
 * declarada cuyo factor a piezas no se conoce. Ese número se guardó crudo (`[ICR.M55]`: 10 CJA
 * quedan como 10), así que todavía no se puede comparar contra el teórico.
 *
 * Se mira el renglón **y** la bitácora, a propósito: `count_N_unit`/`count_N_factor` guardan sólo
 * la ÚLTIMA captura de la vuelta, y `count_N` es la SUMA de todas las vivas (`[ICR.M3]`). Si Ana
 * contó 10 CJA sin factor en un rack y Beto 5 PZA en otro, el renglón dice «PZA, factor 1» y su
 * `count_1` = 15 mezcla cajas y piezas. La captura viva es la más reciente por
 * (vuelta, rack, persona), la misma identidad que `capturasVivas()`.
 */
export const SIN_EQUIVALENCIA = `(
  (i.count_1 IS NOT NULL AND i.count_1_unit IS NOT NULL AND i.count_1_factor IS NULL)
  OR (i.count_2 IS NOT NULL AND i.count_2_unit IS NOT NULL AND i.count_2_factor IS NULL)
  OR (i.count_3 IS NOT NULL AND i.count_3_unit IS NOT NULL AND i.count_3_factor IS NULL)
  OR EXISTS (
    -- ⭐ [ICR.Z1.14] Las capturas VIVAS con el MISMO pliegue que capturasVivas(): un undo no
    -- es captura y saca la que deshace (sólo si la deshizo la misma persona); add SUMA a las
    -- vivas de su identidad (vuelta, rack, persona); replace/NULL REEMPLAZA a todo lo anterior de
    -- esa identidad. Viva = no deshecha y sin un reemplazo posterior (no deshecho) de su identidad.
    -- Antes era «la última fila por identidad» (DISTINCT ON): un undo de la última daba un falso
    -- «sin equivalencia», y un add escondía la captura sin factor que tenía debajo.
    SELECT 1
      FROM commercial.inventory_count_scan_log l
     WHERE l.tenant_id = i.tenant_id AND l.count_id = i.count_id AND l.item_id = i.id
       AND l.quantity_native IS NOT NULL
       AND l.capture_kind IS DISTINCT FROM 'undo'
       AND l.unit IS NOT NULL AND l.unit_factor IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM commercial.inventory_count_scan_log u
          WHERE u.tenant_id = l.tenant_id AND u.count_id = l.count_id AND u.capture_kind = 'undo'
            AND u.undoes_scan_uuid = l.scan_uuid AND u.applied_by IS NOT DISTINCT FROM l.applied_by)
       AND NOT EXISTS (
         SELECT 1 FROM commercial.inventory_count_scan_log r
          WHERE r.tenant_id = l.tenant_id AND r.count_id = l.count_id AND r.item_id = l.item_id
            AND r.slot = l.slot AND r.aisle_id IS NOT DISTINCT FROM l.aisle_id
            AND r.applied_by IS NOT DISTINCT FROM l.applied_by
            AND r.quantity_native IS NOT NULL
            AND r.capture_kind IS DISTINCT FROM 'add' AND r.capture_kind IS DISTINCT FROM 'undo'
            AND (r.applied_at, r.scan_uuid) > (l.applied_at, l.scan_uuid)
            AND NOT EXISTS (
              SELECT 1 FROM commercial.inventory_count_scan_log u2
               WHERE u2.tenant_id = r.tenant_id AND u2.count_id = r.count_id AND u2.capture_kind = 'undo'
                 AND u2.undoes_scan_uuid = r.scan_uuid AND u2.applied_by IS NOT DISTINCT FROM r.applied_by)))
)`;

/**
 * ⭐ `[ICR.T1.D4]` Un renglón **resuelto por una persona** (alias `i`): su valor final ES la decisión
 * —con su motivo—, así que aunque se haya contado sin equivalencia ya no está pendiente de nada.
 * Uno resuelto sin `resolved_by` (lo resolvió el sistema) NO cuenta: ese número salió de comparar.
 *
 * `IS NOT DISTINCT FROM` y no `=`: con un `status` NULL, `=` daría NULL y el `NOT` de abajo dejaría
 * al renglón fuera del bloqueo en silencio.
 */
export const RESUELTO_POR_PERSONA = `(i.status IS NOT DISTINCT FROM 'resolved' AND i.final_qty IS NOT NULL AND i.resolved_by IS NOT NULL)`;

/**
 * ⭐⭐ `[ICR.T0]` **Sin equivalencia y todavía pendiente**: lo que bloquea el cierre, lo que la lista
 * del supervisor sube arriba y lo que la compuerta del cuadre a cero no puede comparar. Recibe la
 * expresión que ya calculó `SIN_EQUIVALENCIA` (para no correr su subconsulta dos veces por renglón).
 * UNA definición para los tres: antes el cierre la armaba en JavaScript y nadie más la tenía.
 */
export const sinEquivalenciaPendiente = (sinEquivalencia: string): string =>
  `(${sinEquivalencia} AND NOT ${RESUELTO_POR_PERSONA})`;

/**
 * `[ICR.T1]` Códigos estables en el cuerpo del error, para que la pantalla los reconozca sin leer
 * el texto (que sigue siendo el mismo: se AGREGA `code`, no se cambia nada de lo que ya viajaba).
 * El cuerpo conserva `statusCode`/`error`, como el que arma Nest con un mensaje de texto.
 */
function cuerpoConCodigo(statusCode: number, error: string, message: string, code: string) {
  return { statusCode, error, message, code };
}

/**
 * ⛔ `[ICR.Z.PRUEBA]` El 409 con que se niega la salida a Kepler (exportar, acusar, escribir) de un
 * folio de prueba. El código y la marca viven en el contrato (`CODIGO_FOLIO_DE_PRUEBA`).
 */
export function cuerpoFolioDePrueba(folio: string | null | undefined): { statusCode: number; error: string; message: string; code: string } {
  return cuerpoConCodigo(409, 'Conflict',
    `${folio ?? 'Este folio'} es un folio de PRUEBA: sus documentos de ajuste no se exportan ni se capturan en Kepler.`,
    CODIGO_FOLIO_DE_PRUEBA);
}

/**
 * Fase I — Inventario físico (conteo cíclico/total por almacén).
 *
 * Modela el proceso "hacer inventario" como sesión digital con conteo CIEGO,
 * doble conteo por contadores distintos y reconciliación auditable.
 *
 * Jerarquía (permisos):
 *   contador     (CONTAR)      → cuenta a ciegas; nunca ve el teórico ni la varianza.
 *   supervisor   (SUPERVISAR)  → abre folio, analiza avance, resuelve discrepancias.
 *   reconciliador(RECONCILIAR) → autoriza el ajuste del saldo (mueve dinero) y cierra.
 *
 * Controles embebidos:
 *   - Conteo ciego: submitCount NUNCA devuelve expected_qty.
 *   - Segregación de funciones: count_2 lo hace un usuario != count_1; el
 *     reconciliador no puede ser quien contó ningún item del folio.
 *   - Coverage guard: no se reconcilia si hay SKUs sin ningún conteo
 *     (un "no contado" jamás se trata como cero → no se destruye stock real).
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `[IC.15]` Cada cuándo y para qué se cuenta. Eje **ortogonal** a `type`, que dice
 * todo-vs-subconjunto: el diario es `cycle`+`diario`, el físico de Kepler es `full`+`trimestral`.
 * `adhoc` es el default y es honesto: un folio que alguien abrió a mano no pertenece a un ritmo.
 */
export type RitmoConteo = 'diario' | 'mensual' | 'trimestral' | 'adhoc';

export interface OpenCountDto {
  warehouse_id: string;
  type?: 'full' | 'cycle';
  /** `[IC.15]` La llave del folio vivo es (almacén, ritmo): dos ritmos pueden coexistir. */
  ritmo?: RitmoConteo;
  freeze_movements?: boolean;
  blind_double_count?: boolean;
  /**
   * ⛔ `[ICR.M7]` Umbral % de varianza que fuerza recuento (count-back). **OBLIGATORIO**: sin
   * él no se abre folio. `0` = red apagada, y entonces hace falta `recount_threshold_ack`.
   */
  recount_threshold_pct?: number;
  /**
   * `[ICR.M7]` «Sí, quiero abrirlo con la red apagada y sé qué apaga.» Sólo se mira cuando el
   * umbral es 0; es lo que distingue un cero **decidido** del cero por omisión de un formulario.
   */
  recount_threshold_ack?: boolean;
  notes?: string;
  /** ABC.2 — si se pasa, el folio cuenta SOLO estos productos (folio cíclico acotado). */
  product_ids?: string[];
  /**
   * `[ICR.Z0.4]` El capitán del evento (etapa 1 del plan): responsable único del inventario
   * TOTAL y quien firma el acta de corte. Opcional. Sólo se acepta en folios `full`.
   */
  captain_user_id?: string | null;
  /**
   * ⭐ `[ICR.Z.PRUEBA]` **Folio de prueba por anaqueles**: 1 a 3 anaqueles del mapa (ids de
   * `commercial.v_warehouse_racks`). Sólo con `type: 'full'`. El universo son los productos que el
   * mapa asigna a esos anaqueles (con la foto REAL del libro), la cola reparte sólo esos anaqueles,
   * la compuerta mide sólo ésos y sus lotes de ajuste NO se exportan a Kepler.
   */
  aisle_ids?: string[];
  /**
   * ⭐ `[ICR.13+13.O6.C1]` El método del folio. `trece_mas_trece` = una sola vuelta ciega, reparto contra Kepler,
   * recuento ciego y muestra 13+13 (`FASE_ICR_ESPECIFICACION_INVENTARIO_13-13.md`). Sólo con `type: 'full'` y sin
   * doble vuelta. Ausente = el de siempre (`dos_vueltas`).
   */
  method?: 'dos_vueltas' | 'trece_mas_trece';
  /** `[ICR.13+13]` Quién firma el acta (D-F13). Se congela en `method_params`. */
  signer_user_id?: string | null;
  /**
   * `[ICR.RD3b]` El 13+13 con conteo y reconteo de diferencias (Edgar, 2026-12-14, D30–D36): lo que no cuadra se recuenta
   * una vez por ubicación y lo que no se resuelve pasa a Prevención. Sólo en un 13+13. Ausente = el 13+13 de siempre (la
   * versión 2 del método): se elige al abrir y queda escrito en `method_params` (versión 3).
   */
  recount_flow?: 'differences' | null;
  /**
   * `[ICR.13+13]` La semilla del sorteo (muestra y barrido). Ausente = una al azar. Se guarda siempre: el sorteo
   * se puede repetir y auditar. No se devuelve al abrir (quien la conoce puede anticipar la muestra).
   */
  sample_seed?: string;
  /**
   * `[ICR.PB.4]` Abrir EN PRECONTEO (sólo un 13+13 total): sin foto, sin corte y sin congelar. Cuentan sólo las
   * personas con reserva, en la bodega pura. La foto y el congelamiento llegan al cortar (`POST :id/cut`).
   */
  precount?: boolean;
}

/** `[ICR.Z.PRUEBA]` Tope de anaqueles de un folio de prueba (y el CHECK de la tabla lo repite). */
export const MAX_ANAQUELES_PRUEBA = 3;

/** `[ICR.Z.PRUEBA]` Un anaquel del mapa que se puede elegir para un folio de prueba. */
export interface AnaquelParaPrueba {
  /** Id del rack en `v_warehouse_racks` (su ubicación de menor nivel): lo que se manda en `aisle_ids`. */
  id: string;
  /** Rótulo corto del rack (`TA01`), el mismo de la cola. */
  code: string;
  /** Nombre en palabras («Tienda - Pasillo A - Rack 1»), para quien no conoce los códigos. */
  name: string;
  zona: string | null;
  walk_sequence: number | null;
  /** Ubicaciones (niveles) activas del rack. */
  niveles: number;
  /** Productos distintos que el mapa asigna a este rack: el universo que entraría al folio. */
  productos: number;
  /** `[ICR.FL.M5]` Todos sus niveles son de bodega. */
  bodega: boolean;
}

export interface OpenCycleCountDto {
  warehouse_id: string;
  /** `[IC.15]` El ritmo al que pertenece este folio cíclico. Default `adhoc`. */
  ritmo?: RitmoConteo;
  /** Clase ABC a contar (A|B|C). Toma los productos de esa clase del almacén. */
  abc_class?: string;
  /** Lista explícita de productos (alternativa a abc_class). */
  product_ids?: string[];
  /** Tope de SKUs en el folio (default 100). */
  max_items?: number;
  freeze_movements?: boolean;
  blind_double_count?: boolean;
  /** ⛔ `[ICR.M7]` Obligatorio, igual que en `openCount`: el folio cíclico tampoco nace sin red. */
  recount_threshold_pct?: number;
  /** `[ICR.M7]` Ver `OpenCountDto.recount_threshold_ack`. */
  recount_threshold_ack?: boolean;
  notes?: string;
}

/**
 * `[ICR.M14]` Tope de una cantidad contada. Nueve veces el máximo histórico (110,844) y por
 * debajo del código de barras más corto que existe en el catálogo. Ver `submitCount`.
 */
export const TOPE_CANTIDAD_CONTADA = 1_000_000;

export interface SubmitCountDto {
  /** `[ICR.8E.2]` Sólo pregunta qué pasó con `scan_uuid`: no registra nada (lo atiende el controlador). */
  solo_consulta?: boolean;
  product_id?: string;
  barcode?: string;
  quantity: number;
  /** Forzar tercer conteo (reconteo ordenado por supervisor). */
  recount?: boolean;
  /** OFF.0 — idempotencia offline: UUID del escaneo generado en el cliente.
   *  Si ya se aplicó (replay de la cola), submitCount es no-op. */
  scan_uuid?: string;
  /** OFF.0 — fase (1|2) en que se CAPTURÓ el escaneo, para colocar el slot
   *  correcto al sincronizar aunque el folio ya haya avanzado de fase. */
  capture_pass?: number;
  /**
   * `[IC.F24]` La unidad en que la persona dice haber contado (`PAQ`, `CJA`, `PZA`…).
   * Si no viene, se usa la del código que trae el SKU — que es la unidad NATIVA, la misma
   * del teórico. Si viene otra, la cantidad se normaliza con su factor antes de guardarse.
   */
  unit?: string;
  /**
   * `[ICR.M44]` **Cuántas piezas trae cada `unit`, DECLARADO por quien tiene la caja en la
   * mano.** Permite contar en una unidad que el catálogo no declara (el 70.5 % de los
   * productos declara una sola) sin inventar el factor: medido, el del ERP coincide con el del
   * catálogo en 4.1 % de los casos, así que aplicar uno supuesto multiplica el error.
   * Se guarda con la captura, así que el número queda auditable.
   */
  unit_factor?: number;
  /**
   * ⭐ `[ICR.M3]` **El rack DONDE SE ESTÁ PARADO**, no donde el catálogo dice que va el
   * producto. Es la tercera pata de la identidad de la captura `(renglón, rack, persona,
   * vuelta)`: el mismo producto en dos racks **suma** en vez de perderse (F35).
   *
   * Opcional a propósito: hoy casi ningún almacén tiene pasillos dados de alta (Yurécuaro
   * tiene **0**), y sin rack todas las capturas caen en el montón «sin rack», que es un rack
   * más. Si no viene y la persona está acotada a UN pasillo, se usa ése.
   */
  aisle_id?: string;
  /**
   * ⭐⭐ `[ICR.Z1.14]` **Qué es esta captura dentro de su identidad (rack, persona, vuelta).**
   * Edgar, 2026-12-01: *«en vez de reemplazar es mejor sumarlos»*.
   *
   *  · `add` — **suma** a lo que esta persona ya capturó de este producto en este rack. Es lo
   *    que manda la pantalla por defecto: el producto en el frente y al fondo se suma sin
   *    hacer la cuenta de cabeza, y la cola sin red deja de depender del orden.
   *  · `replace` — «Corregir»: deja la identidad en ESTE número (lo anterior deja de contar).
   *  · ausente — ⛔ el contrato de la pantalla VIEJA (PWA sin actualizar): reemplaza, como hasta
   *    hoy. No se reinterpreta lo que un cliente viejo quiso decir: su «Sumar 12 + 6 = 18»
   *    manda 18 esperando reemplazar, y sumarlo daría 36.
   */
  capture_kind?: 'add' | 'replace';
  /**
   * ⭐ `[ICR.R2d]` **«No hay»**, dicho con el botón (D16): este producto no está aquí. Viaja con `quantity: 0` y se
   * guarda como una captura `add` de 0 MARCADA (`scan_log.none_found`), que todos los lectores de la bitácora leen
   * igual que hoy. Si la persona ya anotó algo de este producto en este anaquel, se rechaza (409
   * `NO_HAY_CON_LO_ANOTADO`): «no hay» no borra en silencio; se deshace lo anotado. Sin él, un 0 sigue entrando
   * (teléfono con la versión vieja, un inventario más) y se distingue solo: es el 0 sin marca.
   */
  none_found?: boolean;
  /**
   * ⭐ `[ICR.Z1.14]` **Deshacer** la captura con ese `scan_uuid` (sólo una propia). Con esto la
   * llamada no trae cantidad ni producto: escribe una fila `undo` en la bitácora (append-only) y
   * recompone el renglón. Idempotente por su propio `scan_uuid` y por la captura que deshace.
   */
  undo_of?: string;
  /**
   * ⭐⭐ `[ICR.Z1.3]` **El NIVEL del rack donde se capturó** (`warehouse_bins.id`: la etiqueta `TC062`
   * es el rack `TC06`, nivel 2). Edgar, 2026-12-02: *«que el contador nos diga en qué nivel está»*.
   * Es un ATRIBUTO de la captura: ⛔ no entra en la identidad (renglón, rack, persona, vuelta), así
   * que la suma, «Corregir» y «Deshacer» no cambian. Si viene, tiene que ser un nivel activo del rack
   * de la captura (409 `NIVEL_FUERA_DEL_RACK`) y la persona tiene que tener o haber tenido ese rack
   * en esa vuelta (409 `RACK_NO_ES_TUYO`). Sin `aisle_id`, el rack sale del nivel. Ausente = como
   * hasta hoy (pantalla vieja).
   */
  bin_id?: string;
  /**
   * `[ICR.Z1.3]` La HORA DEL TELÉFONO en que se capturó (ISO). Se guarda en `client_captured_at`;
   * `applied_at` sigue siendo la llegada al servidor. Inválida o fuera de [−30 días, +1 día]: no se guarda.
   */
  captured_at?: string;
  /**
   * ⭐⭐ `[ICR.Z1.4]` **La captura MIXTA**: «3 cajas + 2 paquetes + 7 piezas» del mismo producto en
   * una sola anotación. Va con `capture_kind: 'add'` y `quantity` = la suma de las cantidades
   * tecleadas. El servidor resuelve el factor VERIFICADO de cada parte (`resolverFactorVerificado`,
   * agente N2) y guarda UNA fila: completa → en la unidad nativa con su desglose
   * (`presentation_breakdown`); con alguna parte sin factor → unidad `MIXTA`, sin equivalencia (la fija
   * el supervisor). Rechazos 400: `PARTES_VACIAS`, `UNIDAD_REPETIDA`, `CANTIDAD_INVALIDA`,
   * `FRACCION_EN_UNIDAD_ENTERA` (sólo el kilo lleva decimales), `PARTES_NO_SUMAN`, `PARTES_SOLO_SUMAN`.
   */
  partes?: { unidad: string; cantidad: number }[];
  /**
   * `[ICR.Z1.17]` El código que se ESCANEÓ cuando la captura viaja con `product_id` («¿No es este
   * producto?», o el supervisor que le puso nombre). Sólo se guarda (`scan_log.scanned_barcode`) para
   * leer los códigos cruzados; no cambia cómo se resuelve el producto.
   */
  scanned_barcode?: string;
}

/**
 * `[ICR.M3]` Una captura de la bitácora, tal como se lee para recomponer `count_N`.
 *
 * Su **identidad** es `(item_id, slot, aisle_id, applied_by)`. De cada identidad vive **la más
 * reciente**: por eso una recaptura de la misma persona en el mismo rack **corrige** y una
 * captura en otro rack (o de otra persona) **suma**.
 */
export interface CapturaDeConteo {
  scan_uuid: string;
  item_id: string;
  slot: string;
  aisle_id: string | null;
  applied_by: string | null;
  applied_at: string | Date;
  quantity_native: string | number | null;
  /** `[ICR.Z1.14]` `add` · `replace` · `undo`; `null` = anterior a Z1.14, reemplaza. */
  capture_kind?: string | null;
  /** `[ICR.Z1.14]` Con `undo`: la captura que se deshace. */
  undoes_scan_uuid?: string | null;
  /** La unidad declarada y su factor (para saber si la vuelta quedó sin equivalencia). */
  unit?: string | null;
  unit_factor?: string | number | null;
}

/** `[IC.F24]` Una unidad en que se puede contar un producto, con su factor contra la nativa. */
/**
 * `[ICR.M49]` **La identificación de un producto para quien cuenta.** CIEGA por contrato: no
 * trae existencia, ni teórico, ni varianza — sólo qué es lo que se tiene en la mano.
 *
 * Las dos ramas de `resolveProduct` (el catálogo del almacén y el comercial) devuelven la
 * MISMA forma a propósito: si difirieran, la pantalla tendría que adivinar de cuál vino, y
 * ése es el defecto que puso un código de categoría en el lugar de la marca (`[IC.F13]`).
 */
export interface ProductoIdentificado {
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  /** El código con el que se encontró. Puede faltar: hay productos sin etiqueta. */
  barcode?: string | null;
  brand_name: string | null;
  /** ⛔ El NOMBRE de la categoría, nunca su código (`[IC.F13]`). */
  category_name: string | null;
  unit_default: string | null;
  units_available: UnidadDeConteo[];
  location: string | null;
  unit_sale: string | null;
  /** De qué catálogo salió: `inventory` (almacén) o `catalog` (comercial). */
  source: string;
  /** `[ICR.M11]` Lo que dice el código escaneado. Informativo: el factor falta casi siempre. */
  scanned_unit?: string | null;
  scanned_unit_factor?: number | null;
  scanned_code_is_native?: boolean | null;
}

export interface UnidadDeConteo {
  unit: string;
  /**
   * ⛔⛔ `[ICR.M55]` Unidades NATIVAS por cada una de ésta. La nativa vale 1, y **`null`
   * significa QUE NO SE SABE** — no 1.
   *
   * Antes se publicaba `1` cuando el catálogo no traía factor, y eso es una mentira con
   * cara de dato: quien elige «CJA» en un producto así captura 10 cajas y el inventario
   * guarda 10 piezas, en silencio. Medido en el folio vivo del 2026-12-01: de los **42
   * códigos de CAJA sólo 3 traen factor**, y 62 de 250 productos tienen alguna unidad sin él.
   */
  factor: number | null;
  /**
   * ⭐⭐ `[ICR.M56]` **De dónde salió ese factor** (ADR-056: el número dice con qué se calculó).
   *
   * `nativa` es 1 por definición · `codigo` lo trae `catalog.product_barcodes` · `erp` es el
   * `display_box_factor` de la MISMA fila de la que salió el teórico · `catalogo` es
   * `public.products` · `null` = no se sabe, y entonces `factor` también es `null`.
   */
  factor_origen: 'nativa' | 'codigo' | 'erp' | 'catalogo' | 'erp_resuelto' | 'verificado_en_conteo' | 'verificado_por_compras' | null;
  /** `true` si es la del código que viene con el SKU (`is_primary`): la nativa. */
  es_nativa: boolean;
}

/** `[ICR.Z1]` Lo que devuelve `resolveItem`: la cantidad final decidida, su diferencia y su causa. */
export interface ResolucionDeRenglon {
  ok: true;
  item_id: string;
  final_qty: number;
  variance: number;
  reason_code: string | null;
  /**
   * ⭐ `[ICR.Z0.3]` Sólo en un renglón contado SIN equivalencia: qué pasó con el factor de esa unidad
   * (se guardó como presentación verificada, ya estaba, quedó en conflicto, o por qué no aplica).
   */
  presentacion?: ResultadoDePresentacion;
}

export interface ResolveItemDto {
  final_qty: number;
  notes?: string;
  reason_code?: string;
  /**
   * ⭐ `[ICR.Z0.3]` **«La caja trae 24»**, dicho por el supervisor en un renglón sin equivalencia.
   * Opcional: sin esto, con `reason_code = 'unidad_costo'` el factor se DERIVA del total fijado
   * (sólo si es inequívoco: ver `derivarFactorDelTotal`). `unidad` tiene que ser una de las que
   * quedaron sin equivalencia en el renglón (400 `PRESENTACION_NO_PENDIENTE`); `factor` > 0, ≠ 1,
   * ≤ 10,000 (400 `PRESENTACION_INVALIDA`). Admite decimales (2.5 bolsas de 400 g por kilo).
   */
  presentacion?: { unidad: string; factor: number };
}

/** `[ICR.Z1.7]` Cómo se repartió lo contado por tipo de ubicación al cerrar un total. */
export type ReparticionPorTipo =
  | {
      medido: true;
      merma_conocida: { item_id: string; product_id: string | null; causa: string; tipo: string; cantidad: number }[];
      fuera_del_ajuste: { item_id: string; product_id: string | null; ajeno: number; transito: number }[];
      /** Contado sin tipo sabido: entró al cuadre como vendible. */
      sin_tipo: number;
      /** Renglones cuyo número final no salió de la bitácora: entraron completos al cuadre. */
      no_separados: { item_id: string; motivo: string }[];
    }
  | { medido: false; motivo: string };

/** `[ICR.Z1.10]` Lo que devuelve `approveAdjustment`: la huella aprobada y el valor del ajuste (a costo, sin IVA). */
export interface AprobacionDelAjuste {
  ok: true;
  /** `true` si la misma persona ya había aprobado esta misma huella: no se escribió nada. */
  ya_aprobado: boolean;
  firma: string;
  valor_abs: number;
  sin_costo_con_ajuste: number;
  umbral: UmbralDeAprobacion;
  necesita_segunda_firma: boolean;
}

/** `[ICR.Z1.10]` El cuerpo de `counterAdjust`. */
export interface ContraajusteDto {
  quantity_delta: number;
  reason_code: string;
  notes: string;
}

/** `[ICR.Z1.10]` Lo que devuelve `counterAdjust`: el contraajuste nace `pendiente`. */
export interface ContraajustePropuesto {
  ok: true;
  id: string;
  status: string;
  quantity_delta: number;
}

/** `[ICR.Z1.10]` Lo que devuelve `approveCounterAdjustment`: el renglón con su final y diferencia nuevos. */
export interface ContraajusteAprobado {
  ok: true;
  id: string;
  status: 'aprobado';
  final_qty: number;
  variance: number;
}

/** `[ICR.Z1.8]` Una sospecha de causa: medida (con si aplica) o declarada NO MEDIDA con su motivo. */
export type SospechaDeCausa =
  | { code: string; medido: false; motivo: string }
  | { code: string; medido: true; aplica: boolean; ultima_venta: string | null; ultimo_inventario: string };

/** `[ICR.Z1.8]` Lo que devuelve `causeSuggestions`. */
export interface SugerenciasDeCausa {
  folio: string;
  regla: 'cuadre_a_cero' | 'no_contado_no_es_cero';
  renglones: {
    item_id: string;
    product_id: string | null;
    sku: string | null;
    diferencia: number;
    reason_code: string | null;
    sospechas: SospechaDeCausa[];
  }[];
}

/**
 * ⭐ `[ICR.Z1.8]` **El catálogo de motivos de varianza ES el catálogo único de causas**
 * (`CAUSAS_DE_DIFERENCIA`, espejo de `commercial.inventory_variance_causes`). Antes era una lista
 * propia de 10 códigos y Prevención tenía otra (EC…PNI). Los 10 códigos de antes siguen: la pantalla
 * ya los manda. La forma `{code,label}` se conserva y se AGREGAN campos.
 */
export const VARIANCE_REASONS: readonly CausaDeDiferencia[] = CAUSAS_DE_DIFERENCIA;
export const VARIANCE_REASON_CODES: readonly string[] = VARIANCE_REASONS.map((r) => r.code);

/** `[ICR.PB.4]` Lo que devuelve el corte de un folio en preconteo (ADR-052: el borde se tipa). */
export interface CorteDelPreconteo {
  id: string;
  folio: string;
  status: 'counting';
  cut_at: string;
  freeze_movements: boolean;
  expected_items: number;
  /** Anaqueles cerrados en el preconteo: cada uno espera que alguien revise su sello. */
  anaqueles_preconteados: number;
  /** Anaqueles que se estaban precontando al cortar: siguen abiertos y se terminan como cualquier otro. */
  anaqueles_a_medias: number;
}

/** `[ICR.PB.4]` Lo que devuelve revisar un sello: nunca cantidades. `duplicate` = la misma persona ya lo había revisado igual. */
export interface SelloRevisado {
  ok: true;
  duplicate?: boolean;
  sello: 'intacto' | 'roto';
  deshechas: number;
}

/** Un renglón de `commercial.inventory_count_items` leído entero: sólo `id` tiene forma fija. */
type FilaDeRenglon = { id: string } & Record<string, unknown>;

@Injectable()
export class InventoryCountService {
  private readonly logger = new Logger(InventoryCountService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    private readonly monitor: InventoryMonitorGateway,
  ) {}

  private userId(): string | null {
    return this.tenantCtx.get()?.userId || null;
  }

  /**
   * Resuelve un código en `inventory.products` SIN el anti-patrón "codigo_barras OR sku + .first()"
   * (liga el producto equivocado en las colisiones sku↔codigo_barras). Prefiere match exacto por sku;
   * si el código es AMBIGUO (>1 producto), LANZA en vez de tomar el primero. Devuelve null si no existe.
   */
  private async resolveInvByCode(trx: any, code: string): Promise<any | null> {
    const c = String(code || '').trim();
    if (!c) return null;
    let cands = await trx('inventory.products')
      .where((b: any) => b.where('codigo_barras', c).orWhere('sku', c))
      .distinct('sku', 'nombre', 'codigo_barras', 'unidad_venta', 'categoria');
    // `[ICR.M10]` Segundo intento, SÓLO si el exacto no encontró nada: el escáner en modo
    // EAN-13 agrega un cero adelante al UPC-A y la comparación de cadena falla. El SKU no
    // entra acá a propósito (ver `normalizarCodigoDeBarras`).
    const norm = InventoryCountService.normalizarCodigoDeBarras(c);
    if (!cands.length && norm) {
      cands = await trx('inventory.products')
        .whereRaw(
          `codigo_barras ~ '^[0-9]{8,14}$' AND COALESCE(NULLIF(ltrim(codigo_barras, '0'), ''), '0') = ?`,
          [norm],
        )
        .distinct('sku', 'nombre', 'codigo_barras', 'unidad_venta', 'categoria');
    }
    if (!cands.length) return null;
    const bySku = Array.from(new Map(cands.map((r: any) => [String(r.sku), r])).values());
    if (bySku.length === 1) return bySku[0];
    const exact = bySku.filter((r: any) => String(r.sku) === c);
    if (exact.length === 1) return exact[0];
    throw new ConflictException(`Código '${c}' ambiguo: coincide con ${bySku.length} productos. Escanea el código de barras específico.`);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // `[ICR.M10]` El código que el escáner EMITE no es, carácter por carácter, el que está guardado
  // ─────────────────────────────────────────────────────────────────────────
  /**
   * ⛔⛔ **Un escáner en modo EAN-13 le pone un cero adelante a un UPC-A de 12 dígitos**, y la
   * comparación exacta de cadena deja de machear: la pantalla dice «producto no encontrado»
   * para un producto que sí está en el folio. Al revés también pasa.
   *
   * ── Lo medido (pg-prod, sólo lectura, 2026-11-27; universo = los 2,024 artículos con
   *    existencia de Yurécuaro, `system_identifier` 7688376744939610156) ─────────────────────
   *
   *  · 2,313 códigos distintos: **1,468 de 13 dígitos** (EAN-13) y **786 de 12** (UPC-A), 36 de
   *    8 y 20 de 14. Todos numéricos. O sea que **el 39 % del folio es UPC-A** y queda expuesto.
   *  · **117 de los de 12 dígitos ya empiezan con cero**, y **21 códigos existen en las dos
   *    formas a la vez** (el de 12 y el mismo con un cero adelante): no es un riesgo teórico,
   *    está en los datos.
   *
   * ── El control negativo, que es lo que vuelve barato el arreglo ───────────────────────────
   *
   * Normalizar quitando ceros a la izquierda **crea ambigüedad nueva**, y hay que saber cuánta:
   * en `public.products`, los códigos que apuntan a más de un producto pasan de **713 a 718**
   * globales (+5) y de **8 a 10** dentro del universo de Yurécuaro (+2). Es barato —y por eso
   * la normalización se acota a `^[0-9]{8,14}$`: sin ese recorte el salto global era de +12,
   * porque arrastraba los 336 códigos internos de 5 dígitos, donde un cero adelante no
   * significa nada.
   *
   * ⛔ **El SKU NO se normaliza**, sólo el código de barras. El cero de más lo pone el escáner
   * leyendo un EAN/UPC; un SKU como `00182` lo teclea una persona y quitarle los ceros lo
   * confundiría con el `182` de otro producto.
   *
   * Devuelve `null` cuando el código no tiene forma de EAN/UPC: ahí no hay nada que normalizar.
   */
  private static normalizarCodigoDeBarras(code: string): string | null {
    const c = String(code ?? '').trim();
    if (!/^[0-9]{8,14}$/.test(c)) return null;
    return c.replace(/^0+/, '') || '0';
  }

  /**
   * ⛔ `[ICR.M10]` Un código que apunta a más de un producto **no se resuelve solo**.
   *
   * Tomar la primera fila elige un producto al azar y el conteo sale mal **sin que nadie lo
   * note**: la mercancía contada entra en el renglón equivocado y el verdadero sale como
   * faltante. Se devuelve 409 con los candidatos para que la pantalla pregunte, y quien
   * contesta reenvía con `product_id`.
   */
  private codigoAmbiguo(code: string, filas: FilaDeProducto[]): never {
    // ⭐ `[ICR.M48]` Un tope de candidatos, porque buscar por descripción puede traer muchos:
    //    medido en el folio vivo, «pal» casa con 26 productos y «salsa» con 18. Veintiséis
    //    botones en un teléfono no son una pregunta, son un muro: se muestran los mejores y se
    //    dice cuántos hay, que es lo que le enseña a la persona a escribir una palabra más.
    const TOPE = 12;
    const mostrados = filas.slice(0, TOPE);
    const sobran = filas.length - mostrados.length;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      /** Llave estable para que la pantalla lo distinga de los demás 409. */
      code: 'CODIGO_AMBIGUO',
      message: sobran > 0
        ? `'${code}' coincide con ${filas.length} productos. Estos son los ${TOPE} más parecidos; `
          + 'si no está, escribe una palabra más (la marca o el tamaño).'
        : `El código '${code}' coincide con ${filas.length} productos distintos. `
          + 'Elige cuál contaste.',
      barcode: code,
      total_candidatos: filas.length,
      candidates: mostrados.map((p) => ({
        product_id: p.id,
        sku: p.sku,
        product_name: p.nombre,
        barcode: p.barcode,
      })),
    });
  }

  /**
   * `[ICR.M10]` Resuelve un código escaneado a **UN** `product_id`, por niveles.
   *
   * El orden importa y es el que ya tenía `[IC.F1]`: **primero el folio, después el catálogo**
   * —el catálogo tiene el mismo producto más de una vez y buscar ahí primero devolvía la fila
   * duplicada, creando un renglón nuevo con teórico 0 que impedía cerrar el folio para
   * siempre—. Lo que se agrega es un segundo intento **normalizado** dentro de cada nivel:
   *
   *   1. folio · exacto (barcode o sku) · 2. folio · barcode normalizado
   *   3. catálogo · exacto · 4. catálogo · barcode normalizado
   *
   * ⭐ **Exacta antes que normalizada, siempre**: si el código tal cual existe, ése gana, y la
   * normalización nunca puede desviar un escaneo que hoy funciona.
   *
   * `conSkuGlobal` separa a los dos llamadores: `resolveProduct` busca el SKU en el catálogo junto con el
   * código de barras; `submitCount` lo busca sólo al FINAL (`[ICR.13+13.E6]`: exacto y de una fila viva),
   * para que un SKU suelto nunca le gane a un código de barras.
   */
  private async resolverProductoPorCodigo(
    trx: TrxConsultable,
    countId: string | null,
    code: string,
    conSkuGlobal = false,
  ): Promise<CodigoResuelto | null> {
    const c = String(code ?? '').trim();
    if (!c) return null;
    const norm = InventoryCountService.normalizarCodigoDeBarras(c);
    // `NULLIF(...,'0')` cubre el borde: un código de puros ceros deja la cadena vacía al
    // quitarlos, y '' no es lo mismo que '0'.
    const NORM_PP = `p.barcode ~ '^[0-9]{8,14}$' AND COALESCE(NULLIF(ltrim(p.barcode, '0'), ''), '0') = ?`;
    const NORM_PB = `b.barcode ~ '^[0-9]{8,14}$' AND COALESCE(NULLIF(ltrim(b.barcode, '0'), ''), '0') = ?`;

    // ── Las dos fuentes ───────────────────────────────────────────────────────────────────
    const enElFolio = (donde: FiltroDeCodigo) =>
      trx('commercial.inventory_count_items as i')
        .join('public.products as p', 'p.id', 'i.product_id')
        .where('i.count_id', countId)
        .andWhere(donde)
        .distinct('p.id', 'p.sku', 'p.nombre', 'p.barcode');
    const enElCatalogo = (donde: FiltroDeCodigo) =>
      trx('public.products as p').where(donde).distinct('p.id', 'p.sku', 'p.nombre', 'p.barcode', 'p.deleted_at as producto_borrado');
    /**
     * `[ICR.M11]` La tabla de CÓDIGOS, que es donde están los que la gente escanea de verdad:
     * varios por producto, incluido el de la **caja**. El orden de desempate es el mismo que
     * usa `unidadesDeConteo` —primario primero, después el factor más chico—, para que dos
     * filas del mismo producto no devuelvan una unidad u otra según el humor del planner.
     */
    const enLosCodigosDelFolio = (donde: FiltroDeCodigo) =>
      trx('catalog.product_barcodes as b')
        .join('commercial.inventory_count_items as i', 'i.product_id', 'b.product_id')
        .join('public.products as p', 'p.id', 'b.product_id')
        .where('i.count_id', countId)
        .whereNull('b.deleted_at')
        .andWhere(donde)
        .orderBy('b.is_primary', 'desc')
        .orderBy('b.factor', 'asc')
        .distinct('p.id', 'p.sku', 'p.nombre', 'b.barcode', 'b.unit', 'b.factor', 'b.is_primary');
    const enLosCodigosDelCatalogo = (donde: FiltroDeCodigo) =>
      trx('catalog.product_barcodes as b')
        .join('public.products as p', 'p.id', 'b.product_id')
        .whereNull('b.deleted_at')
        .andWhere(donde)
        .orderBy('b.is_primary', 'desc')
        .orderBy('b.factor', 'asc')
        .distinct('p.id', 'p.sku', 'p.nombre', 'b.barcode', 'b.unit', 'b.factor', 'b.is_primary', 'p.deleted_at as producto_borrado');

    // ── La escalera ───────────────────────────────────────────────────────────────────────
    //
    // ⭐ Dos ejes, y el orden de los dos importa:
    //   · **folio antes que catálogo** — `[IC.F1]`: el catálogo tiene el mismo producto más de
    //     una vez y resolver ahí primero devuelve la fila duplicada, que crea un renglón nuevo
    //     con teórico 0 y deja el folio sin poder cerrarse nunca;
    //   · **exacta antes que normalizada** — `[ICR.M10]`: un código que existe tal cual gana.
    //
    // Y dentro de cada casilla, **`public.products` antes que `catalog.product_barcodes`**: así
    // ningún escaneo que hoy funciona puede cambiar de respuesta. Medido (prod, 2026-11-27,
    // 2,313 códigos del folio de Yurécuaro): **0 cambian de identidad hacia un producto
    // equivocado y 0 se vuelven sobrante fantasma**; 649 pasan de «no encontrado» a resolver
    // dentro del folio y 17 dejan de resolver a un producto de FUERA del folio (que es el daño
    // de `[IC.F1]` ocurriendo hoy).
    const niveles: [string, () => Promise<FilaDeProducto[]>][] = [];
    if (countId) {
      niveles.push([
        'folio-exacto',
        () => enElFolio((qb) => qb.where('p.barcode', c).orWhere('p.sku', c)),
      ]);
      niveles.push([
        'folio-exacto-codigos',
        () => enLosCodigosDelFolio((qb) => qb.where('b.barcode', c)),
      ]);
      if (norm) {
        niveles.push(['folio-normalizado', () => enElFolio((qb) => qb.whereRaw(NORM_PP, [norm]))]);
        niveles.push([
          'folio-normalizado-codigos',
          () => enLosCodigosDelFolio((qb) => qb.whereRaw(NORM_PB, [norm])),
        ]);
      }
    }
    niveles.push([
      'catalogo-exacto',
      () =>
        enElCatalogo((qb) =>
          conSkuGlobal ? qb.where('p.barcode', c).orWhere('p.sku', c) : qb.where('p.barcode', c),
        ),
    ]);
    niveles.push([
      'catalogo-exacto-codigos',
      () => enLosCodigosDelCatalogo((qb) => qb.where('b.barcode', c)),
    ]);
    if (norm) {
      niveles.push([
        'catalogo-normalizado',
        () => enElCatalogo((qb) => qb.whereRaw(NORM_PP, [norm])),
      ]);
      niveles.push([
        'catalogo-normalizado-codigos',
        () => enLosCodigosDelCatalogo((qb) => qb.whereRaw(NORM_PB, [norm])),
      ]);
    }
    /*
      ⭐ `[ICR.13+13.E6]` **Un SKU EXACTO y vivo del catálogo es una identidad, no un parecido.**

      Medido el 2026-12-08 en La Piedad Abastos: una contadora tecleó un SKU que existe y quedó como «código no
      identificado», porque al capturar el SKU sólo se buscaba dentro del folio. En preconteo el folio todavía no
      tiene renglones (la foto se toma al cortar): ahí TODO SKU tecleado caía en no identificados, y en la bodega
      las cajas se teclean. Va al FINAL de los códigos —ningún escaneo que hoy resuelve cambia de respuesta— y
      sólo cuenta la fila VIVA (`SKU_EXACTO_DEL_CATALOGO`, abajo): el catálogo trae 887 SKU con una fila borrada
      gemela (medido ese día: en las 887 hay exactamente una viva).
    */
    if (!conSkuGlobal)
      niveles.push([SKU_EXACTO_DEL_CATALOGO, () => enElCatalogo((qb) => qb.where('p.sku', c))]);

    /*
      ⭐⭐ `[ICR.M48]` **Buscar por DESCRIPCIÓN con el buscador bueno, el que ya tiene la suite.**

      Edgar, 2026-12-01: *«el buscador sigue siendo muy malo, debemos investigar cómo funciona un
      buen buscador en nuestro proyecto; el problema principal es cuando buscas descripción»*.

      `[ICR.M34]` abrió la puerta del nombre, pero con el patrón que esta suite ya había retirado
      de todos lados: UN `LIKE '%la frase entera%'`. Eso sólo encuentra lo que se teclea **pegado
      y en el mismo orden que Kepler lo escribió**, y nadie teclea así.

      *Medido en el folio vivo (prod, 2026-12-01, 235 productos): **231 tienen nombre de dos o más
      palabras**, y si la persona teclea la primera y la última palabra DEL PROPIO NOMBRE
      —«escobon mara» para «PAL ESCOBON BLUE MARA /40»— el buscador de ayer falla en **216 de 231
      (93.5 %)**. Exigiendo cada palabra por separado: **232 de 232**.*

      ⭐ **No se inventa un buscador: se usa el de la casa** (regla 16 / ADR-056, fase BU). El
      mismo `applySmartSearch` + `smartSearchRank` + el mismo vocabulario `SINONIMOS_CATALOGO`
      que usa el cotizador, que traduce lo que la gente DICE a cómo Kepler lo ESCRIBE. Ese
      vocabulario se midió para la sucursal 01; **vuelto a medir hoy contra el catálogo de
      Yurécuaro sostiene**: PAL 174 · CHOC 125 · VIT 101 · GALL 88 · EXH 87 · BLS 55.

      Dos escalones, y el orden importa igual que en el resto de la escalera:
        · `folio-por-nombre` — **estricto**: cada palabra tiene que aparecer (sin acentos, en
          cualquier orden), con sinónimos y singular/diminutivo. Lo que se escribió bien gana;
        · `folio-por-nombre-aprox` — sólo si el estricto no trajo NADA: agrega tolerancia a
          errores de dedo por trigramas («escobn» → «escobon»). Nunca le quita resultados al
          estricto, porque corre después.

      Lo que no cambia de `[ICR.M34]`, porque es lo que lo vuelve seguro: va **al final** (ningún
      escaneo bueno pierde contra el nombre), se limita a **los productos DEL FOLIO**, pide 3
      caracteres y al menos una letra, y si casan varios **no elige**: levanta `CODIGO_AMBIGUO`
      con los candidatos ya ordenados por qué tan bien coinciden.
    */
    const texto = c.trim();
    if (countId && texto.length >= 3 && /\p{L}/u.test(texto)) {
      // ⚠️ `trx` viene tipado estructuralmente (`TrxConsultable`, `[ICR.M10]`) con lo MÍNIMO
      //    que usan los niveles por código. `applySmartSearch` pide el builder de Knex entero,
      //    así que acá —y sólo acá— se recupera el tipo real: el objeto en ejecución ES la
      //    transacción que entrega `tk.run`, la misma que reciben los demás niveles.
      const knexTrx = trx as unknown as Knex.Transaction;
      // ⭐ `[ICR.Z1.18]` La consulta vive en `buscador-del-folio.ts` (UNA definición): la usan este
      // nivel y el buscador de la hoja «Buscar producto» (`GET :id/products/search`).
      const porNombre = (aproximado: boolean) => async (): Promise<FilaDeProducto[]> =>
        (await consultaPorNombreEnElFolio(knexTrx, countId, texto, aproximado)) as unknown as FilaDeProducto[];
      niveles.push(['folio-por-nombre', porNombre(false)]);
      niveles.push(['folio-por-nombre-aprox', porNombre(true)]);
    }

    for (const [fuente, consulta] of niveles) {
      const filas = await consulta();
      let unicos = Array.from(new Map(filas.map((p) => [String(p.id), p])).values());
      // `[ICR.13+13.E6]` Un gemelo BORRADO no vuelve ambiguo un código: si queda alguna fila viva, mandan las vivas.
      // (Las consultas al folio no traen `producto_borrado`: ahí nada cambia.) Y el nivel del SKU sólo acepta vivas.
      const vivos = unicos.filter((p) => !p.producto_borrado);
      if (fuente === SKU_EXACTO_DEL_CATALOGO || (unicos.length > 1 && vivos.length >= 1)) unicos = vivos;
      if (unicos.length > 1) this.codigoAmbiguo(c, unicos);
      if (unicos.length === 1) {
        const f = unicos[0];
        const factor = f.factor == null ? null : Number(f.factor);
        return {
          product_id: f.id,
          fuente,
          unidad_del_codigo: f.unit ?? null,
          factor_del_codigo: Number.isFinite(factor as number) ? (factor as number) : null,
          es_codigo_nativo: f.is_primary === undefined ? null : f.is_primary === true,
        };
      }
    }
    return null;
  }

  /** Push de monitoreo en vivo al supervisor que mira el folio (best-effort). */
  private emitMonitor(folioId: string, event: Record<string, any>): void {
    try {
      const tenantId = this.tenantCtx.get()?.tenantId;
      if (!tenantId || !folioId) return;
      this.monitor.emitFolioEvent(tenantId, folioId, {
        ...event,
        folio_id: folioId,
        at: new Date().toISOString(),
      } as any);
    } catch {
      /* el monitoreo nunca rompe la operación */
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Apertura: snapshot del teórico + folio. (SUPERVISAR)
  // ─────────────────────────────────────────────────────────────────────────
  /**
   * ⛔⛔ `[ICR.M7]` **El umbral de recuento se DECIDE al abrir el folio. No nace en cero por
   * omisión.**
   *
   * ── El defecto, medido (prod, 2026-11-27, sólo lectura) ────────────────────────────────
   *
   * `recount_threshold_pct` es `notNullable().defaultTo(0)` (migración `20260618190000`) y los
   * dos guards que lo usan son `if (umbral > 0)`. Resultado: **8 de 8 folios de toda la
   * historia tienen umbral 0.00** — la red de seguridad nunca estuvo encendida. Con cero:
   *
   *   1. no corre el **count-back**: dos conteos que coinciden pero quedan lejísimos del
   *      teórico se auto-resuelven en vez de ir a revisión (y dos personas que escanearon el
   *      producto de al lado coinciden perfectamente);
   *   2. no se exige **motivo**: una diferencia material cierra el folio **sin que nadie
   *      escriba por qué**, y el ajuste se aplica igual.
   *
   * ── Lo que este freno hace, y lo que NO hace ──────────────────────────────────────────
   *
   * ⛔ **No inventa un número de tolerancia**: ése es del negocio y lo firma Edgar. Lo único
   * que exige es que alguien lo **decida**, y que elegir 0 sea una decisión escrita
   * (`recount_threshold_ack: true`) y no el default de un `signal(0)` en una pantalla.
   *
   * ⚠️ Esto **rompe a propósito** a cualquier cliente que abría folios sin mandar el campo:
   * el 400 nombra lo que se apaga. Es el punto.
   */
  private umbralDeRecuento(dto: {
    recount_threshold_pct?: number;
    recount_threshold_ack?: boolean;
  }): number {
    const QUE_APAGA =
      'Con umbral 0 se apagan DOS protecciones: (1) el recuento por tolerancia '
      + '—dos conteos que coinciden pero quedan lejos del teórico se auto-resuelven en vez de ir '
      + 'a revisión— y (2) la exigencia de motivo: una diferencia material cierra el folio sin '
      + 'que nadie escriba por qué.';
    const crudo = dto.recount_threshold_pct;
    if (crudo === undefined || crudo === null || (crudo as unknown) === '')
      throw new BadRequestException(
        `Falta decidir el umbral de tolerancia (recount_threshold_pct, 0-100). ${QUE_APAGA} `
        + 'Si quieres abrirlo igual con la red apagada, manda recount_threshold_pct: 0 y '
        + 'recount_threshold_ack: true.',
      );
    const n = Number(crudo);
    if (!Number.isFinite(n) || n < 0 || n > 100)
      throw new BadRequestException(
        'recount_threshold_pct debe ser un número entre 0 y 100 (por ciento de varianza contra el teórico).',
      );
    if (n === 0 && dto.recount_threshold_ack !== true)
      throw new BadRequestException(
        `Umbral 0 = sin red. ${QUE_APAGA} Si es lo que querés, mandá recount_threshold_ack: true.`,
      );
    if (n === 0)
      this.logger.warn(
        '[ICR.M7] Folio abierto con umbral de tolerancia 0 (declarado): sin count-back y sin '
        + 'exigencia de motivo para una diferencia material.',
      );
    return n;
  }

  async openCount(dto: OpenCountDto) {
    if (!UUID.test(dto.warehouse_id))
      throw new BadRequestException('warehouse_id inválido');
    const type = dto.type || 'full';
    // ⭐ `[ICR.Z.PRUEBA]` El folio de prueba por anaqueles: se valida ANTES que todo lo demás para
    // que el 400 diga lo que está mal (un `cycle` con anaqueles no es «un cíclico sin subconjunto»).
    const anaquelesPrueba = this.anaquelesDePrueba(dto, type);
    const esPrueba = anaquelesPrueba !== null;
    // ⛔ `[ICR.Z.PRUEBA]` Un folio de prueba NO congela el almacén: el congelamiento frena pedidos,
    // ajustes y la captura de ubicaciones en TODA la sucursal (`assertNotFrozen`, `assertNoCount`),
    // y una prueba de 1–3 anaqueles con la tienda abierta no puede parar la operación entera. El
    // cuadre a cero no lo necesita: ajusta contra la FOTO del corte, no contra la existencia viva.
    const freeze = esPrueba ? false : dto.freeze_movements !== false; // default true
    // ⭐ `[ICR.13+13.O6.C1]` El 13+13 se valida aquí, antes de tocar la base: la base lo niega igual (CHECK
    // `ck_inv_counts_13_13`), pero el 400 dice qué está mal en palabras.
    const trece = dto.method === METODO_13_13;
    if (dto.method !== undefined && dto.method !== null && dto.method !== 'dos_vueltas' && !trece)
      throw new BadRequestException(`method desconocido: ${String(dto.method)}`);
    let semilla13: string | null = null;
    if (trece) {
      if (type !== 'full') throw new BadRequestException('El inventario 13+13 es de un folio total (type full).');
      if (dto.blind_double_count === true) throw new BadRequestException('El inventario 13+13 es de una sola vuelta: no lleva doble conteo ciego.');
      if (dto.signer_user_id != null && !UUID.test(String(dto.signer_user_id))) throw new BadRequestException('signer_user_id inválido');
      if (dto.sample_seed !== undefined && (typeof dto.sample_seed !== 'string' || dto.sample_seed.trim().length < 8))
        throw new BadRequestException('sample_seed debe tener al menos 8 caracteres');
      semilla13 = dto.sample_seed?.trim() || randomUUID();
    }
    if (dto.recount_flow != null && dto.recount_flow !== 'differences') throw new BadRequestException(`recount_flow desconocido: ${String(dto.recount_flow)}`);
    if (dto.recount_flow === 'differences' && !trece) throw new BadRequestException('El reconteo de diferencias es del inventario 13+13 (method trece_mas_trece).');
    const blind = trece ? false : dto.blind_double_count !== false; // default true
    // ⭐ `[ICR.PB.4]` El preconteo es del 13+13 total: ahí la bodega se cuenta un día antes y se sella.
    const precount = dto.precount === true;
    if (precount && !trece) throw new BadRequestException('El preconteo de bodega es de un inventario 13+13.');

    // ── [IC.13] Un folio `cycle` SIN subconjunto es un folio TOTAL con otra etiqueta ──────
    //
    // El snapshot de más abajo NO se ramifica por `type`: sin `product_ids` siembra el
    // almacén entero. O sea que `type:'cycle'` solo pinta la palabra "Cíclico" en la lista
    // y en nada más — y como `freeze_movements` default es `true`, ese "parcial" además
    // CONGELA la sucursal, que es exactamente lo que `openCycleCount` evita a propósito
    // (su default de freeze es `false`).
    //
    // Medido: el diálogo de `/almacen/inventory/sessions` ofrecía "Cíclico (parcial)" y
    // mandaba justo esto — rótulo que miente y almacén congelado. El freno va acá y no en
    // la pantalla porque la pantalla es un cliente entre varios: así ningún otro puede
    // volver a pedir lo imposible. El camino del cíclico es `openCycleCount`, que resuelve
    // el subconjunto (clase ABC o lista) ANTES de llamar acá.
    const subset = (Array.isArray(dto.product_ids) && dto.product_ids.length > 0) || esPrueba;
    if (type === 'cycle' && !subset)
      throw new BadRequestException(
        'Un conteo cíclico necesita el subconjunto a contar (clase ABC o product_ids). '
          + 'Usa POST /commercial/inventory/counts/open-cycle. Sin subconjunto el folio sería TOTAL.',
      );

    // `[ICR.Z0.4]` El capitán es del evento TOTAL (etapa 1). En un cíclico no hay acta que firmar:
    // se rechaza en vez de guardarlo donde nadie lo va a leer.
    const captainId = dto.captain_user_id ? String(dto.captain_user_id) : null;
    if (captainId && !UUID.test(captainId)) throw new BadRequestException('captain_user_id inválido');
    if (captainId && type !== 'full')
      throw new BadRequestException('El capitán es del inventario TOTAL; un conteo cíclico no lo lleva.');

    // `[ICR.M7]` Va DESPUÉS de los frenos estructurales (un folio mal formado se rechaza por lo
    // que tiene mal, no por el umbral) y ANTES de tocar la base: un folio abierto no se puede
    // «volver a decidir».
    const recountThreshold = this.umbralDeRecuento(dto);

    return this.tk.run(async (trx) => {
      const uid = this.userId();

      const wh = await trx('commercial.warehouses')
        .where({ id: dto.warehouse_id })
        .first();
      if (!wh) throw new NotFoundException('Almacén no encontrado');

      // ⭐ `[ICR.R6c]` (D43) Un TOTAL real se abre sólo donde el inventario real está encendido: la veda hecha candado.
      // La prueba y el cíclico no se frenan. Va antes de todo lo que escribe.
      if (type === 'full' && !esPrueba) {
        const real = await leerInventarioReal(trx, wh);
        if (!inventarioRealPermite({ type, esPrueba, estado: real.estado }))
          throw new ConflictException(cuerpoConCodigo(409, 'Conflict', mensajeInventarioRealApagado(wh.name), CODIGO_INVENTARIO_REAL_APAGADO));
      }

      // `[ICR.Z0.4]` El capitán tiene que ser una persona que existe (la llave lo exigiría igual,
      // pero con un 500 que nadie sabe leer).
      if (captainId) {
        const cap = await trx('identity.users').where({ id: captainId }).first('id');
        if (!cap) throw new BadRequestException('El capitán elegido no existe.');
      }

      // ⭐ `[ICR.Z.PRUEBA]` El universo del folio de prueba: los productos que el mapa asigna a los
      // anaqueles elegidos. Pasan por el MISMO camino del subconjunto (`product_ids`): la foto sale
      // del libro real del corte, sin un segundo snapshot.
      const prueba = esPrueba && anaquelesPrueba
        ? await this.productosDeLosAnaqueles(trx, dto.warehouse_id, anaquelesPrueba)
        : null;
      const subsetIds: string[] = prueba ? prueba.productIds : Array.isArray(dto.product_ids) ? dto.product_ids : [];

      // ── [IC.15] La llave del folio vivo pasa de (almacén) a (almacén, RITMO) ─────────
      //
      // Antes el índice parcial permitía UN folio vivo por almacén, punto — así que el
      // diario y el mensual no podían coexistir y los tres ritmos de esta fase eran
      // imposibles. Ahora conviven, uno por ritmo.
      //
      // ⭐ `[ICR.13+13.E5]` (Edgar, 2026-12-08, en la prueba de La Piedad Abastos: *«que se pueda tener uno de prueba y
      // uno real, para que vayan contando la bodega»*). La llave del índice es (almacén, ritmo) y el diálogo no manda
      // ritmo: la prueba y el real caían los dos en `adhoc` y la prueba le QUITABA el lugar al real. Un folio de prueba
      // no ajusta nada (no va a Kepler y los reportes lo excluyen), así que toma su propio lugar: el ritmo
      // `RITMO_DEL_FOLIO_DE_PRUEBA`, que ningún folio real usa (medido en prod el 2026-12-08: los 23 folios son `adhoc`;
      // `v_count_clock` y los reportes excluyen `es_prueba`). ⚠️ Deuda con nombre: un ritmo propio `prueba` en el CHECK
      // (`commercial_inv_counts_ritmo_check`) pide migración; hasta entonces la prueba usa éste y lo DECLARA aquí.
      // Resultado: una prueba viva y un real vivo por almacén, nunca dos pruebas.
      const ritmo = esPrueba ? RITMO_DEL_FOLIO_DE_PRUEBA : dto.ritmo || 'adhoc';
      const openExisting = await trx('commercial.inventory_counts')
        .where({ warehouse_id: dto.warehouse_id, ritmo })
        .whereIn('status', VIVOS)
        .first();
      if (openExisting)
        throw new ConflictException(
          openExisting.es_prueba === true
            ? `Ya hay un folio de prueba abierto en este almacén (${openExisting.folio}). Ciérralo o cancélalo primero.`
            : `Ya existe un folio ${ritmo} abierto para este almacén (${openExisting.folio}). Ciérralo o cancélalo primero.`,
        );

      // ── [IC.15] ⛔ Y el freno que aflojar el índice OBLIGA a poner ────────────────────
      //
      // Permitir N folios vivos abre una puerta que antes estaba cerrada **por accidente**:
      // que el MISMO SKU esté en dos folios vivos a la vez. Dos personas lo cuentan por
      // separado, los dos folios se resuelven, y el segundo ajuste pisa al primero — un
      // descuadre fabricado por el sistema, imposible de distinguir de una merma real.
      //
      // No puede ser un índice: tendría que mirar la tabla de ítems Y el estado del folio
      // padre, y un índice parcial no cruza tablas. Va acá, antes de crear nada.
      // ⭐ `[ICR.Z.PRUEBA]` (Edgar, 2-dic: capacitar en Yurécuaro con el total real ya abierto) Un folio de
      // PRUEBA no ajusta nada —no va a Kepler (409 FOLIO_DE_PRUEBA) y las vistas de existencia lo excluyen—,
      // así que no hay segundo ajuste que pise al primero: el candado no aplica. Convive con el real por
      // otro ritmo (el índice único es almacén+ritmo).
      const choque = prueba ? null : await trx('commercial.inventory_count_items as i')
        .join('commercial.inventory_counts as c', 'c.id', 'i.count_id')
        .where('c.warehouse_id', dto.warehouse_id)
        .whereIn('c.status', VIVOS)
        // `[ICR.Z.PRUEBA]` Los renglones de un folio de PRUEBA no chocan: ese folio nunca ajusta.
        .whereRaw('c.es_prueba IS NOT TRUE')
        .modify((qb) => { if (subset) qb.whereIn('i.product_id', subsetIds); })
        .select('c.folio')
        .count<{ folio: string; n: string }[]>('* as n')
        .groupBy('c.folio')
        .first();
      if (choque)
        throw new ConflictException(
          `${choque.n} de los productos a contar ya están en el folio vivo ${choque.folio}. `
            + 'Un SKU no puede estar en dos conteos a la vez: el segundo ajuste pisaría al primero.',
        );

      // ── [IC.1] De dónde sale el TEÓRICO contra el que se va a contar ──────────────────
      //
      // El ODS es la fuente correcta por CONSTRUCCIÓN: se deriva del CDC, así que no puede
      // arrastrar valores fantasma. `commercial.stock` sí — su importer es un delta contra un
      // snapshot en disco que se desincroniza, y esas filas no se corrigen nunca (el caso
      // documentado: SKU 88009 en la 01, POS 2485 / ODS 2487 / tabla 3547).
      //
      // ⚠️ HONESTIDAD SOBRE EL TAMAÑO DEL BENEFICIO, medido hoy (2026-09-28): las dos fuentes
      // difieren en **90 SKUs de 21,941 (0.4%)**, 2,355 unidades en total — no en el ~9% que
      // sugeriría la brecha histórica contra el POS. El importer está mucho mejor que cuando
      // se midió aquello. El cambio se hace igual, porque un conteo se juzga SKU por SKU y
      // cada diferencia falsa cuesta el tiempo de alguien yendo al anaquel — pero no se
      // promete una mejora que no se midió.
      //
      // Preferencia: ERP (derivado del ODS) → inventory → commercial.
      // ⚠️ Se usa `v_erp_stock_on_hand` y NO `v_erp_stock_truth`: medido, la segunda hace
      //    timeout incluso acotada a un almacén (arbitra costo, que acá no hace falta — para
      //    contar se necesita la CANTIDAD). `v_erp_stock_on_hand` responde en ~312 ms para
      //    2,988 SKUs, que es aceptable en una operación puntual como abrir un folio.
      //
      // ⭐⭐ `[ICR.Z0.1]` **El folio TOTAL se siembra del LIBRO, con sus negativos** (plan de cuadre
      // a cero, etapa 3 y conflicto K1; principio 3 del §14.1).
      //
      // `v_erp_stock_on_hand` aplasta los negativos a 0 (`GREATEST(…, 0)`): un −5 sin ubicación no
      // entraba al folio y uno con ubicación entraba con teórico 0, falso. Y en el cuadre a cero un
      // −5 que nadie encuentra en el anaquel pasa a 0: ese ajuste es tan real como un faltante.
      // Medido en Yurécuaro el 2026-12-01 (mig 20261201213231): 2,246 renglones de libro, **217
      // negativos**, 31 ms.
      //
      // ⛔ No se le quita el piso a la vista compartida (la leen Existencia, el pedido, el BI…): el
      // folio total lee `analytics.v_inventory_count_book`, misma fuente y fórmula sin piso y sólo
      // ≠ 0. Los cíclicos y el adhoc con subconjunto siguen leyendo la hermana, sin cambio.
      // `stock_source = 'erp_libro'` lo DECLARA en el folio (ADR-056: el número dice con qué se
      // calculó).
      //
      // ⛔ Sin la vista, un folio total NO se abre: sembrarlo de la hermana dejaría fuera los
      // negativos en silencio — justo lo que esta pieza vino a cerrar (regla 11).
      let stockSource: 'erp_libro' | 'erp' | 'inventory' | 'commercial';
      let libroCnt = 0;
      if (type === 'full') {
        const reg = await trx.raw(`SELECT to_regclass('analytics.v_inventory_count_book') IS NOT NULL AS ok`);
        if (!(reg as { rows: { ok: boolean }[] }).rows[0]?.ok)
          throw new ConflictException(
            'No se puede abrir un inventario TOTAL: falta el libro con negativos '
              + '(analytics.v_inventory_count_book). Sin él la foto del corte dejaría fuera los negativos.',
          );
        const c = await trx('analytics.v_inventory_count_book')
          .where({ warehouse_id: dto.warehouse_id })
          .count<{ n: string }[]>('* as n');
        libroCnt = Number(c[0]?.n || 0);
      }
      const erpCnt = libroCnt > 0
        ? [{ n: '0' }]
        : await trx('analytics.v_erp_stock_on_hand')
          .where({ warehouse_id: dto.warehouse_id })
          .andWhere('qty_stock_units', '>', 0)
          .count<{ n: string }[]>('* as n');
      if (libroCnt > 0) {
        stockSource = 'erp_libro';
      } else if (Number(erpCnt[0]?.n || 0) > 0) {
        stockSource = 'erp';
      } else {
        const invCnt = await trx('inventory.warehouse_stock')
          .where({ warehouse_id: dto.warehouse_id })
          .count<{ n: string }[]>('* as n');
        stockSource = Number(invCnt[0]?.n || 0) > 0 ? 'inventory' : 'commercial';
      }

      const folio = await this.nextFolio(trx);

      const [count] = await trx('commercial.inventory_counts')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          warehouse_id: dto.warehouse_id,
          folio,
          type,
          ritmo,
          // `[ICR.PB.4]` En preconteo el folio nace 'open': sin foto, sin corte y SIN congelar (la tienda vende
          // mañana igual que hoy). El congelamiento se decide al cortar.
          status: precount ? 'open' : 'counting',
          freeze_movements: precount ? false : freeze,
          blind_double_count: blind,
          recount_threshold_pct: recountThreshold,
          stock_source: stockSource,
          // `[ICR.Z.PRUEBA]` El folio de prueba lo dice también en sus notas (la lista y el detalle
          // las muestran): qué anaqueles, por nombre.
          notes: prueba
            ? `[Folio de prueba] Anaqueles: ${prueba.codigos.join(', ')}.${dto.notes ? ` ${dto.notes}` : ''}`
            : dto.notes || null,
          started_at: trx.fn.now(),
          // `[ICR.Z.PRUEBA]` Sólo se nombran las columnas en un folio de prueba: un folio real no
          // depende de la migración 20261202105205 (y su DEFAULT false lo deja como real).
          ...(prueba ? { es_prueba: true, test_aisle_ids: trx.raw('?::uuid[]', [prueba.aisleIds]) } : {}),
          // `[ICR.Z0.4]` La HORA DE CORTE del folio total: `now()` es el inicio de ESTA transacción,
          // la misma que siembra la foto de abajo — foto y hora son el mismo instante por
          // construcción. Se abre con la tienda cerrada (etapa 3); el acta sale de aquí.
          // Sólo en `full` (y sólo se nombra la columna si se escribe: un cíclico no depende de
          // la migración 20261202000453).
          ...(type === 'full' && !precount ? { cut_at: trx.fn.now() } : {}),
          ...(captainId ? { captain_user_id: captainId } : {}),
          // `[ICR.13+13.O6.C1]` Sólo se nombran las columnas en un 13+13: un folio de siempre no depende de la
          // migración 20261204163437 (su DEFAULT lo deja en `dos_vueltas`).
          ...(trece
            ? { method: METODO_13_13, method_params: JSON.stringify(parametrosParaAbrir(dto.signer_user_id ?? null, dto.recount_flow === 'differences' ? PARAMETROS_DIFERENCIAS : undefined)), sample_seed: semilla13 }
            : {}),
          created_by: uid,
          updated_by: uid,
        })
        .returning('*');

      // ⭐ `[ICR.PB.4]` En preconteo NO hay foto: la toma el corte. Sin el libro, el corte no podría tomarla.
      if (precount) {
        if (stockSource !== 'erp_libro')
          throw new ConflictException('No se puede abrir en preconteo: el corte necesita el libro con negativos de esta sucursal y no tiene renglones.');
        this.logger.log(`[ICR.PB.4] Folio ${folio} abierto EN PRECONTEO para almacén ${wh.code}: sin foto, sin corte, sin congelar.`);
        await this.asegurarUniversoDelPreconteo(trx, count);
        return {
          stock_source: stockSource,
          expected_negative_items: null,
          cut_at: null,
          captain_user_id: captainId,
          id: count.id,
          folio,
          warehouse_id: dto.warehouse_id,
          warehouse_code: wh.code,
          status: count.status,
          type,
          freeze_movements: false,
          blind_double_count: blind,
          recount_threshold_pct: recountThreshold,
          recount_threshold_off: recountThreshold === 0,
          expected_items: 0,
          es_prueba: esPrueba,
          test_aisles: prueba ? prueba.codigos : [],
          method: METODO_13_13,
          /** `[ICR.PB.4]` true = abierto en preconteo: falta el corte. */
          precount: true,
        };
      }

      // Snapshot del teórico al abrir. Si `product_ids` viene (folio cíclico
      // acotado, ABC.2), siembra SOLO ese subset; si no, todo el almacén (full).
      // `subset` se calcula arriba, junto al freno de `[IC.13]` que lo exige para `cycle`.
      let snapInserted: any;
      // ⛔ (integración, decisión del PM 2-dic) Un total NO siembra los códigos de promoción (línea
      // «PROMOCIONES MKT» de Kepler): no se pueden contar en un anaquel y el cuadre a cero los mandaría
      // a 0. Se corrigen en Kepler; el informe (K) los lista aparte.
      const promociones = stockSource === 'erp_libro' ? await this.productosDePromocion(trx, wh) : [];
      if (stockSource === 'erp_libro') {
        // ⭐⭐ `[ICR.Z0.1]` La FOTO DEL CORTE de un folio total: TODO lo que el libro dice distinto
        // de cero —positivo o NEGATIVO, con su signo—, más lo ubicado que el libro da en cero o
        // ni conoce (`[ICR.M26]`, mismo criterio que la rama de abajo: lo ubicado tiene anaquel al
        // que mandar a alguien). Un producto en cero y sin ubicación sigue fuera: si aparece, lo
        // da de alta `submitCount` como sobrante.
        //
        // Unidad y factor: los del libro (misma fila que la cantidad, ADR-057). Lo ubicado que el
        // libro no trae toma el factor de la fila de la hermana si existe (allá sale en 0), o NULL:
        // nunca un factor inventado.
        // `[ICR.PB.4]` La consulta vive en `preconteo.ts`: el corte de un folio preconteado toma la MISMA foto.
        snapInserted = {
          rowCount: await sembrarFotoDelLibro(trx, {
            countId: count.id,
            warehouseId: dto.warehouse_id,
            promociones,
            subsetIds: subset ? subsetIds : null,
            alCortar: false,
          }),
        };
      } else if (stockSource === 'erp') {
        // [IC.1] El teórico sale del ERP (derivado del ODS, 100% contra el POS) y de paso
        // ESTAMPA la unidad: `display_box_factor` y `unit_source` vienen de la misma fila que
        // la cantidad, así que no hay que re-resolverlos después contra otra tabla y arriesgar
        // que no sean conmensurables (ADR-057: la unidad se resuelve una vez, con testigo).
        // ⚠️ `unit_source` puede venir NULL y se guarda NULL — no se rellena con 1. Un factor
        //    inventado es peor que un factor ausente: el ausente se ve.
        // ⭐⭐ `[ICR.M26]` **«Jamás debemos limitar los productos»** (Edgar, 2026-12-01).
        //
        // Esto sembraba sólo `qty_stock_units > 0`, o sea **sólo lo que el ERP cree que hay**.
        // Y el inventario físico existe justamente para encontrar lo que el ERP NO sabe: la
        // entrada que llegó y no se capturó, lo devuelto, lo mal ubicado. Un producto que el
        // sistema da en cero y está en el anaquel quedaba invisible.
        //
        // Medido en Yurécuaro el 2026-12-01, y es lo que decide la forma del arreglo:
        //   · 2,029 productos con existencia según el ERP   → entraban;
        //   ·    92 con UBICACIÓN y el ERP en cero          → NO entraban. Ahora sí;
        //   ·    22 con UBICACIÓN y sin fila en el ERP      → NO entraban. Ahora sí;
        //   · 1,033 en cero y SIN ubicación                 → siguen fuera, a propósito (abajo).
        //
        // ⛔ Por qué los 1,033 siguen fuera, y no es por ahorrar trabajo: `advancePass` exige
        // que NO quede un solo renglón sin contar para pasar de vuelta o cerrar. Un producto
        // sin ubicación y sin existencia no tiene anaquel al que mandar a nadie, así que nadie
        // podría contarlo nunca — y el folio **no cerraría jamás**. Serían 1,033 renglones
        // imposibles contra 2,143 reales.
        //
        // ⭐ Y no quedan sin red: si alguien ENCUENTRA uno de ésos, lo escanea y `submitCount`
        // le da de alta el renglón como sobrante con teórico 0 (el `else` de «sobrante
        // legítimo», más abajo en este mismo archivo). O sea que el límite ya no existe donde
        // importa: en lo que la persona tiene enfrente. Lo que la lista define es la
        // EXPECTATIVA, no la frontera.
        //
        // ⛔ `[ICR.T1.D5]` «Ubicado» sale de `v_product_bin_location`, no de unir las dos tablas
        // a mano: esa unión NO miraba `deleted_at`, así que un producto cuya asignación se dio
        // de baja (y en cero en el ERP) entraba al folio como si tuviera anaquel — justo el
        // renglón imposible de contar que el párrafo de arriba deja fuera. La vista ya filtra
        // la asignación borrada y la ubicación en `baja` (`active = (estado <> 'baja')`).
        snapInserted = await trx.raw(
          `WITH ubicados AS (
             SELECT DISTINCT v.product_id
               FROM commercial.v_product_bin_location v
              WHERE v.warehouse_id = ? AND v.tenant_id = public.current_tenant_id()
           ),
           universo AS (
             -- lo que el ERP conoce de este almacén: CON existencia, o con ubicación aunque
             -- la dé en cero. La unidad y el factor vienen de la misma fila que la cantidad.
             SELECT e.tenant_id, e.product_id,
                    e.qty_stock_units                  AS expected,
                    NULLIF(e.display_box_factor, 0)    AS factor,
                    e.unit_source
               FROM analytics.v_erp_stock_on_hand e
              WHERE e.warehouse_id = ? AND e.tenant_id = public.current_tenant_id()
                AND (e.qty_stock_units > 0 OR e.product_id IN (SELECT product_id FROM ubicados))
             UNION
             -- y lo que TIENE ubicación y el ERP ni conoce: teórico 0, sin factor inventado.
             SELECT public.current_tenant_id(), u.product_id, 0, NULL, NULL
               FROM ubicados u
              WHERE NOT EXISTS (
                      SELECT 1 FROM analytics.v_erp_stock_on_hand e2
                       WHERE e2.warehouse_id = ? AND e2.product_id = u.product_id
                         AND e2.tenant_id = public.current_tenant_id())
           )
           INSERT INTO commercial.inventory_count_items
             (tenant_id, count_id, product_id, aisle_id, location, expected_qty, status,
              unit_label, unit_factor, unit_source)
           SELECT un.tenant_id, ?, un.product_id, NULL::uuid, NULL::text, un.expected, 'pending',
                  NULL, un.factor, un.unit_source
             FROM universo un
            ${subset ? 'WHERE un.product_id = ANY(?::uuid[])' : ''}`,
          subset
            ? [dto.warehouse_id, dto.warehouse_id, dto.warehouse_id, count.id, subsetIds]
            : [dto.warehouse_id, dto.warehouse_id, dto.warehouse_id, count.id],
        );
      } else if (stockSource === 'inventory') {
        // por sku desde inventory.warehouse_stock (catálogo del almacén)
        snapInserted = await trx.raw(
          `INSERT INTO commercial.inventory_count_items
             (tenant_id, count_id, product_sku, location, expected_qty, status)
           SELECT ws.tenant_id, ?, ws.sku, NULL, ws.quantity, 'pending'
             FROM inventory.warehouse_stock ws
            WHERE ws.warehouse_id = ? AND ws.tenant_id = public.current_tenant_id()
            ${subset ? 'AND ws.sku IN (SELECT cp.sku FROM catalog.products cp WHERE cp.id = ANY(?::uuid[]) AND cp.tenant_id = public.current_tenant_id())' : ''}`,
          subset ? [count.id, dto.warehouse_id, subsetIds] : [count.id, dto.warehouse_id],
        );
      } else {
        // por product_id desde commercial.stock.
        //
        // ⛔ `[ICR.T0]` El renglón nace SIN rack (`aisle_id` NULL) en los dos caminos —éste y el
        // del ERP, arriba—. Antes se copiaba `commercial.stock.aisle_id` (PA.4, «foto del
        // pasillo»), que apunta a `warehouse_aisles`: el catálogo muerto. Desde `[ICR.M8b]` la
        // llave de `inventory_count_items.aisle_id` va a `warehouse_bins`, así que un id viejo
        // hacía fallar la apertura entera (23503 → 500), y si no fallaba era un rack que la cola
        // no reconoce y que encendía el candado PA.4b contra quien sí estaba en su anaquel. El
        // rack de una captura es donde la persona está parada (`dto.aisle_id`), no éste.
        snapInserted = await trx.raw(
          `INSERT INTO commercial.inventory_count_items
             (tenant_id, count_id, product_id, aisle_id, location, expected_qty, status)
           SELECT s.tenant_id, ?, s.product_id, NULL::uuid, NULL::text, s.quantity, 'pending'
             FROM commercial.stock s
            WHERE s.warehouse_id = ? AND s.tenant_id = public.current_tenant_id()
            ${subset ? 'AND s.product_id = ANY(?::uuid[])' : ''}`,
          subset ? [count.id, dto.warehouse_id, subsetIds] : [count.id, dto.warehouse_id],
        );
      }

      const expectedItems = snapInserted.rowCount ?? 0;
      if (expectedItems === 0)
        throw new BadRequestException(
          `El almacén no tiene productos con stock para contar${subset ? ' en el subconjunto indicado' : ''}; no se abrió folio.`,
        );
      // `[ICR.Z0.1]` Cuántos entraron en NEGATIVO: se devuelve para que la pantalla lo diga al
      // abrir (y para medirlo contra el libro). Sólo tiene sentido en la foto del libro.
      let negativos: number | null = null;
      if (stockSource === 'erp_libro') {
        const [{ n }] = await trx('commercial.inventory_count_items')
          .where({ count_id: count.id })
          .andWhere('expected_qty', '<', 0)
          .count<{ n: string }[]>('* as n');
        negativos = Number(n || 0);
      }
      this.logger.log(
        `Folio ${folio} abierto para almacén ${wh.code} con ${expectedItems} SKUs snapshot (fuente=${stockSource}${negativos != null ? `, ${negativos} negativos` : ''}, freeze=${freeze}, blind=${blind}, umbral=${recountThreshold}%).`,
      );

      return {
        /** `[ICR.Z0.1]` De dónde salió la foto: `erp_libro` = libro con negativos (folio total). */
        stock_source: stockSource,
        /** `[ICR.Z0.1]` Renglones sembrados con teórico NEGATIVO (null si la fuente no los admite). */
        expected_negative_items: negativos,
        /** `[ICR.Z0.4]` Hora de corte (ISO): null en un cíclico. */
        cut_at: count.cut_at ? new Date(count.cut_at).toISOString() : null,
        captain_user_id: captainId,
        id: count.id,
        folio,
        warehouse_id: dto.warehouse_id,
        warehouse_code: wh.code,
        status: count.status,
        type,
        freeze_movements: freeze,
        blind_double_count: blind,
        /** `[ICR.M7]` Lo que se decidió, de vuelta: un folio no debería «enterarse después». */
        recount_threshold_pct: recountThreshold,
        /** `[ICR.M7]` `true` = se abrió a propósito sin count-back y sin exigencia de motivo. */
        recount_threshold_off: recountThreshold === 0,
        expected_items: expectedItems,
        /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: sus lotes NO se exportan a Kepler. */
        es_prueba: esPrueba,
        /** `[ICR.Z.PRUEBA]` Los anaqueles del folio de prueba, por su código. `[]` en un folio real. */
        test_aisles: prueba ? prueba.codigos : [],
        /** `[ICR.13+13.O6.C1]` El método con que corre el folio. La semilla NO viaja: está en la base. */
        method: trece ? METODO_13_13 : 'dos_vueltas',
      };
    });
  }

  /**
   * `[ICR.Z.PRUEBA]` Valida `aisle_ids` (sin tocar la base). `null` = no es folio de prueba.
   * Sólo con `type: 'full'`, de 1 a `MAX_ANAQUELES_PRUEBA` ids válidos, sin repetir, y sin
   * `product_ids` (el universo lo pone el mapa, no una lista).
   */
  private anaquelesDePrueba(dto: OpenCountDto, type: 'full' | 'cycle'): string[] | null {
    if (dto.aisle_ids === undefined || dto.aisle_ids === null) return null;
    if (type !== 'full')
      throw new BadRequestException(
        'El folio de prueba por anaqueles es un inventario TOTAL (type: full): con un conteo cíclico no se eligen anaqueles.',
      );
    if (!Array.isArray(dto.aisle_ids))
      throw new BadRequestException('aisle_ids debe ser una lista de anaqueles.');
    const ids = [...new Set(dto.aisle_ids.map((x) => String(x)))];
    if (ids.length < 1 || ids.length > MAX_ANAQUELES_PRUEBA)
      throw new BadRequestException(`Un folio de prueba lleva de 1 a ${MAX_ANAQUELES_PRUEBA} anaqueles.`);
    if (ids.some((x) => !UUID.test(x))) throw new BadRequestException('aisle_ids trae un id inválido.');
    if (Array.isArray(dto.product_ids) && dto.product_ids.length)
      throw new BadRequestException('Un folio de prueba toma sus productos de los anaqueles: no mandes product_ids.');
    return ids;
  }

  /**
   * `[ICR.Z.PRUEBA]` Los productos que el MAPA asigna a los anaqueles elegidos (todas sus
   * ubicaciones activas: el rack físico es zona + pasillo + rack, cada nivel es una ubicación).
   * «Asignado» sale de `v_product_bin_location` (la misma definición que la cola y la compuerta:
   * sin asignaciones borradas ni ubicaciones dadas de baja).
   *
   * Cada id tiene que ser un rack ACTIVO de este almacén; si no, 400 (no se abre un folio sobre un
   * anaquel que el mapa no conoce). Sin productos asignados, 400: un folio vacío no prueba nada.
   */
  private async productosDeLosAnaqueles(
    trx: Knex.Transaction,
    warehouseId: string,
    aisleIds: string[],
  ): Promise<{ aisleIds: string[]; codigos: string[]; productIds: string[] }> {
    // Las lecturas del mapa físico viven en `folio-de-prueba.sql.ts` (identidad del rack contra
    // `warehouse_bins`, como la cola; la ubicación del producto, de `v_product_bin_location`).
    const racks = await leerRacksElegidos(trx, warehouseId, aisleIds);
    if (racks.length !== aisleIds.length)
      throw new BadRequestException(
        `${aisleIds.length - racks.length} de los anaqueles elegidos no son anaqueles activos del mapa de este almacén.`,
      );
    const productIds = await leerProductosDeLosRacks(trx, aisleIds);
    if (!productIds.length)
      throw new BadRequestException(
        'Los anaqueles elegidos no tienen productos asignados en el mapa: elige anaqueles con mercancía ubicada.',
      );
    return { aisleIds: racks.map((r) => r.id), codigos: racks.map((r) => r.code), productIds };
  }

  /**
   * `[ICR.Z.PRUEBA]` Los anaqueles del mapa que se pueden elegir para un folio de prueba: los
   * racks activos del almacén (misma elección de id que `v_warehouse_racks`: la ubicación de menor
   * nivel) con cuántos niveles tienen y cuántos productos les asigna el mapa. En orden de recorrido.
   *
   * ⚠️ Va contra `warehouse_bins` y no contra la vista por lo mismo que la cola (`ensureQueue`):
   * la vista calcula la tabla entera antes de filtrar la sucursal. El `DISTINCT ON … ORDER BY` es
   * el de la vista: si tocás la vista, tocá esto.
   */
  async anaquelesParaPrueba(warehouseId: string): Promise<AnaquelParaPrueba[]> {
    if (!UUID.test(warehouseId ?? '')) throw new BadRequestException('warehouse_id inválido');
    return this.tk.run(async (trx) => {
      const rows = await leerAnaquelesParaPrueba(trx, warehouseId);
      return rows.map((r) => ({ ...r, niveles: Number(r.niveles), productos: Number(r.productos) }) as AnaquelParaPrueba);
    });
  }

  /** ⭐ `[ICR.R6c]` (D43) Si el inventario real está encendido en la sucursal de este almacén, y quién lo movió. */
  async inventarioReal(warehouseId: string): Promise<EstadoDeLaSucursal> {
    if (!UUID.test(warehouseId ?? '')) throw new BadRequestException('warehouse_id inválido');
    return this.tk.run(async (trx) => {
      const wh = await trx('commercial.warehouses').where({ id: warehouseId }).first('id', 'code', 'kepler_code');
      if (!wh) throw new NotFoundException('Almacén no encontrado');
      return leerInventarioReal(trx, wh);
    });
  }

  /**
   * ⭐ `[ICR.R6c]` (D43) Encender o apagar el inventario real de la sucursal de este almacén. Se enciende cuando su
   * simulacro está aprobado; la nota dice por qué y queda con quién y cuándo. Una sucursal que el interruptor no
   * conoce no se enciende: ahí el candado no aplica.
   */
  async cambiarInventarioReal(warehouseId: string, dto: { encendida?: unknown; nota?: unknown }): Promise<EstadoDeLaSucursal> {
    if (!UUID.test(warehouseId ?? '')) throw new BadRequestException('warehouse_id inválido');
    if (typeof dto?.encendida !== 'boolean') throw new BadRequestException('Falta encendida (true/false).');
    const encendida = dto.encendida;
    const nota = typeof dto.nota === 'string' && dto.nota.trim() ? dto.nota.trim().slice(0, 300) : null;
    if (encendida && !nota) throw new BadRequestException('Para encenderlo, di por qué (por ejemplo, el simulacro que se aprobó).');
    const uid = this.userId();
    return this.tk.run(async (trx) => {
      const wh = await trx('commercial.warehouses').where({ id: warehouseId }).first('id', 'code', 'kepler_code', 'name');
      if (!wh) throw new NotFoundException('Almacén no encontrado');
      const antes = await leerInventarioReal(trx, wh);
      if (antes.estado === 'sin_tabla') throw new ConflictException('El interruptor no existe todavía en esta base.');
      if (antes.estado === 'no_aplica' || !antes.sucursal)
        throw new BadRequestException(`${wh.name} no es una sucursal del interruptor: ahí el inventario real no se frena.`);
      await trx('commercial.kepler_push_switch')
        .insert({ tenant_id: trx.raw('public.current_tenant_id()'), sucursal: antes.sucursal, tipo: TIPO_INVENTARIO_REAL, encendida, nota, created_by: uid, updated_by: uid })
        .onConflict(['tenant_id', 'sucursal', 'tipo'])
        .merge({ encendida, nota, updated_by: uid, updated_at: trx.fn.now() });
      this.logger.log(`[ICR.R6c] Inventario real ${antes.sucursal} (${wh.name}) → ${encendida ? 'ENCENDIDO' : 'apagado'} por ${uid ?? 'system'}: ${nota ?? '—'}`);
      return leerInventarioReal(trx, wh);
    });
  }

  /**
   * ABC.2 — abre un folio CÍCLICO acotado: cuenta solo los productos de una clase
   * ABC (o una lista explícita), no todo el almacén. Default freeze=false (un
   * cíclico no congela el almacén; el guard de integridad ya está scopeado a los
   * productos del folio). Ver FASE_ABC_CYCLE_COUNT.md.
   */
  async openCycleCount(dto: OpenCycleCountDto) {
    if (!UUID.test(dto.warehouse_id)) throw new BadRequestException('warehouse_id inválido');
    const maxItems = Math.min(2000, Math.max(1, Number(dto.max_items) || 100));

    let productIds: string[];
    if (Array.isArray(dto.product_ids) && dto.product_ids.length) {
      productIds = dto.product_ids.slice(0, maxItems);
    } else if (dto.abc_class) {
      const cls = String(dto.abc_class).toUpperCase();
      if (!['A', 'B', 'C'].includes(cls)) throw new BadRequestException('abc_class debe ser A, B o C');
      productIds = await this.tk.run((trx) =>
        trx('commercial.abc_classification')
          .where({ warehouse_id: dto.warehouse_id, abc_class: cls })
          .orderBy('annual_value', 'desc')
          .limit(maxItems)
          .pluck('product_id'),
      );
      if (!productIds.length)
        throw new ConflictException(
          `No hay productos clase ${cls} en este almacén. Corre "Recalcular ABC" primero (POST /commercial/inventory/abc/refresh).`,
        );
    } else {
      throw new BadRequestException('Especifica abc_class o product_ids.');
    }

    return this.openCount({
      warehouse_id: dto.warehouse_id,
      type: 'cycle',
      ritmo: dto.ritmo,
      freeze_movements: dto.freeze_movements ?? false, // cíclico NO congela el almacén por default
      blind_double_count: dto.blind_double_count,
      recount_threshold_pct: dto.recount_threshold_pct,
      recount_threshold_ack: dto.recount_threshold_ack,
      notes: dto.notes || `Conteo cíclico${dto.abc_class ? ` clase ${String(dto.abc_class).toUpperCase()}` : ''}`,
      product_ids: productIds,
    });
  }

  private async nextFolio(trx: any): Promise<string> {
    // Año en TZ MX (no la del server) para que el folio no cambie de año ~6h antes.
    const year = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(new Date()),
    );
    const [{ current_value }] = await trx.raw(
      `INSERT INTO commercial.inventory_count_sequences (tenant_id, year, current_value)
       VALUES (public.current_tenant_id(), ?, 1)
       ON CONFLICT (tenant_id, year) DO UPDATE
         SET current_value = inventory_count_sequences.current_value + 1,
             updated_at = now()
       RETURNING current_value`,
      [year],
    ).then((r: any) => r.rows);
    return `INV-${year}-${String(current_value).padStart(5, '0')}`;
  }

  /** Baseline de la varianza: en folios NO congelados, el libro AL MOMENTO DEL
   *  CONTEO (book_at_count) para no contar las ventas del período como merma;
   *  congelados (o sin snapshot) usan el teórico de apertura. */
  private varianceBaseline(count: any, item: any): number {
    // ⭐ `[ICR.Z1.9]` En un folio TOTAL la diferencia es SIEMPRE contra la foto (`expected_qty`, que
    // desde `[ICR.Z0.1]` siembra el libro con negativos), congelado o no: el ajuste se aplica como
    // diferencia y lo vendido después del corte no entra. `book_at_count` lee `commercial.stock`,
    // muerta desde el 25-nov (anexo de escritores, R3): con ella un total no congelado comparaba
    // contra 0 y la regla del libro ≤ 0 lo volvía «sobrante por verificar». Cíclicos, sin cambio.
    if (count.type === 'full') return Number(item.expected_qty);
    if (!count.freeze_movements && item.book_at_count != null) return Number(item.book_at_count);
    return Number(item.expected_qty);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // `[ICR.M3]` La CAPTURA es la unidad del conteo
  // ─────────────────────────────────────────────────────────────────────────
  /**
   * La llave de IDENTIDAD de una captura dentro de una vuelta: **el rack y la persona**.
   *
   * `null` es un valor con significado en las dos: «sin rack» es el montón que alguien tiene
   * que cerrar y es un rack más, no la ausencia de uno. Por eso se mapea a una cadena fija y
   * no se descarta — si dos capturas sin rack de la misma persona cayeran en identidades
   * distintas, una corrección se volvería una suma y el inventario se duplicaría.
   */
  private static llaveDeCaptura(c: { aisle_id: string | null; applied_by: string | null }): string {
    return `${c.aisle_id ?? '@sin-rack'}|${c.applied_by ?? '@sin-persona'}`;
  }

  /**
   * Las capturas **vivas** de una vuelta, **por identidad y en orden**.
   *
   * ⭐⭐ `[ICR.Z1.14]` Es un PLIEGUE de la bitácora, no «la más reciente»:
   *   · `add` se agrega a lo que la identidad ya tenía (suma: no depende del orden de llegada);
   *   · `replace` —y `null`, todo lo anterior a Z1.14 y lo que manda una pantalla vieja— deja la
   *     identidad SÓLO con esa captura (corrige: es lo que siempre fue);
   *   · `undo` no cuenta, y saca del pliegue la captura que deshace **si es de la misma persona**
   *     (nadie deshace lo de otro). Sin importar en qué orden llegaron: la cola sin red puede
   *     subir el deshacer antes que la captura y el resultado es el mismo.
   *
   * ⚠️ `filas` tiene que venir ordenada ASC por `(applied_at, scan_uuid)`: un `replace` borra lo
   * anterior de su identidad, así que el orden decide qué es «anterior». Una captura sin
   * `quantity_native` (las 11 filas de bitácora anteriores a `[ICR.M3]`) **no entra**: no se
   * sabe cuánto fue, y un NULL no se rellena con cero.
   */
  private capturasVivas(filas: CapturaDeConteo[], slot: string): Map<string, CapturaDeConteo[]> {
    const deshechas = new Map<string, Set<string | null>>();
    for (const f of filas) {
      if (f.capture_kind !== 'undo' || !f.undoes_scan_uuid) continue;
      const quien = deshechas.get(f.undoes_scan_uuid) ?? new Set<string | null>();
      quien.add(f.applied_by);
      deshechas.set(f.undoes_scan_uuid, quien);
    }
    const vivas = new Map<string, CapturaDeConteo[]>();
    for (const f of filas) {
      if (f.slot !== slot) continue;
      if (f.capture_kind === 'undo') continue;
      if (f.quantity_native == null) continue;
      if (deshechas.get(f.scan_uuid)?.has(f.applied_by)) continue;
      const k = InventoryCountService.llaveDeCaptura(f);
      if (f.capture_kind === 'add') vivas.set(k, [...(vivas.get(k) ?? []), f]);
      else vivas.set(k, [f]);
    }
    return vivas;
  }

  /**
   * ⭐ `count_N` = la **SUMA** de las capturas vivas de esa vuelta. Sigue viviendo en la unidad
   * del teórico (cada captura se guarda ya normalizada), así que todo lo que compara contra
   * `expected_qty` —varianza, cobertura, cierre— no se entera. Lo que cambia es que ya no se
   * teclea: se **deriva**.
   */
  private sumaDeCapturas(vivas: Map<string, CapturaDeConteo[]>): number {
    let s = 0;
    for (const lista of vivas.values()) for (const c of lista) s += Number(c.quantity_native);
    return +s.toFixed(3);
  }

  /** `[ICR.Z1.14]` Las columnas de la bitácora que lee el pliegue. */
  private static readonly COLUMNAS_DE_CAPTURA = [
    'scan_uuid', 'item_id', 'slot', 'aisle_id', 'applied_by', 'applied_at', 'quantity_native',
    'capture_kind', 'undoes_scan_uuid', 'unit', 'unit_factor',
  ] as const;

  /**
   * ⛔ `[ICR.Z1.14]` **Una captura sin equivalencia que la definición compartida no ve.**
   *
   * `SIN_EQUIVALENCIA` mira la ÚLTIMA fila de cada identidad (`DISTINCT ON`), que era la viva
   * cuando la última reemplazaba. Con `add`, «10 CJA sin factor + 5 PZA» en el mismo rack suma 15
   * y la última fila (las piezas) dice «factor conocido»: el renglón quedaría comparando cajas
   * contra piezas sin que nada lo frene. Si pasa, el renglón lo dice en sus columnas
   * (`count_N_unit` con `count_N_factor` en NULL), que es la otra mitad de esa misma definición.
   * `null` = no hay nada escondido.
   */
  private static sinEquivalenciaEscondida(
    filas: CapturaDeConteo[],
    vivas: Map<string, CapturaDeConteo[]>,
  ): string | null {
    const ultimaPorIdentidad = new Map<string, string>();
    for (const f of filas) {
      if (f.quantity_native == null) continue;
      ultimaPorIdentidad.set(`${f.slot}|${InventoryCountService.llaveDeCaptura(f)}`, f.scan_uuid);
    }
    for (const lista of vivas.values()) {
      for (const c of lista) {
        if (c.unit == null || c.unit_factor != null) continue;
        if (ultimaPorIdentidad.get(`${c.slot}|${InventoryCountService.llaveDeCaptura(c)}`) !== c.scan_uuid) return c.unit;
      }
    }
    return null;
  }

  /** `[ICR.Z1.14]` Lo propio en la identidad: «llevas 18 (12 + 6)». Es su número: no rompe la ceguera. */
  private static loPropio(lista: CapturaDeConteo[] | undefined): { own_total: number | null; own_parts: number[] } {
    const partes = (lista ?? []).map((c) => Number(c.quantity_native));
    return {
      own_total: partes.length ? +partes.reduce((a, b) => a + b, 0).toFixed(3) : null,
      own_parts: partes,
    };
  }

  /**
   * ¿Esta persona participó en esta vuelta de este renglón?
   *
   * ⛔ Mira **todas** las filas, no sólo las vivas: para la segregación de funciones lo que
   * importa es haber sido testigo, y una captura corregida después igual se hizo. Es lo que
   * impide que alguien sea su propio segundo conteo ahora que `counted_by_N` guarda sólo a
   * quien capturó **último** y ya no a quien capturó **único**.
   */
  private contribuyo(filas: CapturaDeConteo[], slot: string, uid: string | null): boolean {
    if (!uid) return false;
    return filas.some((f) => f.slot === slot && f.applied_by === uid);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Conteo CIEGO. (CONTAR) — nunca devuelve expected_qty.
  // ─────────────────────────────────────────────────────────────────────────
  /**
   * `[ICR.8E.19]` Este mismo servicio, escribiendo DENTRO de la transacción de quien llama: la captura queda con lo demás
   * o no queda. Lo que va después de confirmar (el aviso en vivo y la calificación del doble conteo) no corre aquí: la
   * transacción sigue abierta. Quien llama ya tiene su contexto de tenant.
   */
  enLaTransaccion(trx: Knex.Transaction): Pick<InventoryCountService, 'submitCount'> {
    return Object.assign(Object.create(this) as InventoryCountService, {
      tk: { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => fn(trx) },
      emitMonitor: () => undefined,
      calificarRenglonSiQuedoCompleto: async () => undefined,
    });
  }

  /**
   * `[ICR.8E.1]` `porSupervisor`: la captura ya la había rechazado el servidor y el supervisor decidió que entre. Entra a
   * nombre de quien contó aunque ya no esté en el equipo o su nivel sea hoy de otra persona. Las demás reglas no cambian.
   */
  async submitCount(countId: string, dto: SubmitCountDto, opts: { porSupervisor?: boolean } = {}): Promise<CapturaRepetida | CapturaAplicada> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    // ⭐ `[ICR.Z1.14]` Deshacer no trae cantidad ni producto: es otra intención, por su propia puerta.
    // El contrato de lo que devuelve deshacer está en `deshacerCaptura`; `never` deja intacto el de capturar.
    if (dto.undo_of != null) return (await this.deshacerCaptura(countId, dto)) as never;
    if (dto.capture_kind != null && dto.capture_kind !== 'add' && dto.capture_kind !== 'replace')
      throw new BadRequestException("capture_kind debe ser 'add' o 'replace'");
    // ⭐ `[ICR.R2d]` «No hay» es una captura que suma 0, marcada: se valida su forma y se normaliza a `add`.
    if (dto.none_found != null) dto = InventoryCountService.formaDeNoHay(dto);
    if (typeof dto.quantity !== 'number' || dto.quantity < 0)
      throw new BadRequestException('quantity debe ser número >= 0');
    /*
      ⛔⛔ `[ICR.M14]` **Un CÓDIGO DE BARRAS no es una cantidad.** Si el escáner dispara con el
      foco en el campo de cantidad —pasa, porque el guard `[IC.F7]` devuelve el foco al código
      sólo cuando el código NO se reconoció— el código entra como el conteo, y además ese
      producto queda sin contar. Dos defectos de un disparo, y ninguno hace ruido: el renglón
      queda con un número enorme que nadie mira hasta la reconciliación.

      El tope sale de medir, no de la intuición: la cantidad más grande de toda la historia del
      conteo es 110,844 (p99.9 = 13,304), y 12,805 de 13,026 códigos de barras (98.3 %) tienen
      12 a 14 dígitos, o sea valen 1e11 o más. Un millón es nueve veces el máximo histórico y
      rechaza TODOS los códigos. El frontend también lo acota, pero eso es comodidad: la
      validación vive acá, porque la captura también entra por la cola offline.
    */
    if (dto.quantity > TOPE_CANTIDAD_CONTADA)
      throw new BadRequestException(
        `La cantidad ${dto.quantity} supera el tope de ${TOPE_CANTIDAD_CONTADA}. ` +
          '¿Se escaneó un código de barras dentro del campo de cantidad?',
      );
    if (!dto.product_id && !dto.barcode)
      throw new BadRequestException('Se requiere product_id o barcode');
    // ⭐ `[ICR.Z1.4]` La forma de la captura mixta se valida antes de abrir la transacción.
    if (dto.partes != null) InventoryCountService.validarFormaDeLasPartes(dto);

    const result = await this.tk.run(async (trx) => {
      const uid = this.userId();
      // Fail-closed: sin usuario no se puede atribuir el conteo (rompería la
      // segregación de funciones aguas abajo).
      if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede registrar el conteo.');

      // OFF.0 — FOR UPDATE: serializa por folio (excluye con reconcile) → ni el
      // status ni current_pass cambian entre la lectura y la escritura. A ritmo
      // humano de conteo la serialización por folio es imperceptible.
      const count = await trx('commercial.inventory_counts')
        .where({ id: countId })
        .forUpdate()
        .first();
      if (!count) throw new NotFoundException('Folio no encontrado');

      // OFF.0 — idempotencia: si este escaneo ya se aplicó (replay de la cola
      // offline), no-op. Se chequea ANTES de los guards: un escaneo ya aplicado
      // no debe re-evaluarse (p. ej. si el folio avanzó o cerró después).
      if (dto.scan_uuid) {
        const prior = await trx('commercial.inventory_count_scan_log')
          .where({ count_id: countId, scan_uuid: dto.scan_uuid })
          .first();
        if (prior) {
          // ⭐ `[ICR.Z1.17]` El repetido dice A QUÉ producto entró: si el supervisor ya le puso nombre a
          //    un escaneo sin nombre, el teléfono lo saca de su bandeja y lo dice («ya le puso nombre: …»).
          // Es un dato de cortesía: si no se puede leer, el repetido sigue siendo repetido.
          let it: { product_id: string | null; product_name: string | null } | undefined;
          try {
            it = (await trx('commercial.inventory_count_items as i')
              .leftJoin('public.products as p', 'p.id', 'i.product_id')
              .where('i.id', prior.item_id)
              .first('i.product_id', 'p.nombre as product_name')) as typeof it;
          } catch { it = undefined; }
          const repetida: CapturaRepetida = {
            ok: true, duplicate: true, item_id: prior.item_id, slot: prior.slot, quantity: dto.quantity,
            product_id: it?.product_id ?? null, product_name: it?.product_name ?? null,
          };
          return repetida;
        }
      }

      // ⛔ `[ICR.8E.1]` Lo que el supervisor descartó no entra después porque el teléfono lo reenvíe.
      if (dto.scan_uuid) {
        const descartada = await motivoDelDescarte(trx, countId, dto.scan_uuid);
        if (descartada)
          throw new ConflictException(cuerpoConCodigo(409, 'Conflict', `Esta captura se descartó: ${descartada}`, 'CAPTURA_DESCARTADA'));
      }

      // ⭐ `[ICR.PB.4]` En preconteo se captura, pero sólo en un nivel de la reserva de quien captura.
      const precontando = enPreconteo(count);
      if (!precontando && count.status !== 'counting' && count.status !== 'review')
        throw new ConflictException(
          cuerpoConCodigo(
            409,
            'Conflict',
            `El folio está en estado '${count.status}'; no admite conteos.`,
            'FOLIO_NO_ADMITE_CONTEOS',
          ),
        );
      if (precontando) await exigirNivelDeLaReserva(trx, countId, uid, dto.bin_id);
      if (precontando) await this.asegurarUniversoDelPreconteo(trx, count);

      /*
        ⛔ `[ICR.13+13.O5]` (D3) **En un 13+13 la captura sólo SUMA, y sólo en la única vuelta.**
        «Corregir» (`replace`, o sin tipo: la pantalla vieja) reemplaza todo lo que esa persona anotó de ese producto
        en el anaquel, sin mirar el nivel (S8): corregir el nivel 4 borra lo anotado en el nivel 2. En un método
        que cuenta por nivel eso borra un nivel entero sin decirlo. Se deshace la captura y se anota otra vez.
        Y una captura de «segunda vuelta» o de desempate no existe en un 13+13: el recuento va por su cola
        (`Recuento13Service`). El motor la dejaría como «no modelado»; aquí se rechaza con su motivo.
        Va DESPUÉS de la idempotencia: una captura que ya entró se sigue reconociendo como repetida.
      */
      if (es1313(count)) {
        if (dto.recount || dto.capture_pass === 2)
          throw new ConflictException(
            cuerpoConCodigo(409, 'Conflict', 'Este inventario es de una sola vuelta: el recuento se hace desde «Recontar».', 'UNA_VUELTA_EN_13_13'),
          );
        if (dto.capture_kind !== 'add')
          throw new ConflictException(
            cuerpoConCodigo(409, 'Conflict', 'En este inventario no se corrige: deshaz la captura y anótala otra vez.', 'SOLO_SUMA_EN_13_13'),
          );
      }

      // Opt-in (Fase I.4): si el folio tiene contadores asignados, solo ellos cuentan.
      // PA.4b: si además están asignados a pasillos específicos (tablero PA.3),
      // cada contador solo cuenta SKUs de SU(S) pasillo(s).
      const counters = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, assignment_role: 'counter' })
        .select('user_id', 'aisle_id');
      // ⛔ `[ICR.13+13.E14]` En un 13+13 sin contadores nadie captura: no hay «modo abierto».
      if (!opts.porSupervisor && (counters.length || es1313(count)) && !counters.some((a) => a.user_id === uid)) {
        throw new ForbiddenException(
          'No estás asignado como contador de este folio.',
        );
      }
      // Scoped solo si TODAS mis filas son aisle-scoped; una fila aisle_id NULL =
      // contador folio-wide (modo I.4) → sin restricción de pasillo.
      const myAisles = counters.filter((a) => a.user_id === uid).map((a) => a.aisle_id);
      const aisleScoped = myAisles.length > 0 && myAisles.every((x) => x != null);
      const myAisleSet = new Set<string>(myAisles.filter(Boolean));

      // Resolver producto según la fuente del folio.
      const isInv = count.stock_source === 'inventory';
      let productId: string | null = dto.product_id || null;
      let productSku: string | null = null;
      // `[IC.UB1]` Ya no hay una variable `location` arrastrada desde `public.products`: esa
      // columna es la constante `Z000` en los 11,816 productos que la traen. La ubicación se
      // resuelve contra el catálogo de `/almacen/ubicaciones`, más abajo y por almacén.
      let prodName: string | null = null;
      /** `[ICR.M11]` Lo que se supo del código escaneado; `null` si vino `product_id` directo. */
      let codigoResuelto: CodigoResuelto | null = null;

      if (isInv) {
        // inventory.products por barcode o sku
        const code = String(dto.barcode || dto.product_id || '').trim();
        if (!code) throw new BadRequestException('Se requiere barcode o sku');
        const prod = await this.resolveInvByCode(trx, code);
        if (!prod)
          throw new NotFoundException(
            cuerpoConCodigo(404, 'Not Found', `Sin producto para '${code}'`, 'CODIGO_DESCONOCIDO'),
          );
        productSku = prod.sku;
        prodName = prod.nombre;
      } else {
        if (!productId && dto.barcode) {
          // ⛔⛔ [IC.F1] PRIMERO el folio, DESPUÉS el catálogo global. No al revés.
          //
          // El catálogo tiene el mismo producto más de una vez (medido en prod el
          // 2026-11-26: de 14,986 filas de `public.products`, **1,162 sin SKU**, **887 SKUs
          // repetidos** y **1,017 nombres con más de un `product_id`**). Buscar el código
          // directo en `public.products` devolvía la fila DUPLICADA —la que no tiene SKU—,
          // su `product_id` no coincidía con el que el folio sembró, y más abajo el
          // `if (!item)` daba de alta un **renglón nuevo con `expected_qty: 0`**.
          //
          // El daño era total y silencioso: el artículo original quedaba `pending` para
          // siempre (el folio **no podía cerrarse jamás**), el total crecía con cada
          // escaneo (el 100 % se alejaba a cada paso) y lo contado entraba como **sobrante
          // puro** contra un teórico cero. Es lo que explica los 6 folios cancelados y 0
          // reconciliados de toda la historia del módulo.
          //
          // ⭐ El testigo de que ésta es la resolución correcta ya existía: el camino SIN
          // CONEXIÓN nunca tuvo el defecto, porque resuelve contra la caché de
          // `/counts/:id/catalog` —que son los productos DEL FOLIO—. Acá se hace lo mismo
          // del lado del servidor. Medido el 2026-11-26: offline acertó (`sku 00182`,
          // teórico 19, sin crear renglón) y online falló (sku vacío, teórico 0, renglón
          // nuevo) sobre el MISMO folio.
          //
          // ⚠️ El `else` se conserva a propósito: un código que de verdad no está en el
          // folio es un **sobrante legítimo** y debe seguir dándose de alta. Lo que se
          // corrige es el sobrante FALSO, el que nace de que un producto tenga dos
          // identidades en el catálogo.
          // ⭐ `[ICR.M10]` Los cuatro niveles (folio exacto → folio normalizado → catálogo
          // exacto → catálogo normalizado) viven en `resolverProductoPorCodigo`, junto con la
          // medición que los justifica. Lo que cambia acá respecto de antes: ya no hay un
          // `.first()` que elija al azar entre varios candidatos —eso contaba la mercancía en
          // el renglón equivocado y nadie lo notaba— y un UPC-A que el escáner emitió como
          // EAN-13 (con un cero adelante) ya no sale como «producto no encontrado».
          const hallado = await this.resolverProductoPorCodigo(trx, countId, dto.barcode);
          if (!hallado)
            throw new NotFoundException(
              cuerpoConCodigo(404, 'Not Found', `Sin producto para el código '${dto.barcode}'`, 'CODIGO_DESCONOCIDO'),
            );
          productId = hallado.product_id;
          codigoResuelto = hallado;
        }
        if (!UUID.test(productId!)) throw new BadRequestException('product_id inválido');
      }

      // Lock del item (o crear SOBRANTE no esperado en el snapshot).
      const itemWhere: any = isInv
        ? { count_id: countId, product_sku: productSku }
        : { count_id: countId, product_id: productId };
      let item = await trx('commercial.inventory_count_items')
        .where(itemWhere)
        .forUpdate()
        .first();

      // PA.4b — scoping por pasillo del contador.
      if (aisleScoped) {
        if (item) {
          if (!item.aisle_id || !myAisleSet.has(item.aisle_id))
            throw new ForbiddenException(
              'Este SKU no pertenece a tu pasillo asignado. Si está mal mapeado, avisa al supervisor.',
            );
        } else if (myAisleSet.size !== 1) {
          // sobrante no listado: solo lo da de alta un contador de UN pasillo (sin
          // ambigüedad de a cuál pertenece). Multi-pasillo → que el supervisor lo mapee.
          throw new ForbiddenException(
            'SKU no listado en el conteo y cubres varios pasillos: pide al supervisor que lo mapee a un pasillo.',
          );
        }
      }

      if (!item) {
        /*
          ⛔⛔ `[ICR.M45]` **Un producto encontrado NO vale cero: vale lo que el ERP diga de él.**

          Edgar, supervisando el ensayo 2: *«las existencias teóricas están mal — 73068 PAL
          ESCOBON BLUE MARA /40, el teórico marca 0»*. Medido en prod en ese momento:

            ERP (`v_erp_stock_on_hand`)   13
            `commercial.stock`            15
            teórico guardado en el folio   0   ← inventado acá
            contado                        9

          Esto escribía `expected_qty: 0` fijo para todo renglón que naciera de un escaneo. En
          un folio **cíclico** —acotado a una lista de productos— eso le pasa a TODO lo que la
          gente encuentra fuera de la lista, que es justo lo que un inventario físico existe
          para descubrir. En el folio del 2026-12-01 ya eran **72 renglones contados contra un
          teórico falso**.

          ⭐ Y el daño no es cosmético, es el signo de la diferencia: con teórico 0, nueve
          piezas encontradas salen como **+9 de sobrante**; con el teórico real de 13 son
          **−4 de faltante**. La reconciliación habría ajustado hacia el lado contrario.

          Ahora se pregunta. Sólo queda en 0 cuando el ERP de verdad no conoce el producto en
          este almacén — y entonces el 0 **es** el teórico, no un relleno. Misma preferencia de
          fuentes que al abrir el folio: ERP primero, `commercial.stock` después.
        */
        let teorico = 0;
        /*
          ⭐⭐ `[ICR.Z0.1]` En un folio TOTAL el teórico de lo encontrado sale del LIBRO SIN PISO
          (`analytics.v_inventory_count_book`), el mismo que sembró el folio: un −3 que aparece al
          contar entra con −3, no con 0, para que el ajuste salga contra el libro real (4 contadas
          sobre −3 son +7, no +4). La hermana `v_erp_stock_on_hand` aplasta los negativos a 0.
          Sin fila en el libro el teórico ES 0 (el libro sólo publica lo ≠ 0). Cíclicos y adhoc
          siguen como estaban.
        */
        const delLibro = !isInv && !!productId && count.type === 'full'
          && !!(await trx.raw(`SELECT to_regclass('analytics.v_inventory_count_book') IS NOT NULL AS ok`)).rows?.[0]?.ok;
        if (delLibro) {
          const { rows: lb } = await trx.raw(
            `SELECT COALESCE(sum(b.qty_stock_units), 0)::numeric AS teorico
               FROM analytics.v_inventory_count_book b
              WHERE b.product_id = ?::uuid AND b.warehouse_id = ?::uuid
                AND b.tenant_id = public.current_tenant_id()`,
            [productId, count.warehouse_id],
          );
          const v = Number(lb?.[0]?.teorico);
          teorico = Number.isFinite(v) ? v : 0;
          if (teorico !== 0)
            this.logger.log(`[ICR.Z0.1] folio ${count.folio}: producto encontrado al contar, dado de alta con el libro (${teorico}).`);
        } else if (!isInv && productId) {
          const { rows: tr } = await trx.raw(
            `SELECT COALESCE(
                      (SELECT e.qty_stock_units FROM analytics.v_erp_stock_on_hand e
                        WHERE e.product_id = ?::uuid AND e.warehouse_id = ?::uuid
                          AND e.tenant_id = public.current_tenant_id()),
                      (SELECT s.quantity FROM commercial.stock s
                        WHERE s.product_id = ?::uuid AND s.warehouse_id = ?::uuid),
                      0)::numeric AS teorico`,
            [productId, count.warehouse_id, productId, count.warehouse_id],
          );
          const v = Number(tr?.[0]?.teorico);
          teorico = Number.isFinite(v) && v > 0 ? v : 0;
          if (teorico > 0)
            this.logger.log(
              `[ICR.M45] folio ${count.folio}: producto fuera de la lista dado de alta con su ` +
                `teórico real (${teorico}), no con cero.`,
            );
        }
        const insertRow: any = {
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          expected_qty: teorico,
          status: 'pending',
          updated_by: uid,
        };
        // sobrante de un contador aisle-scoped → se atribuye a su (único) pasillo.
        if (aisleScoped) insertRow.aisle_id = Array.from(myAisleSet)[0];
        if (isInv) {
          insertRow.product_sku = productSku;
        } else {
          const prod = await trx('public.products').where({ id: productId }).first();
          if (!prod) throw new NotFoundException('Producto no encontrado');
          insertRow.product_id = productId;
          // `[IC.UB1]` La columna guardada nace vacía: la ubicación se resuelve al leer,
          // contra el catálogo de UB. Copiar `p.location` era copiar la constante `Z000`.
          insertRow.location = null;
        }
        [item] = await trx('commercial.inventory_count_items').insert(insertRow).returning('*');
      }

      // ── ⭐⭐ `[ICR.M3]` LA CAPTURA ES LA UNIDAD DEL CONTEO ────────────────────────────────
      //
      // Hasta acá el renglón guardaba **un número por producto**. Por eso el mismo producto en
      // dos racks se perdía (**F35**): el segundo que lo encontraba recibía «ya tiene un primer
      // conteo de otra persona» y esa mercancía salía como faltante. En una distribuidora de
      // dulces, producto en anaquel **y** en bodega es lo normal.
      //
      // La identidad de una captura es **(renglón, rack, persona, vuelta)**:
      //   · mismo rack, misma persona → ⭐ `[ICR.Z1.14]` **suma** si la pantalla manda `add` (su
      //     default), **corrige** con `replace` («Corregir») o sin `capture_kind` (pantalla vieja);
      //   · otro rack, u otra persona → **suma**.
      //
      // Las filas vienen ASC por `(applied_at, scan_uuid)` porque `capturasVivas` pliega en ese
      // orden: un `replace` deja fuera lo anterior de su identidad.
      const capturas: CapturaDeConteo[] = await trx('commercial.inventory_count_scan_log')
        .where({ count_id: countId, item_id: item.id })
        .orderBy('applied_at', 'asc')
        .orderBy('scan_uuid', 'asc')
        .select(...InventoryCountService.COLUMNAS_DE_CAPTURA);

      // ⛔ El rack de la captura es **donde está parada la persona**, nunca `item.aisle_id`
      // —que es a dónde el CATÁLOGO dice que va el producto—. Si el mapa está mal, manda el
      // que está parado ahí (§5.2 del anexo): se cuenta igual y el mapa se corrige después.
      // Sin rack declarado y sin pasillo único asignado, la captura cae en el montón «sin
      // rack», que es un rack más y alguien tiene que cerrarlo.
      let aisleDeLaCaptura: string | null = null;
      const rackPedido = String(dto.aisle_id ?? '').trim();
      if (rackPedido) {
        if (!UUID.test(rackPedido)) throw new BadRequestException('aisle_id inválido');
        // ⛔⛔ `[ICR.M25]` Va contra `v_warehouse_racks`, **no** contra `warehouse_aisles`.
        //
        // `[ICR.M8b]` movió la cola de racks al catálogo vivo y esta validación se quedó
        // mirando el muerto. El efecto no era un detalle: la cola entrega un `aisle_id` que
        // sale de `warehouse_bins`, la pantalla lo manda en cada escaneo, y acá no se
        // encontraba — **404 «Ese rack no existe en este almacén» en TODA captura con rack**.
        // Yurécuaro tiene 0 filas en `warehouse_aisles` y 56 racks reales, así que el conteo
        // de mañana no habría podido registrar ni una pieza.
        //
        // ⭐ El defecto vivía en la FRONTERA: las dos piezas eran correctas por separado y
        // ninguna prueba cruzaba de una a la otra.
        const rack = await trx('commercial.v_warehouse_racks')
          .where({ id: rackPedido, warehouse_id: count.warehouse_id })
          .first();
        // Se valida contra el almacén del folio a propósito: un rack inventado crearía una
        // identidad de captura fantasma, y una corrección se volvería una suma en silencio.
        if (!rack) throw new NotFoundException('Ese rack no existe en este almacén.');
        aisleDeLaCaptura = rack.id;
      } else if (aisleScoped && myAisleSet.size === 1) {
        aisleDeLaCaptura = Array.from(myAisleSet)[0];
      }
      // ⭐ `[ICR.Z1.3]` El nivel (si vino). Se valida contra el rack más abajo, ya con la vuelta.
      const nivelPedido = String(dto.bin_id ?? '').trim() || null;
      if (nivelPedido && !UUID.test(nivelPedido)) throw new BadRequestException('bin_id inválido');

      // Selección de slot. OFF.0: si el escaneo trae capture_pass (cola offline),
      // se coloca según la fase EN QUE SE CAPTURÓ, no la fase actual del folio →
      // un count_1 encolado no se desvía a count_2 si el folio avanzó (preserva el
      // doble-conteo ciego en replay). Online (sin capture_pass) = igual que antes.
      const patch: Record<string, any> = { updated_at: trx.fn.now(), updated_by: uid };

      // ⛔⛔ `[IC.F24]` **La cantidad se normaliza a la unidad NATIVA antes de guardarse.**
      //
      // `count_N` sigue viviendo en la misma unidad que `expected_qty`, así que todo lo que
      // compara contra el teórico —varianza, cobertura, el valor en riesgo, el cierre— sigue
      // funcionando sin tocarse. Lo que se agrega es el TESTIGO: qué unidad declaró la
      // persona y con qué factor se convirtió.
      //
      // Sin unidad declarada y sin nativa conocida, el factor es 1 y la unidad queda NULL:
      // se comporta exactamente como antes y **se ve** que nadie declaró nada.
      const { nativa, opciones } = await this.unidadesDeConteo(trx, productId, productSku, count.warehouse_id);
      /*
        ⭐⭐ `[ICR.R1.1]` **La unidad que entra se lleva a su rótulo de Kepler** (`CAJA` → `CJA`,
        `KGS` → `KG`) y se busca entre las del producto por ese rótulo. Medido en prod el 2026-12-10:
        44 capturas de los folios 16, 23 y 27 entraron con un rótulo que Kepler no usa —tecleado en
        «Otra unidad»—, y las 20 de `CAJA` quedaron sin equivalencia aunque la escalera sí conocía la
        caja. Una unidad que no es sinónimo de nada (`BOLSA`) entra tal cual y queda sin equivalencia
        (`[ICR.M55]`): la lista cerrada vive en la pantalla, no aquí. ⛔ El servidor NO rechaza por
        vocabulario: eso exige que la lista de Kepler esté completa, y en una base sin la escalera
        entera rechazaba unidades buenas (`c8617495d`, revertido).
      */
      const pedida = rotuloDeKepler(dto.unit) ?? '';
      const partes = dto.partes?.length ? dto.partes.map((p) => ({ ...p, unidad: rotuloDeKepler(p.unidad) ?? p.unidad })) : dto.partes;

      // ── ⛔⛔ `[ICR.M11]` Escanear la CAJA no puede contar piezas en silencio ───────────────
      //
      // Agregar `catalog.product_barcodes` a la resolución **rescata 649 códigos** que hoy dan
      // «producto no encontrado»… y **335 de ellos son el código de la caja o del paquete**, no
      // el de la unidad nativa. Si se aceptaran sin más, alguien escanea una caja, teclea `3` y
      // el folio guarda **3 piezas en vez de 3 cajas**. Eso es peor que el 404 que reemplaza:
      // el 404 se ve, el undercount no.
      //
      // Y no se puede resolver adivinando el factor: medido en prod el 2026-11-27, **248 de los
      // 254 códigos `CJA` del folio de Yurécuaro tienen `factor` NULL**. No hay con qué
      // convertir, así que lo honesto es **pedir la unidad**, no inventarla (ADR-057 / `[IC.F24]`:
      // sin unidad conocida NO se inventa una).
      //
      // ⭐ Esto **no puede romper nada que hoy funcione**: sólo se dispara cuando la resolución
      // vino de la tabla de códigos, y esos niveles únicamente corren cuando `public.products`
      // no encontró nada — o sea, exactamente sobre los escaneos que hoy devuelven 404.
      if (
        !pedida
        // `[ICR.Z1.4]` La captura mixta YA dice sus unidades, parte por parte.
        && !partes?.length
        && codigoResuelto?.es_codigo_nativo === false
        && codigoResuelto.unidad_del_codigo
        && nativa?.unit
        && codigoResuelto.unidad_del_codigo.toUpperCase() !== nativa.unit.toUpperCase()
      ) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'UNIDAD_NO_DECLARADA',
          message:
            `El código que escaneaste es el de ${codigoResuelto.unidad_del_codigo}, y el conteo `
            + `de este producto se lleva en ${nativa.unit}. Di en qué unidad contaste.`,
          barcode: dto.barcode ?? null,
          scanned_unit: codigoResuelto.unidad_del_codigo,
          /** ⚠️ Puede venir `null`: 248 de 254 códigos de caja no tienen factor declarado. */
          scanned_factor: codigoResuelto.factor_del_codigo,
          native_unit: nativa.unit,
          units_available: opciones,
        });
      }
      let unidadUsada: string | null = nativa?.unit ?? null;
      /**
       * ⛔⛔ `[ICR.M55]` `null` = **se contó en una unidad cuya equivalencia no se conoce**.
       *
       * Edgar, 2026-12-01: *«si es caja se declara en caja, si es pieza se declara pieza, por
       * eso el selector de unidad de medida»*. El selector existe para declarar la UNIDAD; la
       * conversión no es trabajo de quien está parado frente al anaquel.
       *
       * Entonces, cuando el catálogo no sabe cuántas piezas trae esa caja: **no se inventa un
       * 1, no se detiene a la persona**. Se guarda «10 CJA» tal cual, con la equivalencia en
       * `null`, y el renglón queda marcado. Reconciliar está bloqueado mientras quede uno
       * así, y el supervisor lo resuelve al final — que es quien tiene el catálogo, no quien
       * tiene la caja en la mano.
       */
      let factorUsado: number | null = 1;
      /**
       * ⭐⭐ `[ICR.M44]` **Contar en cajas DECLARANDO cuántas piezas trae la caja.**
       * Edgar, 2026-12-01: *«que sí se pueda contar en cajas declarando las piezas»*.
       *
       * El problema que resuelve: **1,420 de 2,016 productos de Yurécuaro (70.5 %) declaran UNA
       * sola unidad**, así que quien tiene enfrente una tarima de cajas tenía que abrirlas y
       * contar pieza por pieza, o multiplicar de cabeza y teclear el total — que es donde nace
       * el error de un cero de más.
       *
       * ⛔ Por qué NO se resolvió ofreciendo «cajas» con el factor del catálogo: medido, el
       * factor del ERP coincide con el del catálogo en **21 de 511 casos (4.1 %)**. Un factor
       * inventado multiplica el error por sí mismo y nadie lo ve: 10 cajas × 12 supuestas = 120
       * piezas que no existen, con cara de dato.
       *
       * La salida es que lo declare quien tiene la caja en la mano. Y entonces **el factor
       * declarado se GUARDA** (`unit_factor` + `unit_source = 'declarado_por_contador'`): el
       * número queda auditable y se puede ver con qué se calculó, en vez de aparecer ya
       * multiplicado y sin rastro. Es la regla de la procedencia (ADR-056) aplicada a una
       * multiplicación.
       */
      const factorDeclarado = Number(dto.unit_factor);
      const traeFactorDeclarado = Number.isFinite(factorDeclarado) && factorDeclarado > 0;
      let unidadDeclarada = false;
      if (pedida) {
        const elegida = opciones.find((o) => rotuloDeKepler(o.unit) === pedida);
        if (elegida) {
          unidadUsada = elegida.unit;
          // ⭐ Aun con la unidad en el catálogo, un factor declarado MANDA: la caja que está en
          // el anaquel es la que importa, no la que el catálogo recuerda. Queda marcada.
          if (traeFactorDeclarado && factorDeclarado !== elegida.factor) {
            factorUsado = factorDeclarado;
            unidadDeclarada = true;
          } else {
            factorUsado = elegida.factor;
          }
        } else if (traeFactorDeclarado) {
          unidadUsada = pedida;
          factorUsado = factorDeclarado;
          unidadDeclarada = true;
        } else {
          // ⭐ `[ICR.M55]` Una unidad que el catálogo no conoce TAMBIÉN se acepta, con la
          //    equivalencia en `null`. Antes se rechazaba la captura pidiéndole a la persona
          //    que declarara las piezas: eso es la conversión, y no es su trabajo.
          unidadUsada = pedida;
          factorUsado = null;
        }
      }
      /*
        ⭐⭐ `[ICR.Z0.3]` **El factor VERIFICADO va antes que cualquier relleno** (contrato de N2).
        El factor de un código, del catálogo o el `display_box_factor` del ERP pueden ser rellenos
        (78 códigos de caja traen un 1 del ERP, [A13]); el verificado sale de una persona que abrió la
        caja o de la escalera de Kepler con testigo de costo. Si no hay verificado, la captura queda
        SIN EQUIVALENCIA (`[ICR.M55]`), nunca con un número adivinado. Lo que declara quien cuenta con
        la caja en la mano (`unit_factor`, `[ICR.M44]`) sigue mandando: no es relleno, es testigo.
        Sin la vista de la escalera (base sin migrar) no se puede verificar y se queda como antes.
      */
      let origenDelFactor: string | null = null;
      const esLaNativa = (u: string | null | undefined) =>
        // `[ICR.R1.1]` Los dos lados en el rótulo de Kepler: una nativa «PZ» de la ficha es la «PZA» que llega.
        !!u && !!nativa?.unit && rotuloDeKepler(unidadCanonica(u)) === rotuloDeKepler(unidadCanonica(nativa.unit));
      if (pedida && !unidadDeclarada && !partes?.length && !esLaNativa(pedida)) {
        const r = await this.factorVerificadoSiSePuede(trx, productId, pedida);
        if (r) {
          factorUsado = r.verificado ? r.factor : null;
          origenDelFactor = r.verificado && r.origen !== 'nativa' ? r.origen : null;
        }
      }
      /*
        ⭐⭐ `[ICR.Z1.4]` **La captura mixta**: cada parte con su factor verificado (la nativa vale 1);
        completa → una fila en la unidad nativa con su desglose; con alguna parte sin factor → `MIXTA`
        sin equivalencia (la fija el supervisor, y su factor queda verificado para la próxima).
      */
      let mixta: Extract<CapturaMixta, { ok: true }> | null = null;
      if (partes?.length) {
        // Sin la columna del desglose, una mixta perdería sus partes: se rechaza y se dice por qué.
        if (!(await hayColumnaDeDesglose(trx)))
          throw new ConflictException(cuerpoConCodigo(409, 'Conflict', 'La captura en varias unidades todavía no está disponible (falta la migración 20261202072439). Anota cada unidad por separado.', 'MIGRACION_PENDIENTE'));
        const factores = new Map<string, FactorVerificado | null>();
        for (const parte of partes) {
          const u = unidadCanonica(parte.unidad);
          if (!u || factores.has(u)) continue;
          if (esLaNativa(u)) { factores.set(u, { factor: 1, origen: 'nativa', presentacion_id: null }); continue; }
          const r = await this.factorVerificadoSiSePuede(trx, productId, u);
          factores.set(u, r && r.verificado ? { factor: r.factor, origen: r.origen, presentacion_id: r.presentacion_id } : null);
        }
        const m = expresarCapturaMixta(partes, factores);
        if (!m.ok) throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', m.message, m.code));
        mixta = m;
        unidadUsada = m.completa ? nativa?.unit ?? m.desglose.find((d) => d.origen === 'nativa')?.unidad ?? null : 'MIXTA';
        factorUsado = m.completa ? 1 : null;
        origenDelFactor = 'captura_mixta';
      }
      // ⭐ `[ICR.UM.1]` La misma regla que la mixta y que la pantalla: una fracción sólo entra en una unidad que se mide. Hasta
      // hoy «2.5 cajas» lo frenaba sólo el teléfono. Sin unidad conocida no se adivina: pasa como antes.
      if (!partes?.length && unidadUsada && cantidadInvalida(unidadUsada, Math.abs(dto.quantity)) === FRACCION_EN_UNIDAD_ENTERA)
        throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', `${dto.quantity} ${unidadUsada}: sólo los kilos llevan decimales. Anota las completas y lo suelto en otra unidad.`, FRACCION_EN_UNIDAD_ENTERA));
      // ⛔ Un factor declarado absurdo multiplica el error, así que tiene su tope — el mismo
      // razonamiento que `[ICR.M14]` para la cantidad.
      if (unidadDeclarada && factorUsado !== null && factorUsado > 10_000)
        throw new BadRequestException(
          `Declaraste ${factorUsado} piezas por ${unidadUsada}. Revisa el número: el tope es 10,000.`,
        );
      /**
       * ⛔ `[ICR.M55]` Sin equivalencia **no se convierte**: se guarda el número tal como se
       * declaró, y `count_N_factor` queda en `null` diciendo que falta la conversión. Antes
       * se multiplicaba por 1, que es exactamente igual de silencioso que no convertir pero
       * **afirma** que 10 cajas son 10 piezas.
       */
      const conversionPendiente = factorUsado === null;
      // `[ICR.Z1.4]` La mixta completa ya viene en unidades base (la suma de sus partes convertidas).
      const cantidad = mixta?.completa ? mixta.base_total : +(dto.quantity * (factorUsado ?? 1)).toFixed(3);
      /*
        ⛔⛔ `[ICR.M47]` **El tope miraba la cantidad TECLEADA, no la convertida.**

        Encontrado en el folio vivo del 2026-12-01: SKU 70006 (SURTIDO CARAMELO Y PAL 18KG)
        quedó con **18,000,000 de piezas**. Alguien tecleó 1,000,000 en cajas —un código de
        barras metido en el campo de cantidad, que es el defecto que `[ICR.M14]` existe para
        atajar— y pasó por dos razones encadenadas:

          · el tope es `> 1,000,000`, y 1,000,000 exacto NO es mayor: entró al filo;
          · y el tope se aplicaba ANTES de multiplicar por el factor de la caja (18).

        1,000,000 × 18 = 18,000,000. El tope hizo su trabajo sobre el número equivocado.

        ⭐ La lección: un límite que se verifica antes de una conversión no limita nada. Lo que
        llega al inventario es el número CONVERTIDO, así que ése es el que tiene que caber.
        El mensaje muestra la cuenta completa, porque «cantidad inválida» no le dice a nadie
        que el problema fue multiplicar por 18.
      */
      if (cantidad > TOPE_CANTIDAD_CONTADA)
        throw new BadRequestException(
          `${dto.quantity} ${unidadUsada ?? 'unidad(es)'} × ${factorUsado} = ` +
            `${cantidad.toLocaleString('es-MX')}, que supera el tope de ` +
            `${TOPE_CANTIDAD_CONTADA.toLocaleString('es-MX')}. ` +
            '¿Escaneaste el código en el campo de la cantidad?',
        );
      const livePass = Number(count.current_pass) || 1;
      const cp = dto.capture_pass === 1 || dto.capture_pass === 2 ? dto.capture_pass : null;
      const effectivePass = cp ?? livePass;
      // ⛔⛔ `[ICR.M3]` **«No negarlo, sólo advertirlo»** (Edgar, 2026-11-27), con UNA excepción.
      //
      // Se RETIRAN los dos rechazos de «ya lo contó otro» (en `count_1` y en `count_2`): los dos
      // eran el mismo defecto **F35** por dos puertas, y en la segunda vuelta además fabricaban
      // una discrepancia por cada producto partido entre anaquel y bodega. Ahora esa captura
      // **suma** y la respuesta lo **avisa** diciendo DÓNDE —nunca cuánto— (§4.3).
      //
      // ⭐ Se CONSERVA la negación de que una misma persona haga el 1.º y el 2.º conteo del
      // mismo producto. Ésa no previene una confusión: previene que el doble conteo ciego sea
      // teatro. Con una sola persona no hay dos testigos, hay uno escribiendo dos veces.
      //
      // ⚠️ El testigo de quién contó pasa a ser la BITÁCORA, no `counted_by_N`: con varias
      // capturas por renglón, la columna guarda a quien capturó **último**. Si el guard siguiera
      // mirando sólo la columna, el que contó primero y fue «desplazado» podría hacer el segundo
      // conteo — justo el agujero que este guard existe para tapar.
      let slot: string;
      if (dto.recount || (count.status === 'review' && cp == null)) {
        // Segregación del desempate: el 3er conteo no lo puede hacer quien ya contó este SKU en
        // la 1ra o 2da pasada (si no, no rompe el empate de forma independiente). Que lo cuente
        // otra persona, o que el supervisor lo resuelva manualmente (resolveItem).
        if (
          uid &&
          (item.counted_by_1 === uid ||
            item.counted_by_2 === uid ||
            this.contribuyo(capturas, 'count_1', uid) ||
            this.contribuyo(capturas, 'count_2', uid))
        )
          throw new ConflictException(
            cuerpoConCodigo(
              409,
              'Conflict',
              'No puedes hacer el tercer conteo (desempate) de un SKU que tú mismo contaste antes.',
              'SEGREGACION_POR_VUELTA',
            ),
          );
        slot = 'count_3';
        patch.count_3_unit = unidadUsada;
        patch.count_3_factor = factorUsado;
        patch.counted_by_3 = uid;
        patch.counted_at_3 = trx.fn.now();
      } else if (effectivePass >= 2) {
        // Segundo conteo ciego: lo hace alguien DISTINTO al de la 1ra pasada.
        const segregado = !!uid && (item.counted_by_1 === uid || this.contribuyo(capturas, 'count_1', uid));
        /*
          ⭐ `[ICR.Z1.3]` (simulación del 2-dic, decisión del PM) Si la COLA le dio este anaquel en el
          segundo conteo, no se le bloquea: la captura no entra, el par (producto, anaquel, vuelta)
          queda como «lo cuenta otro» (lo leen la compuerta y «Atiende ahora») y la pantalla le dice
          «déjalo». Fuera de la cola, la segregación sigue siendo el 409 de siempre.
        */
        if (segregado && (await laColaTeDioElAnaquel(trx, countId, aisleDeLaCaptura, 2, uid))) {
          if (nivelPedido)
            await validarNivelDeLaCaptura(trx, { countId, warehouseId: count.warehouse_id, binId: nivelPedido, aisleId: aisleDeLaCaptura, slot: 'count_2', uid });
          await registrarLoCuentaOtro(trx, {
            countId, itemId: item.id, productId: productId ?? null, aisleId: aisleDeLaCaptura as string, pass: 2, binId: nivelPedido, uid,
          });
          const p = productId ? await trx('public.products').where({ id: productId }).first('sku', 'nombre') : null;
          return {
            ok: true, lo_cuenta_otro: true, message: LO_CUENTA_OTRO, item_id: item.id, slot: 'count_2',
            scan_uuid: dto.scan_uuid ?? null, capture_uuid: null, aisle_id: aisleDeLaCaptura, bin_id: nivelPedido,
            product_id: productId, sku: p?.sku ?? productSku, product_name: p?.nombre ?? prodName, quantity: dto.quantity,
          } as never;
        }
        if (segregado)
          throw new ConflictException(
            cuerpoConCodigo(
              409,
              'Conflict',
              'No puedes hacer el segundo conteo de un SKU que tú mismo contaste en la primera pasada.',
              'SEGREGACION_POR_VUELTA',
            ),
          );
        slot = 'count_2';
        patch.count_2_unit = unidadUsada;
        patch.count_2_factor = factorUsado;
        patch.counted_by_2 = uid;
        patch.counted_at_2 = trx.fn.now();
      } else {
        slot = 'count_1';
        patch.count_1_unit = unidadUsada;
        patch.count_1_factor = factorUsado;
        patch.counted_by_1 = uid;
        patch.counted_at_1 = trx.fn.now();
      }

      // ⛔ `[ICR.Z1.3]` La captura con nivel cae en el rack de la persona (o el rack sale del nivel).
      if (nivelPedido) {
        aisleDeLaCaptura = await validarNivelDeLaCaptura(trx, {
          countId, warehouseId: count.warehouse_id, binId: nivelPedido, aisleId: aisleDeLaCaptura, slot, uid, porSupervisor: opts.porSupervisor,
        });
        // ⛔ `[ICR.Z1.16]` En un anaquel partido cada nivel tiene UN dueño: el nivel de otra persona
        // no se captura (409 `NIVEL_DE_OTRO`; la pantalla dice «Ese nivel lo cuenta Pedro»).
        const vueltaDeCola = slot === 'count_1' ? 1 : slot === 'count_2' ? 2 : null;
        if (!opts.porSupervisor && vueltaDeCola && aisleDeLaCaptura && (await ayudaPorNivelesLista(trx))) {
          const dueno = await nivelEsDeOtro(trx, { countId, aisleId: aisleDeLaCaptura, binId: nivelPedido, pass: vueltaDeCola, uid });
          // ⭐ `[ICR.8E.4]` Lo anotado ANTES de que el nivel pasara a otra persona es trabajo bueno y entra.
          if (dueno && !anotadaAntesDelCambio(dto.captured_at, dueno.desde)) throw rechazoNivelDeOtro({ binId: nivelPedido, aisleId: aisleDeLaCaptura, pass: vueltaDeCola, dueno });
        }
      }

      // ── La captura, y el aviso que la acompaña ────────────────────────────────────────────
      //
      // Se decide ANTES de escribir, contra las capturas que ya estaban: después de insertar la
      // propia, «¿había algo acá?» ya no se puede contestar.
      const vivasAntes = this.capturasVivas(capturas, slot);
      const miLlave = InventoryCountService.llaveDeCaptura({
        aisle_id: aisleDeLaCaptura,
        applied_by: uid,
      });
      /** `[ICR.Z1.14]` `null` = pantalla vieja: reemplaza, como hasta hoy (y se guarda NULL, no se inventa). */
      const tipo: 'add' | 'replace' | null = dto.capture_kind ?? null;
      const misPrevias = vivasAntes.get(miLlave) ?? [];
      const miPrevia = misPrevias.length ? InventoryCountService.loPropio(misPrevias).own_total : null;
      // ⛔ `[ICR.R2d]` «No hay» con algo tuyo ya anotado aquí se contradice: no se suma 0 en silencio ni se borra.
      if (dto.none_found && miPrevia != null && Number(miPrevia) > 0)
        throw new ConflictException(
          cuerpoConCodigo(409, 'Conflict', `Ya anotaste ${Number(miPrevia).toLocaleString('es-MX')} de este producto aquí. Si no hay, deshaz lo anotado.`, 'NO_HAY_CON_LO_ANOTADO'),
        );
      // Una por identidad ajena (su captura más reciente): con `add` una identidad tiene varias
      // filas y el aviso diría el mismo rack dos veces.
      const ajenas = [...vivasAntes.entries()]
        .filter(([k]) => k !== miLlave)
        .map(([, lista]) => lista[lista.length - 1]);
      /**
       * `[ICR.Z1.14]` `summed` = se SUMÓ a lo tuyo en este mismo rack (no es un aviso: la pantalla
       * muestra «llevas 18 (12 + 6)») · `correction` = reemplazó lo tuyo (lo pediste, o pantalla vieja).
       */
      const capturaModo: 'first' | 'correction' | 'summed' | 'added' = misPrevias.length
        ? tipo === 'add' ? 'summed' : 'correction'
        : ajenas.length
          ? 'added'
          : 'first';

      // Folio NO congelado (cíclico): fotografía el saldo en libros al PRIMER
      // conteo. reconcile usa este baseline (no el de apertura) para el delta, así
      // las ventas ocurridas durante el conteo no se borran.
      if (slot === 'count_1' && !count.freeze_movements && item.book_at_count == null) {
        let book = 0;
        if (isInv) {
          const ws = await trx('inventory.warehouse_stock')
            .where({ warehouse_id: count.warehouse_id, sku: productSku })
            .first();
          book = ws ? Number(ws.quantity) : 0;
        } else {
          const sr = await trx('commercial.stock')
            .where({ warehouse_id: count.warehouse_id, product_id: productId })
            .first();
          book = sr ? Number(sr.quantity) : 0;
        }
        patch.book_at_count = book;
      }

      // ── ⭐ `[ICR.M3]` La captura se escribe SIEMPRE, y `count_N` se RECOMPONE ─────────────
      //
      // Antes la bitácora sólo se escribía si el cliente mandaba `scan_uuid` (o sea: sólo la
      // cola sin conexión), y guardaba quién y cuándo pero **ni la cantidad ni el rack**
      // (**F34**). Ahora toda captura deja fila, con su cantidad normalizada y su rack, y el
      // número del renglón sale de sumarlas. Sin `scan_uuid` del cliente se genera uno acá: la
      // bitácora no puede tener huecos sólo porque el escaneo vino por el camino con red.
      //
      // ⚠️ `applied_at` usa `clock_timestamp()` y no `now()`: `now()` es la hora de ARRANQUE de
      // la transacción, así que dos capturas podrían empatar y «la más reciente gana» quedaría
      // decidido por el desempate arbitrario del `scan_uuid`.
      const capturaUuid = dto.scan_uuid ?? randomUUID();
      await trx('commercial.inventory_count_scan_log')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          scan_uuid: capturaUuid,
          item_id: item.id,
          slot,
          applied_by: uid,
          applied_at: trx.raw('clock_timestamp()'),
          quantity: dto.quantity,
          quantity_native: cantidad,
          unit: unidadUsada,
          unit_factor: factorUsado,
          // `[ICR.M44]` De dónde salió ESE factor. Sin esto, una caja declarada por la persona
          // y una del catálogo se ven igual en la bitácora, y la diferencia es justo la que
          // alguien va a querer auditar si el número no cuadra.
          // `[ICR.Z0.3]` Un factor verificado dice cuál (`erp_resuelto`, `verificado_en_conteo`…); la mixta, `captura_mixta`.
          unit_source: unidadDeclarada ? 'declarado_por_contador' : origenDelFactor,
          // ⭐ `[ICR.Z1.4]` El desglose de la mixta («3 CJA + 2 PAQ + 7 PZA» con el factor de cada una).
          ...(mixta ? { presentation_breakdown: JSON.stringify(mixta.desglose) } : {}),
          aisle_id: aisleDeLaCaptura,
          // ⭐ `[ICR.Z1.14]` Qué ES la captura: sin esto el pliegue no distingue «12 y 6 más» de
          //    «12, corregido a 6». NULL = pantalla vieja = reemplaza (lo que siempre fue).
          capture_kind: tipo,
          // ⭐ `[ICR.R2d]` «No hay», dicho con el botón. Sólo se escribe si vino: lo demás queda en `false` por omisión.
          ...(dto.none_found ? { none_found: true } : {}),
          // ⭐ `[ICR.Z1.3]` El nivel: atributo, no identidad. Sólo se escribe si vino (pantalla vieja: nada).
          ...(nivelPedido ? { bin_id: nivelPedido } : {}),
          // `[ICR.Z1.3]` La hora real del conteo (del teléfono), para medir «detenido» sin la demora de la red.
          ...(horaDelTelefono(dto.captured_at) ? { client_captured_at: horaDelTelefono(dto.captured_at) } : {}),
          // `[ICR.Z1.17]` El código escaneado SIEMPRE que llegue uno (también con `product_id`: la
          // captura cruzada manda los dos). Sólo si la columna existe: sin la migración, se omite.
          ...((await codigoEscaneadoParaLaBitacora(trx, dto)) ?? {}),
        })
        .onConflict(['tenant_id', 'count_id', 'scan_uuid'])
        .ignore();

      // La suma sale de releer la bitácora, no de sumarle a lo que había en memoria: así el
      // número del renglón es **derivado de lo escrito** y no de lo que este proceso creía.
      const capturasAhora: CapturaDeConteo[] = await trx('commercial.inventory_count_scan_log')
        .where({ count_id: countId, item_id: item.id })
        .orderBy('applied_at', 'asc')
        .orderBy('scan_uuid', 'asc')
        .select(...InventoryCountService.COLUMNAS_DE_CAPTURA);
      const vivasDespues = this.capturasVivas(capturasAhora, slot);
      patch[slot] = this.sumaDeCapturas(vivasDespues);
      // ⛔ `[ICR.Z1.14]` Una captura sin equivalencia que quedó SUMADA debajo de otra la nombra el
      //    renglón: si no, `SIN_EQUIVALENCIA` (que mira la última fila) compararía cajas y piezas.
      const escondida = InventoryCountService.sinEquivalenciaEscondida(capturasAhora, vivasDespues);
      if (escondida) {
        patch[`${slot}_unit`] = escondida;
        patch[`${slot}_factor`] = null;
      }
      const propio = InventoryCountService.loPropio(vivasDespues.get(miLlave));

      patch.status = 'counted';
      await trx('commercial.inventory_count_items')
        .where({ id: item.id })
        .update(patch);

      // Identificación del producto para confirmar qué escaneó (no es dato ciego).
      let sku = productSku;
      let name = prodName;
      let loc: string | null = null;
      if (!isInv) {
        const prodInfo = await trx('public.products')
          .where({ id: productId })
          .select('sku', 'nombre')
          .first();
        sku = prodInfo?.sku ?? null;
        name = prodInfo?.nombre ?? null;
        // `[IC.UB1]` La ubicación del catálogo de UB para ESTE almacén, o nada.
        loc = await this.codigosDeUbicacion(trx, count.warehouse_id, productId);
      }

      // ── `[ICR.M3]` El aviso: DÓNDE sí, CUÁNTO no ─────────────────────────────────────────
      //
      // ⛔⛔ La cantidad AJENA no se devuelve nunca, a propósito: el conteo es ciego, y decirle
      // «ya hay 24» le da un número al que anclarse. Saber que el producto ya se contó en otro
      // lado —y quién— es lo que necesita para decidir si lo suyo se agrega (§4.3).
      // ⭐ La propia sí: es el número que esa misma persona tecleó, y sin él una recaptura pisa
      // en silencio (**F33**) — no distingue «me corrijo» de «le di sin querer».
      const idsRacks = [...new Set([aisleDeLaCaptura, ...ajenas.map((c) => c.aisle_id)])].filter(
        (x): x is string => !!x,
      );
      const idsPersonas = [...new Set(ajenas.map((c) => c.applied_by))].filter(
        (x): x is string => !!x,
      );
      // `[ICR.M25]` El rótulo del rack sale del catálogo VIVO, igual que la validación de
      // arriba. Contra `warehouse_aisles` el aviso de «se sumó a lo de…» salía sin nombre.
      const racks = idsRacks.length
        ? await trx('commercial.v_warehouse_racks')
            .whereIn('id', idsRacks)
            .select('id', 'code', 'name')
        : [];
      const personas = idsPersonas.length
        ? await trx('identity.users').whereIn('id', idsPersonas).select('id', 'username', 'nombre')
        : [];
      const rotuloRack = (id: string | null): string | null =>
        (id && (racks as { id: string; code: string | null }[]).find((r) => r.id === id)?.code)
        || null;
      const nombrePersona = (id: string | null): string | null => {
        const lista = personas as { id: string; username: string | null; nombre: string | null }[];
        const u = id ? lista.find((p) => p.id === id) : null;
        return u ? u.nombre || u.username || null : null;
      };

      // Respuesta CIEGA: ni expected_qty ni varianza.
      return {
        ok: true,
        item_id: item.id,
        slot,
        scan_uuid: dto.scan_uuid ?? null,
        /** `[ICR.M3]` El `scan_uuid` con el que quedó la captura (generado si el cliente no mandó). */
        capture_uuid: capturaUuid,
        /** `[ICR.M3]` El rack donde quedó ESTA captura. `null` = el montón «sin rack». */
        aisle_id: aisleDeLaCaptura,
        aisle_code: rotuloRack(aisleDeLaCaptura),
        /** ⭐ `[ICR.Z1.3]` El nivel donde quedó ESTA captura. `null` = sin nivel (como hasta hoy). */
        bin_id: nivelPedido,
        /**
         * ⭐ `[ICR.Z1.4]` La captura mixta: cada parte con su factor (`null` = sin equivalencia) y si
         * quedó completa. `null` = captura de una sola unidad. La tarjeta «Anotado» la dice igual.
         */
        partes: mixta ? { completa: mixta.completa, base_total: mixta.base_total, desglose: mixta.desglose, pendientes: mixta.pendientes } : null,
        /** `[ICR.Z0.3]` De dónde salió el factor de esta captura (`erp_resuelto`, `verificado_en_conteo`…). */
        factor_origen: unidadDeclarada ? 'declarado_por_contador' : origenDelFactor,
        /**
         * `[ICR.M3]` Qué fue esto: `first` nadie había contado este producto en esta vuelta ·
         * `correction` reemplaza TU captura anterior en ESTE mismo rack · `added` se SUMA a lo
         * que ya había en otro rack o de otra persona · `[ICR.Z1.14]` `summed` se SUMÓ a lo
         * tuyo en este mismo rack.
         */
        capture_mode: capturaModo,
        /** `[ICR.Z1.14]` Lo que quedó guardado: `add` · `replace` (`null` del cliente = `replace`). */
        capture_kind: tipo ?? 'replace',
        /** `[ICR.R2d]` La captura fue «No hay» (botón), no un número. */
        none_found: !!dto.none_found,
        /** `[ICR.M3]` Tu propio número anterior en este mismo rack (la suma de lo tuyo vivo). */
        previous_own_qty: miPrevia,
        /** ⭐ `[ICR.Z1.14]` Lo tuyo en este rack y vuelta, ya con esta captura: «llevas 18». */
        own_total: propio.own_total,
        /** ⭐ `[ICR.Z1.14]` Sus partes, en orden: «(12 + 6)». */
        own_parts: propio.own_parts,
        /** ⛔ `[ICR.M3]` Dónde y quién contó antes. **Sin la cantidad**: el conteo es ciego. */
        other_captures: ajenas.map((c) => ({
          aisle_id: c.aisle_id,
          aisle_code: rotuloRack(c.aisle_id),
          counted_by: c.applied_by,
          counted_by_name: nombrePersona(c.applied_by),
          counted_at: c.applied_at,
        })),
        product_id: productId,
        sku,
        product_name: name,
        location: loc,
        quantity: dto.quantity,
        /** `[IC.F24]` Lo que se guardó, y en qué unidad: el testigo de la conversión. */
        unit: unidadUsada,
        unit_factor: factorUsado,
        /** `[ICR.M44]` `true` = el factor lo declaró quien contó, no el catálogo. */
        unit_factor_declarado: unidadDeclarada,
        /**
         * ⭐ `[ICR.M55]` `true` = se guardó en la unidad declarada **sin convertir**, porque
         * nadie sabe cuántas piezas trae. La captura vale; falta la equivalencia, y es del
         * supervisor. La pantalla lo dice en el momento, no al final.
         */
        conversion_pendiente: conversionPendiente,
        quantity_native: cantidad,
        units_available: opciones,
        /**
         * ⭐ `[ICR.M11]` La unidad **del código que se escaneó** (`[ICR.M6]`: con esto la
         * pantalla preselecciona «cajas» sola). ⛔ Se informa y **no se aplica**: el factor
         * falta en 248 de 254 códigos de caja, así que aplicarlo sería inventar el número.
         */
        scanned_unit: codigoResuelto?.unidad_del_codigo ?? null,
        scanned_unit_factor: codigoResuelto?.factor_del_codigo ?? null,
        scanned_code_is_native: codigoResuelto?.es_codigo_nativo ?? null,
      };
    });
    // OFF.0 — no re-emitimos en replays idempotentes (ya se emitió la 1ra vez).
    // `[ICR.Z1.3]` «Lo cuenta otro» no es una captura: no se anuncia como conteo.
    const marcas = result as { duplicate?: boolean; lo_cuenta_otro?: boolean };
    if (!marcas.duplicate && !marcas.lo_cuenta_otro) {
      this.emitMonitor(countId, {
        type: 'count',
        slot: result.slot,
        sku: (result as any).sku,
        product_name: (result as any).product_name,
        qty: result.quantity,
        username: this.tenantCtx.get()?.username ?? null,
      });
    }
    // ⭐ `[ICR.M53]` Y se califica el renglón, si la captura lo dejó completo. Va DESPUÉS de
    //    la transacción y en best-effort: calificar nunca puede tirar una captura.
    await this.calificarRenglonSiQuedoCompleto(countId, (result as { product_id?: string | null }).product_id ?? null);
    return result;
  }

  /**
   * ⭐⭐ `[ICR.Z1.14]` **Deshacer una captura propia.** Sólo la llama `submitCount` (`undo_of`).
   *
   * Con la suma por defecto, «le di dos veces» o «tecleé 60 y eran 6» ya no se arregla
   * recapturando (eso ahora suma): se DESHACE la captura equivocada. La bitácora es append-only,
   * así que deshacer es una fila más (`capture_kind = 'undo'`, sin cantidad) y el renglón se
   * recompone releyéndola, igual que al capturar. ⛔ Borrar no es contar cero: si no queda nada
   * vivo en la vuelta, `count_N` vuelve a NULL (no contado), no a 0.
   *
   * ⛔ Sólo lo propio: deshacer lo de otra persona sería corregir su conteo sin que lo sepa.
   */
  private async deshacerCaptura(countId: string, dto: SubmitCountDto) {
    const objetivo = String(dto.undo_of ?? '').trim();
    if (!UUID.test(objetivo)) throw new BadRequestException('undo_of inválido');
    if (dto.scan_uuid != null && !UUID.test(dto.scan_uuid)) throw new BadRequestException('scan_uuid inválido');

    const result = await this.tk.run(async (trx) => {
      const uid = this.userId();
      if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede deshacer la captura.');
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');

      // Idempotencia de la cola sin red: el mismo deshacer reenviado es un no-op.
      if (dto.scan_uuid) {
        const prior = await trx('commercial.inventory_count_scan_log')
          .where({ count_id: countId, scan_uuid: dto.scan_uuid })
          .first();
        if (prior) return { ok: true as const, duplicate: true, undone: true, item_id: prior.item_id as string, slot: prior.slot as string, product_id: null as string | null };
      }
      if (!enPreconteo(count) && count.status !== 'counting' && count.status !== 'review')
        throw new ConflictException(
          cuerpoConCodigo(409, 'Conflict', `El folio está en estado '${count.status}'; no admite conteos.`, 'FOLIO_NO_ADMITE_CONTEOS'),
        );

      const blanco = await trx('commercial.inventory_count_scan_log')
        .where({ count_id: countId, scan_uuid: objetivo })
        .first();
      if (!blanco)
        throw new NotFoundException(
          cuerpoConCodigo(404, 'Not Found', 'Esa captura no está en el folio.', 'CAPTURA_NO_ENCONTRADA'),
        );
      if (blanco.applied_by !== uid)
        throw new ForbiddenException(
          cuerpoConCodigo(403, 'Forbidden', 'Sólo puedes deshacer tus propias capturas.', 'DESHACER_AJENA'),
        );
      if (blanco.capture_kind === 'undo' || blanco.quantity_native == null)
        throw new BadRequestException('Eso no es una captura con cantidad: no hay nada que deshacer.');

      const item = await trx('commercial.inventory_count_items').where({ id: blanco.item_id }).forUpdate().first();
      if (!item) throw new NotFoundException('Renglón no encontrado');
      const slot = String(blanco.slot);

      const yaDeshecha = await trx('commercial.inventory_count_scan_log')
        .where({ count_id: countId, capture_kind: 'undo', undoes_scan_uuid: objetivo, applied_by: uid })
        .first();
      const capturaUuid = dto.scan_uuid ?? randomUUID();
      if (!yaDeshecha) {
        await trx('commercial.inventory_count_scan_log')
          .insert({
            tenant_id: trx.raw('public.current_tenant_id()'),
            count_id: countId,
            scan_uuid: capturaUuid,
            item_id: item.id,
            slot,
            applied_by: uid,
            applied_at: trx.raw('clock_timestamp()'),
            quantity: null,
            quantity_native: null,
            aisle_id: blanco.aisle_id ?? null,
            capture_kind: 'undo',
            undoes_scan_uuid: objetivo,
            // `[ICR.Z1.3]` El deshacer queda en el nivel de lo que deshace (sólo para leer la bitácora).
            ...(blanco.bin_id ? { bin_id: blanco.bin_id } : {}),
          })
          .onConflict(['tenant_id', 'count_id', 'scan_uuid'])
          .ignore();
      }

      const vivas = await this.recalcularRenglon(trx, countId, item, slot, uid);

      const llave = InventoryCountService.llaveDeCaptura({ aisle_id: blanco.aisle_id ?? null, applied_by: uid });
      const propio = InventoryCountService.loPropio(vivas.get(llave));
      return {
        ok: true as const,
        undone: true,
        already_undone: !!yaDeshecha,
        item_id: item.id as string,
        slot,
        capture_uuid: yaDeshecha ? String(yaDeshecha.scan_uuid) : capturaUuid,
        undoes_scan_uuid: objetivo,
        aisle_id: (blanco.aisle_id ?? null) as string | null,
        product_id: (item.product_id ?? null) as string | null,
        /** Lo tuyo que queda vivo en ese rack y vuelta (`null` = ya no queda nada). */
        own_total: propio.own_total,
        own_parts: propio.own_parts,
      };
    });
    if (!('duplicate' in result)) await this.calificarRenglonSiQuedoCompleto(countId, result.product_id);
    return result;
  }


  /**
   * ⭐⭐ `[ICR.PB.4]` **El corte de un folio que viene del preconteo.** En ESTE instante, y en la misma transacción,
   * se toma la foto del libro y se escribe la hora de corte: el invariante «foto y hora son el mismo instante» se
   * conserva, sólo que el instante ya no es el de abrir. Lo preconteado ya está en el folio y toma el teórico de esta
   * foto. Congela la sucursal (salvo un folio de prueba), igual que abrir un total.
   *
   * Después corre el motor del 13+13: con la foto ya puesta, reparte lo preconteado y sortea la muestra de quien
   * preconteó. Si falla, el corte queda hecho y la siguiente acción lo reintenta.
   */
  async cortarPreconteo(countId: string, dto: { freeze_movements?: boolean } = {}): Promise<CorteDelPreconteo> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    const r = await this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (!enPreconteo(count))
        throw new ConflictException(
          cuerpoConCodigo(409, 'Conflict', `El folio ${count.folio} no está en preconteo: ya tiene corte o no es un 13+13.`, 'NO_ESTA_EN_PRECONTEO'),
        );
      const wh = await trx('commercial.warehouses').where({ id: count.warehouse_id }).first();
      if (!wh) throw new NotFoundException('Almacén no encontrado');
      const reg = await trx.raw(`SELECT to_regclass('analytics.v_inventory_count_book') IS NOT NULL AS ok`);
      if (!(reg as { rows: { ok: boolean }[] }).rows[0]?.ok)
        throw new ConflictException('No se puede cortar: falta el libro con negativos (analytics.v_inventory_count_book).');

      const promociones = await this.productosDePromocion(trx, wh);
      const subsetIds = count.es_prueba && Array.isArray(count.test_aisle_ids) && count.test_aisle_ids.length
        ? await leerProductosDeLosRacks(trx, count.test_aisle_ids as string[])
        : null;
      const freeze = count.es_prueba ? false : dto.freeze_movements !== false;
      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'counting', actor: uid, nombre: `El folio ${count.folio}`,
        set: { cut_at: trx.fn.now(), freeze_movements: freeze, updated_at: trx.fn.now(), updated_by: uid },
      });
      await sembrarFotoDelLibro(trx, { countId, warehouseId: count.warehouse_id, promociones, subsetIds, alCortar: true });
      const [{ n }] = await trx('commercial.inventory_count_items').where({ count_id: countId }).count<{ n: string }[]>('* as n');
      if (Number(n || 0) === 0)
        throw new BadRequestException('El almacén no tiene productos para contar: no se hizo el corte.');

      // Lo que el preconteo dejó, para decirlo al cortar (sin cantidades: el conteo es ciego).
      const { rows } = (await trx.raw(
        `SELECT count(*) FILTER (WHERE status = 'done')::int  AS cerrados,
                count(*) FILTER (WHERE status = 'taken')::int AS a_medias
           FROM commercial.inventory_count_rack_state
          WHERE count_id = ? AND pass = 1`,
        [countId],
      )) as { rows: { cerrados: number; a_medias: number }[] };
      const despues = await trx('commercial.inventory_counts').where({ id: countId }).first('cut_at', 'folio');
      this.logger.log(
        `[ICR.PB.4] folio ${despues.folio}: CORTE. ${n} renglones en la foto; ${rows[0].cerrados} anaquel(es) preconteado(s), ${rows[0].a_medias} a medias; freeze=${freeze}.`,
      );
      return {
        id: countId,
        folio: despues.folio as string,
        status: 'counting' as const,
        cut_at: new Date(despues.cut_at).toISOString(),
        freeze_movements: freeze,
        expected_items: Number(n),
        /** Anaqueles cerrados en el preconteo: cada uno espera que alguien revise su sello. */
        anaqueles_preconteados: Number(rows[0].cerrados),
        /** Anaqueles que se estaban precontando al cortar: siguen abiertos y se terminan como cualquier otro. */
        anaqueles_a_medias: Number(rows[0].a_medias),
      };
    });
    try {
      await this.tk.run((trx) => reconciliar13(trx, countId, uid));
    } catch (e) {
      this.logger.error(`[ICR.PB.4] NO MEDIDO: el motor falló después del corte del folio ${countId}: ${(e as Error)?.message ?? e}. La siguiente acción lo reintenta.`);
    }
    return r;
  }

  /**
   * ⭐⭐ `[ICR.PB.4]` **Revisar el sello de un anaquel preconteado**, ya con el corte hecho.
   *
   *  · `intacto` — vale lo preconteado. Queda quién lo revisó y cuándo.
   *  · `roto`    — lo preconteado de ese anaquel se DESHACE (cada captura viva recibe su deshacer, como si su autor lo
   *    hubiera tocado: la bitácora no se borra) y el anaquel vuelve a la cola como si nadie lo hubiera contado. Quien lo
   *    preconteó no lo vuelve a recibir (sigue en `held_by`).
   *
   * ⛔ Nadie revisa el sello de un anaquel que él mismo contó (regla 1 del preconteo): así la revisión es un testigo.
   * Sólo se revisa una vez: un sello revisado no se vuelve a revisar.
   */
  async revisarSello(countId: string, body: { aisle_id?: unknown; sello?: unknown }): Promise<SelloRevisado> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const { aisleId, sello } = validarPedidoDeSello(body);
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede revisar un sello.');
    const r = await this.tk.run(async (trx) => {
      if (!(await selloExiste(trx)))
        throw new ConflictException('La base todavía no guarda el sello del anaquel (falta la migración 20261207155641).');
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (!count.cut_at || (count.status !== 'counting' && count.status !== 'review'))
        throw rechazoDeSello(SELLO_SIN_CORTE, 'Los sellos se revisan después del corte, con el inventario en curso.');
      const fila = await trx('commercial.inventory_count_rack_state').where({ count_id: countId, aisle_id: aisleId, pass: 1 }).forUpdate().first();
      const precontado = !!fila && fila.status === 'done' && !!fila.finished_at && new Date(fila.finished_at).getTime() < new Date(count.cut_at).getTime();
      if (!fila || (!precontado && !fila.seal_status))
        throw rechazoDeSello(SELLO_NO_PRECONTEADO, 'Ese anaquel no se cerró en el preconteo: no tiene sello que revisar.');
      if (fila.seal_status) {
        if (fila.seal_status === sello && fila.seal_by === uid) return { ok: true as const, duplicate: true, sello, deshechas: 0 };
        throw rechazoDeSello(SELLO_YA_REVISADO, `Ese sello ya se revisó: ${fila.seal_status}.`);
      }
      const contaron = new Set<string>([...(fila.held_by ?? []), ...(fila.finished_by ? [fila.finished_by] : [])]);
      const capturas: CapturaDeConteo[] = await trx('commercial.inventory_count_scan_log')
        .where({ count_id: countId, aisle_id: aisleId, slot: 'count_1' })
        .orderBy('applied_at', 'asc')
        .orderBy('scan_uuid', 'asc')
        .select(...InventoryCountService.COLUMNAS_DE_CAPTURA, 'bin_id');
      for (const c of capturas) if (c.applied_by) contaron.add(c.applied_by);
      if (contaron.has(uid))
        throw new ForbiddenException(
          cuerpoConCodigo(403, 'Forbidden', 'Tú contaste ese anaquel en el preconteo: su sello lo revisa otra persona.', SELLO_PROPIO),
        );

      if (sello === 'intacto') {
        await trx('commercial.inventory_count_rack_state')
          .where({ id: fila.id })
          .update({ seal_status: 'intacto', seal_by: uid, seal_at: trx.fn.now(), updated_at: trx.fn.now(), updated_by: uid });
        this.logger.log(`[ICR.PB.4] folio ${count.folio}: sello INTACTO en ${aisleId}, revisado por ${uid}.`);
        return { ok: true as const, sello, deshechas: 0 };
      }

      // Sello roto: se deshace cada captura viva del anaquel en la vuelta 1, a nombre de quien la hizo.
      const vivas = capturasVivasConNivel(capturas as unknown as Parameters<typeof capturasVivasConNivel>[0]);
      const tocados = new Map<string, FilaDeRenglon | undefined>();
      for (const c of vivas) {
        await trx('commercial.inventory_count_scan_log')
          .insert({
            tenant_id: trx.raw('public.current_tenant_id()'),
            count_id: countId,
            scan_uuid: randomUUID(),
            item_id: c.item_id,
            slot: 'count_1',
            applied_by: c.applied_by,
            applied_at: trx.raw('clock_timestamp()'),
            quantity: null,
            quantity_native: null,
            aisle_id: aisleId,
            capture_kind: 'undo',
            undoes_scan_uuid: c.scan_uuid,
            ...(c.bin_id ? { bin_id: c.bin_id } : {}),
          });
        if (!tocados.has(c.item_id)) tocados.set(c.item_id, await trx('commercial.inventory_count_items').where({ id: c.item_id }).forUpdate().first());
      }
      for (const item of tocados.values()) if (item) await this.recalcularRenglon(trx, countId, item, 'count_1', uid);
      // Los niveles declarados vacíos en el preconteo dejan de estarlo: quien recuente los ve pendientes.
      await trx('commercial.inventory_count_level_state')
        .where({ count_id: countId, aisle_id: aisleId, pass: 1, empty: true })
        .update({ empty: false, updated_at: trx.fn.now(), updated_by: uid });
      await trx('commercial.inventory_count_rack_state')
        .where({ id: fila.id })
        .update({
          status: 'free',
          holder_id: null,
          taken_at: null,
          finished_at: null,
          finished_by: null,
          closed_empty: null,
          released_at: trx.fn.now(),
          released_by: uid,
          release_reason: 'Sello roto: se cuenta otra vez',
          seal_status: 'roto',
          seal_by: uid,
          seal_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          updated_by: uid,
        });
      this.logger.log(`[ICR.PB.4] folio ${count.folio}: sello ROTO en ${aisleId} (por ${uid}); ${vivas.length} captura(s) deshecha(s) y el anaquel vuelve a la cola.`);
      return { ok: true as const, sello, deshechas: vivas.length };
    });
    if (!('duplicate' in r)) {
      try {
        await this.tk.run((trx) => reconciliar13(trx, countId, uid));
      } catch (e) {
        this.logger.error(`[ICR.PB.4] NO MEDIDO: el motor falló después de revisar un sello en ${countId}: ${(e as Error)?.message ?? e}.`);
      }
    }
    return r;
  }

  /**
   * El renglón vuelve a ser la SUMA de sus capturas vivas en esa vuelta (con su unidad), y su estado. Lo usan deshacer
   * una captura y `[ICR.PB.4]` romper un sello. Devuelve las vivas por identidad de captura.
   */
  private async recalcularRenglon(
    trx: Knex.Transaction,
    countId: string,
    item: FilaDeRenglon,
    slot: string,
    uid: string,
  ): Promise<Map<string, CapturaDeConteo[]>> {
    const capturasAhora: CapturaDeConteo[] = await trx('commercial.inventory_count_scan_log')
      .where({ count_id: countId, item_id: item.id })
      .orderBy('applied_at', 'asc')
      .orderBy('scan_uuid', 'asc')
      .select(...InventoryCountService.COLUMNAS_DE_CAPTURA);
    const vivas = this.capturasVivas(capturasAhora, slot);
    const patch: Record<string, unknown> = { updated_at: trx.fn.now(), updated_by: uid };
    patch[slot] = vivas.size ? this.sumaDeCapturas(vivas) : null;
    // La unidad de la vuelta: la de una captura viva sin equivalencia si la hay; si no, la de
    // la viva más reciente; sin vivas, nada (no se deja una unidad de algo que ya no cuenta).
    const todas = [...vivas.values()].flat();
    const sinEq = todas.find((c) => c.unit != null && c.unit_factor == null);
    const ultima = todas.reduce<CapturaDeConteo | null>(
      (a, c) => (!a || new Date(c.applied_at).getTime() >= new Date(a.applied_at).getTime() ? c : a),
      null,
    );
    patch[`${slot}_unit`] = sinEq ? sinEq.unit : ultima?.unit ?? null;
    patch[`${slot}_factor`] = sinEq ? null : ultima ? (ultima.unit_factor == null ? null : Number(ultima.unit_factor)) : null;
    const valor = (s: string) => (s === slot ? patch[slot] : item[s]);
    const algoContado = ['count_1', 'count_2', 'count_3'].some((s) => valor(s) != null);
    // Igual que al capturar: el renglón vuelve a «contado» y lo califica `[ICR.M53]` después.
    // Si ya no queda nada contado, vuelve a «pendiente»: no contado no es cero.
    patch.status = algoContado ? 'counted' : 'pending';
    await trx('commercial.inventory_count_items').where({ id: item.id }).update(patch);
    return vivas;
  }

  /**
   * ⭐⭐ `[ICR.M53]` **La discrepancia se calcula sola, cuando entra la segunda vuelta.**
   *
   * Edgar, 2026-12-01: *«las discrepancias deberían calcular automáticamente»*. Tiene razón:
   * el estado de un renglón sale de tres números que ya están en su fila, el cálculo es
   * idempotente y no decide nada que una persona tenga que decidir. Un botón para eso es
   * trabajo que el sistema le pasa a alguien.
   *
   * ── Lo que NO hace, y es la mitad del diseño ──────────────────────────────────────────
   *
   * ⛔ **No mueve el folio a `review`.** Eso sí es una decisión de operación —hay gente en
   * piso— y es lo que vuelve a `computeDiscrepancies` una puerta de un solo sentido
   * (`[ICR.M32]`). Acá sólo se califica el RENGLÓN.
   *
   * ⛔ **Sólo en folios CIEGOS y sólo con las dos vueltas presentes.** En uno de una sola
   * vuelta, `c1` alcanzaría para resolver el renglón apenas se captura, y eso cambiaría el
   * avance que ve el supervisor a mitad del conteo sin que nadie lo haya pedido. Ahí el
   * botón sigue siendo el camino.
   *
   * ⛔ **No toca lo que un supervisor ya resolvió a mano** (`status = resolved`).
   *
   * Es la misma aritmética de `computeDiscrepancies`, por un renglón. Si cambia una, cambia
   * la otra: por eso el empate, el tercer conteo y la tolerancia se leen igual acá.
   */
  private async calificarRenglonSiQuedoCompleto(
    countId: string,
    productId: string | null,
  ): Promise<void> {
    if (!productId) return;
    try {
      await this.tk.run(async (trx) => {
        const count = await trx('commercial.inventory_counts').where({ id: countId }).first();
        if (!count || !count.blind_double_count) return;
        if (count.status !== 'counting' && count.status !== 'review') return;
        const [it] = await this.renglonesConEquivalencia(trx, countId, { productId });
        if (!it || it.status === 'resolved') return;
        const c1 = it.count_1 != null ? Number(it.count_1) : null;
        const c2 = it.count_2 != null ? Number(it.count_2) : null;
        const c3 = it.count_3 != null ? Number(it.count_3) : null;
        // Con una sola vuelta no hay nada que calificar: la otra puede cambiarlo todo.
        if (c1 == null || c2 == null) return;
        // ⛔ `[ICR.M55]` Y si alguna vuelta se contó en una unidad sin equivalencia conocida,
        //    tampoco: comparar 10 CJA contra 10 PZA no es una discrepancia, es una resta mal
        //    planteada. Queda al supervisor, y el bloqueo `sin_equivalencia` lo nombra.
        //    `[ICR.T1.D2]` Con la MISMA definición que el avance y el cierre (`SIN_EQUIVALENCIA`).
        if (it.sin_equivalencia) return;

        let finalQty: number | null = null;
        if (c1 === c2) finalQty = c1;
        else if (c3 != null && (c3 === c1 || c3 === c2)) finalQty = c3;

        if (finalQty == null) {
          if (it.status !== 'discrepancy') {
            await trx('commercial.inventory_count_items')
              .where({ id: it.id })
              .update({ status: 'discrepancy', updated_at: trx.fn.now() });
          }
          return;
        }

        // ⭐ `[ICR.Z1.8]` UNA regla con «calcular diferencias» (`calificarRenglon`): count-back por
        // umbral y, en folios `full` con libro ≤ 0, sobrante por verificar o negativo a lo contado.
        const cal = calificarRenglon({
          type: count.type, libro: this.varianceBaseline(count, it), contado: finalQty,
          umbralPct: Number(count.recount_threshold_pct) || 0,
        });
        await trx('commercial.inventory_count_items')
          .where({ id: it.id })
          .update(cal.status === 'discrepancy'
            ? { status: 'discrepancy', variance: cal.variance, notes: it.notes || cal.nota, updated_at: trx.fn.now() }
            : {
              final_qty: cal.final_qty, variance: cal.variance, status: 'resolved',
              ...(cal.reason_code ? { reason_code: cal.reason_code } : {}),
              ...(cal.nota ? { notes: it.notes ? `${it.notes}
${cal.nota}` : cal.nota } : {}),
              updated_at: trx.fn.now(),
            });
      });
    } catch (e) {
      // ⛔ Calificar es una conveniencia: la captura YA se guardó y el botón de recalcular
      //    sigue existiendo. Que esto falle no puede costarle una captura a nadie.
      this.logger.warn(
        `[ICR.M53] No se pudo calificar el renglón del producto ${productId} del folio ${countId}: ` +
          `${(e as Error)?.message ?? e}`,
      );
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Cómputo de discrepancias + paso a 'review'. (SUPERVISAR)
  // ─────────────────────────────────────────────────────────────────────────
  async computeDiscrepancies(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');

    return this.tk.run(async (trx) => {
      // ⛔⛔ `[ICR.T1.D1]` **Calcular diferencias NO reabre un folio cerrado.** No miraba el estado:
      // sobre un folio `reconciled` (o `cancelled`) lo regresaba a `review`, y `reconcile` —que
      // sólo rechaza esos dos estados— lo aceptaba otra vez. En un folio no congelado el ajuste es
      // relativo (saldo + (final − libro al contar)), así que el MISMO conteo se aplicaba dos
      // veces (red de seguridad: saldo 10 → 20 y dos movimientos). Sólo se calcula mientras se
      // cuenta o se revisa; lo demás es 409 y no se toca nada.
      // `FOR UPDATE` por la misma razón que `submitCount`: serializa contra `reconcile`, que
      // bloquea el folio igual. Sin él, un «calcular» que leyó `review` justo antes de que otro
      // reconciliara escribiría `review` encima de `reconciled`.
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      // ⛔ `[ICR.13+13.O5]` (D1) Un 13+13 no pasa por «calcular diferencias»: su número final lo decide el motor.
      negarEn1313(count, 'calcular diferencias');
      if (count.status !== 'counting' && count.status !== 'review')
        throw new ConflictException(
          `El folio está en estado '${count.status}'; ya no se calculan diferencias.`,
        );
      const threshold = Number(count.recount_threshold_pct) || 0;
      // ⭐⭐ `[ICR.Z1.1]` Inventario total con el acta de cobertura FIRMADA: lo no contado pasa a 0
      // con su causa. Antes del acta no se toca (K4): sigue siendo «sin contar».
      // ⛔⛔ `[ICR.Z1.6]` (integración) Y SIN acta de la vuelta actual, un total NO sale de `counting`:
      // «calcular» era la puerta lateral de `advancePass` —pasaba el folio a revisión sin la prueba
      // de que no se saltó nada—. Mismo 409 y mismo código que `advancePass`; la lectura es la del
      // servicio (vuelta ACTUAL, fail-closed sin la tabla). Un folio YA en revisión se recalcula igual.
      const acta = esCuadreACero(count) ? await this.actaDeCoberturaFirmada(trx, countId) : null;
      if (acta && !acta.firmada && count.status === 'counting')
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'ACTA_DE_COBERTURA_SIN_FIRMAR',
          fase: Number(count.current_pass) || 1,
          message: `No se calculan diferencias de un inventario total sin el acta de cobertura: ${acta.motivo}`,
        });
      const pasanACero = acta?.firmada ? await this.cerrarNoContadosTrasActa(trx, count) : 0;
      const items = await this.renglonesConEquivalencia(trx, countId);

      let discrepancies = 0;
      let resolved = 0;
      let sinEquivalencia = 0;
      for (const it of items) {
        // No re-procesar lo ya resuelto: re-correr "calcular discrepancias" no
        // debe pisar la resolución manual del supervisor ni revertir un item
        // 'resolved' de vuelta a 'discrepancy' (bloquearía el reconcile).
        if (it.status === 'resolved') continue;
        const c1 = it.count_1 != null ? Number(it.count_1) : null;
        const c2 = it.count_2 != null ? Number(it.count_2) : null;
        const c3 = it.count_3 != null ? Number(it.count_3) : null;
        if (c1 == null) continue; // sin contar — lo atrapa el coverage guard
        // ⛔ `[ICR.T1.D3]` Contado en una unidad sin equivalencia: el número está crudo (10 CJA
        // guardadas como 10) y el teórico en piezas. NO se califica —ni resuelto ni discrepancia—:
        // queda pendiente de equivalencia, el bloqueo `sin_equivalencia` lo nombra y se cuenta en
        // la respuesta. Es la misma regla que la calificación al capturar.
        if (it.sin_equivalencia) {
          sinEquivalencia++;
          continue;
        }

        let finalQty: number | null = null;
        let status = 'counted';

        if (count.blind_double_count) {
          if (c2 == null) {
            // falta segundo conteo
            status = 'counted';
          } else if (c1 === c2) {
            finalQty = c1;
          } else if (c3 != null && (c3 === c1 || c3 === c2)) {
            finalQty = c3; // el tercero rompe el empate
          } else {
            status = 'discrepancy';
            discrepancies++;
          }
        } else {
          finalQty = c1;
        }

        if (finalQty != null) {
          // Count-back y, en `full` con libro ≤ 0, la regla del PM (`calificarRenglon`, la MISMA
          // que la calificación al capturar).
          const cal = calificarRenglon({
            type: count.type, libro: this.varianceBaseline(count, it), contado: finalQty, umbralPct: threshold,
          });
          if (cal.status === 'discrepancy') {
            discrepancies++;
            await trx('commercial.inventory_count_items')
              .where({ id: it.id })
              .update({ status: 'discrepancy', variance: cal.variance, notes: it.notes || cal.nota, updated_at: trx.fn.now() });
          } else {
            status = 'resolved';
            resolved++;
            await trx('commercial.inventory_count_items')
              .where({ id: it.id })
              .update({
                final_qty: cal.final_qty, variance: cal.variance, status,
                ...(cal.reason_code ? { reason_code: cal.reason_code } : {}),
                ...(cal.nota ? { notes: it.notes ? `${it.notes}
${cal.nota}` : cal.nota } : {}),
                updated_at: trx.fn.now(),
              });
          }
        } else if (status === 'discrepancy') {
          await trx('commercial.inventory_count_items')
            .where({ id: it.id })
            .update({ status, updated_at: trx.fn.now() });
        }
      }

      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'review', actor: this.userId() ?? null, nombre: `El folio ${count.folio}`,
        set: { updated_at: trx.fn.now(), updated_by: this.userId() },
      });

      /** `sin_equivalencia`: renglones que NO se calificaron por estar contados en una unidad sin
       *  equivalencia conocida. Se declara: no son resueltos ni discrepancias (regla 11). */
      return {
        status: 'review', resolved, discrepancies, sin_equivalencia: sinEquivalencia,
        /** `[ICR.Z1.1]` Sólo en el inventario total: cuántos no contados pasaron a 0 tras el acta. */
        ...(esCuadreACero(count) ? { pasan_a_cero: pasanACero } : {}),
      };
    });
  }

  /**
   * `[ICR.T1.D2]` Los renglones del folio (enteros) con la bandera `sin_equivalencia` calculada
   * por `SIN_EQUIVALENCIA`. La comparten el avance, el cierre, «calcular diferencias» y la
   * calificación al capturar: un solo lugar que decide qué renglón no se puede comparar todavía.
   */
  private async renglonesConEquivalencia(
    trx: Knex.Transaction,
    countId: string,
    uno: { productId?: string | null; itemId?: string | null } = {},
  ) {
    // ⛔ `[ICR.T0]` Pedir UN renglón con la llave vacía (`''`, `null`, `undefined`) devolvía el
    // FOLIO ENTERO: el filtro se caía y quien esperaba una fila tomaba la primera de 3,600. Si se
    // nombró la llave, tiene que traer valor; el folio entero se pide sin llave (`{}`).
    const pideUno = 'itemId' in uno || 'productId' in uno;
    if (pideUno && !uno.itemId && !uno.productId)
      throw new Error('[ICR.T0] renglonesConEquivalencia: se pidió UN renglón con la llave vacía.');
    const filtro = uno.itemId ? ' AND i.id = ?' : uno.productId ? ' AND i.product_id = ?' : '';
    const binds = uno.itemId ? [countId, uno.itemId] : uno.productId ? [countId, uno.productId] : [countId];
    // Las filas son las de la tabla (`i.*`), como las de `select('*')` que reemplaza. El LATERAL
    // corre la subconsulta de `SIN_EQUIVALENCIA` UNA vez por renglón y la reusan las dos banderas.
    const { rows } = await trx.raw(
      `SELECT i.*, eq.sin_equivalencia,
              ${sinEquivalenciaPendiente('eq.sin_equivalencia')} AS sin_equivalencia_pendiente
         FROM commercial.inventory_count_items i
        CROSS JOIN LATERAL (SELECT ${SIN_EQUIVALENCIA} AS sin_equivalencia) eq
        WHERE i.count_id = ?${filtro}`,
      binds,
    );
    return rows;
  }

  // Resolución manual de un item (supervisor decide el valor final). (SUPERVISAR)
  /**
   * ⛔ `[ICR.R2d]` La cantidad final va en la unidad base de Kepler, y sólo el kilo lleva decimales (la regla del conteo,
   * `cantidadInvalida`). «2.5 piezas» entraba: la pantalla ya no lo manda (R2c), y aquí tampoco se guarda. Si la unidad
   * base no se pudo leer, no se adivina: pasa como antes. 400 `FRACCION_EN_UNIDAD_ENTERA`.
   */
  private async fraccionEnUnidadEntera(trx: Knex.Transaction, item: { product_id: string; sku: string }, warehouseId: string, finalQty: number): Promise<void> {
    if (Number.isInteger(finalQty)) return;
    const { nativa } = await this.unidadesDeConteo(trx, item.product_id, item.sku, warehouseId).catch(() => ({ nativa: null }));
    const motivo = nativa?.unit ? cantidadInvalida(nativa.unit, finalQty) : null;
    if (motivo)
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', `${finalQty} en ${nativa?.unit}: sólo los kilos llevan decimales. Escribe un número entero.`, motivo));
  }

  async resolveItem(countId: string, itemId: string, dto: ResolveItemDto): Promise<ResolucionDeRenglon> {
    if (!UUID.test(countId) || !UUID.test(itemId))
      throw new BadRequestException('id inválido');
    if (typeof dto.final_qty !== 'number' || dto.final_qty < 0)
      throw new BadRequestException('final_qty debe ser >= 0');
    if (dto.reason_code && !VARIANCE_REASON_CODES.includes(dto.reason_code))
      throw new BadRequestException(
        `reason_code inválido. Usar uno de: ${VARIANCE_REASON_CODES.join(', ')}`,
      );
    // ⭐ `[ICR.Z0.3]` «La caja trae N», dicho por el supervisor: se valida la forma antes de tocar nada.
    if (dto.presentacion != null && (!unidadCanonica(dto.presentacion.unidad) || !factorGuardable(dto.presentacion.factor)))
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
        'La presentación necesita su unidad y cuántas piezas trae (mayor que 0, distinto de 1 y hasta 10,000).',
        'PRESENTACION_INVALIDA'));

    return this.tk.run(async (trx) => {
      const [item] = await this.renglonesConEquivalencia(trx, countId, { itemId });
      if (!item) throw new NotFoundException('Item no encontrado');
      const count = await this.getCountOrThrow(trx, countId);

      // ⛔ `[ICR.R2d]` Sólo el kilo lleva decimales: «2.5 piezas» no se fija a mano.
      await this.fraccionEnUnidadEntera(trx, item, count.warehouse_id, dto.final_qty);

      // ⛔⛔ [IC.F3] CUÁNDO se puede fijar a mano una cantidad final. Decidido por Edgar el
      // 2026-11-26 sobre la auditoría (`docs/MODULOS/inventario-fisico.md` §9d, F3/F4).
      //
      // Antes no había ninguna condición: este método aceptaba cualquier artículo en
      // cualquier momento. En un folio de doble conteo CIEGO eso es una puerta que anula el
      // control que define al módulo — y encima el diálogo imprime el teórico justo arriba
      // del campo, o sea que le sopla la respuesta a quien la usa. Medido en prod: la pueden
      // abrir 21 personas y sólo 17 pueden reconciliar. Había más gente capaz de anular el
      // control que de cerrar el inventario.
      //
      // Las cuatro condiciones, en el orden en que la persona las puede resolver:
      if (['reconciled', 'cancelled'].includes(count.status))
        throw new ConflictException(
          `El folio está en estado '${count.status}'; su cantidad final ya no se toca.`,
        );
      // El mismo compromiso que defiende `reconcile()`: un no-contado NO se trata como cero,
      // y tampoco se le pone un número a mano para esquivarlo.
      // ⭐ (integración, 2-dic; lo encontró la simulación) En un TOTAL, lo que nadie contó y ya pasó
      // a cero tras el acta (el sistema le puso `final_qty` = 0 y su causa) sí admite que una persona
      // CORRIJA SU CAUSA (p. ej. merma en vez de `no_encontrado_recuento`): el recuento vive en
      // `inventory_count_recounts`, no en `count_1`. Sólo la causa: la cantidad no se toca.
      const soloCausa = esCuadreACero(count) && item.count_1 == null && item.final_qty != null;
      if (item.count_1 == null && !soloCausa)
        throw new ConflictException(
          'Nadie contó este artículo. No se le puede fijar una cantidad final: cuéntalo '
            + '(un no-contado NO se trata como cero).',
        );
      if (soloCausa && Number(dto.final_qty) !== Number(item.final_qty))
        throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
          `Nadie contó este artículo: pasó a ${Number(item.final_qty)} con el acta. Aquí sólo se cambia su causa, `
            + 'no su cantidad (para otra cantidad, hay que contarlo).', 'SOLO_CAUSA_EN_NO_CONTADO'));
      if (soloCausa && !dto.reason_code)
        throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
          'Para corregir lo que pasó a cero, indica la causa (reason_code).', 'CAUSA_OBLIGATORIA'));
      if (!soloCausa && count.blind_double_count && item.count_2 == null)
        throw new ConflictException(
          'Falta el segundo conteo de este artículo. En un conteo ciego la cantidad final no '
            + 'se fija antes de C1 y C2.',
        );
      // Lo que coincide lo resuelve «calcular discrepancias» solo. Acá se tocan los que NO
      // coincidieron, y los ya resueltos — corregir una resolución equivocada tiene que poder
      // hacerse; lo que no puede es fijar la primera cifra sin pasar por el conteo.
      //
      // ⭐ `[ICR.T1.D4]` Y los contados en una unidad SIN equivalencia (decisión del PM): esos no
      // se califican nunca solos —el número está crudo—, así que se quedan en `counted` y sin
      // esta puerta la salida «fíjala a mano» que les ofrece el bloqueo sería falsa. El valor
      // final ES la decisión, y por eso pide motivo: queda escrito por qué ese número.
      // ⛔ `[ICR.T0]` Y el motivo se pide en CUALQUIER estado (`discrepancy`, `resolved` por el
      // sistema o por una persona), no sólo en `counted`.
      const sinEquivalencia = item.sin_equivalencia === true;
      if (sinEquivalencia && !dto.reason_code)
        throw new BadRequestException(
          'Este artículo se contó en una unidad sin equivalencia: para fijar su cantidad final a '
            + 'mano indica el motivo (reason_code).',
        );
      if (!(sinEquivalencia && item.status === 'counted') && item.status !== 'discrepancy' && item.status !== 'resolved')
        throw new ConflictException(
          `Este artículo está en '${item.status}', no en discrepancia. Corre «calcular `
            + 'discrepancias»: lo que coincide se resuelve solo, y acá sólo se tocan los que no.',
        );

      const variance = +(dto.final_qty - this.varianceBaseline(count, item)).toFixed(3);
      // ⛔⛔ `[ICR.Z1.8]` Inventario total: TODA diferencia lleva su causa, de un catálogo cerrado
      // (`otro` no vale). Se valida contra la tabla (o su espejo si aún no existe).
      // ⛔ `[ICR.Z1.8]` Sobrante sobre libro ≤ 0 en un folio `full`: lo confirma alguien que NO lo
      // contó (decisión del PM, 2-dic). La bitácora cuenta: también quien fue «desplazado».
      if (esSobranteSobreLibroNoPositivo(count.type, this.varianceBaseline(count, item), dto.final_qty)) {
        const uidR = this.userId();
        const contaron = new Set<string>(
          [item.counted_by_1, item.counted_by_2, item.counted_by_3].filter((x): x is string => typeof x === 'string'));
        const bit = await trx('commercial.inventory_count_scan_log')
          .where({ count_id: countId, item_id: itemId }).whereNotNull('applied_by')
          .distinct<{ applied_by: string }[]>('applied_by');
        for (const b of bit) contaron.add(b.applied_by);
        if (!uidR || contaron.has(uidR))
          throw new ForbiddenException(cuerpoConCodigo(403, 'Forbidden',
            'Sobrante por verificar: el libro estaba en 0 o negativo y se contó mercancía. Lo confirma '
              + 'otra persona que no lo contó.', 'SOBRANTE_LO_CONFIRMA_OTRA_PERSONA'));
      }
      if (esCuadreACero(count)) {
        const causa = dto.reason_code || item.reason_code || null;
        if (causa && !causaValida(causa, true, await this.catalogoDeCausas(trx)))
          throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
            `La causa '${causa}' no vale en un inventario total: elige una del catálogo cerrado.`, 'CAUSA_NO_VALE_EN_TOTAL'));
        if (variance !== 0 && !causa)
          throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
            'En un inventario total toda diferencia lleva su causa (reason_code): elige una del catálogo.', 'CAUSA_OBLIGATORIA'));
      }
      await trx('commercial.inventory_count_items')
        .where({ id: itemId })
        .update({
          final_qty: dto.final_qty,
          variance,
          status: 'resolved',
          notes: dto.notes || item.notes,
          reason_code: dto.reason_code || item.reason_code,
          resolved_by: this.userId(),
          updated_at: trx.fn.now(),
          updated_by: this.userId(),
        });
      // ⭐⭐ `[ICR.Z0.3]` Fijar a mano un renglón SIN equivalencia es verificar la caja: su factor queda
      // guardado como presentación `verificado_en_conteo` (o en conflicto, sin pisar nada).
      const presentacion = sinEquivalencia && !soloCausa
        ? await this.presentacionDelFijadoAMano(trx, count, item, dto)
        : dto.presentacion ? noAplica('renglon_con_equivalencia') : null;
      return {
        ok: true, item_id: itemId, final_qty: dto.final_qty, variance, reason_code: dto.reason_code || item.reason_code || null,
        ...(presentacion ? { presentacion } : {}),
      };
    });
  }

  /**
   * ⭐⭐ `[ICR.Z0.3]` **Automatizar la verificación de la caja**: cuando el supervisor fija a mano un
   * renglón contado en una unidad sin equivalencia, el factor de esa unidad se guarda como
   * presentación verificada del producto, para que el próximo conteo (de cualquier folio) ya lo sepa.
   *
   *  · Con `dto.presentacion` («la caja trae 24»): se guarda ESE factor (`declarado`), si su unidad es
   *    una de las que quedaron sin equivalencia (si no, 400 `PRESENTACION_NO_PENDIENTE`: un factor para
   *    una unidad que nadie contó no se verificó en este conteo).
   *  · Sin él y con el motivo de unidad (`unidad_costo`, el que la pantalla pone por defecto): se
   *    DERIVA del total (`derivado_del_total`), sólo si es inequívoco. Si no, `no_aplica` con su motivo.
   *  · Con otro motivo: el total no es una conversión (recuento, merma…) → `no_aplica`.
   *
   * ⛔ Si ya había una vigente distinta (o Kepler resolvía otra con testigo), se marca CONFLICTO y no
   * se pisa. Sin la migración, el renglón igual se resuelve y se declara `migracion_pendiente`.
   */
  private async presentacionDelFijadoAMano(
    trx: Knex.Transaction,
    count: { id: string; folio?: string | null },
    item: { id: string; product_id: string | null },
    dto: ResolveItemDto,
  ): Promise<ResultadoDePresentacion> {
    const uid = this.userId();
    if (!item.product_id) return noAplica('renglon_sin_producto');
    if (!uid) return noAplica('sin_usuario');
    const vivas = capturasVivasConNivel(await capturasDelRenglon(trx, count.id, item.id));
    const vueltas = resumirVueltas(vivas);
    const evidencia = { folio: count.folio ?? null, countId: count.id, itemId: item.id };

    if (dto.presentacion) {
      const unidad = unidadCanonica(dto.presentacion.unidad) as string;
      const pendientes = unidadesPendientes(vueltas);
      if (!pendientes.includes(unidad))
        throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
          `En este renglón no quedó nada contado en ${unidad} sin equivalencia`
            + (pendientes.length ? ` (quedó en ${pendientes.join(', ')}).` : '.'),
          'PRESENTACION_NO_PENDIENTE'));
      return registrarPresentacionVerificada(trx, {
        productId: item.product_id, unidad, factor: dto.presentacion.factor,
        origen: 'verificado_en_conteo', metodo: 'declarado', verificadoPor: uid,
        evidencia: { ...evidencia, nota: dto.notes ?? null },
      });
    }
    if (dto.reason_code !== MOTIVO_DE_UNIDAD) return noAplica('motivo_no_es_de_unidad');
    const d = derivarFactorDelTotal(Number(dto.final_qty), vueltas);
    if (!d.ok) return noAplica(d.motivo);
    const detalle = vueltas
      .filter((v) => d.vueltas.includes(v.slot))
      .map((v) => `${v.slot}: (${Number(dto.final_qty)} − ${v.conocidas}) ÷ ${v.pendientes.find((p) => p.unidad === d.unidad)?.cantidad} ${d.unidad}`)
      .join(' · ');
    return registrarPresentacionVerificada(trx, {
      productId: item.product_id, unidad: d.unidad, factor: d.factor,
      origen: 'verificado_en_conteo', metodo: 'derivado_del_total', verificadoPor: uid,
      evidencia: { ...evidencia, nota: `Derivado del total fijado a mano = ${d.factor} por ${d.unidad} [${detalle}]` },
    });
  }

  /** Catálogo de motivos de varianza para el dropdown del supervisor. */
  varianceReasons() {
    return VARIANCE_REASONS;
  }

  /**
   * KPI de exactitud de inventario (IRA) sobre folios RECONCILIADOS.
   *   - ira_pct: exactitud por piezas (items dentro de tolerancia / total).
   *   - value_accuracy_pct: 1 − (Σ|varianza|·costo / Σ teórico·costo).
   *   - net_variance_value: merma (−) o sobrante (+) neto en $.
   *   - by_reason: desglose del shrinkage por causa (habilitado por reason_code).
   *   - recent_folios: IRA + merma neta por folio.
   * Tolerancia (default 0 = exacto): item exacto si |varianza| ≤ teórico·tol%/100.
   * Costo: `i.unit_cost` congelado al reconciliar; si no, [KE.3] el resolvedor unico
   * `analytics.v_erp_unit_cost` (testigo del MISMO ERP y almacen); ultimo recurso el proxy
   * de `inventory.products`. Antes el fallback era `cost_base` del catalogo. (SUPERVISAR)
   *
   * ── `[IRA.1]` TRES COSAS QUE ESTA PANTALLA CALLABA (medidas en prod, 2026-09-30) ────────
   *
   * 1. ⛔ **No decía que el proceso nunca corrió.** El IRA sólo mira `status='reconciled'`, y
   *    en prod hay **CERO**. Los 6 folios que existen están `cancelled`: se abrieron entre el
   *    15 y el 19-jun-2026 en los almacenes `01` y `02` con **18,845 renglones**, de los que
   *    se contaron **9 (0.05%)**. La pantalla mostraba «—», «$0», «0 folios» y dos mensajes de
   *    vacío distintos — nadie podía deducir de ahí que lo que falta no es descuadre sino el
   *    proceso entero. Ahora se devuelve `sin_reconciliar` con ese censo, y es lo primero que
   *    la pantalla dice.
   *
   * 2. ⛔ **`net_variance_value` salía en `$0` sin base.** Cero pesos de variación y "no hay
   *    con qué calcular la variación" son cosas distintas, y en una tarjeta de dinero se leen
   *    igual. Los tres importes salen **NULL** cuando no hay un solo ítem (ADR-056).
   *
   * 3. ⛔ **El costo ausente entraba como CERO.** El `COALESCE(...)` termina en `0`, así que un
   *    SKU sin testigo de costo aporta 0 al teórico **y** 0 a la varianza — o sea que una
   *    diferencia sin costo se ve como si no hubiera diferencia, e **infla**
   *    `value_accuracy_pct`. Hoy `v_erp_unit_cost` cubre el **100%** de las celdas con
   *    existencia, así que el daño es potencial y no actual; pero eso es una medición de hoy,
   *    no una garantía. Se cuenta y se devuelve `items_sin_costo` para que la pantalla pueda
   *    declararlo en vez de que el porcentaje suba solo.
   */
  async iraMetrics(q: { warehouse_id?: string; from?: string; to?: string; tolerance_pct?: number }) {
    if (q.warehouse_id && !UUID.test(q.warehouse_id))
      throw new BadRequestException('warehouse_id inválido');
    const tolPct = Number.isFinite(Number(q.tolerance_pct)) ? Math.max(0, Number(q.tolerance_pct)) : 0;

    return this.tk.run(async (trx) => {
      // ⛔ `[ICR.Z.PRUEBA]` La exactitud es un reporte real: un folio de prueba no la mueve.
      const filters = [`c.status = 'reconciled'`, noEsFolioDePrueba('c')];
      const binds: any[] = [];
      if (q.warehouse_id) { filters.push(`c.warehouse_id = ?`); binds.push(q.warehouse_id); }
      if (q.from) { filters.push(`c.reconciled_at >= ?`); binds.push(q.from); }
      if (q.to) { filters.push(`c.reconciled_at < ?`); binds.push(q.to); }
      const cost = `COALESCE(i.unit_cost, uc.costo_unitario, ip.venta_valor_costo_anual / NULLIF(ip.venta_unidad_anual, 0), 0)`;
      const accurate = `ABS(COALESCE(i.variance, 0)) <= (i.expected_qty * ${tolPct} / 100.0)`;
      const baseFrom = `
        FROM commercial.inventory_counts c
        JOIN commercial.inventory_count_items i ON i.tenant_id = c.tenant_id AND i.count_id = c.id
        LEFT JOIN public.products p ON p.id = i.product_id
        LEFT JOIN inventory.products ip ON ip.sku = i.product_sku
        LEFT JOIN analytics.v_erp_unit_cost uc ON uc.tenant_id = c.tenant_id
             AND uc.warehouse_id = c.warehouse_id AND uc.product_id = i.product_id
        LEFT JOIN commercial.warehouses w ON w.tenant_id = c.tenant_id AND w.id = c.warehouse_id
        WHERE ${filters.join(' AND ')}`;

      // `costoCrudo` es la misma cadena SIN el `0` final: sirve para CONTAR los que no tienen
      // testigo, que es lo que el COALESCE con cero vuelve invisible.
      const costoCrudo = `COALESCE(i.unit_cost, uc.costo_unitario,
        ip.venta_valor_costo_anual / NULLIF(ip.venta_unidad_anual, 0))`;
      const ov = (await trx.raw(
        `SELECT COUNT(*)::int AS total_items,
                COUNT(*) FILTER (WHERE ${accurate})::int AS accurate_items,
                COUNT(DISTINCT c.id)::int AS folios,
                COUNT(*) FILTER (WHERE ${costoCrudo} IS NULL)::int AS items_sin_costo,
                COALESCE(SUM(i.expected_qty * ${cost}), 0)::numeric AS expected_value,
                COALESCE(SUM(ABS(COALESCE(i.variance,0)) * ${cost}), 0)::numeric AS abs_variance_value,
                COALESCE(SUM(COALESCE(i.variance,0) * ${cost}), 0)::numeric AS net_variance_value
         ${baseFrom}`, binds)).rows[0];

      // ⛔ EL CENSO DE LO QUE EL IRA NO MIRA. Un folio cancelado desaparece del universo, y con
      // el proceso sin arrancar eso es TODO lo que hay: sin esto la pantalla no puede distinguir
      // "no hay descuadre" de "nunca se reconcilió un conteo".
      const otros = (await trx.raw(
        `SELECT c.status, COUNT(DISTINCT c.id)::int AS folios, COUNT(i.*)::int AS renglones,
                COUNT(i.*) FILTER (WHERE i.status <> 'pending')::int AS tocados,
                MIN(c.created_at)::date AS desde, MAX(c.created_at)::date AS hasta,
                COALESCE(string_agg(DISTINCT w.code, ', ' ORDER BY w.code), '') AS almacenes
           FROM commercial.inventory_counts c
           LEFT JOIN commercial.inventory_count_items i
             ON i.count_id = c.id AND i.tenant_id = c.tenant_id
           LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
          WHERE c.status <> 'reconciled'
            ${q.warehouse_id ? 'AND c.warehouse_id = ?' : ''}
          GROUP BY 1 ORDER BY 2 DESC`,
        q.warehouse_id ? [q.warehouse_id] : [])).rows;

      const byReason = (await trx.raw(
        `SELECT COALESCE(i.reason_code, 'sin_clasificar') AS reason_code,
                COUNT(*)::int AS items,
                COALESCE(SUM(ABS(COALESCE(i.variance,0))), 0)::numeric AS units,
                COALESCE(SUM(ABS(COALESCE(i.variance,0)) * ${cost}), 0)::numeric AS value
         ${baseFrom} AND COALESCE(i.variance,0) <> 0
         GROUP BY 1 ORDER BY value DESC`, binds)).rows;

      const recent = (await trx.raw(
        `SELECT c.id AS count_id, c.folio, c.warehouse_id, w.code AS warehouse_code, c.reconciled_at,
                COUNT(*)::int AS items,
                COUNT(*) FILTER (WHERE ${accurate})::int AS accurate,
                COALESCE(SUM(COALESCE(i.variance,0) * ${cost}), 0)::numeric AS net_variance_value
         ${baseFrom}
         GROUP BY c.id, c.folio, c.warehouse_id, w.code, c.reconciled_at
         ORDER BY c.reconciled_at DESC LIMIT 50`, binds)).rows;

      const total = Number(ov.total_items) || 0;
      const accurateN = Number(ov.accurate_items) || 0;
      const expVal = Number(ov.expected_value) || 0;
      const absVar = Number(ov.abs_variance_value) || 0;
      return {
        tolerance_pct: tolPct,
        folios: Number(ov.folios) || 0,
        total_items: total,
        accurate_items: accurateN,
        ira_pct: total ? +((accurateN / total) * 100).toFixed(2) : null,
        value_accuracy_pct: expVal ? +((1 - absVar / expVal) * 100).toFixed(2) : null,
        // ⛔ NULL y no 0 cuando no hay un solo item: "cero pesos de variacion" y "no hay con que
        // calcularla" se leen igual en una tarjeta de dinero, y son cosas distintas (ADR-056).
        net_variance_value: total ? +Number(ov.net_variance_value).toFixed(2) : null,
        abs_variance_value: total ? +absVar.toFixed(2) : null,
        expected_value: total ? +expVal.toFixed(2) : null,
        /** Items cuyo costo no resolvio: entran al calculo valuados en CERO, o sea que una
         *  diferencia sin costo se ve como si no hubiera diferencia e infla la exactitud. */
        items_sin_costo: Number(ov.items_sin_costo) || 0,
        /** Lo que el IRA NO mira: todo folio que no llego a `reconciled`. Con el proceso sin
         *  arrancar, esto es lo unico que hay que contar. */
        sin_reconciliar: otros.map((r: any) => ({
          status: r.status,
          folios: Number(r.folios), renglones: Number(r.renglones), tocados: Number(r.tocados),
          desde: r.desde, hasta: r.hasta, almacenes: r.almacenes,
        })),
        by_reason: byReason.map((r: any) => ({
          reason_code: r.reason_code,
          items: Number(r.items),
          units: +Number(r.units).toFixed(3),
          value: +Number(r.value).toFixed(2),
        })),
        recent_folios: recent.map((r: any) => ({
          count_id: r.count_id, folio: r.folio,
          warehouse_id: r.warehouse_id, warehouse_code: r.warehouse_code,
          reconciled_at: r.reconciled_at,
          items: Number(r.items), accurate: Number(r.accurate),
          ira_pct: Number(r.items) ? +((Number(r.accurate) / Number(r.items)) * 100).toFixed(2) : null,
          net_variance_value: +Number(r.net_variance_value).toFixed(2),
        })),
      };
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Tablero del supervisor: avance, discrepancias, valor en riesgo. (SUPERVISAR)
  // ─────────────────────────────────────────────────────────────────────────
  async getProgress(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');

    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const pass = Number(count.current_pass) || 1;
      const passCol = pass >= 2 ? 'count_2' : 'count_1';

      const [agg] = await trx('commercial.inventory_count_items as i')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        // Costo en modo inventory (item por sku, sin product_id): proxy = costo
        // anual / unidades anuales del catálogo ERP. Así value_at_variance deja
        // de salir 0 en folios inventory-source.
        .leftJoin('inventory.products as ip', 'ip.sku', 'i.product_sku')
        // [KE.3] mismo resolvedor de costo que iraMetrics y que el congelado al reconciliar.
        .leftJoin('analytics.v_erp_unit_cost as uc', function () {
          this.on('uc.tenant_id', '=', 'i.tenant_id')
            .andOn('uc.product_id', '=', 'i.product_id')
            .andOnVal('uc.warehouse_id', '=', count.warehouse_id);
        })
        .where('i.count_id', countId)
        .select(
          trx.raw('COUNT(*)::int AS total'),
          trx.raw(`COUNT(*) FILTER (WHERE i.count_1 IS NOT NULL)::int AS counted_once`),
          trx.raw(`COUNT(*) FILTER (WHERE i.count_1 IS NULL)::int AS uncounted`),
          trx.raw(`COUNT(*) FILTER (WHERE i.${passCol} IS NOT NULL)::int AS counted_pass`),
          trx.raw(`COUNT(*) FILTER (WHERE i.status = 'discrepancy')::int AS discrepancies`),
          trx.raw(`COUNT(*) FILTER (WHERE i.status = 'resolved')::int AS resolved`),
          trx.raw(
            `COALESCE(SUM(ABS(COALESCE(i.variance,0)) * COALESCE(uc.costo_unitario, ip.venta_valor_costo_anual / NULLIF(ip.venta_unidad_anual, 0), 0)) FILTER (WHERE i.status='resolved'), 0)::numeric AS value_at_variance`,
          ),
          // `[ICR.UI.17]` Los resueltos CON diferencia que no tienen costo: arriba suman $0 sin
          // decirlo (el COALESCE de arriba). La pantalla lo declara junto al valor en riesgo.
          trx.raw(
            `COUNT(*) FILTER (WHERE i.status='resolved' AND COALESCE(i.variance,0) <> 0
               AND COALESCE(uc.costo_unitario, ip.venta_valor_costo_anual / NULLIF(ip.venta_unidad_anual, 0)) IS NULL)::int AS resolved_sin_costo`,
          ),
        );

      /**
       * `[IC.UB1]` **Cuántos artículos del folio tienen ubicación asignada.**
       *
       * Va en el tablero y no se calcula en la pantalla a propósito: la lista se topa en
       * 2,000 de 3,364, así que contar ahí daría una cobertura sobre una muestra y la
       * publicaría como si fuera del folio. El denominador tiene que ser el folio entero.
       */
      const [ubic] = await trx('commercial.inventory_count_items as i')
        .joinRaw(
          `LEFT JOIN LATERAL (${UBICACION_DEL_PRODUCTO} AND v.product_id = i.product_id) ub ON TRUE`,
          [count.warehouse_id],
        )
        .where('i.count_id', countId)
        .select(trx.raw('COUNT(ub.codigos)::int AS located'));

      // ── Productividad por contador (1.ª vuelta) ───────────────────────────────────────
      //
      // ⚠️ `[ICR.M3]` Ya no se agrupa por `counted_by_1`: con la captura como unidad, un
      // renglón puede tener capturas de varias personas y esa columna guarda sólo a **quien
      // capturó último**. Agrupando por ahí, quien contó y fue «desplazado» desaparecía del
      // tablero — el crédito se lo llevaba el último en pasar. La bitácora los tiene a todos.
      //
      // `counts` cuenta **renglones tocados**, no capturas: dos capturas del mismo producto en
      // dos racks son un artículo contado, no dos.
      const { rows: byCounter } = await trx.raw(
        `SELECT l.applied_by AS user_id,
                COUNT(DISTINCT l.item_id)::int AS counts,
                COUNT(DISTINCT l.item_id) FILTER (WHERE i.status = 'discrepancy')::int AS discrepancies
           FROM commercial.inventory_count_scan_log l
           JOIN commercial.inventory_count_items i ON i.id = l.item_id
          WHERE l.count_id = ? AND l.slot = 'count_1' AND l.applied_by IS NOT NULL
          GROUP BY l.applied_by`,
        [countId],
      );

      const total = Number(agg.total) || 0;
      const counted = Number(agg.counted_once) || 0;
      const countedPass = Number(agg.counted_pass) || 0;

      // [CNT.1] ⛔ ¿SE PUEDE CERRAR, Y SI NO, QUE FALTA? Con el MISMO metodo que usa
      // `reconcile()` para rechazar. Antes esto solo se sabia apretando el boton y recibiendo
      // un 409 -- despues de haber contado, o de haber abandonado. Los 6 folios de prod estan
      // cancelados justo por eso: 18,845 renglones y 9 contados.
      // ⛔ `[ICR.T1.D2]` Los renglones ENTEROS y con la bandera de equivalencia, por el mismo
      // cargador que usa `reconcile()`. Antes este select traía seis columnas a mano y le
      // faltaban las de la unidad: `sin_equivalencia` no aparecía nunca, el avance decía «se
      // puede cerrar» y el botón devolvía 409.
      // `[ICR.Z1.1]` El acta de cobertura, con la MISMA lectura que `reconcile()` (agente D): sin
      // pasarla, un folio total mostraría siempre «sin acta» aunque esté firmada.
      const bloqueos = ['reconciled', 'cancelled'].includes(count.status)
        ? []
        : this.bloqueosParaReconciliar(count, await this.renglonesConEquivalencia(trx, countId), {
            acta: (await this.actaDeCoberturaFirmada(trx, countId)).firmada,
            estadoConcilia: await this.estadoConcilia(trx, count),
          });

      // `[ICR.UI.17]` El detalle es de UN folio: dice de qué sucursal es (tipo `detalle`, regla 17).
      const wh = await trx('commercial.warehouses').where({ id: count.warehouse_id }).first('code', 'name');
      const historial = await historialDeEstados(trx, { tenantId: count.tenant_id as string, table: 'commercial.inventory_counts', id: countId });
      return {
        folio: count.folio,
        status: count.status,
        /**
         * ⭐ `[ICR.R3d]` (ley 3) Lo que le pasó al folio: cada cambio de estado con quién, cuándo y por qué,
         * del rastro que escribe la base (`analytics.state_transitions`, R3a). Viejo → nuevo.
         * `historial_completo = false`: el folio nació antes del rastro (11-dic-2026) y lo de antes vive
         * sólo en `notes` (D28: sin relleno).
         */
        historial: historial.cambios,
        historial_completo: historial.completo,
        warehouse_code: (wh?.code as string | undefined) ?? null,
        warehouse_name: (wh?.name as string | undefined) ?? null,
        /** `[ICR.UI.17]` Cuándo se cerró (reconciliado o cancelado). `null` mientras sigue abierto. */
        closed_at: (count.closed_at as string | Date | null | undefined) ?? null,
        /** `[ICR.Z1.6]` (integración) `full` = cierra con cuadre a cero (acta, ajuste a Kepler). */
        type: count.type as string,
        /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: sus lotes NO se exportan a Kepler. */
        es_prueba: count.es_prueba === true,
        /** `[ICR.13+13.O6.C3]` En un 13+13 el detalle del folio pinta el panel del 13+13, no el de dos vueltas. */
        method: (count.method as string | undefined) ?? 'dos_vueltas',
        current_pass: pass,
        blind_double_count: count.blind_double_count,
        coverage_pct: total ? +((counted / total) * 100).toFixed(1) : 0,
        pass_coverage_pct: total ? +((countedPass / total) * 100).toFixed(1) : 0,
        /** `[IC.UB1]` Artículos con ubicación en el catálogo de `/almacen/ubicaciones`. */
        located: Number(ubic?.located) || 0,
        ...agg,
        /** Lo que impide cerrar, en el orden en que `reconcile()` los evalua. */
        bloqueos,
        /**
         * `[ICR.T0]` Las notas del folio: la descripción con que se abrió y, una por línea
         * (`\n`), cada `[Avance forzado] …` y, en los folios de antes del historial, el `[Cancelado] …`
         * (`[ICR.R3d]`: desde D26 la cancelación vive en `historial`). `null` = el folio no tiene notas.
         */
        notes: (count.notes as string | null) ?? null,
        /** Vacio + folio abierto = se puede reconciliar. No es una opinion de la pantalla. */
        puede_reconciliar: bloqueos.length === 0
          && !['reconciled', 'cancelled'].includes(count.status),
        by_counter: byCounter,
      };
    });
  }

  /**
   * Resuelve un código de barras (o product_id) a la identificación del producto
   * — nombre/sku/marca/ubicación — para que el contador confirme QUÉ escaneó.
   * CIEGO: no devuelve existencia ni teórico. (CONTAR)
   *
   * ⛔⛔ `[ICR.M49]` **`countId` NO es opcional por comodidad: sin él esta pantalla buscaba
   * con otra escalera que la de contar.** Medido el 2026-12-01: este endpoint pasaba `null`,
   * así que el nivel por NOMBRE de `[ICR.M48]` —que sólo existe dentro del folio— nunca
   * corría acá. La persona tecleaba la descripción, la pantalla contestaba «código no
   * reconocido»… y la misma descripción SÍ resolvía al capturar. Identificar y contar tienen
   * que usar la misma regla, o la pantalla miente sobre lo que el sistema sabe.
   */
  async resolveProduct(
    barcode?: string,
    productId?: string,
    countId?: string,
  ): Promise<ProductoIdentificado> {
    const code = barcode?.trim();
    if (!code && !(productId && UUID.test(productId)))
      throw new BadRequestException('Se requiere barcode o product_id');

    return this.tk.run(async (trx) => {
      // `[ICR.M56]` El almacen del folio, una sola vez: lo necesita la equivalencia de
      // unidades para completar desde el ERP lo que el catalogo de codigos no declara.
      const almacenDelFolio: string | null =
        countId && UUID.test(countId)
          ? ((await trx('commercial.inventory_counts').where({ id: countId }).first('warehouse_id')) as { warehouse_id?: string } | undefined)?.warehouse_id ?? null
          : null;
      // 1) inventory.products = catálogo del almacén (TODOS los productos, con
      //    codigo_barras). Es la fuente real en prod. Sin tenant_id ni id uuid;
      //    se identifica por sku → product_id queda null (el conteo por sku es
      //    parte del rework pendiente; acá solo reconocemos el producto).
      if (code) {
        const inv = await this.resolveInvByCode(trx, code);
        if (inv) {
          // [IC.F13] `inventory.products.categoria` NO es la marca: es un CÓDIGO de categoría.
          // Viajaba en `brand_name` y la pantalla del contador lo pintaba junto al SKU como si
          // fuera un dato del producto — «00203 · 341».
          //
          // Medido en prod el 2026-11-26: de 10,266 productos, 9,321 traen categoría y los
          // 9,321 son NUMÉRICOS (492 códigos distintos) — nunca fue un nombre de marca. El
          // 97.1 % sí casa con `catalog.categories.code`, y ahí «341» resulta ser
          // «PROMOCIONES», que es exactamente lo que era ese producto.
          //
          // Entonces se manda el NOMBRE, en un campo que dice lo que trae. Si el código no
          // casa (2.9 %) no se manda nada: un «341» suelto no le dice nada a quien cuenta.
          const cat = inv.categoria
            ? await trx('catalog.categories').where({ code: inv.categoria }).first('name')
            : null;
          /*
            ⛔⛔ `[ICR.M58]` **Esta rama perdía el `product_id`, y con él la mitad del trabajo.**

            `resolveProduct` tiene dos ramas: el catálogo del ALMACÉN (`inventory.products`,
            que identifica por SKU y no tiene UUID) y el comercial (`public.products`, que sí).
            La primera gana casi siempre, y llamaba a `unidadesDeConteo` con `productId = null`.

            Consecuencia medida en prod el 2026-12-01, probando con el usuario de David contra
            el folio vivo: el SKU **60023** (GELATINA MANZANA/DGARI) salía con `CJA` sin
            equivalencia —`factor: null`— **mientras el ERP la declara: 50**. El arreglo de
            `[ICR.M56]` no podía ni correr, porque sin `product_id` no hay a qué producto
            preguntarle. Un arreglo que no alcanza al camino que de verdad se usa no arregla nada.

            ⭐ El UUID se resuelve **dentro del folio**, no por SKU contra el catálogo entero:
            `public.products` tiene el mismo SKU más de una vez (es el defecto `[IC.F1]`, el
            que creaba renglones fantasma con teórico 0), y en el folio hay exactamente uno.
            Sin folio no se adivina: se queda en `null` y la unidad se declara desconocida.

            ⛔ Lo que NO cambia: la respuesta sigue mandando `product_id: null` en esta rama.
            El id de acá es para RESOLVER LA UNIDAD, no para cambiar cómo se captura — al
            capturar, el servidor vuelve a resolver el código dentro del folio y de ahí sale
            la identidad buena. Tocar eso sería otro cambio, y no es el que hace falta.
          */
          const idEnElFolio = countId && UUID.test(countId)
            ? ((await trx('commercial.inventory_count_items as i')
                .join('public.products as p', 'p.id', 'i.product_id')
                .where('i.count_id', countId)
                .andWhere('p.sku', inv.sku)
                .first('i.product_id')) as { product_id?: string } | undefined)?.product_id ?? null
            : null;
          // `[IC.F24]` En qué unidad se cuenta: la del código que trae el SKU, y las demás
          // como opción. Sin primario no se inventa una — la pantalla lo declara.
          const un = await this.unidadesDeConteo(trx, idEnElFolio, inv.sku, almacenDelFolio);
          return {
            product_id: null,
            sku: inv.sku,
            product_name: inv.nombre,
            barcode: inv.codigo_barras,
            brand_name: null,
            category_name: cat?.name ?? null,
            unit_default: un.nativa?.unit ?? null,
            units_available: un.opciones,
            location: null,
            unit_sale: inv.unidad_venta ?? null,
            source: 'inventory',
          };
        }
      }

      // 2) Fallback: catalog.products (catálogo comercial; poblado en local).
      let prod: any = null;
      /** `[ICR.M11]` Lo que se supo del codigo escaneado, para que la pantalla preseleccione. */
      let codigoResuelto: CodigoResuelto | null = null;
      if (productId && UUID.test(productId)) {
        prod = await trx('public.products').where({ id: productId }).first();
      } else if (code) {
        // `[ICR.M10]` Mismo resolvedor que `submitCount`, y desde `[ICR.M49]` con el MISMO
        // folio: si identificar y contar usan reglas distintas, la pantalla dice «no
        // encontrado» para algo que después sí se cuenta — o peor, al revés.
        const folio = countId && UUID.test(countId) ? countId : null;
        const hallado = await this.resolverProductoPorCodigo(trx, folio, code, true);
        codigoResuelto = hallado;
        if (hallado) prod = await trx('public.products').where({ id: hallado.product_id }).first();
      }
      if (!prod)
        throw new NotFoundException(
          cuerpoConCodigo(404, 'Not Found', 'Sin producto para ese código', 'CODIGO_DESCONOCIDO'),
        );
      const brand = prod.brand_id
        ? await trx('public.brands').where({ id: prod.brand_id }).first()
        : null;
      // `[IC.F24]` Misma regla en las dos ramas, para que la pantalla no tenga que adivinar.
      // `[ICR.M56]` El almacen del folio, para completar la equivalencia desde el ERP. Sin folio
      // se queda sin ese relleno y la unidad sale declarada como desconocida, que es lo honesto.
      const un = await this.unidadesDeConteo(trx, prod.id, prod.sku, almacenDelFolio);
      return {
        product_id: prod.id,
        sku: prod.sku,
        product_name: prod.nombre,
        brand_name: brand?.nombre ?? null,
        unit_default: un.nativa?.unit ?? null,
        units_available: un.opciones,
        // Acá `brand_name` SÍ es la marca (`public.brands`). La categoría se manda en su
        // propio campo para que las dos ramas tengan la misma forma y nadie lea una por otra.
        category_name: null,
        // `[IC.UB1]` NO se manda `prod.location`: es la constante `Z000`. Y acá tampoco se
        // puede resolver la de verdad, porque este endpoint no sabe de qué folio viene y
        // una ubicación depende del almacén. Vacío declarado antes que un relleno.
        location: null,
        unit_sale: prod.unit_sale ?? null,
        source: 'catalog',
        /**
         * ⭐ `[ICR.M11]` En qué unidad está el código que se escaneó. Es lo que le permite a la
         * pantalla de `[ICR.M6]` preseleccionar «cajas» sin que nadie lo teclee. ⛔ Informativo:
         * el factor falta en 248 de 254 códigos de caja, así que no se aplica solo.
         */
        scanned_unit: codigoResuelto?.unidad_del_codigo ?? null,
        scanned_unit_factor: codigoResuelto?.factor_del_codigo ?? null,
        scanned_code_is_native: codigoResuelto?.es_codigo_nativo ?? null,
      };
    });
  }

  // Progreso CIEGO para el contador: avance sin teórico ni varianza. (CONTAR)
  async counterProgress(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const uid = this.userId();
      // El avance ciego se mide contra la pasada activa (count_1 o count_2).
      const pass = Number(count.current_pass) || 1;
      const col = pass >= 2 ? 'count_2' : 'count_1';
      /*
        ⛔ `[ICR.M16]` **«Llevas N» es de ESTA pasada, no de las tres.**

        Decía `counted_by_1 OR counted_by_2 OR counted_by_3`, o sea el acumulado de todo el
        folio, mientras `total`, `counted` y `remaining` miden sólo la pasada activa. El efecto:
        al arrancar la Fase 2 el contador abre la pantalla y lee **«llevas 340 · el folio 0/3364»**
        — su marcador de la fase anterior ya puesto, contra un avance en cero. Peor que confundir:
        a la mitad de la Fase 2 el número parece decir que casi terminó.
      */
      const autor = pass >= 2 ? 'counted_by_2' : 'counted_by_1';
      const [agg] = await trx('commercial.inventory_count_items')
        .where({ count_id: countId })
        .select(
          trx.raw('COUNT(*)::int AS total'),
          trx.raw(`COUNT(*) FILTER (WHERE ${col} IS NOT NULL)::int AS counted`),
          trx.raw(`COUNT(*) FILTER (WHERE ${col} IS NULL)::int AS remaining`),
          trx.raw(`COUNT(*) FILTER (WHERE ${autor} = ?)::int AS mine`, [uid]),
        );
      return { folio: count.folio, status: count.status, current_pass: pass, ...agg };
    });
  }

  /** Catálogo blind-safe del folio para pre-cache offline del contador: identifica
   *  cada SKU del folio (barcode/sku/nombre/ubic.) SIN existencia ni teórico. (CONTAR) */
  async counterCatalog(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      await this.asegurarUniversoDelPreconteo(trx, count);
      if (count.stock_source === 'inventory') {
        return trx('commercial.inventory_count_items as i')
          .leftJoin('inventory.products as ip', 'ip.sku', 'i.product_sku')
          .where('i.count_id', countId)
          .select(
            trx.raw('NULL::uuid AS product_id'),
            'i.product_sku as sku',
            trx.raw('ip.codigo_barras AS barcode'),
            'ip.nombre as product_name',
            trx.raw('NULL::text AS location'),
          )
          .limit(20000);
      }
      // `[IC.UB1]` La ubicación del catálogo de UB, no la columna sembrada (constante `Z000`).
      return trx('commercial.inventory_count_items as i')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        .joinRaw(
          `LEFT JOIN LATERAL (${UBICACION_DEL_PRODUCTO} AND v.product_id = i.product_id) ub ON TRUE`,
          [count.warehouse_id],
        )
        .where('i.count_id', countId)
        .select(
          'i.product_id',
          'p.sku',
          'p.barcode',
          'p.nombre as product_name',
          trx.raw('ub.codigos AS location'),
        )
        .limit(20000);
    });
  }

  /**
   * ⭐ `[ICR.Z1.18]` La hoja «Buscar producto» del contador: busca en los productos DEL FOLIO por
   * nombre (el motor de `[ICR.M48]`), SKU o código; con `aisle_id`, lo que el mapa pone en ese
   * anaquel va primero, y sin texto lo lista para hojearlo. CIEGO: sin existencia, teórico,
   * conteos ni precio (la lógica y la lista blanca viven en `buscador-del-folio.ts`). (CONTAR)
   * ⚠️ Un folio sembrado de `inventory.products` (`stock_source = 'inventory'`, sin `product_id`)
   * no tiene en qué buscar: devuelve vacío, igual que el nivel por nombre de `resolveProduct`.
   */
  async buscarProductosDelFolio(
    countId: string,
    q?: string | null,
    aisleId?: string | null,
    limit?: number | null,
  ): Promise<ResultadoDelBuscador> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      await this.asegurarUniversoDelPreconteo(trx, count);
      return buscarEnElFolio(trx, { countId, q, aisleId, limit });
    });
  }

  /**
   * ⭐ `[ICR.Z0.3]` El factor verificado de N2 (`resolverFactorVerificado`), o `null` si la base no
   * puede contestarlo (sin la vista `analytics.v_kepler_unit_ladder`): entonces la captura sigue el
   * camino de antes y se deja dicho en el log. Nunca devuelve un 1 que no sea la nativa.
   */
  private async factorVerificadoSiSePuede(
    trx: Knex.Transaction,
    productId: string | null | undefined,
    unidad: string,
  ): Promise<ResolucionDelFactor | null> {
    if (!productId) return null;
    const r = await factorVerificadoSiHayEscalera(trx, productId, unidad);
    if (!r) this.logger.warn(`[ICR.Z0.3] NO MEDIDO: sin analytics.v_kepler_unit_ladder no se verifica el factor de ${unidad}; queda el de antes.`);
    return r;
  }

  /**
   * ⭐ `[ICR.Z1.4]` La FORMA de la captura mixta (lo de cada parte lo decide `expresarCapturaMixta`):
   * una lista de `{unidad, cantidad}`, con `capture_kind: 'add'` (una mixta se SUMA a lo anotado, no
   * corrige) y `quantity` = la suma de lo tecleado.
   */
  /**
   * ⭐ `[ICR.R2d]` La forma de «No hay»: `none_found` es `true` o `false`; con `true`, la cantidad es 0, sin partes y
   * sin «Corregir» (`replace`), y la captura queda como `add`. Devuelve el DTO normalizado. Pura.
   */
  static formaDeNoHay(dto: SubmitCountDto): SubmitCountDto {
    if (typeof dto.none_found !== 'boolean')
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', 'none_found es sí o no.', 'NO_HAY_INVALIDO'));
    if (!dto.none_found) return dto;
    if (dto.quantity !== 0)
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', '«No hay» va con cantidad 0.', 'NO_HAY_CON_CANTIDAD'));
    if (dto.partes != null)
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', '«No hay» no lleva partes.', 'NO_HAY_CON_CANTIDAD'));
    if (dto.capture_kind === 'replace')
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', '«No hay» no corrige: si anotaste algo, deshazlo.', 'NO_HAY_CON_LO_ANOTADO'));
    return { ...dto, capture_kind: 'add' };
  }

  static validarFormaDeLasPartes(dto: SubmitCountDto): void {
    const partes = dto.partes;
    if (!Array.isArray(partes) || !partes.length)
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', 'La captura no trae ninguna cantidad.', 'PARTES_VACIAS'));
    for (const p of partes) {
      if (!p || typeof p !== 'object' || typeof p.unidad !== 'string' || typeof p.cantidad !== 'number' || !Number.isFinite(p.cantidad))
        throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', 'Cada parte lleva su unidad y su cantidad.', 'CANTIDAD_INVALIDA'));
    }
    if (dto.capture_kind !== 'add')
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', "La captura en varias unidades se suma: capture_kind debe ser 'add'.", 'PARTES_SOLO_SUMAN'));
    const suma = partes.reduce((s, p) => s + p.cantidad, 0);
    if (Math.abs(suma - dto.quantity) > 1e-6)
      throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request', `quantity (${dto.quantity}) no es la suma de las partes (${+suma.toFixed(3)}).`, 'PARTES_NO_SUMAN'));
  }

  /**
   * `[IC.F24]` **En qué unidades se puede contar este producto, y cuál es la de por defecto.**
   *
   * Sale de `catalog.product_barcodes`, que tiene una fila por código de barras con su unidad
   * y su factor. Lo medido en prod el 2026-11-27, que es lo que autoriza a usarla así:
   *   · los **7,109** códigos `is_primary` son **TODOS** `kepler_base` y **TODOS** con factor 1
   *     ⇒ el código que viene con el SKU **nombra la unidad nativa**, la misma del teórico;
   *   · de los 55 productos con dos primarios, **0 difieren en unidad** ⇒ el desempate no es
   *     una moneda al aire;
   *   · cobertura: **2,849 de 3,364** artículos del folio tienen primario, y **556** tienen
   *     más de una unidad — ésos son los que hoy se podían contar mal en silencio.
   *
   * ⚠️ El factor de acá **NO** es el `display_box_factor` del ERP: se cruzaron y coinciden en
   * 21 de 511 (4.1 %). Por eso sólo se usan las razones INTERNAS de esta tabla, que sí son
   * consistentes entre sí, y nunca se mezclan las dos fuentes.
   *
   * Sin primario (15 % de los artículos) **no se inventa una unidad**: se devuelve `null` y
   * la pantalla lo declara. Un relleno sería el mismo defecto que esto arregla.
   */
  async unidadesDeConteo(
    trx: TrxConRaw,
    productId: string | null | undefined,
    sku: string | null | undefined,
    /**
     * `[ICR.M56]` El almacén del folio. Sin él no se puede completar la equivalencia desde el
     * ERP —el factor de caja es por almacén— y las unidades vuelven a salir incompletas. Es
     * opcional sólo porque hay un llamador que todavía no lo tiene; pasarlo es lo correcto.
     */
    warehouseId?: string | null,
  ): Promise<{ nativa: UnidadDeConteo | null; opciones: UnidadDeConteo[] }> {
    if (!productId && !sku) return { nativa: null, opciones: [] };
    // ⭐⭐ `[ICR.Z1.23]` Primero la FICHA DE KEPLER de la sucursal del folio (ODS): es la unidad del
    //    teórico y la escalera con la que Kepler convierte. Lo de abajo (códigos, catálogo, display_box)
    //    queda SÓLO para un SKU sin ficha en esa sucursal. La misma regla que el catálogo del teléfono
    //    (`unidadesDelProducto`), para que la pantalla y el servidor digan lo mismo.
    const deLaFicha = await this.unidadesDeLaFichaDeKepler(trx, productId, sku, warehouseId);
    if (deLaFicha) return deLaFicha;
    const { rows } = await trx.raw(
      `SELECT DISTINCT ON (b.unit) b.unit, b.factor::float8 AS factor, b.is_primary
         FROM catalog.product_barcodes b
        WHERE b.deleted_at IS NULL AND b.unit IS NOT NULL
          AND (b.product_id = ?::uuid OR (?::uuid IS NULL AND b.sku = ?))
        ORDER BY b.unit, b.is_primary DESC NULLS LAST, b.factor ASC`,
      [productId ?? null, productId ?? null, sku ?? null],
    );
    const filas = (rows ?? []) as unknown as { unit: string; factor: number; is_primary: boolean }[];
    const opciones: UnidadDeConteo[] = filas.map((f) => ({
      unit: f.unit,
      // ⛔ `[ICR.M55]` La NATIVA vale 1 por definición (es la unidad del teórico). Para
      //    cualquier otra, sin factor en el catálogo el valor honesto es `null`: no se sabe.
      factor:
        Number(f.factor) > 0 ? Number(f.factor) : f.is_primary === true ? 1 : null,
      factor_origen:
        Number(f.factor) > 0 ? 'codigo' : f.is_primary === true ? 'nativa' : null,
      es_nativa: f.is_primary === true,
    })) as UnidadDeConteo[];

    /*
      ⭐⭐ `[ICR.M36]` **Si el producto no tiene códigos, su unidad igual existe: está en el
      catálogo de productos.**

      Edgar, contando el 2026-12-01: *«el 83010 sale sin unidad de medida, todos tienen»*. Y
      tenía razón: `83010` (HABA C/CASCARA 1KG DON MEMO) declara `unit_sale = PZA`,
      `unit_purchase = CJA` y `factor_sale = 10` en `public.products` — lo que **no** tiene es
      una sola fila en `catalog.product_barcodes`, que era la única tabla que esto miraba.

      Medido en el folio de hoy: **13 productos** quedaban sin unidad por este motivo, y a la
      persona le salía «este producto no tiene unidad en el catálogo» — un rótulo falso que
      además la deja contando «como venga», sin poder declarar si son piezas o cajas.

      ⛔ El respaldo va DESPUÉS y sólo si no hubo códigos: cuando los hay, mandan ellos, que
      son los que la báscula del escáner conoce y los que traen el factor real de esa caja.
      Y el factor nunca se inventa: si el catálogo no lo declara, la unidad entra con factor 1
      y se ve que no hubo conversión, en vez de multiplicar por un número adivinado.
    */
    /*
      ⛔⛔ `[ICR.M59]` **Esto corría SÓLO si no había ningún código, y por eso el kilo no
      aparecía en el selector.**

      Edgar, 2026-12-01: *«mismo problema con las unidades en kg, medio kilo o así; te mencioné
      mil veces el selector para estos casos»*.

      Un producto que se vende POR PESO suele tener su código de barras en piezas o en paquete.
      Con la condición `if (!opciones.length)`, bastaba un solo código para que el catálogo de
      productos —que es donde vive `unit_sale = KGS`— no se mirara nunca. El selector ofrecía
      PZA y nada más, y quien tenía la báscula enfrente no tenía dónde decir «medio kilo».

      Es el mismo defecto que `[ICR.M56]`: varias fuentes contestan la misma pregunta y se
      consulta una sola. Ahora el respaldo corre SIEMPRE y **sólo agrega lo que falta**
      (`agregar` descarta la unidad que ya esté, sin importar mayúsculas), así que no le quita
      ni le cambia nada a los productos que sí tienen sus códigos completos.
    */
    {
      const { rows: pr } = await trx.raw(
        `SELECT p.unit_sale, p.unit_purchase, p.factor_sale::float8 AS factor_sale,
                p.factor_purchase::float8 AS factor_purchase
           FROM public.products p
          WHERE (p.id = ?::uuid OR (?::uuid IS NULL AND p.sku = ?))
          LIMIT 1`,
        [productId ?? null, productId ?? null, sku ?? null],
      );
      const p = pr?.[0] as
        | { unit_sale: string | null; unit_purchase: string | null; factor_sale: number | null; factor_purchase: number | null }
        | undefined;
      if (p) {
        // La de VENTA es la nativa: es la unidad en la que el almacén mueve la pieza suelta.
        const agregar = (unit: string | null, factor: number | null, nativa: boolean) => {
          const u = String(unit ?? '').trim();
          if (!u || opciones.some((o) => o.unit.toUpperCase() === u.toUpperCase())) return;
          const f = Number(factor);
          const hay = Number.isFinite(f) && f > 0;
          opciones.push({
            unit: u,
            // Igual que arriba: la nativa es 1 por definición; lo demás, o se sabe o es null.
            factor: hay ? f : nativa ? 1 : null,
            factor_origen: hay ? 'catalogo' : nativa ? 'nativa' : null,
            es_nativa: nativa,
          });
        };
        // ⛔ `nativa = true` SÓLO si todavía no hay una: la del código primario manda, y
        //    dos nativas harían que la conversión no supiera contra qué convertir.
        agregar(p.unit_sale, p.factor_sale, !opciones.some((o) => o.es_nativa));
        agregar(p.unit_purchase, p.factor_purchase, false);
      }
    }

    /*
      ⭐⭐⭐ `[ICR.M56]` **El hueco no se declara: se LLENA, con la fuente de la que ya sale
      el teórico.**

      Edgar, 2026-12-01: *«nada de parches, las soluciones tienen que ser robustas»*. Y antes:
      *«si es caja se declara en caja, si es pieza se declara pieza, por eso el selector»*.

      El defecto no era que faltara el dato — es que **tres lugares contestan la misma
      pregunta y el contador consultaba el único vacío**. Medido en el folio vivo del
      2026-12-01, sobre los 42 productos con código de CAJA:

        · `catalog.product_barcodes.factor` (lo único que se leía) ....  **3 de 42**
        · `v_erp_stock_on_hand.display_box_factor` ....................  **42 de 42**
        · el renglón del folio, que ya lo copió al abrir ..............  61 de 250 renglones

      ⭐ **El control que lo vuelve usable** (regla 10: nunca adivinar una fuente): en los 17
      códigos de caja del almacén que SÍ traen factor en el catálogo, el del ERP coincide
      **17 de 17, cero diferencias**. Y no es una coincidencia cualquiera: `display_box_factor`
      viaja en la MISMA fila que `qty_stock_units`, que es el teórico que se congeló al abrir
      el folio — o sea que es el factor consistente con el número contra el que se va a
      comparar. Usar otro es fabricar una varianza.

      ⛔ El ERP **no pisa** lo que el catálogo ya declaró: sólo rellena lo que falta. Donde
      los dos existen coinciden, así que el orden no cambia ningún número de hoy — y si algún
      día dejaran de coincidir, el que manda sigue siendo el que ya mandaba, sin sorpresas.
    */
    const sinFactor = opciones.filter((o) => o.factor === null);
    if (sinFactor.length && warehouseId && productId) {
      const { rows: er } = await trx.raw(
        `SELECT NULLIF(e.display_box_factor, 0)::float8 AS caja
           FROM analytics.v_erp_stock_on_hand e
          WHERE e.product_id = ?::uuid AND e.warehouse_id = ?::uuid
            AND e.tenant_id = public.current_tenant_id()
          LIMIT 1`,
        [productId, warehouseId],
      );
      const caja = Number((er?.[0] as { caja?: number } | undefined)?.caja);
      // ⛔ `[ICR.Z1.3]` (simulación 2-dic) `display_box_factor` vale 1 POR OMISIÓN cuando la vista no
      //    resolvió el factor: «3 CJA» se guardaba como 3 piezas en silencio. Una caja de 1 no es un
      //    factor resuelto: sólo > 1 rellena; si no, la unidad queda «sin equivalencia».
      if (Number.isFinite(caja) && caja > 1) {
        // ⛔⛔ Y SOLO si hay UNA sola unidad sin factor que no sea la nativa.
        //    `display_box_factor` describe LA caja del producto, una sola. Si faltaran dos
        //    equivalencias (p. ej. CJA y PAQ), no hay forma de saber a cuál se refiere, y
        //    repartir el mismo número entre las dos seria inventar la mitad. Ahi se dejan
        //    las dos declaradas como desconocidas, que es lo que de verdad se sabe.
        const candidatas = sinFactor.filter((o) => !o.es_nativa);
        if (candidatas.length === 1) {
          candidatas[0].factor = caja;
          candidatas[0].factor_origen = 'erp';
        }
      }
    }

    /*
      ⛔⛔ `[ICR.Z1.3]` (encontrado por la simulación del 2-dic) **Una unidad que NO es la base con
      factor ≤ 1 no tiene equivalencia: es «sin equivalencia», nunca 1.** Un código de caja o una
      unidad de compra del catálogo con factor 1 (relleno, no medido) convertía «3 CJA» en 3 piezas
      sin que nadie lo viera. Sin factor, la captura se guarda tal cual con la conversión pendiente
      (`[ICR.M55]`) y la pantalla dice en el momento «No sé cuántas piezas trae: avisa al supervisor».
      La nativa sigue en 1: es la base por definición.
    */
    for (const o of opciones) {
      if (!o.es_nativa && o.factor != null && o.factor <= 1) {
        o.factor = null;
        o.factor_origen = null;
      }
    }
    return { nativa: opciones.find((o) => o.es_nativa) ?? null, opciones };
  }

  /**
   * ⭐⭐ `[ICR.Z1.23]` Las unidades de conteo según la ficha de Kepler (`kdii`) de la sucursal del
   * almacén (`commercial.warehouses.kepler_code`). `null` = no se puede decir desde la ficha (sin
   * almacén, sin vista, sin sucursal o sin ficha de ese SKU ahí): quien llama cae al camino anterior.
   * El factor de cada unidad no base: presentación verificada → escalera con testigo de costo → `null`.
   */
  private async unidadesDeLaFichaDeKepler(
    trx: TrxConRaw,
    productId: string | null | undefined,
    sku: string | null | undefined,
    warehouseId: string | null | undefined,
  ): Promise<{ nativa: UnidadDeConteo | null; opciones: UnidadDeConteo[] } | null> {
    if (!warehouseId || !UUID.test(warehouseId)) return null;
    const hay = (await trx.raw(`SELECT to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL AS hay`)) as { rows?: { hay?: boolean }[] } | undefined;
    if (hay?.rows?.[0]?.hay !== true) return null;
    const w = (await trx.raw(`SELECT btrim(kepler_code) AS suc FROM commercial.warehouses WHERE id = ?::uuid`, [warehouseId])) as { rows?: { suc?: string | null }[] } | undefined;
    const sucursal = w?.rows?.[0]?.suc ?? null;
    if (!sucursal) return null;
    let clave = String(sku ?? '').trim() || null;
    if (productId && UUID.test(productId)) {
      const p = (await trx.raw(`SELECT btrim(sku) AS sku FROM public.products WHERE id = ?::uuid`, [productId])) as { rows?: { sku?: string | null }[] } | undefined;
      clave = p?.rows?.[0]?.sku || clave;
    }
    if (!clave) return null;
    const e = (await trx.raw(
      `SELECT sucursal, u1_label, u2_label, u3_label, f2_cap, f3_cap, f2_costo, f3_costo
         FROM analytics.v_kepler_unit_ladder WHERE sku = ?`,
      [clave],
    )) as { rows?: Parameters<typeof fichaDeLaSucursal>[0][number][] } | undefined;
    const escalera = e?.rows ?? [];
    if (!fichaDeLaSucursal(escalera, sucursal)) return null;
    let presentaciones: { unit: string; factor: number; origin: UnidadDeConteo['factor_origen']; status: 'vigente' | 'conflicto' }[] = [];
    const tp = productId && UUID.test(productId)
      ? ((await trx.raw(`SELECT to_regclass('commercial.product_presentations') IS NOT NULL AS hay`)) as { rows?: { hay?: boolean }[] } | undefined)
      : undefined;
    if (productId && tp?.rows?.[0]?.hay === true) {
      const pr = (await trx.raw(
        `SELECT unit, factor::float8 AS factor, origin, status FROM commercial.product_presentations
          WHERE tenant_id = public.current_tenant_id() AND deleted_at IS NULL
            AND status IN ('vigente','conflicto') AND product_id = ?::uuid`,
        [productId],
      )) as { rows?: typeof presentaciones } | undefined;
      presentaciones = pr?.rows ?? [];
    }
    const { units_available } = unidadesDelProducto([], null, presentaciones as Parameters<typeof unidadesDelProducto>[2], escalera, sucursal);
    const opciones: UnidadDeConteo[] = units_available.map((u) => ({ unit: u.unit, factor: u.factor, factor_origen: u.factor_origen, es_nativa: u.es_nativa }));
    return { nativa: opciones.find((o) => o.es_nativa) ?? null, opciones };
  }

  /**
   * `[IC.UB1]` **Los códigos** de las ubicaciones de UN producto en UN almacén, del catálogo de
   * `/almacen/ubicaciones`, en el orden en que se caminan. Devuelve `null` cuando no está
   * asignado — que hoy es casi siempre, y es justo lo que hay que poder ver.
   *
   * ⚠️ No confundir con `ubicacionDe` de `warehouse-locations/ubicacion-del-producto.ts`, que
   * elige **UNA** por prioridad de `papel` para mandar a alguien ahí. Acá se devuelven todas,
   * porque quien cuenta tiene que recorrerlas todas; de ahí el nombre distinto.
   */
  private async codigosDeUbicacion(
    trx: TrxConRaw,
    warehouseId: string | null | undefined,
    productId: string | null | undefined,
  ): Promise<string | null> {
    if (!warehouseId || !productId) return null;
    const { rows } = await trx.raw(
      `${UBICACION_DEL_PRODUCTO} AND v.product_id = ?::uuid`,
      [warehouseId, productId],
    );
    return rows?.[0]?.codigos ?? null;
  }

  /**
   * Lista de items con teórico + varianza (NO la usa el contador). (SUPERVISAR/VER)
   *
   * ⛔ `[IC.F5]` **La otra mitad del tope: poder ALCANZAR lo que no cabe.**
   *
   * El `LIMIT 2000` se queda —bajar 3,364 filas con su costo en cada carga no es gratis— y
   * la pantalla ya lo declara. Lo que faltaba era la salida: con `search` el supervisor
   * llega a CUALQUIER artículo del folio por nombre, SKU, código de barras o ubicación,
   * aunque el orden alfabético lo haya dejado del otro lado del corte.
   *
   * Se usa `applySmartSearch` (ADR-056, fase BU: un solo buscador para toda la suite) en vez
   * de un `ILIKE` propio: multi-token en cualquier orden, sin acentos y con tolerancia a
   * typos. El filtro se aplica ANTES del `limit`, que es lo único que lo vuelve una salida
   * real y no un filtro sobre las 2,000 que ya habían pasado.
   */
  async listItems(countId: string, status?: string, search?: string): Promise<InventoryCountItemRow[]> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      let q = trx('commercial.inventory_count_items as i')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        .leftJoin('public.brands as b', 'b.id', 'p.brand_id')
        .leftJoin('inventory.products as ip', 'ip.sku', 'i.product_sku')
        // `[IC.UB1]` La ubicación REAL, del catálogo de `/almacen/ubicaciones`.
        .joinRaw(
          `LEFT JOIN LATERAL (${UBICACION_DEL_PRODUCTO} AND v.product_id = i.product_id) ub ON TRUE`,
          [count.warehouse_id],
        )
        // ⭐ `[ICR.T0]` La bandera de equivalencia, con la MISMA definición que el cierre
        // (`SIN_EQUIVALENCIA`, alias `i`). En LATERAL para que su subconsulta corra una vez por
        // renglón y la usen la columna, el filtro y el orden.
        .joinRaw(`CROSS JOIN LATERAL (SELECT ${SIN_EQUIVALENCIA} AS sin_equivalencia) eq`)
        .where('i.count_id', countId);
      // `status=sin_equivalencia` no es un estado del renglón: es el filtro propio de los que
      // bloquean el cierre por la unidad (los mismos que cuenta el bloqueo `sin_equivalencia`).
      if (status === 'sin_equivalencia') q = q.whereRaw(sinEquivalenciaPendiente('eq.sin_equivalencia'));
      else if (status) q = q.where('i.status', status);
      // Columnas simples a propósito: applySmartSearch valida cada una como identificador,
      // así que un COALESCE(...) se descartaría en silencio. Se listan los dos lados del
      // catálogo (public.products y inventory.products) porque la lista ya los mezcla.
      applySmartSearch(q, search, {
        columns: ['p.sku', 'i.product_sku', 'p.nombre', 'ip.nombre', 'p.barcode', 'ub.codigos'],
      });
      return q
        .select(
          'i.id',
          'i.product_id',
          trx.raw('COALESCE(p.sku, i.product_sku) AS sku'),
          trx.raw('COALESCE(p.nombre, ip.nombre) AS product_name'),
          trx.raw('COALESCE(b.nombre, ip.categoria) AS brand_name'),
          trx.raw('ub.codigos AS location'),
          // `[ICR.0.3][ICR.0.4]` El tramo del recorrido donde el producto se encuentra PRIMERO, y
          // cuántos ocupa. `NULL` = sin ubicación asignada, que es trabajo real: la pantalla lo
          // nombra «sin ubicar» en vez de dejar un hueco (regla 11).
          trx.raw('ub.tramo AS tramo'),
          trx.raw('COALESCE(ub.tramos, 0)::int AS tramos'),
          'i.expected_qty',
          'i.count_1',
          'i.count_2',
          'i.count_3',
          'i.final_qty',
          'i.variance',
          'i.status',
          'i.notes',
          'i.reason_code',
          'p.cost_base',
          // `[IC.F24]` El testigo de en qué unidad se contó, para que el supervisor no
          // resuelva una diferencia sin saber que alguien contó en cajas.
          'i.count_1_unit',
          'i.count_2_unit',
          'i.count_3_unit',
          // `[ICR.T0]` Contado en una unidad sin equivalencia (su número está crudo) y, de ésos,
          // los que todavía bloquean el cierre (nadie fijó a mano su cantidad final).
          'eq.sin_equivalencia',
          trx.raw(`${sinEquivalenciaPendiente('eq.sin_equivalencia')} AS sin_equivalencia_pendiente`),
        )
        // ⭐ `[ICR.T0]` Los que bloquean por la unidad van ARRIBA: en un folio de 3,600 renglones
        // y un tope de 2,000, el orden alfabético los podía dejar del otro lado del corte.
        .orderByRaw(`${sinEquivalenciaPendiente('eq.sin_equivalencia')} DESC`)
        .orderByRaw(`CASE i.status WHEN 'discrepancy' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END`)
        .orderByRaw('COALESCE(p.nombre, ip.nombre) ASC')
        .limit(2000);
      if (status !== 'sin_equivalencia') return q;
      /*
        ⭐ `[ICR.UI.10]` La cantidad que fija el supervisor va en la UNIDAD BASE de Kepler (la del
        libro), no en «piezas». Edgar, prueba de campo 2-dic: la ventana pedía «total en piezas» para
        un producto contado en KILOS. Cada renglón dice su unidad base, para que la pantalla pregunte
        «¿cuántas bolsas / kilos / piezas hay en total?». Son pocos renglones (los que bloquean).
      */
      const filas = (await q) as unknown as InventoryCountItemRow[];
      const out: InventoryCountItemRow[] = [];
      for (const r of filas) {
        const { nativa } = await this.unidadesDeConteo(trx, r.product_id, r.sku, count.warehouse_id).catch(() => ({ nativa: null }));
        out.push({ ...r, unidad_base: nativa?.unit ?? null });
      }
      return out;
    });
  }

  /**
   * `[IC.13]` Lista de folios **con avance y última actividad real**.
   *
   * Antes devolvía sólo la cabecera, y por eso la pantalla no podía responder la única
   * pregunta que importa en un tablero de folios: *¿esto avanza?*. Lo medido en prod el
   * 2026-10-06: `INV-2026-00009` congeló Padre Hidalgo **100 días** con **3 escaneos sobre
   * 2,094 artículos**, y la lista no lo decía — el badge "Estancado" se calculaba contra
   * `started_at`, o sea contra *cuándo se abrió*, no contra *cuándo se contó por última vez*.
   *
   * Se devuelven **dos ausencias distintas a propósito** (ADR-056): `items_counted = 0` es
   * "nadie contó nunca" y lo arregla quien asigna personal; `last_count_at` viejo con
   * `items_counted > 0` es "se frenó" y lo arregla quien supervisa. Colapsarlas en un solo
   * badge es justo lo que escondía el caso de arriba. `last_count_at` llega **NULL** cuando
   * no hay un solo escaneo — nunca se rellena con `started_at`, que daría un "última
   * actividad" inventado para un folio en el que no pasó nada.
   *
   * ⚠️ El `LIMIT` va DENTRO del CTE a propósito: con el LATERAL sobre la tabla completa el
   * plan agregaba los ítems de **todos** los folios y recién después recortaba a 200. Con 6
   * folios no se nota; con 200 × ~3k ítems son 600k filas por cada carga de la pantalla.
   * Medido contra prod: 58 ms en frío, 5-8 ms en caliente (gate 500 ms).
   */
  async listCounts(warehouseId?: string) {
    // El filtro ahora viaja como bind `::uuid`: un valor basura reventaría en Postgres
    // con un 500 en vez del 400 que corresponde.
    if (warehouseId && !UUID.test(warehouseId))
      throw new BadRequestException('warehouse_id inválido');
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `WITH f AS (
           SELECT c.id, c.folio, c.warehouse_id, c.type, c.status, c.freeze_movements,
                  c.blind_double_count, c.current_pass,
                  c.started_at, c.closed_at, c.created_at, c.updated_at,
                  -- [ICR.Z.PRUEBA] por to_jsonb: la lista no depende de la migración 20261202105205.
                  COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba,
                  -- ⭐ [ICR.13+13.O6.C3] El método, para que la lista lleve un 13+13 a su pantalla. Por to_jsonb, igual
                  -- que es_prueba: la lista no depende de la migración 20261204163437.
                  COALESCE(to_jsonb(c)->>'method', 'dos_vueltas') AS method
             FROM commercial.inventory_counts c
            WHERE (?::uuid IS NULL OR c.warehouse_id = ?::uuid)
            ORDER BY c.created_at DESC
            LIMIT 200
         )
         SELECT f.id, f.folio, f.warehouse_id,
                w.code AS warehouse_code, w.name AS warehouse_name,
                f.type, f.status, f.freeze_movements,
                f.blind_double_count, f.current_pass,
                f.started_at, f.closed_at, f.created_at, f.updated_at, f.es_prueba, f.method,
                COALESCE(prog.items_total, 0)     AS items_total,
                COALESCE(prog.items_counted, 0)   AS items_counted,
                COALESCE(prog.items_counted_2, 0) AS items_counted_2,
                prog.last_count_at,
                -- [ICR.8E.33] La lista de Prevención: dice si el cierre es parcial o el inventario ya se finalizó.
                seg.status AS seg_status, seg.close_reason AS seg_close_reason, (clock_timestamp() >= seg.due_at) AS seg_vencio
           FROM f
           LEFT JOIN commercial.inventory_count_followups seg ON seg.count_id = f.id
           LEFT JOIN commercial.warehouses w ON w.id = f.warehouse_id
           LEFT JOIN LATERAL (
             SELECT COUNT(*)::int AS items_total,
                    COUNT(*) FILTER (WHERE i.count_1 IS NOT NULL)::int AS items_counted,
                    COUNT(*) FILTER (WHERE i.count_2 IS NOT NULL)::int AS items_counted_2,
                    MAX(GREATEST(i.counted_at_1, i.counted_at_2, i.counted_at_3)) AS last_count_at
               FROM commercial.inventory_count_items i
              WHERE i.count_id = f.id
           ) prog ON true
          ORDER BY f.created_at DESC`,
        [warehouseId || null, warehouseId || null],
      );
      return rows.map(({ seg_status, seg_close_reason, seg_vencio, ...r }: Record<string, unknown>) => ({
        ...r,
        etapa_cierre: r['status'] === 'reconciled' && seg_status
          ? etapaDe({ status: String(seg_status), close_reason: seg_close_reason == null ? null : String(seg_close_reason), vencio: seg_vencio === true })
          : null,
      }));
    });
  }

  // ───── Asignaciones de personas al folio (Fase I.4) ─────

  /** PA.4 — avance del conteo POR PASILLO (cobertura/discrepancias). (SUPERVISAR) */
  async aisleProgress(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const byAisle = await trx.raw(
        // `[ICR.M25]` La TERCERA referencia al catálogo muerto, y la última. Ésta no rompía
        // nada porque el endpoint no tiene un solo consumidor —lo reemplazó `rack/board`—,
        // pero dejarla es exactamente cómo nació el 404 de `submitCount`: tres lugares
        // mirando la misma tabla y sólo dos migrados.
        // ⚠️ `grid_row`/`grid_col` no existen en el catálogo vivo; el orden ahora es el
        // RECORRIDO real (`walk_sequence`), que es lo que aquellas dos nunca llegaron a ser
        // (las 4 filas de junio las tenían las dos en 0).
        `SELECT a.id AS aisle_id, a.code, a.name, a.walk_sequence,
                COUNT(i.id)::int AS total,
                COUNT(i.id) FILTER (WHERE i.count_1 IS NOT NULL)::int AS counted,
                COUNT(i.id) FILTER (WHERE i.count_1 IS NULL)::int AS uncounted,
                COUNT(i.id) FILTER (WHERE i.status = 'discrepancy')::int AS discrepancies,
                COUNT(i.id) FILTER (WHERE i.status = 'resolved')::int AS resolved
           FROM commercial.v_warehouse_racks a
           LEFT JOIN commercial.inventory_count_items i ON i.aisle_id = a.id AND i.count_id = ?
          WHERE a.warehouse_id = ? AND a.active = true
          GROUP BY a.id, a.code, a.name, a.walk_sequence
          ORDER BY a.walk_sequence NULLS LAST, a.code`,
        [countId, count.warehouse_id],
      );
      const un = await trx.raw(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE count_1 IS NOT NULL)::int AS counted,
                COUNT(*) FILTER (WHERE count_1 IS NULL)::int AS uncounted,
                COUNT(*) FILTER (WHERE status = 'discrepancy')::int AS discrepancies
           FROM commercial.inventory_count_items
          WHERE count_id = ? AND aisle_id IS NULL`,
        [countId],
      );
      return { status: count.status, aisles: byAisle.rows, unassigned: un.rows[0] };
    });
  }

  /** Usuarios asignables como contador (CONTAR) o supervisor (SUPERVISAR). */
  /**
   * `[IC.27]` **Quién puede entrar al equipo de un conteo.**
   *
   * ── Contadores: la lista es UNIVERSAL (Edgar, 2026-11-24) ────────────────────────────────
   *
   * El equipo de un inventario físico no sale de un puesto: se trae gente de otras sucursales
   * y de oficinas, **promotoras incluidas**. Así que el catálogo de `counter` son **todos los
   * activos internos**, se elijan uno a uno. La llave para contar la da la asignación
   * (`ContarOAsignadoGuard`), no el rol — por eso acá ya no se filtra por la clave.
   *
   * *Cifra que lo motivó (prod, 2026-11-24): de 263 personas activas, **96 son promotoras** y
   * ninguna tiene `COMMERCIAL_INVENTORY_CONTAR`; el catálogo viejo ofrecía 24 nombres.*
   *
   * ── Supervisores: siguen filtrados, y a propósito ───────────────────────────────────────
   *
   * El supervisor responsable **abre el detalle del folio**, que exige `SUPERVISAR` y muestra
   * el teórico. Ofrecer ahí a alguien sin la clave sería prometer una responsabilidad que la
   * pantalla no lo deja ejercer.
   *
   * ⛔ El filtro se hace por la UNIÓN de roles (perfil base + complementos de
   * `identity.user_roles`), que es lo que de verdad enforcea `RolesGuard`. Antes sólo miraba
   * `u.role_name`: medido en prod, eso dejaba fuera a **7 de 31** personas que sí podían contar
   * —entre ellas el único surtidor que usa el módulo— y a quien supervisa por complemento.
   *
   * Devuelve además lo que la pantalla necesita para elegir con criterio: `warehouse_code`
   * (para subir a los del almacén que se cuenta), `puede_contar` (informativo) y `folio_vivo`
   * (si la persona YA está comprometida en otro conteo abierto).
   */
  async assignableUsers(role: 'counter' | 'supervisor') {
    const perm = role === 'supervisor'
      ? 'COMMERCIAL_INVENTORY_SUPERVISAR'
      : 'COMMERCIAL_INVENTORY_CONTAR';
    // ⭐ `[ICR.13+13.SUP2]` (Edgar, 2026-12-08, en el simulacro de La Piedad Abastos): *«en los inventarios no importa el
    // rol anterior, sino el que se les asigne en ese momento»*. La lista de supervisores se vuelve UNIVERSAL, igual que la
    // de contadores: cualquier persona activa e interna se puede asignar como supervisor del folio. La llave para operar el
    // panel ciego ya era la asignación (`SupervisorOAsignadoGuard`), y `setAssignments` nunca pidió más que persona
    // activa; sólo esta lista lo escondía. *Cifra: Jesús Carrillo (finanzas_operativo) no salía en el desplegable aunque
    // el servidor lo aceptaba — 25 de ~263 internos eran elegibles.* `lider` y `puede_contar` se siguen devolviendo:
    // informan (quién es encargado, quién trae la clave), ya no filtran.
    const LIDER_DEL_FOLIO = 'encargado_tienda';
    return this.tk.run(async (trx) => {
      const { rows } = await trx.raw(
        `WITH clave AS (
           SELECT u.id,
                  -- ⭐ [ICR.Z1.29] El permiso de la PERSONA (identity.user_permissions) gana sobre el rol en
                  -- los dos sentidos, como en el JWT (permiso-efectivo.ts). Sin esto, quien recibió
                  -- SUPERVISAR o CONTAR por persona no salía en «Asignar» y el folio se veía «sin supervisor».
                  COALESCE((SELECT up.allow FROM identity.user_permissions up
                             WHERE up.tenant_id = u.tenant_id AND up.user_id = u.id AND up.permission_key = ?),
                  EXISTS (
                    SELECT 1 FROM identity.role_permissions rp
                     WHERE rp.tenant_id = u.tenant_id
                       AND (rp.permissions ->> ?) = 'true'
                       AND (rp.role_name = u.role_name
                            OR rp.role_name IN (SELECT ur.role_name
                                                  FROM identity.user_roles ur
                                                 WHERE ur.user_id = u.id))
                  )) AS tiene,
                  -- [ICR.13+13.SUP] Es encargado de tienda (perfil base o complemento): el capitán del folio. Sin signo de interrogación: knex lo toma por parámetro.
                  (u.role_name = ?
                    OR EXISTS (SELECT 1 FROM identity.user_roles ur
                                WHERE ur.user_id = u.id AND ur.role_name = ?)) AS lider
             FROM identity.users u
            WHERE u.activo = true
         )
         SELECT u.id, u.username, u.nombre, u.role_name, u.warehouse_code,
                k.tiene AS puede_contar,
                k.lider AS es_encargado,
                fv.folio AS folio_vivo
           FROM identity.users u
           JOIN clave k ON k.id = u.id
           LEFT JOIN LATERAL (
             SELECT c.folio
               FROM commercial.inventory_count_assignments a
               JOIN commercial.inventory_counts c ON c.id = a.count_id
              WHERE a.user_id = u.id
                AND a.assignment_role = 'counter'
                AND c.status IN ('counting', 'review')
              ORDER BY c.created_at DESC
              LIMIT 1
           ) fv ON true
          WHERE u.activo = true
            -- Personas, no cuentas de sistema: fuera clientes del portal, dispositivos y
            -- cuentas de servicio. Medido: 263 internos de 286 activos.
            AND COALESCE(u.kind, 'interno') = 'interno'
            AND u.deleted_at IS NULL
            -- [ICR.13+13.SUP2] Contador y supervisor: universales. El papel lo da la asignación, no el rol.
          ORDER BY u.nombre NULLS LAST, u.username`,
        [perm, perm, LIDER_DEL_FOLIO, LIDER_DEL_FOLIO],
      );
      return rows;
    });
  }

  /** `[ICR.Z1.29]` El capitán del folio: quién ve todas las zonas, reparte y firma el acta. (ASIGNAR) */
  async getCaptain(countId: string): Promise<CapitanDelFolio> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      await this.getCountOrThrow(trx, countId);
      const r = (await trx('commercial.inventory_counts as c')
        .leftJoin('identity.users as u', 'u.id', 'c.captain_user_id')
        .where('c.id', countId)
        .first('c.captain_user_id', 'u.username', 'u.nombre')) as CapitanDelFolio | undefined;
      return { captain_user_id: r?.captain_user_id ?? null, username: r?.username ?? null, nombre: r?.nombre ?? null };
    });
  }

  /**
   * `[ICR.Z1.29]` Cambia el capitán del folio (hasta el 2-dic sólo se podía con SQL directo). Sólo folio en
   * conteo o revisión, y una persona que exista y esté activa. Deja la línea en `notes`. (ASIGNAR)
   */
  async setCaptain(countId: string, userId: string): Promise<CapitanDelFolio> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    if (!UUID.test(String(userId ?? ''))) throw new BadRequestException('Elige a la persona (user_id).');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const persona = (await trx('identity.users')
        .where({ id: userId })
        .whereNull('deleted_at')
        .first('id', 'username', 'nombre', 'activo')) as { id: string; username: string; nombre: string | null; activo: boolean | null } | undefined;
      const motivo = motivoParaNoSerCapitan({ status: String(count.status) }, persona ?? null);
      if (motivo === 'folio_cerrado') throw new ConflictException(MENSAJE_SIN_CAPITAN[motivo]);
      if (motivo || !persona) throw new NotFoundException(MENSAJE_SIN_CAPITAN[motivo ?? 'persona_no_existe']);
      // ⛔ `[ICR.8E.7]` Quien cuenta no puede ser el capitán: no vería el panel ni podría firmar.
      const cuenta = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, user_id: userId })
        .whereIn('assignment_role', ['counter', 'recounter'])
        .first('user_id');
      if (cuenta)
        throw new ConflictException({
          statusCode: 409, error: 'Conflict', code: CAPITAN_NO_CUENTA,
          message: mensajeContadorACapitan(persona.nombre || persona.username),
        });
      const quien = this.tenantCtx.get()?.username || this.userId() || 'sin usuario';
      await trx('commercial.inventory_counts')
        .where({ id: countId })
        .update({
          captain_user_id: persona.id,
          notes: trx.raw(
            `concat_ws(chr(10), NULLIF(notes, ''), ?::text || to_char(now() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI'))`,
            [`[Capitán] ${persona.nombre || persona.username} pasa a capitán del folio · lo cambió ${quien} · `],
          ),
          updated_at: trx.fn.now(),
          updated_by: this.userId(),
        });
      return { captain_user_id: persona.id, username: persona.username, nombre: persona.nombre ?? null };
    });
  }

  async listAssignments(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      await this.getCountOrThrow(trx, countId);
      return trx('commercial.inventory_count_assignments as a')
        .leftJoin('identity.users as u', 'u.id', 'a.user_id')
        .where('a.count_id', countId)
        .select(
          'a.user_id', 'a.assignment_role', 'u.username', 'u.nombre',
          // `[ICR.PB.2]` Los tipos de ubicación reservados (null = sin reserva). Lectura tolerante: sin la migración
          // `20261207103703` la columna no existe y sale null.
          trx.raw(`to_jsonb(a)->'reserved_classes' AS reserved_classes`),
          // `[ICR.PB.8]` Sus pasillos (null = sin equipo). Misma lectura tolerante.
          trx.raw(`to_jsonb(a)->'assigned_aisles' AS assigned_aisles`),
        );
    });
  }

  /**
   * ⭐ `[ICR.PB.2]` **Reservar tipos de ubicación a un contador** (anexo de preconteo de bodega, §3b, pieza A).
   * La cola sólo le entrega a él (y a quien tenga la misma reserva) los anaqueles con un nivel de esos tipos.
   * `classes` vacío quita la reserva. Sólo a quien ya es contador del folio. (ASIGNAR)
   */
  async setReservation(
    countId: string,
    userId: string,
    classes: string[],
  ): Promise<{ ok: true; user_id: string; reserved_classes: string[] | null }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    if (!UUID.test(String(userId ?? ''))) throw new BadRequestException('user_id inválido');
    const validos = new Set(INVENTORY_CLASSES.map((c) => c.key as string));
    const pedidas = [...new Set((Array.isArray(classes) ? classes : []).map((c) => String(c)))];
    const raras = pedidas.filter((c) => !validos.has(c));
    if (raras.length) throw new BadRequestException(`Tipo de ubicación desconocido: ${raras.join(', ')}.`);
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      if (count.status === 'reconciled' || count.status === 'cancelled')
        throw new ConflictException('El folio ya está cerrado.');
      if (!(await reservaExiste(trx)))
        throw new ConflictException(
          'Todavía no se puede reservar: falta la migración 20261207103703 o el tipo de ubicación del croquis.',
        );
      const reserved = pedidas.length ? pedidas.sort() : null;
      const n = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, user_id: userId, assignment_role: 'counter' })
        .update({ reserved_classes: reserved });
      if (!n) throw new NotFoundException('Esa persona no está asignada a contar en este folio.');
      this.logger.log(`[ICR.PB.2] folio ${count.folio}: reserva de ${userId} = ${reserved ? reserved.join(', ') : 'ninguna'} (por ${this.userId()})`);
      return { ok: true as const, user_id: userId, reserved_classes: reserved };
    });
  }

  /** `[ICR.PB.8]` Los pasillos que reparte el folio, para armar equipos. `measured: false` = la base aún no los guarda. */
  async listAisles(countId: string): Promise<{ measured: boolean; aisles: PasilloDelFolio[] }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      if (!(await equiposExisten(trx))) return { measured: false, aisles: [] };
      return { measured: true, aisles: await pasillosDelFolio(trx, count) };
    });
  }

  /**
   * ⭐ `[ICR.PB.8]` **Equipos por pasillo**: los pasillos de cada contador, todos en una escritura. Quien no viene en la
   * lista queda sin pasillo. Es preferencia de la cola, no candado (`equipos-por-pasillo.ts`). (ASIGNAR)
   */
  async setCounterAisles(countId: string, teams: { user_id: string; aisles: string[] }[]): Promise<{ ok: true; teams: number }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    if (!Array.isArray(teams)) throw new BadRequestException('teams tiene que ser una lista.');
    const pedidos = new Map<string, string[]>();
    for (const e of teams) {
      if (!UUID.test(String(e?.user_id ?? '')) || !Array.isArray(e?.aisles)) throw new BadRequestException('Cada equipo lleva user_id y aisles.');
      if (pedidos.has(e.user_id)) throw new BadRequestException('Una persona viene dos veces en la lista.');
      pedidos.set(e.user_id, [...new Set(e.aisles.map((a) => String(a)))].sort());
    }
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      if (count.status === 'reconciled' || count.status === 'cancelled') throw new ConflictException('El folio ya está cerrado.');
      if (!(await equiposExisten(trx))) throw new ConflictException('Todavía no se pueden guardar equipos por pasillo: falta su migración.');
      const validos = new Set((await pasillosDelFolio(trx, count)).map((p) => p.key));
      const raros = [...new Set([...pedidos.values()].flat())].filter((p) => !validos.has(p));
      if (raros.length) throw new BadRequestException(`Este folio no tiene el pasillo ${raros.join(', ')}.`);
      const contadores: string[] = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, assignment_role: 'counter' })
        .pluck('user_id');
      if ([...pedidos.keys()].some((u) => !contadores.includes(u))) throw new NotFoundException('Una de esas personas no está asignada a contar en este folio.');
      let con = 0;
      for (const u of contadores) {
        const suyos = pedidos.get(u) ?? [];
        if (suyos.length) con++;
        await trx('commercial.inventory_count_assignments')
          .where({ count_id: countId, user_id: u, assignment_role: 'counter' })
          .update({ assigned_aisles: suyos.length ? suyos : null });
      }
      this.logger.log(`[ICR.PB.8] folio ${count.folio}: ${con} contador(es) con pasillo (por ${this.userId()})`);
      return { ok: true as const, teams: con };
    });
  }

  /** Reemplaza la lista de asignados de un rol en el folio. (ASIGNAR) */
  async setAssignments(
    countId: string,
    role: 'counter' | 'supervisor' | 'recounter',
    userIds: string[],
  ): Promise<{ ok: boolean; role: 'counter' | 'supervisor' | 'recounter'; count: number }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    if (role !== 'counter' && role !== 'supervisor' && role !== 'recounter')
      throw new BadRequestException('role inválido');
    const ids = (userIds || []).filter((id) => UUID.test(id));
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      if (count.status === 'reconciled' || count.status === 'cancelled')
        throw new ConflictException('El folio ya está cerrado.');
      const uid = this.userId();

      /**
       * `[IC.27]` **Asignar es dar la llave, así que se verifica a quién.**
       *
       * Desde que el catálogo es universal, la asignación ya no la respalda un permiso de rol:
       * `ContarOAsignadoGuard` deja contar a quien esté en esta lista. Un id de alguien
       * inactivo, borrado o de otro tenant entraría como fila válida y habilitaría una cuenta
       * que no debería entrar — por eso el universo se vuelve a comprobar acá, del lado que
       * escribe, y no se confía en lo que mandó la pantalla.
       */
      if (ids.length) {
        const vivos = await trx('identity.users')
          .whereIn('id', ids)
          .andWhere('activo', true)
          .andWhere(function () {
            this.whereNull('kind').orWhere('kind', 'interno');
          })
          .whereNull('deleted_at')
          .pluck('id');
        const fuera = ids.filter((id) => !vivos.includes(id));
        if (fuera.length)
          throw new BadRequestException(
            `${fuera.length} de los ${ids.length} seleccionados no es una cuenta de persona activa.`,
          );
      }

      // ⛔ `[ICR.8E.7]` Al capitán no se le agrega a contar: perdería el panel. Quien ya estaba en la lista no se bloquea
      //    (hay que poder guardar los demás cambios, y quitarlo).
      const capitanId = (count.captain_user_id as string | null | undefined) ?? null;
      if ((role === 'counter' || role === 'recounter') && capitanEntraAContar(capitanId, ids)) {
        const ya = await trx('commercial.inventory_count_assignments')
          .where({ count_id: countId, assignment_role: role, user_id: capitanId })
          .first('user_id');
        if (!ya) {
          const p = (await trx('identity.users').where({ id: capitanId }).first('nombre', 'username')) as { nombre: string | null; username: string } | undefined;
          throw new ConflictException({
            statusCode: 409, error: 'Conflict', code: CAPITAN_NO_CUENTA,
            message: mensajeCapitanACuenta(p?.nombre || p?.username || 'Esa persona'),
          });
        }
      }

      /*
        ⭐⭐ `[ICR.13+13.O6.C3]` (C3-1) **El 13+13 se arma con diferencias, no borrando y volviendo a insertar.**

        Hasta aquí no había forma de asignar a un recontador de fuera: este método sólo aceptaba contador y
        supervisor, y las pruebas de C1 y C2 metían al recontador directo en la base. Y el «borrar todo el rol e
        insertar la lista» que sirve para dos vueltas rompe un 13+13 de dos formas:
          - se lleva `work_finished_at` (el «terminó» del contador, que dispara su muestra);
          - el motor reconstruye el folio con el equipo de HOY: quitar a quien ya recontó o hizo un tercer conteo
            vuelve inválidos sus recuentos al repetirlos (`NO_ES_RECONTADOR`).
        Por eso en un 13+13 sólo se agrega lo nuevo y se quita lo que sale, y no se puede quitar a quien ya tiene un
        recuento tomado o hecho en el folio. Tampoco se puede ser contador y recontador a la vez (regla 5: el modelo
        lo dejaría sólo como recontador y su conteo se quedaría sin muestra).
      */
      const trece = String(count.method ?? '') === METODO_13_13;
      if (role === 'recounter' && !trece)
        throw new BadRequestException('Los recontadores de fuera son del inventario 13+13.');
      if (trece) {
        const actuales: string[] = await trx('commercial.inventory_count_assignments')
          .where({ count_id: countId, assignment_role: role })
          .pluck('user_id');
        const salen = actuales.filter((u) => !ids.includes(u));
        const entran = [...new Set(ids)].filter((u) => !actuales.includes(u));
        if (role === 'counter' || role === 'recounter') {
          const otro = role === 'counter' ? 'recounter' : 'counter';
          const choque: string[] = entran.length
            ? await trx('commercial.inventory_count_assignments')
                .where({ count_id: countId, assignment_role: otro })
                .whereIn('user_id', entran)
                .pluck('user_id')
            : [];
          if (choque.length)
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'CONTADOR_Y_RECONTADOR',
              message: `${choque.length} de los seleccionados ya está como ${otro === 'counter' ? 'contador' : 'recontador'} en este folio: nadie recuenta lo que contó.`,
            });
        }
        if (salen.length && role !== 'counter') {
          const conRecuentos: string[] = await trx('commercial.inventory_count_recounts')
            .where({ count_id: countId })
            .andWhere(function () {
              this.whereIn('taken_by', salen).orWhereIn('recounted_by', salen);
            })
            .distinct('taken_by', 'recounted_by')
            .then((fs: { taken_by: string | null; recounted_by: string | null }[]) =>
              [...new Set(fs.flatMap((f) => [f.taken_by, f.recounted_by]).filter((u): u is string => !!u && salen.includes(u)))],
            );
          if (conRecuentos.length)
            throw new ConflictException({
              statusCode: 409,
              error: 'Conflict',
              code: 'YA_TIENE_RECUENTOS',
              message: `${conRecuentos.length} de los que quitas ya tomó o hizo un recuento en este folio: no se puede quitar (sus recuentos dejarían de valer).`,
            });
        }
        if (salen.length)
          await trx('commercial.inventory_count_assignments')
            .where({ count_id: countId, assignment_role: role })
            .whereIn('user_id', salen)
            .del();
        if (entran.length)
          await trx('commercial.inventory_count_assignments').insert(
            entran.map((userId) => ({
              tenant_id: trx.raw('public.current_tenant_id()'),
              count_id: countId,
              user_id: userId,
              assignment_role: role,
              assigned_by: uid,
            })),
          );
        return { ok: true, role, count: actuales.length - salen.length + entran.length };
      }

      // ⭐ `[ICR.PB.2]` Reemplazar la lista no borra la reserva de quien sigue en ella.
      const reservasPrevias = new Map<string, string[]>();
      if (role === 'counter' && (await reservaExiste(trx))) {
        const filas = (await trx('commercial.inventory_count_assignments')
          .where({ count_id: countId, assignment_role: role })
          .whereNotNull('reserved_classes')
          .select('user_id', 'reserved_classes')) as { user_id: string; reserved_classes: string[] }[];
        for (const f of filas) reservasPrevias.set(f.user_id, f.reserved_classes);
      }
      // `[ICR.PB.8]` Ni sus pasillos.
      const pasillosPrevios = new Map<string, string[]>();
      if (role === 'counter' && (await equiposExisten(trx))) {
        const filas = (await trx('commercial.inventory_count_assignments')
          .where({ count_id: countId, assignment_role: role })
          .whereNotNull('assigned_aisles')
          .select('user_id', 'assigned_aisles')) as { user_id: string; assigned_aisles: string[] }[];
        for (const f of filas) pasillosPrevios.set(f.user_id, f.assigned_aisles);
      }
      await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, assignment_role: role })
        .del();
      if (ids.length) {
        await trx('commercial.inventory_count_assignments').insert(
          ids.map((userId) => ({
            tenant_id: trx.raw('public.current_tenant_id()'),
            count_id: countId,
            user_id: userId,
            assignment_role: role,
            assigned_by: uid,
            ...(reservasPrevias.has(userId) ? { reserved_classes: reservasPrevias.get(userId) } : {}),
            ...(pasillosPrevios.has(userId) ? { assigned_aisles: pasillosPrevios.get(userId) } : {}),
          })),
        );
      }
      return { ok: true, role, count: ids.length };
    });
  }

  /** Folios que puede contar el usuario actual: asignado como contador, o
   *  folios sin contadores asignados (modo abierto). (CONTAR) */
  async myCountingFolios() {
    return this.tk.run(async (trx) => {
      const uid = this.userId();
      return trx('commercial.inventory_counts as c')
        .leftJoin('commercial.warehouses as w', 'w.id', 'c.warehouse_id')
        // `[ICR.PB.4]` Un 13+13 en preconteo está 'open' y SE CUENTA (la bodega reservada): sin él aquí, «Contar»,
        // «Mi trabajo» y su guard no lo ven y nadie llega a precontar. Ningún otro folio nace 'open' (medido en prod
        // el 2026-12-07: cero folios en ese estado).
        .where(function () {
          this.whereIn('c.status', ['counting', 'review']).orWhere(function () {
            this.where('c.status', 'open').andWhere('c.method', 'trece_mas_trece');
          });
        })
        .andWhere(function () {
          this.whereExists(function () {
            this.select(trx.raw('1'))
              .from('commercial.inventory_count_assignments as a')
              .whereRaw('a.count_id = c.id AND a.assignment_role = ? AND a.user_id = ?', ['counter', uid]);
          }).orWhere(function () {
            // ⛔ `[ICR.13+13.E14]` El «modo abierto» (folio sin contadores = lo cuenta cualquiera con CONTAR) es del
            // inventario de dos vueltas. En un 13+13 el equipo ES la asignación: un folio que se quedó sin contadores se
            // le ofrecía a toda la empresa (medido el 2026-12-08: una persona ajena a la prueba lo veía en «Contar»).
            this.whereNotExists(function () {
              this.select(trx.raw('1'))
                .from('commercial.inventory_count_assignments as a2')
                .whereRaw(`a2.count_id = c.id AND a2.assignment_role = 'counter'`);
            }).andWhereRaw(`COALESCE(to_jsonb(c)->>'method', 'dos_vueltas') <> ?`, [METODO_13_13]);
          });
        })
        .select(
          'c.id', 'c.folio', 'c.warehouse_id', 'w.code as warehouse_code', 'w.name as warehouse_name', 'c.type', 'c.status',
          // `[ICR.13+13.O5]` (D3) El método del folio: con él, el teléfono no enseña «Corregir» en un 13+13. Lectura
          // tolerante: sin la columna (migración `20261204163437` sin aplicar) todo folio es de dos vueltas.
          trx.raw("COALESCE(to_jsonb(c)->>'method', 'dos_vueltas') AS method"),
          // `[ICR.FL.E1]` Con esto «Mi trabajo» no manda a contar a quien ya terminó. El folio sigue en la lista: su
          // pantalla y su guard la necesitan para llevarlo a «Recontar».
          trx.raw(
            `EXISTS (SELECT 1 FROM commercial.inventory_count_assignments f
                      WHERE f.count_id = c.id AND f.user_id = ? AND f.assignment_role = 'counter' AND f.work_finished_at IS NOT NULL) AS finished`,
            [uid],
          ),
          trx.raw("COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS is_practice"),
        )
        .orderBy('c.created_at', 'desc')
        .limit(100);
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Reconciliación: ajusta stock al físico + genera movimientos. (RECONCILIAR)
  // ─────────────────────────────────────────────────────────────────────────
  /**
   * ⚠️ [IC.1] DÓNDE CAE EL AJUSTE, Y POR QUÉ NO ES DONDE SE CONTÓ.
   *
   * Desde IC.1 el teórico sale del ERP (`v_erp_stock_on_hand`, derivado del ODS), pero el
   * ajuste se escribe en `commercial.stock` — NO en Kepler. No es un descuido: **no escribimos
   * al system of record** (ADR-040). El ERP se entera por el archivo que emite
   * `keplerAdjustmentExport` y que alguien captura allá.
   *
   * Consecuencia que hay que tener presente: hasta que ese archivo se capture, el ERP sigue
   * con su saldo viejo y el siguiente folio va a volver a encontrar la misma diferencia. El
   * ajuste local no la cierra del lado del ERP.
   */
  /**
   * `[CNT.1]` **LO QUE FALTA PARA PODER CERRAR EL FOLIO — una sola definición.**
   *
   * ⛔ Por qué existe, medido en prod el 2026-09-30: hay **6 folios y los 6 están
   * `cancelled`**. Se abrieron entre el 15 y el 19-jun-2026 con **18,845 renglones** y se
   * contaron **9 (0.05%)**. La razón es el *coverage guard* de `reconcile()`, que es correcto y
   * de diseño —*un no-contado NO se trata como cero*— pero **sólo se entera de que no puede
   * cerrar quien aprieta el botón al final**, y para entonces ya contó 3,664 SKUs o abandonó.
   *
   * Un folio completo de 3,664 SKUs exige contar los 3,664 para cerrarse. Operativamente eso no
   * pasa en una tienda: por eso existe el folio cíclico de 50. Lo que faltaba no era el
   * mecanismo, era **decirlo ANTES**.
   *
   * ⭐ Y va acá, compartido, por una razón concreta: la primera versión de esta revisión duplicó
   * un criterio que ya existía (ABC.6, `clase_motivo`) y publicó una segunda verdad. Acá el
   * mismo array lo consume `reconcile()` para rechazar y `getProgress()` para avisar: si un día
   * divergen, es porque alguien tocó UNA línea, no dos.
   */
/**
   * `[ICR.R3c]` (D25) ¿El estado del folio permite conciliarlo? Lo dice el mapa
   * (`analytics.state_machine_transitions`), no una lista de estados escrita aquí.
   */
  private estadoConcilia(trx: Knex.Transaction, count: { status: string; tenant_id: string }): Promise<boolean> {
    return transicionPermitida(trx, { machine: 'inventory_count', tenantId: count.tenant_id, from: count.status, to: 'reconciled' });
  }

  /** `[ICR.R3c]` El porqué, en palabras y con la salida. Pura. */
  static porQueElEstadoNoConcilia(status: string): string {
    if (status === 'counting')
      return 'El folio todavía se está contando: ciérralo con «Cerrar conteo y revisar» y después reconcílialo.';
    if (status === 'open')
      return 'El folio está en preconteo: el conteo todavía no empieza.';
    return 'El folio no está en revisión: sólo un folio revisado se reconcilia.';
  }

  private bloqueosParaReconciliar(
    count: Record<string, unknown>,
    itemsDelFolio: readonly Record<string, unknown>[],
    /**
     * ⭐ `[ICR.Z1.1]` Sólo para el inventario total: si el acta de cobertura está firmada
     * (`actaDeCoberturaFirmada(trx, id).firmada`). ⛔ Quien NO lo pasa (o pasa `false`) obtiene el
     * bloqueo `sin_acta_de_cobertura`: sin acta, nada pasa a cero. Los demás folios lo ignoran.
     */
    ctx: {
      acta?: boolean;
      /**
       * ⛔ `[ICR.R3c]` (D25) Si el mapa deja pasar el folio de su estado a `reconciled`
       * (`estadoConcilia()`). `false` = bloqueo `estado`, el PRIMERO: no se concilia un folio que
       * todavía se cuenta. Quien no lo pasa no recibe el bloqueo, pero `cambiarEstado()` y la base
       * lo frenan igual al escribir.
       */
      estadoConcilia?: boolean;
    } = {},
  ): { code: string; items: number; mensaje: string }[] {
    const b: { code: string; items: number; mensaje: string }[] = [];
    if (ctx.estadoConcilia === false) b.push({
      code: 'estado', items: 0,
      mensaje: InventoryCountService.porQueElEstadoNoConcilia(String(count.status ?? '')),
    });
    const total = esCuadreACero(count);
    // ⛔⛔ `[ICR.Z1.1]` Inventario total: sin el acta de cobertura firmada no se cierra, y con ella
    // lo NO contado no bloquea — pasa a 0 con su causa al reconciliar (`cerrarNoContadosTrasActa`).
    if (total && ctx.acta !== true) b.push({
      code: 'sin_acta_de_cobertura', items: 0,
      mensaje: 'Falta el acta de cobertura firmada. Sin ella, lo no contado no pasa a cero y el '
        + 'inventario total no se cierra.',
    });
    const items = total && ctx.acta === true
      ? itemsDelFolio.filter((it) => it.count_1 != null)
      : itemsDelFolio;

    // ⛔⛔ `[ICR.Z1.8]` Inventario total: TODA diferencia (contra la foto del corte) lleva causa del
    // catálogo cerrado. Lo que pasará a cero ya trae la suya (la pone el sistema).
    if (total) {
      const sinCausa = items.filter((it) => it.final_qty != null
        && ajusteContraLaFoto(Number(it.entra_al_cuadre ?? it.final_qty), Number(it.expected_qty)) !== 0
        && !causaValida(typeof it.reason_code === 'string' ? it.reason_code : null, true));
      if (sinCausa.length) b.push({
        code: 'sin_causa', items: sinCausa.length,
        mensaje: `${sinCausa.length} diferencia(s) sin causa. En un inventario total cada `
          + 'diferencia lleva su causa del catálogo: clasifícala al resolverla.',
      });
    }

    const uncounted = items.filter((it) => it.count_1 == null);
    if (uncounted.length) b.push({
      code: 'sin_contar', items: uncounted.length,
      mensaje: `${uncounted.length} SKU(s) sin ningún conteo. Cuéntalos o cancela el folio `
        + '(un no-contado NO se trata como cero).',
    });

    const disc = items.filter((it) => it.status === 'discrepancy');
    if (disc.length) b.push({
      code: 'discrepancias', items: disc.length,
      mensaje: `${disc.length} discrepancia(s) sin resolver.`,
    });

    /*
      ⛔⛔ `[ICR.M55]` **Contado en una unidad cuya equivalencia no se conoce.**

      Alguien declaró «10 CJA» y el catálogo no sabe cuántas piezas trae esa caja. La captura
      es buena —la persona contó bien— pero el número **todavía no es comparable** contra el
      teórico, que está en otra unidad. Antes esto no existía como estado: se multiplicaba por
      1 y el folio cerraba afirmando que 10 cajas son 10 piezas.

      *Medido en el folio vivo del 2026-12-01: de los 42 códigos de CAJA sólo 3 traen factor,
      y 62 de 250 productos tienen alguna unidad sin él.*

      ⛔ `[ICR.T1.D2][ICR.T1.D4]` La bandera la calcula `SIN_EQUIVALENCIA` (renglón + bitácora),
      no este filtro: `items` tiene que venir de `renglonesConEquivalencia()`. Antes se armaba acá
      con `count_N_unit`/`count_N_factor`, y el avance —que no traía esas columnas— no lo veía
      nunca. Y el mensaje ofrecía «declara la equivalencia del producto», que NO destrababa nada
      (el bloqueo mira lo capturado, no el catálogo). Las salidas reales son DOS, y son las que
      dice el mensaje: recapturar con la equivalencia (la captura nueva de la misma persona en el
      mismo rack reemplaza la anterior), o fijar a mano la cantidad final con su motivo — el valor
      final es la decisión, así que el renglón resuelto a mano ya no bloquea.
    */
    // `[ICR.T0]` La bandera ya viene calculada en SQL (`sinEquivalenciaPendiente`): la misma que
    // ordena la lista del supervisor y la que la compuerta no compara. Antes esta regla vivía sólo
    // acá, en JavaScript.
    const sinConvertir = items.filter((it) => it.sin_equivalencia_pendiente === true);
    if (sinConvertir.length) b.push({
      code: 'sin_equivalencia', items: sinConvertir.length,
      mensaje: `${sinConvertir.length} artículo(s) contados en caja o paquete sin saber cuántas `
        + 'piezas trae. Que quien lo contó lo vuelva a capturar en piezas o declarando cuántas '
        + 'piezas trae la caja (su captura nueva reemplaza la anterior), o fija la cantidad final '
        + 'a mano con su motivo.',
    });

    // ⛔ `[ICR.M32]` **El mensaje recomendaba apretar una puerta de un solo sentido.**
    //
    // Decía «Corre "calcular discrepancias" o resolvelos», y con el folio todavía contando ese
    // consejo (a) no puede funcionar —no hay dos conteos que comparar— y (b) si se sigue, deja
    // el folio en `review` sin posibilidad de volver a `counting`: **sin segunda vuelta**.
    // Ahora el consejo se da sólo cuando de verdad corresponde, y mientras se cuenta dice lo
    // que falta: contar. (`resolvelos` → `resuélvelos`: es texto de pantalla, no voseo.)
    const unresolved = items.filter((it) => it.final_qty == null);
    if (unresolved.length) {
      const sinContar = items.filter((it) => it.count_1 == null).length;
      b.push({
        code: 'sin_valor_final',
        items: unresolved.length,
        mensaje: sinContar
          ? `${unresolved.length} artículo(s) sin valor final: todavía faltan ${sinContar} por contar.`
          : `${unresolved.length} artículo(s) sin valor final. Compara los conteos o resuélvelos uno por uno.`,
      });
    }

    // Opt-in: sólo si el folio define umbral de recuento. Una merma grande no se postea al
    // ledger sin clasificar — alimenta el shrinkage por causa del IRA.
    const umbral = Number(count.recount_threshold_pct) || 0;
    if (umbral > 0) {
      const sinMotivo = items.filter((it) => {
        if (it.final_qty == null) return false;
        const baseline = this.varianceBaseline(count, it);
        const v = Number(it.final_qty) - baseline;
        return Math.abs(v) > Math.abs(baseline) * umbral / 100 && !it.reason_code;
      });
      if (sinMotivo.length) b.push({
        code: 'varianza_sin_motivo', items: sinMotivo.length,
        mensaje: `${sinMotivo.length} ítem(s) con varianza material sin motivo. `
          + 'Clasifica la causa (reason_code) al resolverlos.',
      });
    }
    return b;
  }

  // ═════════════════════════════════════════════════════════════════════════════════════════════
  // `[ICR.Z1.1]` `[ICR.Z1.8]` `[ICR.Z1.9]` `[ICR.Z1.10]` EL CIERRE DEL INVENTARIO TOTAL
  // ═════════════════════════════════════════════════════════════════════════════════════════════

  /**
   * ⭐ **¿El acta de cobertura de este folio está firmada?** (contrato con la compuerta, agente C).
   *
   * UNA definición: la de C (`compuerta/acta.ts`, tabla `commercial.inventory_count_coverage_acts`
   * de la migración `20261202000427`): firmada = hay acta de la vuelta ACTUAL del folio (la misma
   * que `advancePass` exige para pasar a revisión). Esto sólo agrega quién y cuándo, para el cierre.
   * ⛔ Fail-closed: tabla ausente ⇒ `firmada:false, medida:false` y el folio total no se reconcilia.
   * Pública para que las pruebas la usen (y la stubeen) tal cual.
   */
  async actaDeCoberturaFirmada(trx: Knex.Transaction, countId: string): Promise<LecturaDelActa> {
    const f = await trx('commercial.inventory_counts').where({ id: countId })
      .first<{ current_pass: number | string | null } | undefined>('current_pass');
    const vuelta = Number(f?.current_pass) || 1;
    const firmada = await actaDeCoberturaFirmada(trx, countId, vuelta);
    if (firmada === null)
      return { firmada: false, medida: false, motivo: 'Falta la migración del acta de cobertura (20261202000427).' };
    if (!firmada)
      return { firmada: false, medida: true, motivo: `El acta de cobertura de la vuelta ${vuelta} no está firmada.` };
    const fila = await trx(TABLA_ACTA_DE_COBERTURA).where({ count_id: countId, pass: vuelta })
      .orderBy('signed_at', 'desc').first<{ signed_by: string; signed_at: Date | string }>('signed_by', 'signed_at');
    return { firmada: true, firmada_por: String(fila.signed_by), firmada_en: new Date(fila.signed_at).toISOString() };
  }

  /**
   * (integración) Los productos del catálogo que en Kepler son de la línea de **códigos de promoción**
   * (`LINEA_PROMOCIONES_MKT`) en la sucursal del almacén. Sin la vista o sin clave de Kepler: ninguno
   * (se avisa en el log; no se inventa).
   */
  /** `[ICR.PB.4b]` Folios en preconteo cuyo universo ya se sembró en este proceso (la siembra es idempotente). */
  private readonly preconteoSembrado = new Set<string>();

  /**
   * ⛔ `[ICR.PB.4b]` (2026-12-08, preconteo real de La Piedad Abastos) **Un folio en preconteo nacía SIN renglones**: la
   * foto se toma al cortar, y con ella los productos. Así el buscador del contador («El mapa no tiene productos en BA…»),
   * el catálogo sin red y la captura por SKU no tenían contra qué buscar. Se siembra el mismo universo que sembrará el
   * corte (libro ∪ productos del mapa, sin promociones) con teórico 0 —no hay foto: no se inventa uno— y sin pisar nada.
   * El motor no escribe en preconteo y al cortar `sembrarFotoDelLibro(alCortar)` pone el teórico de la foto a todos.
   */
  private async asegurarUniversoDelPreconteo(trx: Knex.Transaction, count: { id: string; warehouse_id: string; status?: string | null; method?: string | null; cut_at?: unknown }): Promise<void> {
    if (!enPreconteo(count) || this.preconteoSembrado.has(count.id)) return;
    const wh = await trx('commercial.warehouses').where({ id: count.warehouse_id }).first();
    if (!wh) return;
    const promociones = await this.productosDePromocion(trx, wh);
    const n = await sembrarFotoDelLibro(trx, { countId: count.id, warehouseId: count.warehouse_id, promociones, subsetIds: null, alCortar: false, sinTeorico: true });
    this.preconteoSembrado.add(count.id);
    this.logger.log(`[ICR.PB.4b] folio ${count.id}: universo del preconteo sembrado sin teórico (${n} renglones nuevos).`);
  }

  private async productosDePromocion(trx: Knex.Transaction, wh: { kepler_code?: string | null }): Promise<string[]> {
    if (!wh.kepler_code) return [];
    const { rows: hay } = await trx.raw(`SELECT to_regclass('analytics.v_erp_product_lines') IS NOT NULL AS ok`);
    if (!hay[0]?.ok) {
      this.logger.warn('[ICR] NO MEDIDO: falta analytics.v_erp_product_lines; el folio total no puede apartar los códigos de promoción.');
      return [];
    }
    const { rows } = await trx.raw(
      `SELECT DISTINCT p.id::text AS id
         FROM analytics.v_erp_product_lines pl
         JOIN catalog.products p ON p.tenant_id = pl.tenant_id AND p.sku::text = pl.sku
        WHERE pl.tenant_id = public.current_tenant_id() AND pl.suc_code = btrim(?) AND pl.linea_code = ?`,
      [wh.kepler_code, LINEA_PROMOCIONES_MKT],
    );
    return (rows as { id: string }[]).map((r) => r.id);
  }

  /**
   * `[ICR.Z1.8]` El catálogo cerrado de causas: la tabla, o su espejo (`CAUSAS_DE_DIFERENCIA`)
   * mientras la migración `20261202000700` no esté aplicada. Sólo las activas.
   */
  private async catalogoDeCausas(trx: Knex.Transaction): Promise<readonly CausaDeDiferencia[]> {
    const { rows } = await trx.raw(`SELECT to_regclass('commercial.inventory_variance_causes')::text AS t`);
    if (!rows[0]?.t) return CAUSAS_DE_DIFERENCIA;
    const filas = await trx('commercial.inventory_variance_causes')
      .where({ active: true })
      .orderBy([{ column: 'investigation_order' }, { column: 'code' }])
      .select<CausaDeDiferencia[]>('code', 'label', 'investigation_order', 'root_cause_code', 'allowed_in_full', 'assigned_by_system', 'accion');
    // Una tabla vacía (tenant sin sembrar) no es «ninguna causa vale»: es la migración a medias.
    return filas.length ? filas : CAUSAS_DE_DIFERENCIA;
  }

  /**
   * ⛔⛔ `[ICR.Z1.1]` **Lo no contado pasa a 0** —sólo en el inventario total, y sólo lo llama quien
   * ya verificó el acta firmada—. `final = 0`, ajuste `0 − foto`, causa «no encontrado tras recuento»
   * cuando la foto no era 0. `resolved_by` queda NULL: lo resolvió el sistema, no una persona.
   * Idempotente: sólo toca renglones sin ningún conteo Y sin valor final. Devuelve cuántos tocó.
   */
  private async cerrarNoContadosTrasActa(trx: Knex.Transaction, count: { id: string; method?: string | null }): Promise<number> {
    // ⛔ `[ICR.13+13.O5]` (D1, regla 2) En un 13+13 NADA pasa a cero solo: lo decide una búsqueda hecha por otra
    // persona. Esta guarda va adentro, aparte de las de las puertas, porque es el único lugar donde ocurre.
    negarEn1313(count, 'pasar a cero lo que nadie contó');
    const n = await trx('commercial.inventory_count_items')
      .where({ count_id: count.id })
      .whereNull('count_1')
      .whereNull('final_qty')
      .update({
        final_qty: 0,
        variance: trx.raw('round(0 - expected_qty, 3)'),
        status: 'resolved',
        // Foto negativa → «negativo de Kepler» (entrada: queda en lo contado, 0); positiva → «no
        // encontrado tras recuento» (salida); foto 0 → sin diferencia, sin causa.
        reason_code: trx.raw(
          `CASE WHEN expected_qty < 0 THEN ?::text WHEN expected_qty > 0 THEN ?::text ELSE reason_code END`,
          [CAUSA_NEGATIVO_KEPLER, CAUSA_NO_ENCONTRADO],
        ),
        notes: trx.raw(`concat_ws(chr(10), NULLIF(notes, ''), ?::text)`, [
          '[Cuadre a cero] No encontrado tras recuento: pasa a 0 con el acta de cobertura firmada.',
        ]),
        updated_at: trx.fn.now(),
        updated_by: this.userId(),
      });
    return Number(n) || 0;
  }

  /**
   * `[ICR.M3]` `[ICR.Z1.10]` Todos los que contaron o resolvieron algo del folio: las columnas del
   * renglón (`counted_by_N`, `resolved_by`) y la bitácora append-only (quien fue «desplazado» por una
   * captura posterior sólo queda ahí). UNA definición para el cierre, la segunda firma y el
   * contraajuste.
   */
  private async participantesDelFolio(
    trx: Knex.Transaction,
    countId: string,
    items: readonly Record<string, unknown>[],
  ): Promise<Set<string>> {
    const participants = new Set<string>();
    for (const it of items)
      for (const c of [it['counted_by_1'], it['counted_by_2'], it['counted_by_3'], it['resolved_by']])
        if (typeof c === 'string' && c) participants.add(c);
    const capturadores = await trx('commercial.inventory_count_scan_log')
      .where({ count_id: countId })
      .whereNotNull('applied_by')
      .distinct<{ applied_by: string | null }[]>('applied_by');
    for (const c of capturadores) if (c.applied_by) participants.add(c.applied_by);
    return participants;
  }

  /**
   * `[ICR.Z1.10]` El umbral de la segunda firma, leído de la definición de negocio
   * `DEFINICION_UMBRAL_APROBACION`. ⛔ Edgar NO lo ha decidido: mientras siga sin contestar (o la
   * tabla no exista, o la respuesta no sea un monto), vale 0 y se DICE (`sin_definir`).
   */
  private async umbralDeAprobacion(trx: Knex.Transaction): Promise<UmbralDeAprobacion> {
    const sinDefinir = (motivo: string): UmbralDeAprobacion => ({ estado: 'sin_definir', valor: 0, motivo });
    const { rows } = await trx.raw(`SELECT to_regclass('platform.business_definitions')::text AS t`);
    if (!rows[0]?.t) return sinDefinir('no existe platform.business_definitions');
    const def = await trx('platform.business_definitions')
      .where({ key: DEFINICION_UMBRAL_APROBACION })
      .whereNull('deleted_at')
      .first<{ id: string; status: 'pendiente' | 'respondida' | 'descartada' } | undefined>('id', 'status');
    if (!def) return sinDefinir(`la pregunta ${DEFINICION_UMBRAL_APROBACION} no existe`);
    const resp = await trx('platform.business_definition_answers')
      .where({ definition_id: def.id })
      .select<{ id: string; definition_id: string; value: unknown; valid_from: string | Date; note: string; answered_by: string; answered_at: string | Date }[]>(
        'id', 'definition_id', 'value', trx.raw('valid_from::text AS valid_from'), 'note', 'answered_by', 'answered_at');
    const respuestas: RespuestaDefinicion[] = resp.map((r) => ({
      ...r,
      valid_from: String(r.valid_from).slice(0, 10),
      answered_at: new Date(r.answered_at).toISOString(),
    }));
    const v = resolverDefinicion(def, respuestas, todayMx());
    if (v.estado !== 'definida') return sinDefinir(`Dirección no ha decidido el monto (${v.motivo})`);
    const valor = Number(v.valor);
    if (!Number.isFinite(valor) || valor < 0) return sinDefinir('la respuesta no es un monto válido');
    return { estado: 'definida', valor };
  }

  /**
   * `[ICR.Z1.9]` El ajuste del folio total: por renglón `final − foto`, valuado a costo SIN IVA con el
   * costo CONFIABLE (`analytics.v_inventory_unit_cost`, sólo `usable`; almacén × producto). Lo que no tiene costo NO
   * vale cero: se cuenta aparte (`sin_costo_con_ajuste`). Sólo lee.
   */
  private async calcularAjusteDelFolio(
    trx: Knex.Transaction,
    count: { warehouse_id: string },
    items: readonly Record<string, unknown>[],
    catalogo: readonly CausaDeDiferencia[],
  ) {
    const ids = items.map((it) => it['product_id']).filter((x): x is string => typeof x === 'string');
    // ⭐ `[ICR.Z0.5]` (integración) El costo CONFIABLE de O (`v_inventory_unit_cost`, sólo `usable`): lo no
    // usable queda sin costo (se cuenta en `sin_costo_con_ajuste` y pide segunda firma), nunca $0.
    const costos = new Map<string, number | null>();
    for (const [pid, c] of await costosDelInventario(trx, count.warehouse_id, ids)) costos.set(pid, c.costo);
    // ⭐ `[ICR.Z1.8]` La ACCIÓN de la causa decide si la diferencia se aplica (decisión del PM).
    const accionDe = new Map<string, AccionDeCausa>(catalogo.map((k) => [k.code, k.accion]));
    const filas: { id: string; diferencia: number; ajuste: number; accion: AccionDeCausa | null; costo: number | null }[] = [];
    let neto = 0, abs = 0, sinCosto = 0, ajustados = 0, deltaNeto = 0, noAjustan = 0;
    for (const it of items) {
      // Defensa en profundidad (IC.F20): sin valor final no hay ajuste, NUNCA un cero implícito.
      if (it['final_qty'] == null) continue;
      // `[ICR.Z1.7]` Lo de ajeno y tránsito no entra al cuadre (`separarPorTipoDeUbicacion`).
      const diferencia = ajusteContraLaFoto(Number(it['entra_al_cuadre'] ?? it['final_qty']), Number(it['expected_qty']));
      const causa = typeof it['reason_code'] === 'string' ? it['reason_code'] : null;
      const accion = diferencia !== 0 && causa ? accionDe.get(causa) ?? null : null;
      const ajuste = ajusteAplicado(diferencia, accion);
      if (diferencia !== 0 && ajuste === 0) noAjustan++;
      const pid = typeof it['product_id'] === 'string' ? it['product_id'] : '';
      const costo = costos.get(pid) ?? null;
      filas.push({ id: String(it['id']), diferencia, ajuste, accion, costo });
      if (ajuste === 0) continue;
      ajustados++;
      deltaNeto = +(deltaNeto + ajuste).toFixed(3);
      if (costo === null) { sinCosto++; continue; }
      neto += ajuste * costo;
      abs += Math.abs(ajuste) * costo;
    }
    return {
      filas, ajustados, delta_neto: deltaNeto, no_ajustan: noAjustan,
      valor_neto: +neto.toFixed(2), valor_abs: +abs.toFixed(2), sin_costo_con_ajuste: sinCosto,
    };
  }

  /**
   * Lo común a «aprobar» y «reconciliar» un folio total: acta firmada, no contados a cero,
   * bloqueos (con el acta), y quiénes participaron. Escribe sólo el cero tras el acta (idempotente).
   */
  private async prepararCierreTotal(trx: Knex.Transaction, count: { id: string; folio: string }) {
    // Sin la migración `20261202000700` (aprobaciones + columnas del ajuste) el cierre del total no
    // corre: se dice con 409, no con un 500 de SQL a mitad del cierre.
    const { rows: est } = await trx.raw(
      `SELECT to_regclass('commercial.inventory_count_approvals') IS NOT NULL AS aprob,
              EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'commercial'
                        AND table_name = 'inventory_count_items' AND column_name = 'adjustment_qty') AS cols`);
    if (!est[0]?.aprob || !est[0]?.cols)
      throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
        'El cierre del inventario total necesita la migración 20261202000700 (aprobación y ajuste por causa), '
          + 'que todavía no está aplicada en esta base.', 'MIGRACION_PENDIENTE'));
    const acta = await this.actaDeCoberturaFirmada(trx, count.id);
    if (!acta.firmada)
      throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
        `No se puede cerrar el inventario total ${count.folio}: ${acta.motivo} Sin el acta de cobertura `
          + 'firmada, lo no contado no pasa a cero.', 'ACTA_DE_COBERTURA_FALTA'));
    const pasanACero = await this.cerrarNoContadosTrasActa(trx, count);
    const items = (await this.renglonesConEquivalencia(trx, count.id)) as Record<string, unknown>[];
    const tipos = await this.separarPorTipoDeUbicacion(trx, count.id, items);
    return { acta, pasanACero, items, tipos };
  }

  /**
   * ⭐⭐ `[ICR.Z1.7]` (integración; decisiones de M ratificadas por el PM, 2-dic) **De qué ubicaciones vino
   * lo contado.** Por renglón (`separarLoContado` de M, sobre `leerLoContadoPorTipo` en ESTA transacción):
   *  · lo de `ajeno` y `transito` NO entra al cuadre: el ajuste es `entra_al_cuadre − foto`;
   *  · lo dañado / devuelto / caducado SÍ entra y sale aparte como merma conocida con su causa del
   *    catálogo (`devolucion`, `dañado`, `caducado`);
   *  · lo sin tipo entra como vendible y se declara.
   * ⛔ Sin la migración (o si la lectura falla, en un savepoint) — o si el número final no salió de la
   * bitácora — TODO entra al cuadre (la regla de antes) y se dice. Deja `entra_al_cuadre` en cada renglón.
   */
  private async separarPorTipoDeUbicacion(
    trx: Knex.Transaction,
    countId: string,
    items: Record<string, unknown>[],
  ): Promise<ReparticionPorTipo> {
    let leido: CountedByClass;
    try {
      leido = await trx.transaction((sp) => leerLoContadoPorTipo(sp, countId));
    } catch (e) {
      leido = { medido: false, count_id: countId, motivo: `No se pudo leer de qué ubicaciones vino lo contado: ${(e as Error)?.message ?? e}` };
    }
    const r: ReparticionPorTipo = leido.medido
      ? { medido: true, merma_conocida: [], fuera_del_ajuste: [], sin_tipo: 0, no_separados: [] }
      : { medido: false, motivo: leido.motivo };
    const partesDe = new Map<string, CountedByClassPart[]>();
    if (leido.medido) for (const p of leido.partes) partesDe.set(p.item_id, [...(partesDe.get(p.item_id) ?? []), p]);
    for (const it of items) {
      if (it['final_qty'] == null) continue;
      const finalQty = Number(it['final_qty']);
      it['entra_al_cuadre'] = finalQty;
      if (!r.medido) continue;
      const id = String(it['id']);
      const sep = separarLoContado(finalQty, partesDe.get(id) ?? []);
      if (!sep.medido) { r.no_separados.push({ item_id: id, motivo: sep.motivo }); continue; }
      it['entra_al_cuadre'] = sep.entra_al_cuadre;
      for (const m of sep.merma_conocida) r.merma_conocida.push({ item_id: id, product_id: (it['product_id'] as string | null) ?? null, ...m });
      if (sep.fuera_del_ajuste.ajeno || sep.fuera_del_ajuste.transito)
        r.fuera_del_ajuste.push({ item_id: id, product_id: (it['product_id'] as string | null) ?? null, ...sep.fuera_del_ajuste });
      r.sin_tipo = +(r.sin_tipo + sep.sin_tipo).toFixed(3);
    }
    return r;
  }

  /**
   * ⭐⭐ `[ICR.Z1.1]` `[ICR.Z1.9]` `[ICR.Z1.10]` **El cierre del inventario total.**
   *
   *  1. Sin acta de cobertura firmada → 409 (`ACTA_DE_COBERTURA_FALTA`). Con ella, lo no contado pasa
   *     a 0 con su causa.
   *  2. Los bloqueos de siempre más `sin_causa` (toda diferencia con causa del catálogo).
   *  3. Segregación: quien contó o resolvió no reconcilia (403).
   *  4. Segunda firma por monto: si el valor pasa del umbral (o hay ajuste sin costo), hace falta una
   *     aprobación VIVA, de otra persona que no participó y que no es quien reconcilia, y cuya huella
   *     sea la del ajuste de hoy (409 `APROBACION_REQUERIDA` / `APROBACION_NO_CORRESPONDE`).
   *  5. ⛔⛔ Principio 5: **NO escribe existencia** (ni `commercial.stock`, muerta desde el 25-nov, ni
   *     `inventory.warehouse_stock`). El ajuste queda en el folio —`variance` = final − foto,
   *     `unit_cost` congelado— y de ahí lo toma la exportación a Kepler.
   *  6. Idempotente: la barrera D1 de `reconcile` (marca `reconciled_at`) frena el segundo cierre, y
   *     `computeDiscrepancies` ya no toca un folio reconciliado.
   */
  private async reconciliarCuadreACero(
    trx: Knex.Transaction,
    count: { id: string; folio: string; warehouse_id: string; es_prueba?: boolean | null },
    uid: string,
    t0: number,
  ) {
    const { acta, pasanACero, items, tipos } = await this.prepararCierreTotal(trx, count);
    const bloqueos = this.bloqueosParaReconciliar(count, items, { acta: true });
    if (bloqueos.length) throw new ConflictException(`No se puede reconciliar: ${bloqueos[0].mensaje}`);

    const participants = await this.participantesDelFolio(trx, count.id, items);
    if (participants.has(uid))
      throw new ForbiddenException(
        'Segregación de funciones: quien contó o resolvió ítems del folio no puede autorizar la reconciliación.',
      );

    const catalogo = await this.catalogoDeCausas(trx);
    const aj = await this.calcularAjusteDelFolio(trx, count, items, catalogo);
    const umbral = await this.umbralDeAprobacion(trx);
    const firma = firmaDelAjuste(items.map((it) => ({
      id: String(it['id']),
      final_qty: it['final_qty'] as number | string | null,
      expected_qty: it['expected_qty'] as number | string | null,
      reason_code: (it['reason_code'] as string | null) ?? null,
    })));
    let aprobacion: { approved_by: string; approved_at: string } | null = null;
    if (necesitaSegundaFirma(aj, umbral)) {
      const ap = await trx('commercial.inventory_count_approvals')
        .where({ count_id: count.id })
        .whereNull('revoked_at')
        .first<{ approved_by: string; approved_at: Date | string; adjustment_signature: string } | undefined>(
          'approved_by', 'approved_at', 'adjustment_signature');
      const umbralTxt = umbral.estado === 'definida'
        ? `$${umbral.valor.toFixed(2)}`
        : `sin definir por Dirección (${umbral.motivo}): toda diferencia con valor pide la segunda firma`;
      if (!ap)
        throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
          `El ajuste de ${count.folio} vale $${aj.valor_abs.toFixed(2)} a costo sin IVA`
            + `${aj.sin_costo_con_ajuste ? ` más ${aj.sin_costo_con_ajuste} renglón(es) sin costo` : ''}; `
            + `el umbral es ${umbralTxt}. Necesita la aprobación de una segunda persona que no contó ni resolvió.`,
          'APROBACION_REQUERIDA'));
      if (ap.adjustment_signature !== firma)
        throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
          'El ajuste cambió después de aprobarse (otra cantidad o causa): lo aprobado no se edita. '
            + 'Que se apruebe otra vez el ajuste de hoy.', 'APROBACION_NO_CORRESPONDE'));
      if (ap.approved_by === uid || participants.has(ap.approved_by))
        throw new ForbiddenException(
          'Segregación de funciones: quien aprobó el ajuste no lo reconcilia, y nadie que contó o resolvió lo aprueba.',
        );
      aprobacion = { approved_by: ap.approved_by, approved_at: new Date(ap.approved_at).toISOString() };
    }

    // Una sola sentencia para los N renglones (3,600 en un total): el ajuste y el costo congelado.
    if (aj.filas.length) {
      await trx.raw(
        `UPDATE commercial.inventory_count_items i
            SET variance = v.diferencia, adjustment_qty = v.ajuste, adjustment_action = v.accion,
                unit_cost = v.costo, updated_at = now(), updated_by = ?
           FROM jsonb_to_recordset(?::jsonb) AS v(id uuid, diferencia numeric, ajuste numeric, accion text, costo numeric)
          WHERE i.id = v.id AND i.count_id = ?`,
        [uid, JSON.stringify(aj.filas), count.id],
      );
    }
    // ⭐ `[ICR.Z1.8]` La causa con acción `ajusta_e_investiga` (merma desconocida, robo) ABRE su
    // expediente de Prevención en el mismo cierre (principio 2: lo que el sistema puede, lo hace).
    // Misma función que `fromCount`, idempotente por renglón.
    // ⛔ `[ICR.Z.PRUEBA]` Un folio de prueba NO abre expedientes de Prevención: son trabajo real y
    // entrarían a sus reportes. La causa queda en el renglón; el expediente no nace.
    const aInvestigar = new Set(count.es_prueba === true ? [] : aj.filas.filter((x) => x.accion === 'ajusta_e_investiga' && x.ajuste !== 0).map((x) => x.id));
    const expedientes = aInvestigar.size
      ? await abrirExpedientesDeRenglones(
        trx, count,
        (await trx('commercial.inventory_count_items').whereIn('id', [...aInvestigar])
          .select('id', 'product_id', 'variance', 'unit_cost', 'expected_qty', 'reason_code')) as {
          id: string; product_id: string | null; variance: unknown; unit_cost: unknown; expected_qty: unknown; reason_code: string | null }[],
        uid)
      : { created: 0, folios: [] as string[] };
    const corregirFactor = aj.filas.filter((x) => x.accion === 'ajusta_y_corrige_factor').map((x) => x.id);
    await cambiarEstado(trx, {
      machine: 'inventory_count', table: 'commercial.inventory_counts', id: count.id, to: 'reconciled', actor: uid, nombre: `El folio ${count.folio}`,
      set: {
        reconciled_at: trx.fn.now(),
        reconciled_by: uid,
        closed_at: trx.fn.now(),
        net_variance_value: aj.valor_neto,
        variance_value_abs: aj.valor_abs,
        updated_at: trx.fn.now(),
        updated_by: uid,
      },
    });
    // ⭐ `[ICR.Z0.8]` (integración) El conteo completa el mapa: lo ENCONTRADO donde no estaba asignado
    // se agrega a `bin_assignments` (origen «encontrado en conteo», con el folio). Lo que se propone
    // QUITAR no se toca: lo aprueba el supervisor por rack. En un savepoint: si el mapa no se puede
    // escribir (falta la migración 20261202005143, o falla), el cierre NO se cae y se DECLARA.
    // `[ICR.SEG.1.0]` Los recuentos que nadie hizo se cancelan con el cierre.
    const recuentosCancelados = await cancelarRecuentosVivos(trx, count.id, MOTIVO_FOLIO_CERRADO, uid);
    if (recuentosCancelados) this.logger.log(`[ICR.SEG.1.0] Folio ${count.folio}: ${recuentosCancelados} recuentos vivos cancelados al cerrar.`);
    const mapa = await this.completarMapaTrasCierre(trx, count.id, uid);
    this.logger.log(
      `Folio ${count.folio} (inventario total) reconciliado con cuadre a cero: ${aj.ajustados} ajustes contra la foto, `
        + `${pasanACero} pasaron a 0 tras el acta, delta neto ${aj.delta_neto}, ${aj.sin_costo_con_ajuste} sin costo `
        + `(${items.length} renglones, ${Date.now() - t0}ms). Sin escribir existencia: el ajuste va a Kepler.`,
    );
    return {
      status: 'reconciled',
      folio: count.folio,
      /** `[ICR.Z1.9]` La regla con que se cerró: el ajuste es final − foto del corte. */
      regla: 'cuadre_a_cero' as const,
      items_adjusted: aj.ajustados,
      net_delta: aj.delta_neto,
      net_variance_value: aj.valor_neto,
      variance_value_abs: aj.valor_abs,
      items_sin_costo: aj.sin_costo_con_ajuste,
      costo_resolver: RESOLVEDOR_DEL_COSTO,
      pasan_a_cero: pasanACero,
      /** `[ICR.Z1.8]` Renglones con diferencia cuya causa NO ajusta (se resuelven con documento en Kepler o por recuento). */
      no_ajustan: aj.no_ajustan,
      /** `[ICR.Z1.8]` Expedientes de Prevención abiertos por causas `ajusta_e_investiga`. */
      expedientes_abiertos: expedientes.folios,
      /** `[ICR.Z1.8]` Renglones cuya causa pide corregir el factor en el catálogo (`ajusta_y_corrige_factor`). */
      corregir_factor_items: corregirFactor,
      acta: acta.firmada ? { firmada_por: acta.firmada_por, firmada_en: acta.firmada_en } : null,
      umbral_aprobacion: umbral,
      aprobacion,
      /** ⛔ Principio 5: el cierre NO escribe existencia; el ajuste vive en el folio y va a Kepler. */
      escribe_existencia: false as const,
      /** `[ICR.Z0.8]` Lo que el cierre agregó al mapa de ubicaciones, o por qué no se pudo (NO MEDIDO). */
      mapa,
      /** `[ICR.Z1.7]` Merma conocida (dañado, devuelto, caducado) y lo que quedó fuera del ajuste (ajeno, tránsito). */
      tipo_de_ubicacion: tipos,
    };
  }

  /** `[ICR.Z0.8]` `aplicarEncontrados` de H en un savepoint; un fallo se declara, no tumba el cierre. */
  private async completarMapaTrasCierre(trx: Knex.Transaction, countId: string, uid: string): Promise<
    { medido: true; agregadas: number; ya_estaban: number; no_agregables: number } | { medido: false; motivo: string }
  > {
    const { rows } = await trx.raw(
      // La misma migración (20261202005143) crea la tabla de niveles y el origen de la asignación.
      `SELECT to_regclass('commercial.inventory_count_level_state') IS NOT NULL AS ok`);
    if (!rows[0]?.ok) return { medido: false, motivo: 'Falta la migración 20261202005143: el mapa no se completó.' };
    try {
      const r = await trx.transaction((sp) => aplicarEncontrados(sp, countId, uid));
      return { medido: true, ...r };
    } catch (e) {
      this.logger.warn(`[ICR.Z0.8] El mapa del folio ${countId} no se completó al cerrar: ${(e as Error)?.message ?? e}`);
      return { medido: false, motivo: `No se pudo completar el mapa: ${(e as Error)?.message ?? 'error'}` };
    }
  }

  /**
   * ⭐ `[ICR.Z1.10]` **La segunda firma del ajuste de un inventario total.** La da alguien que NO
   * contó ni resolvió nada del folio; guarda la huella del ajuste de ese momento. Aprobar otra vez
   * revoca la anterior (una viva por folio). Si la huella ya es la aprobada, no escribe nada.
   * ⛔ Quien aprueba después no puede reconciliar ese folio (lo frena `reconcile`).
   */
  async approveAdjustment(countId: string, body: { notes?: string } = {}): Promise<AprobacionDelAjuste> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede aprobar un ajuste.');
    return this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (!esCuadreACero(count))
        throw new ConflictException('La segunda firma es del inventario total trimestral; este folio cierra con la regla de siempre.');
      if (count.status === 'reconciled' || count.status === 'cancelled' || count.reconciled_at != null)
        throw new ConflictException(`El folio está en estado '${count.status}': un ajuste aplicado no se aprueba, se contraajusta.`);
      const { items } = await this.prepararCierreTotal(trx, count);
      const bloqueos = this.bloqueosParaReconciliar(count, items, { acta: true });
      if (bloqueos.length) throw new ConflictException(`No se puede aprobar: ${bloqueos[0].mensaje}`);
      const participants = await this.participantesDelFolio(trx, countId, items);
      if (participants.has(uid))
        throw new ForbiddenException('Segregación de funciones: quien contó o resolvió ítems del folio no aprueba su ajuste.');
      const aj = await this.calcularAjusteDelFolio(trx, count, items, await this.catalogoDeCausas(trx));
      const umbral = await this.umbralDeAprobacion(trx);
      const firma = firmaDelAjuste(items.map((it) => ({
        id: String(it['id']),
        final_qty: it['final_qty'] as number | string | null,
        expected_qty: it['expected_qty'] as number | string | null,
        reason_code: (it['reason_code'] as string | null) ?? null,
      })));
      const viva = await trx('commercial.inventory_count_approvals')
        .where({ count_id: countId }).whereNull('revoked_at').forUpdate()
        .first<{ id: string; adjustment_signature: string; approved_by: string } | undefined>('id', 'adjustment_signature', 'approved_by');
      if (viva && viva.adjustment_signature === firma && viva.approved_by === uid)
        return { ok: true, ya_aprobado: true, firma, valor_abs: aj.valor_abs, sin_costo_con_ajuste: aj.sin_costo_con_ajuste, umbral, necesita_segunda_firma: necesitaSegundaFirma(aj, umbral) };
      if (viva)
        await trx('commercial.inventory_count_approvals').where({ id: viva.id })
          .update({ revoked_at: trx.fn.now(), revoked_by: uid, updated_at: trx.fn.now(), updated_by: uid });
      await trx('commercial.inventory_count_approvals').insert({
        tenant_id: trx.raw('public.current_tenant_id()'),
        count_id: countId,
        approved_by: uid,
        adjustment_signature: firma,
        variance_value_abs: aj.valor_abs,
        items_without_cost: aj.sin_costo_con_ajuste,
        threshold_value: umbral.estado === 'definida' ? umbral.valor : null,
        threshold_state: umbral.estado,
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) || null : null,
        created_by: uid,
        updated_by: uid,
      });
      this.logger.log(`[ICR.Z1.10] Ajuste de ${count.folio} aprobado por ${uid}: $${aj.valor_abs} (${aj.sin_costo_con_ajuste} sin costo), umbral ${umbral.estado}.`);
      return { ok: true, ya_aprobado: false, firma, valor_abs: aj.valor_abs, sin_costo_con_ajuste: aj.sin_costo_con_ajuste, umbral, necesita_segunda_firma: necesitaSegundaFirma(aj, umbral) };
    });
  }

  /**
   * ⭐ `[ICR.Z1.10]` **Contraajuste**: un folio total reconciliado NO se edita; se corrige con un
   * renglón nuevo ligado al original (`quantity_delta` sobre lo ajustado), con causa del catálogo y
   * motivo escrito. Nace `pendiente`; lo aprueba OTRA persona (`approveCounterAdjustment`).
   * ⚠️ La exportación a Kepler tiene que sumar los contraajustes APROBADOS (contrato con E).
   */
  async counterAdjust(countId: string, itemId: string, dto: ContraajusteDto): Promise<ContraajustePropuesto> {
    if (!UUID.test(countId) || !UUID.test(itemId)) throw new BadRequestException('id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede contraajustar.');
    const delta = Number(dto?.quantity_delta);
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > TOPE_CANTIDAD_CONTADA)
      throw new BadRequestException('quantity_delta debe ser un número distinto de cero.');
    const notes = InventoryCountService.motivoEscrito(dto?.notes, InventoryCountService.MOTIVO_MINIMO_AVANCE, 'contraajustar');
    return this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts').where({ id: countId }).first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (!esCuadreACero(count) || count.status !== 'reconciled')
        throw new ConflictException('Sólo un inventario total RECONCILIADO se contraajusta; antes del cierre se resuelve el renglón.');
      if (!causaValida(dto?.reason_code, true, await this.catalogoDeCausas(trx)))
        throw new BadRequestException(cuerpoConCodigo(400, 'Bad Request',
          'El contraajuste lleva su causa del catálogo cerrado (reason_code).', 'CAUSA_OBLIGATORIA'));
      const item = await trx('commercial.inventory_count_items').where({ id: itemId, count_id: countId }).first('id', 'product_id');
      if (!item) throw new NotFoundException('Item no encontrado');
      await this.negarSiYaSalioAKepler(trx, countId, item.product_id ?? null);
      const [fila] = await trx('commercial.inventory_count_counter_adjustments')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          item_id: itemId,
          product_id: item.product_id ?? null,
          quantity_delta: +delta.toFixed(3),
          reason_code: dto.reason_code,
          notes,
          created_by: uid,
          updated_by: uid,
        })
        .returning(['id', 'status', 'quantity_delta']);
      return { ok: true, id: fila.id as string, status: fila.status as string, quantity_delta: Number(fila.quantity_delta) };
    });
  }

  /**
   * ⛔ `[ICR.Z1.10]` × `[ICR.Z7]` **Un solo dueño de la corrección por momento** (decisión del PM, 2-dic):
   * antes de exportar, corrige el contraajuste por renglón (éste); DESPUÉS de exportar un lote que
   * contiene el renglón, la única corrección es el contraajuste de LOTE del agente E (el documento
   * contrario en Kepler). 409 `RENGLON_YA_EXPORTADO` si el renglón está en un lote
   * exportado/acusado/contraajustado. Sin la tabla de lotes (migración 20261202000601) no hay
   * lote que mirar.
   */
  private async negarSiYaSalioAKepler(trx: Knex.Transaction, countId: string, productId: string | null): Promise<void> {
    const { rows } = await trx.raw(`SELECT to_regclass('commercial.inventory_adjustment_batch_lines') IS NOT NULL AS ok`);
    if (!rows[0]?.ok || !productId) return;
    const lote = await trx('commercial.inventory_adjustment_batches as b')
      .join('commercial.inventory_adjustment_batch_lines as l', 'l.batch_id', 'b.id')
      .where({ 'b.count_id': countId, 'l.product_id': productId })
      .whereIn('b.estado', ['exportado', 'acusado', 'contraajustado'])
      .first<{ documento: string; estado: string } | undefined>('b.documento', 'b.estado');
    if (lote)
      throw new ConflictException(cuerpoConCodigo(409, 'Conflict',
        `Este renglón ya salió a Kepler en el lote ${lote.documento} (${lote.estado}). Ya no se corrige por renglón: `
          + 'la única corrección es el contraajuste del lote (el documento contrario en Kepler).', 'RENGLON_YA_EXPORTADO'));
  }

  /** `[ICR.Z1.10]` Aprueba un contraajuste. Ni quien lo propuso ni quien contó o resolvió el folio. */
  async approveCounterAdjustment(countId: string, counterAdjustmentId: string): Promise<ContraajusteAprobado> {
    if (!UUID.test(countId) || !UUID.test(counterAdjustmentId)) throw new BadRequestException('id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede aprobar.');
    return this.tk.run(async (trx) => {
      const ca = await trx('commercial.inventory_count_counter_adjustments')
        .where({ id: counterAdjustmentId, count_id: countId }).forUpdate().first();
      if (!ca) throw new NotFoundException('Contraajuste no encontrado');
      if (ca.status === 'aprobado') throw new ConflictException('El contraajuste ya está aprobado; no se edita.');
      if (ca.created_by === uid)
        throw new ForbiddenException('Segregación de funciones: quien propone el contraajuste no lo aprueba.');
      const items = (await this.renglonesConEquivalencia(trx, countId)) as Record<string, unknown>[];
      if ((await this.participantesDelFolio(trx, countId, items)).has(uid))
        throw new ForbiddenException('Segregación de funciones: quien contó o resolvió el folio no aprueba su contraajuste.');
      // Entre proponer y aprobar pudo haberse exportado el lote: se vuelve a mirar.
      await this.negarSiYaSalioAKepler(trx, countId, ca.product_id ?? null);
      await trx('commercial.inventory_count_counter_adjustments').where({ id: counterAdjustmentId })
        .update({ status: 'aprobado', approved_by: uid, approved_at: trx.fn.now(), updated_at: trx.fn.now(), updated_by: uid });
      // ⭐ Decisión del PM (2-dic): ANTES de exportar, la corrección cambia la cantidad final del
      // renglón (la exportación de E lo detecta por su huella). El contraajuste queda como registro de
      // quién, cuánto y por qué; el renglón conserva su causa y recalcula diferencia y ajuste.
      const it = await trx('commercial.inventory_count_items').where({ id: ca.item_id }).forUpdate()
        .first<{ final_qty: string | number | null; expected_qty: string | number; reason_code: string | null; notes: string | null }>(
          'final_qty', 'expected_qty', 'reason_code', 'notes');
      const nuevoFinal = +(Number(it?.final_qty ?? 0) + Number(ca.quantity_delta)).toFixed(3);
      if (nuevoFinal < 0)
        throw new ConflictException('El contraajuste dejaría la cantidad final en negativo; no se aplica.');
      const dif = ajusteContraLaFoto(nuevoFinal, Number(it?.expected_qty ?? 0));
      const accion = (await this.catalogoDeCausas(trx)).find((k) => k.code === it?.reason_code)?.accion ?? null;
      await trx('commercial.inventory_count_items').where({ id: ca.item_id }).update({
        final_qty: nuevoFinal, variance: dif, adjustment_qty: ajusteAplicado(dif, dif !== 0 ? accion : null),
        notes: trx.raw(`concat_ws(chr(10), NULLIF(notes, ''), ?::text)`, [
          `[Contraajuste] ${Number(ca.quantity_delta) > 0 ? '+' : ''}${Number(ca.quantity_delta)} (${ca.reason_code}): ${ca.notes}`]),
        updated_at: trx.fn.now(), updated_by: uid,
      });
      return { ok: true, id: counterAdjustmentId, status: 'aprobado', final_qty: nuevoFinal, variance: dif };
    });
  }

  /**
   * ⭐ `[ICR.Z1.8]` **Sospechas sugeridas por renglón con diferencia** (sólo lectura; la pantalla de
   * investigación las muestra, la persona confirma o elige la causa).
   *
   *  · `sin_venta_desde_ultimo_inventario` [A3]: la última venta de Kepler (`kdil.c7`) es anterior
   *    al último inventario físico de la sucursal (acta `N-A-45`) previo al folio. Medida si hay
   *    acta previa y fila en `kdil`; si no, `medido:false` con el motivo.
   *  · `par_en_familia`: ⛔ NO MEDIDO — no hay catálogo de familias (`ICR.Z0.6`).
   *  · ⛔ Sin «múltiplo del factor»: no tiene señal en nuestros datos [A4].
   */
  async causeSuggestions(countId: string): Promise<SugerenciasDeCausa> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const { rows } = await trx.raw(
        `WITH f AS (
           SELECT c.id, COALESCE(c.started_at, c.created_at)::date AS desde, w.kepler_code
             FROM commercial.inventory_counts c JOIN commercial.warehouses w ON w.id = c.warehouse_id
            WHERE c.id = ?),
         ult AS (
           SELECT max(m.c9::date) AS fecha FROM kepler_ods.kdm1 m, f
            WHERE m.sucursal = f.kepler_code AND m.c1 = m.sucursal AND m.c2 = 'N' AND m.c3 = 'A'
              AND m.c4 = 45 AND m.c43 = 'N' AND m.c9::date < f.desde),
         k AS (
           SELECT btrim(l.c3) AS sku, max(l.c7)::date::text AS ultima_venta FROM kepler_ods.kdil l, f
            WHERE l.sucursal = f.kepler_code AND l.c1 = l.sucursal GROUP BY 1)
         SELECT i.id AS item_id, i.product_id, p.sku, i.expected_qty, i.final_qty, i.reason_code,
                ult.fecha::text AS ultimo_inventario, k.ultima_venta, (k.sku IS NOT NULL) AS en_kdil
           FROM commercial.inventory_count_items i
           CROSS JOIN ult
           LEFT JOIN catalog.products p ON p.id = i.product_id
           LEFT JOIN k ON k.sku = p.sku::text
          WHERE i.count_id = ? AND i.final_qty IS NOT NULL AND i.final_qty <> i.expected_qty
          ORDER BY abs(i.final_qty - i.expected_qty) DESC`,
        [countId, countId],
      );
      type Fila = { item_id: string; product_id: string | null; sku: string | null; expected_qty: string; final_qty: string;
        reason_code: string | null; ultimo_inventario: string | null; ultima_venta: string | null; en_kdil: boolean };
      const renglones = (rows as Fila[]).map((r) => {
        const diferencia = ajusteContraLaFoto(Number(r.final_qty), Number(r.expected_qty));
        const sinVenta = !r.ultimo_inventario
          ? { code: 'sin_venta_desde_ultimo_inventario', medido: false as const, motivo: 'La sucursal no tiene inventario físico previo en Kepler.' }
          : !r.en_kdil
            ? { code: 'sin_venta_desde_ultimo_inventario', medido: false as const, motivo: 'El producto no tiene fila en kdil.' }
            : {
                code: 'sin_venta_desde_ultimo_inventario', medido: true as const,
                aplica: r.ultima_venta == null || r.ultima_venta < r.ultimo_inventario,
                ultima_venta: r.ultima_venta,
                ultimo_inventario: r.ultimo_inventario,
              };
        return {
          item_id: r.item_id, product_id: r.product_id, sku: r.sku, diferencia, reason_code: r.reason_code,
          sospechas: [
            sinVenta,
            { code: 'par_en_familia', medido: false as const, motivo: 'No hay catálogo de familias de productos (ICR.Z0.6).' },
          ],
        };
      });
      return { folio: count.folio, regla: esCuadreACero(count) ? 'cuadre_a_cero' : 'no_contado_no_es_cero', renglones };
    });
  }

  async reconcile(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');

    return this.tk.run(async (trx) => {
      const t0 = Date.now();
      // Acota cualquier statement patológico (p. ej. lock contention en un full
      // count de ~9k SKUs) en vez de colgar la conexión indefinidamente.
      await trx.raw(`SET LOCAL statement_timeout = '60s'`);
      const uid = this.userId();
      // Fail-closed: la reconciliación mueve stock; exige usuario para la SoD.
      if (!uid) throw new ForbiddenException('Sesión sin usuario; no se puede autorizar la reconciliación.');
      const count = await trx('commercial.inventory_counts')
        .where({ id: countId })
        .forUpdate()
        .first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (count.status === 'reconciled')
        throw new ConflictException('El folio ya fue reconciliado.');
      if (count.status === 'cancelled')
        throw new ConflictException('El folio fue cancelado.');
      // ⛔ `[ICR.R3c]` (D25) Sólo se concilia lo revisado. Va ANTES de cargar renglones y calcular el
      // ajuste: un folio que todavía se cuenta no llega a la cuenta. Es el mismo bloqueo que el avance
      // (`getProgress`) muestra y que deshabilita el botón.
      if (!(await this.estadoConcilia(trx, count)))
        throw new ConflictException({
          statusCode: 409, error: 'Conflict', code: 'TRANSICION_NO_PERMITIDA', from: count.status, to: 'reconciled',
          message: `No se puede reconciliar: ${InventoryCountService.porQueElEstadoNoConcilia(count.status)}`,
        });
      // ⛔⛔ `[ICR.T1.D1]` **Un folio se ajusta UNA vez, diga lo que diga su estado.** El estado es
      // una columna que otro camino puede reescribir —así pasó: «calcular diferencias» regresaba
      // un `reconciled` a `review` y este método ajustaba otra vez—. El testigo de que el ajuste
      // ya se aplicó es lo que el ajuste deja: la marca de reconciliación y sus movimientos.
      // Antes de conectar el escritor a Kepler esto no puede depender de un solo `if`.
      const movsDelAjuste = await trx(
        count.stock_source === 'inventory' ? 'inventory.warehouse_stock_movements' : 'commercial.stock_movements',
      )
        .whereRaw('tenant_id = public.current_tenant_id()')
        .where({ reference_type: 'inventory_count', reference_id: countId })
        .count<{ n: string }[]>('* as n');
      if (count.reconciled_at != null || Number(movsDelAjuste[0]?.n || 0) > 0)
        throw new ConflictException(
          `El folio ${count.folio} ya tiene su ajuste aplicado; no se reconcilia dos veces.`,
        );

      // ⭐⭐ `[ICR.Z1.1]` `[ICR.Z1.9]` El inventario total tiene su propio cierre: cuadre a cero tras
      // el acta, causa obligatoria, segunda firma por monto, y NO escribe existencia (principio 5).
      if (esCuadreACero(count)) return this.reconciliarCuadreACero(trx, count, uid, t0);

      const items = await this.renglonesConEquivalencia(trx, countId);

      // ── LOS GUARDS DE VALIDEZ ── Se evaluan con `bloqueosParaReconciliar`, el MISMO metodo
      // que consume `getProgress()` para avisar antes. Una sola definicion: si divergieran, el
      // supervisor veria "listo para cerrar" y el boton devolveria 409.
      const bloqueos = this.bloqueosParaReconciliar(count, items);
      if (bloqueos.length)
        throw new ConflictException(`No se puede reconciliar: ${bloqueos[0].mensaje}`);

      // ── FREEZE INTEGRITY GUARD ── (validez del conteo; va con los demás guards
      // de validez, ANTES del de autoridad). El ajuste fija el saldo de forma
      // ABSOLUTA al físico contado contra un teórico (expected_qty) fotografiado
      // al abrir. Si el almacén NO quedó congelado y hubo movimientos desde
      // entonces (ventas, ajustes, carga de ruta), ese set absoluto BORRARÍA esos
      // movimientos y la varianza estaría mal atribuida → bloquear, no corromper.
      // (Solo modo commercial: inventory.warehouse_stock no lo mueven los pedidos.)
      // Solo CONGELADOS: los no-congelados (cíclicos) reconcilian con delta relativo
      // contra book_at_count y por eso ya no se bloquean por movimientos.
      if (count.freeze_movements && count.stock_source !== 'inventory') {
        const since = count.started_at || count.created_at;
        // Scopeado a los productos DEL FOLIO: un movimiento de un SKU no contado no
        // invalida este conteo. Para un full count los items = todo el snapshot, así
        // que el comportamiento es el mismo; para un cíclico acotado, solo importan
        // los movimientos de los productos que sí se están contando.
        const countedProductIds = items.map((it) => it.product_id).filter(Boolean);
        const moved = await trx('commercial.stock_movements')
          .where({ warehouse_id: count.warehouse_id })
          .whereIn('product_id', countedProductIds)
          .whereRaw(`reference_type IS DISTINCT FROM 'inventory_count'`) // null-safe: cuenta también movimientos sin ref
          .where('created_at', '>=', since)
          .count<{ n: string }[]>('* as n');
        if (Number(moved[0]?.n || 0) > 0)
          throw new ConflictException(
            `No se puede reconciliar: hubo ${moved[0].n} movimiento(s) de stock de los productos del folio ${count.folio} desde que se abrió. El conteo no es confiable porque no quedaron congelados. Cancela el folio y vuelve a contarlo con "Congelar movimientos" activo.`,
          );
      }

      // ── SEGREGACIÓN DE FUNCIONES: el reconciliador no puede ser quien contó ──
      //
      // ⛔ `[ICR.M3]` La bitácora entra acá **porque sin ella este candado se abriría**: con la
      // captura como unidad, un renglón puede tener capturas de varias personas y
      // `counted_by_N` guarda sólo a quien capturó ÚLTIMO. Quien contó y fue «desplazado» por
      // una captura posterior desaparecería de la lista de participantes y podría autorizar su
      // propio conteo. La bitácora es append-only: ahí están todos.
      // `[ICR.Z1.10]` La lista vive en `participantesDelFolio`: la usan también la segunda firma
      // y el contraajuste, y una sola definición es la que no se separa.
      const participants = await this.participantesDelFolio(trx, countId, items);
      if (uid && participants.has(uid))
        throw new ForbiddenException(
          'Segregación de funciones: quien contó o resolvió ítems del folio no puede autorizar la reconciliación.',
        );

      // ── Aplicar ajustes en la MISMA transacción ──
      const isInv = count.stock_source === 'inventory';
      let adjusted = 0;
      let totalDelta = 0;
      const skippedReserved: string[] = [];

      // #14 — costo congelado AL RECONCILIAR (la merma no debe derivar si cambia
      // el costo después). Batch del costo de los productos del folio + acumulado
      // del valor de varianza por folio.
      //
      // [KE.3] ⭐ Este es el costo que QUEDA ESCRITO, asi que es el que mas importaba: salia de
      // `public.products.cost_base` (la base legacy, costo por PRODUCTO y global). Ahora sale del
      // resolvedor unico, al grano almacen x producto y con el testigo del MISMO ERP que la
      // existencia que se esta contando.
      // [KE.3] `number | null` a proposito: un SKU sin costo en ningun ERP ni en el catalogo NO
      // vale cero -- no se pudo valuar. Antes el `|| 0` congelaba un 0 en unit_cost y publicaba
      // la merma de ese renglon como $0.00, indistinguible de "no hubo merma" (ADR-056).
      const costMap = new Map<string, number | null>();
      let sinCosto = 0;
      if (isInv) {
        const skuList = items.map((it) => it.product_sku).filter(Boolean);
        if (skuList.length) {
          const rows = await trx('inventory.products')
            .whereIn('sku', skuList)
            .select('sku', trx.raw('venta_valor_costo_anual / NULLIF(venta_unidad_anual, 0) AS cost'));
          rows.forEach((r: any) => costMap.set(r.sku, r.cost != null ? Number(r.cost) : null));
        }
      } else {
        const idList = items.map((it) => it.product_id).filter(Boolean);
        if (idList.length) {
          const rows = await trx('analytics.v_erp_unit_cost')
            .where('warehouse_id', count.warehouse_id)
            .whereIn('product_id', idList)
            .select('product_id', 'costo_unitario');
          rows.forEach((r: any) => costMap.set(r.product_id,
            r.costo_unitario != null ? Number(r.costo_unitario) : null));
        }
      }
      let netVarValue = 0;
      let absVarValue = 0;

      for (const it of items) {
        // ⛔⛔ [IC.F20] DEFENSA EN PROFUNDIDAD: un no-contado NUNCA es cero.
        //
        // `Number(null)` es **0**. Sin esta línea, un artículo sin valor final entra al bucle
        // como cero, da `delta = −expected`, NO cae en el `if (delta === 0) continue` de abajo
        // y **se aplica**: dejaría la existencia del SKU en cero. En un folio total eso es
        // **el almacén entero a cero**.
        //
        // Hoy no ocurre porque `bloqueosParaReconciliar` frena antes por `final_qty == null`,
        // y ese guard está bien hecho — es lo que cumple la promesa que la pantalla le hace al
        // usuario: «un no-contado NO se trata como cero». ⚠️ Pero era **una sola capa**: un
        // camino nuevo, un «reconciliar parcial» o un filtro distinto entre el guard y este
        // bucle reintroducen el desastre sin que nada avise. La promesa se cumple ahora también
        // acá, donde se escribe.
        if (it.final_qty == null) continue;
        const finalQty = Number(it.final_qty);
        const expected = Number(it.expected_qty);

        // Modo inventory: set absoluto (inventory.warehouse_stock no lo mueven los
        // pedidos → no hay ventas durante el conteo que preservar).
        if (isInv) {
          const delta = +(finalQty - expected).toFixed(3);
          if (delta === 0) continue;
          const wsRow = await trx('inventory.warehouse_stock')
            .where({ warehouse_id: count.warehouse_id, sku: it.product_sku })
            .forUpdate()
            .first();
          const wsBefore = wsRow ? Number(wsRow.quantity) : 0;
          // Defensa: el saldo no puede quedar bajo lo reservado (CHECK en la tabla).
          const wsReserved = wsRow ? Number(wsRow.reserved_quantity) : 0;
          if (finalQty < wsReserved) {
            skippedReserved.push(it.product_sku);
            await trx('commercial.inventory_count_items')
              .where({ id: it.id })
              .update({
                status: 'discrepancy',
                notes: `Saldo ${finalQty} < reservado ${wsReserved}; ajuste bloqueado.`,
                updated_at: trx.fn.now(),
              });
            continue;
          }
          await trx('inventory.warehouse_stock')
            .insert({
              tenant_id: trx.raw('public.current_tenant_id()'),
              warehouse_id: count.warehouse_id,
              sku: it.product_sku,
              quantity: finalQty,
              updated_by: uid,
            })
            .onConflict(['tenant_id', 'warehouse_id', 'sku'])
            .merge({ quantity: finalQty, updated_at: trx.fn.now(), updated_by: uid });
          await trx('inventory.warehouse_stock_movements').insert({
            tenant_id: trx.raw('public.current_tenant_id()'),
            warehouse_id: count.warehouse_id,
            sku: it.product_sku,
            movement_type: 'adjust',
            quantity: Math.abs(+(finalQty - wsBefore).toFixed(3)),
            quantity_before: wsBefore,
            quantity_after: finalQty,
            reference_type: 'inventory_count',
            reference_id: countId,
            reason_code: it.reason_code || null,
            notes: `Inventario físico ${count.folio}. ${it.notes || ''}`.trim(),
            created_by: uid,
          });
          const unitCost = costMap.get(it.product_sku) ?? null;
          if (unitCost === null) sinCosto++;
          await trx('commercial.inventory_count_items').where({ id: it.id }).update({ unit_cost: unitCost });
          netVarValue += delta * (unitCost ?? 0);
          absVarValue += Math.abs(delta) * (unitCost ?? 0);
          adjusted++;
          totalDelta = +(totalDelta + delta).toFixed(3);
          continue;
        }

        // Modo commercial. Lock del saldo ANTES de calcular (cierra el TOCTOU del
        // path no-congelado).
        const stockRow = await trx('commercial.stock')
          .where({ warehouse_id: count.warehouse_id, product_id: it.product_id })
          .forUpdate()
          .first();

        const qtyBefore = stockRow ? Number(stockRow.quantity) : 0;
        const reservedBefore = stockRow ? Number(stockRow.reserved_quantity) : 0;

        // Frozen → set absoluto (el freeze guard garantiza que el saldo no se movió
        // desde la apertura). No-frozen (cíclico) → delta RELATIVO contra el libro
        // al momento del conteo (book_at_count): así las ventas ocurridas durante el
        // conteo se conservan en vez de borrarse por un set absoluto.
        const baseline = count.freeze_movements
          ? expected
          : it.book_at_count != null
            ? Number(it.book_at_count)
            : expected;
        const newQty = count.freeze_movements
          ? finalQty
          : +(qtyBefore + (finalQty - baseline)).toFixed(3);
        const appliedDelta = +(newQty - qtyBefore).toFixed(3);
        if (appliedDelta === 0) continue;

        // El saldo resultante no puede quedar por debajo de lo reservado (viola CHECK
        // quantity >= reserved). Lo dejamos pendiente para revisión manual.
        if (newQty < reservedBefore) {
          skippedReserved.push(it.product_id);
          await trx('commercial.inventory_count_items')
            .where({ id: it.id })
            .update({
              status: 'discrepancy',
              notes: `Saldo resultante ${newQty} < reservado ${reservedBefore}; ajuste bloqueado, requiere liberar reservas.`,
              updated_at: trx.fn.now(),
            });
          continue;
        }

        if (stockRow) {
          await trx('commercial.stock')
            .where({ id: stockRow.id })
            .update({ quantity: newQty, updated_at: trx.fn.now(), updated_by: uid });
        } else {
          await trx('commercial.stock').insert({
            tenant_id: trx.raw('public.current_tenant_id()'),
            warehouse_id: count.warehouse_id,
            product_id: it.product_id,
            quantity: newQty,
            reserved_quantity: 0,
            updated_by: uid,
          });
        }

        await trx('commercial.stock_movements').insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          warehouse_id: count.warehouse_id,
          product_id: it.product_id,
          movement_type: 'adjust',
          quantity: Math.abs(appliedDelta),
          quantity_before: qtyBefore,
          quantity_after: newQty,
          reference_type: 'inventory_count',
          reference_id: countId,
          reason_code: it.reason_code || null,
          notes: `Inventario físico ${count.folio}. ${it.notes || ''}`.trim(),
          created_by: uid,
        });
        const unitCost = costMap.get(it.product_id) ?? null;
        if (unitCost === null) sinCosto++;
        await trx('commercial.inventory_count_items').where({ id: it.id }).update({ unit_cost: unitCost });
        netVarValue += appliedDelta * (unitCost ?? 0);
        absVarValue += Math.abs(appliedDelta) * (unitCost ?? 0);
        adjusted++;
        totalDelta = +(totalDelta + appliedDelta).toFixed(3);
      }

      if (skippedReserved.length) {
        // En modo inventory skippedReserved trae SKUs; en commercial, product_ids
        // (uuid) que resolvemos a SKU. No mezclar (evita 22P02 al buscar por id).
        let label = skippedReserved.join(', ');
        if (!isInv) {
          const skus = await trx('public.products').whereIn('id', skippedReserved).pluck('sku');
          if (skus.filter(Boolean).length) label = skus.filter(Boolean).join(', ');
        }
        throw new ConflictException(
          `${skippedReserved.length} SKU(s) con saldo resultante < reservado (${label}): libera las reservas (pedidos) antes de reconciliar.`,
        );
      }

      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'reconciled', actor: uid, nombre: `El folio ${count.folio}`,
        set: {
          reconciled_at: trx.fn.now(),
          reconciled_by: uid,
          closed_at: trx.fn.now(),
          net_variance_value: +netVarValue.toFixed(2),
          variance_value_abs: +absVarValue.toFixed(2),
          updated_at: trx.fn.now(),
          updated_by: uid,
        },
      });

      // `[ICR.SEG.1.0]` Los recuentos que nadie hizo se cancelan con el cierre.
      const recuentosCancelados = await cancelarRecuentosVivos(trx, countId, MOTIVO_FOLIO_CERRADO, uid);
      if (recuentosCancelados) this.logger.log(`[ICR.SEG.1.0] Folio ${count.folio}: ${recuentosCancelados} recuentos vivos cancelados al cerrar.`);
      this.logger.log(
        `Folio ${count.folio} reconciliado: ${adjusted} ajustes, delta neto ${totalDelta} (${items.length} ítems, ${Date.now() - t0}ms).`,
      );
      return {
        status: 'reconciled',
        folio: count.folio,
        items_adjusted: adjusted,
        net_delta: totalDelta,
        net_variance_value: +netVarValue.toFixed(2),
        /** [KE.3] Renglones ajustados que NO se pudieron valuar (ningun ERP ni el catalogo dan
         *  costo): su `unit_cost` queda NULL y NO suman a la merma. Sin este conteo, una merma
         *  de $0 se lee como "no hubo merma" en vez de "no se pudo medir". */
        items_sin_costo: sinCosto,
        costo_resolver: 'analytics.v_erp_unit_cost',
      };
    });
  }

  /**
   * Dias sin un solo escaneo tras los cuales un folio se considera ABANDONADO.
   *
   * Es el umbral que separa "nadie lo esta trabajando" de "hay gente contando ahora".
   * Un conteo real se hace en horas o en un par de dias; el que motivo esta regla
   * (`INV-2026-00009`) llevaba **67 dias sin escaneos y 3 articulos contados de 2,094**.
   */
  static readonly DIAS_ABANDONADO = 7;

  /**
   * **¿Este folio está abandonado?** Pura a propósito: es la regla que decide si alguien
   * sin la llave de reconciliar puede tirarlo, así que tiene que poder probarse con
   * fechas y sin base de datos (mismo criterio que `ReceivingAuditorService.computeVerdict`).
   *
   * `ultimoMovimiento` es el último escaneo del folio; cuando no hubo ninguno, el llamador
   * pasa la fecha de apertura — un folio abierto hoy y todavía vacío es trabajo por empezar,
   * no basura. Una fecha ausente o ilegible devuelve **false**: ante la duda no se deja
   * cancelar, que es el lado seguro (el dueño del conteo siempre puede).
   */
  static estaAbandonado(ultimoMovimiento: Date | string | null | undefined, ahora = Date.now()): boolean {
    if (!ultimoMovimiento) return false;
    const t = new Date(ultimoMovimiento).getTime();
    if (Number.isNaN(t)) return false;
    return ahora - t >= InventoryCountService.DIAS_ABANDONADO * 86400000;
  }

  /**
   * `[ICR.T0]` Largo mínimo del motivo escrito de «avanzar igual» (fase con productos sin contar).
   * Sólo lo manda el detalle del folio, que pide lo mismo.
   */
  static readonly MOTIVO_MINIMO_AVANCE = 10;
  /**
   * `[ICR.T0]` Largo mínimo del motivo de cancelar. ⚠️ Es 4 y no 10 a propósito: el Andén
   * (`anden-congelado.component.ts`) ya cancela pidiendo **≥ 4** y está desplegado; exigir más acá
   * le rechazaría motivos que hoy acepta. El detalle del folio pide 10 de su lado.
   */
  static readonly MOTIVO_MINIMO_CANCELAR = 4;
  static readonly MOTIVO_MAXIMO = 500;

  /**
   * `[ICR.T0]` **El motivo de saltarse una regla se ESCRIBE, o no se salta.** Pura a propósito
   * (se prueba sin base). Rechaza con 400 lo vacío, lo corto y lo desmedido.
   *
   * ⚠️ Se mide con `trim().length` SIN juntar los espacios de en medio: es exactamente como lo
   * mide el Andén (`anden-congelado.component.ts`), así que lo que una pantalla deja pasar el
   * servidor no lo rechaza. Los saltos de línea se cambian por un espacio, uno por uno (el largo
   * no cambia): el motivo vive en UNA línea de `notes`.
   */
  static motivoEscrito(motivo: unknown, minimo: number, para: string): string {
    const m = typeof motivo === 'string' ? motivo.trim().replace(/[\r\n\t]/g, ' ') : '';
    if (m.length < minimo)
      throw new BadRequestException(
        `Escribe el motivo para ${para} (al menos ${minimo} caracteres): queda guardado en el folio.`,
      );
    if (m.length > InventoryCountService.MOTIVO_MAXIMO)
      throw new BadRequestException(`El motivo pasa de ${InventoryCountService.MOTIVO_MAXIMO} caracteres.`);
    return m;
  }

  /**
   * Cancelar = ABANDONAR el folio. No ajusta stock (eso es `reconcile`).
   *
   * `soloSiEstaAbandonado` lo manda el controller cuando quien llama tiene la llave
   * acotada (`CANCELAR_CONTEO`) y NO la de reconciliar. Es lo que vuelve segura esa
   * llave: el del Anden puede destrabar un conteo que nadie toca hace una semana,
   * pero NO puede tirar el trabajo de un equipo que esta contando ahora mismo.
   * Quien tiene `RECONCILIAR` cancela sin restriccion, igual que siempre.
   *
   * ⭐ `[ICR.T0]` El motivo es OBLIGATORIO para todos, no sólo para la llave acotada: el flujo
   * documentado dice «con el motivo registrado» y el detalle del folio cancelaba sin mandar
   * ninguno. ⭐ `[ICR.R3d]` (D26) Queda en el historial de estados del folio, con quién y cuándo; ya no
   * en `notes` (los folios cancelados antes del 2026-12-15 conservan ahí su línea `[Cancelado] …`).
   */
  async cancel(
    countId: string,
    reason?: string,
    opts?: { soloSiEstaAbandonado?: boolean },
  ): Promise<{ status: string; folio: string }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const acotado = opts?.soloSiEstaAbandonado === true;
    const motivo = InventoryCountService.motivoEscrito(
      reason,
      InventoryCountService.MOTIVO_MINIMO_CANCELAR,
      'cancelar el folio',
    );
    return this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts')
        .where({ id: countId })
        .forUpdate()
        .first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (count.status === 'reconciled')
        throw new ConflictException('No se puede cancelar un folio reconciliado.');
      // `[ICR.T0]` Cancelar dos veces no es un no-op: repetía «Cancelado: …» en las notas y movía
      // `closed_at`, que es la fecha en que de verdad se abandonó.
      if (count.status === 'cancelled')
        throw new ConflictException(`El folio ${count.folio} ya está cancelado.`);

      if (acotado) {
        const { rows } = await trx.raw(
          `SELECT max(GREATEST(i.counted_at_1, i.counted_at_2, i.counted_at_3)) AS ultimo
             FROM commercial.inventory_count_items i
            WHERE i.count_id = ? AND i.tenant_id = ?`,
          [countId, count.tenant_id],
        );
        // Sin ningun escaneo, la referencia es la apertura del folio: uno abierto hoy y
        // todavia vacio es trabajo por empezar, no basura.
        const desde = rows?.[0]?.ultimo ?? count.created_at;
        if (!InventoryCountService.estaAbandonado(desde)) {
          throw new ConflictException(
            `El folio ${count.folio} tuvo movimiento hace menos de ${InventoryCountService.DIAS_ABANDONADO} días: ` +
            'parece un conteo en curso. Sólo quien reconcilia puede cancelarlo.',
          );
        }
      }
      // ⭐ `[ICR.R3d]` (D26) Quién, cuándo y por qué quedan en el historial de estados (`cambiarEstado` →
      // `analytics.state_transitions`), que es lo que lee el detalle. Ya no se pegan como texto a `notes`:
      // el motivo vivía dos veces y la copia de texto no tiene dueño. Los folios cancelados antes del
      // historial conservan su línea `[Cancelado] …` y la pantalla la usa de respaldo (D28: sin relleno).
      const quien = this.tenantCtx.get()?.username || 'sin usuario';
      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'cancelled', actor: this.userId() ?? quien, reason: motivo, nombre: `El folio ${count.folio}`,
        set: {
          closed_at: trx.fn.now(),
          updated_at: trx.fn.now(),
          updated_by: this.userId(),
        },
      });
      // `[ICR.SEG.1.0]` Cancelar el folio cancela sus recuentos vivos: nadie los va a hacer.
      const recuentosCancelados = await cancelarRecuentosVivos(trx, countId, MOTIVO_FOLIO_CANCELADO, this.userId() ?? null);
      if (recuentosCancelados) this.logger.log(`[ICR.SEG.1.0] Folio ${count.folio}: ${recuentosCancelados} recuentos vivos cancelados al cancelar.`);
      return { status: 'cancelled', folio: count.folio };
    });
  }

  /**
   * Export del ajuste de un folio reconciliado al formato del ERP Kepler.
   *
   * Mapea las varianzas a documentos de inventario Kepler:
   *   variance < 0 (merma)    → InvOut (nature N, dirección D)
   *   variance > 0 (sobrante) → InvIn  (nature N, dirección A)
   * (alternativamente un único PhysInv con la cantidad contada).
   *
   * NO escribe en Kepler (es el ERP de producción; estructura kdm1 de 200 cols,
   * folio/sequencing/triggers propios). Devuelve el documento para importar o
   * capturar en Kepler. La sucursal sale del código del almacén (KEPLER-NN → NN).
   */
  /**
   * [IC.7] Confirmar que el archivo YA se capturó en Kepler.
   *
   * ⚠️ Lo declara una PERSONA: no tenemos forma de comprobar contra el ERP que el documento
   * entró. Por eso queda firmado con usuario y hora — un acuse anónimo no deja a quién
   * preguntarle cuando el conteo siguiente vuelva a encontrar la misma diferencia.
   */
  async keplerExportAck(countId: string, body: { kepler_folio?: string; notas?: string }) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; el acuse tiene que ir firmado.');
    return this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts').where({ id: countId }).first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      if (count.es_prueba === true) throw new ConflictException(cuerpoFolioDePrueba(count.folio));
      if (count.status !== 'reconciled')
        throw new ConflictException('Sólo se acusa un folio reconciliado.');

      const [row] = await trx('commercial.inventory_kepler_exports')
        .insert({
          tenant_id: count.tenant_id,
          count_id: countId,
          estado: 'capturado',
          capturado_at: trx.fn.now(),
          capturado_por: uid,
          kepler_folio: body.kepler_folio || null,
          notas: body.notas || null,
          exportado_por: uid,
        })
        .onConflict(trx.raw(`(tenant_id, count_id) WHERE estado <> 'descartado'`))
        .merge({
          estado: 'capturado',
          capturado_at: trx.fn.now(),
          capturado_por: uid,
          kepler_folio: body.kepler_folio || null,
          notas: body.notas || null,
          updated_at: trx.fn.now(),
        })
        .returning('*');
      this.logger.log(`Folio ${count.folio}: acuse de captura en Kepler por ${uid}.`);
      return row;
    });
  }

  /** [IC.7] Estado del archivo. `sin_emitir` NO es `capturado`: son cosas distintas. */
  async keplerExportStatus(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const row = await trx('commercial.inventory_kepler_exports')
        .where({ count_id: countId })
        .whereNot('estado', 'descartado')
        .first();
      if (!row) {
        return {
          estado: 'sin_emitir',
          // Declararlo explícitamente: un folio reconciliado sin archivo emitido se ve
          // cerrado de nuestro lado y NO lo está del lado del ERP.
          advertencia: 'El ajuste no salió a Kepler. El ERP sigue con su saldo anterior.',
        };
      }
      return row;
    });
  }

  async keplerAdjustmentExport(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      const count = await trx('commercial.inventory_counts as c')
        .leftJoin('commercial.warehouses as w', 'w.id', 'c.warehouse_id')
        .where('c.id', countId)
        .select('c.*', 'w.code as warehouse_code', 'w.kepler_code')
        .first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      // ⛔ `[ICR.Z.PRUEBA]` Un folio de prueba no sale a Kepler, por ningún camino.
      if (count.es_prueba === true) throw new ConflictException(cuerpoFolioDePrueba(count.folio));
      if (count.status !== 'reconciled')
        throw new ConflictException('Solo se exporta un folio reconciliado.');

      // ⛔ `[ICR.M12]` La sucursal de Kepler sale de `warehouses.kepler_code`, **no de parsear
      // el código del almacén**. Lo que había era `/^KEPLER-(\w+)$/` sobre `w.code`, y medido en
      // prod el 2026-11-27 **ninguno de los 28 almacenes empieza con `KEPLER-`**: los códigos
      // son `00`…`08`, `MD-32`, `RUTA-21`… O sea que `kepler_branch` venía **null siempre**, en
      // todos los folios de todas las sucursales. Para Yurécuaro el valor correcto es `04`.
      const branch = count.kepler_code || null;

      const items = await trx('commercial.inventory_count_items as i')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        .leftJoin('inventory.products as ip', 'ip.sku', 'i.product_sku')
        // [KE.3] mismo resolvedor unico; `i.unit_cost` (congelado) sigue mandando cuando existe.
        .leftJoin('analytics.v_erp_unit_cost as uc', function () {
          this.on('uc.tenant_id', '=', 'i.tenant_id')
            .andOn('uc.product_id', '=', 'i.product_id')
            .andOnVal('uc.warehouse_id', '=', count.warehouse_id);
        })
        .where('i.count_id', countId)
        .whereRaw('COALESCE(i.variance, 0) <> 0')
        .select(
          trx.raw('COALESCE(p.sku, i.product_sku) AS sku'),
          trx.raw('COALESCE(p.nombre, ip.nombre) AS product_name'),
          trx.raw('COALESCE(p.unit_sale, ip.unidad_venta) AS unit_sale'),
          trx.raw('COALESCE(i.unit_cost, uc.costo_unitario, ip.venta_valor_costo_anual / NULLIF(ip.venta_unidad_anual, 0), 0) AS cost_base'),
          'i.expected_qty', 'i.final_qty', 'i.variance',
        );

      let mermaValue = 0, sobranteValue = 0;
      const lines = items.map((it: any) => {
        const variance = Number(it.variance);
        const cost = Number(it.cost_base) || 0;
        const value = +(Math.abs(variance) * cost).toFixed(2);
        if (variance < 0) mermaValue += value; else sobranteValue += value;
        return {
          sku: it.sku,
          product_name: it.product_name,
          unit: it.unit_sale || 'PZA',
          counted_qty: Number(it.final_qty),
          expected_qty: Number(it.expected_qty),
          variance,
          // ⛔ `[ICR.M12]` Los documentos de Kepler se LEEN del catálogo, no se inventan en
          // inglés. `InvIn`/`InvOut` no existen en el ERP: quien recibiera este archivo no
          // tendría qué capturar. Medido en `kepler_ods.kdmm` el 2026-11-27, en las 9
          // sucursales: un faltante es una **salida** (`N-D-30`) y un sobrante una **entrada**
          // (`N-A-30`), que son los dos que mueven existencia (`c8='S'`).
          kepler_doc: variance < 0 ? 'N-D-30' : 'N-A-30',
          kepler_doc_name:
            variance < 0 ? 'Salida inventario físico' : 'Entrada Inventario físico',
          adjust_qty: Math.abs(variance),
          unit_cost: cost,
          line_value: value,
        };
      });

      return {
        folio: count.folio,
        kepler_branch: branch,
        warehouse_code: count.warehouse_code,
        date: count.reconciled_at,
        /**
         * `[ICR.M12]` Los tres documentos reales del inventario físico en Kepler, tal como los
         * nombra `kepler_ods.kdmm` (medido el 2026-11-27, iguales en las 9 sucursales).
         *
         * ⚠️ `N-A-45` tiene `c8 = 'N'`: **no mueve existencia**, es la captura. Los que la
         * mueven son `N-A-30` y `N-D-30` (`c8 = 'S'`). Se listan los tres porque quien captura
         * del otro lado necesita saber cuál es cuál; esta exportación **no escribe en el ERP**.
         */
        kepler_docs: [
          { doc: 'N-A-45', nombre: 'Captura inventario físico', afecta_inventario: false },
          { doc: 'N-A-30', nombre: 'Entrada Inventario físico', afecta_inventario: true },
          { doc: 'N-D-30', nombre: 'Salida inventario físico', afecta_inventario: true },
        ],
        lines,
        summary: {
          total_lines: lines.length,
          merma_value: +mermaValue.toFixed(2),
          sobrante_value: +sobranteValue.toFixed(2),
          net_value: +(sobranteValue - mermaValue).toFixed(2),
        },
        note: 'Para importar/capturar en Kepler. No se escribe en el ERP automáticamente.',
      };
    });
  }

  private async getCountOrThrow(trx: any, countId: string) {
    const count = await trx('commercial.inventory_counts')
      .where({ id: countId })
      .first();
    if (!count) throw new NotFoundException('Folio no encontrado');
    return count;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Integridad: bitácora de interrupciones del contador. (CONTAR escribe,
  // SUPERVISAR lee). Auditoría — no bloquea el conteo.
  // ─────────────────────────────────────────────────────────────────────────
  async recordInterruption(
    countId: string,
    dto: { left_at: string; returned_at?: string; duration_seconds?: number; source?: string },
  ) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    if (!dto?.left_at) throw new BadRequestException('left_at requerido');
    const result = await this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      // Solo tiene sentido auditar mientras el folio está vivo.
      if (!['open', 'counting', 'review'].includes(count.status)) {
        return { recorded: false, reason: 'folio no activo' };
      }
      const ctx = this.tenantCtx.get();
      const [row] = await trx('commercial.inventory_count_interruptions')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          user_id: ctx?.userId ?? null,
          username: ctx?.username ?? null,
          left_at: new Date(dto.left_at),
          returned_at: dto.returned_at ? new Date(dto.returned_at) : null,
          duration_seconds:
            dto.duration_seconds != null ? Math.max(0, Math.round(dto.duration_seconds)) : null,
          source: dto.source === 'appstate' ? 'appstate' : 'visibility',
        })
        .returning(['id']);
      return { recorded: true, id: row.id };
    });
    if (result?.recorded) {
      this.emitMonitor(countId, {
        type: 'interruption',
        username: this.tenantCtx.get()?.username ?? null,
        seconds: dto.duration_seconds ?? null,
      });
    }
    return result;
  }

  /** Timeline de interrupciones del folio + resumen por contador. (SUPERVISAR) */
  async listInterruptions(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      await this.getCountOrThrow(trx, countId);
      const events = await trx('commercial.inventory_count_interruptions')
        .where({ count_id: countId })
        .orderBy('left_at', 'desc')
        .select('id', 'user_id', 'username', 'left_at', 'returned_at', 'duration_seconds', 'source');

      const byUser = new Map<
        string,
        { user_id: string; username: string | null; count: number; total_seconds: number; max_seconds: number }
      >();
      for (const e of events) {
        const key = e.user_id || 'unknown';
        const agg = byUser.get(key) || {
          user_id: e.user_id,
          username: e.username,
          count: 0,
          total_seconds: 0,
          max_seconds: 0,
        };
        agg.count += 1;
        const s = e.duration_seconds || 0;
        agg.total_seconds += s;
        agg.max_seconds = Math.max(agg.max_seconds, s);
        byUser.set(key, agg);
      }
      return { events, by_user: Array.from(byUser.values()) };
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Sesiones de jornada por contador (Fase I.6) + avance de fase estricta.
  // ─────────────────────────────────────────────────────────────────────────

  /** El contador abre su jornada de conteo (modo foco en el front). (CONTAR) */
  async startSession(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const result = await this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const uid = this.userId();
      if (['reconciled', 'cancelled'].includes(count.status))
        throw new ConflictException('El folio está cerrado.');

      const counters = await trx('commercial.inventory_count_assignments')
        .where({ count_id: countId, assignment_role: 'counter' })
        .select('user_id');
      // ⛔ `[ICR.13+13.E14]` En un 13+13 sin contadores nadie inicia sesión de conteo: no hay «modo abierto».
      if ((counters.length || es1313(count)) && !counters.some((a) => a.user_id === uid))
        throw new ForbiddenException('No estás asignado como contador de este folio.');

      const pass = Number(count.current_pass) || 1;
      const ctx = this.tenantCtx.get();
      await trx('commercial.inventory_count_sessions')
        .insert({
          tenant_id: trx.raw('public.current_tenant_id()'),
          count_id: countId,
          user_id: uid,
          username: ctx?.username ?? null,
          pass,
          started_at: trx.fn.now(),
          status: 'active',
        })
        .onConflict(['tenant_id', 'count_id', 'user_id', 'pass'])
        .merge({ finished_at: null, status: 'active' });

      return { ok: true, current_pass: pass, status: 'counting' };
    });
    this.emitMonitor(countId, {
      type: 'session',
      action: 'start',
      username: this.tenantCtx.get()?.username ?? null,
      pass: result.current_pass,
    });
    return result;
  }

  /** El contador cierra su jornada (botón Terminar). (CONTAR) */
  async finishSession(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const result = await this.tk.run(async (trx) => {
      const count = await this.getCountOrThrow(trx, countId);
      const uid = this.userId();
      const pass = Number(count.current_pass) || 1;
      const n = await trx('commercial.inventory_count_sessions')
        .where({ count_id: countId, user_id: uid, pass })
        .update({ finished_at: trx.fn.now(), status: 'finished' });
      return { ok: n > 0, pass };
    });
    this.emitMonitor(countId, {
      type: 'session',
      action: 'finish',
      username: this.tenantCtx.get()?.username ?? null,
      pass: result.pass,
    });
    return result;
  }

  /**
   * Avanza la fase del folio. Solo si la pasada actual está 100% cubierta.
   *   fase 1 (con doble conteo) → fase 2
   *   última pasada            → review (el supervisor calcula discrepancias)
   * (SUPERVISAR)
   */
  async advancePass(
    countId: string,
    opciones?: { forzar?: boolean; motivo?: string; desde_fase?: number },
  ): Promise<{ current_pass: number; status: string; next: string }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    // ⛔ `[ICR.T0]` Forzar sin motivo escrito se rechaza ANTES de tocar el folio: el body era sólo
    // `{forzar}` y el salto quedaba en un `logger.warn` que nadie lee.
    const motivoForzar = opciones?.forzar
      ? InventoryCountService.motivoEscrito(
          opciones.motivo,
          InventoryCountService.MOTIVO_MINIMO_AVANCE,
          'avanzar con productos sin contar',
        )
      : null;
    const desdeFase = opciones?.desde_fase;
    if (desdeFase != null && !(Number.isInteger(desdeFase) && desdeFase >= 1))
      throw new BadRequestException('desde_fase inválida');
    const result = await this.tk.run(async (trx) => {
      /*
        ⛔ `[ICR.T0]` La fila del folio va con `FOR UPDATE`: dos supervisores que aprietan a la vez
        se forman, en vez de leer los dos la misma fase y escribir los dos.

        ⚠️ El candado SOLO no alcanza: el segundo, al soltarse, relee el folio YA en fase 2 y lo
        avanzaría otra vez —a revisión, con otra línea «[Avance forzado]»—. Por eso la pantalla
        manda `desde_fase` (la fase que estaba viendo) y si el folio ya no está ahí se responde 409
        en vez de avanzar una fase que nadie decidió.
      */
      const count = await trx('commercial.inventory_counts').where({ id: countId }).forUpdate().first();
      if (!count) throw new NotFoundException('Folio no encontrado');
      // ⛔ `[ICR.13+13.O5]` (D1) Un 13+13 tiene UNA vuelta: no hay a dónde avanzar, ni forzando.
      negarEn1313(count, 'avanzar de vuelta');
      if (count.status !== 'counting')
        throw new ConflictException(`El folio está en '${count.status}'; no admite avanzar de fase.`);
      const pass = Number(count.current_pass) || 1;
      if (desdeFase != null && desdeFase !== pass)
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          code: 'FASE_YA_AVANZO',
          current_pass: pass,
          message: `El folio ya está en la fase ${pass}: alguien avanzó mientras tanto. Recarga antes de decidir.`,
        });

      /*
        ⛔⛔ `[ICR.UI.1]` + etapa 5 del plan: **sin acta de cobertura, un folio TOTAL no pasa a
        revisión.** Va ANTES de mirar los faltantes a propósito: `forzar` (con su motivo) mueve la
        fase por encima de lo no contado, pero NUNCA por encima del acta — el acta es la prueba de
        que no se saltó nada, y sin ella el cero borraría mercancía que existe. Se firma en
        `POST :id/gate/sign`, sólo con la compuerta verde en ese instante. Tabla ausente (falta la
        migración) = no firmada: se dice, no se deja pasar. El paso 1→2 del doble conteo no la pide.
      */
      const aRevision = !(pass === 1 && count.blind_double_count);
      if (aRevision && count.type === 'full') {
        const firmada = await actaDeCoberturaFirmada(trx, countId, pass);
        if (firmada !== true)
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'ACTA_DE_COBERTURA_SIN_FIRMAR',
            fase: pass,
            message:
              firmada === null
                ? 'No se puede pasar a revisión: falta la migración del acta de cobertura (20261202000427).'
                : `Falta firmar el acta de cobertura de la vuelta ${pass}: el folio total no pasa a revisión sin ella, ni forzando.`,
          });
      }
      const col = pass >= 2 ? 'count_2' : 'count_1';

      /*
        ⭐⭐ `[ICR.Z1.24]` **Cuadre a cero: la vuelta se termina por ANAQUELES cerrados.** Lo que nadie
        encontró pasa a cero (y la compuerta pide su recuento antes del acta), así que «faltan N
        productos por contar» no aplica: frenaba el paso a la vuelta 2 de un folio con todos sus
        anaqueles cerrados (Edgar, prueba de campo 2-dic, INV-2026-00020: 3 de 3 cerrados, 34 de
        143 productos sin encontrar). Lo que sí frena: un anaquel sin cerrar.
      */
      if (esCuadreACero(count)) {
        const r = await anaquelesSinCerrar(trx, countId, pass);
        if ((r.total === 0 || r.abiertos.length > 0) && !motivoForzar) {
          const muestra = r.abiertos.slice(0, 25).map((codigo) => ({ sku: null, nombre: `Anaquel ${codigo} sin cerrar`, rack: codigo, tramos: 0 }));
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'FASE_INCOMPLETA',
            fase: pass,
            total_sin_contar: r.abiertos.length,
            faltantes: muestra,
            mostrados: muestra.length,
            message: r.total === 0
              ? `Vuelta ${pass}: todavía no se ha repartido ningún anaquel.`
              : `Vuelta ${pass}: faltan ${r.abiertos.length} anaquel(es) por cerrar: ${r.abiertos.slice(0, 10).join(', ')}${r.abiertos.length > 10 ? ', …' : ''}.`,
          });
        }
        if (motivoForzar && r.abiertos.length > 0) {
          const quien = this.tenantCtx.get()?.username || this.userId() || 'sin usuario';
          await trx('commercial.inventory_counts').where({ id: countId }).update({
            notes: trx.raw(
              `concat_ws(chr(10), NULLIF(notes, ''), ?::text || to_char(now() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') || ?::text)`,
              [`[Avance forzado] Vuelta ${pass} con ${r.abiertos.length} anaquel(es) sin cerrar (${r.abiertos.slice(0, 10).join(', ')}) · ${quien} · `, ` · Motivo: ${motivoForzar}`],
            ),
            updated_at: trx.fn.now(),
            updated_by: this.userId(),
          });
        }
      }

      /*
        ⭐⭐ `[ICR.M38]`
 **«Faltan 12» no sirve si no se puede llegar a esos 12.**

        Edgar, cerrando el ensayo: *«no deja cerrar porque marca que faltan productos, pero
        dejemos cerrar con advertencia, o que diga dónde están los productos o lo que falta»*.

        Esto decía el número y nada más. Quien supervisa quedaba con un folio trabado y sin
        forma de saber **cuáles** ni **en qué anaquel** — con 61 renglones se recorre a ojo;
        con los 2,143 de un conteo total, no.

        Ahora el 403 lleva la LISTA: SKU, nombre y el anaquel donde el catálogo dice que vive,
        para poder mandar a alguien a contarlos. Se topa en 25 y el error dice el total, porque
        un mensaje de error que crece sin límite deja de leerse.
      */
      /*
        ⛔ `[ICR.T0]` La ubicación sale del CATÁLOGO REAL (`v_product_bin_location`, la misma
        `UBICACION_DEL_PRODUCTO` que usan `listItems` y `counterCatalog`), no de
        `items.aisle_id`: ése nace NULL desde T0 (era del catálogo muerto) y la lista habría dicho
        «sin anaquel» en TODOS los renglones. Si un producto está en varios pasillos se listan
        todos sus códigos; si de verdad no tiene ubicación, se dice.
      */
      const faltantes = esCuadreACero(count) ? [] : await trx('commercial.inventory_count_items as i')
        .leftJoin('public.products as p', 'p.id', 'i.product_id')
        .joinRaw(`LEFT JOIN LATERAL (${UBICACION_DEL_PRODUCTO} AND v.product_id = i.product_id) ub ON TRUE`, [
          count.warehouse_id,
        ])
        .where('i.count_id', countId)
        .whereNull(`i.${col}`)
        .select(
          trx.raw('COALESCE(p.sku, i.product_sku) AS sku'),
          trx.raw('p.nombre AS nombre'),
          trx.raw('ub.codigos AS ubicacion'),
          trx.raw('COALESCE(ub.tramos, 0) AS tramos'),
          trx.raw('(i.product_id IS NULL) AS sin_producto'),
        )
        .orderByRaw('ub.tramo ASC NULLS LAST, 1')
        .limit(26);
      const uncounted = faltantes.length;
      if (uncounted > 0) {
        const TOPE = 25;
        const muestra = (
          faltantes as { sku: string | null; nombre: string | null; ubicacion: string | null; tramos: number; sin_producto: boolean }[]
        )
          .slice(0, TOPE)
          .map((f) => ({
            sku: f.sku,
            nombre: f.nombre,
            // `rack` conserva el nombre del campo que la pantalla ya pinta; ahora trae los
            // códigos reales de ubicación (varios si el producto está en varios lugares).
            rack: f.ubicacion ?? (f.sin_producto ? 'sin ubicación (producto sin ficha)' : 'sin ubicación'),
            tramos: Number(f.tramos) || 0,
          }));
        const [{ n: totalReal }] = await trx('commercial.inventory_count_items')
          .where({ count_id: countId })
          .whereNull(col)
          .count('* as n');
        const total = Number(totalReal) || uncounted;

        /*
          ⭐ Y se puede avanzar IGUAL, a propósito y con el motivo escrito. No afloja el
          dinero: `reconcile` sigue frenado por su propia compuerta mientras haya un renglón
          sin valor final (`bloqueosParaReconciliar`), así que forzar acá mueve la FASE, nunca
          el ajuste de existencias. Lo que se gana es que un folio no quede trabado toda la
          noche por tres productos que ya nadie va a ir a buscar; lo que no se pierde es que
          esos tres sigan declarados como no contados y haya que resolverlos uno por uno.
        */
        if (!motivoForzar) {
          throw new ConflictException({
            statusCode: 409,
            error: 'Conflict',
            code: 'FASE_INCOMPLETA',
            // `[ICR.T0]` La fase a la que se refiere ESTA lista: la pantalla la devuelve como
            // `desde_fase` si decide avanzar igual, aunque mientras tanto se haya recargado.
            fase: pass,
            total_sin_contar: total,
            faltantes: muestra,
            mostrados: muestra.length,
            message:
              `Fase ${pass} incompleta: faltan ${total} producto(s) por contar` +
              (total > TOPE ? ` (se listan los primeros ${TOPE})` : '') +
              '. Puedes avanzar de todos modos: quedarán declarados como NO CONTADOS y habrá ' +
              'que resolverlos uno por uno antes de reconciliar.',
          });
        }
        /*
          ⭐ `[ICR.T0]` El salto queda ESCRITO en el folio, con lo que el sistema ya sabe y nadie
          tiene que teclear: quién, cuándo, de qué fase a cuál, cuántos faltaban y en qué pasillos
          (del catálogo real de ubicaciones; «sin ubicación» cuando el producto no tiene ninguna).
          La persona sólo escribe el porqué. Va en `notes` —donde `cancel` ya deja su motivo—,
          una línea por salto que empieza con `[Avance forzado]`, así que se consulta con
          `WHERE notes LIKE '%[Avance forzado]%'` sin migración.
        */
        // Por PASILLO (`tramo` = zona-pasillo, donde se encuentra primero al caminar). Un producto
        // en varios pasillos se cuenta en el primero y se DICE cuántos son así (`en_varios`).
        const porTramo: { tramo: string; n: number; en_varios: number }[] = (
          await trx.raw(
            `SELECT COALESCE(ub.tramo, 'sin ubicación') AS tramo,
                    count(*)::int AS n,
                    (sum(count(*) FILTER (WHERE ub.tramos > 1)) OVER ())::int AS en_varios
               FROM commercial.inventory_count_items i
               LEFT JOIN LATERAL (${UBICACION_DEL_PRODUCTO} AND v.product_id = i.product_id) ub ON TRUE
              WHERE i.count_id = ? AND i.${col} IS NULL
              GROUP BY 1
              ORDER BY 2 DESC, 1
              LIMIT 11`,
            [count.warehouse_id, countId],
          )
        ).rows;
        const TOPE_TRAMOS = 10;
        const enVarios = Number(porTramo[0]?.en_varios) || 0;
        const dondeFaltaban =
          porTramo.slice(0, TOPE_TRAMOS).map((x) => `${x.tramo} ×${x.n}`).join(', ') +
          (porTramo.length > TOPE_TRAMOS ? ', …' : '') +
          (enVarios ? `; ${enVarios} están en más de un pasillo` : '');
        const destino = pass === 1 && count.blind_double_count ? 'fase 2' : 'revisión';
        const quien = this.tenantCtx.get()?.username || this.userId() || 'sin usuario';
        const linea =
          `[Avance forzado] Fase ${pass} → ${destino} con ${total} producto(s) sin contar` +
          ` (faltaban por pasillo: ${dondeFaltaban}) · ${quien} · `;
        await trx('commercial.inventory_counts')
          .where({ id: countId })
          .update({
            notes: trx.raw(
              `concat_ws(chr(10), NULLIF(notes, ''), ?::text || to_char(now() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') || ?::text)`,
              [linea, ` · Motivo: ${motivoForzar}`],
            ),
            updated_at: trx.fn.now(),
            updated_by: this.userId(),
          });
        this.logger.warn(
          `[ICR.M38] folio ${count.folio}: se avanzó de la fase ${pass} A PROPÓSITO con ` +
            `${total} producto(s) sin contar. Motivo: ${motivoForzar}`,
        );
      }

      if (pass === 1 && count.blind_double_count) {
        await trx('commercial.inventory_counts').where({ id: countId }).update({ current_pass: 2 });
        return { current_pass: 2, status: 'counting', next: 'count_pass_2' };
      }
      await cambiarEstado(trx, {
        machine: 'inventory_count', table: 'commercial.inventory_counts', id: countId, to: 'review', actor: this.userId() ?? null, nombre: `El folio ${count.folio}`,
        reason: motivoForzar || null,
      });
      return { current_pass: pass, status: 'review', next: 'review' };
    });

    /*
      ⭐⭐ `[ICR.M15]` **Comparar los conteos NO es una decisión humana, así que no se pide un
      clic.** Edgar, 2026-11-30: *«todo lo más simplificado para el usuario, menos clics
      humanos»*.

      Hasta hoy `computeDiscrepancies` sólo corría al apretar «Calcular discrepancias», y entre
      que el conteo llegaba al 100 % y ese clic la pantalla publicaba **«Discrepancias 0 · Valor
      en riesgo $0» sobre un inventario completo y sin comparar** — un cero que es indistinguible
      de «todo cuadró», que es exactamente el caso en que nadie va a apretar el botón. Además el
      lápiz de resolver no aparecía en ninguna fila, así que la reconciliación no podía avanzar.

      Va FUERA de la transacción de arriba a propósito: `computeDiscrepancies` abre la suya.
      ⚠️ Y si falla, el avance de fase NO se revierte —ya está escrito y es correcto—: se
      registra y el botón manual sigue existiendo como respaldo. Un error comparando no puede
      dejar al folio sin avanzar.
    */
    if (result.next === 'review') {
      try {
        const cmp = await this.computeDiscrepancies(countId);
        // ⛔ `[ICR.T0]` Un cero redondo no se publica: los que no se compararon por la unidad se
        // DICEN, o «0 discrepancias» se leería como «todo cuadró».
        this.logger.log(
          `[ICR.M15] folio ${countId} pasó a revisión: ${cmp.discrepancies} discrepancia(s), ${cmp.resolved} resuelta(s) sola(s), ` +
            `${cmp.sin_equivalencia} sin comparar por unidad sin equivalencia`,
        );
      } catch (e) {
        this.logger.error(
          `[ICR.M15] folio ${countId} avanzó a revisión pero NO se pudieron comparar los conteos: ${(e as Error)?.message}`,
        );
      }
    }

    this.emitMonitor(countId, {
      type: 'phase',
      current_pass: result.current_pass,
      status: result.status,
      next: result.next,
    });
    return result;
  }

  /** Control del supervisor: jornadas de su personal + productividad + interrupciones. (SUPERVISAR) */
  async listSessions(countId: string) {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      await this.getCountOrThrow(trx, countId);
      // `[ICR.UI.17]` Con el NOMBRE de la persona: la pantalla decía «brian_zavala».
      const sessions = await trx('commercial.inventory_count_sessions as s')
        .leftJoin('identity.users as u', 'u.id', 's.user_id')
        .where({ 's.count_id': countId })
        .select('s.*', 'u.nombre as nombre')
        .orderBy([{ column: 's.pass' }, { column: 's.started_at' }]);

      const out = [] as any[];
      for (const s of sessions) {
        // `[ICR.M3]` Igual que en `getProgress`: la jornada de una persona se mide por **sus
        // capturas**, no por `counted_by_N` —que guarda a quien capturó último—. `DISTINCT ON`
        // se queda con la captura VIVA de cada `(renglón, rack)` de esa persona: si se corrigió
        // a sí misma, cuenta la corrección, no las dos.
        const slotDeLaJornada = s.pass >= 2 ? 'count_2' : 'count_1';
        const { rows: aggRows } = await trx.raw(
          `SELECT COUNT(DISTINCT item_id)::int AS items_counted,
                  COALESCE(SUM(q), 0)::numeric AS units_counted
             FROM (
               SELECT DISTINCT ON (item_id, aisle_id) item_id, quantity_native AS q
                 FROM commercial.inventory_count_scan_log
                WHERE count_id = ? AND slot = ? AND applied_by = ?
                  AND quantity_native IS NOT NULL
                ORDER BY item_id, aisle_id, applied_at DESC, scan_uuid DESC
             ) t`,
          [countId, slotDeLaJornada, s.user_id],
        );
        const agg = aggRows[0];
        const [intr] = await trx('commercial.inventory_count_interruptions')
          .where({ count_id: countId, user_id: s.user_id })
          .select(
            trx.raw('COUNT(*)::int AS interruptions'),
            trx.raw('COALESCE(SUM(duration_seconds),0)::int AS interrupt_seconds'),
          );
        out.push({
          ...s,
          items_counted: Number(agg.items_counted),
          units_counted: Number(agg.units_counted),
          interruptions: Number(intr.interruptions),
          interrupt_seconds: Number(intr.interrupt_seconds),
        });
      }
      return out;
    });
  }
}
