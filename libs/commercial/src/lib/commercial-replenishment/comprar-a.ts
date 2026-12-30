/**
 * `[PQ.203]` **¿A quién se le compra?** La línea del producto no siempre es quien lo entrega.
 *
 * Ficha: `FASE_PQ_PEDIDO_VERDAD_Y_CIERRE.md` §23, D57–D66 firmadas por Edgar el 2026-12-23. Medido ese día:
 * 0 de 10 órdenes a `CD012` se recibieron a nombre de `CD012`.
 *
 * Módulo PURO (sin Nest ni base): recibe las entradas ya leídas y contesta dos cosas por producto.
 *  1. **A quién proponer** (`proponerProveedor`, D59 y D66).
 *  2. **Con qué costo** (`costoDelProveedor`, D61), en unidad base y sin impuestos. A caja se pasa una sola vez,
 *     con `costoPorCaja` y el factor del almacén: ⛔ nunca por el rótulo `CJA` de la entrada, que también trae el
 *     costo por unidad base.
 */
import { proveedorEsPedible } from './proveedor-no-pedible';

/** Un producto en una entrada `X-A-20`, con sus renglones ya sumados. */
export interface EntradaDeProducto {
  product_id: string;
  sucursal: string;
  folio: string;
  /** Fecha de la entrada, `YYYY-MM-DD`. */
  fecha: string;
  supplier_code: string;
  /** El nombre que la entrada guardó. */
  supplier_name: string | null;
  /** El nombre que esa clave tiene HOY en Kepler, en la misma sucursal. `null` = ya no está. */
  nombre_hoy: string | null;
  /** En unidad base. */
  cantidad: number;
  /** Por unidad base, sin impuestos. `null` o 0 = la entrada no trae costo. */
  costo_base: number | null;
}

/** D59: la línea conserva su lugar si entregó el producto en este plazo. */
export const DIAS_LINEA_VIGENTE = 180;
/** Con qué tan lejos puede estar la entrada contra la que se compara un costo (R0). */
export const DIAS_TESTIGO = 45;
/** El IVA que se busca dentro del costo, con la holgura del redondeo de Kepler. */
const RAZON_IVA = 1.16;
const HOLGURA_IVA = 0.002;
/** Dos costos «iguales» entre entradas. */
const HOLGURA_IGUAL = 0.01;
/** Otras entradas al mismo costo que prueban un aumento de precio y no un IVA adentro (escenario 20). */
const REPETICIONES_DE_AUMENTO = 2;
/**
 * Desde cuántas veces de diferencia un costo ya no es un precio distinto sino otra unidad (la caja capturada como
 * pieza). Medido 2026-12-24 en las dos líneas: los precios se mueven menos de 1.6 veces; las unidades, de 5 a 24.
 */
const VECES_OTRA_UNIDAD = 3;

const dia = (f: string): number => Math.round(Date.parse(`${f}T00:00:00Z`) / 86_400_000);
const mismoDocumento = (a: EntradaDeProducto, b: EntradaDeProducto): boolean =>
  a.sucursal === b.sucursal && a.folio === b.folio;
const conCosto = (e: EntradaDeProducto): e is EntradaDeProducto & { costo_base: number } =>
  e.costo_base != null && Number.isFinite(e.costo_base) && e.costo_base > 0;
const cerca = (a: number, b: number, holgura: number): boolean => Math.abs(a / b - 1) <= holgura;

/** De la más reciente a la más vieja. El desempate es fijo para que la propuesta no baile entre lecturas. */
export function masRecientePrimero(a: EntradaDeProducto, b: EntradaDeProducto): number {
  return b.fecha.localeCompare(a.fecha) || b.cantidad - a.cantidad
    || a.sucursal.localeCompare(b.sucursal) || b.folio.localeCompare(a.folio);
}

const normaliza = (s: string | null): string =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * D66: ¿la clave sigue siendo de quien entregó? Las claves de Kepler se reciclan (`CD045` tiene dos nombres en
 * 2026). Sin uno de los dos nombres no se puede afirmar, y entonces NO: el comprador elige.
 */
export function mismoDueno(e: Pick<EntradaDeProducto, 'supplier_name' | 'nombre_hoy'>): boolean {
  return mismoNombre(e.supplier_name, e.nombre_hoy) && proveedorEsPedible(e.nombre_hoy);
}

/** Dos nombres de Kepler dicen lo mismo, sin contar acentos, puntos ni espacios. Uno vacío no se puede afirmar. */
export function mismoNombre(a: string | null, b: string | null): boolean {
  const x = normaliza(a);
  return x !== '' && x === normaliza(b);
}

