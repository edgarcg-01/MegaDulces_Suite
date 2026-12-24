/**
 * `[PQ.97]` C1 — El armado de «En curso»: de los renglones que lee `en-curso.repo.ts` a las celdas que calcula
 * `luces.ts`. Puro (no lee la base ni el reloj), para probarlo con renglones escritos a mano.
 *
 * Lo que hace, en el orden del Excel de Navidad 2026 (plan PQ §19.14):
 *  1. Las rutas suman a su sucursal madre (la que las surte); lo que no es una sucursal no entra.
 *  2. La venta de Wincaja (sin impuestos) se lleva a la base de Kepler (con impuestos) con el factor de cada
 *     producto en la misma ventana; sin factor propio, el de todos los productos juntos.
 *  3. La existencia de cada almacén entra sin negativos; el costo es el del ERP o el de la ficha.
 *  4. Lo que viene en camino ya llega ponderado por la probabilidad de llegar (D13).
 *  5. Los factores salen sólo de los productos confirmados, en las sucursales que vendieron la temporada los dos años.
 */
import {
  factores, lucesDelProducto, mismasSucursales, temporadaQueCuenta, totales, ventanasDelFactor,
  type Asignacion, type CeldaTemporada, type Factores, type FechasLuz, type LuzProducto, type TipoAlmacen,
  type TotalesTemporada, type VentaAnterior, type VentanasFactor,
} from './luces';
import { finDeLaCola } from '@megadulces/contracts';

/** Un almacén de la red: a qué sucursal suma (una ruta, a su madre) y si es CEDIS (no vende al público). */
export interface AlmacenDeLaRed {
  readonly codigo: string;
  readonly sumaA: string;
  readonly esCedis: boolean;
}

/** Venta de un almacén, un producto y una fuente, en cada ventana. Pesos tal como los guarda la fuente. */
export interface FilaVenta {
  readonly almacen: string;
  readonly sku: string;
  readonly fuente: string;
  readonly u14: number;
  readonly m14: number;
  readonly uTemporada: number;
  readonly mTemporada: number;
  readonly m14Anterior: number;
  readonly mRestoAnterior: number;
  readonly mColaAnterior: number;
  readonly mTemporadaAnterior: number;
  /** Las unidades en que se vendió (`unit_kind`). Un producto con dos (pieza y kilo) se declara: sus cantidades se suman tal cual. */
  readonly unidades?: readonly string[];
}

export interface FilaImpuesto { readonly sku: string; readonly importe: number; readonly impuestos: number }
export interface FilaExistencia { readonly almacen: string; readonly sku: string; readonly existencia: number; readonly costo: number | null }
export interface FilaTransito { readonly almacen: string; readonly sku: string; readonly unidades: number; readonly costo: number }

/** La fuente que guarda la venta SIN impuestos. Kepler, la otra, la guarda con impuestos. */
export const FUENTE_SIN_IMPUESTOS = 'wincaja';

/** Una sucursal se escribe con dos dígitos; lo demás (inventarios, equipos, pruebas) no es la red que vende. */
const ES_SUCURSAL = /^\d\d$/;

/** El factor que lleva un peso de Wincaja a la base de Kepler: (importe + IVA + IEPS) / importe. */
export function factorDeImpuestos(filas: readonly FilaImpuesto[]): { readonly porSku: ReadonlyMap<string, number>; readonly general: number } {
  let imp = 0;
  let tax = 0;
  const porSku = new Map<string, number>();
  for (const f of filas) {
    imp += f.importe;
    tax += f.impuestos;
    if (f.importe > 0) porSku.set(f.sku, (f.importe + f.impuestos) / f.importe);
  }
  return { porSku, general: imp > 0 ? (imp + tax) / imp : 1 };
}

/**
 * El corte: el último día COMPLETO de venta en TODA la red. Un día está completo en una sucursal cuando ya hay venta
 * del día siguiente; el corte es el más atrasado de esos días, y nunca hoy (hoy todavía se vende). `quienDetiene` es
 * la sucursal que lo fijó, para decirlo en pantalla. El CEDIS (`noCuentan`) no lo detiene: casi no vende al público.
 * Sin sucursales activas → `null` (no se puede decir el corte).
 *
 * Por qué no «el último día con venta» (lo que hacía el script): la corrida del 20-dic leyó el 20 a medias, y la venta
 * de sus 14 días quedó 4.5 % abajo de la que hoy guarda la base para esos mismos días (medido en C0, 23-dic).
 */
