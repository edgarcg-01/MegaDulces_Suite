import type { ViajeGps } from './revision-gps.contract';

/**
 * `[EMB.24]`–`[EMB.29]` — Pago por viaje cerrado (ADR-091). Contrato compartido entre la API de
 * logística, la de Gastos y las pantallas: la forma de lo que se lee y las reglas de lo que se
 * escribe viven aquí una sola vez, para que pantalla y servidor no puedan decir cosas distintas.
 *
 * Cómo se cierra cada parada (decisiones del usuario, 2026-10-09/12):
 *  · Traspaso a sucursal  → con la RECEPCIÓN que captura la sucursal destino en Kepler (U-A-50).
 *                           Si recibe menos, la parada queda con diferencia; NO frena el pago.
 *  · Carga a camión de ruta → al embarcarse.
 *  · Cliente (Telemarketing) → con la REMISIÓN FIRMADA que sube Logística al regreso (opción A).
 * El viaje se libera cuando ninguna parada está pendiente. La maniobra de carga se libera al
 * registrar la carga de un embarque que ya está en Kepler: cargar no depende de la ruta.
 */

export type TipoParada = 'traspaso' | 'cliente' | 'carga_ruta' | 'otro' | 'manual' | 'sin_documento';
export type EstadoParada = 'cerrada' | 'diferencia' | 'pendiente';
export type EstadoViaje =
  | 'abierto'
  | 'cerrado'
  | 'cerrado_con_diferencia'
  | 'guia_incompleta'
  | 'sin_paradas'
  | 'cancelado';
export type ConceptoPago = 'comision' | 'viatico' | 'maniobra_carga';
export type ResultadoParada = 'entregado' | 'no_entregado';
/** Los mismos valores que el CHECK de `logistics.guide_recipients.incident_type`. */
export type MotivoNoEntrega = 'not_located' | 'wrong_address' | 'customer_rejected' | 'missing_product' | 'other';

/** El concepto de gasto de Kepler con que se registra cada pago (ERP_KEPLER §3.y.2). */
export const CONCEPTO_KEPLER: Record<ConceptoPago, { codigo: string; nombre: string }> = {
  comision: { codigo: '075', nombre: 'Comisiones logísticas' },
  viatico: { codigo: '128', nombre: 'Viáticos entrega clientes' },
  maniobra_carga: { codigo: '186', nombre: 'Maniobras (carga)' },
};

export const ESTADO_VIAJE_LABEL: Record<EstadoViaje, string> = {
  abierto: 'Abierto',
  cerrado: 'Cerrado',
  cerrado_con_diferencia: 'Cerrado con diferencia',
  guia_incompleta: 'Guía incompleta',
  sin_paradas: 'Sin paradas',
  cancelado: 'Cancelado',
};

export const MOTIVO_NO_ENTREGA_LABEL: Record<MotivoNoEntrega, string> = {
  not_located: 'No se encontró al cliente',
  wrong_address: 'Dirección equivocada',
  customer_rejected: 'El cliente no la recibió',
  missing_product: 'Faltó producto',
  other: 'Otro',
};

/** Una parada de la guía con cómo se cerró (`logistics.v_trip_stop_closure`). */
export interface ParadaCierre {
  recipient_id: string;
  guide_id: string;
  sequence_order: number | null;
  customer_name: string;
  kepler_serie: string | null;
  kepler_folio: string | null;
  value: number | null;
  tipo_parada: TipoParada;
  destino_code: string | null;
  importe_embarcado: number | null;
  recepcion_folio: string | null;
  recepcion_importe: number | null;
  recepcion_fecha: string | null;
  diferencia: number | null;
  recipient_status: string;
  delivered_at: string | null;
  delivered_to: string | null;
  incident_type: MotivoNoEntrega | null;
  incident_notes: string | null;
  estado_parada: EstadoParada;
  motivo: string;
  /** URL temporal para ver la remisión subida. `null` = no hay remisión. */
  remision_url: string | null;
}

/** Estado de un viaje (`logistics.v_trip_state`). */
export interface EstadoDeViaje {
  guide_id: string;
  guide_number: string;
  shipment_id: string;
  shipment_folio: string;
  kepler_sucursal: string | null;
  kepler_guia: string | null;
  shipment_date: string;
  estado_viaje: EstadoViaje;
  paradas: number;
  paradas_cerradas: number;
  paradas_con_diferencia: number;
  paradas_pendientes: number;
}

/** Lo que una persona tiene por un viaje o una carga (`logistics.v_trip_pay_items`). */
export interface PagoViaje {
  source: 'guia' | 'carga';
  source_id: string;
  shipment_id: string;
  shipment_folio: string;
  kepler_sucursal: string | null;
  kepler_guia: string | null;
  shipment_date: string;
  guide_number: string | null;
  driver_id: string;
  persona: string;
  rol: 'chofer' | 'ayudante' | 'cargador';
  concept: ConceptoPago;
  amount: number;
  estado_viaje: EstadoViaje | 'cargado' | 'sin_salida';
  liberado: boolean;
  motivo: string;
  en_vale: boolean;
  expense_proof_id: string | null;
  vale_status: string | null;
  vale_folio: string | null;
}

export interface CargadorRegistrado {
  id: string;
  driver_id: string;
  persona: string;
  /** Lo que cobra esta persona por la carga (su parte del reparto). */
  rate: number;
  pagado: boolean;
}

/** `[EMB.39]` De dónde salen las cajas de la carga. */
export type FuenteCajas = 'kepler' | 'captura';

/**
 * `[EMB.39]` Con qué se paga la carga del embarque: **tarifa por caja × cajas**, repartido en
 * partes iguales entre quienes cargaron (decisión de Edgar, 2026-10-24).
 */
export interface CargaDelEmbarque {
  /** La tarifa por caja VIGENTE el día del embarque. `null` = ese día no había tarifa. */
  tarifa_por_caja: number | null;
  /**
   * Cajas del embarque. Kepler: Σ `kdm2.c54` con presentación CJA/BTO de todas las paradas de la
   * guía. Embarque manual: las capturadas. `null` = no se sabe (no es lo mismo que 0).
   */
  cajas: number | null;
  fuente_cajas: FuenteCajas | null;
  /** Cajas × tarifa, a centavos. `null` si falta cualquiera de las dos. */
  total: number | null;
}

/** `GET /logistics/trip-closure/shipments/:id` */
export interface CierreDeEmbarque {
  shipment_id: string;
  viajes: EstadoDeViaje[];
  paradas: ParadaCierre[];
  pagos: PagoViaje[];
  cargadores: CargadorRegistrado[];
  /** `[EMB.39]` Tarifa, cajas y total de la carga. Sin tarifa o sin cajas no se registran cargadores. */
  carga: CargaDelEmbarque;
}

/** `POST /logistics/trip-closure/paradas/:recipientId/cierre` */
export interface CerrarParadaBody {
  resultado: ResultadoParada;
  /** Quién recibió. Obligatorio si se entregó. */
  recibio?: string | null;
  /** Por qué no se entregó. Obligatorio si no se entregó. */
  motivo?: MotivoNoEntrega | null;
  nota?: string | null;
  /**
   * Foto de la remisión firmada (o de la evidencia de no entrega), como data URI. OPCIONAL por
   * decisión del 2026-10-12: por ahora la parada se cierra con el resultado registrado por
   * Logística. Si se manda, se valida y se guarda.
   */
  foto?: string | null;
}

