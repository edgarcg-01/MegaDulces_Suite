import {
  diaMxDeInstante, MAX_NOTA_PERIODICIDAD, PERIODO_POR_PESO, PERIODOS_REVISION, SITUACIONES_REVISION,
  type OrigenPeriodicidad, type PeriodoConFecha, type PeriodoRevision, type SituacionRevision,
} from '@megadulces/contracts';
import { situacion as situacionDeReunion } from '../supplier-meetings/supplier-meetings.domain';

/**
 * `[PQ.3.9]` Compras › Proveedores › Revisión — el dominio, sin base de datos (C1).
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_CALENDARIO_COMPRAS.md` §10.21 (DC10, DC47).
 *  - El periodo es de CALENDARIO (DC47): trimestre ene–mar · abr–jun · jul–sep · oct–dic; semestre ene–jun · jul–dic; año.
 *  - Sin periodicidad fijada manda el peso (DC10): el 80 % de la compra de 12 meses es trimestral; el resto, a pedido.
 *  - La situación sale de las reuniones `business_review` de Citas dentro del periodo; la de cada reunión la decide el
 *    dominio de Citas (una abierta que ya terminó «pasó sin minuta», nunca «realizada»).
 *
 * Puras: no leen el reloj (`hoy` y `ahora` llegan como argumento) ni la base.
 */

export class RevisionError extends Error {
  constructor(readonly tipo: 'no_encontrada' | 'invalida', mensaje: string) {
    super(mensaje);
  }
}
const invalida = (m: string) => new RevisionError('invalida', m);

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

export interface PeriodoCalendario {
  readonly periodo: PeriodoConFecha;
  readonly desde: string;
  readonly hasta: string;
  /** «oct–dic 2026», «jul–dic 2026», «2026». */
  readonly etiqueta: string;
}

const ultimoDia = (anio: number, mes: number): string => {
  const d = new Date(Date.UTC(anio, mes, 0)); // día 0 del mes siguiente = último del mes `mes` (1–12)
  return d.toISOString().slice(0, 10);
};
const pad = (n: number) => String(n).padStart(2, '0');

/** El periodo de calendario de `periodo` que contiene `hoy` (fecha de México, AAAA-MM-DD). */
export function periodoQueContiene(periodo: PeriodoConFecha, hoy: string): PeriodoCalendario {
  if (!FECHA.test(hoy)) throw invalida('El periodo se pide con una fecha AAAA-MM-DD.');
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  const meses = periodo === 'quarter' ? 3 : periodo === 'semester' ? 6 : 12;
  const primero = Math.floor((mes - 1) / meses) * meses + 1;
  const ultimo = primero + meses - 1;
  const etiqueta = meses === 12 ? String(anio) : `${MESES[primero - 1]}–${MESES[ultimo - 1]} ${anio}`;
  return { periodo, desde: `${anio}-${pad(primero)}-01`, hasta: ultimoDia(anio, ultimo), etiqueta };
}

/**
 * La periodicidad que manda: la fijada por la gerencia, si hay; si no, la del peso (DC10). `pesa = null` = la compra de
 * 12 meses no se pudo medir: sin fijada, no se sabe (y se dice), nunca se supone «a pedido».
 */
export function periodicidadQueManda(
  fijada: PeriodoRevision | null, pesa: boolean | null,
): { periodo: PeriodoRevision | null; origen: OrigenPeriodicidad } {
  if (fijada) return { periodo: fijada, origen: 'fijada' };
  if (pesa === null) return { periodo: null, origen: 'no_medido' };
  return { periodo: pesa ? PERIODO_POR_PESO : 'on_request', origen: 'peso' };
}

/** Una reunión `business_review` de Citas, como la necesita la Revisión. */
export interface ReunionDeRevision {
  readonly id: string;
  readonly status: 'to_confirm' | 'scheduled' | 'held' | 'cancelled';
  readonly starts_at: string;
  readonly ends_at: string;
}

const PRIORIDAD: Readonly<Record<SituacionRevision, number>> = { hecha: 0, sin_minuta: 1, agendada: 2, por_programar: 3 };

/**
 * Cómo va el proveedor en el periodo (DC47): de sus revisiones de negocio cuyo DÍA DE MÉXICO cae dentro, manda la
 * hecha; si no, la que pasó sin minuta; si no, la agendada más próxima. Sin ninguna (o sólo canceladas): por programar.
 * Con dos hechas, la más reciente; con dos agendadas, la más próxima.
 */
export function situacionEnElPeriodo(
  reuniones: readonly ReunionDeRevision[], periodo: { desde: string; hasta: string }, ahora: string,
): { situacion: SituacionRevision; reunion: ReunionDeRevision | null } {
  let mejor: { situacion: SituacionRevision; reunion: ReunionDeRevision } | null = null;
  for (const r of reuniones) {
    const dia = diaMxDeInstante(r.starts_at);
    if (!dia || dia < periodo.desde || dia > periodo.hasta) continue;
    const s = situacionDeReunion(r, ahora);
    if (s === 'cancelada') continue;
    const sit: SituacionRevision = s === 'realizada' ? 'hecha' : s === 'sin_minuta' ? 'sin_minuta' : 'agendada';
    if (!mejor || PRIORIDAD[sit] < PRIORIDAD[mejor.situacion]) { mejor = { situacion: sit, reunion: r }; continue; }
    if (PRIORIDAD[sit] === PRIORIDAD[mejor.situacion]) {
      const masNueva = Date.parse(r.starts_at) > Date.parse(mejor.reunion.starts_at);
      // La hecha más reciente; la agendada (o sin minuta) más próxima.
      if (sit === 'hecha' ? masNueva : !masNueva) mejor = { situacion: sit, reunion: r };
    }
  }
  return mejor ?? { situacion: 'por_programar', reunion: null };
}

