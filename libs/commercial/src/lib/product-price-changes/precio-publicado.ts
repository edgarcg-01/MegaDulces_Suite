/**
 * `[CPK.1.7.3]` **Qué precio por volumen publica la Suite antes y después de un cambio** (plan `FASE_CPK` §4.17).
 *
 * El catálogo y los pedidos leen `analytics.product_volume_tiers`, que publica sólo el nivel 0 de cada unidad y sólo si
 * es defendible. La vista sabe decir el «antes»; el «después» todavía no existe en ningún lado, así que aquí se repite
 * su regla para UN producto. ⛔ Si cambia la vista, cambia esto: `precio-por-volumen.it.spec.ts` compara el «antes» de
 * aquí contra la vista, en base real, y frena si se separan. Funciones puras, salvo el SQL, que corre el servicio.
 */
import type { EstadoDePrecioEnServidor, PlanDePrecioEnServidor, TramoKepler } from '@megadulces/platform-core';
import type { ProductPricePublishedChangeDto, ProductPricePublishedTierDto, ProductPriceTierScaleDto } from '@megadulces/contracts';

/** El precio normal (lista base, una unidad). Sin renglón = el producto no está en el catálogo. */
export const PRECIO_NORMAL_SQL = `
  SELECT (SELECT max(bp.price)::text
            FROM commercial.product_prices bp
            JOIN commercial.price_lists pl ON pl.id = bp.price_list_id AND pl.tenant_id = p.tenant_id AND pl.code = 'BASE-MXN'
           WHERE bp.product_id = p.id AND bp.tenant_id = p.tenant_id AND bp.deleted_at IS NULL AND bp.min_qty = 1 AND bp.price > 0) AS normal
    FROM catalog.products p
   WHERE p.tenant_id = ?::uuid AND btrim(p.sku::text) = ? AND p.deleted_at IS NULL
   LIMIT 1`;
export interface FilaDelCatalogo { normal: string | null }

const CEDIS = '00';
const n = (v: string | null | undefined): number => Number(v ?? 0);

/** `mode() WITHIN GROUP (ORDER BY x)`: el que más se repite; si empatan, el menor. Los nulos no cuentan. */
function moda<T extends string | number>(valores: (T | null)[]): T | null {
  const cuenta = new Map<T, number>();
  for (const v of valores) if (v != null) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  let mejor: T | null = null;
  for (const [v, veces] of cuenta) {
    const actual = mejor == null ? 0 : (cuenta.get(mejor) as number);
    if (mejor == null || veces > actual || (veces === actual && v < mejor)) mejor = v;
  }
  return mejor;
}

/** a ÷ b a 4 decimales, a la mitad hacia arriba como `round(numeric, 4)`: con enteros, sin el error del punto flotante. */
function entre(a: number, b: number): string {
  const x = BigInt(Math.round(a * 1e6)) * 10000n, y = BigInt(Math.round(b * 1e6));
  const q = (2n * x + y) / (2n * y);
  return `${q / 10000n}.${String(q % 10000n).padStart(4, '0')}`;
}

type Resultado = { nivel: ProductPricePublishedTierDto; porQueNo: null } | { nivel: null; porQueNo: string };

