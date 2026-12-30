/**
 * `[CPK.1.2]` **El plan de un cambio de costo o precio de un producto, igual al que haría Kepler.** Fase CPK
 * (`docs/IMPLEMENTACION/FASES/FASE_CPK_COSTOS_Y_PRECIOS_EN_KEPLER.md` §2.1, §2.5–§2.7, §2.9 y §4.3). Capa C1:
 * funciones puras, no tocan ninguna base. R1 firmada por Edgar el 2026-12-20.
 *
 * ── De dónde sale cada regla ─────────────────────────────────────────────────────────────────
 * Del código de las formas del Concentrador (leído el 2026-12-20) y de un testigo sobre las fichas reales de las
 * nueve sucursales (prod, sólo lectura, el mismo día):
 *  · **Lista del proveedor** (`PV_Prov_prod`): el costo es el de la unidad mayor; el total de cada peldaño es
 *    costo × (1 − d1)(1 − d2)(1 − d3), y los peldaños menores salen del mayor con los factores de la ficha.
 *  · **Rutina de precios** (`pv_lib`): la ficha copia los tres totales del **primer** renglón del producto en la
 *    lista (por clave de proveedor) y su precio es total × (1 + markup) × (1 + IEPS) × (1 + IVA), cada impuesto sólo
 *    si va incluido (negativo).
 *  · **Aritmética:** Kepler calcula en double y pasa el número a texto con decimales fijos; Postgres lo guarda
 *    redondeando la mitad lejos del cero (lista y ficha a 2 decimales, markup a 4, bitácora a 4). Con esa regla el
 *    precio se reproduce en todas las fichas que venden salvo las del costo con el IEPS dentro (`AUD-DAT.47`); el
 *    redondeo binario o el texto más corto fallan en las mitades exactas (2.50 × 1.13 = 2.825 → Kepler guarda 2.83).
 *  · **Tramos de volumen:** las dos formas recalculan TODOS los tramos de las tres unidades de la ficha (desde
 *    jun-2025), con el markup del tramo: la de la ficha desde el costo guardado; la de costos del Concentrador desde
 *    el total de la lista sin redondear. Por eso un tramo difiere un centavo según quién guardó al último. Cada
 *    acto de la Suite sigue la forma que reemplaza: markup y precio, la de la ficha; costo del proveedor, la del
 *    Concentrador. ⚠️ Dos desviaciones declaradas: (1) la forma de costos de SUCURSAL omite los impuestos en los
 *    tramos (118 tramos de productos que venden quedaron así) y la Suite no lo copia; (2) si el proveedor cambiado
 *    no es el primero de la lista, Kepler recalcula los tramos con un costo que no es el de la ficha; la Suite no.
 *    El costo de UNA sucursal (§4.10, D3) no es un acto de Kepler: ahí ni el precio ni el volumen se mueven, y el
 *    markup de la ficha y el de cada tramo absorben la diferencia. Un tramo que no sale por ningún camino frena el
 *    producto, salvo el que difiere un centavo de la forma de la ficha (D11, validada por Edgar el 2026-12-23): ése
 *    se recalcula, como lo haría Kepler en el siguiente guardado.
 *  · **Bitácora:** Kepler deja un renglón por peldaño cuando el precio sin redondear difiere del guardado, aunque el
 *    centavo no se mueva (97 % de ruido). La Suite deja renglón sólo si el precio cambia al centavo (§4.3).
 *
 * ⛔ Lo que Kepler no habría escrito, o lo que la Suite no sabe escribir bien todavía, se niega con su motivo: el
 * plan de una sucursal con un motivo no se escribe.
 *
 * Relación con `margenKepler` (`libs/commercial/.../precios-catalogo.ts`): aquél es la inversa (el margen desde el
 * precio, redondeado para mostrar). La pantalla de R1 usará éste; unirlos es deuda con nombre (ley 9).
 */

import { nombreDeUnidad } from '@megadulces/contracts';
import { mismo, n } from './precio-kepler.interno';

