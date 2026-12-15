/**
 * `[PQ.112.12]` La caja tiene número — la etiqueta horizontal de la recepción por escaneo en CEDIS (anexo R §9b,
 * DR18 y DR21–DR23, firmadas por Edgar el 2026-12-15).
 *
 * Una etiqueta por caja física, con su número único de 10 dígitos (`commercial.receiving_boxes.numero`). La lee
 * quien acomoda, de lejos y de un vistazo:
 *
 *   ┌────────────────────────────────────────────┐
 *   │ C06001      [CAD AGO 27]                 4 │   clave · caducidad en negativo · consecutivo
 *   │ ║║│║║│║│║║│║║║│║│║║│║║║│║                   │   el número, CODE128C a 3 puntos por módulo
 *   │ 4000004716          CEDIS · OC X-A-35 4512 │
 *   │ 40 PZA                    [REC DIC 26] 348-26 │   contenido · mes de recepción en recuadro · fecha Kepler
 *   │ PALETA DE CAJETA 40 PZ CON CHILE Y TAMAR…   │   el nombre completo, la letra se achica
 *   └────────────────────────────────────────────┘
 *
 * El COLOR no se imprime: lo pone el rollo (térmica directa, sólo negro). El rollo es el del **mes de llegada**
 * (DR23, el cartel del andén): la Suite dice cuál debe estar puesto y avisa al cambiar de mes.
 *
 * Funciones puras: las usa el servidor al registrar las cajas y la plantilla al dibujar. Sin `Date.now()` adentro:
 * el día lo pasa quien llama, calculado en la Ciudad de México.
 */

const MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'] as const;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2027-08-31` → `AGO 27`. `null` si no es un día válido. La caducidad se lee por mes: así la dice el empaque. */
export function mesCorto(dia: string | null | undefined): string | null {
  const m = DIA.exec(String(dia ?? '').trim());
  if (!m) return null;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return null;
  return `${MESES[mes - 1]} ${m[1].slice(-2)}`;
}

/** Un renglón de `commercial.label_roll_colors`: el color del rollo de un mes, con su vigencia. */
export interface ColorDeRollo {
  mes: number;
  color: string;
  hex: string;
  /** `AAAA-MM-DD` */
  vigente_desde: string;
  /** `AAAA-MM-DD` o `null` (sigue vigente). Excluyente. */
  vigente_hasta: string | null;
}

/**
 * El rollo que corresponde a un día de llegada: el color de ese mes vigente ese día. Si dos renglones valen el mismo
 * día, gana el más reciente. `null` si la regla no cubre ese día — y entonces la pantalla lo dice, no adivina.
 */
export function colorDelRollo(colores: readonly ColorDeRollo[], diaLlegada: string): ColorDeRollo | null {
  const m = DIA.exec(String(diaLlegada ?? '').trim());
  if (!m) return null;
  const mes = Number(m[2]);
  const dia = m[0];
  const vigentes = colores
    .filter((c) => Number(c.mes) === mes && c.vigente_desde <= dia && (c.vigente_hasta == null || dia < c.vigente_hasta))
    .sort((a, b) => (a.vigente_desde < b.vigente_desde ? 1 : -1));
  return vigentes[0] ?? null;
}

/** Lo que el servidor guarda de una caja, y con lo que se arma su etiqueta. */
export interface CajaRecepcion {
  /** 10 dígitos, como texto (el `bigint` de Postgres llega como texto). */
  numero: string;
  sku: string;
  nombre: string | null;
  /** Piezas (en la unidad base) por caja. */
  uxc: number;
  unidad_base: string;
  consecutivo: number;
  /** `AAAA-MM-DD` o `null` si el producto no lleva caducidad. */
  caducidad: string | null;
  /** `AAAA-MM-DD`, en la Ciudad de México. */
  dia_recepcion: string;
  sucursal_nombre: string | null;
  oc_folio: string | null;
}

/** Lo que dibuja la plantilla. Todo texto ya armado: la plantilla no decide nada. */
export interface EtiquetaCajaRecepcion {
  numero: string;
  /** `C06001`: la etiqueta de caja que ya se usa en el piso. */
  clave: string;
  /** `4` */
  consecutivo: string;
  /** `AGO 27`, o `null`: sin caducidad no se imprime el bloque (no se inventa una fecha). */
  caducidad: string | null;
  /** `DIC 26`: el mes de recepción, que es el del color del rollo. */
  recepcion: string;
  /** `348-26`: la fecha como la imprime Kepler, para quien todavía la busca. */
  fecha: string;
  /** `40 PZA` */
  contenido: string;
  /** `CEDIS · OC X-A-35 0004512` */
  origen: string;
  nombre: string;
}

