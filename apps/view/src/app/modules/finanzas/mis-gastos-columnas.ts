/**
 * `[GX.65.5]` — **En qué columna va cada vale de «Mis gastos».**
 *
 * La regla, decidida por el usuario el 2026-10-03:
 *
 *  1 · **Solicitudes** — lo que todavía no pasa por «Revisado».
 *      Arriba (rojo, te toca): el vale que Kepler te asignó y falta tu evidencia · el devuelto.
 *      Abajo: enviado, espera «Revisado».
 *  2 · **Pendientes de comprobación** — el aprobado que todavía debe un papel: la factura de la
 *      prefactura/cotización (`provisional`, GX.54/55) o la evidencia del comprobable (GX.32).
 *      Arriba (rojo): te toca subirlo. Abajo: lo subiste y espera revisión.
 *  3 · **Expedientes** — validado: «Revisado» sin deber nada, y Kepler todavía no aplica su gasto.
 *
 * ⚠️ **Lo que NO decide la columna:** el gasto `XA1001` de Kepler ni la etapa de ejercicio. La
 * columna sale del ESTADO del expediente, que es nuestro. El gasto sólo decide si el ciclo CERRÓ.
 *
 * `[GX.77]` **El ciclo cerrado sale del tablero** (decisión del usuario, 2026-10-08): un vale
 * **revisado** (`validada`) cuyo gasto `XA1001` **ya aplicó Kepler** terminó su trámite y deja de
 * ocupar lugar (`cicloCerrado`). Se eligió sobre «pagado en Kepler» con el dato a la vista:
 * medido en prod, de 227 revisados con gasto **157 no tienen NINGÚN documento de pago** en Kepler
 * (efectivo, tarjeta: se pagaron en el momento) — con esa regla nunca se habrían ido. Esto
 * reemplaza la zona «Pagados» de `[GX.75]`: un revisado con gasto ya se fue, y uno sin gasto no
 * puede tener transferencia (la transferencia se aplica AL gasto).
 *
 * ⛔ Un estado que esta regla no conoce devuelve `null`: la pantalla lo cuenta y lo dice, en vez
 * de meterlo callado en una columna que no le corresponde.
 */

import { estadoPagoDelVale, resumenTransferencias, type TransferenciaGasto } from '@megadulces/contracts';
import {
  ETIQUETA_CIERRE, ETIQUETA_ESPERA_KEPLER, cicloCerrado as cicloCerradoDelContrato, esperaDeKepler, motivoDeCierre,
} from '@megadulces/contracts';
import { esMotivoDeCancelacion, motivoSinPrefijo, type CancelacionDelVale } from '@megadulces/contracts';

export type ColumnaId = 'solicitudes' | 'comprobacion' | 'expedientes';
export type ZonaId = 'pendiente' | 'espera';

export interface Ubicacion { columna: ColumnaId; zona: ZonaId }

/** Lo único que la regla necesita saber de una fila. */
export interface FilaUbicable {
  /** `'asignado'` = vale de Kepler sin expediente nuestro todavía. */
  etapa?: string | null;
  /** Estado de nuestro expediente; `null` en el asignado. */
  status?: string | null;
  /** `[GX.77]` Los gastos `XA1001` que Kepler ya aplicó. Sólo deciden si el ciclo cerró. */
  gasto_folios?: readonly string[] | null;
}

export function ubicacionDe(f: FilaUbicable): Ubicacion | null {
  if (f.etapa === 'asignado') return { columna: 'solicitudes', zona: 'pendiente' };
  switch (f.status) {
    case 'rechazada': return { columna: 'solicitudes', zona: 'pendiente' };
    case 'recibida': return { columna: 'solicitudes', zona: 'espera' };
    case 'aprobada': return { columna: 'comprobacion', zona: 'pendiente' };
    case 'revision': return { columna: 'comprobacion', zona: 'espera' };
    case 'validada': return { columna: 'expedientes', zona: 'pendiente' };
    default: return null;
  }
}

/**
 * `[GX.77]` ¿Terminó el trámite? Revisado por Finanzas **y** Kepler dijo la última palabra.
 * ⛔ Sólo el `validada`: un aprobado o en revisión con gasto aplicado todavía le debe algo a
 * alguien, y quitarlo del tablero escondería justo lo que falta.
 *
 * `[GX.92]` La regla ya no vive acá: es la del contrato, la MISMA que usa la cola de quien aprueba.
 * Acá pedía el gasto a secas y 32 revisados con la solicitud cancelada no cerraban nunca.
 */
export function cicloCerrado(f: FilaUbicable): boolean {
  return cicloCerradoDelContrato(f);
}

