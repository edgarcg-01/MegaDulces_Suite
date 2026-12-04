/**
 * `[MKT.30]`/`[MKT.31]` — Los dos rankings de Mercadotecnia, sin base de datos ni Nest.
 *
 * Regla del dev responsable (2026-11-18): son DOS preguntas y no se mezclan.
 *  · RANKING DE PROMOCIONES: ¿qué se vendió y dónde se movió? Cuenta TODA la venta de la semana
 *    (se le haya cargado a un vendedor o no). Filtros: canal · sucursal · zona.
 *  · RANKING DE VENDEDORES: ¿quién vendió más? Cuenta sólo lo que se le CARGÓ a cada uno: en
 *    mostrador, el ticket que la cajera le asignó en su arqueo (`[MKT.18]`); fuera de mostrador, la
 *    ruta o la camioneta del documento (`[MKT.28]`/`[MKT.29]`). Lo que nadie tiene cargado no se
 *    reparte: se cuenta aparte.
 *
 * DINERO (`[MKT.31]`, decisiones D1/D2, opción D medida el 2026-11-18): lo que pagó el cliente
 * (importe con impuestos de la línea de venta) por los productos que ACTIVAN la promoción (los
 * identificados por `[MKT.15]`), en los tickets donde se aplicó. Es un piso («al menos»): una
 * promoción de marca puede llevar más productos de la marca en el ticket. Sin producto identificado
 * el dinero es `null` («sin dato»), nunca 0. En los TOTALES cada producto de cada ticket se cuenta
 * una sola vez aunque active dos promociones (medido: $111,337.44 sin repetir contra $113,251.41
 * sumando por promoción, semana 46).
 */
import { Canal, CANALES } from './mkt-ranking.logic';

/** Una línea de venta ya agregada por ticket y producto (promoción o producto que la activa). */
export interface LineaVenta {
  canal: Canal;
  warehouse_code: string;
  /** La llave del ticket (única entre sucursales y fuentes). */
  ticket: string;
  sku: string;
  qty: number;
  /** Lo que pagó el cliente por esa línea, con impuestos. */
  importe: number;
  /**
   * A quién se le carga el ticket: en mostrador la persona que asignó la cajera (o `null` si no se
   * asignó); fuera de mostrador la clave de la ruta o `ruta:<n>` de la camioneta.
   */
  vendedor: string | null;
}

export interface PromoBase {
  promo_id: string;
  code: string;
  nombre: string;
  /** SKU de los productos que activan la promoción; vacío = sin identificar («sin dato»). */
  productos: string[];
  /**
   * `[MKT.47]` Dónde está VIGENTE (vendió en la semana o en las 4 anteriores). Con esto, la que no
   * vendió esta semana sale en el ranking con 0 si su canal o sucursal entra en el filtro. Sin el dato
   * (`undefined`), sólo sale si vendió. `sucursales: null` = todas.
   */
  canales?: Canal[];
  sucursales?: string[] | null;
  /** `[MKT.58]` La última venta (cualquier canal), para la vista Vigentes. Sin dato = `null`. */
  ultima_venta?: string | null;
  /**
   * `[MKT.58]` La última venta por canal × sucursal. Si viene, manda sobre `ultima_venta`: la vista Vigentes
   * clasifica con el filtro, así que la fecha también sale con el filtro (filtrando Ruta, una venta de ayer en
   * mostrador no cuenta).
   */
  ultimas?: Array<{ canal: Canal; warehouse_code: string; fecha: string }>;
  /**
   * `[MKT.71]` El objetivo GLOBAL de la promoción: `semanal` es lo guardado (paquetes a la semana) y `periodo` lo mismo
   * prorrateado al periodo (días ÷ 7 en un rango, como los renglones). Sin dato = no hay global.
   */
  objetivo_global?: { semanal: number; periodo: number } | null;
}

