import type { LecturaEnLaOc, LecturasDeLaOcResponse, LoRecibidoEnLaOcResponse, OcParaRecibir, OcParaRecibirDetalle, OcsParaRecibirResponse } from '@megadulces/contracts';

/**
 * `[PQ.112.23]` Lo último que se vio de «Recibir compra», guardado en el equipo para seguir sin señal (DR46): la lista de órdenes y las
 * últimas que se abrieron, con lo que se puede leer en ellas. Es una copia para leer, con su hora; lo escaneado vive en la carreta.
 */

const PREFIJO = 'md.recibir-compra.copia.v1';
/** De más de un día no se enseña: diría en qué van las órdenes de ayer. */
const VIGENCIA_MS = 24 * 3600_000;
export const ORDENES_EN_EL_EQUIPO = 5;

type Equipo = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
export interface Copia<T> { at: number; dato: T }
export interface OrdenEnElEquipo { detalle: OcParaRecibirDetalle; recibido: LoRecibidoEnLaOcResponse; lecturas: LecturasDeLaOcResponse['lecturas'] }

const llave = (usuario: string, sucursal: string, que: string): string => `${PREFIJO}.${usuario}.${sucursal}.${que}`.toLowerCase();

function guardar(equipo: Equipo, k: string, dato: unknown, ahora: number): void {
  // Sin espacio o sin permiso de guardar: sólo no hay copia.
  try { equipo.setItem(k, JSON.stringify({ at: ahora, dato })); } catch { /* nada que hacer */ }
}

function leer<T>(equipo: Equipo, k: string, ahora: number): Copia<T> | null {
  try {
    const x = JSON.parse(equipo.getItem(k) ?? 'null') as Partial<Copia<T>> | null;
    return x && typeof x.at === 'number' && x.dato && ahora - x.at <= VIGENCIA_MS ? { at: x.at, dato: x.dato } : null;
  } catch {
    return null;
  }
}

export const guardarLista = (equipo: Equipo, usuario: string, sucursal: string, r: OcsParaRecibirResponse, ahora = Date.now()): void =>
  guardar(equipo, llave(usuario, sucursal, 'lista'), r, ahora);
export const leerLista = (equipo: Equipo, usuario: string, sucursal: string, ahora = Date.now()): Copia<OcsParaRecibirResponse> | null =>
  leer(equipo, llave(usuario, sucursal, 'lista'), ahora);

/** Guarda la orden y suelta las que ya no caben, de la más vieja a la más nueva. */
export function guardarOrden(equipo: Equipo, usuario: string, sucursal: string, folio: string, o: OrdenEnElEquipo, ahora = Date.now()): void {
  const inicio = llave(usuario, sucursal, 'oc.');
  const propia = `${inicio}${folio}`.toLowerCase();
  const otras: Array<{ k: string; at: number }> = [];
  for (let i = 0; i < equipo.length; i++) {
    const k = equipo.key(i);
    if (k?.startsWith(inicio) && k !== propia) otras.push({ k, at: leer(equipo, k, ahora)?.at ?? 0 });
  }
  otras.sort((a, b) => b.at - a.at);
  for (const x of otras.slice(ORDENES_EN_EL_EQUIPO - 1)) equipo.removeItem(x.k);
  guardar(equipo, propia, o, ahora);
}
export const leerOrden = (equipo: Equipo, usuario: string, sucursal: string, folio: string, ahora = Date.now()): Copia<OrdenEnElEquipo> | null =>
  leer(equipo, llave(usuario, sucursal, `oc.${folio}`), ahora);

type Producto = Extract<LecturaEnLaOc, { tipo: 'producto' }>;
const igual = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase();

/** De qué producto es el código, sin preguntar. ⛔ Si es de varios, o de ninguno, no se escoge: lo contesta el servidor al volver la señal. */
export function leerSinSenal(lecturas: LecturasDeLaOcResponse['lecturas'], codigo: string): Producto | null {
  const son = lecturas.filter((l) => l.codigos.some((c) => igual(c, codigo)));
  return son.length === 1 ? son[0].producto : null;
}
export const productoSinSenal = (lecturas: LecturasDeLaOcResponse['lecturas'], sku: string): Producto | null => lecturas.find((l) => igual(l.producto.sku, sku))?.producto ?? null;

/**
 * Lo leído de la copia, con lo que falta de su vale según lo último que se vio de la orden, menos `aqui`: lo guardado en este equipo
 * que todavía no se envía, en unidad base. Sin esto, el mismo producto se volvería a llenar con lo que ya se recibió.
 */
export function conLoQueFalta(r: Producto, d: OcParaRecibirDetalle, aqui: number): Producto {
  const v = d.vale ? [...d.productos, ...d.fuera_de_oc].find((p) => igual(p.sku, r.sku))?.vale : null;
  if (!d.vale || !v) return { ...r, vale: null };
  if (!aqui) return { ...r, vale: { ...v, folio: d.vale.folio } };
  const base = Math.max(0, Math.round((v.falta.base - aqui) * 1000) / 1000);
  const uxc = r.caja?.uxc ?? 0;
  const falta = v.falta.kilos != null ? { cajas: 0, sueltas: 0, kilos: base, base } : { cajas: uxc ? Math.floor(base / uxc) : 0, sueltas: uxc ? base % uxc : base, kilos: null, base };
  return { ...r, vale: { ...v, falta, folio: d.vale.folio } };
}

const sinAcentos = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
/** Sin señal se busca en lo que hay en el equipo: por folio o por proveedor. */
export function buscarSinSenal(ocs: readonly OcParaRecibir[], q: string): OcParaRecibir[] {
  const t = sinAcentos(q.trim());
  return t ? ocs.filter((o) => o.folio.includes(t) || sinAcentos(o.proveedor_nombre ?? '').includes(t)) : [];
}