export type TablaDePrecioKepler = 'kdii' | 'kdpv_prov_prod' | 'kdpv_prod_util' | 'kdpv_bitacora_precios';
type Tres<T> = [T, T, T];

/** La ficha de una base, como la trae el ODS (`kdii`). Los números, en texto: como vienen. */
export interface FichaKepler {
  clave: string; // c1
  descripcion: string; // c2
  proveedor: string; // c8
  unidades: Tres<string | null>; // c11, c80, c83
  factores: Tres<string | null>; // 1, c81, c84
  costos: Tres<string | null>; // c77, c78, c79
  markups: Tres<string | null>; // c87, c88, c89
  precios: Tres<string | null>; // c90, c91, c92
  iva: string | null; // c18 (negativo = incluido en el precio)
  ieps: string | null; // c19
}

/** Un renglón de la lista del proveedor (`kdpv_prov_prod`). ⚠️ `d3` (`c7`) no viene en el ODS: `null` = no se sabe. */
export interface RenglonLista {
  proveedor: string; // c1
  costo: string | null; // c4, de la unidad mayor
  descuentos: [string | null, string | null, string | null]; // c5, c6, c7
  totales: Tres<string | null>; // c8, c9, c10
}

/** Un tramo de precio por volumen (`kdpv_prod_util`). */
export interface TramoKepler {
  unidad: string; // c2
  nivel: string; // c3
  desde?: string | null; // c4
  hasta?: string | null; // c5
  markup: string | null; // c6
  precio: string | null; // c7
}

export interface EstadoDePrecioEnServidor {
  servidor: string;
  ficha: FichaKepler;
  lista: RenglonLista[];
  tramos: TramoKepler[];
}

export type PropuestaDePrecio =
  | { kind: 'supplier_cost'; proveedor: string; costo: string; descuentos: [string, string, string] }
  | { kind: 'markup'; markups: Tres<string | null> }
  | { kind: 'price'; precios: Tres<string | null> }
  | { kind: 'branch_cost'; servidor: string; proveedor: string; costo: string; descuentos: [string, string, string] };

export interface CasillaDePrecio {
  servidor: string;
  tabla: TablaDePrecioKepler;
  /** El proveedor en la lista, `unidad|nivel` en los tramos, la unidad en la bitácora; '' en la ficha. */
  renglon: string;
  campo: string;
  anterior: string | null;
  nuevo: string;
}

export interface PlanDePrecioEnServidor {
  servidor: string;
  casillas: CasillaDePrecio[];
  /** Por qué este servidor no se puede escribir. Vacío = el plan es bueno. */
  motivos: string[];
  /** Lo que conviene saber sin frenar (p. ej. el proveedor cambiado no es el primero de la lista). */
  avisos: string[];
}

// ── Aritmética como Kepler ────────────────────────────────────────────────────────────────────

/** Redondea un decimal en texto a `escala`, mitad lejos del cero: lo que hace `numeric` de Postgres al guardarlo. */
export function redondearDecimal(valor: string, escala: number): string {
  let s = String(valor).trim();
  if (/e/i.test(s)) s = Number(s).toFixed(20);
  const negativo = s.startsWith('-');
  s = s.replace(/^[-+]/, '');
  const [entero = '0', fraccion = ''] = s.split('.');
  if (!/^\d*$/.test(entero) || !/^\d*$/.test(fraccion)) throw new Error(`redondearDecimal: «${valor}» no es un decimal`);
  let digitos = (entero || '0') + fraccion.padEnd(escala, '0').slice(0, escala);
  if (fraccion.length > escala && fraccion.charCodeAt(escala) >= 53) {
    const d = digitos.split('').map(Number);
    let i = d.length - 1;
    while (i >= 0 && d[i] === 9) { d[i] = 0; i--; }
    if (i < 0) d.unshift(1); else d[i]++;
    digitos = d.join('');
  }
  const ent = digitos.slice(0, digitos.length - escala).replace(/^0+(?=\d)/, '') || '0';
  const dec = escala ? '.' + digitos.slice(digitos.length - escala) : '';
  const r = ent + dec;
  return negativo && /[1-9]/.test(r) ? '-' + r : r;
}

