/**
 * `[PQ.112.13]` **Recibir contra la OC, en sombra** — E2a de la recepción por escaneo en CEDIS (anexo R §9b).
 *
 * Lo que comparten la pantalla del Andén y el servidor: las reglas de la cantidad (DR12, DR39), los kilos (M5) y la
 * forma de los endpoints de `commercial/receiving/oc`. El servidor valida otra vez todo lo que la pantalla manda.
 *
 * En sombra nada de esto mueve existencia ni escribe en Kepler: Recepción sigue capturando la orden de entrada
 * X-A-40, y la comparación (E2c) cruza lo recibido aquí contra ella.
 */
import type { AvanceDeLaOrden, CoincidenciaDeLaOrden, ContraLoPedido, CuentaPorEstado, DocumentoDeLaOrden, EntradaDeLaOrden, EstadoDeLaOrden, LeTocaA, MotivoDeLaOrden } from './control-de-ordenes.contract';
import { abreviaturaDeUnidad } from './unit-ladder.contract';
import { WAREHOUSE_DISPLAY_ORDER } from './warehouse-order.contract';
import { MAX_CAJAS_POR_ENVIO, mesCorto, type CajaPedida, type CajaRegistrada, type EtiquetaCajaRecepcion } from './receiving-boxes.contract';

/**
 * De dónde salió la cantidad de un envío. El total se puede teclear siempre (DR12, cambiada por Edgar el 2026-12-26;
 * antes, con 10 cajas o menos se escaneaba cada una). `escaneado` es una por una: con el lector, o con un toque si el
 * producto no trae código. `vale`: se aceptó la que faltaba del vale de Kepler, sin cambiarla (DR39, Edgar 2026-12-29).
 */
export type ConteoDeCajas = 'escaneado' | 'tecleado' | 'vale';

/**
 * Una cantidad como la cuenta quien recibe: cajas completas y lo que va suelto en la unidad base, o kilos si el producto
 * se pesa. `base` es la misma cantidad en la unidad base, que es en la que Kepler guarda el vale.
 */
export interface CantidadPorContar {
  cajas: number;
  sueltas: number;
  kilos: number | null;
  base: number;
}

/** Lo que el vale de Kepler trae de un producto y lo que de eso falta por recibir (`falta.base` 0 = ya está completo). */
export interface ProductoEnElVale {
  trae: CantidadPorContar;
  falta: CantidadPorContar;
}

/** «12 cajas», «12 cajas y 3 pz», «40.32 kg»; «nada» si es cero. Lo dicen igual la pantalla y los mensajes del servidor. */
export function cantidadEnPalabras(c: Pick<CantidadPorContar, 'cajas' | 'sueltas' | 'kilos'>, unidadBase: string | null | undefined): string {
  const n = (x: number): string => x.toLocaleString('es-MX', { maximumFractionDigits: 3 });
  if (c.kilos != null) return `${n(c.kilos)} kg`;
  const partes = [
    c.cajas ? `${n(c.cajas)} ${c.cajas === 1 ? 'caja' : 'cajas'}` : '',
    c.sueltas ? `${n(c.sueltas)} ${abreviaturaDeUnidad(unidadBase) || 'pz'}` : '',
  ].filter(Boolean);
  return partes.join(' y ') || 'nada';
}

/**
 * Los kilos como los teclea la persona, a número. Liberal con la forma (`12.5`, `12,5`, `1,250.5`, espacios), nunca
 * con el significado: `1,250` puede ser mil doscientos cincuenta o uno punto veinticinco, y no se adivina (Postel,
 * `DESIGN.md` §10.12). Hasta 3 decimales, como la columna.
 *
 * ⚠️ El Andén de antes leía la cantidad con `parseInt` tras quitar todo lo que no era dígito: `12.5` se guardaba
 * como `125`. Esta función existe para que eso no vuelva a pasar.
 */