/** La última revisión HECHA, de cualquier periodo (para «última revisión»: la fecha o «nunca»). */
export function ultimaHecha(reuniones: readonly ReunionDeRevision[]): ReunionDeRevision | null {
  let u: ReunionDeRevision | null = null;
  for (const r of reuniones) if (r.status === 'held' && (!u || Date.parse(r.starts_at) > Date.parse(u.starts_at))) u = r;
  return u;
}

/** Lo que llega para fijar o quitar la periodicidad de un proveedor. `period: null` = vuelve a mandar el peso. */
export function validarPeriodicidad(dto: unknown): { period: PeriodoRevision | null; note: string | null } {
  if (!dto || typeof dto !== 'object') throw invalida('Falta la periodicidad.');
  const { period, note } = dto as { period?: unknown; note?: unknown };
  if (period !== null && !(PERIODOS_REVISION as readonly unknown[]).includes(period)) {
    throw invalida(`La periodicidad tiene que ser una de: ${PERIODOS_REVISION.join(', ')} (o null para volver a la regla del peso).`);
  }
  let n: string | null = null;
  if (note != null) {
    if (typeof note !== 'string') throw invalida('La nota debe ser texto.');
    n = note.trim() || null;
    if (n && n.length > MAX_NOTA_PERIODICIDAD) throw invalida(`La nota, máximo ${MAX_NOTA_PERIODICIDAD} caracteres (tiene ${n.length}).`);
  }
  if (period === null && n) throw invalida('Para volver a la regla del peso no hace falta nota.');
  return { period: period as PeriodoRevision | null, note: n };
}

/** El orden de la lista: lo que falta primero (por programar, pasó sin minuta, agendada, hecha) y, dentro, lo que más pesa. */
export function ordenarRevision<T extends { situacion: SituacionRevision; compra_pct: number | null; supplier_code: string }>(xs: readonly T[]): T[] {
  const orden = (s: SituacionRevision) => SITUACIONES_REVISION.indexOf(s);
  return [...xs].sort((a, b) => orden(a.situacion) - orden(b.situacion)
    || (b.compra_pct ?? -1) - (a.compra_pct ?? -1)
    || a.supplier_code.localeCompare(b.supplier_code));
}

const mesSiguiente = (m: string): string => {
  const a = Number(m.slice(0, 4)), n = Number(m.slice(5, 7));
  return n === 12 ? `${a + 1}-01` : `${a}-${pad(n + 1)}`;
};

/**
 * Desde qué mes (AAAA-MM) trae la copia de Kepler las OC de cada sucursal SIN HUECOS hasta `mesActual`: el primer mes a
 * partir del cual la sucursal tiene OC todos los meses. Un mes suelto viejo (unas cuantas OC de enero de 2025 y nada hasta
 * noviembre) no cuenta como historia: compararía contra un año que la copia no tiene. Una sucursal sin OC en el mes en
 * curso arranca en el último mes que sí tuvo, si no hay huecos después. Orden: por sucursal.
 */
export function historiaSinHuecos(
  conteos: readonly { readonly sucursal: string; readonly mes: string; readonly ocs: number }[], mesActual: string,
): { sucursal: string; desde: string }[] {
  const por = new Map<string, Set<string>>();
  for (const c of conteos) {
    if (c.ocs <= 0) continue;
    const meses = por.get(c.sucursal) ?? new Set<string>();
    meses.add(c.mes);
    por.set(c.sucursal, meses);
  }
  const out: { sucursal: string; desde: string }[] = [];
  for (const [sucursal, meses] of [...por].sort(([a], [b]) => a.localeCompare(b))) {
    const orden = [...meses].filter((m) => m <= mesActual).sort();
    if (!orden.length) continue;
    // Desde el último mes con OC, hacia atrás, mientras el mes anterior también tenga.
    let desde = orden[orden.length - 1];
    for (let i = orden.length - 2; i >= 0 && mesSiguiente(orden[i]) === desde; i--) desde = orden[i];
    out.push({ sucursal, desde });
  }
  return out;
}

/**
 * Por qué la tendencia contra el año anterior no se mide: para comparar los 12 meses contra los 12 anteriores, la
 * historia tendría que empezar 24 meses atrás en TODAS las sucursales. Se dice con la historia real, no con una fecha
 * escrita a mano.
 */
export function notaDeTendencia(historia: readonly { sucursal: string; desde: string }[], hoy: string): string {
  const hace24 = `${Number(hoy.slice(0, 4)) - 2}-${hoy.slice(5, 7)}`;
  if (!historia.length) return 'No hay historia de órdenes de compra para comparar.';
  const masNueva = historia.reduce((a, h) => (h.desde > a.desde ? h : a));
  const masVieja = historia.reduce((a, h) => (h.desde < a.desde ? h : a));
  if (masNueva.desde <= hace24) {
    return 'La historia alcanza, pero la comparación contra el año anterior todavía no está construida.';
  }
  return `Para comparar 12 meses contra los 12 anteriores hace falta historia desde ${hace24} en todas las sucursales; `
    + `la copia de Kepler la trae sin huecos desde ${masVieja.desde} (sucursal ${masVieja.sucursal}) y la más reciente `
    + `desde ${masNueva.desde} (sucursal ${masNueva.sucursal}). Comparar sería comparar contra sucursales que no estaban.`;
}

/** Días que quedan del periodo DESPUÉS de hoy (el 31-dic, 0). */
export function diasQueQuedan(hoy: string, hasta: string): number {
  return Math.max(0, Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000));
}
