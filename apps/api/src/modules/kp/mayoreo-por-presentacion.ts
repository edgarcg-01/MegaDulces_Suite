import {
  MAYOREO_BANDA, type MayoreoTier, type MayoreoVeredicto, type UnidadPrecioVerificador,
  mayoreoPublicable, unidadLegible,
} from '@megadulces/contracts';

/**
 * `[VAC.MAY.1]` — El mayoreo del verificador, presentación por presentación, de la MISMA fuente que
 * la etiqueta del anaquel.
 *
 * ── El defecto que esto cierra (reportado en el mostrador el 2026-12-23) ─────────────────────
 * El `70500` (base de 500 g, paquete de 2 = 1 kg) mostraba el precio del PAQUETE en grande y,
 * debajo, el mayoreo de la bolsa de 500 g con la palabra «piezas»: la cifra de otra unidad, rotulada
 * con una palabra que el producto no tiene. Kepler cobra el tramo de la unidad que se vende
 * (ERP_KEPLER §2.7 E.22) y el testigo lo confirma: los paquetes se cobraron a su propio tramo.
 *
 * La causa no era de ese producto: el verificador leía `analytics.v_label_prices`, un modelo de dos
 * columnas (pieza y paquete) que
 *  1. sólo traía el tramo del paquete cuando la base es `PZA` (base gramaje o `KG` con paquete: 7
 *     productos sin su tramo);
 *  2. elegía el tramo más barato de TODOS los niveles de cliente, el defecto que `[ETQ.NIV.1]` ya
 *     había corregido en la etiquetera (46 productos con el precio de un nivel negociado);
 *  3. no tenía veredicto, así que publicaba tramos que la etiquetera llama incoherentes (14);
 *  4. no tenía caja, bulto ni las demás presentaciones.
 * Eran dos reglas para el mismo acto: la etiquetera y el verificador decían cosas distintas del
 * mismo producto en la misma tienda.
 *
 * ── La regla ──────────────────────────────────────────────────────────────────────────────────
 * Cada presentación REAL del producto (las de `kdii`, ya armadas en `unidades`, base primero) toma
 * SU fila de `analytics.v_label_presentations` y se publica sólo si la vista la da por buena
 * (`mayoreoPublicable`, el mismo predicado que la etiquetera). Una sola excepción, declarada: la
 * presentación de factor 1 que no es la base (`95684`, canela: paquete de factor 1 con su propio
 * precio de lista). La vista no la toma como ranura y la deja `sin_arbitro`, pero `kdii` sí le
 * publica precio, y contra ése se aplica la MISMA banda (`MAYOREO_BANDA`).
 *
 * Después, las guardas de siempre (las heredó `[TDA.4]` de la etiquetera): precio > 0, umbral > 1,
 * más barato que el precio de lista de la MISMA presentación. Nunca se inventa un umbral.
 *
 * ── Dónde va cada escalón ───────────────────────────────────────────────────────────────────
 *  · `mayoreo`: la base y el paquete, con el significado de siempre. Lo leen la caja de la Suite,
 *    el mostrador, el checador del vendedor y los kioscos con la versión anterior.
 *  · `mayoreo_otras`: caja, bulto, kg, cubeta… Campo nuevo: el código anterior lo ignora.
 *  · `unidad`: en cada escalón, la presentación de `kdii` a la que pertenece. Es con lo que la
 *    pantalla destaca el escalón de lo que se escaneó.
 */

/** Descuento mínimo para PINTAR el mayoreo como oferta. Mismo valor y motivo que `label.component.ts`. */
export const MAYOREO_MIN_DESC = 0.01;

/** Una fila de `analytics.v_label_presentations`, tal como la entrega la consulta (los numéricos llegan como texto). */
export interface FilaPresentacion {
  unidad: string | null;
  mayoreo_precio: unknown;
  mayoreo_desde: unknown;
  mayoreo_veredicto: string | null;
}

