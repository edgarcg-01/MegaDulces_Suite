import type { Knex } from 'knex';
import { redondearCantidad, rotuloDeKepler } from '@megadulces/contracts';
import {
  claseDePesoDeLaFicha,
  esRotuloDeGramaje,
  factorGuardable,
  unidadCanonica,
  type CapturaParaFactor,
  type ClaseDePeso,
  type FactorVerificado,
  type MetodoDePresentacion,
  type MotivoSinFactor,
  type ParteDelDesglose,
  type ResolucionDelFactor,
} from './presentaciones';

/**
 * ⭐⭐ `[ICR.Z0.3]` — **El factor VERIFICADO de una presentación**, y quién lo guarda.
 *
 * ── Precedencia de `resolverFactorVerificado(trx, producto, unidad)` ──────────────────────────
 *  1. Si hay una presentación en **conflicto** sin resolver para (producto, unidad) → NO hay factor
 *     (`en_conflicto`): dos testigos se contradicen y nadie gana hasta que Compras decida.
 *  2. La presentación **vigente** de `commercial.product_presentations` (verificada en el conteo o por
 *     Compras): lo que una persona vio en el anaquel manda.
 *  3. La **escalera de Kepler** (`analytics.v_kepler_unit_ladder`, vista sobre `kepler_ods.kdii`; se
 *     LEE, no se copia): la unidad es la base de la ficha → `nativa` (1); es el peldaño 2 o 3 → su
 *     factor capturado SÓLO si el costo del peldaño lo confirma (`round(f_cap) = round(costo_n ÷
 *     costo_1)`, el mismo testigo que la vista usa para `capturado_contradice_al_costo`), es > 1 y
 *     todas las sucursales que traen esa unidad dicen lo mismo → `erp_resuelto`.
 *  4. Nada → `sin_dato`.
 *
 * ⛔ El `display_box_factor` de `v_erp_stock_on_hand` **no entra aquí**: vale 1 por omisión cuando no
 * resolvió (simulación del 2-dic, [A13]: 2,302 productos con `source='default'`, ninguno > 1). Un
 * factor que no se puede distinguir de un relleno no es verificado.
 *
 * ── Medido en prod (sólo lectura, 2026-12-02) ────────────────────────────────────────────────
 *  · Pares (producto, unidad no base) en la escalera: CJA 8,397 → **8,308 resueltos con testigo**,
 *    12 en disputa, 77 sin testigo · PAQ 394 → 382 · BTO 172 → 171 · KG 60 → 56.
 *  · La consulta por SKU usa `ix_kdii_suc_sku`: ~1 ms.
 */

/** Lo mínimo que estas funciones le piden a la transacción. */
export type TrxDePresentaciones = Knex | Knex.Transaction;

export interface FilaDeEscalera {
  sucursal: string | null;
  u1_label: string | null;
  u2_label: string | null;
  u3_label: string | null;
  f2_cap: string | number | null;
  f3_cap: string | number | null;
  f2_costo: string | number | null;
  f3_costo: string | number | null;
}

