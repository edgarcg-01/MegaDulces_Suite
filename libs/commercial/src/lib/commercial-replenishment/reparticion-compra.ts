/**
 * `[PQ.196]` — **La repartición de una compra**, armada en UN solo lugar: a qué sucursal le toca cada caja de
 * una compra que llega consolidada a un CEDIS, y si la orden de Kepler sigue sumando lo mismo.
 *
 * Plan: `FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §22 (D51–D56, Edgar 2026-12-15). Módulo PURO, sin base de datos: el
 * servicio lee y esto decide; `reparticion-compra.spec.ts` lo prueba solo.
 *
 * ── De dónde sale cada número (medido en prod, sólo lectura, 2026-12-15) ────────────────────────────────────
 *  · A qué sucursal va cada renglón: `purchase_requisition_lines.destination_warehouse_id` (existe desde la
 *    migración `20261019084231`). Es la forma COMPLETA: de 407 compras repartidas desde el 19-oct, las bajadas
 *    (`origin_requisition_id`) nunca dan otra cantidad, pero en 10 les faltan celdas (189 de 7,733).
 *  · Cuántas cajas: `final_qty`, en cajas de compra.
 *  · Cuántas cajas trae la orden: {@link leerRenglonOrden}. Con ella cuadran **385 de 389** compras repartidas
 *    con orden viva; con sólo `c9 / c58`, 377 (las 8 de diferencia son cajas fraccionadas, que la Suite escribe
 *    en unidad base con `c58 = 1`).
 *
 * ⛔ D52: si la orden no suma lo mismo, se MUESTRA lo que se pidió y se avisa. No se recalcula: decidir a qué
 *    sucursal se le quita es una regla de negocio que no existe (ley 5).
 * ⛔ D51: el resultado no lleva precios ni importes.
 */
import { abreviaturaDeUnidad, compareWarehouseCodes } from '@megadulces/contracts';
import type {
  EstadoReparticion, ReparticionCompraDto, ReparticionRenglonDto, ReparticionSucursalDto, ReparticionTotalUnidadDto,
} from '@megadulces/contracts';

/** Un renglón de la requisición de la Suite. */
export interface RenglonRequisicionReparto {
  sku: string;
  nombre: string;
  /** `final_qty`, en cajas. */
  cajas: number;
  /** Sucursal destino del renglón; `null` = no se guardó (requisición anterior al 19-oct). */
  destino_code: string | null;
  destino_nombre: string | null;
  /** Unidades base por caja según el plan (`analytics.replenishment_plan.bf`); `null` si el plan no lo tiene. */
  factor_plan: number | null;
  /**
   * La unidad base de la ficha de Kepler (`analytics.v_kepler_unit_ladder.u1_label`), en la que se mide el factor del
   * plan. Medido el 2026-12-15: coincide con la unidad del renglón de la orden en 2,024 de 2,064 renglones con caja.
   */
  unidad_base: string | null;
}

/** Un renglón de la orden de Kepler (`analytics.erp_purchase_doc_lines`). */
export interface RenglonOrdenReparto {
  /** `c7`: el número de renglón en la orden. Con él se sabe si una edición ya llegó. */
  renglon?: number | null;
  sku: string;
  nombre: string | null;
  /** `c9`, en la unidad de `c11`. */
  cantidad: number;
  unidad: string | null;
  /** `c58`: unidades de la línea por caja. */
  unidades_por_caja: number | null;
}

/** Un renglón cambiado en una edición desde la Suite (`commercial.purchase_order_edits.cambios`), en la presentación de la orden. */
export interface CambioOrdenReparto {
  renglon: number;
  sku: string;
  antes: number;
  despues: number;
}

