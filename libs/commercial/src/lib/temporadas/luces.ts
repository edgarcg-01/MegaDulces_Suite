/**
 * `[PQ.97]` C1 — Las cinco luces de la temporada en curso (pestaña «En curso» de Compras › Temporadas, PQ.99; lista de
 * remate por sucursal, PQ.96). Ficha firmada el 2026-12-23 (D1–D13) y criticada por Codex el mismo día.
 *
 * Funciones PURAS: no leen la base ni el reloj. La consulta (repo) trae las celdas ya en una sola base fiscal y con
 * las rutas sumadas a su sucursal madre, y este archivo decide. Es la misma regla que los scripts de Navidad 2026
 * (puente con fecha, plan PQ §19.14), escrita una sola vez:
 *
 *   demanda que falta   = venta de los últimos 14 días × F_resto
 *   demanda de la cola  = venta de los últimos 14 días × F_cola
 *   Falta    = max(0, demanda que falta − existencia − en camino)            → a precio de venta
 *   Sobra    = max(0, existencia + en camino − demanda que falta)            → a costo
 *   Remate   = max(0, existencia + en camino − demanda que falta − cola)     → a costo
 *   Movible  = min(lo que sobra en unas tiendas, lo que falta en otras)      → a costo (el CEDIS no entra)
 *
 * ⭐ Cada luz se calcula POR PRODUCTO con toda la red, como el Excel, y DESPUÉS se reparte entre sucursales (D4):
 *    la falta de una tienda la cubre primero lo que sobra en otra tienda y luego el CEDIS. La suma por sucursal da
 *    siempre el total del producto, también en dinero y en Remate (crítica de Codex 1.1). El dinero de una
 *    sucursal se valora al precio y al costo del PRODUCTO, por eso también cuadra.
 *
 * Lo que no se puede medir sale `null`, nunca 0 (ley 12): sin factor (no hay año anterior o su base es cero), con
 * venta pero sin ningún renglón de existencia (la llave no cuadra), sin costo (D6: las piezas sí cuentan), sin precio.
 */

export type TipoAlmacen = 'tienda' | 'cedis';

/** Un producto en un almacén, para una temporada-año. Cantidades en la unidad base del producto (pieza o kilo). */
export interface CeldaTemporada {
  readonly sku: string;
  readonly almacen: string;
  readonly tipo: TipoAlmacen;
  /** Vendido en los 14 días que terminan en el corte (el último día completo). */
  readonly ventaU14: number;
  /** Lo mismo en pesos, en una sola base fiscal (a Wincaja se le suman sus impuestos). */
  readonly ventaM14: number;
  /** Vendido en lo que va de la temporada: respaldo del precio cuando no hubo venta en 14 días. */
  readonly ventaUTemporada: number;
  readonly ventaMTemporada: number;
  /** Existencia. `null` = el almacén no tiene renglón de ese producto. */
  readonly existencia: number | null;
  /** Lo que viene en camino, ponderado por la probabilidad de llegar (D13), y su costo. */
  readonly enCamino: number;
  readonly enCaminoCosto: number;
  /** Costo unitario del ERP o de la ficha. `null` o 0 = sin costo propio. */
  readonly costoUnitario: number | null;
}

/** Cuánto se vendió el año anterior en lo que falta de la venta y en la cola, por cada peso de sus 14 días. */
export interface Factores {
  /** `null` = no medido: sin año anterior, o su base de 14 días suma cero. */
  readonly resto: number | null;
  readonly cola: number | null;
}

export type Grupo = 'confirmado' | 'por_decidir';

/**
 * El reparto de un producto en una sucursal. Todo suma, por producto, al total de la red. Si el producto no se pudo
 * medir, su reparto tampoco: demanda, luces y movimientos llegan `null`, nunca 0 (ley 12).
 */
export interface LuzSucursal {
  readonly almacen: string;
  readonly tipo: TipoAlmacen;
  readonly existencia: number | null;
  readonly enCamino: number;
  readonly demandaResto: number | null;
  readonly falta: number | null;
  readonly sobra: number | null;
  readonly remate: number | null;
  /** Lo que esta tienda manda a otras (Movible) y lo que recibe. */
  readonly envia: number | null;
  readonly recibe: number | null;
  /** Lo que el CEDIS le surte a esta tienda por reabasto. */
  readonly delCedis: number | null;
  /**
   * El dinero de cada luz en este almacén, con la misma base que el del producto: la falta a precio, lo demás a costo.
   * Suman, por producto, a su `faltaDinero`, `sobraDinero`, `remateDinero` y `movibleDinero` (lo que manda). `null` sin
   * precio o costo, o sin medir. Existen para que la pantalla filtre por sucursal sin valorar por su cuenta (ley 2).
   */
  readonly faltaDinero: number | null;
  readonly sobraDinero: number | null;
  readonly remateDinero: number | null;
  readonly enviaDinero: number | null;
}

