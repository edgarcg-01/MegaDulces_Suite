import type { CantidadAMano, CruceDeCarga, DiferenciaDeCarga, LecturaEnCarga, ProductoEnCarga, ResultadoDeCarga } from '@megadulces/contracts';
import { cantidadTexto } from '../../revision-caja';
import { motivoHttp, type ErrorHttpLike } from '../../shared/http-motivo';

/**
 * `[PQ.190]` El conteo de una carga de traspaso, sin Angular ni red: qué se guarda en el equipo, cómo se suma lo que
 * contesta el servidor y qué se dice cuando una lectura no sumó.
 */

/** Los más que se aceptan de un golpe. El servidor admite 9,999; con más de cuatro cifras ya es un código del lector. */
export const MAX_IGUALES = 9_999;
const CIFRAS = 4;

interface OpBase {
  /** La llave de la lectura (`client_uuid`): repetirla no suma dos veces. */
  uuid: string;
  /** Los vales de SU carga: lo leído sube aunque la persona ya esté en otra. */
  ids: string[];
  /** De dónde viene su carga, para nombrarla si ya no es la que está en pantalla. */
  de: string;
  /** Cuántas veces contestó el servidor con una falla suya (5xx). La red caída no cuenta. */
  intentos: number;
}

export interface OpLeer extends OpBase {
  tipo: 'leer';
  barcode: string;
  qty: number;
  line_qty?: number;
  line_unit?: string;
  /** La lectura a la que sustituye («eran 20, no 1»): se deshace antes de ésta, en la misma operación. */
  reemplaza?: string;
}

export interface OpDeshacer extends OpBase {
  tipo: 'deshacer';
}

export type OpDeCarga = OpLeer | OpDeshacer;

export type RazonPorResolver = 'desconocido' | 'ambiguo' | 'a_mano' | 'cerrada' | 'caja' | 'otra';

/** Una lectura que no sumó y espera que la persona la resuelva o la quite. Nunca se tira sola. */
export interface PorResolver {
  op: OpLeer;
  razon: RazonPorResolver;
  texto: string;
  name: string | null;
  /** `a_mano`: en qué unidad se escribe la cantidad. */
  unit: string | null;
}

const dec3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Un renglón de lo contado. El servidor suma por producto Y unidad del vale: el mismo producto puede venir dos veces. */
export const llaveDe = (x: { sku: string; line_unit: string | null }): string => `${x.sku}|${x.line_unit ?? ''}`;

/** La misma lectura con otra cantidad («eran 20»), para enseñarla antes de que conteste el servidor. */
export function porCuantas(l: LecturaEnCarga | null, qty: number): LecturaEnCarga | null {
  return l && l.qty > 0 ? { ...l, qty, line_qty: dec3((l.line_qty / l.qty) * qty) } : null;
}

/** El conteo con una lectura más. Su producto pasa arriba: lo último que se leyó es lo que se está mirando. */
export function sumar(productos: readonly ProductoEnCarga[], l: LecturaEnCarga, ahora: string): ProductoEnCarga[] {
  const ya = productos.find((p) => llaveDe(p) === llaveDe(l));
  const by_unit = (ya?.by_unit ?? []).map((u) => ({ ...u }));
  const misma = by_unit.find((u) => u.unit === l.unit);
  if (misma) misma.qty = dec3(misma.qty + l.qty);
  else by_unit.push({ unit: l.unit, qty: l.qty });
  const p: ProductoEnCarga = {
    sku: l.sku,
    name: ya?.name ?? l.name,
    by_unit,
    line_qty: dec3((ya?.line_qty ?? 0) + l.line_qty),
    line_unit: ya?.line_unit ?? l.line_unit,
    last_at: ahora,
  };
  return [p, ...productos.filter((x) => x !== ya)];
}

/** El conteo sin una lectura que se deshizo. El producto que se queda en cero sale de la lista. */
export function restar(productos: readonly ProductoEnCarga[], l: LecturaEnCarga): ProductoEnCarga[] {
  return productos
    .map((p) => {
      if (llaveDe(p) !== llaveDe(l)) return p;
      const by_unit = p.by_unit
        .map((u) => (u.unit === l.unit ? { ...u, qty: dec3(u.qty - l.qty) } : u))
        .filter((u) => u.qty > 0);
      return { ...p, by_unit, line_qty: dec3(p.line_qty - l.line_qty) };
    })
    .filter((p) => p.line_qty > 0);
}

