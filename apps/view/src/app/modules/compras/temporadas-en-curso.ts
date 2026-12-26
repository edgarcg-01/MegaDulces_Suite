import {
  finDeLaCola, warehouseName,
  type EnCursoTemporada, type FechasTemporada, type LuzEnCurso, type LuzSucursalEnCurso, type MotivoSinLuz, type UnidadEnCurso,
} from '@megadulces/contracts';

/**
 * `[PQ.97]` R1 C3 — Las reglas puras de la pantalla «En curso» (Compras › Temporadas). Ficha «Temporadas: el semáforo
 * de la temporada en curso y el remate» (D1–D15). Todo lo que la pantalla decide sin el servidor vive aquí, con sus
 * pruebas: qué producto va en cada lista, cuáles quedan a un clic (D7), la frase de arriba y el remate por sucursal.
 *
 * ⛔ Aquí no se valora nada: el dinero de cada luz, por producto y por sucursal, llega calculado del servidor (ley 2).
 * Lo que no se pudo medir llega `null` y sigue `null` (ley 12): nunca se suma como cero ni se pinta como $0.
 */

/** Las listas de la pantalla. `sin_medir` sólo se ofrece cuando hay confirmados que no se pudieron medir. */
export type LuzVista = 'falta' | 'por_decidir' | 'movible' | 'sobra' | 'remate' | 'sin_medir';
export const LUCES_VISTA: readonly LuzVista[] = ['falta', 'por_decidir', 'movible', 'sobra', 'remate', 'sin_medir'];
export const ETIQUETA_LUZ: Readonly<Record<LuzVista, string>> = {
  falta: 'Falta', por_decidir: 'Por decidir', movible: 'Movible', sobra: 'Sobra', remate: 'Remate', sin_medir: 'Sin dato',
};
export const esLuzVista = (x: unknown): x is LuzVista => typeof x === 'string' && (LUCES_VISTA as readonly string[]).includes(x);

/** Las luces que se reparten por sucursal. «Por decidir» y «Sin dato» son de toda la red: se deciden una vez. */
export const LUZ_POR_SUCURSAL: ReadonlySet<LuzVista> = new Set<LuzVista>(['falta', 'sobra', 'remate', 'movible']);

/** D7: una fila de menos de esto (o una falta de menos de una pieza) queda a un clic, con su conteo. */
export const MENOR_DINERO = 1000;

const DIA = 86_400_000;
const aDia = (f: string): number => Date.parse(`${f}T00:00:00Z`);
const aFecha = (d: number): string => new Date(d).toISOString().slice(0, 10);
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** `2026-12-24` → «24-dic». */
export function diaCorto(f: string | null | undefined): string {
  if (!f || !/^\d{4}-\d{2}-\d{2}/.test(f)) return '—';
  return `${Number(f.slice(8, 10))}-${MESES[Number(f.slice(5, 7)) - 1]}`;
}

/** Desde el cierre de la venta la pantalla es la lista de remate (ficha: «una sola pantalla sirve en dos momentos»). */
export const enRemate = (v: Pick<EnCursoTemporada, 'hoy' | 'sale_to'>): boolean => v.hoy > v.sale_to;

/** Con qué lista abre: antes del cierre, Falta; desde el cierre, Remate (ficha, pregunta 1). */
export const luzInicial = (v: Pick<EnCursoTemporada, 'hoy' | 'sale_to'>): LuzVista => (enRemate(v) ? 'remate' : 'falta');

/**
 * Regla 4: la tira lleva sólo lo que decide, de 1 a 4. Antes del cierre, las cuatro luces del inventario; desde el
 * cierre ya no queda venta que esperar (Falta y Movible valen cero), así que va primero lo que se remata y lo que hay.
 * «Por decidir» y «Sin dato» no son luces del inventario: van en su propia línea, con su botón.
 */
export const lucesDeLaTira = (v: Pick<EnCursoTemporada, 'hoy' | 'sale_to'>): readonly LuzVista[] =>
  enRemate(v) ? ['remate', 'sobra'] : ['falta', 'sobra', 'remate', 'movible'];

/** El primer día del remate: el que dice la temporada, o el día siguiente al cierre. */
export const remateDesde = (v: Pick<EnCursoTemporada, 'sale_to' | 'clearance_from'>): string =>
  v.clearance_from ?? aFecha(aDia(v.sale_to) + DIA);

