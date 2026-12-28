/**
 * ⭐⭐ `[ICR.Z0.3]` + `[ICR.Z1.4]` — **Presentaciones con factor VERIFICADO, captura mixta y granel
 * por peso.** Aquí, sin Nest ni base, las reglas que se prueban solas. Las lecturas y la escritura
 * viven en `presentaciones.lectura.ts`.
 *
 * El plan: «caja, display y pieza con su factor, **verificado abriendo una caja**». La regla «la
 * diferencia es múltiplo del empaque = error de unidad» **no tiene señal** en nuestros datos [A4]:
 * el factor se verifica en el anaquel, no se deduce. Y el ERP rellena con 1 lo que no sabe [A13]
 * (78 códigos de caja): ese 1 **nunca** es un factor verificado.
 *
 * Vocabulario: el **factor** de una presentación es cuántas unidades BASE del producto trae cada
 * una — piezas, o **kilos** si el producto es granel por kilo (su unidad base en Kepler es `KG`).
 * La base es la unidad del teórico (`kdil`), así que `cantidad × factor` se compara contra él.
 */

import { decimalesDeUnidad, esGramajeDeKepler } from '@megadulces/contracts';

/** De dónde salió un factor que se puede usar sin preguntarle a nadie. */
export const ORIGENES_DE_PRESENTACION = ['verificado_en_conteo', 'verificado_por_compras', 'erp_resuelto'] as const;
export type OrigenDePresentacion = (typeof ORIGENES_DE_PRESENTACION)[number];
/** `nativa` = la unidad base misma (factor 1 por definición, no es una presentación). */
export type OrigenDelFactor = OrigenDePresentacion | 'nativa';

/** Cómo se obtuvo el número de una presentación guardada. */
export type MetodoDePresentacion = 'declarado' | 'derivado_del_total' | 'ficha_erp_con_testigo';

/** ⭐ El contrato de `factorVerificado`: lo que `submitCount` usa ANTES que cualquier relleno. */
export interface FactorVerificado {
  /** Unidades base por cada unidad. Nunca 1 salvo `origen = 'nativa'`. */
  factor: number;
  origen: OrigenDelFactor;
  /** La fila de `commercial.product_presentations` (NULL si salió de la escalera de Kepler o es la nativa). */
  presentacion_id: string | null;
}

/** Por qué NO hay factor verificado (regla 11: se declara, nunca se dibuja como 1). */
export type MotivoSinFactor =
  | 'sin_dato' // ni presentación guardada ni peldaño de Kepler con esa unidad
  | 'en_conflicto' // hay una presentación en conflicto sin resolver: nadie gana hasta que Compras decida
  | 'erp_sin_testigo' // Kepler trae el peldaño pero sin costo que confirme su factor
  | 'erp_en_disputa' // las sucursales (o el factor capturado y el del costo) no coinciden
  | 'unidad_invalida' // unidad vacía, o un número como `500` (es gramaje, no un nombre de unidad)
  | 'producto_invalido';

export type ResolucionDelFactor =
  | ({ verificado: true } & FactorVerificado)
  | { verificado: false; motivo: MotivoSinFactor };

/** El motivo del catálogo de causas que dice «error de unidad (caja contra pieza)». */
export const MOTIVO_DE_UNIDAD = 'unidad_costo';

/** Tope de un factor (el mismo que `submitCount` aplica a una caja declarada por el contador). */
export const FACTOR_MAXIMO = 10_000;

/**
 * ⭐ El kilo se escribe de dos formas en nuestras fuentes (`KG` en Kepler y en 143 códigos; `KGS` en
 * 20 códigos y en `unit_sale`). Es la MISMA unidad, y aquí se dice con nombre: la única equivalencia
 * de rótulos que este módulo hace. Cualquier otro rótulo se compara tal cual.
 */
export const UNIDADES_KILO: readonly string[] = ['KG', 'KGS'];

/** `CJA ` → `CJA` · `kgs` → `KG` · vacío → `null`. */
export function unidadCanonica(u: unknown): string | null {
  const s = String(u ?? '').trim().toUpperCase();
  if (!s) return null;
  return UNIDADES_KILO.includes(s) ? 'KG' : s;
}

export function esUnidadKilo(u: unknown): boolean {
  return unidadCanonica(u) === 'KG';
}

/**
 * `500`, `250`, `400`, `2KG` son el GRAMAJE de una bolsa, no un nombre de unidad
 * (`docs/UNIDADES_DE_MEDIDA.md` §7 regla 6). Como unidad pedida no tienen factor que buscar.
 */
