import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantContextService, TenantKnexService, todayMx } from '@megadulces/platform-core';
import {
  KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT,
  type AjusteAcuseDto,
  type AjusteComplementoDto,
  type AjusteComplementoRespuesta,
  type AjusteContraajusteDto,
  type AjusteDocumentoCandidato,
  type AjusteDocumento,
  type AjusteEscritorEstado,
  type AjusteExportarRespuesta,
  type AjusteGenerarRespuesta,
  type AjusteLote,
  type AjusteRenglon,
  type AjusteResumen,
  type AjusteSeccion,
  type KeplerInventoryAdjustmentSinkPort,
  type KeplerInventarioResultado,
} from '@megadulces/contracts';
// Sólo se IMPORTAN las definiciones únicas del renglón sin equivalencia (regla 16 / ADR-056).
import { SIN_EQUIVALENCIA, sinEquivalenciaPendiente, cuerpoFolioDePrueba } from '../inventory-count.service';
import { esCuadreACero } from '../cuadre-a-cero';
import { costosDelInventario, RESOLVEDOR_DEL_COSTO, SIN_COSTO_CONFIABLE } from '../costo-del-inventario';
import { METODO_13_13 } from '../trece-mas-trece/metodo';
import { candado13, reconstruir13 } from '../trece-mas-trece/reconciliador';
import { lecturasDelModelo } from '../trece-mas-trece/recuento13.service';
import { unidadBaseDeLaFicha } from './unidad-de-la-ficha';
import { leerEtapaDelCierre } from '../trece-mas-trece/etapa-del-cierre';
import { LISTAS_SEGUIMIENTO } from '../seguimiento/seguimiento';
import { FORMA_SALIDA_Y_ENTRADA, SECCION_PREVENCION, enSalidaYEntrada, type AjusteEnTresDocumentos } from './salida-y-entrada';
import { anteLaRectificacion, cuandoSalioLaRectificacion, leerPrevencionDelAjuste } from './prevencion-del-ajuste';
import { ACCION_YA_AJUSTADO, CLASES_DEL_COMPLEMENTO, SECCION_COMPLEMENTO, calcularComplemento, type ComplementoCalculado, type RenglonParaComplemento } from './complemento';
import {
  DOCUMENTO_NOMBRE,
  calcularAjusteContraFoto,
  csvDelLote,
  entradaDelEscritor,
  huellaDeLote,
  UNIDAD_BASE,
  type AjusteCalculado,
  type LoteCalculado,
  type NegativoFueraEntrada,
  type RenglonFolioEntrada,
} from './ajuste-contra-la-foto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const L = 'commercial.inventory_adjustment_batches';
const R = 'commercial.inventory_adjustment_batch_lines';
/** Variable que, junto con la fila del interruptor, enciende el escritor directo. Nace sin definir. */
export const ENV_ESCRITURA = 'KEPLER_INVENTARIO_ESCRITURA';
export const TIPO_INTERRUPTOR = 'inventario_fisico';

/** Cabecera del folio que el ajuste necesita. */
export interface FolioAjuste {
  id: string;
  tenant_id: string;
  folio: string;
  type: string;
  status: string;
  warehouse_id: string;
  kepler_code: string | null;
  reconciled_by: string | null;
  fecha_corte: string;
  fecha_corte_fuente: 'cut_at' | 'created_at';
  fecha_documento: string;
  siembra_con_negativos: boolean;
  /** `full` + `trimestral` (regla del agente D): manda `adjustment_qty`. */
  cuadre_a_cero: boolean;
  /** Lo fija el cálculo: de dónde sale la cantidad de este folio. */
  fuente_del_ajuste?: 'adjustment_qty' | 'calculo';
  /** `[ICR.Z.PRUEBA]` Folio de prueba por anaqueles: sus lotes se ven marcados y NO salen a Kepler. */
  es_prueba: boolean;
  /** `[ICR.13+13.O15.1]` El método del folio (`dos_vueltas`, `trece_mas_trece`); `null` sin la columna. */
  metodo?: string | null;
  /** `[ICR.8E.34]` Con qué forma cerró: `salida_y_entrada` (sale todo, entra lo contado) o, sin ella, sólo la diferencia. */
  forma?: string | null;
}

/** Un negativo del libro de Kepler (`analytics.v_inventory_count_book`). */
export interface LibroNegativo {
  product_id: string;
  sku: string;
  nombre: string | null;
  libro: number;
}

interface LoteRow {
  id: string;
  tenant_id: string;
  count_id: string;
  folio: string;
  seccion: AjusteSeccion;
  documento: AjusteDocumento;
  estado: AjusteLote['estado'];
  fecha_documento: string | Date;
  huella: string;
  renglones: number;
  cantidad_total: string | number;
  importe_sin_iva: string | number;
  renglones_sin_costo: number;
  via: 'archivo' | 'escritor' | null;
  exportado_at: Date | string | null;
  exportado_por: string | null;
  kepler_folio: string | null;
  acusado_at: Date | string | null;
  acusado_por: string | null;
  contraajuste_de: string | null;
  contraajustado_por_lote: string | null;
  fecha_corte_fuente: 'cut_at' | 'created_at';
  fecha_corte: Date | string;
  libro_fuente: LibroFuente;
  kepler_code: string | null;
  created_at: Date | string;
}

/**
 * De dónde salieron los negativos de un lote: el libro vivo (se congela), el congelado, ninguno o la foto.
 * `al_recontar` (`[ICR.SEG.5]`): el lote del seguimiento, contra lo que Kepler tenía en cada recuento.
 */
export type LibroFuente = 'vivo' | 'congelado' | 'no_medido' | 'foto' | 'al_recontar';

/** Un renglón con el recuento del seguimiento del que salió (`[ICR.SEG.5]`); los del cierre no traen origen. */
type RenglonConOrigen = AjusteRenglon & { recount_id?: string | null };

/**
 * `[ICR.SEG.5]` Lo que el seguimiento manda a su lote: un producto rectificado por Prevención. Las cantidades van en
 * la unidad base de Kepler (`unidad`), las mismas en que se guardaron el recuento y lo que Kepler tenía.
 */
export interface RectificacionAlLote {
  recount_id: string;
  product_id: string | null;
  sku: string;
  nombre: string | null;
  unidad: string;
  kepler_al_recontar: number;
  recuento: number;
  /** `recuento − kepler_al_recontar`, distinto de cero. El signo escoge el documento: + entrada, − salida. */
  rectificacion: number;
}

export const SECCION_SEGUIMIENTO = 'seguimiento' as const;

interface RenglonRow {
  renglon: number;
  product_id: string | null;
  sku: string;
  nombre: string | null;
  unidad: string;
  caso: AjusteRenglon['caso'];
  foto: string | number | null;
  contado: string | number | null;
  libro_al_generar: string | number | null;
  fuente_cantidad: AjusteRenglon['fuente_cantidad'];
  cantidad: string | number;
  costo_unitario: string | number | null;
  costo_fuente: string | null;
  costo_veredicto: string | null;
  importe_sin_iva: string | number | null;
}

const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const iso = (v: Date | string | null): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : String(v));
const fecha = (v: Date | string): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
/** `[ICR.8E.34]` Los documentos con el nombre que tienen en pantalla. */
/** Lo que falta para generar el ajuste se dice en palabras de quien cierra, nunca con el estado de la base. */
const SOLO_TOTAL = 'Este inventario no es de toda la sucursal, y sólo el que la cuenta completa se ajusta en Kepler.';
const SIN_CERRAR = 'El inventario todavía no se cierra. Ciérralo primero y aquí sale su ajuste.';
const productos = (n: number, uno: string, varios: string): string => `${n.toLocaleString('es-MX')} ${n === 1 ? `producto ${uno}` : `productos ${varios}`}`;

const DOCUMENTO_EN_TRES: Readonly<Record<string, string>> = {
  'folio N-D-30': 'Salida de todo el inventario', 'folio N-A-30': 'Entrada de lo contado',
  'prevencion N-D-30': 'Salida de lo que corrigió Prevención', 'prevencion N-A-30': 'Entrada de lo que contó Prevención',
  'negativos_fuera_del_folio N-A-30': 'Negativos fuera del folio',
};
const ordenDeCaptura = (l: { seccion: AjusteSeccion; documento: AjusteDocumento }): number =>
  l.seccion === SECCION_PREVENCION ? (l.documento === 'N-D-30' ? 3 : 4) : l.seccion === 'negativos_fuera_del_folio' ? 2 : l.documento === 'N-D-30' ? 0 : 1;
const vivo = (l: Pick<LoteRow, 'contraajuste_de' | 'estado'>): boolean => l.contraajuste_de == null && l.estado !== 'contraajustado';

/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — **Ajuste y exportación** de un inventario físico TOTAL hacia Kepler.
 *
 * Generar → exportar (archivo, o escritor directo si Edgar lo enciende) → acuse (folio de Kepler y
 * quién lo capturó). «El inventario termina con el último ajuste, no con el último conteo»: hasta el
 * acuse de TODOS los lotes vivos, `terminado` es `false` y la pantalla dice qué falta.
 *
 * ⛔ No toca `commercial.stock` ni `inventory-count.service.ts`; no escribe en Kepler salvo por el
 * escritor directo, que nace APAGADO con dos llaves (fila del interruptor + variable de entorno).
 */
@Injectable()
export class AjusteKeplerService {
  private readonly logger = new Logger(AjusteKeplerService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(KEPLER_INVENTORY_ADJUSTMENT_SINK_PORT)
    private readonly escritor?: KeplerInventoryAdjustmentSinkPort,
  ) {}

  private userId(): string | null {
    return this.tenantCtx.get()?.userId || null;
  }

  // ── Lectura ───────────────────────────────────────────────────────────────────────────────