export type KilosLeidos = { ok: true; kilos: number } | { ok: false; motivo: string };

export function leerKilos(texto: string | number | null | undefined): KilosLeidos {
  if (typeof texto === 'number') {
    return Number.isFinite(texto) && texto > 0 ? redondear(texto) : { ok: false, motivo: 'Escribe los kilos.' };
  }
  const t = String(texto ?? '').replace(/\s+/g, '').replace(/kgs?$/i, '');
  if (!t) return { ok: false, motivo: 'Escribe los kilos.' };
  let normal: string;
  if (/^[0-9]+$/.test(t)) normal = t;
  else if (/^[0-9]+\.[0-9]+$/.test(t)) normal = t;
  else if (/^[0-9]{1,3}(,[0-9]{3})+\.[0-9]+$/.test(t)) normal = t.replace(/,/g, '');
  else if (/^[0-9]+,[0-9]{3}$/.test(t)) return { ok: false, motivo: `¿${t} son ${t.replace(',', '')} kilos o ${t.replace(',', '.')}? Escríbelo sin coma.` };
  else if (/^[0-9]+,[0-9]{1,2}$/.test(t) || /^[0-9]+,[0-9]{4,}$/.test(t)) normal = t.replace(',', '.');
  else return { ok: false, motivo: 'Los kilos van con números, como 12.5' };
  const n = Number(normal);
  if (!Number.isFinite(n) || n <= 0) return { ok: false, motivo: 'Los kilos tienen que ser más de cero.' };
  return redondear(n);
}

function redondear(n: number): KilosLeidos {
  const r = Math.round(n * 1000) / 1000;
  if (r <= 0) return { ok: false, motivo: 'Los kilos tienen que ser más de cero.' };
  if (r >= 1_000_000) return { ok: false, motivo: 'Son demasiados kilos para un envío: revisa la cantidad.' };
  return { ok: true, kilos: r };
}

// ── Los endpoints de commercial/receiving/oc ────────────────────────────────────────────────────────────────

/** Una OC abierta de la sucursal, para escogerla en el andén. */
export interface OcParaRecibir {
  folio: string;
  doc_date: string;
  proveedor_nombre: string | null;
  /** Cuántos productos trae; en una completada, cuántos entraron. */
  productos: number;
  /** Cuántos de esos ya tienen algo recibido en la Suite. */
  recibidos: number;
  // [PQ.112.23] El control de las órdenes (DR45). Ausentes en respuestas viejas.
  estado?: EstadoDeLaOrden;
  motivo?: MotivoDeLaOrden | null;
  /** Hace cuántos días se pidió. */
  dias?: number;
  /** El vale sin cancelar más reciente. */
  vale?: DocumentoDeLaOrden | null;
  /** Su orden de entrada, si ya está completada (la más reciente, si llegó en partes). */
  entrada?: EntradaDeLaOrden | null;
  /** El día del último escaneo en la Suite (`AAAA-MM-DD`). */
  ultimo?: string | null;
  /** Ya tiene su orden de entrada en Kepler y lo escaneado en la Suite nunca se cerró. */
  sin_cerrar?: boolean;
  /** Al buscar: qué encontró; `null` si fue el proveedor. */
  coincide?: CoincidenciaDeLaOrden | null;
  // [PQ.112.23] Qué pasó, a quién le toca y desde cuándo (DR46). Ausentes: servidor anterior.
  proveedor_code?: string | null;
  avance?: AvanceDeLaOrden | null;
  le_toca?: LeTocaA | null;
  /** Desde cuándo no se mueve (la detuvieron, o el último escaneo). ISO-8601 en UTC. */
  desde?: string | null;
  /** Las otras órdenes de las que habla el motivo. */
  con?: string[];
  /** Compras ya tiene el aviso. */
  avisada?: boolean;
  /** Cuántas órdenes de entrada tiene. */
  entradas?: number;
  /** De una completada: lo que llegó contra lo que se pidió. */
  contra_lo_pedido?: ContraLoPedido | null;
  /** De una por llegar: en qué se distingue de las otras de su proveedor, o qué ya entró con otra. */
  pista?: string | null;
}