/** Un double de Kepler, como queda guardado: a texto con 6 decimales y redondeado por Postgres. */
export function comoKepler(x: number, escala: number): string {
  if (!Number.isFinite(x)) throw new Error('comoKepler: el valor no es finito');
  return redondearDecimal(x.toFixed(6), escala);
}

/** Lo que multiplica al precio por los impuestos incluidos (negativos), en el orden de Kepler: IEPS y luego IVA. */
function conImpuestos(x: number, iva: string | null, ieps: string | null): number {
  let v = x;
  const e = n(ieps), i = n(iva);
  if (e < 0) v = v * (1 + -e / 100);
  if (i < 0) v = v * (1 + -i / 100);
  return v;
}

/** Precio de Kepler (`pv_lib`): costo × (1 + markup) × impuestos incluidos; guardado a 2 decimales, en la bitácora a 4. */
export function precioKepler(costo: string | number, markup: string, iva: string | null, ieps: string | null): { guardado: string; bitacora: string; doble: number } {
  const x = conImpuestos(Number(costo) * (1 + n(markup) / 100), iva, ieps);
  return { guardado: comoKepler(x, 2), bitacora: comoKepler(x, 4), doble: x };
}

/** Los tres totales de la lista sin redondear (`PV_Prov_prod.calcula`): costo de la unidad mayor × (1 − d1)(1 − d2)(1 − d3), en cadena. */
export function totalesSinRedondear(costo: string, descuentos: [string | null, string | null, string | null], factores: Tres<string | null>): Tres<number> {
  const f2 = n(factores[1]) > 0 ? n(factores[1]) : 0;
  const f3 = n(factores[2]) > 0 ? n(factores[2]) : 0;
  const conDescuentos = (x: number) => descuentos.reduce((acc, d) => acc * (1 - (n(d) || 0) / 100), x);
  const c = n(costo);
  const c3 = f3 > 0 ? c : 0;
  const c2 = f2 > 0 ? (f3 > 0 ? (c3 / f3) * f2 : c) : 0;
  const c1 = f3 > 0 ? c3 / f3 : f2 > 0 ? c2 / f2 : c;
  return [conDescuentos(c1), f2 > 0 ? conDescuentos(c2) : 0, f3 > 0 ? conDescuentos(c3) : 0];
}

/** Los tres totales de la lista, como quedan guardados (2 decimales; 0.00 en el peldaño sin factor). */
export function totalesDeLista(costo: string, descuentos: [string | null, string | null, string | null], factores: Tres<string | null>): Tres<string> {
  const t = totalesSinRedondear(costo, descuentos, factores);
  return [comoKepler(t[0], 2), n(factores[1]) > 0 ? comoKepler(t[1], 2) : '0.00', n(factores[2]) > 0 ? comoKepler(t[2], 2) : '0.00'];
}


/**
 * El markup (4 decimales) que da `precio` con ese costo, o `null` si ninguno lo da exacto. Se despeja y se prueba
 * contra la fórmula, con sus vecinos: un markup de 4 decimales no alcanza cualquier centavo.
 */
export function despejarMarkup(precio: string, costo: string, iva: string | null, ieps: string | null): string | null {
  const c = n(costo), p = n(precio);
  if (!(c > 0) || !(p > 0)) return null;
  const base = Math.round((p / conImpuestos(1, iva, ieps) / c - 1) * 1e6); // el markup en diezmilésimas de punto
  for (const delta of [0, -1, 1, -2, 2, -3, 3]) {
    const m = redondearDecimal(((base + delta) / 1e4).toFixed(4), 4);
    if (precioKepler(costo, m, iva, ieps).guardado === redondearDecimal(precio, 2)) return m;
  }
  return null;
}

// ── Lo que se revisa antes de armar ───────────────────────────────────────────────────────────