/**
 * `[MKT.58]` La clave de vendedor de Kepler (`v_kepler_sales_lines.vendor_code` = `sucursal:kdm1.c12`), o
 * `null` si no hay clave: vacía, o sólo la sucursal (`'01:'`, el ticket sin `c12`). Sin clave no se inventa
 * un vendedor ni un piso.
 */
export function claveVendedorKepler(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const i = s.lastIndexOf(':');
  return i >= 0 && !s.slice(i + 1).trim() ? null : s;
}

/**
 * `[MKT.58]` En mostrador, el ticket que la cajera NO asignó se carga al «piso» de la tienda: la clave
 * de vendedor que trae Kepler (`kdm1.c12`, casi siempre «SUCURSAL … PISO»). Antes no se cargaba a nadie
 * y el ranking de vendedores de Sucursales salía vacío (0 tickets asignados en toda la historia, prod
 * 2026-12-01). El piso NO es una persona: no cuenta como «asignado» y la pantalla lo dice.
 */
export const PREFIJO_PISO = 'piso:';
export const esPiso = (vendedor: string | null): boolean => !!vendedor && vendedor.startsWith(PREFIJO_PISO);

export interface ObjetivoParticipante {
  promo_id: string;
  canal: Canal;
  warehouse_code: string;
  /** El objetivo DEL PERIODO (el semanal × días ÷ 7 en un rango, `[MKT.51]`). */
  objetivo: number;
  /** `[MKT.52]` Quién: '' en mostrador; la ruta o camioneta en los demás canales (la llave del objetivo guardado). */
  vendor_code?: string;
  /** El objetivo SEMANAL (lo que se guarda y se edita). Sin dato = `objetivo`. */
  semanal?: number;
  /** true = lo fijó Mercadotecnia; false = el automático. */
  fijo?: boolean;
}

/**
 * `[MKT.52]` Un participante de la promoción: sucursal × canal × ruta, la llave con la que se guarda un
 * objetivo. Es el renglón donde el objetivo se EDITA (D2: el total no se reparte, se edita por renglón).
 */
export interface ParticipantePromo {
  warehouse_code: string;
  nombre: string;
  canal: Canal;
  /** '' en mostrador. */
  vendor_code: string;
  paquetes: number;
  objetivo: number | null;
  objetivo_semanal: number | null;
  fijo: boolean;
  avance: number | null;
  semaforo: Semaforo | null;
}

export interface SucursalInfo { nombre: string; zona: string | null }

export interface FiltroVenta {
  canal?: Canal | null;
  sucursal?: string | null;
  /** Nombre de la zona, o `SIN_ZONA` para las sucursales sin zona. */
  zona?: string | null;
}

/** Valor del filtro de zona para las sucursales que no tienen zona asignada (nunca se adivina). */
export const SIN_ZONA = 'Sin zona';

export interface DesglosePromo {
  paquetes: number;
  /** `null` = la promoción no tiene producto identificado. */
  dinero: number | null;
}

/**
 * `[MKT.49]` El semáforo del avance, regla del PM (2026-11-26): del 50 % del objetivo para arriba,
 * verde («cumple»); abajo, rojo («debajo»). Sin objetivo no hay semáforo (`null`): no se pinta de rojo
 * lo que nadie midió (ADR-056). Vive aquí para que la pantalla y el PDF no lo recalculen.
 */
export const UMBRAL_SEMAFORO = 0.5;
export type Semaforo = 'cumple' | 'debajo';
export function semaforo(avance: number | null): Semaforo | null {
  if (avance === null || !Number.isFinite(avance)) return null;
  return avance >= UMBRAL_SEMAFORO ? 'cumple' : 'debajo';
}

/** paquetes ÷ objetivo; `null` si no hay objetivo (o es 0). */
function avanceDe(paquetes: number, objetivo: number | null): number | null {
  return objetivo ? paquetes / objetivo : null;
}