/** Una sucursal donde se recibe: su clave de dos dígitos (la de Kepler) y su nombre. */
export interface SucursalParaRecibir {
  codigo: string;
  nombre: string;
}

/**
 * `GET commercial/receiving/oc/branches` — `[PQ.112.13]` las sucursales donde quien pide puede recibir: su alcance del
 * área almacén, para leer y para escribir. Con una sola, la pantalla entra directo; sin ninguna, no recibe.
 */
export interface SucursalesParaRecibirResponse {
  sucursales: SucursalParaRecibir[];
}

/**
 * Las sucursales en el orden de siempre, con la clave de Kepler (`00`–`09`), que `puede` deja pasar. La clave sale del
 * primer código `0N` del grupo: Morelia Madero trae antes el alias `32` de Wincaja, y la que usa Kepler es `07`.
 */
export function sucursalesParaRecibir(puede: (codigo: string) => boolean): SucursalParaRecibir[] {
  const r: SucursalParaRecibir[] = [];
  for (const g of WAREHOUSE_DISPLAY_ORDER) {
    let codigo = '';
    for (const c of g.codes) if (!codigo && /^0\d$/.test(c)) codigo = c;
    if (codigo && puede(codigo)) r.push({ codigo, nombre: g.name });
  }
  return r;
}

/**
 * `GET commercial/receiving/oc?sucursal=&state=&q=&offset=` — las órdenes de la sucursal, la más reciente primero. Sin
 * `state` ni `q`, las que se pueden recibir: primero las que ya se están recibiendo, luego las que faltan por llegar.
 */
export interface OcsParaRecibirResponse {
  sucursal: string;
  ocs: OcParaRecibir[];
  tope: number;
  has_more: boolean;
  /** Cuántas hay en cada estado (completadas y canceladas, de los últimos `DIAS_DE_LAS_CERRADAS`). Ausente en respuestas viejas. */
  cuenta?: CuentaPorEstado;
  /** `[PQ.112.23]` La última recepción que cerró hoy quien pregunta: qué acaba de hacer (DR46). ISO-8601 en UTC. */
  ultima_cerrada?: { folio: string; proveedor_nombre: string | null; at: string } | null;
}

/**
 * Un producto de la OC, con lo que ya se recibió en la Suite y, si Recepción ya capturó el vale en Kepler, lo que el vale
 * trae y lo que falta (DR39, Edgar 2026-12-29: quita el conteo a ciegas de DR13). La cantidad que propone es la del VALE,
 * no la que se pidió en la OC.
 */
export interface ProductoDeLaOc {
  sku: string;
  nombre: string | null;
  /** La unidad en que se pidió (`CJA`, `PAQ`, `KG`…), para saber si va por kilo. */
  unidad_pedida: string;
  /** Cajas vigentes recibidas de este producto en esta OC. */
  cajas_recibidas: number;
  /** Lo recibido sin caja, en `unidad_base`. Hay productos que sólo se reciben así (Kepler no dice cuánto trae su caja). */
  sueltas_recibidas: number;
  /** En qué unidad van las sueltas (`PZA`, `PAQ`); null si no se ha recibido nada y el vale no lo trae. */
  unidad_base: string | null;
  /** Kilos recibidos (sólo si va por kilo). */
  kilos_recibidos: number | null;
  /** `null`: no hay vale, no trae este producto, o la ficha no dice cómo se cuenta. Ausente en respuestas viejas. */
  vale?: ProductoEnElVale | null;
  /** El vale sí lo trae, pero su cantidad no se puede decir en cajas ni en piezas: se cuenta. */
  vale_sin_medida?: boolean;
}