export type MotivoSinPropuesta = 'sin_entradas' | 'clave_cambio_de_dueno';
export type Propuesta =
  | { supplier_code: string; porque: 'linea' | 'ultimo_que_entrego'; entrada: EntradaDeProducto }
  | { supplier_code: null; porque: MotivoSinPropuesta; entrada: EntradaDeProducto | null };

/**
 * D59: la línea, si entregó ESTE producto en 180 días; si no, el último que lo entregó. Sin entradas no propone.
 * Si la clave cambió de dueño tampoco, y devuelve la entrada para mostrarla: no se salta al siguiente en
 * silencio (D66).
 *
 * @param entradas las de este producto, de cualquier proveedor
 * @param hoy fecha de México, `YYYY-MM-DD`
 */
export function proponerProveedor(lineaCode: string, entradas: readonly EntradaDeProducto[], hoy: string): Propuesta {
  const orden = [...entradas].sort(masRecientePrimero);
  if (!orden.length) return { supplier_code: null, porque: 'sin_entradas', entrada: null };
  const deLinea = orden.find((e) => e.supplier_code === lineaCode && dia(hoy) - dia(e.fecha) <= DIAS_LINEA_VIGENTE);
  const e = deLinea ?? orden[0];
  if (!mismoDueno(e)) return { supplier_code: null, porque: 'clave_cambio_de_dueno', entrada: e };
  return { supplier_code: e.supplier_code, porque: deLinea ? 'linea' : 'ultimo_que_entrego', entrada: e };
}

/** Lo que otras entradas del mismo proveedor y producto dicen de un costo. */
type Testimonio = 'sin_testigo' | 'confirmado' | 'distinto' | 'parece_iva';

function testimonio(e: EntradaDeProducto & { costo_base: number }, todas: readonly EntradaDeProducto[]): Testimonio {
  const otras = todas.filter(conCosto).filter((o) => o.product_id === e.product_id && o.supplier_code === e.supplier_code
    && !mismoDocumento(o, e) && Math.abs(dia(o.fecha) - dia(e.fecha)) <= DIAS_TESTIGO);
  if (!otras.length) return 'sin_testigo';
  const iguales = otras.filter((o) => cerca(e.costo_base, o.costo_base, HOLGURA_IGUAL)).length;
  const arriba = otras.some((o) => Math.abs(e.costo_base / o.costo_base - RAZON_IVA) <= HOLGURA_IVA);
  if (arriba) return iguales >= REPETICIONES_DE_AUMENTO ? 'confirmado' : 'parece_iva';
  return iguales ? 'confirmado' : 'distinto';
}

/**
 * ¿El DOCUMENTO parece traer los impuestos adentro? Sí, si la mayoría de sus renglones que se pueden comparar
 * están 16 % arriba. ⛔ No se juzga por renglón (un aumento de precio también es 16 %) ni contra la factura: la
 * entrada `01/0001015` cuadra al centavo con la suya y aun así viene 16 % arriba.
 */
export function documentoPareceConIva(e: EntradaDeProducto, todas: readonly EntradaDeProducto[]): boolean {
  let comparables = 0, conIva = 0;
  for (const x of todas) {
    if (!mismoDocumento(x, e) || !conCosto(x)) continue;
    const t = testimonio(x, todas);
    if (t === 'sin_testigo') continue;
    comparables++;
    if (t === 'parece_iva') conIva++;
  }
  return conIva > 0 && conIva * 2 > comparables;
}

/**
 * ¿El costo está en otra unidad? Sí, si TODAS las demás entradas del producto en el año, de cualquier proveedor,
 * quedan a 3 veces o más. Basta una parecida para darlo por bueno. Sin otras entradas no se puede saber.
 */
export function pareceOtraUnidad(e: EntradaDeProducto & { costo_base: number }, todas: readonly EntradaDeProducto[]): boolean {
  const otras = todas.filter(conCosto).filter((o) => o.product_id === e.product_id && !mismoDocumento(o, e));
  return otras.length > 0 && otras.every((o) =>
    Math.max(e.costo_base / o.costo_base, o.costo_base / e.costo_base) >= VECES_OTRA_UNIDAD);
}

