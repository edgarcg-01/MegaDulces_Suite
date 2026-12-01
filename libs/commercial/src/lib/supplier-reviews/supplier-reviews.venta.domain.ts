import { PISO_RUTAS, type CategoriaDeVenta, type PisoDeVenta, type VentanaDeVenta } from '@megadulces/contracts';
import { periodoQueContiene, RevisionError } from './supplier-reviews.domain';

/**
 * `[PQ.3.30]` Compras › Proveedores › Revisión — la ficha del lado VENTA, sin base de datos (C1).
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §10.22 (DC48, DC50, DC51, DC52).
 *  - El periodo (DC52): el trimestre de calendario que cerró si Kepler ya lo cubría entero en todas las sucursales; si no,
 *    el trimestre en curso a la fecha (hasta ayer: hoy no está completo). Medido el 2026-11-30: la última sucursal empezó
 *    a vender en Kepler el 30 de septiembre, así que jul–sep no está completo.
 *  - La categoría es el PAR tipo › grupo de Kepler (DC50): no son jerarquía (un grupo aparece bajo más de un tipo).
 *  - El share es la parte de la línea en la venta de TODA la categoría en Mega Dulces, de cualquier proveedor.
 *  - Las rutas de reparto se juntan en un renglón de «pisos»: una por una no dicen nada al proveedor.
 *
 * Puras: no leen el reloj (`hoy` llega como argumento) ni la base.
 */

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const diaAntes = (d: string): string => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
/** «30 sep 2026». */
export const fechaCorta = (d: string): string => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

/** Sin ventana: el trimestre en curso apenas empieza y el cerrado no está completo en Kepler. */
export interface SinVentana {
  readonly sin: string;
}

/**
 * La ventana de la venta (DC52). `keplerDesde` = el día desde el que vende en Kepler la ÚLTIMA sucursal en cambiarse
 * (`analytics.v_branch_erp_cutover`); `null` = todas vendieron siempre en Kepler.
 */
export function ventanaDeVenta(hoy: string, keplerDesde: string | null): VentanaDeVenta | SinVentana {
  if (!FECHA.test(hoy)) throw new RevisionError('invalida', 'La ventana de la venta se pide con una fecha AAAA-MM-DD.');
  if (keplerDesde !== null && !FECHA.test(keplerDesde)) {
    throw new RevisionError('invalida', 'La fecha del cambio a Kepler tiene que ser AAAA-MM-DD.');
  }
  const actual = periodoQueContiene('quarter', hoy);
  const cerrado = periodoQueContiene('quarter', diaAntes(actual.desde));
  if (keplerDesde === null || keplerDesde <= cerrado.desde) {
    return { tipo: 'cerrado', desde: cerrado.desde, hasta: cerrado.hasta, etiqueta: cerrado.etiqueta, kepler_desde: keplerDesde, motivo: null };
  }
  const motivo = `El trimestre ${cerrado.etiqueta} no está completo en Kepler: la última sucursal empezó a vender ahí el ${fechaCorta(keplerDesde)}.`;
  const desde = keplerDesde > actual.desde ? keplerDesde : actual.desde;
  const hasta = diaAntes(hoy);
  if (hasta < desde) {
    return { sin: `${motivo} Y del trimestre ${actual.etiqueta} todavía no hay un día completo con todas las sucursales en Kepler.` };
  }
  const etiqueta = desde === actual.desde ? `${actual.etiqueta}, a la fecha` : `${actual.etiqueta}, desde el ${fechaCorta(desde)}`;
  return { tipo: 'en_curso', desde, hasta, etiqueta, kepler_desde: keplerDesde, motivo };
}

/** Un renglón de la consulta: la venta de la línea en una categoría × un almacén, en la ventana. */
export interface RenglonDeVenta {
  readonly tipo_code: string | null;
  readonly tipo: string | null;
  readonly grupo_code: string | null;
  readonly grupo: string | null;
  readonly almacen: string;
  readonly almacen_nombre: string;
  readonly es_ruta: boolean;
  /** Venta neta (sin impuestos), SIN el `U-D-12`. */
  readonly venta: number;
  /** De esa venta, la que trae costo. */
  readonly costeada: number;
  /** El costo de la venta costeada; `null` = ninguna lo trae. */
  readonly cogs: number | null;
  /** La venta neta del `U-D-12` que se deja fuera (DC51). */
  readonly ud12: number;
  /** Último día con venta (sin el `U-D-12`). */
  readonly al: string | null;
}

/** La venta de TODA una categoría en Mega Dulces (de cualquier proveedor), en la misma ventana y sin el `U-D-12`. */
export interface TotalDeCategoria {
  readonly tipo_code: string;
  readonly grupo_code: string;
  readonly venta: number;
}

export interface VentaArmada {
  readonly al: string | null;
  readonly venta: number;
  readonly margen: number | null;
  readonly margen_pct: number | null;
  readonly costeada_pct: number | null;
  readonly fuera_ud12: number;
  readonly categorias: CategoriaDeVenta[];
  readonly pisos: PisoDeVenta[];
}

