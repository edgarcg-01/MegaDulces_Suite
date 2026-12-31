import { conVale, empezado, faltaDecirCuantas } from './cantidad-del-vale';
import { cajasARegistrar, cajasPorConfirmar, cajasSinMes, vaPorKilo, type ProductoEnCurso } from './recibir-oc';

/**
 * La carreta de «Recibir camión» (Padre Hidalgo, 2026-12-18: «la mercancía a veces viene revuelta» y «que no se pierda
 * la información»).
 *
 * Lo escaneado y todavía sin guardar, de VARIOS productos a la vez: escanear otro producto ya no guarda el anterior, y
 * el que vuelve a aparecer suma al mismo, como en un inventario. Cada producto conserva su llave de envío, así que
 * guardarlo otra vez después de una falla (o de recargar la página) no duplica nada en el servidor.
 *
 * Se guarda en el equipo (localStorage) en cada cambio, por persona, sucursal y orden: recargar la página, salir de la
 * orden o que el equipo de mano la cierre no pierde lo escaneado. Al volver a la orden, la carreta sigue ahí.
 */

const PREFIJO = 'md.recibir-camion.v1';
/** Más de esto en un equipo es basura de días: se tira lo viejo. */
const VIGENCIA_MS = 7 * 24 * 3600_000;

export interface Carreta {
  productos: ProductoEnCurso[];
  /** La llave del producto que se ve al frente. */
  activo: string | null;
}

export const CARRETA_VACIA: Carreta = { productos: [], activo: null };

export function llaveDeCarreta(usuario: string, sucursal: string, folio: string): string {
  return `${PREFIJO}.${usuario}.${sucursal}.${folio}`.toLowerCase();
}

export function llaveDeOrdenAbierta(usuario: string): string {
  return `${PREFIJO}.${usuario}.abierta`.toLowerCase();
}

/** Lo que hay de una orden sólo en este equipo. `listos`: los que la persona ya mandó guardar y no salieron por falta de señal; se envían solos. */
export interface SinGuardarEnElEquipo { productos: number; listos: number; at: number }

/** Las órdenes de esta persona y sucursal con algo escaneado sin guardar en este equipo. */
export function sinGuardarEnElEquipo(equipo: Pick<Storage, 'length' | 'key' | 'getItem'>, usuario: string, sucursal: string): Map<string, SinGuardarEnElEquipo> {
  const inicio = llaveDeCarreta(usuario, sucursal, '');
  const r = new Map<string, SinGuardarEnElEquipo>();
  for (let i = 0; i < equipo.length; i++) {
    const k = equipo.key(i);
    if (!k?.startsWith(inicio)) continue;
    const texto = equipo.getItem(k);
    const con = deTexto(texto).productos.filter(tieneAlgo);
    if (!con.length) continue;
    r.set(k.slice(inicio.length), { productos: con.length, listos: porEnviar({ productos: con, activo: null }).length, at: (JSON.parse(texto!) as { at: number }).at });
  }
  return r;
}
export const foliosSinGuardar = (equipo: Pick<Storage, 'length' | 'key' | 'getItem'>, usuario: string, sucursal: string): Set<string> => new Set(sinGuardarEnElEquipo(equipo, usuario, sucursal).keys());

/** Los que se envían solos al volver la señal, de cualquier orden: nadie los está tocando. */
export const porEnviar = (c: Carreta): ProductoEnCurso[] => c.productos.filter((p) => (p.apartado || p.sinRespuesta) && tieneAlgo(p));

/**
 * El producto ya está en la carreta: se suma ahí. Por clave, que es lo que el servidor reconoce. Uno apartado para enviarse ya no se
 * toca: otra caja suya es otro envío.
 */
export function enLaCarreta(c: Carreta, sku: string): ProductoEnCurso | null {
  const k = String(sku ?? '').trim().toUpperCase();
  return c.productos.find((p) => !p.apartado && p.sku.trim().toUpperCase() === k) ?? null;
}

/**
 * El que se leyó con ESTE código: el disparo siguiente suma una caja sin preguntar al servidor. Un código que es de varios
 * productos no cuenta: la siguiente caja puede ser del otro, y se vuelve a preguntar.
 */
export function delCodigo(c: Carreta, codigo: string): ProductoEnCurso | null {
  const k = String(codigo ?? '').trim().toUpperCase();
  if (!k) return null;
  return c.productos.find((p) => !p.apartado && !p.codigo_ambiguo && (p.codigo ?? '').trim().toUpperCase() === k) ?? null;
}

/**
 * Lo que sigue en la carreta con `activo` al frente. Un producto que sólo se abrió y no se tocó no se queda detrás: no se
 * vería en ninguna lista, y volvería al frente solo al guardar otro.
 */
function con(productos: ProductoEnCurso[], activo: string | null): Carreta {
  return { productos: productos.filter((p) => p.llave === activo || tieneAlgo(p)), activo };
}

/** Pone el producto (nuevo o cambiado) y lo deja al frente. */
export function poner(c: Carreta, p: ProductoEnCurso): Carreta {
  const i = c.productos.findIndex((x) => x.llave === p.llave);
  return con(i < 0 ? [...c.productos, p] : c.productos.map((x, j) => (j === i ? p : x)), p.llave);
}