/** El vale contra el que se recibe: el que Recepción capturó en Kepler para esta OC. */
export interface ValeDeLaRecepcion {
  folio: string;
}

/** `GET commercial/receiving/oc/:folio?sucursal=` — la OC para recibir. */
export interface OcParaRecibirDetalle {
  sucursal: string;
  folio: string;
  doc_date: string;
  proveedor_nombre: string | null;
  productos: ProductoDeLaOc[];
  /** Productos que no venían en la OC: recibidos (DR26), o que el vale trae y faltan de recibir. */
  fuera_de_oc: ProductoDeLaOc[];
  /** `null`: todavía no hay vale, o hay varios y la Suite no elige. Ausente en respuestas viejas. */
  vale?: ValeDeLaRecepcion | null;
  /** Cuántos vales sin cancelar tiene la OC. */
  vales?: number;
}

/**
 * `GET commercial/receiving/oc/:folio/read?sucursal=&codigo=` — qué es lo que se escaneó, dentro de esta OC.
 *  · `producto`: se reconoce; `liga_pendiente` si se reconoce por una liga que Compras aún no confirma;
 *    `fuera_de_oc` si el producto existe pero no viene en esta OC (se registra y se marca, DR26).
 *  · `ambiguo`: el código está en varios productos y la OC no desempata: la persona escoge.
 *  · `desconocido`: Kepler no lo conoce: la persona lo liga a un producto de la OC (DR20).
 *  · `caja_etiquetada`: es el número de una caja que ya tiene etiqueta de la Suite: ya se recibió y no se cuenta otra
 *    vez. `caja` dice de qué producto y OC es y quién la registró (null si ese número no es de una caja de la Suite).
 */
export type LecturaEnLaOc =
  | {
      tipo: 'producto';
      sku: string;
      nombre: string | null;
      unidad_pedida: string | null;
      /** La caja de la ficha (unidad y cuántas piezas base trae), o null si la ficha no la confirma. */
      caja: { unidad: string; uxc: number } | null;
      unidad_base: string;
      liga_pendiente: boolean;
      fuera_de_oc: boolean;
      /** Lo que el vale trae de este producto y lo que falta: con eso se llena la cantidad. */
      vale?: (ProductoEnElVale & ValeDeLaRecepcion) | null;
    }
  | { tipo: 'ambiguo'; candidatos: Array<{ sku: string; nombre: string | null }> }
  | { tipo: 'desconocido'; codigo: string }
  | { tipo: 'caja_etiquetada'; numero: string; caja: CajaYaRecibida | null };

/**
 * `GET commercial/receiving/oc/:folio/readings?sucursal=` — `[PQ.112.23]` lo que contestaría `read` de cada producto de la orden
 * y de su vale, con sus códigos: el equipo lo baja al abrirla y sigue escaneando sin señal. Un código que es de dos de ellos no va.
 */
export interface LecturasDeLaOcResponse {
  lecturas: Array<{ codigos: string[]; producto: Extract<LecturaEnLaOc, { tipo: 'producto' }> }>;
}

/** La caja de una etiqueta que se volvió a escanear: lo que la pantalla necesita para decir «esta caja ya se recibió». */
export interface CajaYaRecibida {
  sku: string;
  nombre: string | null;
  /** El número de caja del día de ese producto (la «caja 4»). */
  consecutivo: number;
  oc_folio: string | null;
  estado: 'vigente' | 'anulada';
  registrada_por: string | null;
  /** ISO-8601 en UTC. */
  registrada_at: string;
}

/** `POST commercial/receiving/oc/:folio/links` — liga un código desconocido a un producto de la OC (DR20). */
export interface LigarCodigoRequest {
  sucursal: string;
  codigo: string;
  sku: string;
}

