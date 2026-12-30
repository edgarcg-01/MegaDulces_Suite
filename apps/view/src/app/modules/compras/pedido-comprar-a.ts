import type { BuyFromCaptured, BuyFromCostIssue, BuyFromCostSource, BuyFromProduct, BuyFromReceipt } from '@megadulces/contracts';

/**
 * `[PQ.203]` «Se le compra a» en la mesa: qué proveedor lleva cada producto de una línea encendida y con qué costo.
 * Aislado de Angular para probarlo. Las reglas de la propuesta y del costo son del servidor (`comprar-a.ts`); aquí
 * sólo se aplica lo que él contestó y lo que la persona eligió.
 */
export interface ProveedorRef { id: string; name: string }

export type CostoComprarA =
  | { estado: 'ok'; costo: number; fuente: BuyFromCostSource; recibo: BuyFromReceipt | null; confirmado: boolean; motivo: string | null }
  /** `referencia` y `recordado` sólo se muestran: el costo cuenta hasta que la persona lo captura o lo confirma. */
  | { estado: 'falta'; motivo: string; referencia?: { costo: number; fecha: string }; recordado?: BuyFromCaptured }
  | { estado: 'sin_proveedor' | 'cargando' | 'error' };

const MOTIVO: Record<BuyFromCostIssue, string> = {
  no_receipts: 'no ha entregado este producto en 12 meses',
  no_cost: 'su última entrada no trae costo',
  looks_taxed: 'su última entrada parece traer impuestos en el costo',
  looks_other_unit: 'su última entrada parece estar en otra unidad',
  code_changed_owner: 'su clave cambió de dueño en Kepler',
  no_box_factor: 'no se sabe cuántas unidades trae la caja',
};

/** Lo que eligió la persona gana; si no, lo que propone el servidor. `null` = hay que elegir. */
export function proveedorDe(oferta: BuyFromProduct | undefined, elegido: ProveedorRef | undefined): ProveedorRef | null {
  if (elegido) return elegido;
  const p = oferta?.options.find((o) => o.code === oferta.proposed.code);
  if (p?.supplier_id) return { id: p.supplier_id, name: p.name ?? p.code };
  // La línea se propone aunque su clave no salga entre las opciones con ficha.
  return oferta && oferta.proposed.code === oferta.line.code ? { id: oferta.line.supplier_id, name: oferta.line.name } : null;
}

/** El costo por caja, sin impuestos, de ESE proveedor en ESE almacén (D61). Lo capturado sólo cuenta si está «por revisar». */
export function costoDeProveedor(oferta: BuyFromProduct, proveedorId: string, capturado: number | undefined): CostoComprarA {
  const o = oferta.options.find((x) => x.supplier_id === proveedorId);
  if (o?.cost.status === 'ok') {
    return { estado: 'ok', costo: o.cost.box_cost, fuente: 'last_receipt', recibo: o.cost.receipt, confirmado: o.cost.verified, motivo: null };
  }
  const motivo = MOTIVO[o?.cost.status === 'review' ? o.cost.issue : 'no_receipts'];
  const recordado = oferta.captured?.find((x) => x.supplier_id === proveedorId);
  return capturado != null && capturado > 0
    ? { estado: 'ok', costo: capturado, fuente: 'captured', recibo: null, confirmado: true, motivo }
    : { estado: 'falta', motivo, ...(o?.cost.status === 'review' && o.cost.last_box_cost && o.cost.receipt
      ? { referencia: { costo: o.cost.last_box_cost, fecha: o.cost.receipt.date } } : {}),
    ...(recordado ? { recordado } : {}) };
}

export interface ResumenComprarA {
  estado: CostoComprarA['estado'];
  /** Si no es el mismo en todas las sucursales, de cuánto a cuánto. */
  min: number | null; max: number | null;
  recibo: BuyFromReceipt | null;
  confirmado: boolean;
  /** Por qué se captura el costo. Se conserva ya capturado, para poder corregirlo. */
  motivo: string | null;
  /** Lo que se propone mientras falta: lo capturado hace 30 días o menos, y lo que dice la última entrada. */
  recordado?: BuyFromCaptured;
  referencia?: { min: number; max: number; fecha: string };
}
/** «$1,200.00», o de cuánto a cuánto si cambia por sucursal. */
export function textoCosto({ min, max }: Pick<ResumenComprarA, 'min' | 'max'>): string {
  const f = (v: number) => v.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  if (min == null || max == null) return '—';
  return max - min < 0.005 ? f(min) : `${f(min)} a ${f(max)}`;
}
const PRIMERO: CostoComprarA['estado'][] = ['error', 'cargando', 'sin_proveedor', 'falta', 'ok'];

/** Un producto con varias sucursales, en un renglón: manda lo que falta. */
export function resumir(costos: readonly CostoComprarA[]): ResumenComprarA {
  const estado = PRIMERO.find((e) => costos.some((c) => c.estado === e)) ?? 'cargando';
  const ok = costos.filter((c): c is Extract<CostoComprarA, { estado: 'ok' }> => c.estado === 'ok');
  const falta = costos.find((c): c is Extract<CostoComprarA, { estado: 'falta' }> => c.estado === 'falta');
  const montos = ok.map((c) => c.costo);
  const refs = costos.flatMap((c) => (c.estado === 'falta' && c.referencia ? [c.referencia] : []));
  return {
    estado, min: montos.length ? Math.min(...montos) : null, max: montos.length ? Math.max(...montos) : null,
    recibo: ok.find((c) => c.recibo)?.recibo ?? null, confirmado: ok.every((c) => c.confirmado),
    motivo: falta?.motivo ?? ok.find((c) => c.motivo)?.motivo ?? null,
    ...(falta?.recordado ? { recordado: falta.recordado } : {}),
    ...(refs.length ? { referencia: { min: Math.min(...refs.map((x) => x.costo)), max: Math.max(...refs.map((x) => x.costo)), fecha: refs[0].fecha } } : {}),
  };
}

export interface GrupoProveedores { label: string; items: { label: string; value: string; disabled?: boolean }[] }

/** Las opciones del selector, cada proveedor una sola vez: quien ha traído esto, quien trae la línea, y los demás. */
export function gruposDeProveedores(
  loEntregaron: readonly ProveedorRef[], deLaLinea: readonly ProveedorRef[], todos: readonly ProveedorRef[],
  /** Entregaron en Kepler y no tienen ficha en la Suite: se ven, y no se pueden elegir. */
  sinFicha: readonly string[] = [],
): GrupoProveedores[] {
  const vistos = new Set<string>();
  const grupo = (label: string, xs: readonly ProveedorRef[]): GrupoProveedores => ({
    label, items: xs.filter((x) => !vistos.has(x.id) && vistos.add(x.id)).map((x) => ({ label: x.name, value: x.id })),
  });
  const primero = grupo('Lo han entregado', loEntregaron);
  primero.items.push(...sinFicha.map((n) => ({ label: `${n} (sin alta en la Suite)`, value: `sin-ficha:${n}`, disabled: true })));
  return [primero, grupo('Entregan otros productos de la línea', deLaLinea), grupo('Otros proveedores', todos)]
    .filter((g) => g.items.length);
}