/** Peldaños que existen: con unidad y, fuera del base, con factor. Si uno tiene unidad sin factor o al revés, la escalera está corrida. */
export function peldanos(f: FichaKepler): { activos: boolean[]; corrida: boolean } {
  const activos = [true, false, false];
  let corrida = !f.unidades[0];
  for (const p of [1, 2]) {
    const u = !!(f.unidades[p] && String(f.unidades[p]).trim());
    const fac = n(f.factores[p]) > 0;
    if (u !== fac) corrida = true;
    activos[p] = u && fac;
  }
  if (activos[2] && !activos[1]) corrida = true;
  return { activos, corrida };
}

/** ¿La ficha reproduce sus propios precios? Si no, su costo o su markup no son los que Kepler usó (D10, `AUD-DAT.47`). */
export function peldanosQueNoReproducen(f: FichaKepler): number[] {
  const { activos } = peldanos(f);
  const malos: number[] = [];
  for (const p of [0, 1, 2]) {
    if (!activos[p]) continue;
    const costo = f.costos[p], m = f.markups[p], pv = f.precios[p];
    if (costo == null || m == null || pv == null || !(n(costo) > 0)) { malos.push(p + 1); continue; }
    if (!mismo(precioKepler(costo, m, f.iva, f.ieps).guardado, pv)) malos.push(p + 1);
  }
  return malos;
}

/** El primer renglón de la lista, como lo toma Kepler: el de menor clave de proveedor. */
export function primerRenglonDeLista(lista: RenglonLista[]): RenglonLista | null {
  return [...lista].sort((a, b) => (a.proveedor < b.proveedor ? -1 : a.proveedor > b.proveedor ? 1 : 0))[0] ?? null;
}

/**
 * ¿El tramo salió de la fórmula de Kepler? Por cualquiera de sus dos caminos: desde el costo guardado en la ficha
 * (la forma de la ficha) o desde el total de la lista sin redondear (la forma del proveedor). `null` = huérfano: su
 * unidad ya no está en la ficha y Kepler no lo toca. ⚠️ Un tramo en cero NO cumple: la forma de la ficha recalcula
 * todos los tramos de sus tres unidades (desde jun-2025) y lo llenaría; la Suite no lo enciende en silencio.
 */
export function tramoCumple(t: TramoKepler, f: FichaKepler, primero: RenglonLista | null): boolean | null {
  const p = f.unidades.findIndex((u) => u != null && u === t.unidad);
  if (p < 0) return null;
  const costo = f.costos[p];
  if (costo == null || t.markup == null || t.precio == null) return false;
  if (mismo(precioKepler(costo, t.markup, f.iva, f.ieps).guardado, t.precio)) return true;
  if (!primero || primero.costo == null) return false;
  const tot = totalesSinRedondear(primero.costo, primero.descuentos, f.factores)[p];
  return mismo(precioKepler(tot, t.markup, f.iva, f.ieps).guardado, t.precio);
}

/**
 * D11 (validada por Edgar el 2026-12-23): ¿el tramo difiere exactamente un centavo del que da la forma de la ficha
 * (costo guardado y markup del tramo)? Ése no frena: el plan lo recalcula, como lo haría Kepler en el siguiente
 * guardado de la ficha. El más caro, el más barato, el que difiere justo un impuesto y el que está en cero sí frenan:
 * pueden ser precios por volumen puestos a mano, y Kepler los reescribiría en silencio.
 */
export function tramoAUnCentavo(t: TramoKepler, f: FichaKepler): boolean {
  const p = f.unidades.findIndex((u) => u != null && u === t.unidad);
  if (p < 0) return false;
  const costo = f.costos[p];
  if (costo == null || t.markup == null || t.precio == null || !(n(costo) > 0) || !(n(t.precio) > 0)) return false;
  const centavos = (x: string) => Math.round(n(x) * 100);
  return Math.abs(centavos(t.precio) - centavos(precioKepler(costo, t.markup, f.iva, f.ieps).guardado)) === 1;
}

// ── El plan ───────────────────────────────────────────────────────────────────────────────────

/**
 * El plan de UNA base. Devuelve las casillas que cambian (sólo las que cambian), en el orden de Kepler: la lista, el
 * proveedor de la ficha, los markups, el costo y el precio, la bitácora y los tramos.
 */