export type MotivoPorRevisar = 'sin_entradas' | 'sin_costo' | 'parece_con_impuestos' | 'parece_otra_unidad' | 'clave_cambio_de_dueno';
export type CostoDelProveedor =
  /** `comprobado: false` = ninguna otra entrada cercana lo confirma. Se usa, y se dice. */
  | { estado: 'ok'; costo_base: number; comprobado: boolean; entrada: EntradaDeProducto }
  | { estado: 'por_revisar'; motivo: MotivoPorRevisar; entrada: EntradaDeProducto | null };

/**
 * D61: el costo de la última entrada del proveedor elegido. Salta las que traen costo cero (escenario 19) y
 * **nunca toma el de otro proveedor** (15). Si el último parece traer impuestos se detiene ahí: usar uno anterior
 * escondería el problema.
 *
 * @param todas las entradas de TODOS los productos leídos: el documento se juzga completo
 */
export function costoDelProveedor(
  productId: string, supplierCode: string, todas: readonly EntradaDeProducto[],
): CostoDelProveedor {
  const suyas = todas.filter((e) => e.product_id === productId && e.supplier_code === supplierCode).sort(masRecientePrimero);
  if (!suyas.length) return { estado: 'por_revisar', motivo: 'sin_entradas', entrada: null };
  if (!mismoDueno(suyas[0])) return { estado: 'por_revisar', motivo: 'clave_cambio_de_dueno', entrada: suyas[0] };
  const e = suyas.find(conCosto);
  if (!e) return { estado: 'por_revisar', motivo: 'sin_costo', entrada: suyas[0] };
  if (!mismoDueno(e)) return { estado: 'por_revisar', motivo: 'clave_cambio_de_dueno', entrada: e };
  const t = testimonio(e, todas);
  if (t === 'parece_iva' || (t !== 'confirmado' && documentoPareceConIva(e, todas)))
    return { estado: 'por_revisar', motivo: 'parece_con_impuestos', entrada: e };
  if (pareceOtraUnidad(e, todas)) return { estado: 'por_revisar', motivo: 'parece_otra_unidad', entrada: e };
  return { estado: 'ok', costo_base: e.costo_base, comprobado: t === 'confirmado', entrada: e };
}

/**
 * Costo por caja, sin impuestos: el de la unidad base por las unidades de la caja en ESE almacén. Sin factor no
 * hay costo (`null`): suponer 1 pondría el costo de una pieza en una caja.
 */
export function costoPorCaja(costoBase: number, factorCaja: number | null | undefined): number | null {
  const f = Number(factorCaja);
  return Number.isFinite(f) && f > 0 && costoBase > 0 ? Number((costoBase * f).toFixed(4)) : null;
}

export type MotivoPorRevisarEnCaja = MotivoPorRevisar | 'sin_factor';
export type CostoEnCaja =
  | { estado: 'ok'; costo_caja: number; costo_base: number; comprobado: boolean; entrada: EntradaDeProducto }
  | { estado: 'por_revisar'; motivo: MotivoPorRevisarEnCaja; entrada: EntradaDeProducto | null };

/**
 * D61 en cajas. Si ninguna otra entrada comprobó el costo, se compara contra el que ya usa la mesa: a 3 veces o más
 * está en otra unidad. Es lo único que ve a un producto con una sola entrada en el año.
 *
 * @param costoMesa costo por caja del plan en ese almacén; 0 o vacío = no hay con qué comparar
 */
export function costoEnCaja(c: CostoDelProveedor, factorCaja: number | null | undefined, costoMesa: number | null | undefined): CostoEnCaja {
  if (c.estado === 'por_revisar') return c;
  const caja = costoPorCaja(c.costo_base, factorCaja);
  if (caja == null) return { estado: 'por_revisar', motivo: 'sin_factor', entrada: c.entrada };
  const mesa = Number(costoMesa) || 0;
  if (!c.comprobado && mesa > 0 && Math.max(caja / mesa, mesa / caja) >= VECES_OTRA_UNIDAD)
    return { estado: 'por_revisar', motivo: 'parece_otra_unidad', entrada: c.entrada };
  return { estado: 'ok', costo_caja: caja, costo_base: c.costo_base, comprobado: c.comprobado, entrada: c.entrada };
}

/** Los proveedores que entregaron el producto, con su entrada más reciente: lo que se ofrece para elegir. */
export function postores(productId: string, todas: readonly EntradaDeProducto[]): EntradaDeProducto[] {
  const vistos = new Map<string, EntradaDeProducto>();
  for (const e of todas.filter((x) => x.product_id === productId).sort(masRecientePrimero))
    if (!vistos.has(e.supplier_code)) vistos.set(e.supplier_code, e);
  return [...vistos.values()];
}