/** `PUT /logistics/trip-closure/shipments/:id/cargadores` */
export interface CargadoresBody {
  driver_ids: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FOTO = /^data:(image\/(jpeg|jpg|png|webp|heic)|application\/pdf);base64,/i;
/** ~8 MB de archivo (en base64 pesa 4/3). */
export const FOTO_MAX_CHARS = 11_200_000;
export const CARGADORES_MAX = 10;

/** Las paradas que la Suite cierra a mano. Traspasos y cargas a ruta las cierra Kepler. */
export function seCierraEnLaSuite(tipo: TipoParada): boolean {
  return tipo === 'cliente' || tipo === 'manual' || tipo === 'sin_documento' || tipo === 'otro';
}

/** Todo lo que impide cerrar la parada. Vacío = se puede. */
export function erroresDeCierreDeParada(
  body: Partial<CerrarParadaBody> | null | undefined,
  parada: { tipo_parada: TipoParada; recipient_status: string },
): string[] {
  const errs: string[] = [];
  if (!seCierraEnLaSuite(parada.tipo_parada)) {
    errs.push(
      parada.tipo_parada === 'traspaso'
        ? 'Esta parada es un traspaso: se cierra sola cuando la sucursal destino captura la recepción en Kepler.'
        : 'Esta parada es una carga a camión de ruta: se cierra al embarcar.',
    );
    return errs;
  }
  if (parada.recipient_status !== 'pendiente') {
    errs.push('La parada ya se cerró.');
    return errs;
  }
  const b = body ?? {};
  if (b.resultado !== 'entregado' && b.resultado !== 'no_entregado') {
    errs.push('Indica si se entregó o no.');
  }
  if (b.resultado === 'entregado') {
    const r = (b.recibio ?? '').trim();
    if (r.length < 2) errs.push('Escribe el nombre de quien recibió.');
    if (r.length > 200) errs.push('El nombre de quien recibió es demasiado largo.');
  }
  if (b.resultado === 'no_entregado') {
    if (!b.motivo || !(b.motivo in MOTIVO_NO_ENTREGA_LABEL)) errs.push('Elige por qué no se entregó.');
    if (b.motivo === 'other' && !(b.nota ?? '').trim()) errs.push('Explica el motivo.');
  }
  const foto = b.foto ?? '';
  if (foto && !FOTO.test(foto)) errs.push('La foto debe ser una imagen o un PDF.');
  else if (foto && foto.length > FOTO_MAX_CHARS) errs.push('La foto pesa más de 8 MB.');
  return errs;
}

/** `[EMB.39]` La llave de `logistics.config_finance` con la tarifa de carga por caja. */
export const TARIFA_CARGA_CAJA_KEY = 'tarifa_carga_caja';

/**
 * `[CML.D]` La llave de la tarifa de DESCARGA por caja. Ya existía en `config_finance` («Descarga por
 * caja», del arranque de Logística) y ningún código la leía; se reusa en vez de crear otra (ley 9).
 */
export const TARIFA_DESCARGA_CAJA_KEY = 'tarifa_maniobra_descarga';

const centavos = (v: number): number => Math.round(v * 100);

/** `[EMB.39]` Cajas × tarifa, a centavos. `null` si falta cualquiera de las dos. */
export function totalDeCarga(cajas: number | null, tarifaPorCaja: number | null): number | null {
  if (cajas == null || tarifaPorCaja == null || !Number.isFinite(cajas) || !Number.isFinite(tarifaPorCaja)) return null;
  return centavos(cajas * tarifaPorCaja) / 100;
}

/**
 * `[EMB.39]` Reparte el total de la carga en partes iguales, a centavos, sin perder ni inventar
 * un centavo: lo que no divide exacto va, de a uno, a los primeros de la lista. La suma de las
 * partes es SIEMPRE el total. Sin personas, no hay partes.
 */
export function repartoDeCarga(total: number, personas: number): number[] {
  if (!(personas > 0) || !Number.isFinite(total) || total <= 0) return Array.from({ length: Math.max(0, personas) }, () => 0);
  const c = centavos(total);
  const base = Math.floor(c / personas);
  const sobran = c - base * personas;
  return Array.from({ length: personas }, (_, i) => (base + (i < sobran ? 1 : 0)) / 100);
}

/**
 * `[CML.C]` La mitad de la maniobra que le toca al chofer mientras nadie registra quién cargó (va con
 * un ayudante; autorizado por Edgar, 2026-12-16). Mismo reparto al centavo que `repartoDeCarga`: si
 * sobra un centavo, es del primero. `null` = no se sabe (sin cajas o sin tarifa) o no hay qué pagar.
 */
export function mitadDeLaManiobra(total: number | null): number | null {
  const mitad = total == null ? 0 : repartoDeCarga(total, 2)[0];
  return mitad > 0 ? mitad : null;
}

/**
 * `[CML.D]` La descarga del viaje: cajas × tarifa de descarga, repartida en partes iguales entre la
 * tripulación (chofer y ayudantes), porque la descarga en destino SIEMPRE la hacen ellos (Logística,
 * 2026-12-17). A diferencia de la carga, no se registra quién descargó: es la tripulación del viaje.
 * `null` = no se sabe (sin cajas, sin tarifa o sin tripulación) o no hay qué pagar; nunca un $0.
 */
export function descargaDeLaTripulacion(
  cajas: number | null,
  tarifaPorCaja: number | null,
  tripulacion: number,
): { total: number; partes: number[] } | null {
  const total = totalDeCarga(cajas, tarifaPorCaja);
  if (total == null || !(total > 0) || !(tripulacion > 0)) return null;
  return { total, partes: repartoDeCarga(total, tripulacion) };
}

/** Todo lo que impide registrar los cargadores. Vacío = se puede. */
export function erroresDeCargadores(
  body: Partial<CargadoresBody> | null | undefined,
  carga: Pick<CargaDelEmbarque, 'tarifa_por_caja' | 'cajas'> | null,
): string[] {
  const errs: string[] = [];
  const ids = body?.driver_ids;
  if (!Array.isArray(ids)) {
    errs.push('Lista de cargadores inválida.');
    return errs;
  }
  // Quitar a todos no paga nada: no necesita tarifa ni cajas.
  if (ids.length) {
    if (carga?.tarifa_por_caja == null || !(carga.tarifa_por_caja > 0)) {
      errs.push(`No hay tarifa de carga por caja vigente para la fecha del embarque: captúrala en Logística › Configuración (${TARIFA_CARGA_CAJA_KEY}).`);
    }
    if (carga?.cajas == null) {
      errs.push('No se sabe cuántas cajas lleva el embarque: captúralas en «Información» antes de registrar a quienes cargaron.');
    }
  }
  if (ids.some((i) => typeof i !== 'string' || !UUID.test(i))) errs.push('Hay un cargador inválido.');
  if (new Set(ids).size !== ids.length) errs.push('Un cargador está repetido.');
  if (ids.length > CARGADORES_MAX) errs.push(`Máximo ${CARGADORES_MAX} cargadores por carga.`);
  return errs;
}

/** Suma por concepto, redondeada a centavos. */
export function totalesPorConcepto(items: Pick<PagoViaje, 'concept' | 'amount'>[]): Record<ConceptoPago, number> {
  const t: Record<ConceptoPago, number> = { comision: 0, viatico: 0, maniobra_carga: 0 };
  for (const i of items) t[i.concept] = Math.round((t[i.concept] + Number(i.amount || 0)) * 100) / 100;
  return t;
}

// ── `[EMB.43]` La catorcena: el corte de pago de Logística ─────────────────────────────────────
//
// Vivía en `libs/finance/.../trip-pay.logic.ts`; se muda aquí porque ahora la usan DOS pantallas
// (Logística › Pagos de viaje y Finanzas › Comisiones de logística) y el servidor. Una regla de dos
// pantallas vive en el contrato una sola vez.
//
// El corte es CATORCENAL de jueves a miércoles, anclado en el jueves 1-ene-2026 (el calendario que
// ya siembra `logistics_baseline.js`). Se paga el viernes siguiente.

const ANCLA_CORTE = Date.UTC(2026, 0, 1); // jueves 1-ene-2026
const DIA_MS = 86_400_000;
const isoDia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface Corte {
  desde: string; // jueves
  hasta: string; // miércoles
  pago: string;  // viernes
}

export function esFecha(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
}

/** El corte de 14 días que contiene `fecha` (YYYY-MM-DD). */
export function corteDe(fecha: string): Corte {
  const t = Date.parse(fecha + 'T00:00:00Z');
  if (Number.isNaN(t)) throw new Error(`fecha inválida: ${fecha}`);
  const n = Math.floor((t - ANCLA_CORTE) / (14 * DIA_MS));
  const desde = ANCLA_CORTE + n * 14 * DIA_MS;
  return { desde: isoDia(desde), hasta: isoDia(desde + 13 * DIA_MS), pago: isoDia(desde + 15 * DIA_MS) };
}

/** El último corte que ya cerró (el que se paga ahora) visto desde `hoy`. */
export function corteAPagar(hoy: string): Corte {
  const actual = corteDe(hoy);
  return corteDe(isoDia(Date.parse(actual.desde + 'T00:00:00Z') - DIA_MS));
}

/** El corte vecino: `-1` el anterior, `+1` el siguiente. */
export function corteVecino(c: Pick<Corte, 'desde'>, paso: -1 | 1): Corte {
  return corteDe(isoDia(Date.parse(c.desde + 'T00:00:00Z') + paso * 14 * DIA_MS));
}

/** Lo que una persona cobra en el corte (`GET /finance/trip-pay/corte`). */
export interface ResumenPersona {
  driver_id: string;
  persona: string;
  roles: string[];
  viajes: number;
  cargas: number;
  liberado: Record<ConceptoPago, number>;
  liberado_total: number;
  retenido_total: number;
  retenidos: number;
  en_vale_total: number;
  vales: string[];
}

/** `GET /finance/trip-pay/corte` */
export interface CorteDeLogistica {
  corte: Corte;
  personas: ResumenPersona[];
  totales: { liberado: number; retenido: number; en_vale: number };
}

/** `GET /finance/trip-pay/personas/:driverId` */
export interface DetallePersona {
  corte: Corte;
  driver_id: string;
  persona: string;
  pagables: PagoViaje[];
  retenidos: PagoViaje[];
  en_vale: PagoViaje[];
}

/** `POST /finance/trip-pay/vales` */
export interface ValeCreado {
  id: string;
  importe: number;
  renglones: number;
  persona: string;
}

// ── `[EMB.43]` La bandeja «Por completar»: los viajes de Kepler y lo que les falta ─────────────
//
// El viaje lo trae Kepler (la guía `c86`); la Suite sólo guarda lo que Kepler no sabe: quién más
// fue (ayudantes), el horario y quién cargó. Esta bandeja dice, viaje por viaje, qué falta para
// que se pueda pagar. Las guías de puras cargas a camión de ruta quedan fuera: no pagan comisión
// ni viático, y la carga a ruta no paga por caja (decisión de Edgar, 2026-10-24).

/**
 * Lo que le falta a un viaje para repartirse, en el orden en que se captura. `[EMB.47]` Ya no hay
 * «tomar»: la hoja de la Suite se crea sola al capturar al chofer o a los cargadores.
 */
export type FaltaDelViaje = 'chofer' | 'horario' | 'cargadores';

export const FALTA_LABEL: Record<FaltaDelViaje, string> = {
  chofer: 'Falta el chofer',
  horario: 'Falta el horario',
  cargadores: 'Falta quién cargó',
};

/** Tipo de una parada de Kepler, por su serie y el código de destino (`kdm1.c10`). */
export type TipoParadaKepler = 'cliente' | 'traspaso' | 'carga_ruta';

/**
 * Serie 1 = entrega a cliente. Serie 2: `TI###` = traspaso a sucursal; `RUTA nn` / `RD 5xx` = carga
 * a camión de ruta. Medido 8–21 oct 2026: 593 paradas serie 1; serie 2 = 638 `TI`, 69 `RUTA`, 54 `RD`.
 * Es la misma regla que `analytics.erp_shipment_stop_closure`.
 */
export function tipoDeParadaKepler(serie: number | string, codigoDestino: string | null | undefined): TipoParadaKepler {
  if (Number(serie) === 1) return 'cliente';
  return /^\s*(RUTA|RD)/i.test(codigoDestino ?? '') ? 'carga_ruta' : 'traspaso';
}

/** Tipo del viaje según sus paradas que SÍ pagan (sin las cargas a ruta). `null` = ninguna paga. */
export type TipoViajePago = 'traspaso' | 'cliente' | 'mixto';
export function tipoDelViaje(tipos: TipoParadaKepler[]): TipoViajePago | null {
  const pagan = new Set(tipos.filter((t) => t !== 'carga_ruta'));
  if (!pagan.size) return null;
  return pagan.size > 1 ? 'mixto' : ([...pagan][0] as TipoViajePago);
}

export const TIPO_VIAJE_LABEL: Record<TipoViajePago, string> = {
  traspaso: 'Traspaso',
  cliente: 'Cliente',
  mixto: 'Traspaso y cliente',
};

/** Lo que la Suite sabe de un viaje (su hoja, su guía y sus cargadores). `null` = no se ha tomado. */
export interface ViajeEnLaSuite {
  shipment_id: string;
  guide_id: string | null;
  driver_id: string | null;
  departure_time: string | null;
  arrival_time: string | null;
  cargadores: number;
}

/**
 * Qué le falta al viaje, en el orden en que se captura. Vacío = completo: ya se sabe cuánto le toca
 * a cada quien. Es la misma regla que `pendientesDeLaGuia` (chofer y horario).
 *
 * `[EMB.SIN-TRIPULACION]` El chofer es el de la guía: el que escribió Kepler no cuenta, porque la
 * tripulación la pone Logística. Sin guía, o con la guía sin chofer, el chofer falta.
 */
export function faltasDelViaje(suite: ViajeEnLaSuite | null): FaltaDelViaje[] {
  if (!suite) return ['chofer', 'horario', 'cargadores'];
  const f: FaltaDelViaje[] = [];
  if (!suite.driver_id) f.push('chofer');
  if (!suite.departure_time || !suite.arrival_time) f.push('horario');
  if (!(suite.cargadores > 0)) f.push('cargadores');
  return f;
}

/** Un viaje de Kepler con lo que la Suite sabe de él (base de `OperacionDelReporte`). */
export interface ViajePorCompletar {
  sucursal: string;
  guia: string;
  fecha: string;
  paradas: number;
  /** Nombres de los destinos que pagan, separados por « · ». */
  destinos: string;
  tipo: TipoViajePago;
  chofer_kepler: string | null;
  importe: number;
  shipment_id: string | null;
  shipment_folio: string | null;
  guide_id: string | null;
  driver_id: string | null;
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, en orden. Omitido = ninguno (un reporte anterior no lo trae). */
  extra_helper_ids?: string[];
  departure_time: string | null;
  arrival_time: string | null;
  overnight: boolean;
  cargadores: number;
  faltan: FaltaDelViaje[];
}

/**
 * `[EMB.MAS-AYUDANTES]` Quiénes van en el viaje, en orden: el chofer de la guía, los ayudantes 1 y 2 y
 * los extra (del 3 en adelante). Sin vacíos ni repetidos. Es la lista con que se revisa que nadie vaya en
 * dos viajes a la vez (`[CML.P5]`); el chofer que escribió Kepler no cuenta `[EMB.SIN-TRIPULACION]`.
 */
export function tripulacionDelViaje(
  v: Pick<ViajePorCompletar, 'driver_id' | 'helper1_id' | 'helper2_id' | 'extra_helper_ids'>,
): string[] {
  const ids = [v.driver_id, v.helper1_id, v.helper2_id, ...(v.extra_helper_ids ?? [])];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** Una persona del padrón de Logística, para elegir chofer, ayudantes y cargadores. */
export interface PersonaDelPadron {
  id: string;
  full_name: string;
  roles: string[];
}

// ── [EMB.47] El reporte de reparto: cuánto le toca a cada quien de cada operación ─────────────
//
// Pedido del usuario (2026-10-24): «la finalidad del módulo es sacar los gastos y la repartición…
// sabemos cuántas cajas, cuántos procesos. Sólo necesitamos decirles cuánto les toca de cada
// operación… y generarlo a forma de reporte para que ellos hagan sus solicitudes de gasto». Con
// eso salen el cierre de paradas y el vale: el gasto se pide en Kepler (X-A-15) con este reporte.
//
// Lo único que Kepler NO sabe es quién fue (medido en Oficinas, 14 días: el chofer viene en 58 de
// 103 guías; los ayudantes, nunca). Eso es lo único que se captura.

export type ConceptoDelReparto = 'comision' | 'viatico' | 'carga' | 'descarga';
export type RolDelReparto = 'chofer' | 'ayudante' | 'cargador';

export const ROL_LABEL: Record<RolDelReparto, string> = { chofer: 'Chofer', ayudante: 'Ayudante', cargador: 'Cargador' };
export const CONCEPTO_DEL_REPARTO_LABEL: Record<ConceptoDelReparto, string> = {
  comision: 'Comisión', viatico: 'Viático', carga: 'Carga', descarga: 'Descarga',
};

export interface ConceptoKepler { codigo: string; nombre: string }

/**
 * El concepto de Kepler con que se pide el gasto, por tipo de viaje. Medido en los X-A-10 de
 * Logística de 90 días (`kdm6.c12` / `c9`, al 2026-10-24): traspaso → 054 (384 renglones) + 027
 * (336); cliente → 075 (155) + 128 (142). La carga por caja va a 054 en los dos: decisión del
 * usuario del 2026-10-24. Un viaje mixto (4 de 314 guías del 8 al 21 de octubre) se pide como
 * traspaso.
 */
export const CONCEPTO_DEL_REPARTO: Record<'traspaso' | 'cliente', Record<ConceptoDelReparto, ConceptoKepler>> = {
  traspaso: {
    comision: { codigo: '054', nombre: 'COMISION ARRASTRE MERCANCIA' },
    viatico: { codigo: '027', nombre: 'VIATICOS TRASPASO DE MERCANCIA' },
    carga: { codigo: '054', nombre: 'COMISION ARRASTRE MERCANCIA' },
    // [CML.D] La descarga es maniobra, como la carga: al mismo concepto de Kepler.
    descarga: { codigo: '054', nombre: 'COMISION ARRASTRE MERCANCIA' },
  },
  cliente: {
    comision: { codigo: '075', nombre: 'COMISIONES LOGISTICAS TLMKT' },
    viatico: { codigo: '128', nombre: 'VIATICOS ENTREGA CLIENTES' },
    carga: { codigo: '054', nombre: 'COMISION ARRASTRE MERCANCIA' },
    descarga: { codigo: '054', nombre: 'COMISION ARRASTRE MERCANCIA' },
  },
};

export function conceptoDelReparto(tipo: TipoViajePago, concepto: ConceptoDelReparto): ConceptoKepler {
  return CONCEPTO_DEL_REPARTO[tipo === 'cliente' ? 'cliente' : 'traspaso'][concepto];
}

/**
 * De dónde sale un renglón. `captura`: de lo que alguien guardó (la guía completa, los cargadores).
 * `kepler` `[EMB.48]`: la comisión por la tarifa de la ruta para el chofer que la guía ya tiene,
 * antes de que se capture el horario — es el MISMO monto que dará la guía al completarse (misma
 * regla). `[EMB.SIN-TRIPULACION]` El chofer que escribió Kepler ya no recibe este renglón: la
 * tripulación la pone Logística (la fuente conserva su nombre `kepler` por compatibilidad).
 *
 * `[CML.K]` Un renglón `kepler` es **por cerrar**: el viaje todavía no se cierra (falta la tripulación o
 * el horario) y sólo se paga lo que regresó (T2). Se muestra para que se sepa cuánto falta, pero NO
 * cuenta como repartido ni entra al total a pedir (`totalesDelReparto`, `solicitudesDelReporte`).
 */
export type FuenteDelRenglon = 'captura' | 'kepler' | 'retenido';

/** `[CML.K]` Un renglón por cerrar: el viaje no se ha cerrado y todavía no se paga. */
export const esPorCerrar = (r: Pick<RenglonDelReparto, 'fuente'>): boolean => r.fuente === 'kepler';
/** `[CML.3]` Un renglón retenido: el viaje se cerró pero no cuadró (o espera su entrada en destino). */
export const esRetenido = (r: Pick<RenglonDelReparto, 'fuente'>): boolean => r.fuente === 'retenido';
/** Lo que se ve pero NO se pide: por cerrar o retenido. */
export const noSePide = (r: Pick<RenglonDelReparto, 'fuente'>): boolean => esPorCerrar(r) || esRetenido(r);

/**
 * `[CML.K]` Los dos totales de una operación: `repartido` = lo de viajes cerrados (y la carga ya
 * registrada), que es lo que se paga; `por_cerrar` = la comisión que ya se sabe pero espera el cierre.
 */
export function totalesDelReparto(renglones: ReadonlyArray<Pick<RenglonDelReparto, 'fuente' | 'importe'>>): { repartido: number; por_cerrar: number; retenido: number } {
  let rep = 0;
  let pc = 0;
  let ret = 0;
  for (const r of renglones) {
    if (esPorCerrar(r)) pc += centavos(r.importe);
    else if (esRetenido(r)) ret += centavos(r.importe);
    else rep += centavos(r.importe);
  }
  return { repartido: rep / 100, por_cerrar: pc / 100, retenido: ret / 100 };
}

// ── [CML.3] Se paga sólo lo que regresó Y cuadró ─────────────────────────────────────────────────
// Decidido por el jefe de Logística (2026-11-27): un traspaso con faltante o sobrante retiene TODO el
// viaje hasta que se aclare; la entrada en destino (U-A-50) se espera 9 días y después el viaje va a
// la bandeja para seguirlo a mano; la entrega a cliente cuenta como hoy (lo que registra Logística),
// así que no retiene. Un viaje liberado con motivo se paga.

/** `[CML.3]` Días que se espera la entrada en destino antes de mandar el viaje a la bandeja. */
export const DIAS_ESPERA_ENTRADA = 9;

export type MotivoRetencion = 'diferencia' | 'destino_desconocido' | 'sin_entrada' | 'esperando_entrada' | 'traslape';

export const MOTIVO_RETENCION_LABEL: Record<MotivoRetencion, string> = {
  traslape: 'En dos viajes a la misma hora',
  diferencia: 'Llegó con diferencia',
  destino_desconocido: 'Destino desconocido',
  sin_entrada: 'Sin entrada en destino',
  esperando_entrada: 'Esperando entrada en destino',
};

/** `[CML.3]` Por qué un viaje cerrado no se paga todavía. `en_bandeja` = pide que alguien lo revise. */
export interface RetencionDelViaje {
  motivo: MotivoRetencion;
  en_bandeja: boolean;
  /** En llano, con los folios («Traspaso 0001153: faltante de $120.00»). */
  detalle: string;
}

/** Un documento del viaje con el cierre que le da Kepler (`analytics.erp_shipment_stop_closure`). */
export interface CierreDeDocumento {
  folio: string;
  tipo_parada: string | null;
  cierre: string | null;
  diferencia: number | null;
}

/**
 * `[CML.3]` La regla, en un solo lugar: `null` = se paga. Sólo miran los traspasos; la entrega a
 * cliente no retiene (decisión 6). `fecha` y `hoy` van como `YYYY-MM-DD`.
 */
export function retencionDelViaje(docs: ReadonlyArray<CierreDeDocumento>, fecha: string, hoy: string): RetencionDelViaje | null {
  const tr = docs.filter((d) => d.tipo_parada === 'traspaso');
  const peso = (n: number) => Math.abs(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
  const dif = tr.filter((d) => d.cierre === 'faltante' || d.cierre === 'sobrante');
  if (dif.length) {
    return {
      motivo: 'diferencia', en_bandeja: true,
      detalle: dif.map((d) => `Traspaso ${d.folio}: ${d.cierre}${d.diferencia != null ? ` de ${peso(d.diferencia)}` : ''}`).join(' · '),
    };
  }
  const desconocido = tr.filter((d) => d.cierre === 'destino_desconocido');
  if (desconocido.length) {
    return { motivo: 'destino_desconocido', en_bandeja: true, detalle: `Traspaso ${desconocido.map((d) => d.folio).join(', ')}: no se sabe a qué sucursal llegó.` };
  }
  const pend = tr.filter((d) => d.cierre === 'pendiente');
  if (pend.length) {
    const dias = Math.floor((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${fecha}T12:00:00Z`)) / 86_400_000);
    const folios = pend.map((d) => d.folio).join(', ');
    return dias > DIAS_ESPERA_ENTRADA
      ? { motivo: 'sin_entrada', en_bandeja: true, detalle: `Traspaso ${folios}: sin entrada en destino después de ${DIAS_ESPERA_ENTRADA} días.` }
      : { motivo: 'esperando_entrada', en_bandeja: false, detalle: `Traspaso ${folios}: esperando la entrada en destino (día ${Math.max(dias, 0)} de ${DIAS_ESPERA_ENTRADA}).` };
  }
  return null;
}

// ── [CML.P5] Una persona no puede ir en dos viajes a la misma hora ───────────────────────────────
// Autorizado por Edgar (2026-12-18, ficha «qué le falta al calculador»). En las hojas de nov-2026, el
// mismo chofer cobró dos y hasta cinco notas con la misma salida y llegada. Si dos viajes de la misma
// persona se cruzan en el tiempo y nadie los ligó como el MISMO viaje, los dos se retienen hasta que
// el coordinador los ligue o los libere con motivo. Sin horario no se puede medir: no retiene.

/** Lo que la regla necesita de cada operación. `salida`/`llegada` como `HH:MM`; `fecha` como `YYYY-MM-DD`. */
export interface VentanaDelViaje {
  clave: string;
  guia: string;
  fecha: string;
  salida: string | null;
  llegada: string | null;
  /** Regresó al día siguiente. */
  overnight: boolean;
  personas: ReadonlyArray<{ id: string; nombre: string }>;
  /** Claves que el coordinador confirmó como el mismo viaje (`consolidarMismoViaje`). */
  mismo_viaje: ReadonlyArray<string>;
}

const minutosDe = (hhmm: string | null): number | null => {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Inicio y fin del viaje en minutos absolutos, o `null` si falta el horario o la fecha. */
function intervaloDe(v: VentanaDelViaje): [number, number] | null {
  const dia = Date.parse(`${v.fecha}T00:00:00Z`);
  const ini = minutosDe(v.salida);
  const fin = minutosDe(v.llegada);
  if (Number.isNaN(dia) || ini == null || fin == null) return null;
  const base = Math.round(dia / 60_000);
  // Llegada antes (o igual) que la salida = regresó al otro día, aunque no lo hayan marcado.
  const fin2 = v.overnight || fin <= ini ? fin + 1440 : fin;
  return [base + ini, base + fin2];
}

/**
 * `[CML.P5]` La regla, en un solo lugar: devuelve, por clave, la retención de los viajes que se
 * cruzan con otro de la misma persona. Tocarse en el borde (uno llega 14:00 y el otro sale 14:00) no
 * es cruce. Los viajes ligados como el mismo viaje no cuentan entre sí.
 */
export function traslapesDeTripulacion(viajes: ReadonlyArray<VentanaDelViaje>): Map<string, RetencionDelViaje> {
  const porPersona = new Map<string, Array<{ v: VentanaDelViaje; nombre: string; t: [number, number] }>>();
  for (const v of viajes) {
    const t = intervaloDe(v);
    if (!t) continue;
    for (const p of v.personas) {
      if (!p.id) continue;
      const l = porPersona.get(p.id) ?? [];
      if (!l.some((x) => x.v.clave === v.clave)) l.push({ v, nombre: p.nombre, t });
      porPersona.set(p.id, l);
    }
  }
  const avisos = new Map<string, string[]>();
  const anota = (clave: string, texto: string) => {
    const l = avisos.get(clave) ?? [];
    if (!l.includes(texto)) l.push(texto);
    avisos.set(clave, l);
  };
  for (const lista of porPersona.values()) {
    for (let i = 0; i < lista.length; i++) {
      for (let j = i + 1; j < lista.length; j++) {
        const a = lista[i];
        const b = lista[j];
        if (a.v.mismo_viaje.includes(b.v.clave) || b.v.mismo_viaje.includes(a.v.clave)) continue;
        if (!(a.t[0] < b.t[1] && b.t[0] < a.t[1])) continue;
        anota(a.v.clave, `${a.nombre} también va en la guía ${b.v.guia} (${b.v.salida?.slice(0, 5)}–${b.v.llegada?.slice(0, 5)})`);
        anota(b.v.clave, `${b.nombre} también va en la guía ${a.v.guia} (${a.v.salida?.slice(0, 5)}–${a.v.llegada?.slice(0, 5)})`);
      }
    }
  }
  const out = new Map<string, RetencionDelViaje>();
  for (const [clave, l] of avisos) {
    out.set(clave, {
      motivo: 'traslape', en_bandeja: true,
      detalle: `${l.join(' · ')}. Lígalos como el mismo viaje o libéralo con motivo.`,
    });
  }
  return out;
}

/** Lo que le toca a UNA persona de UNA operación por UN concepto. */
export interface RenglonDelReparto {
  persona_id: string;
  persona: string;
  rol: RolDelReparto;
  concepto: ConceptoDelReparto;
  codigo: string;
  nombre_concepto: string;
  importe: number;
  fuente: FuenteDelRenglon;
  /** `[EMB.51]` Cómo salió el importe, en llano («Tarifa de la ruta MORELIA: $180.00 al chofer»). */
  calculo: string;
}

/**
 * `[EMB.48]` La comisión que paga la ruta del viaje, por persona: la de MAYOR tarifa entre sus
 * rutas (`comisionSugerida`, la misma regla con que se completa la guía). `null` = ninguna ruta del
 * viaje tiene tarifa: se dice cuáles, no se pinta $0.
 */
export interface ComisionDeRuta {
  chofer: number | null;
  ayudante: number | null;
  /** La ruta cuya tarifa se usó. */
  ruta: string | null;
  /** Rutas del viaje sin tarifa en el catálogo. */
  sin_tarifa: string[];
}

/**
 * `[EMB.48]` Productos que viajan en una guía pero NO se cargan: el tiempo aire (SKU 00022) es saldo
 * de recarga, no mercancía. Medido 2026-10-26: 7 de 85 guías de la catorcena llevan SÓLO tiempo aire
 * (1,025 «piezas» a $0.81 a cada sucursal) y salían como operaciones de 0 cajas por pagar.
 */
export const SKUS_SIN_CARGA: readonly string[] = ['00022'];

// ── [EMB.53] La solicitud de gasto como la captura Kepler (X-A-15) ─────────────────────────────
//
// Edgar (2026-10-26): «hagamos un formato para que pasen sus comisiones a solicitudes de gastos para
// que se les pague». Medido en las X-A-15 de Logística de 90 días (sólo lectura, prod):
//  · proveedor SIEMPRE `GNFC002` «COMISION Y VIATICOS LOGISTICA», área FINANZAS (la pide Leonardo);
//  · la cuenta va por concepto: 054 y 027 → 514-001 (429 y 374 renglones); 075 y 128 → 602-015
//    (193 y 165; 2 en blanco);
//  · cada renglón lleva el centro de costo del PISO de la sucursal destino (1-01-40-00 = 8 Esquinas).

/** El proveedor y el área con que Logística pide sus comisiones y viáticos en Kepler. */
export const PROVEEDOR_DE_LA_SOLICITUD = { codigo: 'GNFC002', nombre: 'COMISION Y VIATICOS LOGISTICA', area: 'FINANZAS', moneda: 'PESOS' } as const;

/** La cuenta contable de cada concepto (`kdm6.c8`), medida en las X-A-15 de Logística. */
export const CUENTA_DEL_CONCEPTO: Readonly<Record<string, string>> = { '054': '514-001', '027': '514-001', '075': '602-015', '128': '602-015' };

/**
 * `[EMB.54]` En dos plazas Logística carga todo al centro de UNA sucursal. Medido en las X-A-15 de
 * Logística de mar–oct 2026 (conceptos 054 y 027, 1,147 renglones, sólo lectura en prod):
 *  · Morelia: 305 renglones a Morelia Abastos (1-02-30-00) y CERO a Morelia Madero (1-02-32-00),
 *    aunque CEDIS mandó 34 guías sólo a Madero entre el 30-jul y el 21-oct;
 *  · Zamora: 337 a Canindo (1-03-50-00) y 2 a Zamora Centro (1-03-54-00), con 44 guías de CEDIS a
 *    Zamora Centro en el mismo periodo.
 * Un viaje a Madero va al centro de Abastos y uno a Zamora Centro al de Canindo; un viaje a las dos
 * sucursales de la misma plaza es UN destino, no «varios». Clave = sucursal destino; valor = la
 * sucursal cuyo centro se carga.
 */
export const SUCURSAL_QUE_PAGA_EL_CENTRO: Readonly<Record<string, string>> = {
  '07': '08', // Morelia Madero → Morelia Abastos
  '05': '06', // Zamora Centro → Canindo
};

/** Un centro de costo del catálogo de Kepler (`kdc3`). */
export interface CentroDeCosto {
  codigo: string;
  nombre: string;
}

/** Por qué una operación no tiene centro de costo derivado. */
export type SinCentro = 'cliente' | 'varios_destinos' | 'sin_catalogo';

export const SIN_CENTRO_LABEL: Record<SinCentro, string> = {
  cliente: 'Entrega a cliente: el centro se elige al capturar',
  varios_destinos: 'Varios destinos: se reparte al capturar',
  sin_catalogo: 'El destino no tiene centro de costo en Kepler',
};

/** Una operación del reporte: el viaje de Kepler, sus cajas y cómo se reparte. */
export interface OperacionDelReporte extends ViajePorCompletar {
  /** Cajas de las paradas que pagan (sin las cargas a ruta). `null` = Kepler no trae renglones. */
  cajas: number | null;
  /**
   * `[EMB.48]` Unidades que viajan en otra presentación (paquete, pieza, kilo) y NO pagan por caja.
   * Sin el tiempo aire. `null` = Kepler no trae renglones.
   */
  sueltos: number | null;
  /** `[EMB.48]` Lo que paga la ruta por persona, sepa o no quién fue. */
  comision_ruta: ComisionDeRuta;
  /**
   * `[EMB.48]` El chofer que trae Kepler, ya casado con el padrón activo por su clave. Sólo se muestra
   * `[EMB.SIN-TRIPULACION]`: no es el chofer de la guía ni recibe comisión, maniobra o sugerencia.
   */
  chofer_kepler_id: string | null;
  /** `[EMB.53]` El centro de costo al que va el gasto de esta operación (piso de la sucursal destino). */
  centro: CentroDeCosto | null;
  /** `[EMB.53]` Por qué no hay centro: se dice, no se adivina. */
  sin_centro: SinCentro | null;
  /** La tarifa por caja vigente ese día. `null` = no hay tarifa activa. */
  tarifa_por_caja: number | null;
  /** Lo que paga la carga (cajas × tarifa, o lo ya guardado). `null` = no se puede saber. */
  carga_total: number | null;
  cargador_ids: string[];
  renglones: RenglonDelReparto[];
  /** Σ de los renglones de viajes CERRADOS (y la carga registrada): lo que se paga. `[CML.K]` */
  repartido: number;
  /** `[CML.K]` Σ de los renglones por cerrar (comisión que ya se sabe, el viaje no se ha cerrado). Opcional. */
  por_cerrar?: number;
  /**
   * `[CML.C]` La mitad de la maniobra del chofer mientras nadie registra quién cargó. Va FUERA de
   * `renglones`: no se paga, no entra al vale ni a «Mi pago» del chofer; desaparece al registrar a los
   * cargadores. Null u omitido = no hay (ya se registró, o faltan el chofer, las cajas o la tarifa).
   */
  maniobra_por_registrar?: RenglonDelReparto | null;
  /** `[CML.3]` Σ de los renglones retenidos (viaje cerrado que no cuadró o espera su entrada). Opcional. */
  retenido?: number;
  /** `[CML.3]` Por qué no se paga todavía un viaje cerrado. Null u omitido = se paga. Opcional. */
  retencion?: RetencionDelViaje | null;
  /** `[CML.5]` Si alguien lo liberó de la bandeja: cuándo y por qué. Null u omitido = nunca. Opcional. */
  liberado?: { en: string; motivo: string } | null;
  /**
   * `[CML.T1]` Los ayudantes con los que el chofer de la guía fue en su último viaje ya capturado
   * (≤ 30 días antes); el que escribió Kepler no cuenta `[EMB.SIN-TRIPULACION]`. Sólo PRECARGA el
   * formulario: no se guarda nada hasta que alguien lo confirma.
   * `null` = no hay viaje previo capturado de ese chofer. Opcional: un reporte viejo no lo trae.
   */
  tripulacion_sugerida?: TripulacionSugerida | null;
  /**
   * `[CML.HV]` Cuándo se guardó la tripulación AL SALIR (ISO), sin horario todavía. `null` = nadie la
   * guardó por ese camino. Distingue «salió sin ayudantes» de «falta capturarla». Opcional.
   */
  tripulacion_guardada_en?: string | null;
  /**
   * `[CML.J]` Las otras guías (SUC|GUIA) que el coordinador confirmó como el MISMO viaje: en el grupo,
   * cada persona cobra la comisión mayor y un solo viático. Vacío u omitido = ninguna. Opcional.
   */
  mismo_viaje_confirmado?: string[];
  /** `[CML.J]` La liga que guardó ESTA guía (SUC|GUIA de la otra): sólo desde aquí se deshace. Opcional. */
  mismo_viaje_liga?: string | null;
  /** `[CML.K]` La última vez que se reabrió el viaje cerrado, y por qué. Null u omitido = nunca. Opcional. */
  reabierta?: { en: string; motivo: string } | null;
  /** `[CML.K]` Kilómetros recorridos según la hoja de viaje (`shipments.actual_km`). Null = no capturados. Opcional. */
  km?: number | null;
}

/** `[CML.K]` Mínimo de letras del motivo para reabrir un viaje cerrado: «error» no explica nada. */
export const MOTIVO_MINIMO_REABRIR = 10;

/** `[CML.T1]` De dónde sale la sugerencia: el viaje anterior del mismo chofer, ya capturado. */
export interface TripulacionSugerida {
  helper1_id: string | null;
  helper2_id: string | null;
  /** `[EMB.MAS-AYUDANTES]` Del ayudante 3 en adelante, los del mismo viaje anterior. Omitido = ninguno. */
  extra_helper_ids?: string[];
  /** Fecha del viaje del que se copió (YYYY-MM-DD). */
  fecha: string;
  /** Guía de Kepler de ese viaje, para que se pueda revisar. */
  guia: string | null;
}

/** `GET /logistics/trip-closure/reporte?desde&hasta&sucursal` */
export interface ReporteDePagos {
  corte: Corte;
  operaciones: OperacionDelReporte[];
  /** Guías del periodo que son SÓLO cargas a camión de ruta: no entran (se cuentan, no se esconden). */
  fuera_de_alcance: number;
  /** `[EMB.48]` Guías que sólo llevan tiempo aire: no son un viaje que cargar (se cuentan). */
  solo_tiempo_aire: number;
  /** El padrón activo, para elegir chofer, ayudantes y cargadores. */
  personas: PersonaDelPadron[];
  /** Cuándo se leyó (para la edad del dato). */
  leido_at: string;
}

/** Un renglón para capturar en la solicitud de Kepler: concepto × destino, sumado en la catorcena. */
export interface RenglonDeSolicitud {
  codigo: string;
  nombre_concepto: string;
  /** `[EMB.53]` La cuenta contable de Kepler para ese concepto (`kdm6.c8`). */
  cuenta: string | null;
  /** `[EMB.53]` Centro de costo del renglón; `null` con su motivo cuando no se puede derivar. */
  centro: CentroDeCosto | null;
  sin_centro: SinCentro | null;
  /** El nombre del centro, o los destinos de Kepler si no hay centro. */
  destino: string;
  operaciones: number;
  importe: number;
}

/** De dónde sale cada peso de la solicitud: una línea por operación y concepto. */
export interface DetalleDeSolicitud {
  fecha: string;
  sucursal: string;
  guia: string;
  destino: string;
  rol: RolDelReparto;
  concepto: ConceptoDelReparto;
  codigo: string;
  importe: number;
  fuente: FuenteDelRenglon;
  calculo: string;
}

/** Lo que una persona pide en la catorcena. */
export interface SolicitudDePersona {
  persona_id: string;
  persona: string;
  roles: RolDelReparto[];
  operaciones: number;
  /** `[CML.D]` `descarga` sólo aparece si la persona tiene descarga (opcional: la forma de antes no cambia). */
  por_concepto: Record<Exclude<ConceptoDelReparto, 'descarga'>, number> & { descarga?: number };
  /** Lo que se pide: sólo viajes cerrados (y carga registrada). */
  total: number;
  /** `[CML.K]` Lo que le tocaría por viajes que todavía no se cierran: no se pide. Opcional. */
  por_cerrar?: number;
  /** `[CML.C]` Su mitad de la maniobra de viajes donde nadie ha registrado quién cargó: no se pide. Opcional. */
  maniobra_por_registrar?: number;
  /** `[CML.3]` Lo de viajes cerrados que no cuadraron (o esperan su entrada): no se pide. Opcional. */
  retenido?: number;
  renglones: RenglonDeSolicitud[];
  detalle: DetalleDeSolicitud[];
}

/** Pesos redondeados al centavo. */
const alCentavo = (n: number): number => centavos(n) / 100;

/**
 * Las solicitudes de la catorcena, una por persona, armadas de los renglones de las operaciones.
 * Se agrupa por concepto de Kepler y destino porque así se captura el gasto: un renglón por
 * concepto y centro de costo (medido en los X-A-10 de octubre: 5 a 16 renglones por persona).
 */
export function solicitudesDelReporte(operaciones: OperacionDelReporte[]): SolicitudDePersona[] {
  const porPersona = new Map<string, SolicitudDePersona & { _ops: Set<string>; _renglon: Map<string, RenglonDeSolicitud & { _ops: Set<string> }> }>();
  for (const op of operaciones) {
    const llaveOp = `${op.sucursal}|${op.guia}`;
    // [EMB.53] Con centro de costo, el renglón es el del centro (como se captura en Kepler): dos
    // nombres de destino del mismo piso («TRASPASO 8 ESQUINAS», «SUCURSAL 8 ESQUINAS») van juntos.
    const destino = op.centro ? op.centro.nombre : op.destinos || '—';
    const llaveCentro = op.centro ? `c:${op.centro.codigo}` : `d:${destino}`;
    const maniobra = op.maniobra_por_registrar ?? null;
    for (const r of maniobra ? [...op.renglones, maniobra] : op.renglones) {
      if (!(r.importe > 0)) continue;
      const porCerrar = esPorCerrar(r);
      const retenido = esRetenido(r);
      let s = porPersona.get(r.persona_id);
      if (!s) {
        s = {
          persona_id: r.persona_id, persona: r.persona, roles: [], operaciones: 0,
          por_concepto: { comision: 0, viatico: 0, carga: 0 }, total: 0, por_cerrar: 0, retenido: 0, renglones: [], detalle: [],
          _ops: new Set(), _renglon: new Map(),
        };
        porPersona.set(r.persona_id, s);
      }
      if (!s.roles.includes(r.rol)) s.roles.push(r.rol);
      s._ops.add(llaveOp);
      // [CML.K] Lo de un viaje sin cerrar se dice, pero no se pide (sólo se paga lo que regresó).
      if (porCerrar || retenido) {
        if (r === maniobra) s.maniobra_por_registrar = alCentavo((s.maniobra_por_registrar ?? 0) + r.importe);
        else if (porCerrar) s.por_cerrar = alCentavo((s.por_cerrar ?? 0) + r.importe);
        else s.retenido = alCentavo((s.retenido ?? 0) + r.importe);
        s.detalle.push({
          fecha: op.fecha, sucursal: op.sucursal, guia: op.guia, destino, rol: r.rol,
          concepto: r.concepto, codigo: r.codigo, importe: r.importe, fuente: r.fuente, calculo: r.calculo,
        });
        continue;
      }
      if (r.concepto === 'descarga') s.por_concepto.descarga = alCentavo((s.por_concepto.descarga ?? 0) + r.importe);
      else s.por_concepto[r.concepto] = alCentavo(s.por_concepto[r.concepto] + r.importe);
      s.total = alCentavo(s.total + r.importe);
      const k = `${r.codigo}|${llaveCentro}`;
      let rs = s._renglon.get(k);
      if (!rs) {
        rs = {
          codigo: r.codigo, nombre_concepto: r.nombre_concepto, cuenta: CUENTA_DEL_CONCEPTO[r.codigo] ?? null,
          centro: op.centro, sin_centro: op.sin_centro, destino, operaciones: 0, importe: 0, _ops: new Set(),
        };
        s._renglon.set(k, rs);
      }
      rs._ops.add(llaveOp);
      rs.importe = alCentavo(rs.importe + r.importe);
      s.detalle.push({
        fecha: op.fecha, sucursal: op.sucursal, guia: op.guia, destino, rol: r.rol,
        concepto: r.concepto, codigo: r.codigo, importe: r.importe, fuente: r.fuente, calculo: r.calculo,
      });
    }
  }
  return [...porPersona.values()]
    .map(({ _ops, _renglon, ...s }) => ({
      ...s,
      operaciones: _ops.size,
      renglones: [..._renglon.values()]
        .map(({ _ops: ops, ...r }) => ({ ...r, operaciones: ops.size }))
        .sort((a, b) => a.codigo.localeCompare(b.codigo) || a.destino.localeCompare(b.destino)),
      detalle: s.detalle.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.guia.localeCompare(b.guia)),
    }))
    .sort((a, b) => a.persona.localeCompare(b.persona, 'es'));
}

// ── [CML.P] El pago de la catorcena: por pagar → en vale → pagado ──────────────────────────────
//
// El vale sale de la MISMA solicitud que ve la pantalla «Por persona» (`solicitudesDelReporte`):
// sin lo «por cerrar» y con el mismo viaje ya juntado. ⛔ No de `logistics.v_trip_pay_items` (el vale
// de EMB.29): esa vista no junta el mismo viaje y pagaría doble (D1).
//
// Cada peso del vale se amarra en `finance.trip_pay_lines` por (origen, id, persona, concepto): su
// índice único impide meter el mismo viaje en dos vales. «Pagado» lo dice Kepler (el X-A-10 al
// acreedor de comisiones), no un clic.

/** Los conceptos de `finance.trip_pay_lines` (su CHECK). La carga se llama ahí `maniobra_carga`. */
export type ConceptoDelVale = 'comision' | 'viatico' | 'maniobra_carga';
export const CONCEPTO_DEL_VALE: Record<ConceptoDelReparto, ConceptoDelVale> = {
  // [CML.D] La descarga es maniobra: entra al vale como `maniobra_carga` (el CHECK de la tabla no
  // cambia), amarrada a la GUÍA y no al embarque, así que no choca con la carga de la misma persona.
  comision: 'comision', viatico: 'viatico', carga: 'maniobra_carga', descarga: 'maniobra_carga',
};

/** Un renglón que amarra el vale: qué viaje (o carga), qué concepto y cuánto. */
export interface LineaDelVale {
  /** Comisión y viático se amarran a la GUÍA; la carga, al EMBARQUE (se registra por embarque). */
  source: 'guia' | 'carga';
  source_id: string;
  concept: ConceptoDelVale;
  amount: number;
  shipment_id: string | null;
  sucursal: string;
  guia: string;
  fecha: string;
  rol: RolDelReparto;
}

/**
 * `[CML.P]` Los renglones del vale de una persona. Sólo lo que se pide (viaje cerrado); lo «por
 * cerrar» no entra. Un renglón sin guía ni embarque en la Suite no se puede amarrar: se devuelve
 * aparte para decirlo, nunca se mete sin llave (sería pagable dos veces).
 */
export function lineasDelVale(
  s: SolicitudDePersona,
  operaciones: Array<Pick<OperacionDelReporte, 'sucursal' | 'guia' | 'guide_id' | 'shipment_id'>>,
): { lineas: LineaDelVale[]; sin_llave: DetalleDeSolicitud[] } {
  const ops = new Map(operaciones.map((o) => [`${o.sucursal}|${o.guia}`, o]));
  const porLlave = new Map<string, LineaDelVale>();
  const sin_llave: DetalleDeSolicitud[] = [];
  for (const d of s.detalle) {
    if (noSePide(d) || !(d.importe > 0)) continue;
    const op = ops.get(`${d.sucursal}|${d.guia}`);
    const esCarga = d.concepto === 'carga';
    const source: LineaDelVale['source'] = esCarga ? 'carga' : 'guia';
    const source_id = esCarga ? op?.shipment_id ?? null : op?.guide_id ?? null;
    if (!source_id) { sin_llave.push(d); continue; }
    const concept = CONCEPTO_DEL_VALE[d.concepto];
    const k = `${source}|${source_id}|${concept}`;
    const previa = porLlave.get(k);
    if (previa) { previa.amount = alCentavo(previa.amount + d.importe); continue; }
    porLlave.set(k, {
      source, source_id, concept, amount: alCentavo(d.importe), shipment_id: op?.shipment_id ?? null,
      sucursal: d.sucursal, guia: d.guia, fecha: d.fecha, rol: d.rol,
    });
  }
  return { lineas: [...porLlave.values()], sin_llave };
}

/** La llave con que `finance.trip_pay_lines` impide pagar dos veces (sin el tenant). */
export const llaveDeLinea = (l: Pick<LineaDelVale, 'source' | 'source_id' | 'concept'>): string =>
  `${l.source}|${l.source_id}|${l.concept}`;

/**
 * `[CML.P]` El nombre como se casa con el X-A-10 de Kepler: mayúsculas, sin acentos ni signos,
 * espacios sencillos. ⚠️ SUPUESTO: Kepler escribe al beneficiario con el mismo nombre que el padrón.
 * Si no casa, la persona NO sale pagada (se dice «sin pago en Kepler»), nunca se adivina.
 */
export function nombreParaCasar(s: string | null | undefined): string {
  return String(s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase().replace(/[^A-Z0-9Ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
}

export type EstadoDelPago = 'por_pagar' | 'en_vale' | 'pagado' | 'sin_monto';
export const ESTADO_DEL_PAGO_LABEL: Record<EstadoDelPago, string> = {
  por_pagar: 'Por pagar', en_vale: 'En vale', pagado: 'Pagado en Kepler', sin_monto: 'Nada que pagar',
};

/** Un vale de Gastos de la catorcena (estado de Gastos: recibida → validada/aprobada, o rechazada). */
export interface ValeDeLaCatorcena {
  id: string;
  status: string;
  importe: number;
  creado_at: string;
  /** El X-A-15 con que se casó en Gastos; `null` = todavía sin casar. */
  folio_solicitud: string | null;
}

/** Un pago que Kepler ya registró (X-A-10 al acreedor de comisiones de Logística). */
export interface PagoEnKepler {
  sucursal: string;
  folio: string;
  fecha: string;
  importe: number;
  beneficiario: string;
}

export interface PagoDePersona {
  persona_id: string;
  persona: string;
  /** Lo que pide en la catorcena (viajes cerrados). */
  a_pagar: number;
  /** De eso, cuánto ya está amarrado en un vale que no se rechazó. */
  en_vale: number;
  /** Lo que falta meter a un vale. */
  falta_en_vale: number;
  vales: ValeDeLaCatorcena[];
  pagos_kepler: PagoEnKepler[];
  /** Pagado en Kepler − a pagar; `null` si Kepler no tiene pago de esta persona. */
  diferencia: number | null;
  estado: EstadoDelPago;
}

/** `[CML.P]` `POST /logistics/trip-closure/vales`. */
export interface CrearValeBody {
  persona_id: string;
  desde: string;
  hasta: string;
}

export interface PagosDeLaCatorcena {
  corte: Corte;
  personas: PagoDePersona[];
  /** Pagos de Kepler a nombres que la Suite no calculó (se dicen, no se esconden). */
  pagados_sin_calculo: PagoEnKepler[];
  /** Si se pudo leer Kepler. `false` = nadie sale «pagado» porque no se midió, no porque no se pagó. */
  kepler_medido: boolean;
  leido_at: string;
}

/**
 * `[CML.P]` El estado del pago de una persona. Kepler manda: si ya pagó, está pagado (aunque el
 * importe difiera: la diferencia se muestra). Si no, «en vale» sólo cuando TODO lo que pide ya está
 * amarrado; con algo afuera sigue «por pagar».
 */
export function estadoDelPago(a_pagar: number, en_vale: number, pagos_kepler: number): EstadoDelPago {
  if (pagos_kepler > 0) return 'pagado';
  if (!(a_pagar > 0)) return 'sin_monto';
  if (en_vale > 0 && centavos(a_pagar) - centavos(en_vale) <= 0) return 'en_vale';
  return 'por_pagar';
}

// ── [EMB.50] El desglose de una operación ─────────────────────────────────────────────────────
//
// Edgar (2026-10-26): «que se pueda desglosar el movimiento (cuántas cajas), quién hizo
// recepciones, etc.». Por documento de la guía: sus cajas (con la MISMA regla que el reporte:
// presentación capturada CJA/BTO, sin tiempo aire), quién surtió/checó/embarcó según Kepler, y en
// un traspaso su recepción en la sucursal destino (U-A-50) con quién la capturó.

/** Una persona según un catálogo de Kepler: `nombre` null = la clave no está (o es ambigua). */
export interface ResponsableKepler {
  codigo: string | null;
  nombre: string | null;
}

/** Un renglón del documento, en la presentación en que se CAPTURÓ (`kdm2.c54`/`c55`). */
export interface RenglonDelDocumento {
  linea: number | null;
  sku: string;
  producto: string | null;
  cantidad: number | null;
  presentacion: string | null;
  /** La cantidad, si la presentación es caja o bulto; si no, 0. */
  cajas: number;
  /** Tiempo aire y demás `SKUS_SIN_CARGA`: viaja, no se carga. */
  sin_carga: boolean;
}

export type EstadoRecepcion = 'cerrada' | 'faltante' | 'sobrante' | 'pendiente' | 'destino_desconocido';

export const ESTADO_RECEPCION_LABEL: Record<EstadoRecepcion, string> = {
  cerrada: 'Recibido completo',
  faltante: 'Llegó de menos',
  sobrante: 'Llegó de más',
  pendiente: 'Sin recepción en Kepler',
  destino_desconocido: 'Destino sin sucursal',
};

/** La entrada (`U-A-50`) con que la sucursal destino recibió un traspaso. */
export interface RecepcionDelTraspaso {
  sucursal: string | null;
  folio: string | null;
  fecha: string | null;
  /** Usuario de Kepler que la capturó (`kdm1.c67`). Es una CLAVE: Kepler no trae su nombre. */
  capturo: string | null;
  /** Recibido − embarcado, en pesos. */
  diferencia: number | null;
  estado: EstadoRecepcion;
}

export interface DocumentoDeLaOperacion {
  serie: number;
  folio: string;
  tipo: TipoParadaKepler;
  destino: string | null;
  /** Cajas y unidades sueltas del documento (0 si es una carga a ruta: no paga). */
  cajas: number;
  sueltos: number;
  surtio: ResponsableKepler;
  checo: ResponsableKepler;
  embarco: ResponsableKepler;
  /** Usuario de Kepler que capturó el embarque, y a qué hora. */
  capturo: string | null;
  hora_captura: string | null;
  /** Sólo en traspasos. */
  recepcion: RecepcionDelTraspaso | null;
  renglones: RenglonDelDocumento[];
}

/** `GET /logistics/trip-closure/operaciones/:sucursal/:guia/desglose` */
export interface DesgloseDeOperacion {
  sucursal: string;
  guia: string;
  documentos: DocumentoDeLaOperacion[];
  /** Σ de los documentos que pagan: cuadra con las cajas de la operación en el reporte. */
  cajas: number;
  sueltos: number;
  leido_at: string;
  /**
   * `[CML.H]` Salida y regreso de la unidad según su GPS (la regla de EMB.21). Sólo PRECARGA el
   * horario: no se guarda solo, y donde no hay GPS se dice por qué (nunca un horario inventado).
   */
  horario_gps?: HorarioGpsDeOperacion;
}

/** `[CML.H]` El viaje según el GPS, o el motivo (en una frase) de que no se pueda saber. */
export interface HorarioGpsDeOperacion {
  viaje: ViajeGps | null;
  motivo: string | null;
  /**
   * `[CML.J]` Otras guías que salieron en el MISMO viaje físico: la misma unidad con la misma salida
   * del GPS (D17). Sólo avisa, no cambia el pago. Vacío u omitido = ninguna. Opcional.
   */
  mismo_viaje?: GuiaDelMismoViaje[];
  /**
   * `[CML.J2]` Sin GPS: cuántas guías de la misma unidad capturó Kepler mientras el camión estaba
   * fuera, cuando fueron dos o más y por eso NO se sugiere ninguna (la clave de unidad la comparten
   * varios camiones). 0 u omitido = no aplica. Opcional.
   */
  mismo_viaje_omitidas?: number;
}

/** `[CML.J]` Una guía que viajó junto con la que se está viendo. */
export interface GuiaDelMismoViaje {
  sucursal: string;
  guia: string;
  /** Fecha de la guía en Kepler (YYYY-MM-DD). */
  fecha: string;
  /**
   * `[CML.J]` Cómo se supo: `gps` = misma salida según el GPS; `hoja` = sin GPS, Kepler la capturó
   * mientras el camión estaba fuera según la hoja de viaje. Omitido = `gps`. Opcional.
   */
  por?: 'gps' | 'hoja';
  /** `[CML.J]` Con `hoja`: la hora (HH:MM) en que Kepler capturó esa otra guía. Opcional. */
  hora_captura?: string | null;
}

// `[CML.P1]` La regla de la recolección con su documento; se reexporta por el mismo barril.
export * from './recoleccion.contract';