export interface PromoVenta extends DesglosePromo {
  promo_id: string;
  code: string;
  nombre: string;
  /**
   * El objetivo con que se mide la promoción: el GLOBAL si lo tiene y la vista no tiene filtros (`[MKT.71]`); si no, la
   * suma de los objetivos (fijados o dinámicos) dentro del filtro. `null` = nadie tiene.
   */
  objetivo: number | null;
  /** `[MKT.71]` De dónde sale `objetivo`: el global o la suma de los renglones; `null` sin objetivo. */
  objetivo_fuente: 'global' | 'renglones' | null;
  /** `[MKT.71]` La suma de los renglones dentro del filtro (aunque mande el global: se ven los dos). */
  objetivo_renglones: number | null;
  /** `[MKT.71]` El global guardado, en paquetes a la semana (con o sin filtro, para verlo y editarlo); `null` = no tiene. */
  objetivo_global_semanal: number | null;
  /** paquetes ÷ objetivo (sin tope: aquí se ve cuánto se pasó); `null` sin objetivo. */
  avance: number | null;
  semaforo: Semaforo | null;
  por_canal: Array<DesglosePromo & { canal: Canal }>;
  por_sucursal: Array<DesglosePromo & { warehouse_code: string; nombre: string; zona: string; objetivo: number | null; avance: number | null; semaforo: Semaforo | null }>;
  por_participante: ParticipantePromo[];
  /** `[MKT.58]` La última venta de la promoción (cualquier canal); `null` = sin dato. */
  ultima_venta: string | null;
  /** `[MKT.58]` Dónde vendió en el periodo o en las 4 semanas anteriores (las vigentes sin venta dicen dónde vendían). */
  vendia_en: string[];
}

export interface PromoDeVendedor {
  code: string;
  nombre: string;
  paquetes: number;
  /** dinero ÷ paquetes: lo que pagó el cliente por un paquete, en promedio. */
  precio: number | null;
  total: number | null;
}

export interface VendedorVenta {
  /** `canal|sucursal|vendedor`. */
  clave: string;
  canal: Canal;
  warehouse_code: string;
  vendedor: string;
  paquetes: number;
  tickets: number;
  /** Lo que pagó el cliente, sin repetir un producto que active dos promociones. Sólo promos con dato. */
  total: number;
  /** Promociones vendidas sin producto identificado: su dinero no entra en `total`. */
  promos_sin_dato: number;
  promos: PromoDeVendedor[];
}