/**
 * `POST commercial/receiving/oc/:folio/received` — lo recibido de UN producto: sus cajas (cada una con su
 * caducidad), las piezas sueltas y, si va por kilo, los kilos. `request_key` la genera la pantalla una vez por
 * envío: repetirlo devuelve lo mismo (ley 6).
 *
 * ⛔ Si el producto está o no en la OC lo decide el servidor, no la pantalla. El nombre, la unidad y las piezas por
 * caja también (de la ficha de la sucursal).
 */
export interface RegistrarRecibidoRequest {
  request_key: string;
  sucursal: string;
  sku: string;
  codigo_escaneado: string | null;
  conteo: ConteoDeCajas;
  cajas: CajaPedida[];
  /** Piezas sueltas, en la unidad base. */
  sueltas?: number | null;
  kilos?: number | null;
  /**
   * El vale que la pantalla usó para llenar la cantidad y lo que ahí decía que faltaba, en unidad base. Si ya no es eso lo
   * que falta (otra persona registró el producto, o cambió el vale), el servidor no guarda y lo dice: con la cantidad ya
   * puesta es fácil que dos personas acepten las mismas cajas. `null`: la pantalla no vio vale (si ya hay uno, se compara
   * igual). Ausente: una pantalla de antes, que no sabe de vales y se guarda como antes.
   */
  vale?: { folio: string; falta: number } | null;
}

export interface RecibidoRegistrado {
  id: string;
  sku: string;
  nombre: string | null;
  fuera_de_oc: boolean;
  sueltas: number;
  kilos: number | null;
  estado: 'vigente' | 'anulada';
}

export interface RegistrarRecibidoResponse {
  recibido: RecibidoRegistrado;
  cajas: CajaRegistrada[];
  etiquetas: EtiquetaCajaRecepcion[];
  /** `true` si el envío ya se había registrado y se devolvió lo mismo. */
  repetido: boolean;
  /**
   * `[PQ.112.13]` E2b — a cuántas PC de la misma persona (con «Recibir camión» abierto) se mandaron las etiquetas.
   * 0 = ninguna PC las recibió: si se guardó desde el teléfono, no salieron. Ausente en respuestas viejas.
   */
  pcs_imprimiendo?: number;
}

/**
 * `[PQ.112.13]` E2b — `POST commercial/receiving/oc/received/:id/labels`: las etiquetas de lo recibido de un producto,
 * otra vez. La llave la pone la pantalla (una por toque) para que la PC que lo pidió no las imprima dos veces.
 */
export interface EtiquetasDeLoRecibidoRequest {
  request_key: string;
}
export interface EtiquetasDeLoRecibidoResponse {
  nombre: string;
  etiquetas: EtiquetaCajaRecepcion[];
  /** A cuántas PC de quien lo pidió se mandaron. */
  pcs_imprimiendo: number;
}

/**
 * `POST commercial/receiving/oc/received/:id/expiry` — la fecha de un producto ya guardado se anotó mal (Padre Hidalgo,
 * 2026-12-24: había que anular las cajas y volver a pasarlas). Cambia las cajas vigentes que dicen `de` y devuelve SUS
 * etiquetas nuevas. Un producto con dos fechas se corrige una fecha a la vez: la otra no se toca.
 */
export interface CorregirFechaDeLoRecibidoRequest {
  /** La fecha que dicen hoy las cajas: `AAAA-MM-DD`, o `null` si quedaron sin caducidad. */
  de: string | null;
  /** La correcta: `AAAA-MM-DD`, o `null` si el producto no trae. */
  a: string | null;
  /** Una por toque: la PC que lo pidió no imprime las etiquetas dos veces. */
  request_key: string;
}

/** Lo que está mal en la corrección, en palabras para el andén, o `null`. Igual en la pantalla y en el servidor. */
export function validarCorreccionDeFecha(b: Partial<CorregirFechaDeLoRecibidoRequest> | null | undefined): string | null {
  if (!b || b.de === undefined || b.a === undefined) return 'Falta la fecha.';
  if (b.de !== null && mesCorto(b.de) == null) return 'La fecha anterior no es una fecha.';
  if (b.a !== null && mesCorto(b.a) == null) return 'La fecha nueva no es una fecha.';
  if (b.de === b.a) return 'Es la misma fecha.';
  const llave = String(b.request_key ?? '').trim();
  if (!llave || llave.length > 100) return 'Falta la llave del envío.';
  return null;
}