export function esRotuloDeGramaje(u: unknown): boolean {
  // `[ICR.R1.1]` El patrón vive en el contrato: el teléfono usa el mismo para no ofrecer un gramaje como unidad.
  return esGramajeDeKepler(unidadCanonica(u));
}

/** ¿Es un factor que se puede guardar? (> 0, ≠ 1, ≤ tope, finito). El 1 es el relleno del ERP. */
export function factorGuardable(f: unknown): f is number {
  const n = Number(f);
  return typeof f === 'number' && Number.isFinite(n) && n > 0 && n !== 1 && n <= FACTOR_MAXIMO;
}

const casi = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// ───────────────────────────────────────────────────────────────────────────────────────────
// Derivar el factor del total que fijó el supervisor
// ───────────────────────────────────────────────────────────────────────────────────────────

/** Una captura VIVA como la lee la derivación (tras el pliegue de `capturasVivasConNivel`). */
export interface CapturaParaFactor {
  slot: string;
  quantity_native: string | number | null;
  unit?: string | null;
  unit_factor?: string | number | null;
  /** `[ICR.Z1.4]` El desglose de una captura mixta (NULL si es de una sola unidad). */
  presentation_breakdown?: ParteDelDesglose[] | null;
}

/** Lo que una vuelta (slot) del renglón sabe: lo ya convertido y lo que quedó sin equivalencia. */
export interface VueltaParaFactor {
  slot: string;
  /** Unidades base ya convertidas (capturas con factor, o en la base). */
  conocidas: number;
  /** Lo capturado en una unidad sin factor, sumado por unidad (en esa unidad). */
  pendientes: { unidad: string; cantidad: number }[];
}

/** Agrupa las capturas VIVAS por vuelta. Una captura mixta aporta sus partes. Puro. */
export function resumirVueltas(vivas: readonly CapturaParaFactor[]): VueltaParaFactor[] {
  const porSlot = new Map<string, { conocidas: number; pend: Map<string, number> }>();
  const de = (slot: string) => {
    const v = porSlot.get(slot) ?? { conocidas: 0, pend: new Map<string, number>() };
    porSlot.set(slot, v);
    return v;
  };
  for (const c of vivas) {
    const v = de(c.slot);
    const desglose = Array.isArray(c.presentation_breakdown) ? c.presentation_breakdown : null;
    if (desglose && desglose.length) {
      for (const p of desglose) {
        if (p.base != null) v.conocidas += Number(p.base);
        else {
          const u = unidadCanonica(p.unidad) ?? '?';
          v.pend.set(u, (v.pend.get(u) ?? 0) + Number(p.cantidad));
        }
      }
      continue;
    }
    const q = Number(c.quantity_native);
    if (!Number.isFinite(q)) continue;
    const u = unidadCanonica(c.unit);
    if (u && c.unit_factor == null) v.pend.set(u, (v.pend.get(u) ?? 0) + q);
    else v.conocidas += q;
  }
  return [...porSlot.entries()]
    .map(([slot, v]) => ({
      slot,
      conocidas: +v.conocidas.toFixed(4),
      pendientes: [...v.pend.entries()].map(([unidad, cantidad]) => ({ unidad, cantidad: +cantidad.toFixed(4) })),
    }))
    .sort((a, b) => a.slot.localeCompare(b.slot));
}

/** Las unidades sin equivalencia del renglón (en cualquier vuelta). */
export function unidadesPendientes(vueltas: readonly VueltaParaFactor[]): string[] {
  return [...new Set(vueltas.flatMap((v) => v.pendientes.filter((p) => p.cantidad > 0).map((p) => p.unidad)))].sort();
}

export type FactorDerivado =
  | { ok: true; unidad: string; factor: number; vueltas: string[] }
  | {
      ok: false;
      motivo:
        | 'sin_pendientes'
        | 'varias_unidades_pendientes'
        | 'vueltas_no_coinciden'
        | 'factor_no_entero'
        | 'factor_no_mayor_a_1'
        | 'factor_excesivo';
    };

/**
 * ⭐ **El factor que implica el total que el supervisor fijó a mano.**
 *
 * En cada vuelta con capturas sin equivalencia: `factor = (total − lo ya convertido) ÷ lo contado en
 * esa unidad`. Sólo se acepta si:
 *  · hay **UNA** unidad sin equivalencia (con dos, CJA y PAQ, el total no dice cuál es cuál);
 *  · **todas** las vueltas que la tienen implican el MISMO factor (dos conteos ciegos que coinciden
 *    son el testigo; si discrepan, el total no es una equivalencia sino una decisión);
 *  · es **entero** y **mayor que 1** (una caja trae piezas enteras; un 1 es el relleno; un factor < 1
 *    quiere decir que el total es un recuento, no una conversión);
 *  · no pasa el tope.
 *
 * Un factor fraccionario (p. ej. 2.5 bolsas de 400 g por kilo) no se deriva: se DECLARA
 * (`presentacion` explícita en `resolveItem`). Puro.
 */