export interface MayoreoPorPresentacion {
  /** Base y paquete: el significado de siempre. */
  mayoreo: MayoreoTier[];
  /** Las demás presentaciones (caja, bulto, kg, cubeta). */
  mayoreo_otras: MayoreoTier[];
}

/** Redondeo a 2 decimales, para que no se filtren artefactos de punto flotante. */
const redondea = (n: number) => parseFloat((Number(n) || 0).toFixed(2));

const numero = (v: unknown): number | null => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const esGramaje = (u: string) => /^[0-9]+$/.test(u);

/**
 * Las unidades BASE cuyo mayoreo se nombra con su propia palabra («desde 3 cubetas»).
 * `[VAC.CUB.1]` sumó `BTO` y `CUB`.
 */
const PALABRA_BASE_PROPIA: ReadonlySet<string> = new Set(['KG', 'PAQ', 'CJA', 'BTO', 'CUB']);

/**
 * Con qué palabra se cuenta la unidad BASE. `[VAC.MAY.1]` El gramaje ya no dice «piezas»: una base
 * `500` son 500 gramos (verificado 51/51 en `unidadLegible`), y «3 o más piezas» sobre una bolsa de
 * medio kilo es la misma palabra falsa que `[ETQ-PRES.4]` quitó de la etiqueta. Se dice «3 o más de
 * 500 g». `PZA`, base vacía y los rótulos que no se entienden siguen diciendo «piezas».
 */
export function palabraDeBase(unidadBase: string): string {
  const ub = String(unidadBase || '').trim().toUpperCase();
  if (PALABRA_BASE_PROPIA.has(ub)) return unidadLegible(ub).plural;
  if (esGramaje(ub)) return `de ${unidadLegible(ub).plural}`;
  return 'piezas';
}

/** Los gramos de una unidad BASE que es peso (`500`, `KG`); `null` si no lo es. */
function gramosDeBase(ub: string): number | null {
  if (esGramaje(ub)) return Number(ub);
  if (ub === 'KG') return 1000;
  return null;
}

const peso = (g: number) => (g >= 1000 ? `${redondea(g / 1000)} kg` : `${redondea(g)} g`);

/** El escalón de UNA presentación, o `null` si no pasa las guardas. */
function escalon(o: {
  unidad: string;
  etiqueta: string;
  precio: number;
  desde: number;
  palabra: string;
  /** El precio de lista de la MISMA presentación: contra él se mide el descuento. */
  lista: number;
  aplica_a: 'base' | 'paquete';
  unidad_monto: string;
  equivale_a: string | null;
}): MayoreoTier | null {
  const { precio: p, desde: n, lista } = o;
  if (!Number.isFinite(p) || p <= 0) return null;
  if (!Number.isFinite(n) || n <= 1) return null;            // «desde 1» no es mayoreo
  if (!(lista > 0) || p >= lista) return null;                // tiene que ser MÁS barato
  const desc = (lista - p) / lista;
  const nn = Math.trunc(n);
  return {
    etiqueta: o.etiqueta,
    desde: nn,
    palabra: o.palabra,
    precio_con_iva: redondea(p),
    ahorro_por_unidad: redondea(lista - p),
    // Lo que de verdad cierra la venta: cuánto se ahorra llevando el mínimo.
    ahorro_en_el_minimo: redondea((lista - p) * nn),
    descuento_pct: Math.round(desc * 1000) / 10,
    // Debajo del 1 % el descuento es cierto pero no perceptible: se muestra el DATO y no la señal.
    realza: desc >= MAYOREO_MIN_DESC,
    aplica_a: o.aplica_a,
    unidad_monto: o.unidad_monto,
    equivale_a: o.equivale_a,
    unidad: o.unidad,
  };
}