export interface LuzProducto {
  readonly sku: string;
  readonly grupo: Grupo;
  /** `false` = no hay con qué calcular las luces; `motivo` dice por qué. */
  readonly medido: boolean;
  readonly motivo: 'sin_factor' | 'sin_existencia' | null;
  /** `null` = vendió y ningún almacén tiene renglón de existencia (motivo `sin_existencia`). */
  readonly existencia: number | null;
  readonly enCamino: number;
  readonly ventaU14: number;
  readonly demandaResto: number | null;
  readonly demandaCola: number | null;
  /** Precio de venta por unidad (14 días, o la temporada); `null` = sin venta. */
  readonly precio: number | null;
  /** Costo por unidad (D6: el propio; si no, el de lo que viene en camino); `null` = sin costo. */
  readonly costo: number | null;
  readonly costoDeLoQueViene: boolean;
  readonly falta: number | null;
  readonly sobra: number | null;
  readonly remate: number | null;
  readonly movible: number | null;
  readonly faltaDinero: number | null;
  readonly sobraDinero: number | null;
  readonly remateDinero: number | null;
  readonly movibleDinero: number | null;
  /** La existencia valorada a costo (la de «Por decidir»). */
  readonly existenciaDinero: number | null;
  readonly sucursales: readonly LuzSucursal[];
}

const pos = (x: number): number => (x > 0 ? x : 0);
const tieneCosto = (c: number | null): c is number => c !== null && c > 0;

/**
 * El costo por unidad de un producto, como el Excel: el promedio de la existencia valorada (cada almacén con su
 * costo; sin costo propio, el promedio de la red), y si no hay existencia con costo, el de lo que viene en camino
 * (D6). `null` = sin costo.
 */
export function costoDelProducto(celdas: readonly CeldaTemporada[]): { costo: number | null; deLoQueViene: boolean; existenciaDinero: number | null } {
  let u = 0;
  let v = 0;
  for (const c of celdas) {
    const st = pos(c.existencia ?? 0);
    if (tieneCosto(c.costoUnitario) && st > 0) { u += st; v += st * c.costoUnitario; }
  }
  const cualquiera = celdas.find((c) => tieneCosto(c.costoUnitario))?.costoUnitario ?? null;
  const red = u > 0 ? v / u : cualquiera;
  let st = 0;
  let stV = 0;
  for (const c of celdas) {
    const e = pos(c.existencia ?? 0);
    const cu = tieneCosto(c.costoUnitario) ? c.costoUnitario : red;
    st += e;
    stV += e * (cu ?? 0);
  }
  const medio = st > 0 ? stV / st : red;
  if (tieneCosto(medio)) return { costo: medio, deLoQueViene: false, existenciaDinero: stV };
  const trU = celdas.reduce((s, c) => s + c.enCamino, 0);
  const trV = celdas.reduce((s, c) => s + c.enCaminoCosto, 0);
  if (trU > 0 && trV > 0) {
    const cu = trV / trU;
    return { costo: cu, deLoQueViene: true, existenciaDinero: st * cu };
  }
  return { costo: null, deLoQueViene: false, existenciaDinero: st > 0 ? null : 0 };
}

interface Saldo { readonly almacen: string; readonly tipo: TipoAlmacen; readonly saldo: number }

interface Reparto {
  readonly falta: Map<string, number>;
  readonly sobra: Map<string, number>;
  readonly envia: Map<string, number>;
  readonly recibe: Map<string, number>;
  readonly delCedis: Map<string, number>;
  readonly movible: number;
}

/**
 * D4: reparte entre almacenes lo que sobra y lo que falta de UN producto. `saldo` = lo que tiene menos lo que va a
 * vender. Primero lo que sobra en tiendas cubre lo que falta en tiendas (Movible); luego el CEDIS cubre lo que queda;
 * si al CEDIS le falta, lo cubre lo que todavía sobra en tiendas. Lo que nadie cubre es falta y lo que nadie usa es
 * sobra, cada uno en proporción a lo que cada almacén aportaba. Σ falta = max(0, −Σ saldo); Σ sobra = max(0, Σ saldo).
 */
