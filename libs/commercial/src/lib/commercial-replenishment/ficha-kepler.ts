/**
 * `[PQ.19]` D24 — **El factor de caja según la FICHA de Kepler (`md.kdii`) de un servidor.**
 *
 * Es la misma regla que `analytics.v_kepler_unit_ladder` (mig `20260915120000`), escrita en TS
 * para leerla en el servidor donde se va a escribir, no en el ODS:
 *
 *   Base c11 · Unidad Dos c80/c81 (costo c78) · Unidad Tres c83/c84 (costo c79) · costo base c77.
 *
 * - Factor efectivo de un peldaño: el capturado si es > 1; si no, `round(costo_peldaño / costo_base)`
 *   cuando eso es > 1. Un peldaño rotulado pero vacío NO es un peldaño.
 * - La caja es el peldaño de MAYOR factor (la escalera puede venir corrida: SKU 14030).
 * - Sin peldaños superiores rotulados → unidad única, factor 1. Rotulado sin factor ni costo →
 *   `null` (ignorancia, no una unidad).
 *
 * ⛔ Para qué existe: el traspaso viaja en unidad base (D24), así que la cantidad escrita es
 * `cajas × piezas_por_caja`. Si el factor de la Suite y el de la ficha del ORIGEN no coinciden,
 * el documento saldría con otra cantidad —el error de 50× de `[KR.6]`— viéndose perfecto en
 * pantalla. El adapter contrasta y rechaza.
 */
import { baseLevantada, rechazoUnidadLevantada, type RechazoKepler, type UnidadLevantada } from '@megadulces/contracts';
import { piezasEnteras } from './fraccion-caja';

export interface FilaFichaKepler {
  c11?: unknown; c80?: unknown; c81?: unknown; c83?: unknown; c84?: unknown;
  c77?: unknown; c78?: unknown; c79?: unknown;
}

const rotulo = (v: unknown): string | null => {
  const s = String(v ?? '').trim().toUpperCase();
  return s ? s : null;
};

