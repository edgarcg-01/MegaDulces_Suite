/**
 * `[PQ.197]` **La unidad en que se levantó un renglón de traspaso: qué se guarda y cuándo vale.**
 *
 * Decisión de Francisco (2026-12-16, firmada por Edgar): DT31 «en la unidad levantada es en la que se
 * escribe» — 24 paquetes salen como 24 PAQ aunque completen una caja — y DT32 «no puede escribir
 * fracciones, sólo en la medida kg».
 *
 * *Por qué existe, medido en prod el 2026-12-16: de 393 renglones de cajas completas que la Suite
 * escribió en 46 pedidos de sucursal, 389 salieron en la unidad suelta. La requisición guarda cajas y no
 * dice en qué se pidió, así que el sink no tenía de dónde saberlo.*
 *
 * La usan la mesa de Compras (antes de generar), el servidor (al guardar y al empujar) y Autoabasto (al
 * apartar lo que Kepler rechazaría): una sola regla, para que la pantalla no deje pasar lo que después
 * rebota.
 *
 * ⛔ No decide si la sucursal que surte maneja esa unidad: eso lo dice SU ficha de Kepler
 * (`presentacionEnFicha`, en `ficha-kepler.ts`).
 */

/** Lo que la persona tecleó: cuánto, en qué y cuántas unidades base trae cada una. */
export interface UnidadLevantada {
  /** Cantidad en `unidad`, tal como se tecleó. */
  cantidad: number;
  /** Rótulo de Kepler: `CJA`, `PAQ`, `PZA`, `KG`, `BTO`… */
  unidad: string;
  /** Unidades base por cada `unidad`. 1 = la `unidad` ES la base. */
  factor: number;
}

/**
 * Por qué una unidad levantada no vale:
 *  · `sin_unidad`  — no dice en qué se pidió;
 *  · `sin_factor`  — no dice cuántas unidades base trae una;
 *  · `sin_cantidad`— la cantidad no es un número mayor que cero;
 *  · `fraccion`    — trae decimales en una unidad que no se parte (DT32), o más de dos en kilos;
 *  · `no_cuadra`   — la cantidad levantada no es la que el renglón guarda en cajas.
 */
export type RechazoUnidadLevantada = 'sin_unidad' | 'sin_factor' | 'sin_cantidad' | 'fraccion' | 'no_cuadra';

export const RECHAZO_UNIDAD_LEVANTADA_MSG: Record<RechazoUnidadLevantada, string> = {
  sin_unidad: 'no dice en qué unidad se pidió',
  sin_factor: 'no dice cuántas unidades sueltas trae la unidad en que se pidió',
  sin_cantidad: 'no trae una cantidad mayor que cero',
  fraccion: 'trae una fracción de una unidad que no se parte (sólo los kilos llevan decimales, hasta dos)',
  no_cuadra: 'lo que se pidió y las cajas que guarda el renglón no son la misma cantidad',
};

/** El mismo tope con que `final_qty` guarda cajas: media milésima (`[PQ.147]`, `fraccion-caja.ts`). */
const TOLERANCIA_CAJAS = 0.0005 + 1e-9;

const rotulo = (u: unknown): string => String(u ?? '').trim().toUpperCase();

/** DT32 — los kilos son la única unidad que se pide con decimales. */
export function admiteFraccion(unidad: string | null | undefined): boolean {
  const u = rotulo(unidad);
  return u === 'KG' || u === 'KGS';
}

/**
 * La unidad levantada de un renglón, o `null` si no trae ninguna de las tres partes (renglón anterior a
 * `[PQ.197]` o compra a proveedor). Si trae sólo una parte NO es `null`: se devuelve para que
 * `rechazoUnidadLevantada` diga cuál falta. Acepta texto: `numeric` de Postgres llega como string.
 */
export function unidadLevantadaDe(l: {
  order_qty?: number | string | null; order_uom?: string | null; order_uom_factor?: number | string | null;
} | null | undefined): UnidadLevantada | null {
  if (l?.order_qty == null && !rotulo(l?.order_uom) && l?.order_uom_factor == null) return null;
  return {
    cantidad: l?.order_qty == null ? NaN : Number(l.order_qty),
    unidad: rotulo(l?.order_uom),
    factor: l?.order_uom_factor == null ? NaN : Number(l.order_uom_factor),
  };
}

/** Lo levantado, en unidad BASE: cantidad × factor (4 decimales, para quitar el ruido de coma flotante). */
export function baseLevantada(u: UnidadLevantada): number {
  return Math.round(u.cantidad * u.factor * 10000) / 10000;
}

/**
 * **Si se levantó en cajas, la caja es la del almacén que pide.** La mesa de Compras rotula con la caja más
 * grande de la red (`max(bf)`), que puede no ser la de esa sucursal; `final_qty` siempre va en cajas de ESA
 * sucursal (`[PQ.91]`). Cuando la cantidad levantada ES la de cajas, el factor bueno es el suyo, que es con el
 * que la Suite ya escribía. Sin factor del almacén no se toca nada.
 *
 * ⛔ Sólo entre dos CAJAS de verdad (las dos traen más de una). Si uno de los dos lados dice que el producto no
 * tiene caja (15151: 40 contra 1), «5 cajas» y «5 sueltas» son cosas distintas: no se iguala, y no cuadra.
 */
export function conCajaDelAlmacen(u: UnidadLevantada, r: { cajas: number; piezasPorCaja: number | null | undefined }): UnidadLevantada {
  const ppc = Number(r.piezasPorCaja);
  if (!(ppc > 1) || !(u.factor > 1) || u.factor === ppc) return u;
  return Math.abs(u.cantidad - Number(r.cajas)) <= TOLERANCIA_CAJAS ? { ...u, factor: ppc } : u;
}

/**
 * ¿Vale esta unidad levantada? `null` = sí. Con `cajas` y el factor de caja del almacén se revisa además que
 * las dos cantidades del renglón digan lo mismo. Se comparan EN CAJAS, que es donde ocurre el recorte a tres
 * decimales: 32 piezas de una caja de 96 se guardan como 0.333, y 0.333 × 96 = 31.968 no es un error de nadie.
 */
export function rechazoUnidadLevantada(
  u: UnidadLevantada | null | undefined,
  contra?: { cajas: number; piezasPorCaja: number | null | undefined },
): RechazoUnidadLevantada | null {
  if (!u || !rotulo(u.unidad)) return 'sin_unidad';
  if (!Number.isFinite(u.factor) || !(u.factor > 0)) return 'sin_factor';
  if (!Number.isFinite(u.cantidad) || !(u.cantidad > 0)) return 'sin_cantidad';
  const centesimas = u.cantidad * 100;
  const entera = admiteFraccion(u.unidad)
    ? Math.abs(centesimas - Math.round(centesimas)) < 1e-6
    : Number.isInteger(u.cantidad);
  if (!entera) return 'fraccion';
  const ppc = Number(contra?.piezasPorCaja);
  if (contra && ppc > 0) {
    const cajas = Math.round(Number(contra.cajas) * 1000) / 1000;
    // Guardado en tres decimales da cero: el renglón existiría y nadie lo surtiría (1 pieza de una caja de 3,000).
    if (!(cajas > 0) || Math.abs(baseLevantada(u) / ppc - cajas) > TOLERANCIA_CAJAS) return 'no_cuadra';
  }
  return null;
}