export function repartir(saldos: readonly Saldo[]): Reparto {
  const falta = new Map<string, number>();
  const sobra = new Map<string, number>();
  const envia = new Map<string, number>();
  const recibe = new Map<string, number>();
  const delCedis = new Map<string, number>();
  const tiendas = saldos.filter((s) => s.tipo === 'tienda');
  const cedis = saldos.filter((s) => s.tipo === 'cedis');
  const D = tiendas.reduce((t, s) => t + pos(-s.saldo), 0);
  const S = tiendas.reduce((t, s) => t + pos(s.saldo), 0);
  const C = cedis.reduce((t, s) => t + s.saldo, 0);

  const movible = Math.min(D, S);
  const sobraTiendas = S - movible;
  let faltaTiendas = D - movible;
  let cedisCubre = 0;
  let sobraTiendasFinal = sobraTiendas;
  let sobraCedis = 0;
  let faltaCedis = 0;
  if (C >= 0) {
    cedisCubre = Math.min(C, faltaTiendas);
    faltaTiendas -= cedisCubre;
    sobraCedis = C - cedisCubre;
  } else {
    const cubre = Math.min(sobraTiendas, -C);
    sobraTiendasFinal = sobraTiendas - cubre;
    faltaCedis = -C - cubre;
  }

  for (const s of tiendas) {
    const d = pos(-s.saldo);
    const o = pos(s.saldo);
    falta.set(s.almacen, D > 0 ? (faltaTiendas * d) / D : 0);
    recibe.set(s.almacen, D > 0 ? (movible * d) / D : 0);
    delCedis.set(s.almacen, D > 0 ? (cedisCubre * d) / D : 0);
    envia.set(s.almacen, S > 0 ? (movible * o) / S : 0);
    sobra.set(s.almacen, S > 0 ? (sobraTiendasFinal * o) / S : 0);
  }
  // Varios CEDIS se tratan como uno; su resultado se reparte según lo que aportó o le faltó a cada uno.
  const peso = cedis.reduce((t, s) => t + Math.abs(s.saldo), 0);
  for (const s of cedis) {
    const w = peso > 0 ? Math.abs(s.saldo) / peso : 1 / cedis.length;
    falta.set(s.almacen, faltaCedis * w);
    sobra.set(s.almacen, sobraCedis * w);
    envia.set(s.almacen, 0);
    recibe.set(s.almacen, 0);
    delCedis.set(s.almacen, 0);
  }
  return { falta, sobra, envia, recibe, delCedis, movible };
}

