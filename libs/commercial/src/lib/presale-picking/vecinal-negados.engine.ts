/**
 * `[MV.5]` Productos negados de la preventa vecinal — reglas puras (sin base ni HTTP; se prueban solas
 * en vecinal-negados.engine.spec.ts).
 *
 * «Negado» = lo que el cliente pidió y NO le salió. Se mide en el SURTIDO, que es donde se sabe de verdad
 * (`commercial.presale_picks.report`: `removed` = no hubo nada, `adjusted` = hubo menos):
 *
 *   negado = pedido − surtido − lo que la caja completó después (`review.lines[].final − picked`, si > 0)
 *
 *  · Lo que el surtidor quitó porque «lo pidió quitar el vendedor o el cliente» NO es negado: se cuenta
 *    aparte (`excluded_requested_removal`) para que la cifra no lo esconda.
 *  · Si la caja dejó MENOS de lo surtido, eso no es existencia: lo mide la vista de Cajeras, aquí no.
 *  · Un renglón cambiado por otro producto sigue siendo negado (no hubo ESE producto); se dice el cambio.
 *
 * Importe (con IVA), probado contra prod el 2026-11-18 —`line_total = cantidad base × unit_price ×
 * (1 − descuento%) × (1 + tax_rate)` cuadró en 3,453 de 3,453 renglones de preventa—:
 *
 *   importe = negado (presentación) × factor × unit_price × (1 − discount_percent/100) × (1 + tax_rate)
 *
 * Si no hay con qué (reporte anterior a `[MCP.10]` sin renglón ni copia, o la unidad no cuadra con el
 * factor), el importe es `null` y se cuenta en `lines_without_price`: nunca se suma como cero.
 *
 * «¿Se veía agotado al agendar?» sale de `commercial.order_stock_notices` (`[DN.6]`, desde el
 * 2026-11-09). Un pedido sin registro ahí es `null` («sin dato»), no `false`.
 */
import type {
  PresalePickReport,
  PresalePickReportLine,
  PresaleReviewResult,
  VecinalDeniedOrder,
  VecinalDeniedProductRow,
  VecinalDeniedTotals,
} from '@megadulces/contracts';

/** El motivo del surtidor que NO es negado: lo quitaron a pedido del vendedor o del cliente. */
export const MOTIVO_NO_NEGADO = 'lo_pidio_quitar';

/** Lo que el motor necesita de un surtido terminado (con su pedido). */
export interface PickParaNegados {
  order_id: string;
  code: string;
  customer_id: string | null;
  customer_name: string | null;
  seller_name: string | null;
  finished_at: string | Date;
  report: PresalePickReport | null;
  review: PresaleReviewResult | null;
}

/** El precio de un renglón que sigue vivo en `order_lines` (los `adjusted`). Cantidad en unidad BASE. */
export interface RenglonVivoNegado {
  product_id: string;
  sku: string | null;
  unit_price: number;
  discount_percent: number | null;
  tax_rate: number | null;
  qty_unit: string | null;
  qty_factor: number | null;
}

/** Lo que registró el aviso al agendar, por pedido y producto (sólo filas vigentes). */
export type AvisosAlAgendar = Map<string, Map<string, string>>;

export interface FuentesNegados {
  /** El renglón vivo de un `adjusted`, por `line_id`. */
  vivo: (lineId: string) => RenglonVivoNegado | undefined;
  /** El SKU de un producto que ya no tiene renglón (`removed`). */
  skuDe: (productId: string) => string | null;
  /** `order_id → (product_id → stock_state)`. Un pedido ausente = sin registro. */
  avisos: AvisosAlAgendar;
}

const EPS = 1e-9;
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => +n.toFixed(3);
const iso = (v: string | Date) => (v instanceof Date ? v : new Date(v)).toISOString();
const mismaUnidad = (a: string | null | undefined, b: string | null | undefined) =>
  String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

/**
 * Cuántas unidades BASE trae una unidad de la presentación del reporte. `null` si no se puede afirmar
 * (la unidad del reporte no es la del renglón y tampoco es la base).
 */