/** La línea de debajo del título: cuánto le queda a la venta, o desde cuándo y hasta cuándo va el remate. */
export function lineaDeLaTemporada(v: Pick<EnCursoTemporada, 'hoy' | 'sale_from' | 'sale_to' | 'clearance_from' | 'cola_hasta'>): string {
  if (enRemate(v)) return `En remate desde el ${diaCorto(remateDesde(v))}, hasta el ${diaCorto(v.cola_hasta)}`;
  const quedan = Math.round((aDia(v.sale_to) - aDia(v.hoy)) / DIA) + 1;
  const cuanto = quedan <= 1 ? 'hoy es el último día' : `quedan ${quedan} días`;
  return `Venta hasta el ${diaCorto(v.sale_to)} · ${cuanto}`;
}

/**
 * ¿El calendario ofrece «En curso» para estas fechas? Mientras se vende y mientras dura su cola (D14): pasada la cola
 * ya no hay nada que decidir. Las fechas de otro año por confirmar (2027 propuesta) no tienen venta todavía.
 */
export function ofreceEnCurso(f: Pick<FechasTemporada, 'momento' | 'sale_to' | 'clearance_from'> | null, hoy: string): boolean {
  if (!f) return false;
  if (f.momento === 'en_venta') return true;
  return f.momento === 'terminada' && hoy <= finDeLaCola(f);
}

// ── Las filas de cada lista ────────────────────────────────────────────────────────────────────────────────────────

/** Una fila de la tabla. `cantidad` y `dinero` son los de la luz (y de la sucursal, si se filtró por una). */
export interface FilaEnCurso {
  readonly sku: string;
  readonly nombre: string;
  readonly cantidad: number | null;
  readonly dinero: number | null;
  readonly unidad: UnidadEnCurso | null;
  readonly mezclada: boolean;
  /** Dónde: las sucursales de esa luz, o por qué no se midió. `''` si se filtró por una sucursal. */
  readonly donde: string;
  readonly ventaU14: number;
  /** D7: queda a un clic. */
  readonly menor: boolean;
  readonly p: LuzEnCurso;
}

/** El renglón de una sucursal en un producto, o `null`. */
const deLaSucursal = (p: LuzEnCurso, almacen: string): LuzSucursalEnCurso | null =>
  p.sucursales.find((s) => s.almacen === almacen) ?? null;

/** La cantidad de una luz en una sucursal (Movible: lo que manda a otras tiendas). */
function cantidadSucursal(s: LuzSucursalEnCurso, luz: LuzVista): number | null {
  switch (luz) {
    case 'falta': return s.falta;
    case 'sobra': return s.sobra;
    case 'remate': return s.remate;
    case 'movible': return s.envia;
    default: return s.existencia;
  }
}

function dineroSucursal(s: LuzSucursalEnCurso, luz: LuzVista): number | null {
  switch (luz) {
    case 'falta': return s.falta_dinero;
    case 'sobra': return s.sobra_dinero;
    case 'remate': return s.remate_dinero;
    case 'movible': return s.envia_dinero;
    default: return null;
  }
}

function cantidadProducto(p: LuzEnCurso, luz: LuzVista): number | null {
  switch (luz) {
    case 'falta': return p.falta;
    case 'sobra': return p.sobra;
    case 'remate': return p.remate;
    case 'movible': return p.movible;
    default: return p.existencia;
  }
}

function dineroProducto(p: LuzEnCurso, luz: LuzVista): number | null {
  switch (luz) {
    case 'falta': return p.falta_dinero;
    case 'sobra': return p.sobra_dinero;
    case 'remate': return p.remate_dinero;
    case 'movible': return p.movible_dinero;
    default: return p.existencia_dinero;
  }
}

/**
 * ¿El producto va en esta lista? Las cuatro luces, sólo los confirmados medidos con algo en esa luz (en la sucursal,
 * si se eligió una); «Por decidir», lo que la venta propone y nadie decidió; «Sin medir», los confirmados sin luces.
 */
export function vaEnLaLuz(p: LuzEnCurso, luz: LuzVista, almacen: string | null = null): boolean {
  if (luz === 'por_decidir') return p.grupo === 'por_decidir';
  if (luz === 'sin_medir') return p.grupo === 'confirmado' && !p.medido;
  if (p.grupo !== 'confirmado' || !p.medido) return false;
  const q = almacen && LUZ_POR_SUCURSAL.has(luz)
    ? (() => { const s = deLaSucursal(p, almacen); return s ? cantidadSucursal(s, luz) : null; })()
    : cantidadProducto(p, luz);
  return q !== null && q > 0;
}