/** Las cinco luces de UN producto, a partir de sus celdas (una por almacén). */
export function lucesDelProducto(sku: string, grupo: Grupo, celdas: readonly CeldaTemporada[], f: Factores): LuzProducto {
  const enCamino = celdas.reduce((s, c) => s + c.enCamino, 0);
  const u14 = celdas.reduce((s, c) => s + c.ventaU14, 0);
  // La demanda sale de lo vendido en cada almacén, nunca menos de cero: un almacén con más devoluciones que venta en
  // 14 días no le quita demanda a los demás ni hace que sobre más de lo que tiene. Sin devoluciones, es la del Excel.
  const ventaDemanda = (c: CeldaTemporada): number => pos(c.ventaU14);
  const u14Demanda = celdas.reduce((s, c) => s + ventaDemanda(c), 0);
  const m14 = celdas.reduce((s, c) => s + c.ventaM14, 0);
  const uT = celdas.reduce((s, c) => s + c.ventaUTemporada, 0);
  const mT = celdas.reduce((s, c) => s + c.ventaMTemporada, 0);
  const precio = u14 > 0 ? m14 / u14 : uT > 0 ? mT / uT : null;
  const { costo, deLoQueViene, existenciaDinero } = costoDelProducto(celdas);
  // Sin renglón de existencia en NINGÚN almacén: si no vendió, nunca llegó y su existencia es cero (lo que viene en
  // camino sí cuenta: es dinero en riesgo); si vendió, la llave del producto no cuadra entre venta y existencia, y
  // las luces no se pueden decir.
  const sinExistencia = u14Demanda > 0 && celdas.every((c) => c.existencia === null);
  const motivo = f.resto === null || f.cola === null ? 'sin_factor' : sinExistencia ? 'sin_existencia' : null;
  const existencia = sinExistencia ? null : celdas.reduce((s, c) => s + pos(c.existencia ?? 0), 0);

  const base = {
    sku, grupo, existencia, enCamino, ventaU14: u14, precio, costo, costoDeLoQueViene: deLoQueViene,
    existenciaDinero: sinExistencia ? null : existenciaDinero,
  };
  if (motivo !== null) {
    return {
      ...base, medido: false, motivo, demandaResto: null, demandaCola: null, falta: null, sobra: null, remate: null, movible: null,
      faltaDinero: null, sobraDinero: null, remateDinero: null, movibleDinero: null,
      sucursales: celdas.map((c) => ({
        almacen: c.almacen, tipo: c.tipo, existencia: c.existencia, enCamino: c.enCamino, demandaResto: null,
        falta: null, sobra: null, remate: null, envia: null, recibe: null, delCedis: null,
        faltaDinero: null, sobraDinero: null, remateDinero: null, enviaDinero: null,
      })),
    };
  }
  const FR = f.resto as number;
  const FC = f.cola as number;
  const demandaResto = u14Demanda * FR;
  const demandaCola = u14Demanda * FC;
  const oferta = (existencia ?? 0) + enCamino;
  const falta = pos(demandaResto - oferta);
  const sobra = pos(oferta - demandaResto);
  const remate = pos(oferta - demandaResto - demandaCola);

  const saldo = (c: CeldaTemporada, factor: number): Saldo => ({
    almacen: c.almacen, tipo: c.tipo, saldo: pos(c.existencia ?? 0) + c.enCamino - ventaDemanda(c) * factor,
  });
  const r1 = repartir(celdas.map((c) => saldo(c, FR)));
  const r2 = repartir(celdas.map((c) => saldo(c, FR + FC)));
  const din = (q: number, por: number | null): number | null => (por === null ? null : q * por);

  return {
    ...base, medido: true, motivo: null, demandaResto, demandaCola, falta, sobra, remate, movible: r1.movible,
    faltaDinero: din(falta, precio), sobraDinero: din(sobra, costo), remateDinero: din(remate, costo), movibleDinero: din(r1.movible, costo),
    sucursales: celdas.map((c) => ({
      almacen: c.almacen, tipo: c.tipo, existencia: c.existencia, enCamino: c.enCamino, demandaResto: ventaDemanda(c) * FR,
      falta: r1.falta.get(c.almacen) ?? 0, sobra: r1.sobra.get(c.almacen) ?? 0, remate: r2.sobra.get(c.almacen) ?? 0,
      envia: r1.envia.get(c.almacen) ?? 0, recibe: r1.recibe.get(c.almacen) ?? 0, delCedis: r1.delCedis.get(c.almacen) ?? 0,
      faltaDinero: din(r1.falta.get(c.almacen) ?? 0, precio), sobraDinero: din(r1.sobra.get(c.almacen) ?? 0, costo),
      remateDinero: din(r2.sobra.get(c.almacen) ?? 0, costo), enviaDinero: din(r1.envia.get(c.almacen) ?? 0, costo),
    })),
  };
}

/** Los totales de la temporada. Las luces suman sólo lo confirmado; «Por decidir» cuenta productos y su existencia. */
export interface TotalesTemporada {
  readonly confirmados: number;
  readonly noMedidos: number;
  /** `null` = ningún confirmado se pudo medir (o no hay confirmados): no hay suma que decir, ni cero. */
  readonly faltaDinero: number | null;
  readonly faltaDineroDesdeUnaPieza: number | null;
  readonly sobraDinero: number | null;
  readonly remateDinero: number | null;
  readonly movibleDinero: number | null;
  /** Productos con luz y sin costo (D6): su dinero no está en los totales; sus piezas sí se cuentan. */
  readonly sinCosto: number;
  readonly porDecidir: number;
  /** La existencia a costo de los «Por decidir» que tienen valor; `null` = ninguno lo tiene. */
  readonly porDecidirExistenciaDinero: number | null;
  /** «Por decidir» sin valor (sin costo o sin renglón de existencia): no están en la suma de arriba. */
  readonly porDecidirSinValor: number;
}