export function corteDeVenta(
  hoy: string, ultimos: readonly { readonly almacen: string; readonly ultimo: string }[], noCuentan: ReadonlySet<string> = new Set(),
): { readonly corte: string; readonly quienDetiene: string } | null {
  const vivos = ultimos.filter((u) => ES_SUCURSAL.test(u.almacen) && !noCuentan.has(u.almacen) && u.ultimo <= hoy);
  if (!vivos.length) return null;
  const masAtrasado = [...vivos].sort((a, b) => a.ultimo.localeCompare(b.ultimo) || a.almacen.localeCompare(b.almacen))[0];
  const diaAntes = (s: string): string => new Date(Date.parse(`${s}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const corte = diaAntes(masAtrasado.ultimo);
  return { corte, quienDetiene: masAtrasado.almacen };
}

interface Acumulado {
  u14: number; m14: number; uT: number; mT: number; existencia: number | null; costo: number | null;
  enCamino: number; enCaminoCosto: number;
}

export interface CeldasArmadas {
  /** sku → una celda por sucursal (las rutas ya sumadas a su madre). */
  readonly celdas: ReadonlyMap<string, readonly CeldaTemporada[]>;
  /** La venta del año anterior por sucursal, sólo de los confirmados, para los factores. */
  readonly ventasAnteriores: readonly VentaAnterior[];
  /** Lo vendido de la temporada por sucursal los dos años, sólo de los confirmados, para «mismas sucursales». */
  readonly dosAnios: readonly { readonly almacen: string; readonly este: number; readonly anterior: number }[];
  /** sku → las unidades en que se vendió. */
  readonly unidades?: ReadonlyMap<string, readonly string[]>;
}

export function armarCeldas(
  red: readonly AlmacenDeLaRed[],
  confirmados: ReadonlySet<string>,
  ventas: readonly FilaVenta[],
  impuestos: readonly FilaImpuesto[],
  existencias: readonly FilaExistencia[],
  transitos: readonly FilaTransito[],
): CeldasArmadas {
  const sumaA = new Map(red.map((a) => [a.codigo, a.sumaA]));
  const cedis = new Set(red.filter((a) => a.esCedis).map((a) => a.codigo));
  const sucursal = (codigo: string): string | null => {
    const s = sumaA.get(codigo) ?? codigo;
    return ES_SUCURSAL.test(s) ? s : null;
  };
  const tax = factorDeImpuestos(impuestos);
  const acc = new Map<string, Map<string, Acumulado>>();
  const celda = (sku: string, suc: string): Acumulado => {
    let porSuc = acc.get(sku);
    if (!porSuc) { porSuc = new Map(); acc.set(sku, porSuc); }
    let c = porSuc.get(suc);
    if (!c) { c = { u14: 0, m14: 0, uT: 0, mT: 0, existencia: null, costo: null, enCamino: 0, enCaminoCosto: 0 }; porSuc.set(suc, c); }
    return c;
  };
  const anterior = new Map<string, { u14: number; resto: number; cola: number; temporada: number; este: number }>();
  const ant = (suc: string) => {
    let a = anterior.get(suc);
    if (!a) { a = { u14: 0, resto: 0, cola: 0, temporada: 0, este: 0 }; anterior.set(suc, a); }
    return a;
  };

  const unidades = new Map<string, Set<string>>();
  for (const v of ventas) {
    const suc = sucursal(v.almacen);
    if (!suc) continue;
    for (const u of v.unidades ?? []) {
      const s = unidades.get(v.sku) ?? new Set<string>();
      s.add(u);
      unidades.set(v.sku, s);
    }
    const f = v.fuente === FUENTE_SIN_IMPUESTOS ? (tax.porSku.get(v.sku) ?? tax.general) : 1;
    const c = celda(v.sku, suc);
    c.u14 += v.u14; c.m14 += v.m14 * f; c.uT += v.uTemporada; c.mT += v.mTemporada * f;
    if (confirmados.has(v.sku)) {
      const a = ant(suc);
      a.u14 += v.m14Anterior * f; a.resto += v.mRestoAnterior * f; a.cola += v.mColaAnterior * f;
      a.temporada += v.mTemporadaAnterior * f; a.este += v.mTemporada * f;
    }
  }
  for (const e of existencias) {
    const suc = sucursal(e.almacen);
    if (!suc) continue;
    const c = celda(e.sku, suc);
    c.existencia = (c.existencia ?? 0) + Math.max(0, e.existencia);
    if (e.costo !== null && e.costo > 0) c.costo = e.costo;
  }
  for (const t of transitos) {
    const suc = sucursal(t.almacen);
    if (!suc) continue;
    const c = celda(t.sku, suc);
    c.enCamino += t.unidades; c.enCaminoCosto += t.costo;
  }

  const celdas = new Map<string, CeldaTemporada[]>();
  for (const [sku, porSuc] of acc) {
    celdas.set(sku, [...porSuc.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([suc, c]) => ({
      sku, almacen: suc, tipo: (cedis.has(suc) ? 'cedis' : 'tienda') as TipoAlmacen,
      ventaU14: c.u14, ventaM14: c.m14, ventaUTemporada: c.uT, ventaMTemporada: c.mT,
      existencia: c.existencia, enCamino: c.enCamino, enCaminoCosto: c.enCaminoCosto, costoUnitario: c.costo,
    })));
  }
  const filas = [...anterior.entries()].sort(([a], [b]) => a.localeCompare(b));
  return {
    celdas,
    ventasAnteriores: filas.map(([almacen, a]) => ({ almacen, u14: a.u14, resto: a.resto, cola: a.cola })),
    dosAnios: filas.map(([almacen, a]) => ({ almacen, este: a.este, anterior: a.temporada })),
    unidades: new Map([...unidades.entries()].map(([sku, s]) => [sku, [...s].sort()])),
  };
}

/**
 * El último día de la cola: vive en el contrato (D14) porque el calendario de la pantalla también lo usa, para ofrecer
 * «En curso» mientras dura el remate. Se reexporta para que el dominio lo siga leyendo de aquí.
 */
export { finDeLaCola };

/**
 * La unidad base en que se vendió el producto, para que la pantalla diga «pz» o «kg» (ley 2). `unit_kind` de la venta:
 * `piece` es pieza y `weight` es kilo (en Kepler, sólo si la unidad es KG). `null` = se vendió en las dos (las
 * cantidades se suman sin convertir: `unidad_mezclada`) o no hay venta con unidad: no se adivina.
 */
export function unidadDeVenta(us: readonly string[] | undefined): 'pieza' | 'kilo' | null {
  if (!us || us.length !== 1) return null;
  return us[0] === 'weight' ? 'kilo' : us[0] === 'piece' ? 'pieza' : null;
}

/** Un producto de la temporada, con la temporada en que cuenta si no es ésta (D12). */
export interface ProductoEnCurso {
  readonly luz: LuzProducto;
  /** `null` = cuenta aquí. Si no, el `season_date_id` donde cuenta: aquí se muestra con esa nota y no suma. */
  readonly seCuentaEn: string | null;
  /** Se vendió en más de una unidad (pieza y kilo): sus cantidades se suman sin convertir, y la pantalla lo dice. */
  readonly unidadMezclada: boolean;
  /** La unidad de sus cantidades (`unidadDeVenta`). */
  readonly unidad: 'pieza' | 'kilo' | null;
}

export interface EnCurso {
  readonly corte: string;
  readonly ventanas: VentanasFactor;
  /** `false` = no hay fechas del año anterior: los factores no se miden y las luces salen «no medido». */
  readonly conAnterior: boolean;
  readonly factores: Factores;
  readonly mismas: readonly string[];
  readonly productos: readonly ProductoEnCurso[];
  readonly totales: TotalesTemporada;
}

/**
 * Todo junto, para una temporada-año. `asignaciones` son las de TODAS las temporadas vivas de estos productos (D12).
 * `hoy` es el día de la foto de existencia: desde ahí se cuenta lo que falta y la cola (D15).
 * `null` = la temporada ya terminó (desde hoy ya no queda cola).
 */
export function calcularEnCurso(entrada: {
  readonly seasonDateId: string;
  readonly este: FechasLuz;
  readonly anterior: FechasLuz | null;
  readonly corte: string;
  readonly hoy: string;
  readonly confirmados: readonly string[];
  readonly porDecidir: readonly string[];
  readonly asignaciones: readonly Asignacion[];
  readonly armadas: CeldasArmadas;
}): EnCurso | null {
  // Sin año anterior las ventanas de este año se calculan igual (14 días, la temporada); las del anterior no se usan.
  const v = ventanasDelFactor(entrada.este, entrada.anterior ?? entrada.este, entrada.corte, entrada.hoy);
  if (!v) return null;
  const conAnterior = entrada.anterior !== null;
  const mismas = conAnterior ? mismasSucursales(entrada.armadas.dosAnios) : new Set<string>();
  const f: Factores = conAnterior ? factores(entrada.armadas.ventasAnteriores, mismas, v) : { resto: null, cola: null };
  const cuenta = temporadaQueCuenta(entrada.asignaciones);
  const conf = new Set(entrada.confirmados);
  const universo = [...new Set([...entrada.confirmados, ...entrada.porDecidir])];
  const productos: ProductoEnCurso[] = universo.map((sku) => {
    const grupo = conf.has(sku) ? 'confirmado' : 'por_decidir';
    const luz = lucesDelProducto(sku, grupo, entrada.armadas.celdas.get(sku) ?? [], f);
    const donde = grupo === 'confirmado' ? cuenta.get(sku) : undefined;
    const us = entrada.armadas.unidades?.get(sku);
    const unidadMezclada = (us?.length ?? 0) > 1;
    return { luz, seCuentaEn: donde !== undefined && donde !== entrada.seasonDateId ? donde : null, unidadMezclada, unidad: unidadDeVenta(us) };
  });
  return {
    corte: entrada.corte, ventanas: v, conAnterior, factores: f, mismas: [...mismas].sort(),
    productos, totales: totales(productos.filter((p) => p.seCuentaEn === null).map((p) => p.luz)),
  };
}
