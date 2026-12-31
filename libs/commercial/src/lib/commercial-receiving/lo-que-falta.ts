import type { AvanceDeLaOrden, RenglonQueFalta } from '@megadulces/contracts';
import type { Knex } from 'knex';
import { avanceDeLaOrden, completo, type PorProducto } from './avance-de-la-orden';
import type { RenglonDelVale } from './kepler-orden-entrada';
import { completarFichas, leerDelVale, leerPedido, type Fichas } from './lo-que-se-espera';
import type { RecibidoDelProducto } from './orden-entrada-kepler.pasada';
import { esKilo, mismoSku, porContar } from './vale-de-la-oc';
import { leerLoQueEntro } from './ya-entro-con-otra';

/**
 * `[PQ.112.23]` **Lo que falta para terminar una recepción** (DR46, Edgar 2026-12-31): contra su vale; sin vale, contra lo que ya
 * entró a Kepler; sin eso, contra lo que se pidió. Es la misma cuenta del avance de la lista.
 */
export interface LoQueFalta {
  faltan: RenglonQueFalta[];
  avance: AvanceDeLaOrden | null;
  /** La orden de entrada que Kepler ya tiene. */
  entrada: string | null;
}

export async function leerLoQueFalta(trx: Knex, tenantId: string, sucursal: string, folio: string, recibido: readonly RecibidoDelProducto[]): Promise<LoQueFalta> {
  const fichas: Fichas = new Map();
  const entraron = await leerLoQueEntro(trx, sucursal, [folio]);
  const entrada = [...new Set(entraron.map((e) => e.entrada))].sort().at(-1) ?? null;
  const nombres = new Map<string, { sku: string; nombre: string | null }>();
  let esperado: PorProducto | undefined = (await leerDelVale(trx, sucursal, [folio])).get(folio);
  if (!esperado?.size && entraron.length) {
    const m = new Map<string, number>();
    for (const e of entraron) m.set(e.sku, (m.get(e.sku) ?? 0) + e.base);
    esperado = m;
  }
  if (!esperado?.size) {
    const pedido = (await leerPedido(trx, tenantId, sucursal, [folio], fichas)).get(folio) ?? new Map();
    for (const [k, p] of pedido) nombres.set(k, { sku: p.sku, nombre: p.nombre });
    esperado = new Map([...pedido].map(([k, p]) => [k, p.base]));
  }
  await completarFichas(trx, sucursal, [...esperado.keys(), ...recibido.map((r) => r.sku)], fichas);
  for (const [k, f] of fichas) if (!nombres.has(k)) nombres.set(k, { sku: f.sku, nombre: f.nombre });
  const lleva = porSku(recibido);
  return { faltan: loQueFalta(esperado, lleva, fichas, nombres), avance: esperado.size ? avanceDeLaOrden(esperado, lleva, fichas) : null, entrada };
}

function porSku(recibido: readonly RecibidoDelProducto[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of recibido) m.set(mismoSku(r.sku), (m.get(mismoSku(r.sku)) ?? 0) + r.cantidad);
  return m;
}

/** Lo que se espera y no está completo. Lo que no se sabe cuánto es en unidad base sólo falta si no se ha escaneado nada. */
export function loQueFalta(
  esperado: PorProducto, lleva: ReadonlyMap<string, number>, fichas: Readonly<Pick<Fichas, 'get'>>, nombres: ReadonlyMap<string, { sku: string; nombre: string | null }>,
): RenglonQueFalta[] {
  const r: RenglonQueFalta[] = [];
  for (const [k, de] of esperado) {
    const van = lleva.get(k) ?? 0;
    if (de == null ? van > 0 : completo(van, de)) continue;
    const ficha = fichas.get(k);
    r.push({
      sku: nombres.get(k)?.sku ?? k, nombre: nombres.get(k)?.nombre ?? null, unidad_base: ficha?.unidad_base ?? null, van, de: de ?? 0,
      van_en: ficha ? porContar(van, ficha) : null, de_en: ficha && de != null ? porContar(de, ficha) : null,
      por_caja: ficha?.caja && !esKilo(ficha.unidad_base) ? ficha.caja.uxc : null,
    });
  }
  return r;
}

/** «68 cajas», si todo lo que falta se cuenta en cajas completas; si no, «2 productos». */
export function cuantoFalta(faltan: readonly RenglonQueFalta[]): string {
  let cajas = 0;
  for (const f of faltan) {
    if (!f.de_en || !f.van_en || f.de_en.sueltas || f.van_en.sueltas) return `${faltan.length} producto${faltan.length === 1 ? '' : 's'}`;
    cajas += f.de_en.cajas - f.van_en.cajas;
  }
  return `${cajas} caja${cajas === 1 ? '' : 's'}`;
}

/** Lo que falta está aquí, sin escanear: de cada producto se recibe lo escaneado o lo que trae el vale, lo que sea más. */
export function recibidoConElVale(recibido: readonly RecibidoDelProducto[], delVale: readonly RenglonDelVale[]): RecibidoDelProducto[] {
  const lleva = porSku(recibido);
  const sale = new Map(recibido.map((r) => [mismoSku(r.sku), { sku: r.sku, cantidad: lleva.get(mismoSku(r.sku))! }]));
  const trae = new Map<string, { sku: string; cantidad: number }>();
  for (const v of delVale) trae.set(mismoSku(v.sku), { sku: v.sku, cantidad: (trae.get(mismoSku(v.sku))?.cantidad ?? 0) + v.cantidad });
  for (const [k, v] of trae) if (v.cantidad > 0 && v.cantidad > (sale.get(k)?.cantidad ?? 0)) sale.set(k, { sku: sale.get(k)?.sku ?? v.sku, cantidad: v.cantidad });
  return [...sale.values()];
}
