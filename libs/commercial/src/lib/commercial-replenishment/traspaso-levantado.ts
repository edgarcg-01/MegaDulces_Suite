/**
 * `[PQ.197]` DT31/DT32 — **El renglón de traspaso y la unidad en que se levantó, del lado del servidor.**
 *
 * La regla (qué unidad vale) vive en `unidad-levantada.contract.ts`, para que la pantalla diga lo mismo.
 * Aquí está lo que sólo hace el servidor: revisarla al guardar, volver a revisarla antes de escribir en
 * Kepler, y juntar renglones sin mezclar unidades.
 *
 * ⚠️ Una requisición anterior a `[PQ.197]` no guardó la unidad: sus renglones pasan sin revisar y salen
 * como antes, en unidad base.
 */
import {
  RECHAZO_UNIDAD_LEVANTADA_MSG, baseLevantada, conCajaDelAlmacen, rechazoUnidadLevantada, unidadLevantadaDe,
  type UnidadLevantada,
} from '@megadulces/contracts';
import { cajasDeBase, type FilaFichaKepler } from './ficha-kepler';

/** Lo que trae el renglón: cajas (`final_qty`) y, si se guardó, en qué se levantó. `numeric` llega como texto. */
export interface RenglonLevantado {
  final_qty: string | number;
  order_qty?: string | number | null;
  order_uom?: string | null;
  order_uom_factor?: string | number | null;
}

/** Un renglón que no vale, con lo que se tecleó y por qué. */
export interface LevantadoNoValido { sku: string; motivo: string }

/** Lo que cabe en `purchase_requisition_lines.order_uom`. Los rótulos de Kepler son de 2 a 4 letras. */
const LARGO_UNIDAD = 12;

/** «24 PAQ»: lo tecleado, como se dice. */
const dicho = (u: UnidadLevantada): string => `${Number.isFinite(u.cantidad) ? u.cantidad : '¿?'} ${u.unidad || '(sin unidad)'}`;

/**
 * Al GUARDAR un traspaso nuevo: la unidad es obligatoria, y si se levantó en cajas, la caja es la de la
 * sucursal que pide. Devuelve lo que se guarda, o por qué no vale.
 */
export function levantadaParaGuardar(l: RenglonLevantado, piezasPorCaja: number | null | undefined):
  { ok: true; valor: UnidadLevantada } | { ok: false; motivo: string } {
  const tecleada = unidadLevantadaDe(l);
  const u = tecleada ? conCajaDelAlmacen(tecleada, { cajas: Number(l.final_qty), piezasPorCaja }) : null;
  const no = rechazoUnidadLevantada(u, { cajas: Number(l.final_qty), piezasPorCaja });
  if (!no && u!.unidad.length > LARGO_UNIDAD) return { ok: false, motivo: `«${u!.unidad.slice(0, 20)}…» no es una unidad de Kepler` };
  if (!no) return { ok: true, valor: u! };
  if (!u) return { ok: false, motivo: RECHAZO_UNIDAD_LEVANTADA_MSG[no] };
  return {
    ok: false,
    motivo: `${dicho(u)}: ${RECHAZO_UNIDAD_LEVANTADA_MSG[no]}`
      + (no !== 'no_cuadra' ? '' : Number(piezasPorCaja) > 1
        ? ` (la caja de la sucursal que pide es de ${Number(piezasPorCaja)}: pídelo en cajas)` : ' (la sucursal que pide lo maneja sin caja)'),
  };
}

/**
 * Antes de ESCRIBIR en Kepler, renglón por renglón y antes de juntarlos: la caja pudo cambiar desde que se
 * guardó, y entonces las dos cantidades ya no dicen lo mismo. No se elige una: se dice.
 */
export function levantadosNoValidos(lineas: ReadonlyArray<RenglonLevantado & { sku: string; box_factor?: string | number | null }>): LevantadoNoValido[] {
  const no: LevantadoNoValido[] = [];
  for (const l of lineas) {
    const u = unidadLevantadaDe(l);
    if (!u) continue;
    const mal = rechazoUnidadLevantada(u, { cajas: Number(l.final_qty), piezasPorCaja: l.box_factor == null ? null : Number(l.box_factor) });
    if (mal) no.push({ sku: l.sku, motivo: `${dicho(u)} ×${u.factor} contra ${Number(l.final_qty)} cajas de ${l.box_factor == null ? '¿?' : Number(l.box_factor)}: ${RECHAZO_UNIDAD_LEVANTADA_MSG[mal]}` });
  }
  return no;
}