export function totales(todos: readonly LuzProducto[]): TotalesTemporada {
  // Un producto cuenta UNA vez: si llega repetido (candidato por dos caminos), gana el primero; si está confirmado,
  // no es «Por decidir».
  const unico = new Map<string, LuzProducto>();
  for (const p of todos) {
    const ya = unico.get(p.sku);
    if (!ya || (ya.grupo === 'por_decidir' && p.grupo === 'confirmado')) unico.set(p.sku, p);
  }
  const productos = [...unico.values()];
  const c = productos.filter((p) => p.grupo === 'confirmado');
  const m = c.filter((p) => p.medido);
  // Sin ningún confirmado medido no hay suma: se dice `null`, no $0 (ley 12). Con alguno, suma los medidos y
  // `noMedidos` / `sinCosto` declaran lo que no entró.
  const s = (xs: readonly LuzProducto[], k: (p: LuzProducto) => number | null): number | null =>
    m.length === 0 ? null : xs.reduce((t, p) => t + (k(p) ?? 0), 0);
  const pd = productos.filter((p) => p.grupo === 'por_decidir');
  const pdConValor = pd.filter((p) => p.existenciaDinero !== null);
  return {
    confirmados: c.length,
    noMedidos: c.length - m.length,
    faltaDinero: s(m, (p) => p.faltaDinero),
    faltaDineroDesdeUnaPieza: s(m.filter((p) => (p.falta ?? 0) >= 1), (p) => p.faltaDinero),
    sobraDinero: s(m, (p) => p.sobraDinero),
    remateDinero: s(m, (p) => p.remateDinero),
    movibleDinero: s(m, (p) => p.movibleDinero),
    sinCosto: m.filter((p) => p.costo === null && ((p.sobra ?? 0) > 0 || (p.remate ?? 0) > 0)).length,
    porDecidir: pd.length,
    porDecidirExistenciaDinero: pdConValor.length === 0 ? null : pdConValor.reduce((t, p) => t + (p.existenciaDinero as number), 0),
    porDecidirSinValor: pd.length - pdConValor.length,
  };
}

// ── Las ventanas del factor ─────────────────────────────────────────────────────────────────────────────────────

/** Fechas de una temporada-año, 'YYYY-MM-DD'. `colaHasta` = el último día de la cola (después del cierre). */
export interface FechasLuz {
  readonly sale_from: string;
  readonly sale_to: string;
  readonly colaHasta: string;
}

export interface Ventana { readonly desde: string; readonly hasta: string }

export interface VentanasFactor {
  /** Los 14 días de este año que terminan en el corte, y los del año anterior que les corresponden. */
  readonly u14: Ventana;
  readonly u14Anterior: Ventana;
  /**
   * Lo que falta de la venta (vacío desde que terminó) y la cola que queda, en el año anterior, contados DESDE HOY
   * (D15): la existencia es la de hoy, así que lo vendido entre el corte y hoy ya salió de ella y no se pide otra vez.
   */
  readonly restoAnterior: Ventana | null;
  readonly colaAnterior: Ventana | null;
  /** Lo que va de la temporada este año y lo mismo el anterior: el precio de respaldo y qué sucursales vendieron. */
  readonly temporada: Ventana;
  readonly temporadaAnterior: Ventana;
}

const DIA = 86_400_000;
const aDia = (s: string): number => Date.parse(`${s}T00:00:00Z`) / DIA;
const aFecha = (d: number): string => new Date(d * DIA).toISOString().slice(0, 10);

/**
 * Las ventanas con que se calculan los factores. Los 14 días terminan en el corte (el último día completo de toda la
 * red); lo que falta y la cola se cuentan desde HOY, el día de la foto de existencia (D15, firmada el 23-dic): si una
 * sucursal atrasa el corte, los días entre el corte y hoy ya se vendieron y ya salieron de la existencia, y contarlos
 * como demanda los pediría dos veces. Con la red al día el corte es ayer y las dos reglas dan lo mismo. El año anterior
 * se alinea por la DISTANCIA AL FIN DE LA VENTA (en temporadas de fecha fija es el mismo día del calendario; en las que
 * se mueven, el mismo día de la temporada). Desde que terminó la venta, «lo que falta» queda vacío (F_resto = 0) y la
 * cola sólo cuenta los días que quedan (crítica de Codex 2.5). `null` = ya no queda nada por vender desde hoy.
 */