const numero = (v: unknown): number | null => {
  const s = String(v ?? '').replace(/[^0-9.]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

const efectivo = (cap: number | null, costo: number | null, costoBase: number | null): number | null => {
  if (cap !== null && cap > 1) return cap;
  if (costoBase !== null && costoBase > 0 && costo !== null && costo > 0 && costo / costoBase > 1) return Math.round(costo / costoBase);
  return null;
};

/**
 * `[PQ.87]` Un peldaño que REPITE la base no es una caja: sin rótulo, o con el mismo rótulo que la
 * base, factor ≤ 1 y costo vacío o igual al de la base (±1 %). Kepler llena así la ficha de los
 * productos que se compran sueltos (15151 Lico: PAQ / PAQ ×1 $30.45 / PAQ ×1 $30.45).
 */
const repiteBase = (u: string | null, u1: string | null, cap: number | null, costo: number | null, c1: number | null): boolean =>
  u === null || (u === u1 && (cap ?? 0) <= 1 && (!costo || (c1 !== null && c1 > 0 && Math.abs(costo - c1) <= 0.01 * c1)));

/** Unidad base y factor de caja de la ficha. `factor: null` = la ficha no lo dice. */
export function factorFichaKepler(f: FilaFichaKepler): { unidad_base: string | null; factor: number | null } {
  const u1 = rotulo(f.c11), u2 = rotulo(f.c80), u3 = rotulo(f.c83);
  const c1 = numero(f.c77);
  const f2 = efectivo(numero(f.c81), numero(f.c78), c1);
  const f3 = efectivo(numero(f.c84), numero(f.c79), c1);
  let factor: number | null;
  if (f3 !== null && f3 >= (f2 ?? 0)) factor = f3;
  else if (f2 !== null) factor = f2;
  else if (u2 === null && u3 === null) factor = 1;
  else if (c1 !== null && c1 > 0
    && repiteBase(u2, u1, numero(f.c81), numero(f.c78), c1)
    && repiteBase(u3, u1, numero(f.c84), numero(f.c79), c1)) factor = 1;
  else factor = null;
  return { unidad_base: u1, factor };
}

/** `[PQ.19]` D24 — cuánto puede diferir el factor de caja de la Suite del de la ficha del origen. */
export const TOLERANCIA_FACTOR_FICHA = 0.001;

/**
 * `[PQ.19]` D24 — ¿el factor de caja de la Suite es el de la ficha de Kepler? `false` si la ficha no
 * da factor. La usan el sink (al escribir el traspaso) y `[AB.PM.3]` (al capturarlo): una sola regla.
 */
export function factorCoincideConFicha(piezasPorCaja: unknown, ficha: { factor: number | null } | null | undefined): boolean {
  const f = ficha?.factor;
  // ⛔ `[PQ.112.7]` (2026-12-02) **`NaN` decía que SÍ coincide.** `Number(undefined)` es `NaN`, y toda
  // comparación con `NaN` es falsa: `!(Math.abs(f - NaN) > TOL)` daba `true`. O sea que un renglón sin
  // factor en la Suite «coincidía» con cualquier ficha. En el traspaso no cobraba porque
  // `piezasEnterasDe` ya lo había descartado antes; al abrir este camino para la compra, sí.
  // Es la misma familia que `[GOTCHAS §…]` el NULL que hace pasar el CHECK: la ignorancia se cuela por
  // una comparación que sólo sabe decir «no es mayor».
  const p = Number(piezasPorCaja);
  if (!Number.isFinite(p) || p <= 0) return false;
  return f != null && !(Math.abs(f - p) > TOLERANCIA_FACTOR_FICHA);
}

/** `[PQ.197]` Cómo se escribe en Kepler la unidad que se levantó, con los rótulos de la ficha de quien surte. */
export interface PresentacionFicha { unidad_base: string; unidad: string; factor: number }

/**
 * `[PQ.197]` DT31 — **«en la unidad levantada es en la que se escribe», con la ficha de QUIEN SURTE.**
 *
 * Se busca por rótulo y se contrasta el factor: los dos tienen que decir lo mismo (un peldaño con el mismo
 * rótulo y otro factor es otra cosa; hay fichas con el rótulo repetido). Con otro rótulo sólo se acepta lo que
 * el factor de la CAJA ya comprobó: la caja misma (la Suite la llama `CJA` y la ficha `BTO`) y la unidad base.
 *
 * ⛔ Nunca cae a la unidad base en silencio: si la ficha no tiene la unidad, se dice, y el renglón se aparta.
 * Eso era `[PQ.197]`: cajas que la sucursal pidió y que a quien surte le llegaban como paquetes.
 */
export function presentacionEnFicha(
  fila: FilaFichaKepler | null | undefined,
  pedida: { unidad: string; factor: number },
  piezasPorCaja: number | null | undefined,
): { ok: true; valor: PresentacionFicha } | { ok: false; motivo: 'sin_ficha_origen' | 'sin_unidad_en_ficha' | 'factor_distinto' } {
  const base = rotulo(fila?.c11);
  if (!fila || !base) return { ok: false, motivo: 'sin_ficha_origen' };
  const u = rotulo(pedida.unidad);
  const f = Number(pedida.factor);
  const igual = (a: number | null): boolean => a !== null && Math.abs(a - f) <= TOLERANCIA_FACTOR_FICHA;
  const c1 = numero(fila.c77);
  const peldanos = [
    { unidad: base as string | null, factor: 1 as number | null },
    { unidad: rotulo(fila.c80), factor: efectivo(numero(fila.c81), numero(fila.c78), c1) },
    { unidad: rotulo(fila.c83), factor: efectivo(numero(fila.c84), numero(fila.c79), c1) },
  ];
  const exacto = peldanos.find((p) => p.unidad !== null && p.unidad === u && igual(p.factor));
  if (exacto) return { ok: true, valor: { unidad_base: base, unidad: exacto.unidad!, factor: exacto.factor! } };
  const caja = cajaFichaKepler(fila);
  const rotuloCaja = caja && peldanos.some((p) => p.unidad === caja.unidad && p.factor === caja.factor) ? caja.unidad : null;
  if (f > 1 && caja && rotuloCaja && igual(caja.factor)) return { ok: true, valor: { unidad_base: base, unidad: rotuloCaja, factor: caja.factor } };
  if (f === 1 && factorCoincideConFicha(piezasPorCaja, factorFichaKepler(fila))) return { ok: true, valor: { unidad_base: base, unidad: base, factor: 1 } };
  return { ok: false, motivo: peldanos.some((p) => p.unidad !== null && p.unidad === u) ? 'factor_distinto' : 'sin_unidad_en_ficha' };
}

/**
 * `[AB.PM.3]` Las cajas que se guardan para `base` unidades base: lo que `enviar` pone en `final_qty`
 * (3 decimales, como la columna) y lo que el sink vuelve a pasar a piezas. Una sola cuenta para los dos.
 */
export function cajasDeBase(base: number, piezasPorCaja: number): number {
  return Math.round((Number(base) / Number(piezasPorCaja)) * 1000) / 1000;
}

/**
 * `[AB.PM.3]` R8 (d) — **las tres revisiones del traspaso del sink, hechas AL CAPTURAR.**
 *
 * El sink (`kepler-requisition-sink.adapter.ts`, `[PQ.19]` D24) escribe el traspaso entero en unidad
 * base y lo rechaza completo si UN renglón no cuadra: (1) las cajas no vuelven a piezas enteras —sin
 * factor de la Suite, tampoco—, (2) la ficha del origen no tiene unidad base, (3) el factor de la Suite
 * no es el de la ficha del origen. Aquí se revisa lo mismo con lo que la Suite ya sabe —el factor del
 * almacén que pide (`mv_warehouse_box_factor`, el que usa `pushToKepler`) y la ficha del origen leída
 * del ODS (`analytics.v_kepler_unit_ladder`, la gemela de `factorFichaKepler`)— para que el renglón
 * diga «Kepler lo rechazaría» y no tumbe a los demás.
 *
 * Sin `cantidadBase` (el buscador, antes de capturar) se revisa sólo lo que no depende de la cantidad.
 *
 * `[PQ.197]` Con `levantada` (lo que se tecleó) y `fila` (la ficha cruda de quien surte) se revisa por UNIDAD,
 * que es como ahora se escribe: así 1 bulto de 19.75 kilos vale aunque su base no sea entera.
 */
export function rechazoDelTraspaso(r: {
  sku: string;
  cantidadBase?: number | null;
  piezasPorCaja: number | null | undefined;
  ficha: { unidad_base: string | null; factor: number | null } | null | undefined;
  levantada?: UnidadLevantada | null;
  fila?: FilaFichaKepler | null;
}): RechazoKepler | null {
  const bf = Number(r.piezasPorCaja);
  if (!(bf > 0)) return 'sin_factor_suite';
  if (r.levantada) {
    const no = rechazoUnidadLevantada(r.levantada, { cajas: cajasDeBase(baseLevantada(r.levantada), bf), piezasPorCaja: bf });
    if (no) return no === 'sin_unidad' || no === 'sin_factor' ? 'sin_unidad_en_ficha' : 'sin_piezas_enteras';
    const p = presentacionEnFicha(r.fila, r.levantada, bf);
    return p.ok ? null : p.motivo;
  }
  if (r.cantidadBase != null) {
    const base = Number(r.cantidadBase);
    const pz = piezasEnteras({ sku: r.sku, final_qty: cajasDeBase(base, bf), piezas_por_caja: bf });
    // Además de entero, tiene que ser LO PEDIDO: si no, Kepler escribiría otra cantidad.
    if (pz === null || pz !== base) return 'sin_piezas_enteras';
  }
  if (!r.ficha?.unidad_base) return 'sin_ficha_origen';
  if (!factorCoincideConFicha(bf, r.ficha)) return 'factor_distinto';
  return null;
}

/**
 * ⛔ `[PQ.87]` **La ficha de la sucursal donde se escribe manda sobre la caja de la Suite** (compra).
 * Si Kepler dice que el producto no tiene caja (factor 1) y la Suite lo pidió en cajas de N, el
 * costo de Kepler es por unidad y la Suite lo dividiría entre N: la OC 0000346 de Morelia Abastos
 * (2026-11-06) salió con el paquete de Lico a $0.76 contra $30.45 (÷40). Se rechaza nombrando los
 * SKU; no se adivina cuál de los dos tiene razón. Con caja 1 en los dos lados, el renglón va en la
 * unidad base de la ficha (`sinCaja`: sku → unidad), no en `CJA`, que esa ficha no tiene.
 * `[PQ.91]` Sin factor de la Suite cuenta como 1, igual que en la mesa (`GREATEST(COALESCE(bf, 1), 1)`).
 */
export function frenoFichaSinCaja(
  lineas: ReadonlyArray<{ sku: string; piezas_por_caja?: number | null }>,
  ficha: ReadonlyMap<string, { unidad_base: string | null; factor: number | null }>,
  sucursal: string,
): { motivo: string | null; sinCaja: Map<string, string> } {
  const ppc = (l: { piezas_por_caja?: number | null }): number => (Number(l.piezas_por_caja) > 0 ? Number(l.piezas_por_caja) : 1);
  const choca = lineas.filter((l) => ficha.get(l.sku)?.factor === 1 && ppc(l) > 1);
  if (choca.length) {
    const unidad = (sku: string): string => ficha.get(sku)?.unidad_base ?? 'unidad';
    return {
      motivo: `En Kepler (sucursal ${sucursal}) ${choca.slice(0, 5).map((l) => `${l.sku} se compra por ${unidad(l.sku)}`).join(', ')}${choca.length > 5 ? ` y ${choca.length - 5} más` : ''}, sin caja, y la Suite los pidió en cajas de ${[...new Set(choca.map(ppc))].join('/')}: el costo saldría dividido. No se escribe; vuelve a capturar esos renglones cuando la mesa los muestre por ${unidad(choca[0].sku)}.`,
      sinCaja: new Map(),
    };
  }
  const sinCaja = new Map<string, string>();
  for (const l of lineas) {
    const f = ficha.get(l.sku);
    if (f?.factor === 1 && f.unidad_base) sinCaja.set(l.sku, f.unidad_base);
  }
  return { motivo: null, sinCaja };
}

/**
 * `[PQ.112.8]` La caja que declara la ficha, CON SU RÓTULO: el peldaño de mayor factor, con la MISMA
 * elección que `factorFichaKepler` (que no exige rótulo). Un peldaño con factor y sin rótulo se dice
 * «sin rótulo», no se cambia por otro. `null` si la ficha no tiene un peldaño mayor con factor.
 * Ej. (08, 2026-12-02): 17104 → BTO ×20 sobre KG · 32008 → CJA ×14 sobre PZA.
 */
export function cajaFichaKepler(f: FilaFichaKepler): { unidad: string; factor: number } | null {
  const c1 = numero(f.c77);
  const f2 = efectivo(numero(f.c81), numero(f.c78), c1);
  const f3 = efectivo(numero(f.c84), numero(f.c79), c1);
  if (f3 !== null && f3 >= (f2 ?? 0)) return { unidad: rotulo(f.c83) ?? 'sin rótulo', factor: f3 };
  if (f2 !== null) return { unidad: rotulo(f.c80) ?? 'sin rótulo', factor: f2 };
  return null;
}

/**
 * ⛔ `[PQ.112.8]` **La unidad que la Suite escribe tiene que existir en la ficha de la sucursal.**
 *
 * La compra en cajas enteras se escribe en `CJA` con `c58 = 1` (`[KR.6]`), y Kepler no convierte en
 * ningún paso: OC → vale → orden de entrada → kardex, y la existencia suma crudo (`[PQ.112.2]`). En
 * un producto cuya ficha no tiene `CJA` (17104: KG, con bulto BTO ×20) eso deja en el kardex cada
 * bulto como 1 KG al costo del bulto. Medido en prod el 2026-12-02 (sólo lectura): desde el 28-oct,
 * 148 renglones de 24 OC escritas por la Suite; de los 61 que ya se recibieron, 55 entraron sin
 * convertir, y el costo promedio de Kepler del 17031 en oficinas quedó en $1,056.04 el KG contra
 * $42.24 de la ficha. Quien recibe convierte a mano la `CJA` de una ficha que sí la tiene (954 de
 * 1,143 renglones, anexo R §3b), y la de una que no la tiene, no.
 *
 * Contención, no el arreglo: escribir en la forma de Kepler (unidad base con la caja en `c55`/`c58`)
 * es `[PQ.112.7]`, que espera DR6. Mientras, el renglón que iría en una unidad que su ficha no tiene
 * se RECHAZA nombrando el SKU y su caja real. Un SKU sin ficha no se juzga aquí: lo rechaza el freno
 * de impuestos (`[PQ.21]`) con su propio motivo.
 *
 * ⚠️ LÍMITE DECLARADO — compara el RÓTULO, no el factor (revisión independiente del 2026-12-02). Deja
 * pasar una `CJA` que existe en la ficha pero no es la caja que pidió la Suite, y una `CJA` rotulada sin
 * factor ni costo; en las dos, quien recibe no tiene con qué convertir bien. Medido sobre las 473
 * requisiciones de la Suite desde el 28-oct: 7 renglones (3 SKU, fichas PZA / PZA ×20 / CJA ×12) y 15
 * renglones, contra 143 que sí frena. `CJA` como base con una caja mayor: 0. Contrastar el factor de la
 * Suite con el de la ficha es parte de `[PQ.112.7]`, que además deja de escribir en `CJA`.
 */
export function frenoUnidadFueraDeFicha(
  lineas: ReadonlyArray<{ sku: string }>,
  ficha: ReadonlyMap<string, FilaFichaKepler>,
  sucursal: string,
  unidad = 'CJA',
): { motivo: string | null; lineas: Array<{ sku: string; motivo: string }> } {
  const u = rotulo(unidad);
  const fuera: Array<{ sku: string; como: string }> = [];
  for (const l of lineas) {
    const f = ficha.get(l.sku);
    if (!f) continue;
    if ([f.c11, f.c80, f.c83].some((r) => rotulo(r) === u)) continue;
    const base = rotulo(f.c11) ?? 'sin unidad base';
    const caja = cajaFichaKepler(f);
    fuera.push({ sku: l.sku, como: caja ? `${base}, caja ${caja.unidad} ×${caja.factor}` : `${base}, sin caja` });
  }
  if (!fuera.length) return { motivo: null, lineas: [] };
  return {
    motivo: `${fuera.length} renglón(es) irían en ${u}, una unidad que su ficha de Kepler (sucursal ${sucursal}) no tiene: `
      + `${fuera.slice(0, 5).map((x) => `${x.sku} (${x.como})`).join(', ')}${fuera.length > 5 ? ` y ${fuera.length - 5} más` : ''}. `
      + `Kepler no convierte: la entrada sumaría cada caja como una unidad base, al costo de la caja. `
      // ⛔ Sin «Marcar como ordenada»: en una COMPRA ese botón no existe (`[PQ.25]`, Edgar lo quitó el
      // 2026-10-29) y la liga sola necesita el folio que este freno no deja escribir. La prueba visual
      // del 2026-12-02 lo encontró: el texto mandaba a una acción que la pantalla no ofrece. Tampoco
      // dice «reintentar da lo mismo»: la ficha ofrece «Reintentar» al lado, y cuando entre [PQ.112.7]
      // reintentar SÍ va a escribir.
      + `No se escribió nada en Kepler: captura esta orden allá a mano.`,
    lineas: fuera.map((x) => ({ sku: x.sku, motivo: `en Kepler (sucursal ${sucursal}) se maneja en ${x.como}: no tiene ${u}` })),
  };
}

/**
 * `[PQ.105]` La celda cuya caja la dice la FICHA de Kepler de la sucursal (su escalera de
 * unidades, fuente de `analytics.v_warehouse_box_factor`): ahí la caja de la demanda es la de la
 * ficha, no el override manual ni el factor_sale. Sólo con `suf = 1` (demanda en la unidad base de
 * Kepler): el granel trae la demanda en KG y su `suf × bf` ya es la caja (57009, cubeta de 20 KG).
 * Misma regla que `FICHA_KEPLER` en `import-replenishment-plan.js`; alias `db` y `fz`.
 */
export const FICHA_KEPLER_SQL =
  "(db.factor_source IN ('kepler_unidad_unica', 'kepler_ficha', 'kepler_ficha_costo', 'kepler_ficha_contradice_costo') AND fz.suf = 1)";

/**
 * `[COT.7]` Cuántas unidades base trae la presentación `rotuloPres` según la ficha: 1 si es la
 * base (`c11`), el factor efectivo de la Unidad Dos (`c80`) o de la Tres (`c83`) si el rótulo es
 * el suyo, y `null` si la ficha no declara esa presentación. Con la misma regla de factor efectivo
 * que `factorFichaKepler`. Ej. (01, 2026-11-03): 32008 `CJA` → 14 · 70500 `KG` → 2 · 44415 `PAQ` → 1.
 */
export function factorPresentacionFicha(f: FilaFichaKepler, rotuloPres: string | null | undefined): number | null {
  const p = rotulo(rotuloPres);
  if (p === null) return null;
  if (p === rotulo(f.c11)) return 1;
  const c1 = numero(f.c77);
  if (p === rotulo(f.c80)) return efectivo(numero(f.c81), numero(f.c78), c1);
  if (p === rotulo(f.c83)) return efectivo(numero(f.c84), numero(f.c79), c1);
  return null;
}

/**
 * `[COT.45]` El factor EXACTO de una presentación cuando la vista lo dejó entero. `v_label_presentations`
 * y `v_label_prices` hacen `floor(c81)` / `floor(c84)::integer`, y Kepler sí guarda decimales en 8
 * artículos por sucursal (medido el 2026-11-18): el bulto 95579 trae 19.75 PAQ y la vista dice 19, la
 * caja 97235 trae 10.80 KG y la vista dice 10, pero el PRECIO es el de la presentación completa. Con 19
 * el cotizador repartía el precio entre menos unidades y el pedido rebotaba en Kepler (19 contra 19.75).
 *
 * Se usa la ficha (`c81` de la Unidad Dos si el rótulo es `c80`, `c84` de la Tres si es `c83`) SÓLO si
 * el entero de la ficha es el número de la vista: eso prueba que la vista lo truncó. Si no coinciden,
 * se queda el de la vista (no se mezcla el factor de una presentación con el de otra).
 */
export function factorExactoDeFicha(
  vista: number | null,
  rotuloPres: string | null | undefined,
  f: { u2?: unknown; f2?: unknown; u3?: unknown; f3?: unknown } | null | undefined,
): number | null {
  const p = rotulo(rotuloPres);
  if (vista === null || p === null || !f) return vista;
  const exacto = p === rotulo(f.u3) ? Number(f.f3) : p === rotulo(f.u2) ? Number(f.f2) : NaN;
  if (!Number.isFinite(exacto) || exacto <= 1 || exacto === vista) return vista;
  return Math.floor(exacto) === Math.floor(vista) ? exacto : vista;
}

/** Lo que la ficha de UNA sucursal dice de un producto. `factor: null` = la ficha no lo dice. */
export type FichaDeSucursal = { factor: number | null; unidad_base: string | null };

/**
 * `[PQ.196.2]` Qué trae una caja de un producto que se pide para VARIAS sucursales a la vez (el consolidado
 * del proveedor junta sus órdenes). El factor es por sucursal, así que puede no ser el mismo.
 *
 * ⛔ No se elige uno ni se promedia: si las sucursales no dicen lo mismo se devuelve `varia`, y el papel lo
 * declara — igual que hace `costo_varia` con el precio. Un factor elegido a dedo manda a contar mal en las
 * otras sucursales, y el promedio no es el factor de ninguna.
 *
 * ⛔ Y «no se sabe» nunca se convierte en 1: un «1 por caja» se lee como «la caja trae una pieza», cuando en
 * Kepler significa que nadie capturó la caja (medido el 2026-12-17: 59,488 de 111,154 renglones de orden de
 * compra traen factor 1). Por eso un factor de 1 también se descarta acá.
 */
export function uxcDeSucursales(fichas: Array<FichaDeSucursal | undefined>): { uxc: number | null; unidad: string | null; varia: boolean } {
  const con = fichas.filter((f): f is FichaDeSucursal => !!f && f.factor !== null && f.factor > 1);
  const distintos = [...new Set(con.map((f) => `${f.factor}|${f.unidad_base ?? ''}`))];
  if (distintos.length === 1) return { uxc: con[0].factor, unidad: con[0].unidad_base, varia: false };
  return { uxc: null, unidad: null, varia: distintos.length > 1 };
}