export interface EntradaReparticion {
  requisicion: { id: string; folio: string | null; recibe_code: string | null; recibe_nombre: string | null; cancelada?: boolean } | null;
  /** La llave de la orden de Kepler, si la requisición ya tiene orden. */
  orden: { sucursal: string; folio: string } | null;
  /** El encabezado de la orden en la réplica; `null` = no está (todavía no se replica, o no existe). */
  orden_replica: { estatus_kepler: string | null } | null;
  renglones: RenglonRequisicionReparto[];
  orden_renglones: RenglonOrdenReparto[];
  /** `[PQ.160]` La última edición de cantidades aplicada desde la Suite. */
  edicion: { motivo: string; por: string | null; en: string } | null;
  /** `[PQ.196.1]` Lo que cambió cada edición aplicada desde la Suite, de la más nueva a la más vieja. */
  cambios_ediciones?: CambioOrdenReparto[][];
}

/** Tolerancia para comparar cajas: `final_qty` guarda 3 decimales. */
const TOLERANCIA = 0.001;
/**
 * La unidad de Kepler en la abreviatura del vocabulario de pantalla (PZA → pz). `null` si no es una unidad conocida:
 * sin rótulo, o un gramaje («500» → «u.», y 500 g no se suman con 250 g). Esa cantidad no entra en el total.
 * Tampoco «cj»: la hoja ya cuenta en cajas de compra, y una unidad de Kepler llamada CJA con 12 por caja haría
 * decir «331 cj» y «4,080 cj» de la misma compra (medido el 2026-12-15 en 11 compras, entre ellas 08/0000617).
 */
const abr = (u: string | null): string | null => {
  const a = abreviaturaDeUnidad(u);
  return a && a !== 'u.' && a !== 'cj' ? a : null;
};

const r3 = (n: number): number => Math.round(n * 1000) / 1000;
/** Llave de columna: `''` = sin destino guardado. */
const llave = (code: string | null): string => code ?? '';