/** ¿La vista da por bueno el mayoreo de esta presentación, contra el precio de lista que publica `kdii`? */
function creible(f: FilaPresentacion, precio: number, lista: number): boolean {
  if (mayoreoPublicable({ mayoreo_veredicto: f.mayoreo_veredicto as MayoreoVeredicto })) return true;
  // La presentación de factor 1 que no es la base: la vista no la arbitra, `kdii` sí le pone precio.
  if (f.mayoreo_veredicto !== 'sin_arbitro' || !(lista > 0)) return false;
  const r = precio / lista;
  return r >= MAYOREO_BANDA.piso && r <= MAYOREO_BANDA.techo;
}

/**
 * Los escalones de mayoreo de un producto en una plaza.
 *
 * @param unidades las presentaciones de `kdii` con su precio de lista, base primero (`armarUnidades`).
 * @param filas    las filas de `analytics.v_label_presentations` de ESE producto en ESA plaza.
 */
export function mayoreoPorPresentacion(
  unidades: readonly UnidadPrecioVerificador[],
  filas: readonly FilaPresentacion[],
): MayoreoPorPresentacion {
  const mayoreo: MayoreoTier[] = [];
  const mayoreo_otras: MayoreoTier[] = [];
  const base = unidades[0];
  if (!base || !filas.length) return { mayoreo, mayoreo_otras };

  const ub = String(base.u || '').trim().toUpperCase();
  // `[TDA.7]` La base agrupada es SOLO PAQ/CJA, igual que la etiquetera: su escalón se llama
  // «paquete» desde siempre (es lo que leen la caja y el mostrador).
  const baseAgrupada = ub === 'PAQ' || ub === 'CJA';
  const palabraBase = palabraDeBase(ub);
  const gBase = gramosDeBase(ub);
  // `[VAC.H3]` El mínimo de una presentación mayor, en la unidad base; en peso si la base es peso.
  const equivale = (desde: number, factor: number): string | null => {
    if (!(factor > 1)) return null;
    const n = Math.trunc(desde) * factor;
    return gBase ? peso(n * gBase) : `${redondea(n)} ${palabraBase}`;
  };

  const porUnidad = new Map<string, FilaPresentacion>();
  for (const f of filas) {
    const u = String(f.unidad ?? '').trim().toUpperCase();
    if (u && !porUnidad.has(u)) porUnidad.set(u, f);
  }

  unidades.forEach((u, i) => {
    const clave = String(u.u || '').trim().toUpperCase();
    const f = porUnidad.get(clave);
    if (!f) return;
    const precio = numero(f.mayoreo_precio);
    const desde = numero(f.mayoreo_desde);
    const lista = Number(u.precio_con_iva) || 0;
    if (precio == null || desde == null || !creible(f, precio, lista)) return;

    if (i === 0) {
      const t = escalon({
        unidad: clave, etiqueta: baseAgrupada ? 'paquete' : 'pieza', precio, desde, lista,
        palabra: palabraBase, aplica_a: 'base', unidad_monto: 'c/u', equivale_a: null,
      });
      if (t) mayoreo.push(t);
      return;
    }
    const factor = Number(u.factor) || 1;
    if (clave === 'PAQ' && !baseAgrupada) {
      const t = escalon({
        unidad: clave, etiqueta: 'paquete', precio, desde, lista,
        palabra: 'paquetes', aplica_a: 'paquete', unidad_monto: 'por paquete', equivale_a: equivale(desde, factor),
      });
      if (t) mayoreo.push(t);
      return;
    }
    const l = unidadLegible(clave);
    const t = escalon({
      unidad: clave, etiqueta: l.singular || clave, precio, desde, lista,
      palabra: esGramaje(clave) ? `de ${l.plural}` : l.plural,
      aplica_a: 'paquete', unidad_monto: `por ${l.singular || clave}`, equivale_a: equivale(desde, factor),
    });
    if (t) mayoreo_otras.push(t);
  });

  return { mayoreo, mayoreo_otras };
}