/** La unidad de un peldaño por su nombre («caja»); sin rótulo, su lugar («la unidad 2»). Para los mensajes que ve la persona. */
function unidadDe(f: FichaKepler, p: number): string {
  return nombreDeUnidad(f.unidades[p]) || `unidad ${p + 1}`;
}
/** Las unidades como frase y sin repetir un nombre: «pieza y caja», «pieza, paquete y caja» (no «pieza y pieza y caja»). */
export const lasUnidades = (f: FichaKepler, ps: number[]) => {
  const nombres = [...new Set(ps.map((p) => unidadDe(f, p)))];
  return nombres.length < 2 ? nombres.join('') : `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
};

/** Una unidad de la ficha sin costo en la lista: Kepler dejaría su precio en 0. `null` = todas lo traen. */
export function frenoSinCosto(f: FichaKepler, costos: Tres<string | null>): string | null {
  const { activos } = peldanos(f);
  const sinCosto = [0, 1, 2].filter((p) => activos[p] && !(n(costos[p]) > 0));
  return sinCosto.length
    ? `la lista del proveedor no trae costo por ${lasUnidades(f, sinCosto)}: al guardar, Kepler dejaría ese precio en 0; corrige la lista en Kepler antes de proponer`
    : null;
}

/** Lo que frena cualquier cambio del producto en una base, sea de costo, de precio o de volumen. */
export function frenosDeLaFicha(f: FichaKepler): string[] {
  const motivos: string[] = [];
  if (peldanos(f).corrida) motivos.push('las unidades de la ficha están corridas (una unidad sin factor o un factor sin unidad): corrígelas en Kepler');
  if (f.precios.some((p) => p != null && n(p) === 0.01)) motivos.push('es un producto de promoción (precio de un centavo): no se cambia desde aquí');
  const noReproduce = peldanosQueNoReproducen(f);
  if (noReproduce.length) motivos.push(`el precio de la ficha por ${lasUnidades(f, noReproduce.map((x) => x - 1))} no sale de su costo y su markup: corrígelo en Kepler antes de proponer`);
  return motivos;
}

export function armarPlanDePrecioEnServidor(e: EstadoDePrecioEnServidor, propuesta: PropuestaDePrecio, motivo: string): PlanDePrecioEnServidor {
  const f = e.ficha;
  const plan: PlanDePrecioEnServidor = { servidor: e.servidor, casillas: [], motivos: [], avisos: [] };
  const poner = (tabla: TablaDePrecioKepler, renglon: string, campo: string, anterior: string | null, nuevo: string) => {
    if (anterior != null && mismo(anterior, nuevo)) return;
    plan.casillas.push({ servidor: e.servidor, tabla, renglon, campo, anterior, nuevo });
  };

  if (propuesta.kind === 'branch_cost' && propuesta.servidor !== e.servidor) return plan; // no es su base
  const { activos } = peldanos(f);
  plan.motivos.push(...frenosDeLaFicha(f));
  const tramosFuera = e.tramos.filter((t) => tramoCumple(t, f, primerRenglonDeLista(e.lista)) === false);
  const aUnCentavo = tramosFuera.filter((t) => tramoAUnCentavo(t, f)); // D11: no frenan; el paso 4 los recalcula
  const tramosMalos = tramosFuera.filter((t) => !aUnCentavo.includes(t));
  if (tramosMalos.length) plan.motivos.push(`${tramosMalos.length === 1 ? 'un precio por volumen no sale' : `${tramosMalos.length} precios por volumen no salen`} de su costo y su markup: este producto todavía no se cambia desde aquí`);
  if (plan.motivos.length) return plan;
  const primeroHoy = primerRenglonDeLista(e.lista);
  const desalineados = [0, 1, 2].filter((p) => activos[p] && primeroHoy && !mismo(f.costos[p], primeroHoy.totales[p] ?? null));
  if (desalineados.length)
    plan.avisos.push(`el costo de la ficha por ${lasUnidades(f, desalineados)} no es el de la lista del proveedor: al guardar, Kepler copia el de la lista y el precio también se mueve`);

  // 1 · La lista y el costo que la ficha va a copiar.
  const lista = e.lista.map((r) => ({ ...r }));
  if (propuesta.kind === 'supplier_cost' || propuesta.kind === 'branch_cost') {
    const r = lista.find((x) => x.proveedor === propuesta.proveedor);
    if (!r) { plan.motivos.push(`el proveedor ${propuesta.proveedor} no está en la lista de proveedores de esta sucursal`); return plan; }
    const hoy = r.costo == null ? null : totalesDeLista(r.costo, r.descuentos, f.factores);
    if (!hoy || [0, 1, 2].some((i) => !mismo(hoy[i], r.totales[i] ?? '0') && !(n(hoy[i]) === 0 && !(n(r.totales[i]) > 0)))) {
      plan.motivos.push(`el renglón del proveedor ${propuesta.proveedor} no sale de su costo y sus descuentos: puede traer un tercer descuento; revísalo en Kepler`);
      return plan;
    }
    const totales = totalesDeLista(propuesta.costo, propuesta.descuentos, f.factores);
    const k = propuesta.proveedor;
    poner('kdpv_prov_prod', k, 'c4', r.costo, redondearDecimal(propuesta.costo, 2));
    poner('kdpv_prov_prod', k, 'c5', r.descuentos[0], redondearDecimal(propuesta.descuentos[0], 2));
    poner('kdpv_prov_prod', k, 'c6', r.descuentos[1], redondearDecimal(propuesta.descuentos[1], 2));
    poner('kdpv_prov_prod', k, 'c7', r.descuentos[2], redondearDecimal(propuesta.descuentos[2], 2));
    ['c8', 'c9', 'c10'].forEach((c, i) => poner('kdpv_prov_prod', k, c, r.totales[i], totales[i]));
    r.costo = propuesta.costo; r.descuentos = propuesta.descuentos; r.totales = totales;
    poner('kdii', '', 'c8', f.proveedor, k); // la forma fija al proveedor guardado como el de la ficha
  }
  const primero = primerRenglonDeLista(lista);
  if (!primero) { plan.motivos.push('el producto no tiene proveedor en la lista de proveedores'); return plan; }
  const porLista = propuesta.kind === 'supplier_cost' || propuesta.kind === 'branch_cost';
  const otroPrimero = porLista && primero.proveedor !== (propuesta as { proveedor: string }).proveedor;
  if (otroPrimero)
    plan.avisos.push(`el primer proveedor de la lista es otro (${primero.proveedor}): la ficha se queda con su costo y su precio, y los precios por volumen no cambian`);
  const costos = primero.totales.map((t) => (t == null ? null : redondearDecimal(t, 2))) as Tres<string | null>;
  // Una unidad de la ficha sin costo en la lista: al guardar, Kepler copia ese 0 a la ficha y el precio de la unidad
  // (y sus tramos) queda en 0. Se frena con su motivo; un aviso no basta (2026-12-23, Francisco).
  const sinCosto = frenoSinCosto(f, costos);
  if (sinCosto) {
    plan.motivos.push(sinCosto);
    return { ...plan, casillas: [] };
  }

  // 2 · Los markups.
  const markups = [...f.markups] as Tres<string | null>;
  if (propuesta.kind === 'markup') {
    propuesta.markups.forEach((m, p) => { if (m != null && activos[p]) markups[p] = redondearDecimal(m, 4); });
  } else if (propuesta.kind === 'price') {
    for (const p of [0, 1, 2]) {
      const objetivo = propuesta.precios[p];
      if (objetivo == null || !activos[p]) continue;
      const m = despejarMarkup(objetivo, costos[p] ?? '0', f.iva, f.ieps);
      if (m == null) { plan.motivos.push(`ningún markup da exactamente $${objetivo} por ${unidadDe(f, p)}: prueba con otro precio`); continue; }
      markups[p] = m;
    }
  } else if (propuesta.kind === 'branch_cost') {
    // §4.10: el precio de la sucursal no se mueve; el markup absorbe el costo nuevo.
    for (const p of [0, 1, 2]) {
      if (!activos[p] || f.precios[p] == null) continue;
      const m = despejarMarkup(f.precios[p] as string, costos[p] ?? '0', f.iva, f.ieps);
      if (m == null) { plan.motivos.push(`con el costo nuevo ningún markup conserva el precio de $${f.precios[p]} por ${unidadDe(f, p)}`); continue; }
      markups[p] = m;
    }
  }
  if (plan.motivos.length) return { ...plan, casillas: [] };
  ['c87', 'c88', 'c89'].forEach((c, p) => { if (activos[p] && markups[p] != null) poner('kdii', '', c, f.markups[p], markups[p] as string); });

  // 3 · Costo y precio de la ficha, y su bitácora.
  const precios: Tres<string | null> = [null, null, null];
  for (const p of [0, 1, 2]) {
    if (!activos[p]) continue;
    const costo = costos[p], m = markups[p];
    if (costo == null || m == null) { plan.motivos.push(`la ${unidadDe(f, p)} no tiene costo en la lista o markup en la ficha`); continue; }
    poner('kdii', '', ['c77', 'c78', 'c79'][p], f.costos[p], costo);
    const pv = precioKepler(costo, m, f.iva, f.ieps);
    precios[p] = pv.guardado;
    poner('kdii', '', ['c90', 'c91', 'c92'][p], f.precios[p], pv.guardado);
    const u = f.unidades[p] as string;
    // Una unidad, un renglón por guardado: la ficha puede repetir la unidad (paquete, paquete y caja) y el historial de
    // Kepler se busca por su nombre. Dos renglones iguales chocaban con `ux_ppcf_casilla` y la propuesta tronaba.
    const yaEnElHistorial = plan.casillas.some((c) => c.tabla === 'kdpv_bitacora_precios' && c.renglon === u);
    if (!yaEnElHistorial && !mismo(f.precios[p], pv.guardado)) {
      const anterior = f.precios[p] == null ? '0.0000' : redondearDecimal(f.precios[p] as string, 4);
      poner('kdpv_bitacora_precios', u, 'c6', null, anterior);
      poner('kdpv_bitacora_precios', u, 'c7', null, pv.bitacora);
      poner('kdpv_bitacora_precios', u, 'c8', null, comoKepler(pv.doble - n(anterior), 4));
      poner('kdpv_bitacora_precios', u, 'c9', null, motivo);
    }
  }
  if (plan.motivos.length) return { ...plan, casillas: [] };

  // 4 · Los tramos de volumen de una unidad de la ficha, por el camino de la forma que la Suite reemplaza: la de la
  //     ficha usa el costo guardado; la del Concentrador, el total de la lista sin redondear (con impuestos; la de
  //     sucursal los omite, y eso no se copia).
  if (otroPrimero) return sinEfecto(plan);
  if (propuesta.kind === 'branch_cost') {
    // §4.10 con D3: el precio de la sucursal no se mueve, tampoco el del volumen. El markup del tramo absorbe
    // contra el costo guardado, que es el que usará Kepler en el siguiente guardado de la ficha.
    for (const t of e.tramos) {
      const p = f.unidades.findIndex((u) => u != null && u === t.unidad);
      if (p < 0 || !activos[p] || costos[p] == null || t.precio == null) continue;
      const m = despejarMarkup(t.precio, costos[p] as string, f.iva, f.ieps);
      if (m == null) { plan.motivos.push(`con el costo nuevo ningún markup conserva el precio ${t.precio} del tramo ${t.unidad} nivel ${t.nivel}`); continue; }
      poner('kdpv_prod_util', `${t.unidad}|${t.nivel}`, 'c6', t.markup, m);
    }
    return plan.motivos.length ? { ...plan, casillas: [] } : sinEfecto(plan);
  }
  const sinRedondear = porLista ? totalesSinRedondear(propuesta.costo, propuesta.descuentos, f.factores) : null;
  for (const t of e.tramos) {
    const p = f.unidades.findIndex((u) => u != null && u === t.unidad);
    if (p < 0 || !activos[p] || costos[p] == null || t.markup == null) continue;
    const base = sinRedondear ? sinRedondear[p] : (costos[p] as string);
    poner('kdpv_prod_util', `${t.unidad}|${t.nivel}`, 'c7', t.precio, precioKepler(base, t.markup, f.iva, f.ieps).guardado);
  }
  return conTramosAUnCentavo(sinEfecto(plan), aUnCentavo);
}

/** D11: dice, sin frenar, cuántos tramos a un centavo recalcula el plan. Sólo los que quedaron en sus casillas. */
function conTramosAUnCentavo(plan: PlanDePrecioEnServidor, aUnCentavo: TramoKepler[]): PlanDePrecioEnServidor {
  const cuantos = aUnCentavo.filter((t) =>
    plan.casillas.some((c) => c.tabla === 'kdpv_prod_util' && c.campo === 'c7' && c.renglon === `${t.unidad}|${t.nivel}`)).length;
  if (!cuantos) return plan;
  const texto = cuantos === 1
    ? 'un precio por volumen difería un centavo de su costo y su markup: se recalcula'
    : `${cuantos} precios por volumen diferían un centavo de su costo y su markup: se recalculan`;
  return { ...plan, avisos: [...plan.avisos, `${texto}, como lo haría Kepler al guardar la ficha`] };
}

/**
 * Un plan que no mueve ni la lista, ni el markup, ni el costo, ni el precio no se escribe, aunque los tramos se
 * movieran un centavo por el camino de cálculo, el proveedor de la ficha cambiara o el tercer descuento (que el ODS
 * no lee) quedara en cero.
 */
function sinEfecto(plan: PlanDePrecioEnServidor): PlanDePrecioEnServidor {
  const real = plan.casillas.some((c) =>
    c.tabla === 'kdpv_bitacora_precios' ||
    (c.tabla === 'kdpv_prod_util' && c.campo === 'c6') ||
    (c.tabla === 'kdii' && c.campo !== 'c8') ||
    (c.tabla === 'kdpv_prov_prod' && !(c.campo === 'c7' && c.anterior == null && n(c.nuevo) === 0)));
  if (real || !plan.casillas.length) return plan;
  return { ...plan, casillas: [], avisos: [...plan.avisos, 'la propuesta no cambia la lista, el markup, el costo ni el precio: no hay nada que escribir'] };
}

/** El plan de la red: una base por servidor. Un cambio de una sucursal sólo arma la suya. */
export function armarPlanDePrecio(estados: EstadoDePrecioEnServidor[], propuesta: PropuestaDePrecio, motivo: string): PlanDePrecioEnServidor[] {
  if (!motivo || motivo.trim().length < 3) throw new Error('armarPlanDePrecio: el cambio necesita su motivo');
  return estados
    .filter((e) => propuesta.kind !== 'branch_cost' || e.servidor === propuesta.servidor)
    .map((e) => armarPlanDePrecioEnServidor(e, propuesta, motivo.trim()));
}

/**
 * Las casillas de la ficha en que las bases no coinciden (para «homogéneo» de R1: misma ficha en las nueve). Compara
 * números como números y textos como textos.
 */
export function fichasDistintasEntreServidores(estados: EstadoDePrecioEnServidor[]): string[] {
  if (estados.length < 2) return [];
  const campos: Array<[string, (f: FichaKepler) => (string | null)[]]> = [
    ['proveedor', (f) => [f.proveedor]], ['unidades', (f) => f.unidades], ['factores', (f) => f.factores],
    ['costos', (f) => f.costos], ['markups', (f) => f.markups], ['precios', (f) => f.precios],
    ['iva', (f) => [f.iva]], ['ieps', (f) => [f.ieps]],
  ];
  const norm = (v: string | null) => (v == null || String(v).trim() === '' ? '' : Number.isFinite(Number(v)) ? String(Number(v)) : String(v).trim());
  return campos.filter(([, get]) => new Set(estados.map((e) => get(e.ficha).map(norm).join('|'))).size > 1).map(([nombre]) => nombre);
}