const MILES = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 3 });

/** «3 cajas», «1 paquete», «12.5 kg», «1,080 piezas». Sin unidad, el puro número: no se inventa una. */
export function cantidad(n: number, unidad: string | null): string {
  return cantidadTexto(n, unidad ?? '').trim().replace(/^[\d.]+/, MILES.format(n));
}

/** «= 22 paquetes»: cuánto suma en la unidad en que se cuenta. `null` si es lo mismo que se leyó. */
export function equivale(x: { qty: number; unit: string | null; line_qty: number; line_unit: string | null }): string | null {
  return x.unit === x.line_unit && x.qty === x.line_qty ? null : cantidad(x.line_qty, x.line_unit);
}

/** «3 cajas y 4 paquetes»: un producto, como se fue leyendo. */
export function contado(p: ProductoEnCarga): string {
  return p.by_unit.map((u) => cantidad(u.qty, u.unit)).join(' y ');
}

/** «68 paquetes», el total del producto. `null` si sólo se leyó en esa unidad y ya se dijo. */
export function totalDe(p: ProductoEnCarga): string | null {
  return p.by_unit.length === 1 ? equivale({ ...p.by_unit[0], line_qty: p.line_qty, line_unit: p.line_unit }) : cantidad(p.line_qty, p.line_unit);
}

// ── Las diferencias, ya destapado lo embarcado ────────────────────────────

/** En el empaque con que se embarcó si sale entera («3 cajas»); si no, en la unidad en que se cuenta. */
const enEmpaque = (d: DiferenciaDeCarga, n: number): string => (d.pack ? cantidad(dec3(n / d.pack.factor), d.pack.unit) : cantidad(n, d.unit));

const unaOVarias = (n: number): boolean => Math.abs(n) === 1;

/** Cuánto falta o sobra: «3 cajas». El signo lo da la sección en que aparece. */
export function cuantoDifiere(d: DiferenciaDeCarga): string {
  return enEmpaque(d, dec3(Math.abs(d.counted - d.expected)));
}

/** «Contaste 2 cajas, venían 5 cajas». */
export function contadoContra(d: DiferenciaDeCarga): string {
  if (!d.expected) return 'No venía en ningún embarque';
  const conto = d.counted ? `Contaste ${enEmpaque(d, d.counted)}` : 'No contaste';
  return `${conto}, ${unaOVarias(d.pack ? d.expected / d.pack.factor : d.expected) ? 'venía' : 'venían'} ${enEmpaque(d, d.expected)}`;
}

/** «Embarque 0001870», «Embarques 0001870 y 0001871». Los folios van como en el papel del chofer; de más de cuatro, cuántos son. */
export function embarques(folios: readonly string[]): string {
  if (folios.length > 4) return `${folios.length} embarques`;
  if (folios.length < 2) return folios.length ? `Embarque ${folios[0]}` : '';
  return `Embarques ${folios.slice(0, -1).join(', ')} y ${folios[folios.length - 1]}`;
}

/** Un embarque de un producto repartido distinto: «7 piezas de más», «faltan 7 piezas». */
export function enSuEmbarque(c: CruceDeCarga, e: CruceDeCarga['shipments'][number]): string {
  const n = dec3(e.counted - e.expected);
  if (n > 0) return `${cantidad(n, c.unit)} de más`;
  return `${unaOVarias(n) ? 'falta' : 'faltan'} ${cantidad(-n, c.unit)}`;
}

/** Cuántos productos piden una decisión y cuántos cuadran. Uno repartido distinto no cuadra, aunque su total sí. */
export function resumen(r: ResultadoDeCarga): { porRevisar: number; cuadran: number } {
  const conDiferencia = new Set(r.differences.map((d) => `${d.sku}|${d.unit ?? ''}`));
  const soloCruce = r.crossed.filter((c) => !conDiferencia.has(`${c.sku}|${c.unit ?? ''}`)).length;
  return { porRevisar: r.differences.length + soloCruce, cuadran: r.matched - soloCruce };
}