/** `[PQ.112.13]` E2b — lo que el servidor manda a la PC de la persona al guardar un producto (evento `etiquetas`). */
export interface EtiquetasParaLaPc {
  /** La llave del envío: la PC imprime una vez por llave. */
  request_key: string;
  nombre: string;
  etiquetas: EtiquetaCajaRecepcion[];
}

/**
 * Lo que está mal en lo recibido, en palabras para el andén, o `null`. Se valida igual en la pantalla y en el
 * servidor. Las reglas:
 *  · DR12: el total de cajas se escanea o se teclea, sean cuantas sean; tecleado, es de una o más.
 *  · DR39: aceptar la cantidad del vale dice de qué vale y cuánto faltaba.
 *  · Algo se recibe: cajas, piezas sueltas o kilos.
 *  · Los kilos, si van, con decimal y más de cero (`leerKilos`).
 */
export function validarRecibido(b: Partial<RegistrarRecibidoRequest> | null | undefined): string | null {
  if (!b) return 'Falta lo recibido.';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(b.request_key ?? ''))) return 'Falta la llave del envío.';
  if (!/^[0-9]{2}$/.test(String(b.sucursal ?? '').trim())) return 'La sucursal va como su clave de dos dígitos.';
  if (!String(b.sku ?? '').trim()) return 'Falta el producto.';
  if (b.conteo !== 'escaneado' && b.conteo !== 'tecleado' && b.conteo !== 'vale') return 'Falta cómo se contaron las cajas.';
  if (b.vale != null && (!/^[0-9A-Za-z-]{1,20}$/.test(String(b.vale.folio ?? '')) || !Number.isFinite(b.vale.falta) || b.vale.falta < 0)) {
    return 'El vale no es válido: vuelve a abrir la orden.';
  }
  if (b.conteo === 'vale' && b.vale == null) return 'Falta de qué vale es la cantidad.';
  const cajas = Array.isArray(b.cajas) ? b.cajas : [];
  if (cajas.length > MAX_CAJAS_POR_ENVIO) return `Son más de ${MAX_CAJAS_POR_ENVIO} cajas en un envío: revisa la cantidad.`;
  // Contra un vale también se corrigen los kilos o lo suelto, y ahí no hay cajas que escribir.
  const sinCajasDelVale = b.vale != null && (Number(b.sueltas) > 0 || b.kilos != null);
  if (b.conteo === 'tecleado' && !cajas.length && !sinCajasDelVale) return 'Escribe el total de cajas.';
  const sueltas = b.sueltas == null ? 0 : Number(b.sueltas);
  if (!Number.isFinite(sueltas) || sueltas < 0) return 'Las piezas sueltas no pueden ser negativas.';
  // El lector escribe donde esté el foco: su código no es una cantidad.
  if (sueltas >= 10_000 && [b.sku, b.codigo_escaneado].some((c) => String(c ?? '').trim() === String(sueltas))) {
    return `${sueltas} es el código del producto, no la cantidad: escribe cuántas llegaron.`;
  }
  if (sueltas >= 1_000_000) return 'Son demasiadas piezas para un envío: revisa la cantidad.';
  let kilos: number | null = null;
  if (b.kilos != null) {
    const k = leerKilos(b.kilos);
    if (!k.ok) return k.motivo;
    kilos = k.kilos;
  }
  if (!cajas.length && sueltas === 0 && kilos == null) return 'No hay nada recibido: escanea una caja o escribe las piezas o los kilos.';
  const vistos = new Set<number>();
  for (const c of cajas) {
    const n = Number(c?.consecutivo);
    if (!Number.isInteger(n) || n < 1) return 'Cada caja lleva su número de caja (1, 2, 3…).';
    if (vistos.has(n)) return `La caja ${n} viene dos veces.`;
    vistos.add(n);
    if (c.caducidad != null && !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(c.caducidad))) return `La caducidad de la caja ${n} no es una fecha.`;
  }
  return null;
}