export function factorDe(unidadReporte: string, qtyUnit: string | null, qtyFactor: number | null): number | null {
  const f = Number(qtyFactor);
  if (qtyUnit && f > 0 && mismaUnidad(unidadReporte, qtyUnit)) return f;
  // `cantidadMostrada` cae a la unidad BASE («PZA») sin sello o cuando la presentación no divide exacto.
  if (mismaUnidad(unidadReporte, 'PZA')) return 1;
  // Con unidad pero sin factor (p. ej. KG), la cantidad mostrada ya es la base.
  if (qtyUnit && !(f > 0) && mismaUnidad(unidadReporte, qtyUnit)) return 1;
  return null;
}

/** Importe con IVA de `negado` unidades de la presentación. `null` = no hay con qué calcularlo. */
export function importeNegado(
  negado: number,
  unidadReporte: string,
  precio: { unit_price: number; discount_percent: number | null; tax_rate: number | null; qty_unit: string | null; qty_factor: number | null } | null | undefined,
): number | null {
  if (!precio) return null;
  const up = Number(precio.unit_price);
  if (!Number.isFinite(up) || up < 0) return null;
  const f = factorDe(unidadReporte, precio.qty_unit, precio.qty_factor);
  if (f == null) return null;
  const d = Number(precio.discount_percent) || 0;
  const t = Number(precio.tax_rate) || 0;
  return r2(negado * f * up * (1 - d / 100) * (1 + t));
}

/** ¿Se veía agotado (o no se maneja) al agendar? `null` = el pedido o el producto no tienen registro. */
export function avisadoAlAgendar(avisos: AvisosAlAgendar, orderId: string, productId: string | null): boolean | null {
  const delPedido = avisos.get(orderId);
  if (!delPedido || !productId) return null;
  const st = delPedido.get(productId);
  if (st === 'agotado' || st === 'no_se_maneja') return true;
  if (st === 'con_existencia') return false;
  return null; // pendiente, sin_dato o sin fila para ese producto: no se afirma nada
}

/** Un renglón negado, ya resuelto, antes de agrupar por producto. */
interface Negado {
  key: string;
  product_id: string | null;
  sku: string | null;
  product_name: string;
  customer: string;
  order: VecinalDeniedOrder;
}

/**
 * Los productos negados del periodo, el de más importe primero. Recibe TODOS los surtidos terminados del
 * periodo (también los completos: cuentan en `orders_finished`).
 */