/** Cajas en texto: sin decimales de más y con separador de miles (`1,850`, `0.4`). */
export function textoCajas(n: number): string {
  return r3(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
}

/** El texto del aviso de D52 para un renglón. */
export function avisoCantidad(ordenCajas: number, cajas: number): string {
  return `La orden trae ${textoCajas(ordenCajas)} cj y la repartición suma ${textoCajas(cajas)} cj.`;
}
export const AVISO_SIN_RENGLON = 'La orden de Kepler ya no trae este producto.';
export const MOTIVO_SIN_REQUISICION = 'Orden hecha a mano en Kepler: no hay repartición guardada.';
export const MOTIVO_ANTERIOR = 'Requisición anterior al 19-oct-2026: no guardó a qué sucursal va cada caja.';
export const MOTIVO_ORDEN_CANCELADA = 'La orden se canceló en Kepler: no se reparte.';
export const MOTIVO_REQUISICION_CANCELADA = 'La requisición se canceló: no se reparte.';
export const SIN_SUCURSAL = 'Sin sucursal';

/**
 * Cuántas cajas trae un renglón de la orden de Kepler, y con qué factor se lee en su unidad. Tres casos, en el
 * orden en que la Suite escribe la orden (`kepler-requisition-sink.adapter.ts`):
 *  1. `c58 > 1`: el renglón va en cajas con su presentación → cajas = `c9 / c58` (invariante de `[PQ.160]`:
 *     `c9 = c56 × c58`).
 *  2. Unidad `CJA` con `c58 = 1`: la orden se escribió en cajas tal cual (`[KR.6]`) → cajas = `c9`.
 *  3. `c58 = 1` en otra unidad: la Suite escribió la caja fraccionada en unidad base (0.4 cj × 100 = 40 PZA) →
 *     cajas = `c9 / factor del plan`.
 * Sin ninguno de los tres, no se compara (se dice, no se pinta como cero).
 * ⛔ El NOMBRE de la unidad sólo distingue el caso 2, que escribe la propia Suite; no se usa para convertir.
 */
export function leerRenglonOrden(
  o: { cantidad: number; unidad: string | null; factor: number | null } | undefined,
  factorPlan: number | null,
): { cajas: number | null; factor: ReparticionRenglonDto['factor'] } {
  if (!o) return { cajas: null, factor: null };
  if (o.factor && o.factor > 1) {
    return { cajas: o.cantidad / o.factor, factor: { unidades_por_caja: o.factor, unidad: abr(o.unidad), fuente: 'orden' } };
  }
  if ((o.unidad ?? '').toUpperCase() === 'CJA') return { cajas: o.cantidad, factor: null };
  if (factorPlan && factorPlan > 0) {
    return { cajas: o.cantidad / factorPlan, factor: { unidades_por_caja: factorPlan, unidad: abr(o.unidad), fuente: 'plan' } };
  }
  return { cajas: null, factor: null };
}

/**
 * `[PQ.196.1]` Los productos cuya edición desde la Suite todavía no llega a la copia de Kepler: su renglón trae una
 * cantidad ANTERIOR a la última edición. Sin esto, la hoja decía «Cuadra» con la cantidad vieja, justo después de que
 * la persona la cambió.
 *
 * Se compara contra lo que se escribió, no contra un plazo: si la copia trae otra cantidad cualquiera (la cambiaron
 * después en Kepler), no es una edición en camino y se compara como siempre.
 */
export function skusSinReflejar(lineas: RenglonOrdenReparto[], ediciones: CambioOrdenReparto[][]): Set<string> {
  const q4 = (n: number): number => Math.round((Number(n) || 0) * 10000) / 10000;
  const porRenglon = new Map<number, { sku: string; final: number; anteriores: Set<number> }>();
  for (const cambios of ediciones) {
    for (const c of cambios) {
      const k = Number(c.renglon);
      const r = porRenglon.get(k);
      if (r) r.anteriores.add(q4(c.antes));
      else porRenglon.set(k, { sku: String(c.sku).trim(), final: q4(c.despues), anteriores: new Set([q4(c.antes)]) });
    }
  }
  const out = new Set<string>();
  for (const l of lineas) {
    const r = l.renglon == null ? undefined : porRenglon.get(Number(l.renglon));
    const sku = String(l.sku).trim();
    if (!r || r.sku !== sku) continue;
    const f = Number(l.unidades_por_caja) > 0 ? Number(l.unidades_por_caja) : 1;
    const hoy = q4((Number(l.cantidad) || 0) / f);
    if (hoy !== r.final && r.anteriores.has(hoy)) out.add(sku);
  }
  return out;
}

/** Lo que dice la hoja de los productos con una edición en camino. */
export function textoSinReflejar(n: number): string {
  return `Kepler aún muestra la cantidad anterior de ${n} ${n === 1 ? 'producto' : 'productos'}.`;
}

function vacio(estado: EstadoReparticion, motivo: string, e: EntradaReparticion): ReparticionCompraDto {
  return {
    estado, motivo,
    requisicion: e.requisicion
      ? { id: e.requisicion.id, folio: e.requisicion.folio, recibe: { code: e.requisicion.recibe_code, nombre: e.requisicion.recibe_nombre ?? e.requisicion.recibe_code ?? '' } }
      : null,
    orden: e.orden ? { sucursal: e.orden.sucursal, folio: e.orden.folio, estatus_kepler: e.orden_replica?.estatus_kepler ?? null } : null,
    sucursales: [], renglones: [],
    total: { cajas: 0, por_sucursal: {}, en_unidad: [], sin_factor: 0 },
    cuadre: { medido: false, cuadra: null, sin_medir: motivo, solo_en_orden: [], edicion: e.edicion },
  };
}

/** Arma la repartición. No lee nada: todo llega en `e`. */
export function armarReparticion(e: EntradaReparticion): ReparticionCompraDto {
  if (!e.requisicion) return vacio('sin_reparticion', MOTIVO_SIN_REQUISICION, e);
  // Una hoja de algo cancelado iría al CEDIS igual que una buena: no se arma.
  if (e.requisicion.cancelada) return vacio('cancelada', MOTIVO_REQUISICION_CANCELADA, e);
  if (e.orden_replica?.estatus_kepler === 'C') return vacio('cancelada', MOTIVO_ORDEN_CANCELADA, e);
  const recibe = e.requisicion.recibe_code;
  const recibeNombre = e.requisicion.recibe_nombre ?? recibe ?? '';
  const lineas = e.renglones.filter((l) => Number(l.cajas) > 0);
  if (!lineas.length) return vacio('no_se_reparte', 'La requisición no tiene cajas.', e);
  if (lineas.every((l) => l.destino_code == null)) return vacio('sin_reparticion', MOTIVO_ANTERIOR, e);
  const aOtra = lineas.some((l) => l.destino_code != null && l.destino_code !== recibe);
  if (!aOtra) {
    return lineas.some((l) => l.destino_code == null)
      ? vacio('sin_reparticion', MOTIVO_ANTERIOR, e)
      : vacio('no_se_reparte', `Todo se queda en ${recibeNombre}.`, e);
  }

  // ── Columnas: la que recibe primero (si se queda algo), luego las demás por clave, y al final «sin destino».
  const nombres = new Map<string, string>();
  for (const l of lineas) {
    if (l.destino_code != null && !nombres.has(l.destino_code)) nombres.set(l.destino_code, l.destino_nombre ?? l.destino_code);
  }
  const otras = [...nombres.keys()].filter((c) => c !== recibe).sort(compareWarehouseCodes);
  const sucursales: ReparticionSucursalDto[] = [];
  if (recibe != null && nombres.has(recibe)) sucursales.push({ code: recibe, nombre: nombres.get(recibe) ?? recibeNombre, recibe: true });
  for (const c of otras) sucursales.push({ code: c, nombre: nombres.get(c) ?? c, recibe: false });
  if (lineas.some((l) => l.destino_code == null)) sucursales.push({ code: null, nombre: SIN_SUCURSAL, recibe: false });

  // ── La orden, por producto (una orden puede repetir un SKU en dos renglones).
  const orden = new Map<string, { nombre: string | null; cantidad: number; unidad: string | null; factor: number | null }>();
  for (const o of e.orden_renglones) {
    const sku = String(o.sku).trim();
    const prev = orden.get(sku);
    const f = Number(o.unidades_por_caja) > 0 ? Number(o.unidades_por_caja) : null;
    if (prev) {
      prev.cantidad += Number(o.cantidad) || 0;
      if (prev.factor == null) prev.factor = f;
      if (prev.unidad == null) prev.unidad = o.unidad;
    } else {
      orden.set(sku, { nombre: o.nombre, cantidad: Number(o.cantidad) || 0, unidad: o.unidad, factor: f });
    }
  }
  const estatus = e.orden_replica?.estatus_kepler ?? null;
  const sinMedir = !e.orden
    ? 'Todavía no hay orden de compra en Kepler.'
    : !e.orden_replica
      ? 'Kepler todavía no muestra la orden.'
      : null;
  const comparar = sinMedir == null;

  // ── Renglones, por producto.
  const porSku = new Map<string, ReparticionRenglonDto & { _factorPlan: number | null; _base: string | null }>();
  for (const l of lineas) {
    const sku = String(l.sku).trim();
    let r = porSku.get(sku);
    if (!r) {
      r = { sku, nombre: l.nombre, cajas: 0, por_sucursal: {}, factor: null, orden_cajas: null, aviso: null, _factorPlan: null, _base: null };
      porSku.set(sku, r);
    }
    const k = llave(l.destino_code);
    r.cajas = r3(r.cajas + Number(l.cajas));
    r.por_sucursal[k] = r3((r.por_sucursal[k] ?? 0) + Number(l.cajas));
    if (r._factorPlan == null && Number(l.factor_plan) > 0) r._factorPlan = Number(l.factor_plan);
    if (r._base == null && l.unidad_base) r._base = l.unidad_base;
  }

  let sinFactor = 0;
  let noComparables = 0;
  let enCamino = 0;
  const sinReflejar = comparar ? skusSinReflejar(e.orden_renglones, e.cambios_ediciones ?? []) : new Set<string>();
  const renglones: ReparticionRenglonDto[] = [];
  for (const r of [...porSku.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.sku.localeCompare(b.sku))) {
    const o = comparar ? orden.get(r.sku) : undefined;
    const lectura = leerRenglonOrden(e.orden_replica ? orden.get(r.sku) : undefined, r._factorPlan);
    // Sin la caja en la orden (todavía no hay orden, o va en CJA), el factor del plan se mide en la unidad base de la ficha.
    const factor = lectura.factor
      ?? (r._factorPlan ? { unidades_por_caja: r._factorPlan, unidad: abr(r._base), fuente: 'plan' as const } : null);
    if (!factor || factor.unidad == null) sinFactor++;
    let ordenCajas: number | null = null;
    let aviso: string | null = null;
    if (comparar) {
      if (o && sinReflejar.has(r.sku)) {
        enCamino++;
      } else if (!o) {
        ordenCajas = 0;
        aviso = AVISO_SIN_RENGLON;
      } else if (lectura.cajas != null) {
        ordenCajas = r3(lectura.cajas);
        if (Math.abs(ordenCajas - r.cajas) > TOLERANCIA) aviso = avisoCantidad(ordenCajas, r.cajas);
      } else {
        noComparables++;
      }
    }
    const { _factorPlan: _omit, _base: _omitBase, ...limpio } = r;
    void _omit; void _omitBase;
    renglones.push({ ...limpio, factor, orden_cajas: ordenCajas, aviso });
  }

  const soloEnOrden = comparar
    ? [...orden.entries()].filter(([sku]) => !porSku.has(sku)).map(([sku, o]) => ({ sku, nombre: o.nombre }))
    : [];

  // ── Totales. D56: la cantidad en la unidad de Kepler, una entrada por unidad (no se suman KG con PZA).
  const porSucursal: Record<string, number> = {};
  const enUnidad = new Map<string, number>();
  let cajas = 0;
  for (const r of renglones) {
    cajas = r3(cajas + r.cajas);
    for (const [k, v] of Object.entries(r.por_sucursal)) porSucursal[k] = r3((porSucursal[k] ?? 0) + v);
    if (r.factor?.unidad) enUnidad.set(r.factor.unidad, r3((enUnidad.get(r.factor.unidad) ?? 0) + r.cajas * r.factor.unidades_por_caja));
  }
  const en_unidad: ReparticionTotalUnidadDto[] = [...enUnidad.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([unidad, cantidad]) => ({ unidad, cantidad }));

  const noMedido = [
    enCamino > 0 ? textoSinReflejar(enCamino) : null,
    noComparables > 0 ? `${noComparables} ${noComparables === 1 ? 'producto no se pudo comparar: la orden no dice su caja' : 'productos no se pudieron comparar: la orden no dice su caja'}.` : null,
  ].filter(Boolean).join(' ');
  const hayDiferencia = renglones.some((r) => r.aviso != null) || soloEnOrden.length > 0;
  return {
    estado: 'repartida',
    motivo: null,
    requisicion: { id: e.requisicion.id, folio: e.requisicion.folio, recibe: { code: recibe, nombre: recibeNombre } },
    orden: e.orden ? { sucursal: e.orden.sucursal, folio: e.orden.folio, estatus_kepler: estatus } : null,
    sucursales,
    renglones,
    total: { cajas, por_sucursal: porSucursal, en_unidad, sin_factor: sinFactor },
    cuadre: {
      medido: comparar,
      cuadra: !comparar ? null : hayDiferencia ? false : noComparables + enCamino > 0 ? null : true,
      sin_medir: sinMedir ?? (noMedido || null),
      solo_en_orden: soloEnOrden,
      edicion: e.edicion,
      edicion_sin_reflejar: enCamino > 0,
    },
  };
}