export function derivarFactorDelTotal(finalQty: number, vueltas: readonly VueltaParaFactor[]): FactorDerivado {
  const unidades = unidadesPendientes(vueltas);
  if (!unidades.length) return { ok: false, motivo: 'sin_pendientes' };
  if (unidades.length > 1) return { ok: false, motivo: 'varias_unidades_pendientes' };
  const unidad = unidades[0];
  const implicados: { slot: string; f: number }[] = [];
  for (const v of vueltas) {
    const p = v.pendientes.find((x) => x.unidad === unidad);
    if (!p || !(p.cantidad > 0)) continue;
    implicados.push({ slot: v.slot, f: (finalQty - v.conocidas) / p.cantidad });
  }
  const f0 = implicados[0].f;
  if (implicados.some((x) => !casi(x.f, f0))) return { ok: false, motivo: 'vueltas_no_coinciden' };
  const factor = Math.round(f0);
  if (!casi(f0, factor)) return { ok: false, motivo: 'factor_no_entero' };
  if (factor <= 1) return { ok: false, motivo: 'factor_no_mayor_a_1' };
  if (factor > FACTOR_MAXIMO) return { ok: false, motivo: 'factor_excesivo' };
  return { ok: true, unidad, factor, vueltas: implicados.map((x) => x.slot) };
}

// ───────────────────────────────────────────────────────────────────────────────────────────
// Granel por peso y captura mixta
// ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * ⭐ **Cómo se reconoce el granel** (medido en prod el 2026-12-02, ver `presentaciones.lectura.ts`):
 * la unidad BASE de la ficha de Kepler (`kdii.c11`, `v_kepler_unit_ladder.u1_label`), unánime entre
 * sucursales. `catalog.products.unit_sale` NO sirve (discrepa del ERP en 73.6 %; 142 productos de
 * kilo dicen `PZA` ahí y 28 dicen `KGS` sin serlo).
 *  · `peso_kilo` — base `KG`: se cuenta en kilos con decimales; el kilo es la nativa (factor 1).
 *  · `peso_gramaje` — base `500`/`250`/`400`/`2KG` (bolsa de N gramos): se pesa, pero el kilo NO se
 *    convierte solo (el rótulo es gramaje, no unidad): «sin equivalencia» hasta que se verifique la
 *    presentación `KG` (p. ej. 2 bolsas de 500 g por kilo, la fija el supervisor y queda guardada).
 *  · `pieza` — todo lo demás.
 */
export type ClaseDePeso =
  | { medido: true; clase: 'peso_kilo'; unidad_base: 'KG' }
  | { medido: true; clase: 'peso_gramaje'; unidad_base: string }
  | { medido: true; clase: 'pieza'; unidad_base: string | null }
  | { medido: false; motivo: 'sin_ficha_en_kepler' | 'ficha_en_disputa' | 'producto_invalido' };

/** Clasifica por las unidades base de la ficha en cada sucursal. Puro. */
export function claseDePesoDeLaFicha(basesPorSucursal: readonly (string | null)[]): ClaseDePeso {
  const bases = [...new Set(basesPorSucursal.map(unidadCanonica).filter((b): b is string => !!b))];
  if (!basesPorSucursal.length || !bases.length) return { medido: false, motivo: 'sin_ficha_en_kepler' };
  if (bases.length > 1) return { medido: false, motivo: 'ficha_en_disputa' };
  const b = bases[0];
  if (b === 'KG') return { medido: true, clase: 'peso_kilo', unidad_base: 'KG' };
  if (esRotuloDeGramaje(b)) return { medido: true, clase: 'peso_gramaje', unidad_base: b };
  return { medido: true, clase: 'pieza', unidad_base: b };
}

/** El código de rechazo cuando una cantidad trae decimales en una unidad que se cuenta entera. */
export const FRACCION_EN_UNIDAD_ENTERA = 'FRACCION_EN_UNIDAD_ENTERA';

/**
 * ¿Vale esta cantidad en esta unidad? Qué unidad lleva decimales lo dice la tabla del contrato (`[ICR.UM.1]`,
 * `UNIDADES_DE_MEDIDA`): hoy sólo el **kilo** (0.5 kg, 1.25 kg); una caja,
 * un paquete o una pieza se cuentan enteros — «2.5 cajas» es una caja abierta, y se captura como
 * cajas + piezas (captura mixta). `null` = vale; si no, el código. Puro.
 */