export function productosNegados(picks: PickParaNegados[], fuentes: FuentesNegados): { rows: VecinalDeniedProductRow[]; totals: VecinalDeniedTotals } {
  const totals: VecinalDeniedTotals = {
    orders_finished: picks.length,
    orders_with_denied: 0,
    lines: 0,
    amount: 0,
    lines_without_price: 0,
    excluded_requested_removal: 0,
    covered_by_cashier: 0,
    predicted: 0,
    predicted_known: 0,
  };
  const negados: Negado[] = [];

  for (const p of picks) {
    const rep = p.report;
    if (!rep) continue;
    const subs = rep.substituted ?? [];
    const finalDe = (key: string | null | undefined): number | null => {
      if (!key) return null;
      const l = p.review?.lines?.find((x) => x.key === key);
      return l ? Number(l.final) : null;
    };
    let alguno = false;

    const procesar = (r: PresalePickReportLine, keyRevision: string | null, tipo: 'removed' | 'adjusted') => {
      if (r.reason === MOTIVO_NO_NEGADO) { totals.excluded_requested_removal++; return; }
      const ordered = Number(r.ordered);
      const picked = Number(r.picked);
      const fin = finalDe(keyRevision);
      const completo = fin != null && fin > picked + EPS ? fin - picked : 0;
      const negado = ordered - picked - completo;
      if (negado <= EPS) {
        if (completo > 0) totals.covered_by_cashier++;
        return;
      }
      if (completo > 0) totals.covered_by_cashier++;

      const vivo = tipo === 'adjusted' && r.line_id ? fuentes.vivo(r.line_id) : undefined;
      const productId = tipo === 'removed' ? r.restore?.product_id ?? null : vivo?.product_id ?? null;
      const precio = tipo === 'removed' ? r.restore ?? null : vivo;
      const amount = importeNegado(negado, r.unit, precio);
      const sub = r.line_id ? subs.find((s) => s.for_line_id === r.line_id) : undefined;
      const predicted = avisadoAlAgendar(fuentes.avisos, p.order_id, productId);

      totals.lines++;
      if (amount == null) totals.lines_without_price++; else totals.amount += amount;
      if (predicted != null) { totals.predicted_known++; if (predicted) totals.predicted++; }
      alguno = true;

      negados.push({
        key: productId ?? `nombre:${r.product_name.trim().toUpperCase()}`,
        product_id: productId,
        sku: productId ? (tipo === 'removed' ? fuentes.skuDe(productId) : vivo?.sku ?? null) : null,
        product_name: r.product_name,
        customer: p.customer_id ?? p.customer_name ?? p.order_id,
        order: {
          order_id: p.order_id,
          code: p.code,
          customer_name: p.customer_name,
          seller_name: p.seller_name,
          finished_at: iso(p.finished_at),
          unit: r.unit,
          ordered: r3(ordered),
          denied: r3(negado),
          completed_by_cashier: r3(completo),
          amount,
          reason: r.reason ?? null,
          substitute: sub ? `${sub.quantity} ${sub.unit} ${sub.product_name}` : null,
          predicted,
        },
      });
    };

    (rep.removed ?? []).forEach((r, i) => procesar(r, `borrado:${i}`, 'removed'));
    (rep.adjusted ?? []).forEach((r) => procesar(r, r.line_id ?? null, 'adjusted'));
    if (alguno) totals.orders_with_denied++;
  }
  totals.amount = r2(totals.amount);

  const por = new Map<string, Negado[]>();
  for (const n of negados) (por.get(n.key) ?? por.set(n.key, []).get(n.key)!).push(n);

  const rows: VecinalDeniedProductRow[] = [];
  for (const [key, ns] of por) {
    const unidades = new Map<string, { unit: string; ordered: number; denied: number }>();
    const motivos: Record<string, number> = {};
    let monto = 0, sinPrecio = 0, cambiados = 0, avisados = 0, conDato = 0;
    for (const n of ns) {
      const o = n.order;
      const u = unidades.get(o.unit) ?? unidades.set(o.unit, { unit: o.unit, ordered: 0, denied: 0 }).get(o.unit)!;
      u.ordered += o.ordered; u.denied += o.denied;
      const m = o.reason ?? 'sin_motivo';
      motivos[m] = (motivos[m] ?? 0) + 1;
      if (o.amount == null) sinPrecio++; else monto += o.amount;
      if (o.substitute) cambiados++;
      if (o.predicted != null) { conDato++; if (o.predicted) avisados++; }
    }
    const primero = ns[0];
    rows.push({
      key,
      product_id: primero.product_id,
      sku: ns.find((n) => n.sku)?.sku ?? null,
      product_name: primero.product_name,
      orders: new Set(ns.map((n) => n.order.order_id)).size,
      customers: new Set(ns.map((n) => n.customer)).size,
      quantities: [...unidades.values()].map((u) => ({ unit: u.unit, ordered: r3(u.ordered), denied: r3(u.denied) })).sort((a, b) => b.denied - a.denied),
      // Si NINGÚN renglón trae precio no hay importe; si faltan algunos, la suma es parcial y lo dice `lines_without_price`.
      amount: sinPrecio === ns.length ? null : r2(monto),
      lines_without_price: sinPrecio,
      substituted: cambiados,
      predicted: avisados,
      predicted_known: conDato,
      reasons: motivos,
      detail: ns.map((n) => n.order).sort((a, b) => b.finished_at.localeCompare(a.finished_at)),
    });
  }
  rows.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || b.orders - a.orders || a.product_name.localeCompare(b.product_name));
  return { rows, totals };
}
