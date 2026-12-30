/**
 * `[CAH.1.4r]` C1 — **Las reglas del préstamo: la tasa de cada plazo y el tope por persona.**
 *
 * Ley 5: una regla de negocio es un dato con dueño y vigencia. Decisiones de Edgar (2026-12-26):
 * las tasas y los plazos **arrancan con los del formato pero son variables**, y el tope es un
 * **monto fijo** que fija Dirección, también variable. Aquí vive qué se acepta al cambiarlas.
 *
 * ── Las reglas de un cambio ─────────────────────────────────────────────────────────────────
 *  · **Nunca hacia atrás.** Una regla nueva rige desde hoy o después. Un préstamo ya otorgado
 *    guarda la tasa con la que se dio, pero el registro de qué regía cada día no se reescribe.
 *  · **Sin hueco y sin solape**: la vigente se cierra el día antes de la nueva, como la cuota.
 *  · **Con quién la dictó**: sin autoridad no hay regla.
 *  · Una tasa es por plazo Y por condición (socio, no socio): son reglas distintas.
 *  · Dejar de ofrecer un plazo cierra su tasa; no la borra.
 *
 * Puro: no lee la base ni el reloj. `hoy` llega de afuera, en la zona de México.
 */

import { diaAnterior, esFecha, type Fecha } from './padron';
import { pctAPpm, type CondicionDelSolicitante } from './prestamo';

export type BaseDeTasaQueSeFija = 'del_plazo' | 'semanal';

/** Un renglón de `hr.savings_loan_terms`, como lo lee el servicio. */
export interface TasaRegistrada {
  id: string;
  condicion: CondicionDelSolicitante;
  weeks: number;
  ratePct: string;
  rateBasis: BaseDeTasaQueSeFija | 'anual';
  validFrom: Fecha;
  validTo: Fecha | null;
}

/** Un renglón de `hr.savings_loan_limits`. */
export interface TopeRegistrado {
  id: string;
  maxAmountMinor: bigint;
  validFrom: Fecha;
  validTo: Fecha | null;
}

export type MotivoDeRechazoDeRegla =
  | 'fecha_invalida'
  | 'fecha_pasada'
  | 'plazo_invalido'
  | 'tasa_invalida'
  | 'condicion_invalida'
  | 'tope_invalido'
  | 'autoridad_vacia'
  | 'sin_cambio'
  | 'fecha_no_posterior'
  | 'sin_tasa_vigente'
  | 'no_ha_empezado'
  | 'no_es_sabado'
  | 'anio_invalido'
  | 'cierre_en_uso';

export type ResultadoDeRegla<T> =
  | { ok: true; valor: T }
  | { ok: false; motivo: MotivoDeRechazoDeRegla; razon: string };

const mal = (motivo: MotivoDeRechazoDeRegla, razon: string): { ok: false; motivo: MotivoDeRechazoDeRegla; razon: string } =>
  ({ ok: false, motivo, razon });
const bien = <T>(valor: T): { ok: true; valor: T } => ({ ok: true, valor });

/** El plazo más largo que se acepta: un ciclo dura un año. */
export const SEMANAS_MAXIMAS_DE_PLAZO = 52;
/** Una tasa del plazo de 100 % o más es casi seguro un error de captura (se tecleó 40 por 0.40). */
export const TASA_DEL_PLAZO_MAXIMA_PPM = 1_000_000n;

/** Lo que el servicio escribe: cerrar una (si hay) y abrir otra. */
export interface CambioDeRegla<T> {
  /** El id de la regla que se cierra y su último día, o `null` si no había nada que cerrar. */
  cierre: { id: string; validTo: Fecha } | null;
  alta: T;
}

export interface AltaDeTasa {
  condicion: CondicionDelSolicitante;
  weeks: number;
  ratePct: string;
  rateBasis: BaseDeTasaQueSeFija;
  validFrom: Fecha;
  authority: string;
  decisionRef: string | null;
}

