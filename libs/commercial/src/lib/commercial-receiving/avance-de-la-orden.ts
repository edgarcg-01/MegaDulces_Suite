import type { AvanceDeLaOrden, ContraLoPedido, ProductoParaCaja } from '@megadulces/contracts';
import { esKilo, mismoSku } from './vale-de-la-oc';

/**
 * `[PQ.112.23]` **Cuánto va de una orden, de verdad** (DR46, Edgar 2026-12-31). Todo se compara en la unidad base de la ficha y
 * un producto sólo cuenta completo: con una caja de 138 la orden no va «1 de 1».
 */

type Ficha = Pick<ProductoParaCaja, 'unidad_base' | 'caja'>;
/** Por SKU comparable, en unidad base. `null`: se espera, pero no se sabe cuánto es en unidad base. */
export type PorProducto = ReadonlyMap<string, number | null>;

const EPS = 0.0005;
const enMilesimas = (n: number): number => Math.round(n * 1000) / 1000;

/**
 * Lo pedido en la compra, en unidad base. ⛔ La compra sí va en la unidad de su etiqueta cuando dice caja; el vale y la orden de
 * entrada no. Medido en Padre Hidalgo el 2026-12-31, pedido contra lo que entró: 807 de 865 renglones PAQ y 295 de 304 PZA son
 * iguales tal cual; los CJA sólo coinciden multiplicados por las piezas de la caja. Sin caja en la ficha no se sabe: `null`.
 */
export function pedidoEnBase(cantidad: number, etiqueta: string | null | undefined, ficha: Ficha | undefined): number | null {
  if (!ficha || !Number.isFinite(cantidad)) return null;
  if (!/^(CJA|CAJA|CJ)$/i.test(String(etiqueta ?? '').trim()) || esKilo(ficha.unidad_base)) return enMilesimas(cantidad);
  return ficha.caja && ficha.caja.uxc > 0 ? enMilesimas(cantidad * ficha.caja.uxc) : null;
}

/** Suma por SKU comparable. Un renglón que no se sabe cuánto es deja el producto sin medida. */
export function sumarPorProducto(renglones: Iterable<{ sku: string; base: number | null }>): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const r of renglones) {
    const k = mismoSku(r.sku);
    if (!k) continue;
    const ya = m.has(k) ? m.get(k)! : 0;
    m.set(k, ya == null || r.base == null ? null : enMilesimas(ya + r.base));
  }
  return m;
}

export const completo = (van: number, de: number | null): boolean => de != null && van >= de - EPS;

export function avanceDeLaOrden(esperado: PorProducto, escaneado: ReadonlyMap<string, number>, fichas: ReadonlyMap<string, Ficha>): AvanceDeLaOrden {
  let completos = 0;
  let deMas = 0;
  let van = 0;
  let de = 0;
  let enCajas = esperado.size > 0;
  for (const [sku, base] of esperado) {
    const lleva = escaneado.get(sku) ?? 0;
    if (completo(lleva, base)) completos++;
    if (base != null && lleva > base + EPS) deMas++;
    const ficha = fichas.get(sku);
    const uxc = ficha?.caja && !esKilo(ficha.unidad_base) ? ficha.caja.uxc : 0;
    if (base == null || !(uxc > 0) || base % uxc !== 0 || lleva % uxc !== 0) { enCajas = false; continue; }
    de += base / uxc;
    van += lleva / uxc;
  }
  return { completos, productos: esperado.size, escaneados: [...escaneado.values()].filter((n) => n > 0).length, de_mas: deMas, cajas: enCajas && de > 0 ? { van, de } : null };
}

/** Lo que llegó contra lo que se pidió. Lo que llegó sin pedirse es «de más». */
export function contraLoPedido(pedido: PorProducto, llego: ReadonlyMap<string, number>): ContraLoPedido {
  const r: ContraLoPedido = { llegaron: 0, pedidos: pedido.size, de_menos: 0, de_mas: 0, sin_comparar: 0 };
  for (const [sku, base] of pedido) {
    const n = llego.get(sku) ?? 0;
    if (base == null) { r.sin_comparar++; if (n > 0) r.llegaron++; continue; }
    if (n < base - EPS) r.de_menos++;
    else r.llegaron++;
    if (n > base + EPS) r.de_mas++;
  }
  for (const [sku, n] of llego) if (n > 0 && !pedido.has(sku)) r.de_mas++;
  return r;
}

/**
 * En qué se distingue una orden por llegar de las otras de su proveedor: qué trae sólo ella, o cuánto repite. Con un proveedor
 * de tres órdenes, es lo que dice cuál llegó. Si la mitad o más de sus productos entró DESPUÉS con otra orden, se dice primero.
 */
export function pistaDeLaOrden(
  orden: { folio: string; productos: ReadonlyMap<string, string | null> },
  hermanas: ReadonlyArray<{ folio: string; productos: ReadonlyMap<string, string | null> }>,
  yaEntro: { oc: string; productos: number } | null,
): string | null {
  const total = orden.productos.size;
  if (!total) return null;
  if (yaEntro && yaEntro.productos * 2 >= total) {
    return yaEntro.productos >= total
      ? `${total === 1 ? 'Su producto entró' : `Sus ${total} productos entraron`} después con la OC ${yaEntro.oc}`
      : `${yaEntro.productos} de los ${total} entraron después con la OC ${yaEntro.oc}`;
  }
  if (!hermanas.length) return null;
  const sola = [...orden.productos].filter(([sku]) => !hermanas.some((h) => h.productos.has(sku)));
  if (sola.length) {
    const nombres = sola.slice(0, 2).map(([sku, nombre]) => nombre ?? sku);
    const mas = sola.length - nombres.length;
    return `Sólo ésta trae ${mas ? `${nombres.join(', ')} y ${mas} más` : nombres.join(' y ')}`;
  }
  const repite = hermanas
    .map((h) => ({ folio: h.folio, n: [...orden.productos.keys()].filter((sku) => h.productos.has(sku)).length }))
    .sort((a, b) => b.n - a.n)[0];
  if (!repite?.n) return null;
  return repite.n === total
    ? `${total === 1 ? 'Su producto también viene' : `Sus ${total} productos también vienen`} en la OC ${repite.folio}`
    : `${repite.n} de sus productos también ${repite.n === 1 ? 'viene' : 'vienen'} en la OC ${repite.folio}`;
}

/** «Juan Carlos Pérez Gómez» → «Juan Carlos P.»; «Rosa Díaz» → «Rosa D.». */
export function nombreCorto(nombre: string | null | undefined): string | null {
  const p = String(nombre ?? '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return null;
  const dePila = p.length >= 4 ? 2 : 1;
  const titulo = (x: string): string => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase();
  return [...p.slice(0, dePila).map(titulo), ...(p[dePila] ? [`${p[dePila].charAt(0).toUpperCase()}.`] : [])].join(' ');
}