  /**
   * La cabecera del folio con su FECHA DE CORTE. `cut_at` lo agrega otra pieza de la fase: se lee
   * por `to_jsonb(c)` para que esta consulta funcione con y sin la columna, y si no está se usa la
   * apertura del folio **y se declara** (`fecha_corte_fuente = 'created_at'`).
   */
  protected async leerFolio(trx: Knex.Transaction, countId: string): Promise<FolioAjuste> {
    const { rows } = await trx.raw<{ rows: FolioAjuste[] }>(
      `SELECT c.id, c.tenant_id, c.folio, c.type, c.status, c.warehouse_id, w.kepler_code, c.reconciled_by,
              to_jsonb(c)->>'ritmo' AS ritmo,
              -- [ICR.Z.PRUEBA] por to_jsonb: funciona con y sin la migración 20261202105205.
              COALESCE((to_jsonb(c)->>'es_prueba')::boolean, false) AS es_prueba,
              to_jsonb(c)->>'method' AS metodo, to_jsonb(c)->>'adjustment_form' AS forma,
              to_char(COALESCE((to_jsonb(c)->>'cut_at')::timestamptz, c.created_at) AT TIME ZONE 'UTC',
                      'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS fecha_corte,
              CASE WHEN to_jsonb(c)->>'cut_at' IS NOT NULL THEN 'cut_at' ELSE 'created_at' END AS fecha_corte_fuente,
              to_char((COALESCE((to_jsonb(c)->>'cut_at')::timestamptz, c.created_at) AT TIME ZONE 'America/Mexico_City')::date,
                      'YYYY-MM-DD') AS fecha_documento,
              -- La foto trae negativos si se sembró del libro sin piso (stock_source = 'erp_libro', agente B)
              -- o si de hecho tiene alguno. Entonces manda la foto: un −5 contado en 0 es entrada de 5.
              (c.stock_source = 'erp_libro'
               OR EXISTS (SELECT 1 FROM commercial.inventory_count_items i
                           WHERE i.count_id = c.id AND i.expected_qty < 0)) AS siembra_con_negativos
         FROM commercial.inventory_counts c
         LEFT JOIN commercial.warehouses w ON w.id = c.warehouse_id
        WHERE c.id = ?`, [countId]);
    const f = rows[0] as (FolioAjuste & { ritmo?: string | null }) | undefined;
    if (!f) throw new NotFoundException('Folio no encontrado');
    f.cuadre_a_cero = esCuadreACero({ type: f.type, ritmo: f.ritmo });
    return f;
  }

  /**
   * El libro de Kepler, sólo sus NEGATIVOS, del almacén del folio. `medido: false` si la vista no
   * existe en esta base (se declara; nunca se lee como «no hay negativos»).
   */
  protected async leerLibroNegativo(trx: Knex.Transaction, warehouseId: string): Promise<{ medido: boolean; filas: LibroNegativo[] }> {
    const { rows: hay } = await trx.raw<{ rows: { ok: boolean }[] }>(
      `SELECT to_regclass('analytics.v_inventory_count_book') IS NOT NULL AS ok`);
    if (!hay[0]?.ok) return { medido: false, filas: [] };
    const { rows } = await trx.raw<{ rows: { product_id: string; sku: string; nombre: string | null; libro: string }[] }>(
      `SELECT b.product_id, b.sku, p.nombre, b.qty_stock_units AS libro
         FROM analytics.v_inventory_count_book b
         LEFT JOIN catalog.products p ON p.id = b.product_id
        WHERE b.warehouse_id = ? AND b.qty_stock_units < 0`, [warehouseId]);
    return { medido: true, filas: rows.map((r) => ({ product_id: r.product_id, sku: r.sku, nombre: r.nombre, libro: Number(r.libro) })) };
  }

  /** Costos del resolvedor único (KE.3) para un conjunto de productos del almacén. */
  private async costos(trx: Knex.Transaction, warehouseId: string, productIds: string[]) {
    const m = new Map<string, { costo: number | null; fuente: string | null; veredicto: string | null }>();
    if (!productIds.length) return m;
    // ⭐ `[ICR.Z0.5]` (integración) El costo CONFIABLE de O (`v_inventory_unit_cost`, sólo `usable`). Lo no usable
    // sale sin costo con su veredicto y motivo: «sin costo confiable», no se suma (nunca $0).
    for (const [pid, c] of await costosDelInventario(trx, warehouseId, productIds))
      m.set(pid, c.usable
        ? { costo: c.costo, fuente: `${RESOLVEDOR_DEL_COSTO}${c.fuente ? ` · ${c.fuente}` : ''}`, veredicto: c.veredicto }
        : { costo: null, fuente: null, veredicto: `${SIN_COSTO_CONFIABLE}: ${c.motivo}` });
    return m;
  }

  /**
   * ⭐ El libro de los negativos se CONGELA en la primera generación: después se reusa el que quedó en
   * los renglones. Sin esto, capturar en Kepler la entrada de los negativos los lleva a 0 y el
   * siguiente cálculo «ya no los ve»: generar dos veces no daría lo mismo.
   */
  private async libroCongelado(trx: Knex.Transaction, countId: string): Promise<{ desde: string | null; filas: LibroNegativo[] }> {
    const { rows: lotes } = await trx.raw<{ rows: { desde: Date | string | null }[] }>(
      `SELECT min(created_at) AS desde FROM ${L} WHERE count_id = ? AND libro_fuente IN ('vivo', 'congelado')`, [countId]);
    const desde = iso(lotes[0]?.desde ?? null);
    if (!desde) return { desde: null, filas: [] };
    const { rows } = await trx.raw<{ rows: { product_id: string | null; sku: string; nombre: string | null; libro: string }[] }>(
      `SELECT DISTINCT ON (r.sku) r.product_id, r.sku, r.nombre, r.libro_al_generar AS libro
         FROM ${R} r JOIN ${L} l ON l.id = r.batch_id
        WHERE l.count_id = ? AND l.contraajuste_de IS NULL AND r.libro_al_generar IS NOT NULL
        ORDER BY r.sku, l.created_at`, [countId]);
    return { desde, filas: rows.map((r) => ({ product_id: r.product_id ?? '', sku: r.sku, nombre: r.nombre, libro: Number(r.libro) })) };
  }

  /** Lee todo lo que el cálculo necesita y lo corre. Sólo lectura. */
  /**
   * `[ICR.Z7]` ¿El catálogo de causas (agente D, `commercial.inventory_variance_causes`) ya trae la
   * columna `accion`? Sin ella el filtro «se resuelve capturando el documento» NO se aplica y se declara.
   */
  protected async catalogoConAccion(trx: Knex.Transaction): Promise<boolean> {
    const { rows } = await trx.raw<{ rows: { ok: boolean }[] }>(
      `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = 'commercial' AND table_name = 'inventory_variance_causes'
                         AND column_name = 'accion') AS ok`);
    return !!rows[0]?.ok;
  }

  /** Traspasos en camino al corte, hacia o desde la sucursal: candidatos a explicar «sin capturar». */
  protected async documentosCandidatos(trx: Knex.Transaction, f: FolioAjuste): Promise<AjusteDocumentoCandidato[] | null> {
    const { rows: hay } = await trx.raw<{ rows: { ok: boolean }[] }>(`SELECT to_regclass('analytics.v_inventory_cut_documents') IS NOT NULL AS ok`);
    if (!hay[0]?.ok || !f.kepler_code) return null;
    const { rows } = await trx.raw<{ rows: { tipo: string; serie: string | null; folio: string; clase: string; capturado: string | null; fecha_documento: string | null; contraparte: string | null }[] }>(
      `WITH c AS (SELECT (?::timestamptz AT TIME ZONE 'America/Mexico_City') AS corte)
       SELECT d.doc_type AS tipo, d.serie::text AS serie, d.folio::text AS folio, d.doc_class AS clase,
              to_char(d.captured_at, 'YYYY-MM-DD HH24:MI') AS capturado, to_char(d.document_date, 'YYYY-MM-DD') AS fecha_documento,
              CASE WHEN d.kepler_code = ? THEN d.counterpart_kepler_code ELSE d.kepler_code END AS contraparte
         FROM analytics.v_inventory_cut_documents d, c
        WHERE d.doc_genre = 'U' AND d.doc_nature = 'D' AND d.doc_group = 41 AND d.doc_class = 'traspaso_salida'
          AND (d.counterpart_kepler_code = ? OR d.kepler_code = ?)
          AND d.document_date >= c.corte::date - 90 AND d.captured_at < c.corte
          AND (d.first_receipt_captured_at IS NULL OR d.first_receipt_captured_at >= c.corte)
        ORDER BY d.captured_at DESC LIMIT 200`, [f.fecha_corte, f.kepler_code, f.kepler_code, f.kepler_code]);
    return rows;
  }