export interface AltaDeTope {
  maxAmountMinor: bigint;
  validFrom: Fecha;
  authority: string;
  decisionRef: string | null;
}

/** La tasa de TODO el plazo, en ppm, o `null` si no es una tasa que se pueda convertir. */
export function tasaDelPlazoEnPpm(ratePct: string, rateBasis: string, weeks: number): bigint | null {
  const ppm = pctAPpm(ratePct);
  if (ppm === null) return null;
  if (rateBasis === 'del_plazo') return ppm;
  if (rateBasis === 'semanal') return ppm * BigInt(weeks);
  return null;
}

/** La regla que rige un día, de una lista que no se solapa. */
export function vigenteEl<T extends { validFrom: Fecha; validTo: Fecha | null }>(fecha: Fecha, reglas: readonly T[]): T | null {
  return reglas.find((r) => r.validFrom <= fecha && (r.validTo === null || fecha <= r.validTo)) ?? null;
}

/** La de inicio más tardío: después de ella no puede empezar nada que la pise. */
function laUltima<T extends { validFrom: Fecha }>(reglas: readonly T[]): T | null {
  return reglas.reduce<T | null>((u, r) => (u === null || r.validFrom > u.validFrom ? r : u), null);
}

/**
 * Cómo entra una regla nueva en la historia de su llave: cierra la última el día antes, si sigue
 * abierta, y rechaza todo lo que la pisaría.
 */
function relevar<T extends { id: string; validFrom: Fecha; validTo: Fecha | null }>(
  historia: readonly T[], desde: Fecha,
): ResultadoDeRegla<{ id: string; validTo: Fecha } | null> {
  const ultima = laUltima(historia);
  if (!ultima) return bien(null);
  if (desde <= ultima.validFrom) {
    return mal('fecha_no_posterior', `la regla vigente empieza el ${ultima.validFrom}: la nueva tiene que empezar después`);
  }
  if (ultima.validTo === null) return bien({ id: ultima.id, validTo: diaAnterior(desde) });
  if (desde <= ultima.validTo) {
    return mal('fecha_no_posterior', `la regla anterior rige hasta el ${ultima.validTo}: la nueva tiene que empezar después`);
  }
  return bien(null);
}

function fechaDesde(desde: unknown, hoy: Fecha): ResultadoDeRegla<Fecha> {
  if (!esFecha(desde)) return mal('fecha_invalida', `«${String(desde)}» no es una fecha`);
  if (desde < hoy) return mal('fecha_pasada', `una regla rige desde hoy (${hoy}) o después, nunca hacia atrás`);
  return bien(desde);
}

/**
 * **Fijar la tasa** de un plazo para socios o para quien no es socio, desde una fecha. Si ese plazo
 * ya tenía tasa, se cierra el día antes. Es también como se agrega un plazo nuevo.
 */