export function ventanasDelFactor(este: FechasLuz, anterior: FechasLuz, corte: string, hoy: string): VentanasFactor | null {
  const c = aDia(corte);
  // Desde hoy, y nunca antes del día siguiente al corte (si `hoy` llegara atrasado, no se cuenta dos veces el corte).
  const inicio = Math.max(c + 1, aDia(hoy));
  const fin = aDia(este.sale_to);
  const finAnt = aDia(anterior.sale_to);
  const colaFin = aDia(este.colaHasta);
  const colaFinAnt = aDia(anterior.colaHasta);
  if (inicio > colaFin) return null;
  const alAnterior = (d: number): number => finAnt - (fin - d);
  const u14 = { desde: aFecha(c - 13), hasta: aFecha(c) };
  const u14Anterior = { desde: aFecha(alAnterior(c - 13)), hasta: aFecha(alAnterior(c)) };
  const restoAnterior = inicio <= fin ? { desde: aFecha(alAnterior(inicio)), hasta: anterior.sale_to } : null;
  const inicioCola = Math.max(fin + 1, inicio);
  const colaAnterior = inicioCola <= colaFin && alAnterior(inicioCola) <= colaFinAnt
    ? { desde: aFecha(alAnterior(inicioCola)), hasta: aFecha(colaFinAnt) }
    : null;
  const hastaT = Math.min(c, fin);
  return {
    u14, u14Anterior, restoAnterior, colaAnterior,
    temporada: { desde: este.sale_from, hasta: aFecha(hastaT) },
    temporadaAnterior: { desde: anterior.sale_from, hasta: aFecha(alAnterior(hastaT)) },
  };
}

/** Venta del año anterior de UNA sucursal en las tres ventanas, en pesos de una sola base. */
export interface VentaAnterior { readonly almacen: string; readonly u14: number; readonly resto: number; readonly cola: number }

/** Lo vendido de la temporada (productos confirmados) por una sucursal, en lo que va de este año y del anterior. */
export interface VentaDosAnios { readonly almacen: string; readonly este: number; readonly anterior: number }

/**
 * «Mismas sucursales»: las que vendieron productos confirmados de la temporada los DOS años, en lo que va de cada uno.
 * Una sucursal nueva, o una que no vendió la temporada el año pasado, no entra al factor: su crecimiento no es la
 * curva de la temporada.
 */
export function mismasSucursales(ventas: readonly VentaDosAnios[]): Set<string> {
  return new Set(ventas.filter((v) => v.este > 0 && v.anterior > 0).map((v) => v.almacen));
}

/**
 * Los factores de la temporada: uno por temporada, no por producto ni por tienda. Se suman los productos
 * confirmados de las sucursales que vendieron la temporada los dos años (`mismas`). Base cero → `null`.
 */
export function factores(ventas: readonly VentaAnterior[], mismas: ReadonlySet<string>, v: VentanasFactor): Factores {
  let a14 = 0;
  let aR = 0;
  let aC = 0;
  for (const x of ventas) {
    if (!mismas.has(x.almacen)) continue;
    a14 += x.u14;
    aR += x.resto;
    aC += x.cola;
  }
  if (!(a14 > 0)) return { resto: null, cola: null };
  return { resto: v.restoAnterior ? aR / a14 : 0, cola: v.colaAnterior ? aC / a14 : 0 };
}

// ── D12: un producto en dos temporadas vivas ────────────────────────────────────────────────────────────────────

export interface Asignacion {
  readonly sku: string;
  readonly season_date_id: string;
  readonly state: 'por_iniciar' | 'en_venta' | 'pasado_el_corte' | 'en_remate';
  /** El día en que deja de venderse: `cutoff` o, si no hay, `sale_to`. */
  readonly cierra: string;
}

/**
 * D12: en qué temporada cuenta un producto que está en dos vivas. Cuenta en la que está en venta; si las dos lo están,
 * o ninguna, en la que cierra primero (desempate estable por id). Devuelve sku → season_date_id que cuenta; en las
 * demás el producto aparece con la nota «se cuenta en» y no suma.
 */
export function temporadaQueCuenta(asignaciones: readonly Asignacion[]): Map<string, string> {
  const porSku = new Map<string, Asignacion[]>();
  for (const a of asignaciones) porSku.set(a.sku, [...(porSku.get(a.sku) ?? []), a]);
  const out = new Map<string, string>();
  for (const [sku, xs] of porSku) {
    const enVenta = xs.filter((a) => a.state === 'en_venta');
    const pool = enVenta.length > 0 ? enVenta : xs;
    const elegida = [...pool].sort((a, b) => a.cierra.localeCompare(b.cierra) || a.season_date_id.localeCompare(b.season_date_id))[0];
    out.set(sku, elegida.season_date_id);
  }
  return out;
}
