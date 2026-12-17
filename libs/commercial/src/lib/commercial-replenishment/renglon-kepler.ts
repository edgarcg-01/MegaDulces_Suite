/**
 * ⭐⭐ `[PQ.112.7]` DR6 — **La forma del renglón que la Suite escribe en Kepler.**
 *
 * Firmada por Edgar el 2026-12-02: «si nuestras unidades en pedido son correctas, debemos llevarlas
 * correctas a la orden de compra». Antes, `[KR.6]` escribía las cajas enteras con `c11 = c55 = 'CJA'`
 * y `c58 = 1`; como Kepler **no convierte en ningún paso** (OC → vale → orden de entrada → kardex,
 * `[PQ.112.2]`), cada caja entraba al kardex como UNA unidad base al costo de la caja. Eso dejó el
 * costo promedio del 17031 en oficinas en $1,056.04 el KG contra $42.24 de su ficha.
 *
 * ── La forma, medida (2026-12-02) ───────────────────────────────────────────────────────────
 *
 * `X-A-35` capturados A MANO, 120 días, **excluyendo los de la Suite** — el control independiente:
 *
 * | invariante | se cumple en |
 * |---|---|
 * | `c56 × c58 = c9` (las cajas por su factor son la cantidad en unidad base) | **12,980 de 12,980** |
 * | `c12 × c58 = c57` (el costo unitario por el factor es el de la caja) | 12,881 |
 * | `c9 × c12 = c13` (cantidad por costo unitario es el importe) | 12,950, desvío máx. **$0.0394** |
 * | `c12` con más de dos decimales | **12,980 de 12,980** |
 *
 * ⛔ Dos cosas que esa tabla decide, y que no son estéticas:
 *
 * 1. **`c13` NO se recalcula desde `c12`.** Kepler mismo no cuadra `c9 × c12 = c13` al centavo (30
 *    renglones de 12,980 no lo cumplen), porque `c12` es un cociente redondeado. El importe del
 *    renglón es el que manda: es lo que suma el documento y lo que `[PQ.69]` usa para ligar una
 *    compra a la OC capturada a mano. Forzar la invariante movería el total.
 * 2. **`c12` lleva 4 decimales, no 2.** `textoKepler` redondea a 2 y es correcto para las columnas
 *    de texto (`c56`, `c57`, `c51`), pero `c12` es `numeric` y en Kepler siempre trae más.
 *
 * ── Las cuatro formas ────────────────────────────────────────────────────────────────────────
 *
 * Las cuatro escriben `c11` en **unidad base**; lo que cambia es qué va en la presentación:
 *
 * | caso | `c11` | `c9` | `c55` | `c56` | `c58` |
 * |---|---|---|---|---|---|
 * | cajas enteras con caja en la ficha | base | cajas × factor | la caja de la ficha | cajas | factor |
 * | ficha sin caja (`[PQ.87]`) | base | cajas | la misma base | cajas | 1 |
 * | fracción que da piezas enteras (`[PQ.17]`) y traspaso sin unidad guardada (`[PQ.19]` D24) | base | piezas | la misma base | piezas | 1 |
 * | traspaso con la unidad en que se levantó (`[PQ.197]`) | base | cantidad × factor | la levantada | cantidad | factor |
 *
 * Vive aparte del adaptador para poder probar la forma sin un Postgres: el adaptador decide QUÉ
 * caja aplica (ahí están los dos rechazos fail-closed) y esto decide CÓMO se escribe.
 */
import { textoKepler } from './kepler-texto';

/** Lo que el adaptador ya resolvió para un renglón: en qué unidad va y con qué caja. */
export interface UnidadResuelta {
  /** `c11`: la unidad base de la ficha de Kepler de ESA sucursal. */
  unidad: string;
  /** `c55`: el rótulo de la presentación. Igual a `unidad` cuando no hay caja. */
  unidad_caja: string;
  /** `c58`: cuántas `unidad` trae una `unidad_caja`. 1 cuando no hay caja. */
  por_caja: number;
  /** `c9`: la cantidad en unidad base. */
  cantidad: number;
  /** `c56`: la cantidad en la presentación (cuántas cajas se pidieron). */
  presentacion: number;
  /** Con qué se divide el costo de la caja de la Suite para llegar al costo por unidad base. */
  divisor: number;
}

/** Lo que trae el renglón de la Suite. `costo_caja` es el costo de UNA caja de la Suite. */
export interface LineaDeLaSuite {
  costo_caja: number;
  importe: number;
}

/** Las columnas de `kdm2` que describen cantidad, unidad y costo. */
export interface RenglonKepler {
  /** `numeric`/`double`: van como número. */
  c9: number;
  c12: number;
  c13: number;
  /** `text`: van como texto con el formato de Kepler (`[KR.16]`). */
  c11: string;
  c55: string;
  c56: string;
  c57: string;
  c58: string;
  c51: string;
}

/**
 * La forma del renglón. ⛔ **Cero decisiones de negocio acá**: si la caja no se pudo fijar o no
 * coincide con la ficha, el adaptador ya rechazó la requisición entera antes de llegar.
 */
export function renglonKepler(rs: UnidadResuelta, ln: LineaDeLaSuite): RenglonKepler {
  const costoUnit = rs.divisor > 1 ? Number((ln.costo_caja / rs.divisor).toFixed(4)) : ln.costo_caja;
  // Lo que cuesta UNA presentación de `c55`: con factor 1 la presentación ES la unidad base.
  // `[PQ.197]` La presentación puede no ser la caja (un exhibidor de 12 en una caja de 144): su costo es la
  // parte que le toca del de la caja.
  const costoPresentacion = rs.por_caja <= 1 ? costoUnit
    : rs.por_caja === rs.divisor ? ln.costo_caja : (ln.costo_caja / rs.divisor) * rs.por_caja;
  return {
    c9: rs.cantidad,
    c11: rs.unidad,
    c12: costoUnit,
    // ⛔ El importe verdadero del renglón, NO `c9 × c12`: ver el punto 1 de la cabecera.
    c13: ln.importe,
    c55: rs.unidad_caja,
    c56: textoKepler(rs.presentacion),
    c57: textoKepler(costoPresentacion),
    c58: textoKepler(rs.por_caja),
    // `[PQ.135]` La cantidad PEDIDA sigue a `c56` (la presentación), no a `c9`. Antes eran el mismo
    // número porque `c9` traía cajas; con `c9` en unidad base, copiarlo cambiaría en silencio lo que
    // el renglón declara. Medido: `c51 = c56` en 35,533 de 38,372 con `c58 > 1`, contra UNO con `c51 = c9`.
    c51: textoKepler(rs.presentacion),
  };
}