export function fijarTasa(
  historia: readonly TasaRegistrada[],
  cambio: { condicion: string; weeks: number; ratePct: string; rateBasis: string; desde: string; authority: string; decisionRef?: string | null },
  hoy: Fecha,
): ResultadoDeRegla<CambioDeRegla<AltaDeTasa>> {
  const { weeks } = cambio;
  if (cambio.condicion !== 'socio' && cambio.condicion !== 'no_socio') {
    return mal('condicion_invalida', 'la tasa es para socios o para quien no es socio');
  }
  const condicion = cambio.condicion;
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > SEMANAS_MAXIMAS_DE_PLAZO) {
    return mal('plazo_invalido', `el plazo va en semanas enteras, de 1 a ${SEMANAS_MAXIMAS_DE_PLAZO}`);
  }
  if (cambio.rateBasis !== 'del_plazo' && cambio.rateBasis !== 'semanal') {
    return mal('tasa_invalida', 'la tasa es por semana o por todo el plazo');
  }
  const rateBasis = cambio.rateBasis;
  const ratePct = String(cambio.ratePct ?? '').trim();
  const delPlazo = tasaDelPlazoEnPpm(ratePct, rateBasis, weeks);
  if (delPlazo === null) return mal('tasa_invalida', `«${ratePct}» no es un porcentaje con hasta cuatro decimales`);
  if (delPlazo >= TASA_DEL_PLAZO_MAXIMA_PPM) {
    return mal('tasa_invalida', 'la tasa de todo el plazo sale de 100 % o más: revisa si se tecleó por semana o por plazo');
  }
  const f = fechaDesde(cambio.desde, hoy);
  if (!f.ok) return f;
  const authority = String(cambio.authority ?? '').trim();
  if (!authority) return mal('autoridad_vacia', 'una tasa sin quién la dictó no se puede auditar');

  const misma = historia.filter((t) => t.condicion === condicion && t.weeks === weeks);
  const vigente = vigenteEl(f.valor, misma);
  if (vigente && vigente.rateBasis !== 'anual'
      && tasaDelPlazoEnPpm(vigente.ratePct, vigente.rateBasis, vigente.weeks) === delPlazo) {
    return mal('sin_cambio', 'la tasa nueva es igual a la que ya rige ese día');
  }
  const r = relevar(misma, f.valor);
  if (!r.ok) return r;
  const decisionRef = cambio.decisionRef ? String(cambio.decisionRef).trim() || null : null;
  return bien({
    cierre: r.valor,
    alta: { condicion, weeks, ratePct, rateBasis, validFrom: f.valor, authority, decisionRef },
  });
}

/**
 * **Dejar de ofrecer un plazo** desde una fecha: su tasa se cierra el día antes y después ya no se
 * presta a ese plazo. Lo ya prestado no cambia.
 */
export function dejarDeOfrecer(
  historia: readonly TasaRegistrada[],
  cambio: { condicion: string; weeks: number; desde: string },
  hoy: Fecha,
): ResultadoDeRegla<{ id: string; validTo: Fecha }> {
  const f = fechaDesde(cambio.desde, hoy);
  if (!f.ok) return f;
  const misma = historia.filter((t) => t.condicion === cambio.condicion && t.weeks === cambio.weeks);
  const ultima = laUltima(misma);
  if (!ultima || (ultima.validTo !== null && ultima.validTo < f.valor)) {
    return mal('sin_tasa_vigente', `el plazo de ${cambio.weeks} semanas no tiene tasa ese día: no hay nada que cerrar`);
  }
  if (f.valor <= ultima.validFrom) {
    return mal('no_ha_empezado', `la tasa empieza el ${ultima.validFrom}: para dejar de ofrecerlo, tiene que ser después de esa fecha`);
  }
  return bien({ id: ultima.id, validTo: diaAnterior(f.valor) });
}

/** **Fijar el tope por persona** desde una fecha. El que regía se cierra el día antes. */
export function fijarTope(
  historia: readonly TopeRegistrado[],
  cambio: { maxAmountMinor: bigint; desde: string; authority: string; decisionRef?: string | null },
  hoy: Fecha,
): ResultadoDeRegla<CambioDeRegla<AltaDeTope>> {
  if (typeof cambio.maxAmountMinor !== 'bigint' || cambio.maxAmountMinor <= 0n) {
    return mal('tope_invalido', 'el tope es un importe mayor que cero');
  }
  const f = fechaDesde(cambio.desde, hoy);
  if (!f.ok) return f;
  const authority = String(cambio.authority ?? '').trim();
  if (!authority) return mal('autoridad_vacia', 'un tope sin quién lo dictó no se puede auditar');
  const vigente = vigenteEl(f.valor, historia);
  if (vigente && vigente.maxAmountMinor === cambio.maxAmountMinor) {
    return mal('sin_cambio', 'el tope nuevo es igual al que ya rige ese día');
  }
  const r = relevar(historia, f.valor);
  if (!r.ok) return r;
  const decisionRef = cambio.decisionRef ? String(cambio.decisionRef).trim() || null : null;
  return bien({ cierre: r.valor, alta: { maxAmountMinor: cambio.maxAmountMinor, validFrom: f.valor, authority, decisionRef } });
}