/**
 * Una cantidad escrita a mano: «12.5», «12,5», «1,250». `null` si no es una cantidad o si parece un código del lector:
 * más de cuatro cifras, o un cero por delante. La coma seguida de tres cifras separa miles, como se escribe en México;
 * con una o dos, decimales.
 */
export function leerCantidad(v: string): number | null {
  let t = v.trim().replace(/\s/g, '');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(t) || /^0\d/.test(t) || t.split('.')[0].length > CIFRAS) return null;
  const n = dec3(Number(t));
  return n > 0 ? n : null;
}

const errorDe = (e: unknown): string => {
  const x = (e as { error?: { error?: unknown } } | null)?.error?.error;
  return typeof x === 'string' ? x : '';
};

export const esCargaCerrada = (e: unknown): boolean => errorDe(e) === 'carga_cerrada';
/** Alguien contó algo después de ver las diferencias: lo que se iba a cerrar ya no es lo que se vio. */
export const esConteoCambio = (e: unknown): boolean => errorDe(e) === 'conteo_cambio';

/** Por qué una lectura no sumó, en palabras de quien cuenta, y qué puede hacer. */
export function porResolver(op: OpLeer, e: unknown): PorResolver {
  const base = { op, name: null, unit: null };
  switch (errorDe(e)) {
    case 'codigo_desconocido':
      return { ...base, razon: 'desconocido', texto: 'Ese código no está registrado. Lee otra etiqueta o escribe C y la clave del producto.' };
    case 'codigo_ambiguo':
      return { ...base, razon: 'ambiguo', texto: 'Ese código es de varios productos. Lee otra etiqueta.' };
    case 'contar_a_mano': {
      const x = (e as { error: CantidadAMano }).error;
      const unit = x.unidad_del_renglon;
      return unit
        ? { op, razon: 'a_mano', name: x.name, unit, texto: 'La etiqueta no dice cuánto trae. Escribe la cantidad.' }
        : { op, razon: 'otra', name: x.name, unit, texto: 'La etiqueta no dice cuánto trae. Lee la de la caja.' };
    }
    case 'carga_cerrada':
      return { ...base, razon: 'cerrada', texto: 'La carga ya estaba cerrada.' };
    // `[PQ.199]` La etiqueta de una caja que no se cuenta: el servidor dice cuál y por qué. Reintentar no la cambia.
    case 'caja_desconocida':
    case 'caja_anulada':
    case 'caja_ya_contada':
    case 'caja_de_otra_sucursal':
    case 'caja_una_por_una': {
      const name = (e as { error?: { name?: unknown } }).error?.name;
      return { ...base, razon: 'caja', name: typeof name === 'string' ? name : null, texto: motivoHttp(e as ErrorHttpLike, 'contar la caja') };
    }
    default:
      return { ...base, razon: 'otra', texto: motivoHttp(e as ErrorHttpLike, 'guardar la lectura') };
  }
}

// ── Lo que se guarda en el equipo ─────────────────────────────────────────

/** La carga que esta persona tiene abierta, para volver a ella al recargar. */
export interface CargaEnPantalla {
  session_ids: string[];
  /** Sucursal que recibe y sucursal que embarcó (2 dígitos). */
  warehouse: string;
  origin: string;
  origin_name: string;
}

export interface GuardadoDeCarga {
  carga: CargaEnPantalla | null;
  cola: OpDeCarga[];
  porResolver: PorResolver[];
}

const VACIO: GuardadoDeCarga = { carga: null, cola: [], porResolver: [] };

/** Lo guardado, o vacío si no hay o está dañado: un texto a medias no puede dejar la pantalla sin abrir. */
export function leerGuardado(texto: string | null): GuardadoDeCarga {
  if (!texto) return VACIO;
  try {
    const g = JSON.parse(texto) as Partial<GuardadoDeCarga> | null;
    const ops = (x: unknown): x is OpDeCarga => {
      const o = x as Partial<OpLeer> | null;
      return !!o?.uuid && Array.isArray(o.ids) && o.ids.length > 0;
    };
    return {
      carga: g?.carga?.session_ids?.length ? g.carga : null,
      cola: Array.isArray(g?.cola) ? g.cola.filter(ops) : [],
      porResolver: Array.isArray(g?.porResolver) ? g.porResolver.filter((p) => ops(p?.op)) : [],
    };
  } catch {
    return VACIO;
  }
}