/** Quita un producto (guardado o descartado). Al frente queda el último que se tocó de los que siguen. */
export function quitar(c: Carreta, llave: string): Carreta {
  const productos = c.productos.filter((p) => p.llave !== llave);
  if (c.activo !== llave) return { productos, activo: c.activo };
  return con(productos, productos.filter((p) => tieneAlgo(p) && !p.apartado).at(-1)?.llave ?? null);
}

export function alFrente(c: Carreta, llave: string): Carreta {
  return c.productos.some((p) => p.llave === llave) ? con(c.productos, llave) : c;
}

/** Se guardó sin señal: se queda en el equipo tal cual, para enviarse solo, y al frente ya no queda ninguno. */
export function apartar(c: Carreta, llave: string): Carreta {
  return con(c.productos.map((p) => (p.llave === llave ? { ...p, apartado: true, sinRespuesta: true } : p)), null);
}

/** Ninguno al frente: se ve la lista de la orden. Lo empezado sigue en la carreta. */
export function sinFrente(c: Carreta): Carreta {
  return con(c.productos, null);
}

/** Un producto sin nada escaneado no se cuenta en la carreta (se acaba de abrir o se le quitó todo). */
export function tieneAlgo(p: ProductoEnCurso): boolean {
  if (conVale(p)) return empezado(p);
  return p.cajas.length > 0 || !!p.kilos || !!p.sueltas || p.totalTecleado != null;
}

/** Lo que dice el renglón de la carreta: cuántas cajas (o kilos, o piezas) y si le falta la caducidad. */
export function resumenEnCarreta(p: ProductoEnCurso): { cantidad: string; falta: string | null } {
  if (vaPorKilo(p)) return { cantidad: p.kilos ? `${p.kilos} kg` : 'Sin kilos', falta: p.kilos ? null : 'Faltan los kilos' };
  const n = cajasARegistrar(p);
  const partes = [n ? `${n} ${n === 1 ? 'caja' : 'cajas'}` : '', p.sueltas ? `${p.sueltas} ${p.sueltas === 1 ? 'pieza' : 'piezas'}` : ''].filter(Boolean);
  const sinMes = cajasSinMes(p) > 0 || (p.totalTecleado != null && p.mesPropuesto === undefined);
  return { cantidad: partes.join(' y ') || 'Nada todavía', falta: faltaDecirCuantas(p) ? 'Falta decir cuántas llegaron' : sinMes ? 'Falta la caducidad' : cajasPorConfirmar(p) ? 'Falta confirmar la fecha' : null };
}

/** Para el equipo: sin lo que no se puede guardar en JSON y con la hora, para tirar lo viejo. */
export function aTexto(c: Carreta, ahora = Date.now()): string {
  return JSON.stringify({ v: 1, at: ahora, activo: c.activo, productos: c.productos });
}

/** Lo guardado en el equipo, revisado: lo que no tiene forma de producto se tira; lo de hace más de 7 días, también. */
export function deTexto(texto: string | null, ahora = Date.now()): Carreta {
  if (!texto) return CARRETA_VACIA;
  try {
    const x = JSON.parse(texto) as { v?: number; at?: number; activo?: unknown; productos?: unknown };
    if (x?.v !== 1 || !Array.isArray(x.productos) || typeof x.at !== 'number' || ahora - x.at > VIGENCIA_MS) return CARRETA_VACIA;
    const productos = (x.productos as ProductoEnCurso[]).filter(
      (p) => p && typeof p.sku === 'string' && typeof p.llave === 'string' && Array.isArray(p.cajas),
    ).map((p) => ({
      ...p,
      kilos: typeof p.kilos === 'string' ? p.kilos : '',
      sueltas: typeof p.sueltas === 'number' ? p.sueltas : null,
      totalTecleado: typeof p.totalTecleado === 'number' ? p.totalTecleado : null,
      cajas: p.cajas.map((c) => ({ mes: typeof c?.mes === 'string' || c?.mes === null ? c.mes : undefined })),
      porConfirmar: Array.isArray(p.porConfirmar) ? p.porConfirmar.filter((f) => f === null || typeof f === 'string') : undefined,
      mesPropuesto: typeof p.mesPropuesto === 'string' || p.mesPropuesto === null ? p.mesPropuesto : undefined,
      codigo_ambiguo: p.codigo_ambiguo === true || undefined,
      revisar: p.revisar === true || undefined,
      // Lo del vale se guarda completo o no se guarda: a medias, la cantidad diría que falta algo que no se sabe.
      vale: typeof p.vale?.folio === 'string' && typeof p.vale.falta?.base === 'number' && typeof p.vale.trae?.base === 'number' ? p.vale : undefined,
    }));
    const activo = typeof x.activo === 'string' && productos.some((p) => p.llave === x.activo) ? x.activo : (productos.filter((p) => !p.apartado).at(-1)?.llave ?? null);
    return { productos, activo };
  } catch {
    return CARRETA_VACIA;
  }
}
