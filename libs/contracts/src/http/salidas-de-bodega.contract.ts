/**
 * `[SDB.1]` **Salidas de bodega** — el almacenista registra lo que saca de la bodega para surtir el piso
 * (fase SDB; decisiones de Edgar del 2026-12-20).
 *
 * Lo que comparten la pantalla y el servidor: la forma de los endpoints de `commercial/bodega-exits` y la validación
 * de lo que se manda. El servidor valida otra vez todo y recalcula el factor y las piezas con la ficha de Kepler:
 * lo que manda la pantalla sobre unidades es sólo lo que la persona escogió.
 *
 * Sólo control: no mueve existencia, no toca el inventario ni los lotes de caducidad, y no escribe en Kepler.
 */
import type { SucursalParaRecibir } from './recepcion-por-oc.contract';
import { esNumeroDeCaja } from './codigo-de-barras.contract';

/** Cuántas salidas trae la lista de un día; más que eso se avisa (`has_more`). */
export const MAX_SALIDAS_POR_DIA = 300;
/** Cuántos productos devuelve una búsqueda por nombre; más que eso, afinar. */
export const MAX_PRODUCTOS_SALIDA = 20;
export const MAX_MOTIVO_CANCELACION = 300;

/** Una unidad en que se puede sacar el producto, con cuántas piezas (unidad base) trae. */
export interface UnidadDeSalida {
  /** El rótulo de Kepler (`PZA`, `PAQ`, `CJA`). */
  unidad: string;
  /** Piezas de la unidad base que trae. 1 en la base; null si la ficha de Kepler no lo confirma. */
  factor: number | null;
  /** Es la unidad base. */
  base: boolean;
}

/** Un producto encontrado, con sus unidades. */
export interface ProductoParaSalida {
  sku: string;
  nombre: string | null;
  unidad_base: string;
  /** De la más grande a la base. Siempre trae al menos la base. */
  unidades: UnidadDeSalida[];
}

/** `GET commercial/bodega-exits/products?sucursal=&q=` — un código escaneado, un SKU o parte del nombre. */
export interface BuscarProductoParaSalidaResponse {
  productos: ProductoParaSalida[];
  por: 'codigo' | 'sku' | 'nombre' | null;
  has_more: boolean;
}

/** `GET commercial/bodega-exits/branches` — las sucursales donde quien pide puede registrar o consultar. */
export interface SucursalesDeSalidaResponse {
  sucursales: SucursalParaRecibir[];
  /** Puede registrar (tiene la llave y el alcance de escritura). Sin esto, la pantalla sólo muestra la lista. */
  puede_registrar: boolean;
}

/** `POST commercial/bodega-exits` */
export interface RegistrarSalidaDeBodegaRequest {
  /** Uuid que la pantalla genera una vez por registro: repetir el envío no duplica. */
  request_key: string;
  sucursal: string;
  sku: string;
  codigo_escaneado?: string | null;
  /** El rótulo de Kepler de la unidad escogida. */
  unidad: string;
  cantidad: number;
  /** `AAAA-MM-DD`. null sólo con `sin_caducidad: true`. */
  caducidad: string | null;
  sin_caducidad: boolean;
}

/**
 * `POST commercial/bodega-exits/box` — `[SDB.4]` la salida de UNA caja, por el número de su etiqueta. Lo demás (producto,
 * unidad, piezas, caducidad) lo pone el servidor desde la caja: la persona no captura nada.
 */
export interface RegistrarSalidaDeCajaRequest {
  /** Uuid que la pantalla genera una vez por lectura: repetir el envío no duplica. */
  request_key: string;
  sucursal: string;
  /** El número de la etiqueta de la caja (`4000000001…`). */
  numero_caja: string;
  /**
   * `[SDB.5]` Sacarla aunque haya en bodega una caja MÁS VIEJA del mismo producto (D6: se avisa y se deja seguir). Sin
   * esto, el servidor contesta 409 con `codigo: 'HAY_UNA_MAS_VIEJA'` y no registra nada.
   */
  skip_older?: boolean;
}

export type EstadoSalidaDeBodega = 'registrada' | 'cancelada';

export interface SalidaDeBodega {
  id: string;
  sucursal: string;
  sku: string;
  nombre: string | null;
  unidad: string;
  unidad_base: string;
  factor: number | null;
  cantidad: number;
  /** cantidad × factor; null si la ficha no confirma el factor (se declara, no se inventa). */
  piezas: number | null;
  caducidad: string | null;
  sin_caducidad: boolean;
  /** `[SDB.4]` El número de la caja que salió; null si salió por producto. */
  numero_caja: string | null;
  /**
   * `[SDB.5]` La caja más vieja del mismo producto que seguía en bodega cuando salió ésta; null si no había. El servidor la
   * manda siempre; opcional sólo para que lo armado antes de SDB.5 siga siendo una salida válida.
   */
  numero_caja_mas_vieja?: string | null;
  dia: string;
  estado: EstadoSalidaDeBodega;
  registrada_por: string;
  registrada_at: string;
  cancelada_por: string | null;
  cancelada_at: string | null;
  motivo_cancelacion: string | null;
}

export interface RegistrarSalidaDeBodegaResponse {
  salida: SalidaDeBodega;
  /** El mismo envío ya había llegado: no se registró otra vez. */
  repetido: boolean;
  /** `[SDB.5]` Sólo en la salida por caja: las cajas del mismo producto que siguen en bodega, por caducidad. */
  quedan?: CajasPorCaducidad[];
}