/** Cuántos renglones de lo recibido de una OC se devuelven; más que eso se declara con `has_more`. */
export const MAX_RENGLONES_RECIBIDOS = 200;

/**
 * Quién «está recibiendo» una OC: quien registró algo en ella en estos últimos minutos. Es una señal para la pantalla
 * («También recibe: …»), no una regla del negocio: nadie queda fuera por ella.
 */
export const MINUTOS_RECIBIENDO = 120;

/** Cuántas cajas vigentes de un renglón dicen cada caducidad (`null`: sin caducidad). */
export interface CajasConFecha {
  caducidad: string | null;
  cajas: number;
}

/** Un renglón de lo recibido en una OC: qué, quién y cuándo. Lo anulado también vuelve (no se borra nada). */
export interface RenglonRecibido {
  id: string;
  sku: string;
  nombre: string | null;
  fuera_de_oc: boolean;
  /** Las cajas VIGENTES de este renglón. */
  cajas: number;
  /** De dónde salió la cantidad; `null` si se escribió sin cajas ni vale, o si es de antes de que se guardara (2026-12). */
  conteo: ConteoDeCajas | null;
  /** Esas mismas cajas por su caducidad, la más próxima primero: suman `cajas`. */
  caducidades: CajasConFecha[];
  sueltas: number;
  /** En qué unidad van las sueltas (`PZA`, `PAQ`). */
  unidad_base: string;
  kilos: number | null;
  estado: 'vigente' | 'anulada';
  recibido_por: string;
  /** ISO-8601 en UTC. */
  recibido_at: string;
  anulada_por: string | null;
  anulada_motivo: string | null;
  /** Quien pide puede anularlo o corregir su fecha: lo registró esa persona, o supervisa la recepción. */
  puede_anular: boolean;
}

/** Una persona que registró algo en la OC en los últimos `MINUTOS_RECIBIENDO`. */
export interface PersonaRecibiendo {
  usuario: string;
  /** ISO-8601 en UTC. */
  ultimo_at: string;
  renglones: number;
  /** Es quien pide. */
  soy_yo: boolean;
}

/** `GET commercial/receiving/oc/:folio/received?sucursal=` — lo recibido de la OC, lo más reciente primero. */
export interface LoRecibidoEnLaOcResponse {
  sucursal: string;
  folio: string;
  renglones: RenglonRecibido[];
  /** Todos los renglones de la OC, aunque la lista se tope. */
  total: number;
  tope: number;
  has_more: boolean;
  recibiendo: PersonaRecibiendo[];
}

/** Lo validado para ligar un código, o el motivo. */
export function validarLiga(b: Partial<LigarCodigoRequest> | null | undefined): string | null {
  if (!b) return 'Falta la liga.';
  if (!/^[0-9]{2}$/.test(String(b.sucursal ?? '').trim())) return 'La sucursal va como su clave de dos dígitos.';
  const c = String(b.codigo ?? '').trim();
  if (!/^[0-9A-Za-z]+$/.test(c) || c.length > 40) return 'El código escaneado no es válido.';
  if (!String(b.sku ?? '').trim()) return 'Escoge el producto al que pertenece el código.';
  return null;
}

// ── [PQ.112.6] Cerrar la recepción de la OC (E4c, anexo R §9b, DR29–DR31) ─────────────────────────────────────

/** Cómo va la orden de entrada de una OC cerrada (`commercial.purchase_entry_kepler_writes.status`). */
export type EstadoDelCierre = 'pendiente' | 'escribiendo' | 'escrito' | 'rechazado' | 'en_duda' | 'apagado' | 'a_mano';