/** Lo que la vista publica de cada unidad que tiene nivel 0. La unidad que no lo tiene no aparece. */
export function publicado(estados: EstadoDePrecioEnServidor[], catalogo: FilaDelCatalogo | null): Map<string, Resultado> {
  const salida = new Map<string, Resultado>();
  const tiendas = estados.filter((e) => e.servidor !== CEDIS), cedis = estados.filter((e) => e.servidor === CEDIS);
  const unidades = [0, 1, 2].map((i) => moda(tiendas.map((e) => e.ficha.unidades[i])));
  const factores = [1, moda(tiendas.map((e) => n(e.ficha.factores[1]))) ?? 0, moda(tiendas.map((e) => n(e.ficha.factores[2]))) ?? 0];
  const ceros = (de: EstadoDePrecioEnServidor[], u: string) => de.flatMap((e) => e.tramos.filter((t) => t.unidad === u && Math.round(n(t.nivel)) === 0));

  // El costo estándar de la vista (`v_kepler_standard_cost`) es el de la ficha por unidad base; toma el mayor de la red.
  const costo = Math.max(0, ...estados.map((e) => n(e.ficha.costos[0])));

  let vivos: { unidad: string; min_qty: number; price: string }[] = [];
  const no = (unidad: string, porQueNo: string) => salida.set(unidad, { nivel: null, porQueNo });
  for (const u of new Set(estados.flatMap((e) => e.tramos.map((t) => t.unidad)))) {
    // Mandan las sucursales; el CEDIS sólo si ninguna tiene ese nivel.
    const enTiendas = ceros(tiendas, u);
    const filas = enTiendas.length ? enTiendas : ceros(cedis, u);
    if (!filas.length) continue;
    const precio = moda(filas.map((t) => (t.precio == null ? null : n(t.precio)))), desde = moda(filas.map((t) => (t.desde == null ? null : n(t.desde))));
    const i = unidades.findIndex((x, k) => x === u && factores[k] > 0);
    if (!catalogo) no(u, 'el producto no está en el catálogo de la Suite');
    else if (i < 0) no(u, 'la ficha no dice cuántas unidades lleva');
    else if (!precio || precio < 0) no(u, 'no tiene precio');
    else vivos.push({ unidad: u, min_qty: Math.max(1, Math.round((desde ?? 0) * factores[i])), price: entre(precio, factores[i]) });
  }
  // Los mismos pasos de la vista y en su orden: uno por cantidad, no bajo el costo, cada vez más barato, bajo el normal.
  vivos.sort((a, b) => a.min_qty - b.min_qty || n(a.price) - n(b.price));
  const paso = (pasa: (v: (typeof vivos)[number], i: number, todos: typeof vivos) => boolean, porQueNo: string) => {
    vivos = vivos.filter((v, i, todos) => pasa(v, i, todos) || (no(v.unidad, porQueNo), false));
  };
  paso((v, i, t) => i === 0 || t[i - 1].min_qty !== v.min_qty, 'otra unidad da mejor precio desde la misma cantidad');
  paso((v) => !(costo > 0) || n(v.price) >= costo, 'queda bajo el costo');
  paso((v, i, t) => t.slice(0, i).every((x) => n(v.price) < n(x.price)), 'otro nivel da igual o mejor precio con menos cantidad');
  paso(() => catalogo?.normal != null, 'el producto no tiene precio normal en el catálogo');
  paso((v) => v.min_qty > 1, 'empieza en una sola unidad');
  paso((v) => n(v.price) < n(catalogo?.normal), 'no es más barato que el precio normal');
  for (const v of vivos) salida.set(v.unidad, { nivel: { min_qty: v.min_qty, price: v.price }, porQueNo: null });
  return salida;
}

/** Dónde guarda la ficha el costo, el markup y el precio de cada unidad. */
const EN_LA_FICHA: Record<string, ['costos' | 'markups' | 'precios', 0 | 1 | 2]> = {
  c77: ['costos', 0], c78: ['costos', 1], c79: ['costos', 2], c87: ['markups', 0], c88: ['markups', 1], c89: ['markups', 2],
  c90: ['precios', 0], c91: ['precios', 1], c92: ['precios', 2],
};

/** Los estados como quedarían con el plan ya capturado: los niveles y, en la ficha única, también la ficha. */
export function conElPlan(estados: EstadoDePrecioEnServidor[], planes: PlanDePrecioEnServidor[]): EstadoDePrecioEnServidor[] {
  return estados.map((e) => {
    const tramos = new Map<string, TramoKepler>(e.tramos.map((t) => [`${t.unidad}|${t.nivel}`, { ...t }]));
    const ficha = { ...e.ficha, costos: [...e.ficha.costos], markups: [...e.ficha.markups], precios: [...e.ficha.precios] } as typeof e.ficha;
    for (const c of planes.find((p) => p.servidor === e.servidor)?.casillas ?? []) {
      const enFicha = c.tabla === 'kdii' ? EN_LA_FICHA[c.campo] : undefined;
      if (enFicha) ficha[enFicha[0]][enFicha[1]] = c.nuevo;
      if (c.tabla !== 'kdpv_prod_util') continue;
      if (c.nuevo === '') { tramos.delete(c.renglon); continue; }
      const [unidad, nivel] = c.renglon.split('|');
      const t = tramos.get(c.renglon) ?? { unidad, nivel, desde: null, hasta: null, markup: null, precio: null };
      if (c.campo === 'c4') t.desde = c.nuevo;
      else if (c.campo === 'c5') t.hasta = c.nuevo;
      else if (c.campo === 'c6') t.markup = c.nuevo;
      else if (c.campo === 'c7') t.precio = c.nuevo;
      tramos.set(c.renglon, t);
    }
    return { ...e, ficha, tramos: [...tramos.values()] };
  });
}