/** `[SDB.5]` Cajas de un producto que siguen en la bodega con la misma caducidad. */
export interface CajasPorCaducidad {
  /** `AAAA-MM-DD`; null las que se recibieron sin caducidad. */
  caducidad: string | null;
  cajas: number;
}

/**
 * `GET commercial/bodega-exits/boxes?sucursal=&sku=` — `[SDB.5]` las cajas CON ETIQUETA de un producto que siguen en la
 * bodega: recibidas o traspasadas a la sucursal, vigentes y sin salida viva. La más vieja primero; las «sin fecha» al
 * final. Lo que está en bodega sin etiqueta no aparece (no tiene número): se declara en pantalla, no se cuenta.
 */
export interface CajasEnBodegaResponse {
  sucursal: string;
  sku: string;
  grupos: CajasPorCaducidad[];
  total: number;
}

/** `[SDB.5]` El código del 409 cuando sale una caja habiendo una más vieja del mismo producto. */
export const HAY_UNA_MAS_VIEJA = 'HAY_UNA_MAS_VIEJA' as const;

/** `[SDB.5]` El cuerpo de ese 409: la caja más vieja que sigue en bodega y cuántas más viejas hay. */
export interface HayUnaMasViejaError {
  codigo: typeof HAY_UNA_MAS_VIEJA;
  mensaje: string;
  /** La que conviene sacar: la de caducidad más próxima (y, a igual fecha, el número menor). */
  mas_vieja: { numero: string; caducidad: string };
  /** Cuántas cajas del producto en bodega caducan antes que la escaneada. */
  mas_viejas: number;
  /** La caducidad de la caja escaneada. */
  caducidad_escaneada: string;
}

/** `AAAA-MM-DD` → `DD/MM/AAAA`. Lo que no es fecha se devuelve tal cual. */
export function fechaDeCaja(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** «3 cajas caducan el 28/02/2027 · 1 caja sin fecha». Vacío si no hay ninguna. Puro. */
export function cajasEnPalabras(grupos: readonly CajasPorCaducidad[]): string {
  return grupos
    .filter((g) => g.cajas > 0)
    .map((g) => {
      const c = `${g.cajas} ${g.cajas === 1 ? 'caja' : 'cajas'}`;
      return g.caducidad ? `${c} ${g.cajas === 1 ? 'caduca' : 'caducan'} el ${fechaDeCaja(g.caducidad)}` : `${c} sin fecha`;
    })
    .join(' · ');
}

/** `POST commercial/bodega-exits/:id/cancel` */
export interface CancelarSalidaDeBodegaRequest {
  motivo: string;
}

/** `GET commercial/bodega-exits?sucursal=&dia=` — lo que salió ese día, lo más reciente primero. */
export interface SalidasDelDiaResponse {
  sucursal: string;
  dia: string;
  salidas: SalidaDeBodega[];
  /** Cuántas registradas (sin las canceladas) y cuántas sin fecha de caducidad. */
  registradas: number;
  sin_caducidad: number;
  tope: number;
  has_more: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `AAAA-MM-DD` que existe en el calendario. */
export function esFechaValida(v: string | null | undefined): boolean {
  const m = FECHA.exec(String(v ?? ''));
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mes < 1 || mes > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(a, mes, 0)).getUTCDate();
}

/** Lo que está mal en un registro, en palabras para la persona; null si está bien. */
export function validarSalidaDeBodega(b: Partial<RegistrarSalidaDeBodegaRequest> | null | undefined): string | null {
  if (!b) return 'Falta lo que salió.';
  if (!UUID.test(String(b.request_key ?? ''))) return 'Falta la llave del registro.';
  if (!/^[0-9]{2}$/.test(String(b.sucursal ?? '').trim())) return 'Falta la sucursal.';
  if (!String(b.sku ?? '').trim()) return 'Falta el producto.';
  if (!String(b.unidad ?? '').trim()) return 'Falta la unidad.';
  const c = Number(b.cantidad);
  if (!Number.isFinite(c) || c <= 0) return 'La cantidad tiene que ser más de cero.';
  if (c >= 1_000_000) return 'Es demasiado para una salida: revisa la cantidad.';
  if (Math.round(c * 1000) !== c * 1000) return 'La cantidad lleva hasta 3 decimales.';
  if (b.sin_caducidad) {
    if (b.caducidad != null && String(b.caducidad).trim()) return 'Escogiste «sin fecha» y además escribiste una fecha.';
  } else if (!esFechaValida(b.caducidad)) {
    return 'Escribe la caducidad o marca «Sin fecha».';
  }
  return null;
}

/** `[SDB.4]` Lo que está mal en la salida de una caja, en palabras para la persona; null si está bien. */
export function validarSalidaDeCaja(b: Partial<RegistrarSalidaDeCajaRequest> | null | undefined): string | null {
  if (!b) return 'Falta la caja.';
  if (!UUID.test(String(b.request_key ?? ''))) return 'Falta la llave del registro.';
  if (!/^[0-9]{2}$/.test(String(b.sucursal ?? '').trim())) return 'Falta la sucursal.';
  if (!esNumeroDeCaja(b.numero_caja)) return 'Eso no es el número de una etiqueta de caja.';
  return null;
}

/** Piezas de la unidad base: cantidad × factor, a 3 decimales. null si no hay factor. */
export function piezasDeSalida(cantidad: number, factor: number | null): number | null {
  if (factor == null || !Number.isFinite(factor) || factor <= 0) return null;
  return Math.round(cantidad * factor * 1000) / 1000;
}