/** Un producto recibido contra el vale de Kepler, en la unidad base. `en_vale` null = el vale no lo trae (o no hay vale). */
export interface RenglonDelCierre {
  sku: string;
  nombre: string | null;
  recibido: number;
  unidad_base: string;
  en_vale: number | null;
  /** La unidad base de la ficha, que es en la que va el vale. La etiqueta de Kepler no se usa: dice CJA de cantidades en paquetes. */
  unidad_vale: string | null;
  /** La caja de la ficha, para decir la cantidad como la cuenta quien recibe; `null` si la ficha no la confirma. */
  caja?: { unidad: string; uxc: number } | null;
  cuadra: boolean;
}

/** El cierre ya hecho: quién, cuándo y cómo va la orden de entrada. */
export interface CierreHecho {
  estado: EstadoDelCierre;
  nota: string | null;
  cerrada_por: string;
  /** ISO. */
  cerrada_at: string;
  vale_folio: string | null;
  orden_folio: string | null;
}

/**
 * `GET commercial/receiving/oc/:folio/closing?sucursal=` — lo que se va a cerrar: lo recibido por producto contra el
 * vale que Recepción capturó en Kepler (leído del ODS, que no dice cuándo copió cada documento: puede venir unos minutos
 * atrasado, y la pantalla lo dice en texto), las
 * diferencias renglón por renglón (DR29) y si la Suite escribirá la orden o la captura Recepción (interruptor, DR31).
 */
export interface CierreDeLaOcResponse {
  sucursal: string;
  folio: string;
  /** null = todavía abierta. */
  cierre: CierreHecho | null;
  /** El interruptor `orden_entrada` de la sucursal: con él apagado la recepción se cierra en sombra (Recepción captura la orden). */
  escribe_la_suite: boolean;
  vale: { folio: string; estado: string } | null;
  /** Cuántos vales sin cancelar tiene la OC en Kepler (más de uno abierto: a mano). */
  vales: number;
  renglones: RenglonDelCierre[];
  /** En llano, una por renglón que no cuadra. Vacía = cuadra con el vale. */
  diferencias: string[];
  /** `[PQ.112.19]` Ya cerrada: cuántos productos que no cuadraron tiene Compras en su bandeja. Ausente: servidor anterior. */
  en_compras?: number;
  /** DR15: la caducidad más próxima de las cajas (`YYYY-MM-DD`). */
  caducidad_mas_proxima: string | null;
  // [PQ.112.23] DR46. Ausentes: servidor anterior.
  /** Lo que falta contra su vale; sin vale, contra lo que entró a Kepler o lo que se pidió. Vacío: no falta nada. */
  faltan?: RenglonQueFalta[];
  avance?: AvanceDeLaOrden | null;
  /** La orden de entrada que Kepler ya tiene de esta compra. */
  entrada?: string | null;
}

/** Un producto que se espera y no está completo. Las cantidades, en unidad base y como se cuentan. */
export interface RenglonQueFalta {
  sku: string;
  nombre: string | null;
  unidad_base: string | null;
  van: number;
  de: number;
  van_en: CantidadPorContar | null;
  de_en: CantidadPorContar | null;
  por_caja: number | null;
}

/** `POST commercial/receiving/oc/:folio/close`. Con diferencias, `confirmo_diferencias` tiene que venir en true (DR29). */
export interface CerrarRecepcionRequest {
  sucursal: string;
  confirmo_diferencias?: boolean;
  /** `[PQ.112.23]` Qué pasa con lo que falta (DR46). Ausente: una pantalla anterior. */
  faltantes?: QueConLosFaltantes;
}

/** `sin_etiqueta`: están aquí y no se escanearon; se reciben con la cantidad del vale. `no_llegaron`: Compras recibe el aviso. */
export type QueConLosFaltantes = 'sin_etiqueta' | 'no_llegaron';