/** El precio normal del catálogo después del plan: el de la ficha si el plan lo mueve; si no, el que ya tiene. */
export function normalDespues(antes: EstadoDePrecioEnServidor[], despues: EstadoDePrecioEnServidor[], catalogo: FilaDelCatalogo | null): FilaDelCatalogo | null {
  const mueve = despues.some((d, i) => n(d.ficha.precios[0]) !== n(antes[i].ficha.precios[0]));
  return catalogo && mueve ? { normal: String(Math.max(...despues.map((d) => n(d.ficha.precios[0])))) } : catalogo;
}

/** Unidad por unidad: las del cambio siempre; otra, sólo si lo que publica se mueve (compiten entre ellas). */
export function cambiosPublicados(
  antes: EstadoDePrecioEnServidor[], despues: EstadoDePrecioEnServidor[], catalogo: FilaDelCatalogo | null, delCambio: string[],
  catalogoDespues: FilaDelCatalogo | null = catalogo,
): ProductPricePublishedChangeDto[] {
  const a = publicado(antes, catalogo), d = publicado(despues, catalogoDespues);
  const base = antes[0]?.ficha.unidades[0] ?? null;
  return [...new Set([...delCambio, ...a.keys(), ...d.keys()])].flatMap((unit) => {
    const before = a.get(unit)?.nivel ?? null, r = d.get(unit), after = r?.nivel ?? null;
    if (!delCambio.includes(unit) && before?.min_qty === after?.min_qty && before?.price === after?.price) return [];
    return [{ unit, base_unit: base, before, after, why_not_after: after ? null : r?.porQueNo ?? 'no tiene precio por volumen' }];
  });
}

/** La escala de cada unidad del plan, como se teclea en Kepler. El plan es igual en todas las bases: se lee de la primera. */
export function escalasDelPlan(planes: PlanDePrecioEnServidor[]): ProductPriceTierScaleDto[] {
  const porUnidad = new Map<string, ProductPriceTierScaleDto>();
  for (const p of planes) {
    const niveles = new Map<string, Record<string, string>>(), habia = new Set<string>();
    for (const c of p.casillas) {
      if (c.tabla !== 'kdpv_prod_util') continue;
      niveles.set(c.renglon, { ...niveles.get(c.renglon), [c.campo]: c.nuevo });
      if (c.campo === 'c4' && c.anterior) habia.add(c.renglon);
    }
    // Cuántos niveles menos quedan. No se cuentan por su número: si Kepler traía 1, 2, 3 y quedan 0, 1, 2, no se quitó ninguno.
    const menos = new Map<string, number>();
    for (const [renglon, v] of niveles) {
      if (v['c4'] === undefined) continue; // Kepler sólo le mueve el precio de paso: esa escala no se teclea
      const unit = renglon.split('|')[0];
      const s = porUnidad.get(unit) ?? { unit, levels: [], removed: 0 };
      porUnidad.set(unit, s);
      menos.set(unit, (menos.get(unit) ?? 0) + (habia.has(renglon) ? 1 : 0) - (v['c4'] === '' ? 0 : 1));
      if (v['c4'] !== '' && p === planes[0]) s.levels.push({ from: v['c4'], to: v['c5'], markup: v['c6'], price: v['c7'] });
    }
    for (const [unit, q] of menos) { const s = porUnidad.get(unit) as ProductPriceTierScaleDto; s.removed = Math.max(s.removed, q); }
  }
  for (const s of porUnidad.values()) s.levels.sort((x, y) => n(x.from) - n(y.from));
  return [...porUnidad.values()];
}