const r2 = (x: number): number => Math.round(100 * x) / 100;
/** a / b en %, con un decimal; `null` sin denominador. */
const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((1000 * a) / b) / 10 : null);
const llave = (tipo: string | null, grupo: string | null): string | null => (tipo && grupo ? `${tipo}|${grupo}` : null);

/**
 * La venta de la línea, armada: total, margen, por categoría (con su share) y por piso. Las categorías y los pisos suman
 * la venta de la línea (lo vigila la prueba). Un share que pasaría de 100 % (la categoría vendiendo menos que la línea
 * dentro de ella: dos lecturas que no coinciden) sale `null`, nunca recortado a 100.
 */
export function armarVenta(renglones: readonly RenglonDeVenta[], totales: readonly TotalDeCategoria[]): VentaArmada {
  let venta = 0, costeada = 0, cogs = 0, conCosto = false, ud12 = 0;
  let al: string | null = null;
  const cats = new Map<string, { tipo: string | null; grupo: string | null; clave: string | null; venta: number; costeada: number; cogs: number; conCosto: boolean }>();
  const pisos = new Map<string, { nombre: string; venta: number; rutas: Set<string> | null }>();
  for (const r of renglones) {
    const v = Number(r.venta) || 0;
    const c = Number(r.costeada) || 0;
    venta += v; costeada += c; ud12 += Number(r.ud12) || 0;
    if (r.cogs !== null) { cogs += Number(r.cogs) || 0; conCosto = true; }
    if (r.al && (!al || r.al > al)) al = r.al;
    if (v === 0) continue;

    const clave = llave(r.tipo_code, r.grupo_code);
    const k = clave ?? `sin|${r.tipo_code ?? ''}|${r.grupo_code ?? ''}`;
    const cat = cats.get(k) ?? { tipo: r.tipo, grupo: r.grupo, clave, venta: 0, costeada: 0, cogs: 0, conCosto: false };
    cat.venta += v; cat.costeada += c;
    if (r.cogs !== null) { cat.cogs += Number(r.cogs) || 0; cat.conCosto = true; }
    cats.set(k, cat);

    const pk = r.es_ruta ? PISO_RUTAS : r.almacen;
    const piso = pisos.get(pk) ?? { nombre: r.es_ruta ? 'Rutas de reparto' : r.almacen_nombre, venta: 0, rutas: r.es_ruta ? new Set<string>() : null };
    piso.venta += v;
    piso.rutas?.add(r.almacen);
    pisos.set(pk, piso);
  }

  const total = new Map(totales.map((t) => [`${t.tipo_code}|${t.grupo_code}`, Number(t.venta) || 0]));
  const categorias: CategoriaDeVenta[] = [...cats.values()].map((c) => {
    const vc = c.clave ? total.get(c.clave) ?? null : null;
    const coherente = vc !== null && vc > 0 && c.venta <= vc + 0.01;
    return {
      tipo: c.tipo, grupo: c.grupo, venta: r2(c.venta),
      margen_pct: c.conCosto ? pct(c.costeada - c.cogs, c.costeada) : null,
      share_pct: coherente ? pct(c.venta, vc) : null,
      venta_categoria: vc === null ? null : r2(vc),
    };
  }).sort((a, b) => b.venta - a.venta || `${a.tipo ?? ''}${a.grupo ?? ''}`.localeCompare(`${b.tipo ?? ''}${b.grupo ?? ''}`));

  const pisosArmados: PisoDeVenta[] = [...pisos].map(([codigo, p]) => ({
    codigo, nombre: p.nombre, rutas: p.rutas ? p.rutas.size : null, venta: r2(p.venta), pct: pct(p.venta, venta),
  })).sort((a, b) => b.venta - a.venta || a.codigo.localeCompare(b.codigo));

  const margen = conCosto && costeada > 0 ? r2(costeada - cogs) : null;
  return {
    al,
    venta: r2(venta),
    margen,
    margen_pct: margen === null ? null : pct(costeada - cogs, costeada),
    costeada_pct: pct(costeada, venta),
    fuera_ud12: r2(ud12),
    categorias,
    pisos: pisosArmados,
  };
}

/** Qué es la cifra, en palabras (va en la ficha debajo del total). */
export const NOTA_VENTA = 'Venta neta sin impuestos de los productos de su línea en el catálogo, en todas las sucursales y '
  + 'rutas de reparto. Sin el contado no fiscal (U-D-12): ahí Kepler mezcla la re-factura de las rutas vecinales con venta '
  + 'real y todavía no se separan. La línea es la de hoy: si a un producto le cambian el proveedor, su venta se va con él.';

/** Por qué canal y clientes no salen todavía (DC51). */
export const NOTA_CANALES = 'El canal sin la re-factura de las rutas vecinales sólo se puede leer renglón por renglón, y esa '
  + 'base todavía no existe (PQ.3.31).';
export const NOTA_CLIENTES = 'El cliente sólo está en la venta renglón por renglón, y esa base todavía no existe (PQ.3.31). '
  + 'El mostrador vende casi todo a «CONTADO»: los clientes con nombre son los de mayoreo, rutas vecinales y crédito.';