/** La fecha de Kepler (`día del año-año`) de un día ya calculado en la Ciudad de México. */
export function fechaKeplerDeDia(dia: string): string | null {
  const m = DIA.exec(String(dia ?? '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const doy = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000);
  return `${doy}-${m[1].slice(-2)}`;
}

/** Piezas sin ceros de sobra: `40` → `40`, `2.5` → `2.5`. */
const cantidad = (n: number): string => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

export function etiquetaDeCaja(c: CajaRecepcion): EtiquetaCajaRecepcion {
  const clave = String(c.sku ?? '').trim();
  const origen = [c.sucursal_nombre?.trim(), c.oc_folio?.trim() ? `OC ${c.oc_folio.trim()}` : null].filter(Boolean).join(' · ');
  return {
    numero: String(c.numero),
    clave: `C${clave}`,
    consecutivo: String(c.consecutivo),
    caducidad: mesCorto(c.caducidad),
    recepcion: mesCorto(c.dia_recepcion) ?? '',
    fecha: fechaKeplerDeDia(c.dia_recepcion) ?? '',
    contenido: `${cantidad(Number(c.uxc))} ${String(c.unidad_base ?? '').trim()}`.trim(),
    origen,
    nombre: String(c.nombre ?? '').trim() || clave,
  };
}

// ── Los endpoints de commercial/receiving/boxes ─────────────────────────────────────────────────────────────

/** Una caja que se va a etiquetar: su consecutivo dentro del producto y SU caducidad (DR18: una por caja). */
export interface CajaPedida {
  consecutivo: number;
  /** `AAAA-MM-DD` o `null` si el producto no lleva caducidad. */
  caducidad: string | null;
}

/**
 * `POST commercial/receiving/boxes` — da número a las cajas de UN producto y devuelve sus etiquetas.
 * `request_key` la genera la pantalla una vez por envío: repetir el envío (doble toque, red que se cae y
 * reintenta) devuelve las MISMAS cajas, no crea otras (ley 6).
 */
export interface RegistrarCajasRequest {
  request_key: string;
  sucursal: string;
  sku: string;
  nombre?: string | null;
  /** La unidad de la caja tal como llegó (`CJA`). */
  unidad: string;
  unidad_base: string;
  /** Piezas (en la unidad base) por caja. */
  uxc: number;
  cajas: CajaPedida[];
  oc_folio?: string | null;
  vale_folio?: string | null;
  receiving_session_id?: string | null;
}

/** Una caja ya registrada, como la devuelve la API. */
export interface CajaRegistrada extends CajaRecepcion {
  sucursal: string;
  unidad: string;
  color_rollo: string;
  estado: 'vigente' | 'anulada';
  anulada_motivo: string | null;
}

export interface RegistrarCajasResponse {
  cajas: CajaRegistrada[];
  etiquetas: EtiquetaCajaRecepcion[];
  /** El rollo que tiene que estar puesto (el del mes de llegada). */
  rollo: { color: string; hex: string };
  /** `true` si el envío ya se había registrado y se devolvió lo mismo. */
  repetido: boolean;
}

/** `POST commercial/receiving/boxes/:numero/expiry` — corrige la caducidad de una caja ya etiquetada. */
export interface CorregirCaducidadRequest {
  caducidad: string | null;
  motivo: string;
}

/** `POST commercial/receiving/boxes/:numero/void` — anula una caja (no se borra). */
export interface AnularCajaRequest {
  motivo: string;
}

/** `POST …/reprint` y las correcciones devuelven la caja y su etiqueta, para imprimirla de nuevo. */
export interface CajaConEtiquetaResponse {
  caja: CajaRegistrada;
  etiqueta: EtiquetaCajaRecepcion;
}

/** El tope de cajas por envío: un producto de una recepción. Más que eso es un error de captura, no una entrega. */
export const MAX_CAJAS_POR_ENVIO = 500;

/**
 * Lo que está mal en un pedido de registro, en palabras para la persona, o `null` si se puede registrar. Se valida
 * igual en la pantalla (antes de mandar) y en el servidor (que no confía en la pantalla).
 */
export function validarRegistroDeCajas(b: Partial<RegistrarCajasRequest> | null | undefined): string | null {
  if (!b) return 'Falta el pedido.';
  if (!String(b.request_key ?? '').trim() || String(b.request_key).length > 80) return 'Falta la llave del envío.';
  if (!/^[0-9]{2}$/.test(String(b.sucursal ?? '').trim())) return 'La sucursal va como su clave de dos dígitos.';
  if (!String(b.sku ?? '').trim()) return 'Falta el producto.';
  if (!String(b.unidad ?? '').trim() || !String(b.unidad_base ?? '').trim()) return 'Falta la unidad del producto.';
  const uxc = Number(b.uxc);
  if (!Number.isFinite(uxc) || uxc <= 0) return 'Las piezas por caja tienen que ser más de cero.';
  const cajas = Array.isArray(b.cajas) ? b.cajas : [];
  if (!cajas.length) return 'No hay cajas que etiquetar.';
  if (cajas.length > MAX_CAJAS_POR_ENVIO) return `Son más de ${MAX_CAJAS_POR_ENVIO} cajas en un envío: revisa la cantidad.`;
  const vistos = new Set<number>();
  for (const c of cajas) {
    const n = Number(c?.consecutivo);
    if (!Number.isInteger(n) || n < 1) return 'Cada caja lleva su número de caja (1, 2, 3…).';
    if (vistos.has(n)) return `La caja ${n} viene dos veces.`;
    vistos.add(n);
    if (c.caducidad != null && mesCorto(c.caducidad) == null) return `La caducidad de la caja ${n} no es una fecha.`;
  }
  return null;
}
