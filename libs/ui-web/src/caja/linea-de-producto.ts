/**
 * [RD.CAJA.2] De un producto con precios a un renglón del ticket: qué presentación entra y qué mayoreo le toca.
 * Es la regla de `lineaDe` en `tienda-caja.component.ts`; esa pantalla la está editando otra sesión, así que su copia se
 * retira cuando se junte el cambio. Deuda con nombre: [RD.CAJA.2.D1].
 */
import type { EscalonCaja, LineaCaja } from './caja-motor';

export interface ProductoDeCaja {
  codigo: string;
  nombre: string;
  ivaPct: number;
  iepsPct: number;
  /** La base es la de factor 1; precios con impuestos. */
  unidades: readonly { u: string; precio_con_iva: number; factor: number }[];
  mayoreo: readonly { etiqueta: string; desde: number; precio_con_iva: number }[];
}

/** El renglón con cantidad 1, en la presentación pedida o en la base. `null` si el producto no trae ningún precio. */
export function lineaDeProducto(p: ProductoDeCaja, unidad: string | null): LineaCaja | null {
  const base = p.unidades.find((u) => u.factor === 1) ?? p.unidades[0];
  if (!base) return null;
  const escaleraDe = (u: string): EscalonCaja[] =>
    p.mayoreo.filter((t) => (t.etiqueta === 'paquete' ? u === 'PAQ' : u === base.u)).map((t) => ({ desde: t.desde, precio: t.precio_con_iva }));
  const presentaciones = p.unidades.map((u) => ({ unidad: u.u, lista: u.precio_con_iva, escalera: escaleraDe(u.u) }));
  const e = presentaciones.find((x) => x.unidad === unidad) ?? presentaciones.find((x) => x.unidad === base.u) ?? presentaciones[0];
  return {
    codigo: p.codigo, nombre: p.nombre, unidad: e.unidad, lista: e.lista, escalera: e.escalera,
    ivaPct: p.ivaPct, iepsPct: p.iepsPct, granel: /^KG/i.test(e.unidad), cantidad: 1, quitado: null, presentaciones,
  };
}