  protected async calcular(trx: Knex.Transaction, f: FolioAjuste, releerLibro = false): Promise<{ calc: AjusteCalculado & Partial<Pick<AjusteEnTresDocumentos, 'sin_revisar' | 'sin_revisar_sin_iva' | 'neto_del_cierre_sin_iva'>>; libroMedido: boolean; libroFuente: LibroFuente; filtroPorAccion: boolean }> {
    const filtroPorAccion = await this.catalogoConAccion(trx);
    const causa = filtroPorAccion
      ? `vc.code AS causa, vc.label AS causa_nombre, vc.accion AS accion_causa`
      : `i.reason_code AS causa, NULL::text AS causa_nombre, NULL::text AS accion_causa`;
    const joinCausa = filtroPorAccion
      ? `LEFT JOIN commercial.inventory_variance_causes vc ON vc.tenant_id = i.tenant_id AND vc.code = i.reason_code`
      : '';
    const { rows: items } = await trx.raw<{ rows: {
      product_id: string | null; sku: string; nombre: string | null; unidad: string | null; foto: string | null;
      contado: string | null; no_comparable: boolean; costo_folio: string | null;
      causa: string | null; causa_nombre: string | null; accion_causa: string | null;
      ajuste_del_cierre: string | null; accion_del_cierre: string | null;
    }[] }>(
      `SELECT i.product_id, COALESCE(p.sku, i.product_sku) AS sku, p.nombre, i.unit_label AS unidad,
              i.expected_qty AS foto, COALESCE(i.final_qty, i.count_3, i.count_2, i.count_1) AS contado,
              ${sinEquivalenciaPendiente(SIN_EQUIVALENCIA)} AS no_comparable,
              i.unit_cost AS costo_folio, ${causa},
              -- Lo que dejó el cierre del cuadre a cero (agente D). to_jsonb: funciona con y sin la columna.
              (to_jsonb(i)->>'adjustment_qty')::numeric AS ajuste_del_cierre,
              to_jsonb(i)->>'adjustment_action' AS accion_del_cierre
         FROM commercial.inventory_count_items i
         LEFT JOIN catalog.products p ON p.id = i.product_id
         ${joinCausa}
        WHERE i.count_id = ?`, [f.id]);

    let libroMedido = true;
    let libroFuente: LibroFuente = 'foto';
    let libroTexto = 'no aplica: la foto trae los negativos';
    let negativos: LibroNegativo[] = [];
    if (!f.siembra_con_negativos) {
      const congelado = releerLibro ? { desde: null, filas: [] } : await this.libroCongelado(trx, f.id);
      if (congelado.desde) {
        negativos = congelado.filas;
        libroFuente = 'congelado';
        libroTexto = `libro congelado en la primera generación (${congelado.desde})`;
      } else {
        const vivoLibro = await this.leerLibroNegativo(trx, f.warehouse_id);
        libroMedido = vivoLibro.medido;
        negativos = vivoLibro.filas;
        libroFuente = vivoLibro.medido ? 'vivo' : 'no_medido';
        libroTexto = vivoLibro.medido ? 'libro de Kepler al generar (analytics.v_inventory_count_book)' : 'NO MEDIDO';
      }
    }
    const porSku = new Map(negativos.map((n) => [n.sku, n]));
    const ids = [...new Set([...items.map((i) => i.product_id), ...negativos.map((n) => n.product_id)].filter((x): x is string => !!x))];
    const cst = await this.costos(trx, f.warehouse_id, ids);

    // `[ICR.AJ.U1]` El renglón dice su unidad: la del conteo si la trae, si no la base de la ficha de Kepler de la sucursal.
    // El 13+13 no llena unit_label: sin esto, los 1,589 renglones de Abastos se guardaron como «unidad base Kepler».
    const ficha = await unidadBaseDeLaFicha(trx, [...items.filter((i) => !i.unidad?.trim()).map((i) => i.sku), ...negativos.map((n) => n.sku)], f.kepler_code);
    const folio: RenglonFolioEntrada[] = items.map((i) => {
      const c = i.product_id ? cst.get(i.product_id) : undefined;
      const n = porSku.get(String(i.sku ?? '').trim());
      return {
        product_id: i.product_id, sku: String(i.sku ?? ''), nombre: i.nombre, unidad: i.unidad?.trim() || ficha.get(String(i.sku ?? '').trim()) || null,
        foto: numOrNull(i.foto), contado: numOrNull(i.contado), no_comparable: !!i.no_comparable,
        libro_al_generar: n ? n.libro : null, costo_folio: numOrNull(i.costo_folio),
        costo_resuelto: c?.costo ?? null, costo_fuente_resuelto: c?.fuente ?? null, costo_veredicto: c?.veredicto ?? null,
        causa: i.causa, causa_nombre: i.causa_nombre, accion_causa: i.accion_causa,
        ajuste_del_cierre: numOrNull(i.ajuste_del_cierre), accion_del_cierre: i.accion_del_cierre,
      };
    });
    const enFolio = new Set(folio.map((x) => x.sku.trim()));
    const fuera: NegativoFueraEntrada[] = negativos
      .filter((n) => !enFolio.has(n.sku.trim()))
      .map((n) => {
        const c = cst.get(n.product_id);
        return { product_id: n.product_id || null, sku: n.sku, nombre: n.nombre, libro_al_generar: n.libro, unidad: ficha.get(n.sku.trim()) ?? null,
          costo_resuelto: c?.costo ?? null, costo_fuente_resuelto: c?.fuente ?? null, costo_veredicto: c?.veredicto ?? null };
      });
    // Manda el cierre (adjustment_qty) si el folio se cerró con la regla del cuadre a cero: es total y
    // el cierre dejó la columna en algún renglón. Un folio viejo (todo NULL) se calcula contra la foto.
    const delCierre = f.cuadre_a_cero && folio.some((x) => x.ajuste_del_cierre != null);
    f.fuente_del_ajuste = delCierre ? 'adjustment_qty' : 'calculo';
    const neto = calcularAjusteContraFoto(folio, fuera, {
      siembra_con_negativos: f.siembra_con_negativos, libro_medido: libroMedido, fecha_documento: f.fecha_documento,
      fuente: delCierre ? 'adjustment_qty' : 'calculo',
    });
    const calc = f.forma === FORMA_SALIDA_Y_ENTRADA ? await this.enTresDocumentos(trx, f, folio, neto) : neto;
    if (f.cuadre_a_cero && !delCierre) calc.declarado.push('Folio cerrado ANTES de la regla del cuadre a cero (ningún renglón trae adjustment_qty): la cantidad es contado − foto.');
    if (f.fecha_corte_fuente === 'created_at') {
      calc.declarado.unshift('El folio no tiene hora de corte propia (cut_at): los documentos se fechan con la APERTURA del folio.');
    }
    calc.declarado.push(`Negativos: ${libroTexto}.`);
    if (!filtroPorAccion) calc.declarado.push('NO MEDIDO: el catálogo de causas no trae la columna «accion»: los renglones de traspaso o recepción sin capturar NO se separaron del ajuste.');
    return { calc, libroMedido, libroFuente, filtroPorAccion };
  }

  /**
   * `[ICR.8E.44]` Sale todo lo que Kepler tenía al corte, entra todo lo contado y, cuando Prevención termina, sale lo viejo y entra
   * lo rectificado. La rectificación se arma completa o no se arma: mientras cuentan, sólo se dice cuánto falta.
   */
  private async enTresDocumentos(trx: Knex.Transaction, f: FolioAjuste, folio: readonly RenglonFolioEntrada[], neto: AjusteCalculado): Promise<AjusteEnTresDocumentos> {
    const etapa = await leerEtapaDelCierre(trx, f.id);
    // `[ICR.SEG.29]` Si su rectificación ya está en Kepler, volver a abrir la lista no la deshace ni la cambia.
    const salio = await cuandoSalioLaRectificacion(trx, f.id);
    const prev = await leerPrevencionDelAjuste(trx, f, salio);
    const calc = enSalidaYEntrada(folio, neto, prev.productos, { fecha_documento: f.fecha_documento, prevencion_termino: salio !== null || etapa?.etapa === 'finalizado' });
    if (prev.sin_medir) calc.declarado.push(`NO MEDIDO: ${prev.sin_medir}. Sin eso no se calcula la rectificación de Prevención.`);
    if (prev.fichas_sin_leer) calc.declarado.push('NO MEDIDO: no se leyeron las fichas de Kepler de la sucursal, así que no se sabe si a algún producto de Prevención le falta la suya.');
    return calc;
  }

  /** `[ICR.SEG.29]` Lo contado después de que salió la rectificación, que no coincide con Kepler y sigue sin rectificar. */
  private async sinRectificarDespues(trx: Knex.Transaction, countId: string, salio: string): Promise<number> {
    const [{ n }] = await trx('commercial.inventory_count_recounts').where({ count_id: countId, status: 'hecha' }).whereIn('list', [...LISTAS_SEGUIMIENTO])
      .whereNull('rectified_at').whereRaw('created_at > ?::timestamptz AND round(quantity - book_qty, 3) <> 0', [salio]).count<{ n: string }[]>({ n: '*' });
    return Number(n);
  }

  /**
   * Los lotes del CIERRE de un folio. ⛔ Los del seguimiento (`[ICR.SEG.5]`) y los del complemento (`[ICR.13+13.O15.4]`)
   * no son del cálculo: sin este filtro, `generar` los borraría por «ya no estar en el cálculo» y el escritor se negaría a
   * escribir el folio.
   */
  private async lotesGuardados(trx: Knex.Transaction, countId: string): Promise<LoteRow[]> {
    return trx(L).where({ count_id: countId }).whereNotIn('seccion', [SECCION_SEGUIMIENTO, SECCION_COMPLEMENTO]).orderBy('created_at', 'asc') as unknown as Promise<LoteRow[]>;
  }

  private async renglonesDe(trx: Knex.Transaction, loteId: string): Promise<AjusteRenglon[]> {
    const rows = (await trx(R).where({ batch_id: loteId }).orderBy('renglon', 'asc')) as RenglonRow[];
    // `[ICR.AJ.U1]` Lo guardado antes con el rótulo «unidad base Kepler» se LEE con la unidad de la ficha; el renglón
    // no se edita (un lote exportado está congelado, ley 3) y la huella no incluye la unidad.
    let ficha = new Map<string, string>();
    if (rows.some((r) => r.unidad === UNIDAD_BASE)) {
      const kc = (await trx(`${L} as l`).join('commercial.inventory_counts as c', 'c.id', 'l.count_id')
        .join('commercial.warehouses as w', 'w.id', 'c.warehouse_id').where('l.id', loteId)
        .first(trx.raw('btrim(w.kepler_code) AS kc'))) as { kc: string | null } | undefined;
      ficha = await unidadBaseDeLaFicha(trx, rows.filter((r) => r.unidad === UNIDAD_BASE).map((r) => r.sku), kc?.kc);
    }
    return rows.map((r) => ({
      renglon: r.renglon, product_id: r.product_id, sku: r.sku, nombre: r.nombre,
      unidad: r.unidad === UNIDAD_BASE ? ficha.get(String(r.sku).trim()) ?? r.unidad : r.unidad, caso: r.caso,
      foto: numOrNull(r.foto), contado: numOrNull(r.contado), libro_al_generar: numOrNull(r.libro_al_generar),
      fuente_cantidad: r.fuente_cantidad, cantidad: Number(r.cantidad), costo_unitario: numOrNull(r.costo_unitario),
      costo_fuente: r.costo_fuente, costo_veredicto: r.costo_veredicto, importe_sin_iva: numOrNull(r.importe_sin_iva),
    }));
  }