/**
 * `[CAH.1.4p]` Un renglón de `hr.savings_cycles`: el último sábado con descuento de un ciclo (V16, lo
 * fija Finanzas al abrir el ciclo). Ningún préstamo termina después: en diciembre el fondo se reparte.
 */
export interface CierreDelCiclo {
  id: string;
  year: number;
  /** El sábado de la última semana con descuento del ciclo. */
  lastDeductionOn: Fecha;
}

/** Lo que el servicio escribe al fijar un cierre: uno nuevo, o la corrección de uno que nadie usa. */
export interface CambioDeCierre {
  /** El id del cierre que se corrige, o `null` si es nuevo. */
  corrige: string | null;
  year: number;
  lastDeductionOn: Fecha;
  authority: string;
  decisionRef: string | null;
}

/** ¿La fecha de calendario cae en sábado? En UTC, para no cruzar horario de verano. */
export function esSabado(f: Fecha): boolean {
  const [a, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay() === 6;
}

/**
 * **Fijar el cierre de un ciclo.** Es un sábado, del mismo año, de hoy en adelante y con quién lo dictó.
 * Si ese año ya tenía cierre, se corrige sólo mientras ningún préstamo lo use (`enUso`): un préstamo
 * se pidió contra ese cierre, y moverlo lo dejaría terminando después del reparto.
 */
export function fijarCierre(
  cierres: readonly (CierreDelCiclo & { enUso: boolean })[],
  cambio: { year: unknown; ultimoSabado: unknown; authority: unknown; decisionRef?: unknown },
  hoy: Fecha,
): ResultadoDeRegla<CambioDeCierre> {
  const year = Number(cambio.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) return mal('anio_invalido', `«${String(cambio.year)}» no es un año`);
  const f = cambio.ultimoSabado;
  if (!esFecha(f)) return mal('fecha_invalida', `«${String(f)}» no es una fecha`);
  if (!esSabado(f)) return mal('no_es_sabado', 'el cierre es el sábado de la última semana con descuento');
  if (Number(f.slice(0, 4)) !== year) return mal('anio_invalido', `el ${f} no es del ciclo ${year}`);
  if (f < hoy) return mal('fecha_pasada', `un cierre se fija de hoy (${hoy}) en adelante`);
  const authority = String(cambio.authority ?? '').trim();
  if (!authority) return mal('autoridad_vacia', 'un cierre sin quién lo dictó no se puede auditar');
  const decisionRef = cambio.decisionRef ? String(cambio.decisionRef).trim() || null : null;
  const previo = cierres.find((c) => c.year === year) ?? null;
  if (previo && previo.lastDeductionOn === f) return mal('sin_cambio', `el ciclo ${year} ya cierra el ${f}`);
  if (previo?.enUso) return mal('cierre_en_uso', `el cierre del ciclo ${year} ya lo usa un préstamo; ya no se mueve`);
  return bien({ corrige: previo?.id ?? null, year, lastDeductionOn: f, authority, decisionRef });
}

/**
 * Lo que le falta al fondo para poder prestar hoy. Vacío = puede prestar. `cierres` es opcional para
 * quien sólo mira tasas y tope; el servicio siempre lo manda.
 */
export function loQueFaltaParaPrestar(
  tasas: readonly TasaRegistrada[], topes: readonly TopeRegistrado[], hoy: Fecha,
  cierres?: readonly CierreDelCiclo[],
): string[] {
  const falta: string[] = [];
  if (!vigenteEl(hoy, topes)) falta.push('el tope por persona');
  if (cierres && !cierres.some((c) => c.lastDeductionOn >= hoy)) falta.push('el cierre del ciclo');
  if (!tasas.some((t) => t.condicion === 'socio' && t.validFrom <= hoy && (t.validTo === null || hoy <= t.validTo))) {
    falta.push('al menos una tasa para socios');
  }
  return falta;
}