export function cantidadInvalida(unidad: string | null, cantidad: number): string | null {
  if (typeof cantidad !== 'number' || !Number.isFinite(cantidad) || cantidad < 0) return 'CANTIDAD_INVALIDA';
  if (!Number.isInteger(cantidad) && decimalesDeUnidad(unidad) === 0) return FRACCION_EN_UNIDAD_ENTERA;
  return null;
}

/** ⭐ `[ICR.Z1.4]` Una parte de la captura mixta, como la manda la pantalla. */
export interface ParteDeCaptura {
  /** La unidad tal como se ve en el anaquel (`CJA`, `PAQ`, `PZA`, `KG`…). */
  unidad: string;
  /** Cuántas de esa unidad. Entero salvo en kilos. */
  cantidad: number;
}

/** ⭐ `[ICR.Z1.4]` Una parte ya resuelta: lo que se guarda en `scan_log.presentation_breakdown`. */
export interface ParteDelDesglose {
  unidad: string;
  cantidad: number;
  /** Unidades base por unidad. `null` = sin factor verificado (esa parte queda sin equivalencia). */
  factor: number | null;
  origen: OrigenDelFactor | null;
  /** `cantidad × factor` en unidades base; `null` si `factor` es `null`. */
  base: number | null;
}

export type CapturaMixta =
  | {
      ok: true;
      /** `true` = todas las partes tienen factor: `base_total` es el número a guardar. */
      completa: boolean;
      /** Suma de las partes con factor (si `completa`, el total de la captura). */
      base_total: number;
      desglose: ParteDelDesglose[];
      /** Unidades que quedaron sin equivalencia (vacío si `completa`). */
      pendientes: string[];
    }
  | { ok: false; code: 'PARTES_VACIAS' | 'UNIDAD_REPETIDA' | 'CANTIDAD_INVALIDA' | typeof FRACCION_EN_UNIDAD_ENTERA; message: string };

/**
 * ⭐⭐ `[ICR.Z1.4]` **«3 cajas + 2 paquetes + 7 piezas» expresado en unidades base, con su desglose.**
 *
 * `factores` es lo que contestó `factorVerificado` por cada unidad (la nativa con factor 1). Una
 * parte sin factor NO se inventa: queda con `factor: null`, la captura `completa: false`, y
 * `base_total` suma sólo lo conocido (`submitCount` la guarda sin equivalencia: el supervisor la fija y
 * su factor queda verificado). Partes con cantidad 0 se descartan. Puro.
 */
export function expresarCapturaMixta(
  partes: readonly ParteDeCaptura[],
  factores: ReadonlyMap<string, FactorVerificado | null>,
): CapturaMixta {
  const utiles = (partes ?? []).filter((p) => Number(p?.cantidad) !== 0);
  if (!utiles.length) return { ok: false, code: 'PARTES_VACIAS', message: 'La captura no trae ninguna cantidad.' };
  const vistas = new Set<string>();
  const desglose: ParteDelDesglose[] = [];
  for (const p of utiles) {
    const u = unidadCanonica(p.unidad);
    if (!u) return { ok: false, code: 'CANTIDAD_INVALIDA', message: 'Una parte no dice su unidad.' };
    if (vistas.has(u)) return { ok: false, code: 'UNIDAD_REPETIDA', message: `La unidad ${u} viene dos veces: súmala en una sola parte.` };
    vistas.add(u);
    const mal = cantidadInvalida(u, p.cantidad);
    if (mal === 'CANTIDAD_INVALIDA') return { ok: false, code: 'CANTIDAD_INVALIDA', message: `La cantidad de ${u} no es válida.` };
    if (mal === FRACCION_EN_UNIDAD_ENTERA)
      return { ok: false, code: FRACCION_EN_UNIDAD_ENTERA, message: `${p.cantidad} ${u}: sólo los kilos llevan decimales. Una caja abierta se cuenta como cajas + piezas.` };
    const f = factores.get(u) ?? null;
    const factor = f ? f.factor : null;
    desglose.push({ unidad: u, cantidad: p.cantidad, factor, origen: f ? f.origen : null, base: factor == null ? null : +(p.cantidad * factor).toFixed(3) });
  }
  const pendientes = desglose.filter((d) => d.factor == null).map((d) => d.unidad);
  const base_total = +desglose.reduce((s, d) => s + (d.base ?? 0), 0).toFixed(3);
  return { ok: true, completa: pendientes.length === 0, base_total, desglose, pendientes };
}