  private aLote(l: LoteRow, calc: AjusteCalculado | null, detalle?: AjusteRenglon[]): AjusteLote {
    const c = calc?.lotes.find((x) => x.seccion === l.seccion && x.documento === l.documento);
    return {
      id: l.id, seccion: l.seccion, documento: l.documento, documento_nombre: DOCUMENTO_NOMBRE[l.documento],
      estado: l.estado, fecha_documento: fecha(l.fecha_documento), huella: l.huella, renglones: Number(l.renglones),
      cantidad_total: Number(l.cantidad_total), importe_sin_iva: Number(l.importe_sin_iva),
      renglones_sin_costo: Number(l.renglones_sin_costo), via: l.via, exportado_at: iso(l.exportado_at),
      exportado_por: l.exportado_por, kepler_folio: l.kepler_folio, acusado_at: iso(l.acusado_at), acusado_por: l.acusado_por,
      contraajuste_de: l.contraajuste_de,
      difiere_del_calculo: calc != null && vivo(l) && (c ? c.huella !== l.huella : true),
      ...(detalle ? { detalle } : {}),
    };
  }

  private loteSinGenerar(c: LoteCalculado, f: FolioAjuste): AjusteLote {
    return {
      id: null, seccion: c.seccion, documento: c.documento, documento_nombre: DOCUMENTO_NOMBRE[c.documento],
      estado: 'sin_generar', fecha_documento: f.fecha_documento, huella: c.huella, renglones: c.renglones.length,
      cantidad_total: c.cantidad_total, importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo,
      via: null, exportado_at: null, exportado_por: null, kepler_folio: null, acusado_at: null, acusado_por: null,
      contraajuste_de: null, difiere_del_calculo: false, detalle: c.renglones,
    };
  }

  protected async estadoEscritor(trx: Knex.Transaction, f: FolioAjuste): Promise<AjusteEscritorEstado & { tope_dia: number | null }> {
    const motivos: string[] = [];
    const variable = String(process.env[ENV_ESCRITURA] ?? '').trim().toLowerCase() === 'encendida';
    if (!variable) motivos.push('Está apagada en el servidor. Una persona captura los documentos en Kepler.');
    let fila: boolean | null = null;
    let tope: number | null = 1;
    const { rows: hay } = await trx.raw<{ rows: { ok: boolean }[] }>(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
    if (hay[0]?.ok && f.kepler_code) {
      const r = await trx('commercial.kepler_push_switch')
        .where({ sucursal: f.kepler_code, tipo: TIPO_INTERRUPTOR }).first<{ encendida: boolean; tope_dia: number | null } | undefined>('encendida', 'tope_dia');
      fila = r ? !!r.encendida : null;
      tope = r ? (r.tope_dia == null ? null : Number(r.tope_dia)) : 1;
    }
    if (fila !== true) motivos.push(`El interruptor «${TIPO_INTERRUPTOR}» de la sucursal ${f.kepler_code ?? '?'} está ${fila === null ? 'sin fila' : 'apagado'}.`);
    if (!this.escritor) motivos.push('El escritor directo no está registrado en este proceso.');
    // `[ICR.13+13.O15.1]` El acta del escritor lleva TODOS los renglones del folio con lo contado; en un 13+13 eso
    // afirmaría en Kepler conteos que no se confirmaron (y en cero lo que nadie contó). Hasta que el acta lleve sólo
    // lo confirmado, un 13+13 se escribe con el ensayo desde md y nunca por aquí.
    const trece = f.metodo === METODO_13_13;
    // `[O15.3]` Ya no es «sólo lo confirmado»: el cierre puede fijar lo contado (Dirección escoge cómo cerrar).
    if (trece) motivos.push('Un 13+13 no se escribe desde aquí: su acta llevaría lo que el cierre no fijó. Sistemas lo escribe en Kepler con lo que fijó el cierre.');
    motivos.push('El escritor NUNCA se ha ejercido contra Kepler: el primer uso es un ensayo desde md (BEGIN … ROLLBACK) y un canario.');
    return { puede_escribir: variable && fila === true && !!this.escritor && !trece, interruptor_sucursal: fila, variable_de_entorno: variable, motivos, tope_dia: tope };
  }

  /** El resumen de «Ajuste y exportación». Sólo lectura: no genera ni guarda nada. */
  async resumen(countId: string): Promise<AjusteResumen> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    return this.tk.run(async (trx) => {
      await trx.raw(`SET LOCAL statement_timeout = '60s'`);
      const f = await this.leerFolio(trx, countId);
      return this.armarResumen(trx, f);
    });
  }

  private async armarResumen(trx: Knex.Transaction, f: FolioAjuste): Promise<AjusteResumen> {
    const apto = f.type === 'full' && f.status === 'reconciled';
    const { calc, libroMedido, filtroPorAccion } = apto
      ? await this.calcular(trx, f)
      : { calc: null, libroMedido: false, filtroPorAccion: false };
    const guardados = await this.lotesGuardados(trx, f.id);
    // `[ICR.SEG.7]` Los lotes del seguimiento van aparte: no cuentan en el bruto, el neto ni en «falta» del cierre.
    const delSeguimiento = (await trx(L).where({ count_id: f.id, seccion: SECCION_SEGUIMIENTO }).orderBy('created_at')) as LoteRow[];
    const seguimiento: AjusteLote[] = [];
    for (const l of delSeguimiento) seguimiento.push(this.aLote(l, null, await this.renglonesDe(trx, l.id)));
    // `[ICR.13+13.O15.4]` El complemento va aparte del cierre (no suma a su bruto ni a su neto), pero sí cuenta en «falta».
    const delComplemento = (await trx(L).where({ count_id: f.id, seccion: SECCION_COMPLEMENTO }).orderBy('created_at')) as LoteRow[];
    const complemento: AjusteLote[] = [];
    for (const l of delComplemento) complemento.push(this.aLote(l, null, await this.renglonesDe(trx, l.id)));
    const lotes: AjusteLote[] = [];
    for (const l of guardados) lotes.push(this.aLote(l, calc, await this.renglonesDe(trx, l.id)));
    if (calc) {
      for (const c of calc.lotes) {
        if (!guardados.some((g) => vivo(g) && g.seccion === c.seccion && g.documento === c.documento)) lotes.push(this.loteSinGenerar(c, f));
      }
    }
    const tres = f.forma === FORMA_SALIDA_Y_ENTRADA;
    // `[ICR.8E.34]` En el orden en que se capturan: la salida, lo que entra y, al final, lo de Prevención.
    if (tres) lotes.sort((a, b) => ordenDeCaptura(a) - ordenDeCaptura(b));
    const vivos = lotes.filter((l) => l.estado !== 'contraajustado');
    const conLote = vivos.filter((l) => l.contraajuste_de == null);
    const contra = vivos.filter((l) => l.contraajuste_de != null);
    // Bruto y neto con signo: un contraajuste cuenta al revés de su documento, y lo contraajustado ya no cuenta.
    let entradas = 0, salidas = 0, sinCosto = 0;
    for (const l of vivos) {
      if (l.documento === 'N-A-30') entradas += l.importe_sin_iva; else salidas += l.importe_sin_iva;
      sinCosto += l.renglones_sin_costo;
    }
    const falta: string[] = [];
    if (f.type !== 'full') falta.push(SOLO_TOTAL);
    if (f.status !== 'reconciled') falta.push(SIN_CERRAR);
    if (calc?.bloqueos.length) falta.push(`${productos(calc.bloqueos.length, 'no se puede ajustar', 'no se pueden ajustar')} todavía. Están en la lista.`);
    if (calc?.control_difiere.length) falta.push(`${productos(calc.control_difiere.length, 'no cuadra', 'no cuadran')}: su ajuste no es lo contado menos lo que Kepler tenía al corte.`);
    if (calc?.por_capturar.length) falta.push(`${productos(calc.por_capturar.length, 'se resuelve', 'se resuelven')} capturando su documento en Kepler, no con el ajuste.`);
    if (apto && !libroMedido) falta.push('El libro de Kepler no se pudo leer: los negativos fuera del folio NO están medidos.');
    const nombre = (l: AjusteLote) => (tres ? `${DOCUMENTO_EN_TRES[`${l.seccion} ${l.documento}`] ?? l.seccion} (${l.documento})` : `${l.documento} (${l.seccion})`);
    for (const l of conLote) {
      if (l.estado === 'sin_generar') falta.push(`${nombre(l)}: sin generar.`);
      // `[ICR.Z.PRUEBA]` En un folio de prueba el lote generado es el final del ensayo: no se exporta.
      else if (l.estado === 'generado' && !f.es_prueba) falta.push(`${nombre(l)}: ${tres ? 'falta descargarlo y capturarlo en Kepler' : 'generado, falta exportarlo'}.`);
      else if (l.estado === 'exportado') falta.push(`${nombre(l)}: ${tres ? 'descargado' : 'exportado'}, falta el acuse (folio de Kepler y quién lo capturó).`);
      if (l.difiere_del_calculo) falta.push(`${nombre(l)}: ya no coincide con el cálculo de hoy; ${l.estado === 'generado' ? 'generar de nuevo' : 'corregir con contraajuste'}.`);
    }
    for (const l of contra) if (l.estado !== 'acusado') falta.push(`Contraajuste ${l.documento}: ${l.estado}, falta exportarlo y acusarlo.`);
    for (const l of complemento) {
      if (l.estado === 'generado') falta.push(`Complemento ${l.documento}: generado, falta exportarlo.`);
      else if (l.estado === 'exportado') falta.push(`Complemento ${l.documento}: exportado, falta el acuse (folio de Kepler y quién lo capturó).`);
    }
    // `[ICR.8E.33]` El inventario no termina con el ajuste inicial: falta que Prevención acabe y se rectifique lo suyo.
    const etapa = apto ? await leerEtapaDelCierre(trx, f.id) : null;
    const salio = apto && tres ? await cuandoSalioLaRectificacion(trx, f.id) : null;
    const despues = salio ? await this.sinRectificarDespues(trx, f.id, salio) : 0;
    if (etapa?.abierta) falta.push(`Prevención lleva ${etapa.contados} de ${etapa.total} productos revisados.${etapa.etapa === 'vencido' ? ' Su plazo ya venció.' : ''}${!tres ? '' : salio ? ' La rectificación del inventario ya salió: lo que cuenten ahora se rectifica en Seguimiento, producto por producto.' : ' Cuando termine, su rectificación se arma aquí y con ella se cierra el inventario.'}`);
    // `[ICR.8E.44]` Nadie los revisó: no se cierra el inventario dándolo por bueno.
    else if (tres && calc?.sin_revisar) falta.push(`${productos(calc.sin_revisar, 'sigue como lo dejó el cierre', 'siguen como los dejó el cierre')}: ${etapa ? 'la revisión de Prevención se cerró sin contar todo' : 'Prevención no tiene su lista todavía'}.`);
    else if (!tres && etapa?.etapa === 'finalizado' && etapa.sin_rectificar) falta.push(`${productos(etapa.sin_rectificar, 'que revisó Prevención no está', 'que revisó Prevención no están')} en su documento de rectificación.`);
    if (despues) falta.push(`${productos(despues, 'que se contó después de la rectificación no coincide', 'que se contaron después de la rectificación no coinciden')} con Kepler: falta rectificarlos en Seguimiento.`);
    if (apto && calc && !calc.lotes.length && !guardados.length && !falta.length) {
      // Un folio total sin una sola diferencia es posible, pero raro: se dice, no se celebra.
      calc.declarado.push('El cálculo no dio ninguna diferencia: no hay nada que mandar a Kepler.');
    }
    // `[ICR.Z.PRUEBA]` Se dice arriba de todo, en palabras: lo que se ve es un ensayo.
    const declarado = calc?.declarado ?? [];
    if (f.es_prueba)
      declarado.unshift('Folio de PRUEBA: los lotes se generan para ensayar el proceso; no se exportan ni se capturan en Kepler.');
    const escritor = await this.estadoEscritor(trx, f);
    const { tope_dia: _tope, ...escritorPublico } = escritor;
    void _tope;
    // `[ICR.8E.44]` Lo que revisa Prevención está con lo contado al cierre: su diferencia no se da por buena y no cuenta en el neto.
    const espera = tres && calc?.sin_revisar ? { productos: calc.sin_revisar, sin_iva: calc.sin_revisar_sin_iva ?? 0 } : null;
    const neto = Math.round((entradas - salidas - (espera?.sin_iva ?? 0)) * 100) / 100;
    return {
      count_id: f.id, folio: f.folio, tipo: f.type, estado_folio: f.status, kepler_code: f.kepler_code,
      fecha_corte: f.fecha_corte, fecha_corte_fuente: f.fecha_corte_fuente, fecha_documento: f.fecha_documento,
      siembra_con_negativos: f.siembra_con_negativos, libro_medido: libroMedido,
      forma: tres ? 'salida_y_entrada' : 'diferencia',
      ...(espera ? { espera_a_prevencion: espera } : {}),
      ...(tres && calc ? { neto_del_cierre_sin_iva: calc.neto_del_cierre_sin_iva ?? 0 } : {}),
      bruto: { entradas_sin_iva: Math.round(entradas * 100) / 100, salidas_sin_iva: Math.round(salidas * 100) / 100 },
      neto_sin_iva: neto, renglones_sin_costo: sinCosto, lotes, seguimiento, complemento,
      complemento_disponible: this.motivoSinComplemento(f) == null,
      ajuste_inicial: apto && !!(await trx('commercial.inventory_count_items').where({ count_id: f.id, close_class: 'I' }).first('id')),
      bloqueos: calc?.bloqueos ?? [],
      se_resuelve_capturando: calc?.por_capturar ?? [],
      fuente_del_ajuste: f.fuente_del_ajuste ?? 'calculo',
      control_difiere: calc?.control_difiere ?? [],
      documentos_candidatos: calc?.por_capturar.length ? await this.documentosCandidatos(trx, f) : [],
      filtro_por_accion_medido: filtroPorAccion,
      declarado, escritor: escritorPublico,
      // `[ICR.Z.PRUEBA]` Un folio de prueba nunca queda «terminado»: nada se acusó en Kepler, y decirlo
      // haría que el informe afirmara un acuse que no existe.
      terminado: apto && falta.length === 0 && !f.es_prueba, falta,
      es_prueba: f.es_prueba === true,
    };
  }