export interface RankingsVenta {
  totales: {
    paquetes: number; objetivo: number | null; dinero: number; promos: number; promos_sin_dato: number;
    /** `[MKT.50]` Promociones que vendieron al menos un paquete (las vigentes en 0 no cuentan). */
    promos_con_venta: number;
    /** Paquetes de las promociones QUE TIENEN objetivo: el avance global compara peras con peras. */
    paquetes_con_objetivo: number;
    /** paquetes_con_objetivo ÷ objetivo; `null` si ninguna tiene objetivo. */
    avance: number | null;
    semaforo: Semaforo | null;
  };
  sucursal_top: { warehouse_code: string; nombre: string; zona: string; paquetes: number } | null;
  promos: PromoVenta[];
  vendedores: VendedorVenta[];
  /** Mostrador dentro del filtro: tickets con promoción y cuántos tiene asignados la cajera. */
  mostrador: { tickets_con_promo: number; tickets_asignados: number } | null;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function zonaDe(sucursales: Map<string, SucursalInfo>, w: string): string {
  return sucursales.get(w)?.zona || SIN_ZONA;
}

/**
 * `[MKT.64]` La venta TOTAL, en cajas, de los productos que activan una promoción: con o sin la promoción
 * (D4-b del anexo de MKT). NO son «cajas de la promoción»: Kepler no dice qué trae cada paquete. Cada sucursal
 * con el factor de caja de SU ficha; lo que no tiene factor no se convierte a ojo, se cuenta aparte.
 */
export interface CajasProducto {
  cajas: number;
  /** Unidades base vendidas de SKUs sin factor de caja en la ficha de esa sucursal (no entran en `cajas`). */
  unidades_sin_factor: number;
  skus_sin_factor: string[];
}
export function cajasDeProductos(
  skus: string[],
  ventas: Array<{ canal: Canal; warehouse_code: string; sku: string; qty: number }>,
  factor: Map<string, number>,
  f: FiltroVenta,
  sucursales: Map<string, SucursalInfo>,
): CajasProducto | null {
  if (!skus.length) return null;
  const quiero = new Set(skus);
  let cajas = 0;
  let sinFactor = 0;
  const skusSin = new Set<string>();
  for (const v of ventas) {
    if (!quiero.has(v.sku) || !enFiltro(f, v.canal, v.warehouse_code, sucursales)) continue;
    const fc = factor.get(`${v.warehouse_code}|${v.sku}`);
    if (fc && fc > 0) cajas += v.qty / fc;
    else if (v.qty) { sinFactor += v.qty; skusSin.add(v.sku); }
  }
  return { cajas: r2(cajas), unidades_sin_factor: r2(sinFactor), skus_sin_factor: [...skusSin].sort() };
}

/** ¿La sucursal (y su canal) entra en el filtro? */
export function enFiltro(f: FiltroVenta, canal: Canal, w: string, sucursales: Map<string, SucursalInfo>): boolean {
  if (f.canal && f.canal !== canal) return false;
  if (f.sucursal && f.sucursal !== w) return false;
  if (f.zona && zonaDe(sucursales, w) !== f.zona) return false;
  return true;
}

/**
 * Arma los dos rankings de la semana. `lineas` trae, de los tickets con alguna promoción, las líneas
 * de los códigos de promoción y las de los productos que las activan (nada más hace falta).
 */
export function armarRankings(p: {
  lineas: LineaVenta[];
  promos: PromoBase[];
  objetivos: ObjetivoParticipante[];
  sucursales: Map<string, SucursalInfo>;
  filtro: FiltroVenta;
}): RankingsVenta {
  const { promos, sucursales, filtro } = p;
  const lineas = p.lineas.filter((l) => enFiltro(filtro, l.canal, l.warehouse_code, sucursales));
  const promoDe = new Map(promos.map((x) => [x.code, x]));
  const nombreSuc = (w: string) => sucursales.get(w)?.nombre ?? `Sucursal ${w}`;

  // Por ticket: las promos aplicadas (con su cantidad) y lo cobrado de cada producto.
  interface Ticket { canal: Canal; w: string; vendedor: string | null; promos: Map<string, number>; importe: Map<string, number> }
  const tickets = new Map<string, Ticket>();
  for (const l of lineas) {
    const t = tickets.get(l.ticket) ?? { canal: l.canal, w: l.warehouse_code, vendedor: l.vendedor, promos: new Map(), importe: new Map() };
    if (promoDe.has(l.sku)) t.promos.set(l.sku, (t.promos.get(l.sku) ?? 0) + l.qty);
    t.importe.set(l.sku, (t.importe.get(l.sku) ?? 0) + l.importe);
    if (t.vendedor === null && l.vendedor !== null) t.vendedor = l.vendedor;
    tickets.set(l.ticket, t);
  }
  const conPromo = [...tickets.entries()].filter(([, t]) => t.promos.size > 0);

  /** Lo cobrado de los productos de una promo en un ticket. */
  const dineroEn = (t: Ticket, pr: PromoBase) => pr.productos.reduce((a, s) => a + (t.importe.get(s) ?? 0), 0);

  // ── Ranking de promociones ──
  interface Acc { paquetes: number; dinero: number }
  const nuevo = (): Acc => ({ paquetes: 0, dinero: 0 });
  const porPromo = new Map<string, { total: Acc; canal: Map<Canal, Acc>; suc: Map<string, Acc> }>();
  const porSucursal = new Map<string, number>();
  /** `[MKT.52]` promo|sucursal|canal|ruta → paquetes. */
  const porParticipante = new Map<string, number>();
  const llavePart = (code: string, w: string, canal: Canal, v: string | null) => `${code}|${w}|${canal}|${canal === 'mostrador' ? '' : (v ?? '')}`;
  const vistoTotal = new Set<string>();
  let dineroTotal = 0;
  for (const [tk, t] of conPromo) {
    for (const [code, qty] of t.promos) {
      const pr = promoDe.get(code)!;
      const a = porPromo.get(code) ?? { total: nuevo(), canal: new Map(), suc: new Map() };
      const d = dineroEn(t, pr);
      const sumar = (x: Acc) => { x.paquetes += qty; x.dinero += d; };
      sumar(a.total);
      const ac = a.canal.get(t.canal) ?? nuevo(); sumar(ac); a.canal.set(t.canal, ac);
      const as = a.suc.get(t.w) ?? nuevo(); sumar(as); a.suc.set(t.w, as);
      porPromo.set(code, a);
      porSucursal.set(t.w, (porSucursal.get(t.w) ?? 0) + qty);
      const kp = llavePart(code, t.w, t.canal, t.vendedor);
      porParticipante.set(kp, (porParticipante.get(kp) ?? 0) + qty);
      for (const s of pr.productos) {
        const k = `${tk}|${s}`;
        if (!vistoTotal.has(k) && t.importe.has(s)) { vistoTotal.add(k); dineroTotal += t.importe.get(s)!; }
      }
    }
  }

  // Objetivos dentro del filtro, por promo y por promo × sucursal.
  const objPromo = new Map<string, number>();
  const objSuc = new Map<string, number>();
  /** `[MKT.52]` promo_id → (sucursal|canal|ruta → objetivo). */
  const objPart = new Map<string, Map<string, ObjetivoParticipante>>();
  for (const o of p.objetivos) {
    if (!(o.objetivo > 0) || !enFiltro(filtro, o.canal, o.warehouse_code, sucursales)) continue;
    objPromo.set(o.promo_id, (objPromo.get(o.promo_id) ?? 0) + o.objetivo);
    const k = `${o.promo_id}|${o.warehouse_code}`;
    objSuc.set(k, (objSuc.get(k) ?? 0) + o.objetivo);
    const m = objPart.get(o.promo_id) ?? new Map<string, ObjetivoParticipante>();
    m.set(`${o.warehouse_code}|${o.canal}|${o.canal === 'mostrador' ? '' : (o.vendor_code ?? '')}`, o);
    objPart.set(o.promo_id, m);
  }
  /** `[MKT.52]` Los participantes de una promo: los que vendieron y los que tienen objetivo, dentro del filtro. */
  const participantesDe = (pr: PromoBase): ParticipantePromo[] => {
    const objs = objPart.get(pr.promo_id) ?? new Map<string, ObjetivoParticipante>();
    const llaves = new Set<string>(objs.keys());
    const pref = `${pr.code}|`;
    for (const k of porParticipante.keys()) if (k.startsWith(pref)) llaves.add(k.slice(pref.length));
    return [...llaves].map((k) => {
      const [w, canal, ...resto] = k.split('|');
      const o = objs.get(k);
      const paquetes = porParticipante.get(`${pr.code}|${k}`) ?? 0;
      const objetivo = o ? o.objetivo : null;
      const av = avanceDe(paquetes, objetivo);
      return {
        warehouse_code: w, nombre: nombreSuc(w), canal: canal as Canal, vendor_code: resto.join('|'), paquetes,
        objetivo, objetivo_semanal: o ? (o.semanal ?? o.objetivo) : null, fijo: o?.fijo === true, avance: av, semaforo: semaforo(av),
      };
    }).sort((a, b) => a.warehouse_code.localeCompare(b.warehouse_code) || CANALES.indexOf(a.canal) - CANALES.indexOf(b.canal)
      || b.paquetes - a.paquetes || a.vendor_code.localeCompare(b.vendor_code));
  };

  const dineroO = (pr: PromoBase, v: number) => (pr.productos.length ? r2(v) : null);
  const sinFiltro = !filtro.canal && !filtro.sucursal && !filtro.zona;
  // `[MKT.47]` Vigente sin venta en el filtro: entra con 0 si alguno de sus canales y sucursales cae en él.
  const vigenteEnFiltro = (pr: PromoBase): boolean => {
    if (!pr.canales) return false;
    const canales = pr.canales.filter((c) => !filtro.canal || filtro.canal === c);
    if (!canales.length) return false;
    if (!filtro.sucursal && !filtro.zona) return true;
    const sucs = pr.sucursales ?? [...sucursales.keys()];
    return sucs.some((w) => canales.some((c) => enFiltro(filtro, c, w, sucursales)));
  };
  const promosVenta: PromoVenta[] = promos.filter((pr) => porPromo.has(pr.code) || vigenteEnFiltro(pr)).map((pr) => {
    const a = porPromo.get(pr.code) ?? { total: nuevo(), canal: new Map<Canal, Acc>(), suc: new Map<string, Acc>() };
    // `[MKT.71]` El global es de TODA la promoción: con un filtro de canal, sucursal o zona no se puede partir, y manda
    // la suma de los renglones de ese filtro.
    const renglones = objPromo.get(pr.promo_id) ?? null;
    const global = sinFiltro && pr.objetivo_global && pr.objetivo_global.periodo > 0 ? pr.objetivo_global.periodo : null;
    const objetivo = global ?? renglones;
    const avance = avanceDe(a.total.paquetes, objetivo);
    return {
      promo_id: pr.promo_id, code: pr.code, nombre: pr.nombre,
      paquetes: a.total.paquetes, dinero: dineroO(pr, a.total.dinero),
      objetivo, avance, semaforo: semaforo(avance),
      objetivo_fuente: global !== null ? ('global' as const) : renglones !== null ? ('renglones' as const) : null,
      objetivo_renglones: renglones,
      objetivo_global_semanal: pr.objetivo_global?.semanal ?? null,
      por_canal: CANALES.filter((c) => a.canal.has(c)).map((c) => ({ canal: c, paquetes: a.canal.get(c)!.paquetes, dinero: dineroO(pr, a.canal.get(c)!.dinero) })),
      por_sucursal: [...a.suc.entries()].map(([w, x]) => {
        const obj = objSuc.get(`${pr.promo_id}|${w}`) ?? null;
        const av = avanceDe(x.paquetes, obj);
        return {
          warehouse_code: w, nombre: nombreSuc(w), zona: zonaDe(sucursales, w),
          paquetes: x.paquetes, dinero: dineroO(pr, x.dinero), objetivo: obj, avance: av, semaforo: semaforo(av),
        };
      }).sort((x, y) => y.paquetes - x.paquetes || x.warehouse_code.localeCompare(y.warehouse_code)),
      por_participante: participantesDe(pr),
      ultima_venta: pr.ultimas
        ? (pr.ultimas.filter((u) => enFiltro(filtro, u.canal, u.warehouse_code, sucursales)).map((u) => u.fecha).sort().pop() ?? null)
        : (pr.ultima_venta ?? null),
      vendia_en: [...(pr.sucursales ?? [])].sort(),
    };
  }).sort((x, y) => y.paquetes - x.paquetes || (y.dinero ?? -1) - (x.dinero ?? -1) || x.nombre.localeCompare(y.nombre, 'es'));

  const top = [...porSucursal.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0];
  const objetivoTotal = promosVenta.reduce((acc, x) => acc + (x.objetivo ?? 0), 0);
  const paquetesConObjetivo = promosVenta.reduce((acc, x) => acc + (x.objetivo ? x.paquetes : 0), 0);
  const avanceTotal = avanceDe(paquetesConObjetivo, objetivoTotal > 0 ? objetivoTotal : null);

  // ── Ranking de vendedores: sólo lo que se le cargó a cada uno ──
  interface AccV { canal: Canal; w: string; vendedor: string; tickets: Set<string>; promos: Map<string, Acc>; visto: Set<string>; total: number }
  const porVendedor = new Map<string, AccV>();
  for (const [tk, t] of conPromo) {
    if (t.vendedor === null) continue;
    const clave = `${t.canal}|${t.w}|${t.vendedor}`;
    const v = porVendedor.get(clave) ?? { canal: t.canal, w: t.w, vendedor: t.vendedor, tickets: new Set(), promos: new Map(), visto: new Set(), total: 0 };
    v.tickets.add(tk);
    for (const [code, qty] of t.promos) {
      const pr = promoDe.get(code)!;
      const x = v.promos.get(code) ?? nuevo();
      x.paquetes += qty; x.dinero += dineroEn(t, pr);
      v.promos.set(code, x);
      for (const s of pr.productos) {
        const k = `${tk}|${s}`;
        if (!v.visto.has(k) && t.importe.has(s)) { v.visto.add(k); v.total += t.importe.get(s)!; }
      }
    }
    porVendedor.set(clave, v);
  }
  const vendedores: VendedorVenta[] = [...porVendedor.entries()].map(([clave, v]) => {
    const ps: PromoDeVendedor[] = [...v.promos.entries()].map(([code, x]) => {
      const pr = promoDe.get(code)!;
      const total = dineroO(pr, x.dinero);
      return { code, nombre: pr.nombre, paquetes: x.paquetes, total, precio: total !== null && x.paquetes > 0 ? r2(total / x.paquetes) : null };
    }).sort((a, b) => b.paquetes - a.paquetes || (b.total ?? -1) - (a.total ?? -1) || a.nombre.localeCompare(b.nombre, 'es'));
    return {
      clave, canal: v.canal, warehouse_code: v.w, vendedor: v.vendedor, tickets: v.tickets.size,
      paquetes: ps.reduce((a, x) => a + x.paquetes, 0), total: r2(v.total),
      promos_sin_dato: ps.filter((x) => x.total === null).length, promos: ps,
    };
  }).sort((a, b) => b.paquetes - a.paquetes || b.total - a.total || a.clave.localeCompare(b.clave));

  const mostrador = !filtro.canal || filtro.canal === 'mostrador'
    ? conPromo.filter(([, t]) => t.canal === 'mostrador').reduce((a, [, t]) => ({
      // `[MKT.58]` El piso no es una persona: un ticket cargado al piso NO está asignado.
      tickets_con_promo: a.tickets_con_promo + 1, tickets_asignados: a.tickets_asignados + (t.vendedor !== null && !esPiso(t.vendedor) ? 1 : 0),
    }), { tickets_con_promo: 0, tickets_asignados: 0 })
    : null;

  return {
    totales: {
      paquetes: promosVenta.reduce((a, x) => a + x.paquetes, 0),
      objetivo: objetivoTotal > 0 ? objetivoTotal : null,
      dinero: r2(dineroTotal),
      promos: promosVenta.length,
      // Una vigente sin venta (`[MKT.47]`) no deja dinero sin contar: no es «sin dato».
      promos_sin_dato: promosVenta.filter((x) => x.dinero === null && x.paquetes > 0).length,
      promos_con_venta: promosVenta.filter((x) => x.paquetes > 0).length,
      paquetes_con_objetivo: paquetesConObjetivo,
      avance: avanceTotal,
      semaforo: semaforo(avanceTotal),
    },
    sucursal_top: top ? { warehouse_code: top[0], nombre: nombreSuc(top[0]), zona: zonaDe(sucursales, top[0]), paquetes: top[1] } : null,
    promos: promosVenta,
    vendedores,
    mostrador,
  };
}