/**
 * `[GX.97]` **A quién le toca cada vale.** Es el eje de «Mis gastos» v2: la auditoría del
 * 2026-11-05 mostró que casi todo lo atorado esperaba a alguien que no lo veía.
 *  · `tu`        — te toca a ti: subir la evidencia o la factura, o recapturar un devuelto.
 *  · `finanzas`  — espera a quien revisa en la Suite.
 *  · `kepler`    — revisado; espera a que lo autoricen o generen el gasto en Kepler.
 *  · `cerrado`   — terminó (gasto aplicado o solicitud cancelada en Kepler).
 */
export type AQuien = 'tu' | 'finanzas' | 'kepler' | 'cerrado';

/** El nombre que la gente ya usa para cada etapa (las tres columnas de `[GX.65.5]`). */
export type EtapaNombre = 'Solicitud' | 'Pendiente de comprobación' | 'Expediente';

export interface Situacion {
  aQuien: AQuien;
  etapaNombre: EtapaNombre;
  /** Qué falta, o a quién espera, en una frase. */
  texto: string;
  /** `true` = algo salió mal (te lo devolvieron): el único caso que va en rojo por sí mismo. */
  mal: boolean;
}

export interface FilaConSituacion extends FilaUbicable {
  motivo_rechazo?: string | null;
  /** `[GX.54]` Aprobado pero debiendo la factura del pago. */
  debeFactura?: boolean;
  /**
   * `[PGP.123]` G.16b — Lo único que frena su gasto es la lectura del comprobante y se ofrece «Ya lo comparé · Generar»
   * (`pideComparar`). Edgar, 2026-11-25: «falta generar el gasto» parecía un paso pendiente sin más; el acto es comparar.
   */
  lecturaDistinta?: boolean;
  /** `[PGP.122.23]` Cómo va la cancelación de su solicitud (sólo la trae `/mine`). */
  cancelacion?: CancelacionDelVale | null;
}

/**
 * `null` = un estado que esta regla no conoce: la pantalla lo cuenta y lo dice.
 *
 * `[PGP.122.23]` La cancelada no es un devuelto: no te toca nada, cerró. Se reconoce por el inicio de su motivo (también
 * la que canceló Finanzas en Kepler, que no trae registro). La pedida espera a quien autoriza: ya no te toca a ti ni a
 * Kepler (generar su gasto se frena mientras tanto).
 */
export function situacionDe(f: FilaConSituacion): Situacion | null {
  if (f.status === 'rechazada' && (f.cancelacion?.cancelada || esMotivoDeCancelacion(f.motivo_rechazo))) {
    const motivo = f.cancelacion?.cancelada?.motivo ?? motivoSinPrefijo(f.motivo_rechazo);
    return { aQuien: 'cerrado', etapaNombre: 'Solicitud', mal: false, texto: motivo ? `Cancelada: ${motivo}` : 'Cancelada' };
  }
  const s = situacionPorEstado(f);
  if (s && f.cancelacion?.pedida && f.status !== 'rechazada') {
    return { ...s, aQuien: 'finanzas', mal: false, texto: 'Pediste cancelarla: espera que la autoricen' };
  }
  return s;
}

function situacionPorEstado(f: FilaConSituacion): Situacion | null {
  if (f.etapa === 'asignado') {
    return { aQuien: 'tu', etapaNombre: 'Solicitud', texto: 'Falta que subas la evidencia', mal: false };
  }
  switch (f.status) {
    case 'rechazada': {
      const motivo = String(f.motivo_rechazo ?? '').trim();
      return { aQuien: 'tu', etapaNombre: 'Solicitud', mal: true,
        texto: motivo ? `Te lo devolvieron: ${motivo}. Captúralo de nuevo.` : 'Te lo devolvieron. Captúralo de nuevo.' };
    }
    case 'aprobada':
      return { aQuien: 'tu', etapaNombre: 'Pendiente de comprobación', mal: false,
        texto: f.debeFactura ? 'Te toca subir la factura del pago' : 'Te toca subir la evidencia' };
    case 'recibida':
      return { aQuien: 'finanzas', etapaNombre: 'Solicitud', texto: 'Espera la firma de quien aprueba gastos', mal: false };
    case 'revision':
      return { aQuien: 'finanzas', etapaNombre: 'Pendiente de comprobación', texto: 'Finanzas revisa lo que subiste', mal: false };
    case 'validada': {
      const cierre = motivoDeCierre(f);
      if (cierre) return { aQuien: 'cerrado', etapaNombre: 'Expediente', texto: ETIQUETA_CIERRE[cierre], mal: false };
      const espera = esperaDeKepler(f);
      if (espera === 'falta_generar_gasto' && f.lecturaDistinta) {
        return { aQuien: 'kepler', etapaNombre: 'Expediente', mal: false, texto: 'Compara el comprobante y genera el gasto' };
      }
      return { aQuien: 'kepler', etapaNombre: 'Expediente', mal: false,
        texto: espera ? ETIQUETA_ESPERA_KEPLER[espera] : 'Espera a Kepler' };
    }
    default: return null;
  }
}