interface FilaDePresentacion {
  id: string;
  unit: string;
  factor: string | number;
  origin: FactorVerificado['origen'];
  status: 'vigente' | 'conflicto' | 'retirada';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ¿Ya corrió la migración `20261202072439`? */
export async function hayTablaDePresentaciones(trx: TrxDePresentaciones): Promise<boolean> {
  const { rows } = await trx.raw(`SELECT to_regclass('commercial.product_presentations') IS NOT NULL AS hay`);
  return rows?.[0]?.hay === true;
}

/** ¿La bitácora ya trae la columna del desglose mixto? */
export async function hayColumnaDeDesglose(trx: TrxDePresentaciones): Promise<boolean> {
  const { rows } = await trx.raw(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'commercial' AND table_name = 'inventory_count_scan_log' AND column_name = 'presentation_breakdown'`,
  );
  return (rows ?? []).length > 0;
}

async function skuDelProducto(trx: TrxDePresentaciones, productId: string): Promise<string | null> {
  const { rows } = await trx.raw(
    `SELECT btrim(p.sku) AS sku FROM catalog.products p
      WHERE p.id = ?::uuid AND p.tenant_id = public.current_tenant_id() LIMIT 1`,
    [productId],
  );
  const sku = (rows?.[0] as { sku?: string | null } | undefined)?.sku;
  return sku ? sku : null;
}

/**
 * ⭐⭐ `[ICR.R1.1]` **El vocabulario de unidades de Kepler**: todos los rótulos que la escalera usa,
 * en cualquier sucursal y peldaño. Es la lista cerrada contra la que se revisa la unidad que entra
 * (`unidadDeLaLista` en `@megadulces/contracts`).
 *
 * Se LEE de la escalera, no se escribe en el código: un rótulo nuevo en Kepler entra solo. Leerla
 * entera cuesta ~360 ms (medido en prod el 2026-12-10, vista materializada de 1.2 MB), así que se
 * guarda en la memoria del proceso por `VOCABULARIO_VIGENCIA_MS` — no en una tabla.
 *
 * `null` = **no medido** (la vista no existe, o vino vacía como en una base de pruebas sin ODS): quien
 * la usa deja pasar la unidad sin revisar, no rechaza todo.
 */
export const VOCABULARIO_VIGENCIA_MS = 10 * 60 * 1000;
let vocabularioEnMemoria: { leido_en: number; rotulos: ReadonlySet<string> | null } | null = null;

export async function vocabularioDeKepler(trx: TrxDePresentaciones, ahora = Date.now()): Promise<ReadonlySet<string> | null> {
  if (vocabularioEnMemoria && ahora - vocabularioEnMemoria.leido_en < VOCABULARIO_VIGENCIA_MS) return vocabularioEnMemoria.rotulos;
  const hay = await trx.raw(`SELECT to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL AS hay`);
  if (hay?.rows?.[0]?.hay !== true) return null;
  const { rows } = await trx.raw(
    `SELECT DISTINCT upper(btrim(r)) AS rotulo
       FROM analytics.v_kepler_unit_ladder l, unnest(ARRAY[l.u1_label, l.u2_label, l.u3_label]) AS r
      WHERE r IS NOT NULL AND btrim(r) <> ''`,
  );
  const rotulos = new Set(((rows ?? []) as { rotulo: string }[]).map((r) => r.rotulo));
  // Vacía no se guarda: una base recién migrada no debe quedar «sin vocabulario» diez minutos.
  if (!rotulos.size) return null;
  vocabularioEnMemoria = { leido_en: ahora, rotulos };
  return rotulos;
}

/** Sólo para pruebas: olvida el vocabulario guardado. */
export function olvidarVocabularioDeKepler(): void {
  vocabularioEnMemoria = null;
}

async function escaleraDelSku(trx: TrxDePresentaciones, sku: string): Promise<FilaDeEscalera[]> {
  const { rows } = await trx.raw(
    `SELECT sucursal, u1_label, u2_label, u3_label, f2_cap, f3_cap, f2_costo, f3_costo
       FROM analytics.v_kepler_unit_ladder WHERE sku = ?`,
    [sku],
  );
  return (rows ?? []) as FilaDeEscalera[];
}

export type FactorDeLaEscalera =
  | { estado: 'nativa' }
  | { estado: 'resuelto'; factor: number }
  | { estado: 'sin_ficha' | 'no_es_peldano' | 'sin_testigo' | 'en_disputa' };

/**
 * El factor que la ficha de Kepler da a esta unidad, con testigo de costo y unánime. Puro sobre las
 * filas de la escalera (lo prueba `presentaciones.spec.ts`).
 */
export function factorDeLaEscalera(filas: readonly FilaDeEscalera[], unidad: string): FactorDeLaEscalera {
  const u = unidadCanonica(unidad);
  if (!filas.length) return { estado: 'sin_ficha' };
  let nativas = 0;
  const testigos = new Set<number>();
  const capturados = new Set<number>();
  let portadoras = 0;
  let contradichos = 0;
  for (const f of filas) {
    if (unidadCanonica(f.u1_label) === u) { nativas++; portadoras++; continue; }
    const peldano = unidadCanonica(f.u2_label) === u ? 2 : unidadCanonica(f.u3_label) === u ? 3 : 0;
    if (!peldano) continue;
    portadoras++;
    const cap = Number(peldano === 2 ? f.f2_cap : f.f3_cap);
    const costo = Number(peldano === 2 ? f.f2_costo : f.f3_costo);
    if (Number.isFinite(cap) && cap > 1) {
      capturados.add(cap);
      if (Number.isFinite(costo) && costo > 0 && Math.round(cap) === Math.round(costo)) testigos.add(cap);
      // El mismo caso que la vista llama `capturado_contradice_al_costo`.
      else if (Number.isFinite(costo) && costo > 1) contradichos++;
    }
  }
  if (!portadoras) return { estado: 'no_es_peldano' };
  if (nativas) return nativas === portadoras ? { estado: 'nativa' } : { estado: 'en_disputa' };
  if (contradichos) return { estado: 'en_disputa' };
  if (!testigos.size) return { estado: 'sin_testigo' };
  if (testigos.size > 1 || [...capturados].some((c) => !testigos.has(c))) return { estado: 'en_disputa' };
  return { estado: 'resuelto', factor: [...testigos][0] };
}

/** Una presentación guardada (`commercial.product_presentations`), como la leen el servidor y el teléfono. */
export interface PresentacionGuardada {
  id?: string | null;
  unit: string | null;
  factor: string | number;
  origin: FactorVerificado['origen'];
  status: 'vigente' | 'conflicto' | 'retirada';
}

/**
 * ⭐⭐ `[ICR.R1.1d]` **La precedencia del factor, en UNA sola pieza** (ley 9). Antes vivía dos veces:
 * en `resolverFactorVerificado` (lo que el servidor guarda) y en `unidadesDelProducto` del catálogo
 * del teléfono (lo que la pantalla muestra). Coincidían, pero cambiar una sola hacía que el teléfono
 * mostrara «= 240 pzas» y el servidor guardara otro número (ley 12). Ahora las dos llaman a estas.
 *
 * Pasos 1 y 2: una presentación en conflicto anula; una vigente manda. `null` = las presentaciones
 * no deciden y sigue la escalera. Puro.
 */
export function decisionDeLasPresentaciones(
  presentaciones: readonly PresentacionGuardada[],
  unidad: string | null | undefined,
): ResolucionDelFactor | null {
  const u = unidadCanonica(unidad);
  if (!u) return { verificado: false, motivo: 'unidad_invalida' };
  const deEsta = presentaciones.filter((p) => p.status !== 'retirada' && unidadCanonica(p.unit) === u);
  if (deEsta.some((p) => p.status === 'conflicto')) return { verificado: false, motivo: 'en_conflicto' };
  const v = deEsta.find((p) => p.status === 'vigente');
  return v ? { verificado: true, factor: Number(v.factor), origen: v.origin, presentacion_id: v.id ?? null } : null;
}

/** Pasos 3 y 4: la escalera de Kepler con testigo de costo, o por qué no hay factor. Puro. */
export function decisionDeLaEscalera(filas: readonly FilaDeEscalera[], unidad: string | null | undefined): ResolucionDelFactor {
  const u = unidadCanonica(unidad);
  if (!u) return { verificado: false, motivo: 'unidad_invalida' };
  const e = factorDeLaEscalera(filas, u);
  if (e.estado === 'nativa') return { verificado: true, factor: 1, origen: 'nativa', presentacion_id: null };
  if (e.estado === 'resuelto') return { verificado: true, factor: e.factor, origen: 'erp_resuelto', presentacion_id: null };
  if (esRotuloDeGramaje(u)) return { verificado: false, motivo: 'unidad_invalida' };
  if (e.estado === 'sin_testigo') return { verificado: false, motivo: 'erp_sin_testigo' };
  if (e.estado === 'en_disputa') return { verificado: false, motivo: 'erp_en_disputa' };
  return { verificado: false, motivo: 'sin_dato' };
}

/** La precedencia completa sobre filas ya leídas (lo que usa el catálogo del teléfono). Puro. */
export function factorConPrecedencia(
  presentaciones: readonly PresentacionGuardada[],
  filas: readonly FilaDeEscalera[],
  unidad: string | null | undefined,
): ResolucionDelFactor {
  return decisionDeLasPresentaciones(presentaciones, unidad) ?? decisionDeLaEscalera(filas, unidad);
}

/**
 * ⭐⭐ **El contrato para `submitCount`** (lo enchufa otro agente): el factor de `unidad` para
 * `productId` que se puede usar SIN preguntar, con su origen — o por qué no hay. Va ANTES que
 * cualquier relleno (`display_box_factor`, `factor_sale`, el `factor` de un código): si contesta
 * `verificado: false`, la captura se guarda sin equivalencia (`[ICR.M55]`), nunca con 1.
 */
export async function resolverFactorVerificado(
  trx: TrxDePresentaciones,
  productId: string | null | undefined,
  unidad: string | null | undefined,
): Promise<ResolucionDelFactor> {
  if (!productId || !UUID.test(productId)) return { verificado: false, motivo: 'producto_invalido' };
  const u = unidadCanonica(unidad);
  if (!u) return { verificado: false, motivo: 'unidad_invalida' };

  if (await hayTablaDePresentaciones(trx)) {
    const { rows } = await trx.raw(
      `SELECT id, unit, factor, origin, status FROM commercial.product_presentations
        WHERE tenant_id = public.current_tenant_id() AND product_id = ?::uuid AND unit = ?
          AND deleted_at IS NULL AND status IN ('vigente','conflicto')`,
      [productId, u],
    );
    // `[ICR.R1.1d]` La misma pieza que el catálogo del teléfono.
    const d = decisionDeLasPresentaciones((rows ?? []) as FilaDePresentacion[], u);
    if (d) return d;
  }
  const sku = await skuDelProducto(trx, productId);
  if (!sku) return { verificado: false, motivo: 'sin_dato' };
  return decisionDeLaEscalera(await escaleraDelSku(trx, sku), u);
}

/**
 * ⭐ `[ICR.R1.1b]` El factor verificado, o `null` si la base no puede contestarlo (sin la vista
 * `analytics.v_kepler_unit_ladder`, no medido). Una sola pieza para el conteo (`submitCount`) y el recuento del
 * 13+13 (`Recuento13Service.hacer`): quien la llama decide qué hacer con el `null`, nunca lo toma por un 1.
 */
export async function factorVerificadoSiHayEscalera(
  trx: TrxDePresentaciones,
  productId: string | null | undefined,
  unidad: string,
): Promise<ResolucionDelFactor | null> {
  if (!productId) return null;
  const r = (await trx.raw(`SELECT to_regclass('analytics.v_kepler_unit_ladder') IS NOT NULL AS hay`)) as { rows?: { hay?: boolean }[] } | undefined;
  if (r?.rows?.[0]?.hay !== true) return null;
  return resolverFactorVerificado(trx, productId, unidad);
}

/**
 * `[ICR.R1.1b]` El sello de la unidad de una cantidad: las `QTY_UNIT_COLUMNS` del contrato. `qty_factor_source` es el
 * ORIGEN que da `resolverFactorVerificado` (`nativa`, `erp_resuelto`, el de una presentación verificada): el
 * vocabulario de las presentaciones, no uno nuevo.
 */
export interface SelloDeUnidad {
  qty_unit: string;
  qty_factor: number;
  qty_factor_source: string;
}

export type CantidadEnLaUnidadDelProducto =
  | { ok: true; n: number; /** `null` = no se declaró unidad: el número ya era de la unidad del producto. */ sello: SelloDeUnidad | null }
  | { ok: false; unidad: string; motivo: 'sin_escalera' | MotivoSinFactor };

/**
 * ⭐ `[ICR.R1.1b]` Lo que alguien tecleó en una unidad, llevado a la unidad del producto, con su sello. Sin unidad
 * declarada, el número se queda como está y no se sella nada (un sello vacío dice «no se declaró», nunca «pieza»).
 * Con unidad, el factor es el VERIFICADO; si no lo hay, NO se convierte: se devuelve por qué, y quien llama decide.
 */
export async function enLaUnidadDelProducto(
  trx: TrxDePresentaciones,
  productId: string | null | undefined,
  tecleado: number,
  unidadEscrita: unknown,
): Promise<CantidadEnLaUnidadDelProducto> {
  const unidad = rotuloDeKepler(unidadEscrita);
  if (!unidad) return { ok: true, n: tecleado, sello: null };
  const r = await factorVerificadoSiHayEscalera(trx, productId, unidad);
  if (!r) return { ok: false, unidad, motivo: 'sin_escalera' };
  if (!r.verificado) return { ok: false, unidad, motivo: r.motivo };
  // `[ICR.UM.1]` A los decimales que guarda la base: 0.1 × 3 no es 0.30000000000000004.
  return { ok: true, n: redondearCantidad(tecleado * r.factor), sello: { qty_unit: unidad, qty_factor: r.factor, qty_factor_source: r.origen } };
}

/** ⭐ La forma corta del contrato: `{factor, origen, presentacion_id} | null`. */
export async function factorVerificado(
  trx: TrxDePresentaciones,
  productId: string | null | undefined,
  unidad: string | null | undefined,
): Promise<FactorVerificado | null> {
  const r = await resolverFactorVerificado(trx, productId, unidad);
  return r.verificado ? { factor: r.factor, origen: r.origen, presentacion_id: r.presentacion_id } : null;
}

/**
 * ⭐ `[ICR.Z1.4]` **¿Se pesa este producto?** De la unidad base de la ficha de Kepler (unánime entre
 * sucursales). Ver `claseDePesoDeLaFicha` y la medición en `presentaciones.ts`.
 */
export async function claseDePeso(trx: TrxDePresentaciones, productId: string | null | undefined): Promise<ClaseDePeso> {
  if (!productId || !UUID.test(productId)) return { medido: false, motivo: 'producto_invalido' };
  const sku = await skuDelProducto(trx, productId);
  if (!sku) return { medido: false, motivo: 'sin_ficha_en_kepler' };
  const filas = await escaleraDelSku(trx, sku);
  return claseDePesoDeLaFicha(filas.map((f) => f.u1_label));
}

/** Las capturas de UN renglón, en el orden del pliegue, con su desglose si la columna existe. */
export interface CapturaDelRenglon extends CapturaParaFactor {
  scan_uuid: string;
  item_id: string;
  aisle_id: string | null;
  applied_by: string | null;
  applied_at: string | Date;
  capture_kind?: string | null;
  undoes_scan_uuid?: string | null;
}

export async function capturasDelRenglon(
  trx: TrxDePresentaciones,
  countId: string,
  itemId: string,
): Promise<CapturaDelRenglon[]> {
  const conDesglose = await hayColumnaDeDesglose(trx);
  const { rows: cols } = await trx.raw(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'commercial' AND table_name = 'inventory_count_scan_log' AND column_name = 'capture_kind'`,
  );
  const conTipo = (cols ?? []).length > 0;
  const { rows } = await trx.raw(
    `SELECT scan_uuid, item_id, slot, aisle_id, applied_by, applied_at, quantity_native, unit, unit_factor,
            ${conTipo ? 'capture_kind, undoes_scan_uuid' : 'NULL::text AS capture_kind, NULL::uuid AS undoes_scan_uuid'},
            ${conDesglose ? 'presentation_breakdown' : 'NULL::jsonb AS presentation_breakdown'}
       FROM commercial.inventory_count_scan_log
      WHERE count_id = ?::uuid AND item_id = ?::uuid
      ORDER BY applied_at, scan_uuid`,
    // Las filas `undo` llevan el `item_id` de la captura que deshacen (`submitCount`), así que el
    // filtro por renglón trae también los deshacer: el pliegue las necesita.
    [countId, itemId],
  );
  type Cruda = Omit<CapturaDelRenglon, 'presentation_breakdown'> & { presentation_breakdown: ParteDelDesglose[] | string | null };
  return ((rows ?? []) as Cruda[]).map((r) => ({
    ...r,
    presentation_breakdown:
      typeof r.presentation_breakdown === 'string' ? (JSON.parse(r.presentation_breakdown) as ParteDelDesglose[]) : r.presentation_breakdown,
  }));
}

/** Lo que pide guardar una presentación verificada por una persona. */
export interface PresentacionPorGuardar {
  productId: string;
  unidad: string;
  factor: number;
  origen: 'verificado_en_conteo' | 'verificado_por_compras';
  metodo: Exclude<MetodoDePresentacion, 'ficha_erp_con_testigo'>;
  verificadoPor: string;
  evidencia: { folio?: string | null; countId?: string | null; itemId?: string | null; nota?: string | null };
}

/**
 * ⭐ Lo que pasó con la presentación al fijar a mano (viaja en la respuesta de `resolveItem`).
 *  · `vigente` — se guardó: desde ahora `factorVerificado` la devuelve.
 *  · `ya_verificada` — ya había una vigente con el MISMO factor: no se duplica.
 *  · `conflicto` — contradice a la vigente (o a otra en conflicto): se guarda AL LADO, no la pisa, y
 *    el factor de esa unidad deja de estar verificado hasta que Compras resuelva.
 *  · `conflicto_con_kepler` — no había vigente, pero la escalera de Kepler resolvía OTRO factor con
 *    testigo: igual, se guarda en conflicto.
 *  · `no_aplica` — no se guardó nada, con su `motivo` (no se calla).
 */
export interface ResultadoDePresentacion {
  guardada: boolean;
  estado: 'vigente' | 'ya_verificada' | 'conflicto' | 'conflicto_con_kepler' | 'no_aplica';
  presentacion_id: string | null;
  unidad: string | null;
  factor: number | null;
  metodo: MetodoDePresentacion | null;
  /** El factor que contradice (la vigente o el de Kepler), sólo en los conflictos. */
  factor_que_contradice: number | null;
  /** Sólo con `no_aplica`. */
  motivo: string | null;
}

export const noAplica = (motivo: string, unidad: string | null = null, factor: number | null = null): ResultadoDePresentacion => ({
  guardada: false, estado: 'no_aplica', presentacion_id: null, unidad, factor, metodo: null, factor_que_contradice: null, motivo,
});

/**
 * ⭐⭐ **Guarda una presentación verificada por una persona, sin pisar nada.** Serializa por
 * (producto, unidad) con un candado de transacción: dos supervisores fijando la misma caja a la vez
 * no dejan dos vigentes (además del índice único parcial).
 */
export async function registrarPresentacionVerificada(
  trx: Knex.Transaction,
  p: PresentacionPorGuardar,
): Promise<ResultadoDePresentacion> {
  const unidad = unidadCanonica(p.unidad);
  if (!unidad || esRotuloDeGramaje(unidad)) return noAplica('unidad_invalida', unidad, p.factor);
  if (!factorGuardable(p.factor)) return noAplica('factor_invalido', unidad, Number.isFinite(p.factor) ? p.factor : null);
  if (!(await hayTablaDePresentaciones(trx))) return noAplica('migracion_pendiente', unidad, p.factor);

  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`icr.presentacion|${p.productId}|${unidad}`]);
  const { rows } = await trx.raw(
    `SELECT id, factor, origin, status FROM commercial.product_presentations
      WHERE tenant_id = public.current_tenant_id() AND product_id = ?::uuid AND unit = ?
        AND deleted_at IS NULL AND status IN ('vigente','conflicto')
      ORDER BY created_at`,
    [p.productId, unidad],
  );
  const filas = (rows ?? []) as FilaDePresentacion[];
  const vigente = filas.find((f) => f.status === 'vigente') ?? null;
  const factor = +p.factor.toFixed(4);
  const igual = (x: number) => Math.abs(x - factor) < 1e-4;

  const base = {
    tenant_id: trx.raw('public.current_tenant_id()'),
    product_id: p.productId,
    unit: unidad,
    factor,
    origin: p.origen,
    method: p.metodo,
    verified_by: p.verificadoPor,
    evidence_folio: p.evidencia.folio ?? null,
    evidence_count_id: p.evidencia.countId ?? null,
    evidence_item_id: p.evidencia.itemId ?? null,
    evidence_note: p.evidencia.nota ?? null,
    created_by: p.verificadoPor,
    updated_by: p.verificadoPor,
  };
  const insertar = async (extra: Record<string, unknown>): Promise<string> => {
    const [r] = await trx('commercial.product_presentations').insert({ ...base, ...extra }).returning('id');
    return (r as { id: string }).id;
  };
  const r = (estado: ResultadoDePresentacion['estado'], id: string | null, contradice: number | null, guardada = true): ResultadoDePresentacion => ({
    guardada, estado, presentacion_id: id, unidad, factor, metodo: p.metodo, factor_que_contradice: contradice, motivo: null,
  });

  if (vigente) {
    if (igual(Number(vigente.factor))) return r('ya_verificada', vigente.id, null, false);
    return r('conflicto', await insertar({ status: 'conflicto', conflicts_with: vigente.id }), Number(vigente.factor));
  }
  const otroConflicto = filas.find((f) => f.status === 'conflicto' && !igual(Number(f.factor)));
  if (otroConflicto) return r('conflicto', await insertar({ status: 'conflicto', conflicts_with: otroConflicto.id }), Number(otroConflicto.factor));

  const sku = await skuDelProducto(trx, p.productId);
  const erp = sku ? factorDeLaEscalera(await escaleraDelSku(trx, sku), unidad) : { estado: 'sin_ficha' as const };
  if (erp.estado === 'resuelto' && !igual(erp.factor))
    return r('conflicto_con_kepler', await insertar({ status: 'conflicto', erp_factor: erp.factor }), erp.factor);
  if (erp.estado === 'nativa') return noAplica('es_la_unidad_base', unidad, factor);
  return r('vigente', await insertar({ status: 'vigente' }), null);
}