  // ── Escritura (sólo en la Suite) ──────────────────────────────────────────────────────────

  /**
   * ⛔ `[ICR.Z.PRUEBA]` Un folio de prueba NO sale a Kepler: ni archivo, ni acuse, ni contraajuste,
   * ni escritor directo. Generar los lotes sí (es lo que se ensaya y se ve, marcado PRUEBA).
   */
  private negarSiEsPrueba(f: FolioAjuste): void {
    if (f.es_prueba) throw new ConflictException(cuerpoFolioDePrueba(f.folio));
  }

  private exigirApto(f: FolioAjuste): void {
    if (f.type !== 'full') throw new ConflictException(SOLO_TOTAL);
    if (f.status !== 'reconciled') throw new ConflictException(SIN_CERRAR);
  }

  /**
   * Genera (o regenera) los lotes. Idempotente: con los mismos datos no cambia nada; un lote aún no
   * exportado se reescribe si el cálculo cambió; uno exportado NUNCA se toca (se informa y se corrige
   * con contraajuste).
   */
  async generar(countId: string, body: { releer_libro?: boolean } = {}): Promise<AjusteGenerarRespuesta> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; el lote tiene que ir firmado.');
    return this.tk.run(async (trx) => {
      await trx.raw(`SET LOCAL statement_timeout = '60s'`);
      const f = await this.leerFolio(trx, countId);
      this.exigirApto(f);
      // Serializa dos generaciones del mismo folio (dos pestañas): la segunda espera y ve la primera.
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-ajuste:${countId}`]);
      const guardados = await this.lotesGuardados(trx, countId);
      if (body.releer_libro && guardados.some((g) => g.estado !== 'generado')) {
        throw new ConflictException('Ya se exportó un lote de este folio: el libro de los negativos quedó congelado y no se relee.');
      }
      const { calc, libroFuente } = await this.calcular(trx, f, !!body.releer_libro);
      if (calc.bloqueos.length) {
        throw new ConflictException({
          statusCode: 409, error: 'Conflict', code: 'AJUSTE_BLOQUEADO',
          message: `${productos(calc.bloqueos.length, 'no se puede ajustar', 'no se pueden ajustar')} todavía: ${calc.bloqueos.slice(0, 5).map((b) => b.sku).join(', ')}`,
          bloqueos: calc.bloqueos,
        });
      }
      if (calc.control_difiere.length) {
        throw new ConflictException({
          statusCode: 409, error: 'Conflict', code: 'AJUSTE_CONTROL_DIFIERE',
          message: `${productos(calc.control_difiere.length, 'no cuadra', 'no cuadran')}: su ajuste no es lo contado menos lo que Kepler tenía al corte: ${calc.control_difiere.slice(0, 5).map((x) => x.sku).join(', ')}`,
          control_difiere: calc.control_difiere,
        });
      }
      let creados = 0, actualizados = 0, sinCambio = 0;
      const requieren: string[] = [];
      for (const c of calc.lotes) {
        const g = guardados.find((x) => vivo(x) && x.seccion === c.seccion && x.documento === c.documento);
        const fuente: LibroFuente = c.seccion === SECCION_PREVENCION ? 'al_recontar' : libroFuente;
        if (!g) {
          await this.insertarLote(trx, f, c, uid, { libro_fuente: fuente });
          creados++;
        } else if (g.estado === 'generado') {
          const antes = await this.renglonesDe(trx, g.id);
          // El recuento del que salió (`recount_id`) no se relee con el renglón: no cuenta para saber si cambió.
          const ahora = c.renglones.map(({ recount_id: _r, ...x }: RenglonConOrigen) => x);
          if (g.huella === c.huella && JSON.stringify(antes) === JSON.stringify(ahora)) { sinCambio++; continue; }
          await trx(R).where({ batch_id: g.id }).delete();
          await trx(L).where({ id: g.id }).update({
            huella: c.huella, renglones: c.renglones.length, cantidad_total: c.cantidad_total,
            importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo,
            fecha_corte: f.fecha_corte, fecha_corte_fuente: f.fecha_corte_fuente, fecha_documento: f.fecha_documento,
            libro_fuente: fuente, updated_at: trx.fn.now(), updated_by: uid,
          });
          await this.insertarRenglones(trx, f.tenant_id, g.id, c.renglones, uid);
          actualizados++;
        } else if (g.huella === c.huella) {
          sinCambio++;
        } else {
          requieren.push(`${c.documento} (${c.seccion})`);
        }
      }
      // Un lote vivo que el cálculo ya no produce: si no salió, se retira; si salió, pide contraajuste.
      for (const g of guardados.filter(vivo)) {
        if (calc.lotes.some((c) => c.seccion === g.seccion && c.documento === g.documento)) continue;
        if (g.estado === 'generado') { await trx(L).where({ id: g.id }).delete(); actualizados++; }
        else requieren.push(`${g.documento} (${g.seccion})`);
      }
      this.logger.log(`[ICR.Z7] ${f.folio}: ${creados} lote(s) nuevos, ${actualizados} actualizados, ${sinCambio} sin cambio, ${requieren.length} piden contraajuste.`);
      return { resumen: await this.armarResumen(trx, f), creados, actualizados, sin_cambio: sinCambio, requieren_contraajuste: requieren };
    });
  }

  private async insertarLote(trx: Knex.Transaction, f: FolioAjuste, c: LoteCalculado, uid: string, extra: { libro_fuente: LibroFuente } & Record<string, unknown>): Promise<string> {
    const [row] = (await trx(L).insert({
      tenant_id: f.tenant_id, count_id: f.id, folio: f.folio, warehouse_id: f.warehouse_id, kepler_code: f.kepler_code,
      seccion: c.seccion, documento: c.documento, fecha_corte: f.fecha_corte, fecha_corte_fuente: f.fecha_corte_fuente,
      fecha_documento: f.fecha_documento, huella: c.huella, renglones: c.renglones.length, cantidad_total: c.cantidad_total,
      importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo, estado: 'generado',
      created_by: uid, updated_by: uid, ...extra,
    }).returning('id')) as { id: string }[];
    await this.insertarRenglones(trx, f.tenant_id, row.id, c.renglones, uid);
    return row.id;
  }

  private async insertarRenglones(trx: Knex.Transaction, tenantId: string, loteId: string, rs: readonly RenglonConOrigen[], uid: string): Promise<void> {
    if (!rs.length) return;
    await trx(R).insert(rs.map((r) => ({
      ...(r.recount_id ? { recount_id: r.recount_id } : {}),
      tenant_id: tenantId, batch_id: loteId, renglon: r.renglon, product_id: r.product_id, sku: r.sku, nombre: r.nombre,
      unidad: r.unidad, caso: r.caso, foto: r.foto, contado: r.contado, libro_al_generar: r.libro_al_generar,
      fuente_cantidad: r.fuente_cantidad, cantidad: r.cantidad, costo_unitario: r.costo_unitario, costo_fuente: r.costo_fuente,
      costo_veredicto: r.costo_veredicto, importe_sin_iva: r.importe_sin_iva, created_by: uid, updated_by: uid,
    })));
  }

  // ── `[ICR.13+13.O15.4]` El complemento «todo a lo contado» ─────────────────────────────────────────────

  /** Por qué este folio no admite el complemento; `null` si lo admite. Una sola regla para el resumen y la acción. */
  private motivoSinComplemento(f: FolioAjuste): string | null {
    if (f.metodo !== METODO_13_13) return 'El complemento es sólo de un inventario 13+13.';
    if (f.type !== 'full') return 'El complemento es sólo de un inventario total.';
    if (f.status !== 'reconciled') return `El folio está «${f.status}»: primero se cierra.`;
    if (f.es_prueba) return 'Un folio de prueba no sale a Kepler.';
    if (f.forma === FORMA_SALIDA_Y_ENTRADA) return 'Este folio ya sale completo de Kepler y entra con lo contado: no necesita complemento.';
    return null;
  }

  /**
   * El complemento calculado con el modelo de HOY (el mismo que vio el panel al cerrar) y la clase que guardó el cierre.
   * La regla y su control viven en `complemento.ts` (pura). Toma el candado compartido del 13+13: lee el modelo entero.
   */
  private async calcularElComplemento(trx: Knex.Transaction, f: FolioAjuste): Promise<ComplementoCalculado> {
    await candado13(trx, f.id, 'compartido');
    const rec = await reconstruir13(trx, f.id);
    const modelo = lecturasDelModelo(rec.r.folio);
    const { rows } = await trx.raw<{ rows: {
      item_id: string; product_id: string | null; sku: string | null; nombre: string | null; unidad: string | null;
      foto: string | null; clase: string | null; accion: string | null; costo_folio: string | null;
    }[] }>(
      `SELECT i.id::text AS item_id, i.product_id::text AS product_id, COALESCE(p.sku, i.product_sku) AS sku, p.nombre,
              i.unit_label AS unidad, i.expected_qty AS foto, i.close_class AS clase, i.adjustment_action AS accion,
              i.unit_cost AS costo_folio
         FROM commercial.inventory_count_items i
         LEFT JOIN catalog.products p ON p.id = i.product_id
        WHERE i.count_id = ?`, [f.id]);
    // Costo y unidad sólo de lo que puede entrar: son miles de renglones y la mayoría ya está en Kepler.
    const entran = rows.filter((x) => x.accion !== ACCION_YA_AJUSTADO && (CLASES_DEL_COMPLEMENTO as readonly string[]).includes(x.clase ?? ''));
    const cst = await this.costos(trx, f.warehouse_id, [...new Set(entran.map((x) => x.product_id).filter((x): x is string => !!x))]);
    const ficha = await unidadBaseDeLaFicha(trx, entran.filter((x) => !x.unidad?.trim()).map((x) => String(x.sku ?? '').trim()), f.kepler_code);
    const renglones: RenglonParaComplemento[] = rows.map((x) => {
      const c = x.product_id ? cst.get(x.product_id) : undefined;
      const sku = String(x.sku ?? '').trim();
      return {
        item_id: x.item_id, product_id: x.product_id, sku, nombre: x.nombre,
        unidad: x.unidad?.trim() || ficha.get(sku) || null,
        foto: numOrNull(x.foto), clase: x.clase, accion: x.accion, modelo: modelo.get(x.item_id) ?? null,
        costo_folio: numOrNull(x.costo_folio), costo_resuelto: c?.costo ?? null, costo_fuente_resuelto: c?.fuente ?? null,
        costo_veredicto: c?.veredicto ?? null,
      };
    });
    return calcularComplemento(renglones, f.fecha_documento);
  }

  /**
   * ⭐ `[ICR.13+13.O15.4]` **Generar (o simular) el complemento «todo a lo contado»** de un 13+13 cerrado (Edgar,
   * 2026-12-18, INV-2026-00027: «salida a cero y entrada con lo contado»). Un par N-A-30/N-D-30 de la sección
   * `complemento`, fechado al corte, sólo con lo que el cierre dejó como Kepler. Idempotente: con los mismos datos no
   * cambia nada; uno no exportado se reescribe si el cálculo cambió; uno exportado NUNCA se toca (contraajuste, ley 3).
   * `simular: true` responde lo mismo sin escribir: es lo que se ve antes de confirmar.
   */
  async complemento(countId: string, body: AjusteComplementoDto = {}): Promise<AjusteComplementoRespuesta> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const simular = body?.simular === true;
    const uid = this.userId();
    if (!uid && !simular) throw new ForbiddenException('Sesión sin usuario; el lote tiene que ir firmado.');
    return this.tk.run(async (trx) => {
      await trx.raw(`SET LOCAL statement_timeout = '120s'`);
      const f = await this.leerFolio(trx, countId);
      const motivo = this.motivoSinComplemento(f);
      if (motivo) throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'COMPLEMENTO_NO_APLICA', message: motivo });
      // Dos generaciones a la vez del mismo folio: la segunda espera y ve la primera (el mismo candado que `generar`).
      if (!simular) await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-ajuste:${countId}`]);
      const calc = await this.calcularElComplemento(trx, f);
      const guardados = ((await trx(L).where({ count_id: countId, seccion: SECCION_COMPLEMENTO }).orderBy('created_at')) as LoteRow[]).filter(vivo);
      const comoLote = (c: (typeof calc.lotes)[number]): AjusteLote => {
        const g = guardados.find((x) => x.documento === c.documento);
        return g ? this.aLote(g, null, c.renglones) : this.loteSinGenerar(c, f);
      };
      const base = { por_clase: calc.por_clase, fuera: calc.fuera, declarado: calc.declarado, bloqueos: calc.bloqueos };
      if (simular) {
        return { ...base, simulado: true, lotes: calc.lotes.map(comoLote), creados: 0, actualizados: 0, sin_cambio: 0, resumen: await this.armarResumen(trx, f) };
      }
      if (calc.bloqueos.length) {
        throw new ConflictException({
          statusCode: 409, error: 'Conflict', code: 'AJUSTE_BLOQUEADO',
          message: `${productos(calc.bloqueos.length, 'ya no coincide', 'ya no coinciden')} con lo que dio el cierre: ${calc.bloqueos.slice(0, 5).map((b) => b.sku).join(', ')}`,
          bloqueos: calc.bloqueos,
        });
      }
      let creados = 0, actualizados = 0, sinCambio = 0;
      for (const c of calc.lotes) {
        const g = guardados.find((x) => x.documento === c.documento);
        if (!g) {
          await this.insertarLote(trx, f, c, uid as string, { libro_fuente: 'foto' });
          creados++;
        } else if (g.estado === 'generado') {
          if (g.huella === c.huella) { sinCambio++; continue; }
          await trx(R).where({ batch_id: g.id }).delete();
          await trx(L).where({ id: g.id }).update({
            huella: c.huella, renglones: c.renglones.length, cantidad_total: c.cantidad_total,
            importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo,
            fecha_documento: f.fecha_documento, updated_at: trx.fn.now(), updated_by: uid,
          });
          await this.insertarRenglones(trx, f.tenant_id, g.id, c.renglones, uid as string);
          actualizados++;
        } else if (g.huella === c.huella) {
          sinCambio++;
        } else {
          throw new ConflictException(`El complemento ${c.documento} ya salió a Kepler y el cálculo de hoy es otro: se corrige con contraajuste.`);
        }
      }
      // Un lote no exportado que el cálculo ya no produce se retira (nunca salió).
      for (const g of guardados) {
        if (g.estado === 'generado' && !calc.lotes.some((c) => c.documento === g.documento)) { await trx(L).where({ id: g.id }).delete(); actualizados++; }
      }
      this.logger.log(`[ICR.13+13.O15.4] ${f.folio}: complemento ${JSON.stringify(calc.por_clase)} — ${creados} lote(s) nuevos, ${actualizados} actualizados, ${sinCambio} sin cambio (por ${uid}).`);
      const ahora = ((await trx(L).where({ count_id: countId, seccion: SECCION_COMPLEMENTO }).orderBy('created_at')) as LoteRow[]).filter(vivo);
      const lotes: AjusteLote[] = [];
      for (const l of ahora) lotes.push(this.aLote(l, null, await this.renglonesDe(trx, l.id)));
      return { ...base, simulado: false, lotes, creados, actualizados, sin_cambio: sinCambio, resumen: await this.armarResumen(trx, f) };
    });
  }

  // ── `[ICR.SEG.5]` El lote del seguimiento ───────────────────────────────────────────────────────────────

  /**
   * **Sumar una rectificación al lote abierto del seguimiento** (entrada si sobra, salida si falta). Si no hay lote
   * abierto de ese documento, nace; si lo hay, el renglón se agrega y el lote se recalcula (huella, totales, fecha del
   * día). Corre en la transacción de quien rectifica: el recuento y el renglón se escriben juntos o ninguno.
   * ⛔ El costo es el del resolvedor único; sin costo confiable, el renglón va sin importe y se declara (nunca $0).
   */
  async sumarAlSeguimiento(trx: Knex.Transaction, countId: string, r: RectificacionAlLote, uid: string): Promise<{ lote_id: string; documento: AjusteDocumento }> {
    if (!Number.isFinite(r.rectificacion) || r.rectificacion === 0) throw new BadRequestException('Cuadra: no hay qué rectificar.');
    if (!r.unidad?.trim()) throw new ConflictException('Sin la unidad base de Kepler no se rectifica.');
    const f = await this.leerFolio(trx, countId);
    this.negarSiEsPrueba(f);
    // `[ICR.8E.34]` Rectificar uno por uno lo contaría dos veces: su entrada completa se arma en el ajuste del folio.
    const ante = f.forma === FORMA_SALIDA_Y_ENTRADA ? await anteLaRectificacion(trx, countId, r.recount_id) : null;
    if (ante === 'salio_con_ella')
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'YA_EN_KEPLER', message: 'Este conteo ya salió a Kepler en la rectificación del inventario.' });
    if (ante === 'no_ha_salido')
      throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'ENTRA_CON_EL_AJUSTE', message: 'En este inventario no se rectifica producto por producto: cuando Prevención termine, todo lo que contó entra junto en el ajuste del folio.' });
    const documento: AjusteDocumento = r.rectificacion > 0 ? 'N-A-30' : 'N-D-30';
    // Dos rectificaciones a la vez del mismo folio y documento no abren dos lotes ni chocan en el número de renglón.
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-seguimiento:${countId}:${documento}`]);
    const costo = r.product_id ? (await this.costos(trx, f.warehouse_id, [r.product_id])).get(r.product_id) ?? null : null;
    const cantidad = Math.round(Math.abs(r.rectificacion) * 1e4) / 1e4;
    const renglon: RenglonConOrigen = {
      renglon: 1, product_id: r.product_id, sku: r.sku, nombre: r.nombre, unidad: r.unidad,
      caso: r.rectificacion > 0 ? 'sobrante' : 'faltante',
      foto: r.kepler_al_recontar, contado: r.recuento, libro_al_generar: null,
      fuente_cantidad: 'recuento_menos_kepler_al_recontar', cantidad,
      costo_unitario: costo?.costo ?? null, costo_fuente: costo?.fuente ?? null,
      costo_veredicto: costo?.veredicto ?? (r.product_id ? null : `${SIN_COSTO_CONFIABLE}: el producto no está en el catálogo`),
      importe_sin_iva: costo?.costo != null ? Math.round(cantidad * costo.costo * 100) / 100 : null,
      recount_id: r.recount_id,
    };
    const abierto = (await trx(L).where({ count_id: countId, seccion: SECCION_SEGUIMIENTO, documento, estado: 'generado' })
      .whereNull('contraajuste_de').forUpdate().first()) as LoteRow | undefined;
    const hoy = todayMx();
    if (!abierto) {
      const id = await this.insertarLote(trx, { ...f, fecha_documento: hoy }, this.loteDelSeguimiento(documento, hoy, [renglon]), uid, { libro_fuente: 'al_recontar' });
      return { lote_id: id, documento };
    }
    const rs = await this.renglonesDe(trx, abierto.id);
    renglon.renglon = rs.reduce((m, x) => Math.max(m, x.renglon), 0) + 1;
    await this.insertarRenglones(trx, f.tenant_id, abierto.id, [renglon], uid);
    await this.rehacerLoteDelSeguimiento(trx, abierto.id, documento, uid);
    return { lote_id: abierto.id, documento };
  }

  /**
   * **Quitar la rectificación de un recuento** de su lote, mientras el lote no haya salido a Kepler. El lote se
   * renumera y se recalcula; si se queda sin renglones, se borra (nunca salió). Quien llama ya soltó el recuento.
   * ⛔ Lo que ya salió no se quita: se corrige con contraajuste (ley 3).
   */
  async quitarDelSeguimiento(trx: Knex.Transaction, countId: string, recountId: string, uid: string): Promise<{ lote_id: string; lote_borrado: boolean }> {
    const fila = (await trx(`${R} as r`).join(`${L} as l`, 'l.id', 'r.batch_id')
      .where({ 'r.recount_id': recountId, 'l.count_id': countId, 'l.seccion': SECCION_SEGUIMIENTO })
      .first('l.id', 'l.documento')) as { id: string; documento: AjusteDocumento } | undefined;
    if (!fila) throw new NotFoundException('Esa rectificación no está en ningún lote.');
    await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-seguimiento:${countId}:${fila.documento}`]);
    const lote = (await trx(L).where({ id: fila.id }).forUpdate().first('estado', 'kepler_folio')) as { estado: string; kepler_folio: string | null };
    if (lote.estado !== 'generado')
      throw new ConflictException(`Esa rectificación ya salió a Kepler${lote.kepler_folio ? ` (${lote.kepler_folio})` : ''}: se corrige con contraajuste, no se quita.`);
    await trx(R).where({ batch_id: fila.id, recount_id: recountId }).del();
    const borrado = await this.rehacerLoteDelSeguimiento(trx, fila.id, fila.documento, uid);
    return { lote_id: fila.id, lote_borrado: borrado };
  }

  /** El lote del seguimiento armado con sus renglones: huella con la fecha del día y los totales de siempre. */
  private loteDelSeguimiento(documento: AjusteDocumento, hoy: string, rs: readonly AjusteRenglon[]): LoteCalculado {
    return {
      seccion: SECCION_SEGUIMIENTO, documento, renglones: [...rs],
      huella: huellaDeLote(SECCION_SEGUIMIENTO, documento, hoy, rs),
      cantidad_total: Math.round(rs.reduce((s, x) => s + x.cantidad, 0) * 1e4) / 1e4,
      importe_sin_iva: Math.round(rs.reduce((s, x) => s + (x.importe_sin_iva ?? 0), 0) * 100) / 100,
      renglones_sin_costo: rs.filter((x) => x.costo_unitario == null).length,
    };
  }

  /** Renumera y recalcula el lote abierto del seguimiento; sin renglones, lo borra. Devuelve si lo borró. */
  private async rehacerLoteDelSeguimiento(trx: Knex.Transaction, loteId: string, documento: AjusteDocumento, uid: string): Promise<boolean> {
    // En dos pasos: la llave (lote, renglón) no admite correr los números en un solo UPDATE.
    await trx.raw(`UPDATE ${R} SET renglon = -renglon WHERE batch_id = ?`, [loteId]);
    await trx.raw(
      `UPDATE ${R} r SET renglon = o.n
         FROM (SELECT id, row_number() OVER (ORDER BY -renglon) AS n FROM ${R} WHERE batch_id = ?) o
        WHERE r.id = o.id`, [loteId]);
    const rs = await this.renglonesDe(trx, loteId);
    if (!rs.length) {
      await trx(L).where({ id: loteId, estado: 'generado' }).del();
      return true;
    }
    const hoy = todayMx();
    const c = this.loteDelSeguimiento(documento, hoy, rs);
    await trx(L).where({ id: loteId }).update({
      fecha_documento: hoy, huella: c.huella, renglones: rs.length, cantidad_total: c.cantidad_total,
      importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo, updated_at: trx.fn.now(), updated_by: uid,
    });
    return false;
  }

  private async loteDelFolio(trx: Knex.Transaction, countId: string, loteId: string): Promise<LoteRow> {
    if (!UUID.test(loteId)) throw new BadRequestException('lote inválido');
    const l = (await trx(L).where({ id: loteId, count_id: countId }).forUpdate().first()) as LoteRow | undefined;
    if (!l) throw new NotFoundException('Lote no encontrado en este folio');
    return l;
  }

  /**
   * Exporta un lote a archivo (CSV para captura manual: Kepler no tiene formato de importación
   * documentado). Pasa a `exportado` con quién y cuándo. Un lote ya exportado NO se vuelve a
   * exportar: `copia: true` devuelve el mismo archivo marcado COPIA, sin cambiar nada.
   */
  async exportar(countId: string, loteId: string, body: { copia?: boolean } = {}): Promise<AjusteExportarRespuesta> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; la exportación tiene que ir firmada.');
    return this.tk.run(async (trx) => {
      const f = await this.leerFolio(trx, countId);
      this.negarSiEsPrueba(f);
      this.exigirApto(f);
      const l = await this.loteDelFolio(trx, countId, loteId);
      let copia: string | undefined;
      if (l.estado !== 'generado') {
        if (!body.copia) {
          throw new ConflictException(`El lote ${l.documento} ya está «${l.estado}» (exportado ${iso(l.exportado_at)}): no se vuelve a exportar. Para corregirlo, contraajuste.`);
        }
        copia = `COPIA — este lote YA se exportó el ${iso(l.exportado_at)}${l.kepler_folio ? ` y se capturó en Kepler con el folio ${l.kepler_folio}` : ''}. NO lo captures de nuevo.`;
      } else if (l.seccion === SECCION_SEGUIMIENTO) {
        // `[ICR.SEG.7]` El lote del seguimiento no sale del cálculo del cierre: su verdad son sus renglones. Exportarlo lo
        // congela (el disparador ya no deja tocar sus renglones; la siguiente rectificación abre otro lote) y le pone la
        // fecha del día en que sale (DS12). El candado es el de quien rectifica: nadie suma un renglón a medio exportar.
        await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-seguimiento:${countId}:${l.documento}`]);
        const rs0 = await this.renglonesDe(trx, l.id);
        if (!rs0.length) throw new ConflictException('El lote del seguimiento no tiene renglones: no hay nada que exportar.');
        const hoy = todayMx();
        const c = this.loteDelSeguimiento(l.documento, hoy, rs0);
        await trx(L).where({ id: l.id }).update({
          estado: 'exportado', via: 'archivo', exportado_at: trx.fn.now(), exportado_por: uid, fecha_documento: hoy, huella: c.huella,
          renglones: rs0.length, cantidad_total: c.cantidad_total, importe_sin_iva: c.importe_sin_iva, renglones_sin_costo: c.renglones_sin_costo,
          updated_at: trx.fn.now(), updated_by: uid,
        });
      } else if (l.seccion === SECCION_COMPLEMENTO && l.contraajuste_de == null) {
        // `[ICR.13+13.O15.4]` El complemento se verifica contra SU cálculo (el modelo de hoy) y sale con la fecha del corte.
        const c = (await this.calcularElComplemento(trx, f)).lotes.find((x) => x.documento === l.documento);
        if (!c || c.huella !== l.huella) throw new ConflictException('El complemento ya no coincide con el cálculo de hoy: genéralo de nuevo antes de exportar.');
        await trx(L).where({ id: l.id }).update({ estado: 'exportado', via: 'archivo', exportado_at: trx.fn.now(), exportado_por: uid, updated_at: trx.fn.now(), updated_by: uid });
      } else {
        if (l.contraajuste_de == null) {
          const { calc } = await this.calcular(trx, f);
          const c = calc.lotes.find((x) => x.seccion === l.seccion && x.documento === l.documento);
          if (!c || c.huella !== l.huella) throw new ConflictException('El lote ya no coincide con el cálculo de hoy: genera de nuevo antes de exportar.');
        }
        await trx(L).where({ id: l.id }).update({ estado: 'exportado', via: 'archivo', exportado_at: trx.fn.now(), exportado_por: uid, updated_at: trx.fn.now(), updated_by: uid });
      }
      const rs = await this.renglonesDe(trx, l.id);
      const actual = (await trx(L).where({ id: l.id }).first()) as LoteRow;
      const contenido = csvDelLote({ folio: f.folio, kepler_code: f.kepler_code, documento: l.documento, seccion: l.seccion,
        fecha_documento: fecha(l.fecha_documento), fecha_corte_fuente: l.fecha_corte_fuente, copia }, rs);
      return {
        lote: this.aLote(actual, null, rs),
        archivo: { nombre: `${f.folio}_${l.documento}_${l.seccion}${l.contraajuste_de ? '_contraajuste' : ''}${copia ? '_COPIA' : ''}.csv`, tipo: 'text/csv', contenido },
      };
    });
  }

  /**
   * El ACUSE: el folio con que Kepler registró el documento y quién lo capturó. «Captura un
   * tercero» (etapa 7): quien contó, resolvió o reconcilió el folio no acusa.
   */
  async acusar(countId: string, loteId: string, body: AjusteAcuseDto): Promise<AjusteLote> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; el acuse tiene que ir firmado.');
    const folioKepler = String(body?.kepler_folio ?? '').trim();
    if (!folioKepler || folioKepler.length > 40) throw new BadRequestException('Falta el folio con que Kepler registró el documento (máximo 40 caracteres).');
    return this.tk.run(async (trx) => {
      const f = await this.leerFolio(trx, countId);
      this.negarSiEsPrueba(f);
      const l = await this.loteDelFolio(trx, countId, loteId);
      if (l.estado === 'generado') throw new ConflictException('Primero se exporta el lote; después se acusa.');
      if (l.estado !== 'exportado') throw new ConflictException(`El lote ya está «${l.estado}»${l.kepler_folio ? ` con el folio ${l.kepler_folio}` : ''}: el acuse no se reescribe.`);
      const { rows } = await trx.raw<{ rows: { participo: boolean }[] }>(
        `SELECT EXISTS (SELECT 1 FROM commercial.inventory_count_items i
                         WHERE i.count_id = ? AND ? IN (i.counted_by_1, i.counted_by_2, i.counted_by_3, i.resolved_by)) AS participo`,
        [countId, uid]);
      if (rows[0]?.participo || f.reconciled_by === uid) {
        throw new ForbiddenException({ statusCode: 403, error: 'Forbidden', code: 'ACUSE_NO_TERCERO',
          message: 'Quien contó, resolvió o reconcilió este folio no captura su ajuste en Kepler: lo acusa un tercero.' });
      }
      await trx(L).where({ id: l.id }).update({
        estado: 'acusado', kepler_folio: folioKepler, acusado_at: trx.fn.now(), acusado_por: uid,
        acuse_notas: body?.notas ? String(body.notas).slice(0, 500) : null, updated_at: trx.fn.now(), updated_by: uid,
      });
      this.logger.log(`[ICR.Z7] ${f.folio} ${l.documento} (${l.seccion}): acuse ${folioKepler} por ${uid}.`);
      const actual = (await trx(L).where({ id: l.id }).first()) as LoteRow;
      return this.aLote(actual, null);
    });
  }

  /**
   * Un lote que ya salió no se edita: se CONTRAAJUSTA con un lote ligado, mismos renglones y
   * documento contrario. El original queda `contraajustado` y el folio puede generar uno nuevo.
   */
  async contraajustar(countId: string, loteId: string, body: AjusteContraajusteDto): Promise<AjusteLote> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario; el contraajuste tiene que ir firmado.');
    const motivo = String(body?.motivo ?? '').trim();
    if (motivo.length < 5) throw new BadRequestException('El contraajuste lleva motivo escrito.');
    return this.tk.run(async (trx) => {
      const f = await this.leerFolio(trx, countId);
      this.negarSiEsPrueba(f);
      const l = await this.loteDelFolio(trx, countId, loteId);
      if (l.contraajuste_de) throw new ConflictException('Un contraajuste no se contraajusta: genera el lote de nuevo.');
      if (l.estado === 'generado') throw new ConflictException('Un lote que no salió no se contraajusta: genera de nuevo.');
      if (l.estado === 'contraajustado') throw new ConflictException('Este lote ya tiene su contraajuste.');
      const rs = await this.renglonesDe(trx, l.id);
      const documento: AjusteDocumento = l.documento === 'N-A-30' ? 'N-D-30' : 'N-A-30';
      // Primero el original deja de estar vivo (libera la llave única); después nace el ligado.
      await trx(L).where({ id: l.id }).update({ estado: 'contraajustado', updated_at: trx.fn.now(), updated_by: uid });
      const lote: LoteCalculado = {
        seccion: l.seccion, documento, renglones: rs,
        huella: huellaDeLote(l.seccion, documento, fecha(l.fecha_documento), rs),
        cantidad_total: Number(l.cantidad_total), importe_sin_iva: Number(l.importe_sin_iva), renglones_sin_costo: Number(l.renglones_sin_costo),
      };
      // El contraajuste lleva la MISMA fecha de corte que el lote que corrige.
      const nuevo = await this.insertarLote(trx, { ...f, fecha_corte: iso(l.fecha_corte) ?? f.fecha_corte, fecha_documento: fecha(l.fecha_documento) }, lote, uid,
        { contraajuste_de: l.id, motivo_contraajuste: motivo, fecha_corte_fuente: l.fecha_corte_fuente, libro_fuente: l.libro_fuente === 'vivo' ? 'congelado' : l.libro_fuente });
      await trx(L).where({ id: l.id }).update({ contraajustado_por_lote: nuevo });
      this.logger.log(`[ICR.Z7] ${f.folio}: contraajuste ${documento} del lote ${l.id} por ${uid}: ${motivo}`);
      const actual = (await trx(L).where({ id: nuevo }).first()) as LoteRow;
      return this.aLote(actual, null, rs);
    });
  }

  /**
   * El escritor directo (N-A-45 + N-A-30 + N-D-30 en una transacción). ⛔ APAGADO: exige la fila del
   * interruptor encendida Y la variable de entorno. Usa la FECHA DEL CORTE y la diferencia contra la
   * foto (K2). Nunca se ha ejercido: lo enciende Edgar y se ensaya desde `md`.
   */
  async escribirEnKepler(countId: string): Promise<{ resultado: KeplerInventarioResultado; resumen: AjusteResumen }> {
    if (!UUID.test(countId)) throw new BadRequestException('count_id inválido');
    const uid = this.userId();
    if (!uid) throw new ForbiddenException('Sesión sin usuario.');
    return this.tk.run(async (trx) => {
      const f = await this.leerFolio(trx, countId);
      this.negarSiEsPrueba(f);
      this.exigirApto(f);
      const esc = await this.estadoEscritor(trx, f);
      if (!esc.puede_escribir || !this.escritor) {
        throw new ConflictException({ statusCode: 409, error: 'Conflict', code: 'ESCRITOR_APAGADO',
          message: 'La escritura directa a Kepler está apagada. Exporta el archivo y captura el acuse.', motivos: esc.motivos });
      }
      await trx.raw(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`icr-ajuste:${countId}`]);
      const guardados = (await this.lotesGuardados(trx, countId)).filter(vivo);
      if (guardados.some((g) => g.estado !== 'generado')) throw new ConflictException('Ya salió un lote de este folio: el escritor no escribe dos veces.');
      const { calc } = await this.calcular(trx, f);
      if (calc.bloqueos.length || calc.control_difiere.length) throw new ConflictException('Hay renglones bloqueados o con el control distinto: resuélvelos antes de escribir.');
      const alDia = calc.lotes.length > 0 && calc.lotes.every((c) => guardados.some((g) => g.seccion === c.seccion && g.documento === c.documento && g.huella === c.huella));
      if (!alDia) throw new ConflictException('Los lotes guardados no coinciden con el cálculo de hoy: genera de nuevo.');
      if (!f.kepler_code) throw new ConflictException('El almacén del folio no tiene sucursal de Kepler.');
      const entrada = { ...entradaDelEscritor(calc, { count_id: f.id, folio: f.folio, kepler_code: f.kepler_code, fecha_documento: f.fecha_documento }), tope_dia: esc.tope_dia };
      const resultado = await this.escritor.entregar(entrada);
      if (resultado.estado === 'entregada' && resultado.kepler) {
        for (const g of guardados) {
          const doc = g.documento === 'N-A-30' ? resultado.kepler.entrada : resultado.kepler.salida;
          await trx(L).where({ id: g.id }).update({
            estado: doc ? 'acusado' : 'exportado', via: 'escritor', exportado_at: trx.fn.now(), exportado_por: uid,
            kepler_folio: doc ? `${resultado.kepler.sucursal}/${resultado.kepler.serie}/${doc.folio}` : null,
            acusado_at: doc ? trx.fn.now() : null, acusado_por: doc ? uid : null,
            acuse_notas: doc ? `Escrito por la Suite; acta N-A-45 ${resultado.kepler.acta.folio}` : null,
            updated_at: trx.fn.now(), updated_by: uid,
          });
        }
      }
      return { resultado, resumen: await this.armarResumen(trx, f) };
    });
  }
}