/**
 * `[GX.75]` La nota de pago de la tarjeta: lo que la persona lee sobre SU dinero.
 *  · pagado  → «Pagado por transferencia: $X el DD/MM/AAAA».
 *  · parcial → «Pago parcial: transferido $X de $Y» (aviso: no se da por pagado).
 *  · sólo canceladas → se dice, para que nadie crea que se pagó viendo el folio.
 *  · sin pago / sin medir / sin gasto → nada: el chip y la columna ya lo dicen.
 */
export interface NotaDePago { clase: 'ok' | 'warn' | 'bad'; texto: string }

export function notaDePago(
  transferencias: readonly TransferenciaGasto[] | null | undefined,
  importe: number,
): NotaDePago | null {
  const pago = estadoPagoDelVale(transferencias, importe);
  const r = resumenTransferencias(transferencias);
  const pesos = (n: number) => (Number(n) || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 });
  const dia = (s: string) => { const [y, m, d] = s.split('-'); return d && m && y ? `${d}/${m}/${y}` : s; };
  if (pago === 'pagado') {
    return { clase: 'ok', texto: `Pagado por transferencia: ${pesos(r.aplicado)}${r.ultima_fecha ? ` el ${dia(r.ultima_fecha)}` : ''}` };
  }
  if (pago === 'parcial') {
    return { clase: 'warn', texto: `Pago parcial: transferido ${pesos(r.aplicado)} de ${pesos(importe)}` };
  }
  if (pago === 'sin_pago' && r.canceladas > 0) {
    return { clase: 'bad', texto: 'La transferencia se canceló en Kepler: sigue sin pago' };
  }
  return null;
}

/** Días enteros desde una fecha `YYYY-MM-DD` (o ISO) hasta `hoy`. `null` si no se puede leer. */
export function diasDesde(fecha: string | null | undefined, hoy: Date = new Date()): number | null {
  if (!fecha) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const h = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const dias = Math.round((h.getTime() - d.getTime()) / 86_400_000);
  return dias < 0 ? 0 : dias;
}

/** Desde cuántos días un pendiente se marca como atorado. */
export const DIAS_ATORADO = 30;

export function textoAntiguedad(dias: number | null): string {
  if (dias === null) return '';
  if (dias === 0) return 'hoy';
  return dias === 1 ? 'hace 1 día' : `hace ${dias} días`;
}

/** Lo que hace falta para agrupar por proveedor. */
export interface FilaConProveedor {
  proveedor_clave?: string | null;
  proveedor_nombre?: string | null;
  /** Lo que tecleó quien capturó: sólo se usa si Kepler no dio clave, y se DICE. */
  titulo?: string | null;
  importe: number;
}

export interface GrupoProveedor<T> {
  clave: string | null;
  etiqueta: string;
  filas: T[];
  total: number;
}

/**
 * Agrupa por la CLAVE de proveedor de Kepler (decisión del usuario: «para hacer un gasto tienes
 * que, a fuerzas, partir de un proveedor»).
 *
 * ⚠️ Sin clave de Kepler, los vales NO se agrupan por el nombre tecleado — 367 variantes para 337
 * claves: juntaría y separaría al azar. Van a un solo grupo «Sin clave de Kepler», al final.
 */
export function agruparPorProveedor<T extends FilaConProveedor>(filas: readonly T[]): GrupoProveedor<T>[] {
  const grupos = new Map<string, GrupoProveedor<T>>();
  const SIN = '\u0000sin';
  for (const f of filas) {
    const clave = String(f.proveedor_clave ?? '').trim() || null;
    const k = clave ?? SIN;
    let g = grupos.get(k);
    if (!g) {
      const nombre = String(f.proveedor_nombre ?? '').trim();
      g = {
        clave,
        etiqueta: clave ? (nombre || 'nombre no disponible en Kepler') : 'Sin clave de proveedor en Kepler',
        filas: [], total: 0,
      };
      grupos.set(k, g);
    }
    g.filas.push(f);
    g.total += Number(f.importe) || 0;
  }
  const lista = [...grupos.values()];
  lista.sort((a, b) => {
    if (!a.clave) return 1;
    if (!b.clave) return -1;
    return a.etiqueta.localeCompare(b.etiqueta, 'es');
  });
  return lista;
}