/** Cuántos productos cuentan en cada luz: sin los que se cuentan en otra temporada (D12), que no suman aquí. */
export function cuentasPorLuz(ps: readonly LuzEnCurso[]): Readonly<Record<LuzVista, number>> {
  const c = { falta: 0, por_decidir: 0, movible: 0, sobra: 0, remate: 0, sin_medir: 0 } as Record<LuzVista, number>;
  for (const p of ps) {
    if (p.se_cuenta_en) continue;
    for (const l of LUCES_VISTA) if (vaEnLaLuz(p, l)) c[l] += 1;
  }
  return c;
}

const POR_QUE: Readonly<Record<MotivoSinLuz, string>> = {
  sin_factor: 'Sin año anterior',
  sin_existencia: 'Sin existencia leída',
};

/** Por qué un producto salió sin dato, como estado (regla 19). */
export const porQueSinDato = (m: MotivoSinLuz | null): string => (m ? POR_QUE[m] : 'Sin dato');

const NUM0 = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });
const NUM1 = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Una cantidad con su unidad (ley 2): piezas sin decimales (salvo menos de una), kilos con uno. */
export function cantidadConUnidad(n: number | null, unidad: UnidadEnCurso | null): string {
  if (n === null) return '—';
  if (unidad === 'kilo') return `${NUM1.format(n)} kg`;
  const v = n > 0 && n < 1 ? NUM1.format(n) : NUM0.format(n);
  return unidad === 'pieza' ? `${v} pz` : `${v} (sin unidad)`;
}

/** La cantidad de una fila o del panel: si se vendió por pieza y por kilo, la suma no dice nada y no se muestra. */
export function cantidadDe(n: number | null, unidad: UnidadEnCurso | null, mezclada: boolean): string {
  return mezclada ? '— (pz y kg)' : cantidadConUnidad(n, unidad);
}

/** «Morelia Abastos 430 pz · Zamora Centro 120 pz · y 3 más»: las sucursales de esa luz, de la que más a la que menos. */
function sucursalesDeLaLuz(p: LuzEnCurso, luz: LuzVista): string {
  if (luz === 'movible') {
    const nombres = (xs: readonly LuzSucursalEnCurso[]): string => {
      const n = xs.map((s) => warehouseName(s.almacen));
      return n.length <= 2 ? n.join(' y ') : `${n.slice(0, 2).join(', ')} y ${n.length - 2} más`;
    };
    const salen = p.sucursales.filter((s) => (s.envia ?? 0) > 0).sort((a, b) => (b.envia ?? 0) - (a.envia ?? 0));
    const llegan = p.sucursales.filter((s) => (s.recibe ?? 0) > 0).sort((a, b) => (b.recibe ?? 0) - (a.recibe ?? 0));
    return salen.length && llegan.length ? `De ${nombres(salen)} a ${nombres(llegan)}` : '';
  }
  const con = p.sucursales
    .map((s) => ({ s, q: cantidadSucursal(s, luz) }))
    .filter((x): x is { s: LuzSucursalEnCurso; q: number } => x.q !== null && x.q > 0)
    .sort((a, b) => b.q - a.q);
  const top = con.slice(0, 2).map((x) => `${warehouseName(x.s.almacen)} ${cantidadConUnidad(x.q, p.unidad)}`);
  return con.length > 2 ? `${top.join(' · ')} · y ${con.length - 2} más` : top.join(' · ');
}

/**
 * Las filas de una lista. Fuera quedan los que se cuentan en otra temporada (D12, van aparte con su nota). Con una
 * sucursal elegida, la cantidad y el dinero son los de esa sucursal (los calcula el servidor); «Por decidir» y «Sin
 * medir» no se filtran por sucursal.
 */
export function filasDeLaLuz(ps: readonly LuzEnCurso[], luz: LuzVista, almacen: string | null = null): FilaEnCurso[] {
  const porSucursal = almacen !== null && LUZ_POR_SUCURSAL.has(luz);
  return ps
    .filter((p) => !p.se_cuenta_en && vaEnLaLuz(p, luz, porSucursal ? almacen : null))
    .map((p) => {
      const s = porSucursal ? deLaSucursal(p, almacen as string) : null;
      const cantidad = p.unidad_mezclada ? null : s ? cantidadSucursal(s, luz) : cantidadProducto(p, luz);
      const dinero = s ? dineroSucursal(s, luz) : dineroProducto(p, luz);
      // D7: las de menos de $1,000 y las faltas de menos de una pieza. «Sin medir» se ve entera: son pocas y sin dinero.
      const menor = luz !== 'sin_medir'
        && ((luz === 'falta' && cantidad !== null && cantidad < 1) || (dinero !== null && dinero < MENOR_DINERO));
      const donde = luz === 'sin_medir' ? porQueSinDato(p.motivo) : porSucursal || luz === 'por_decidir' ? '' : sucursalesDeLaLuz(p, luz);
      return {
        sku: p.sku, nombre: p.nombre, cantidad, dinero, unidad: p.unidad, mezclada: p.unidad_mezclada, donde,
        ventaU14: p.venta_u14, menor, p,
      };
    });
}