/** Cuatro decimales: los de `order_uom_factor`. Quita el ruido de dividir (59.25 ÷ 3). */
const r4 = (n: number): number => Math.round(n * 10000) / 10000;

/** La unidad levantada de un renglón que guarda cantidad, unidad y su equivalente en base (el pedido a mano). */
export function levantadaDeBase(r: { cantidad: number; unidad: string | null; cantidad_base: number }): UnidadLevantada {
  return { cantidad: r.cantidad, unidad: String(r.unidad ?? '').trim().toUpperCase(), factor: r4(r.cantidad_base / r.cantidad) };
}

/**
 * En qué se levantó un renglón del SUGERIDO de Autoabasto: lo que la persona dejó (`ajuste`) o, si no lo
 * tocó, lo que la pantalla le propuso (`a_pedir`), que es lo que aceptó al mandarlo.
 */
export function levantadaDelSugerido(
  linea: { ajuste: { cantidad: number; unidad: string | null } | null; a_pedir: { cantidad: number; unidad: string | null } },
  efectivoBase: number,
): UnidadLevantada {
  const lo = linea.ajuste ?? linea.a_pedir;
  return levantadaDeBase({ cantidad: lo.cantidad, unidad: lo.unidad, cantidad_base: efectivoBase });
}

/** La ficha de Kepler como la trae `analytics.v_kepler_unit_ladder`, con los nombres de `kdii`. */
export function filaDeEscalera(f: {
  u1_label: unknown; u2_label: unknown; u3_label: unknown; f2_cap: unknown; f3_cap: unknown; costo1: unknown; costo2: unknown; costo3: unknown;
}): FilaFichaKepler {
  return { c11: f.u1_label, c80: f.u2_label, c81: f.f2_cap, c83: f.u3_label, c84: f.f3_cap, c77: f.costo1, c78: f.costo2, c79: f.costo3 };
}

/** El mensaje: cuántos y cuáles, que es lo que se arregla. */
export function mensajeLevantados(no: readonly LevantadoNoValido[], tope = 5): string {
  return no.slice(0, tope).map((x) => `${x.sku} — ${x.motivo}`).join('; ') + (no.length > tope ? `; y ${no.length - tope} más` : '');
}

/**
 * Junta los renglones del mismo producto **sólo si se levantaron en la misma unidad**: una caja y 6
 * paquetes son dos renglones, como se pidieron. Los que no guardaron la unidad se juntan entre sí.
 *
 * ⛔ Las cajas del renglón juntado salen de lo levantado, no de sumar `final_qty`: cada sumando ya viene
 * recortado a tres decimales (dos de una pieza en caja de 3 son 0.333 + 0.333 = 0.666, y dos piezas son
 * 0.667) y el recorte sumado haría que las dos cantidades dejaran de cuadrar.
 */
export function juntarPorUnidad<T extends RenglonLevantado & { sku: string; line_cost: string | number | null; box_factor: string | number | null }>(
  lineas: readonly T[],
): T[] {
  const por = new Map<string, T>();
  for (const l of lineas) {
    const u = unidadLevantadaDe(l);
    const k = u ? `${l.sku}|${u.unidad}|${u.factor}` : `${l.sku}|`;
    const v = por.get(k);
    if (!v) { por.set(k, { ...l }); continue; }
    v.line_cost = Number(v.line_cost) + Number(l.line_cost);
    if (u) {
      const cantidad = Math.round((Number(v.order_qty) + u.cantidad) * 1000) / 1000;
      v.order_qty = cantidad;
      v.final_qty = Number(v.box_factor) > 0
        ? cajasDeBase(baseLevantada({ ...u, cantidad }), Number(v.box_factor)) : Number(v.final_qty) + Number(l.final_qty);
    } else {
      v.final_qty = Number(v.final_qty) + Number(l.final_qty);
    }
  }
  return [...por.values()];
}