/** El orden de la tabla al abrir: por dinero, de mayor a menor; lo que no tiene dinero, al final (ficha, pregunta 1). */
export function porDinero(a: FilaEnCurso, b: FilaEnCurso): number {
  if (a.dinero === null && b.dinero === null) return (b.cantidad ?? 0) - (a.cantidad ?? 0);
  if (a.dinero === null) return 1;
  if (b.dinero === null) return -1;
  return b.dinero - a.dinero;
}

/** Lo que suma el pie: el dinero de las filas que se ven (las que no tienen dinero no entran, y se cuentan aparte). */
export function totalDeFilas(fs: readonly FilaEnCurso[]): { readonly dinero: number | null; readonly sinDinero: number } {
  const con = fs.filter((f) => f.dinero !== null);
  return { dinero: con.length ? con.reduce((t, f) => t + (f.dinero as number), 0) : null, sinDinero: fs.length - con.length };
}

/**
 * Lo que publica la tira para una luz: el dinero y los productos de TODA su lista, menores incluidos, en la sucursal
 * elegida (B1: la tira y la tabla cuentan el mismo universo). Sale de las mismas filas que la tabla, así que la tira
 * y el pie con menores dicen lo mismo por construcción. `dinero: null` = ningún confirmado se pudo medir (nunca $0).
 */
export function resumenDeLuz(ps: readonly LuzEnCurso[], luz: LuzVista, almacen: string | null = null): { readonly dinero: number | null; readonly productos: number; readonly sinDinero: number } {
  const fs = filasDeLaLuz(ps, luz, almacen);
  const hayMedidos = ps.some((p) => p.grupo === 'confirmado' && p.medido && !p.se_cuenta_en);
  if (fs.length === 0) return { dinero: luz === 'por_decidir' || hayMedidos ? 0 : null, productos: 0, sinDinero: 0 };
  const t = totalDeFilas(fs);
  return { dinero: t.dinero, productos: fs.length, sinDinero: t.sinDinero };
}

/** Los productos que se cuentan en otra temporada (D12): se muestran con su nota y no suman. */
export function seCuentanEnOtra(ps: readonly LuzEnCurso[]): { readonly sku: string; readonly nombre: string; readonly donde: string }[] {
  return ps
    .filter((p) => p.se_cuenta_en !== null)
    .map((p) => {
      const o = p.se_cuenta_en as NonNullable<LuzEnCurso['se_cuenta_en']>;
      return { sku: p.sku, nombre: p.nombre, donde: o.temporada ? `${o.temporada}${o.year ? ` ${o.year}` : ''}` : 'otra temporada' };
    });
}

// ── La frase de arriba ─────────────────────────────────────────────────────────────────────────────────────────────

const PESOS = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });

/** Dinero corto para una frase: «$1.50 M», «$424 mil», «$950». */
export function dineroCorto(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} M`;
  if (a >= 1_000) return `$${Math.round(n / 1_000).toLocaleString('es-MX')} mil`;
  return PESOS.format(n);
}

export const productos = (n: number): string => `${n} ${n === 1 ? 'producto' : 'productos'}`;

/**
 * La respuesta de la pantalla, en palabras (§Q.1/§Q.2), con los totales del servidor. Antes del cierre: cuánto falta
 * y en cuántos productos (la luz con que abre), cuánto puede sobrar y, de eso, cuánto iría a remate. Desde el cierre:
 * cuánto queda para remate. Una cifra sin dato se dice así; nunca sale como $0.
 */
export function fraseEnCurso(v: EnCursoTemporada): string {
  if (v.estado === 'sin_corte') return 'Ninguna sucursal vendió esta temporada en los últimos 14 días: todavía no hay ritmo con qué medirla.';
  if (v.estado === 'terminada') return `La temporada terminó: su remate se siguió hasta el ${diaCorto(v.cola_hasta)}.`;
  const t = v.totales;
  if (!t) return 'Las cifras de la temporada no se pudieron leer.';
  const c = cuentasPorLuz(v.productos);
  if (enRemate(v)) {
    const r = t.remate_dinero === null
      ? 'Remate: sin dato.'
      : c.remate ? `Quedan ${dineroCorto(t.remate_dinero)} a costo sin impuestos para remate en ${productos(c.remate)}.` : 'No queda nada para remate.';
    return `${r} El precio lo pone Mercadotecnia.`;
  }
  const falta = t.falta_dinero === null
    ? 'Falta: sin dato.'
    : c.falta ? `Faltan ${dineroCorto(t.falta_dinero)} a precio de venta con impuestos en ${productos(c.falta)}.` : 'No falta nada.';
  if (t.sobra_dinero === null) return `${falta} Sobra: sin dato.`;
  if (!c.sobra) return `${falta} No sobra nada.`;
  const remate = t.remate_dinero === null ? '; remate: sin dato.' : c.remate ? `; de eso, ${dineroCorto(t.remate_dinero)} irían a remate.` : '.';
  return `${falta} Pueden sobrar ${dineroCorto(t.sobra_dinero)} a costo sin impuestos al cierre${remate}`;
}

/** Lo que la frase no dice y la persona tiene que saber para leer las cifras (D6). «Sin dato» va en su botón. */
export function avisosEnCurso(v: EnCursoTemporada): string[] {
  const t = v.totales;
  if (!t || v.estado !== 'listo') return [];
  const out: string[] = [];
  if (!v.con_anterior) out.push('No hay fechas de esta temporada el año anterior: las cifras salen sin dato.');
  if (t.sin_costo) out.push(`${productos(t.sin_costo)} sin costo: su dinero no está en las sumas.`);
  return out;
}

// ── Remate por sucursal ────────────────────────────────────────────────────────────────────────────────────────────

export interface RemateSucursal {
  readonly almacen: string;
  readonly productos: number;
  /** A costo; `null` si ningún producto de esa sucursal tiene costo. */
  readonly dinero: number | null;
  /** Productos que rematan ahí sin costo: están en `productos` y no en `dinero`. */
  readonly sinCosto: number;
}

/** Lo que se queda para remate en cada almacén, de los confirmados medidos que cuentan aquí. De más a menos dinero. */
export function rematePorSucursal(ps: readonly LuzEnCurso[]): RemateSucursal[] {
  const m = new Map<string, { productos: number; dinero: number; conDinero: number; sinCosto: number }>();
  for (const p of ps) {
    if (p.se_cuenta_en || p.grupo !== 'confirmado' || !p.medido) continue;
    for (const s of p.sucursales) {
      if (s.remate === null || s.remate <= 0) continue;
      const x = m.get(s.almacen) ?? { productos: 0, dinero: 0, conDinero: 0, sinCosto: 0 };
      x.productos += 1;
      if (s.remate_dinero === null) x.sinCosto += 1;
      else { x.dinero += s.remate_dinero; x.conDinero += 1; }
      m.set(s.almacen, x);
    }
  }
  return [...m.entries()]
    .map(([almacen, x]) => ({ almacen, productos: x.productos, dinero: x.conDinero ? x.dinero : null, sinCosto: x.sinCosto }))
    .sort((a, b) => (b.dinero ?? -1) - (a.dinero ?? -1) || warehouseName(a.almacen).localeCompare(warehouseName(b.almacen)));
}

/** Las sucursales que se pueden elegir en el filtro: las que aparecen en algún producto, por nombre. */
export function sucursalesDeLaTemporada(ps: readonly LuzEnCurso[]): string[] {
  const s = new Set<string>();
  for (const p of ps) for (const x of p.sucursales) s.add(x.almacen);
  return [...s].sort((a, b) => warehouseName(a).localeCompare(warehouseName(b)));
}

// ── A dónde lleva cada fila ────────────────────────────────────────────────────────────────────────────────────────

/** Pedido con el producto (y las sucursales que lo piden) ya filtrados: ahí se pide o se sube la cantidad. */
export function ligaAPedido(f: FilaEnCurso, luz: LuzVista, almacen: string | null): { readonly path: string; readonly query: Record<string, string> } {
  const almacenes = almacen
    ? [almacen]
    : f.p.sucursales.filter((s) => { const q = cantidadSucursal(s, luz); return q !== null && q > 0; }).map((s) => s.almacen);
  return { path: '/compras/pedido', query: almacenes.length ? { search: f.sku, warehouse_ids: almacenes.join(',') } : { search: f.sku } };
}
