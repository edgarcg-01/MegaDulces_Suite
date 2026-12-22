import type { HrAsistenciaResponse, HrDiaAsistencia, HrHorarioAsignado, HrPersonaAsistencia } from '@megadulces/contracts';
import { sumarDias } from './rh.service';

/**
 * Fase RH · `[RH.1.7c]` — el reporte semanal «calcado» de Mega Talento (`asistencia-resumen`: `celda`,
 * `irregularidadesDe`, `horasTexto`, `firmaHoras`, `horarioCorto`), en funciones puras para la pantalla, el PDF y el
 * Excel: «lo que se ve es lo que sale».
 *
 * Aquí no se recalcula ningún número del servidor: sólo se DICE cada día como RH lo lee en papel. Lo único propio de
 * la pantalla es el DÍA EN CURSO: el servidor lo mide como si ya hubiera terminado (igual que Mega Talento), así que
 * a las 7 de la mañana quien no ha llegado saldría con falta y quien salió a desayunar, con «salida» a las 11. Hoy se
 * pinta como lo que es: «sigue en su jornada» o «todavía no checa», y no se cuenta como falta ni como irregularidad.
 */

export type TipoCelda =
  | 'vacio' | 'descanso' | 'desc_aus' | 'inc' | 'just' | 'falta' | 'marca' | 'curso' | 'sin_checar_hoy' | 'dia'
  // `[RH.15.2]` Nadie de la plaza checó ese día: no se sabe si faltó o si el reloj no entregó.
  | 'sin_dato';

export interface CeldaReporte {
  tipo: TipoCelda;
  /** La línea principal: «07:56 - 17:04», «VAC», «0 - 0», «08:02 - 0», «08:01 - …», «—», «DESC.», «JUST.». */
  jornada: string;
  /** Las pausas del día, «11:02–11:24». */
  tramos: string[];
  desMin: number | null;
  comMin: number | null;
  desExcedido: boolean;
  comExcedida: boolean;
  /** Entró tarde contra su horario (sólo donde la plaza mide retardo). */
  tarde: boolean;
  /** Salió antes de lo que pide su horario asignado. */
  salioAntes: boolean;
  /** Códigos de incidencia del día («VAC·PCG»). */
  inc: string;
  /** Lo que dice el tooltip: el porqué de la celda. */
  titulo: string;
  /** `[RH.1.10]` Horas extra GANADAS ese día (bloques de 30 min) y a qué hora debía salir. */
  extraMin: number;
  salidaEsperada: string | null;
  /** `[RH.6.4]` Horas extra USADAS ese día («Uso de horas extra»): se suman a sus horas y se restan de su saldo. */
  usadasMin: number;
}

export interface ColumnaDia { fecha: string; dow: string; dia: number; hoy: boolean; }

const DOW = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DOW_LARGO = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** Una columna por día del rango. */
export function columnasDelRango(desde: string, hasta: string, hoy: string): ColumnaDia[] {
  const out: ColumnaDia[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const d = new Date(`${f}T12:00:00Z`);
    out.push({ fecha: f, dow: DOW[d.getUTCDay()], dia: d.getUTCDate(), hoy: f === hoy });
    if (out.length > 62) break;   // un rango absurdo no cuelga la pantalla
  }
  return out;
}

/** «lunes 5». */
export function diaLargo(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  return `${DOW_LARGO[d.getUTCDay()]} ${d.getUTCDate()}`;
}

/** Los días de una persona por fecha (para no buscar en las semanas en cada celda). */
export function diasPorFecha(p: HrPersonaAsistencia): Map<string, HrDiaAsistencia> {
  return new Map(p.semanas.flatMap((s) => s.dias).map((d) => [d.fecha, d]));
}

/** «10:58 – 11:14 · 14:02 – 14:58» (el texto del servidor) → ['10:58–11:14', '14:02–14:58']. Una salida sin regreso queda sola. */
export function tramosDe(comida: string | null | undefined): string[] {
  const t = String(comida || '').trim();
  if (!t || t === '—') return [];
  return t.split('·').map((x) => x.trim().replace(/\s*[–-]\s*/, '–')).filter(Boolean);
}

const VACIA: Omit<CeldaReporte, 'tipo' | 'jornada' | 'titulo'> = {
  tramos: [], desMin: null, comMin: null, desExcedido: false, comExcedida: false, tarde: false, salioAntes: false, inc: '',
  extraMin: 0, salidaEsperada: null, usadasMin: 0,
};

/** `[RH.30.4]` «Salió en Abastos 16:09»: lo que checó ese día en otra plaza, una línea por plaza. Hoy no se dice «Salió»: aún puede volver a checar. */
export function avisosOtraPlaza(p: HrPersonaAsistencia, fecha: string, hoy: string): string[] {
  return (p.otraPlaza?.[fecha] ?? []).map((o) => {
    const rango = o.primera === o.ultima ? o.primera : `${o.primera}–${o.ultima}`;
    if (fecha === hoy && (o.momento === 'salida' || o.momento === 'ambas')) return `También checó en ${o.plaza} ${rango}`;
    switch (o.momento) {
      case 'salida': return `Salió en ${o.plaza} ${o.ultima}`;
      case 'entrada': return `Entró en ${o.plaza} ${o.primera}`;
      case 'ambas': return `Entró y salió en ${o.plaza} ${rango}`;
      case 'durante': return `También checó en ${o.plaza} ${rango}`;
      default: return `Checó en ${o.plaza} ${rango}`;
    }
  });
}

/** Cómo se dice UN día de una persona en el reporte. */
export function celdaDe(p: HrPersonaAsistencia, dias: Map<string, HrDiaAsistencia>, fecha: string, o: { hoy: string; mideRetardo: boolean }): CeldaReporte {
  const d = dias.get(fecha);
  // La incidencia se busca también en los PERIODOS de la persona: quien estuvo de vacaciones la semana entera no
  // checó y no trae días que pintar.
  const incs = d?.incidencias?.length ? d.incidencias : p.incidencias.filter((i) => i.desde <= fecha && i.hasta >= fecha);
  const inc = incs.map((i) => i.codigo).join('·');
  const incTitulo = incs.map((i) => i.etiqueta + (i.nota ? ` — ${i.nota}` : '')).join(' · ');
  const esHoy = fecha === o.hoy;

  if (!d) {
    if (inc) return { ...VACIA, tipo: 'inc', jornada: inc, inc, titulo: incTitulo };
    return { ...VACIA, tipo: 'vacio', jornada: '', titulo: fecha > o.hoy ? '' : 'Sin checadas que medir ese día' };
  }
  if (d.estado === 'descanso') {
    // `[RH.6.2]` Un día de descanso NO es de vacaciones (ni de otra incidencia que justifica): si unas vacaciones
    // cruzan su domingo, ese domingo es su descanso (Mega Talento 8dd5521). Quedan el descanso capturado y lo que no
    // justifica (FI, AMO…).
    const { deDescanso, otras } = incidenciasEnDescanso(incs);
    const codigos = [...(deDescanso ? ['DESC.'] : []), ...otras.map((i) => i.codigo)].join('·');
    const titulo = [...(deDescanso ? ['Descanso'] : []), ...otras.map((i) => i.etiqueta + (i.nota ? ` — ${i.nota}` : ''))].join(' · ');
    // El descanso que se tomó en un día que trabaja se dice como tal: un guion se leería como su descanso de siempre.
    if (codigos) return { ...VACIA, tipo: deDescanso && !otras.length ? 'descanso' : 'inc', jornada: codigos, inc: codigos, titulo };
    return d.descansoPorAusencia
      ? { ...VACIA, tipo: 'desc_aus', jornada: 'DESC.', titulo: 'No checó en un día que normalmente trabaja; se tomó como su descanso de la semana.' }
      : { ...VACIA, tipo: 'descanso', jornada: '—', titulo: 'Su día de descanso' };
  }
  if (d.estado === 'justificado') {
    // En el papel, el día justificado se marca: en blanco no se distingue de un día sin dato, y en rojo sería una
    // falta que RH ya perdonó.
    return { ...VACIA, tipo: inc ? 'inc' : 'just', jornada: inc || 'JUST.', inc, titulo: incTitulo || d.justificacion || 'Justificado', usadasMin: d.horasExtraUsadasMin || 0 };
  }
  if (d.estado === 'sin_dato') {
    if (inc) return { ...VACIA, tipo: 'inc', jornada: inc, inc, titulo: incTitulo };
    return { ...VACIA, tipo: 'sin_dato', jornada: 'S/D', titulo: 'Sin dato: nadie de la plaza checó ese día (reloj sin entregar o día no laborable). No cuenta como falta; si sí faltó, captura la incidencia.' };
  }
  if (d.estado === 'falta') {
    if (esHoy) return { ...VACIA, tipo: 'sin_checar_hoy', jornada: '·', titulo: 'Todavía no checa hoy. El día no ha terminado: no es falta.' };
    return { ...VACIA, tipo: 'falta', jornada: inc || '0 - 0', inc, titulo: inc ? `Falta · ${incTitulo}` : 'Falta: un día que trabaja, sin checadas' };
  }
  const entrada = d.entrada || d.hora || '';
  if (esHoy) {
    return { ...VACIA, tipo: 'curso', jornada: `${entrada || '?'} - …`, inc, titulo: 'Sigue en su jornada: el día se mide completo cuando termina.' };
  }
  if (d.estado === 'marca_faltante') {
    return { ...VACIA, tipo: 'marca', jornada: `${entrada || '?'} - 0`, inc, titulo: 'Checó una sola vez: no se sabe si fue entrada o salida, y no se mide retardo.' };
  }
  const tarde = o.mideRetardo && d.atrasoMin > 0;
  const salioAntes = (d.salidaAntesMin || 0) > 0;
  const comExcedida = (d.comidaExcesoMin || 0) > 0;
  const desExcedido = (d.desayunoExcesoMin || 0) > 0;
  const avisos: string[] = [];
  if (tarde) avisos.push(`${d.atrasoMin} min tarde`);
  if (salioAntes) avisos.push(`salió ${d.salidaAntesMin} min antes`);
  if (desExcedido) avisos.push(`desayuno +${d.desayunoExcesoMin} min`);
  if (comExcedida) avisos.push(`comida +${d.comidaExcesoMin} min`);
  if (incTitulo) avisos.push(incTitulo);
  const extraMin = d.extraMin || 0;
  if (extraMin) avisos.push(`horas extra +${horasTexto(extraMin)} (debía salir a las ${d.salidaEsperada ?? '—'})`);
  return {
    tipo: 'dia', jornada: `${entrada} - ${d.salida || '0'}`, tramos: tramosDe(d.comida),
    desMin: d.desayunoMin ?? null, comMin: d.comidaMin ?? null, desExcedido, comExcedida, tarde, salioAntes, inc,
    titulo: avisos.join(' · '), extraMin, salidaEsperada: d.salidaEsperada ?? null, usadasMin: d.horasExtraUsadasMin || 0,
  };
}

/**
 * El desayuno y la comida de un día, como tramos («11:02–11:24»). El servidor da los minutos de cada uno y el texto
 * de todas las pausas; el desayuno es la PRIMERA pausa que dura lo que dice `desayunoMin` (sólo existe con dos pausas).
 */
export function pausasDelDia(d: HrDiaAsistencia): { desayuno: string | null; comida: string | null } {
  const tramos = tramosDe(d.comida);
  const dur = (t: string): number | null => {
    const m = /^(\d{1,2}):(\d{2})–(\d{1,2}):(\d{2})$/.exec(t);
    return m ? (Number(m[3]) * 60 + Number(m[4])) - (Number(m[1]) * 60 + Number(m[2])) : null;
  };
  const i = d.desayunoMin != null ? tramos.findIndex((t) => dur(t) === d.desayunoMin) : -1;
  const comida = tramos.filter((_, k) => k !== i);
  return { desayuno: i >= 0 ? tramos[i] : null, comida: comida.length ? comida.join(' · ') : null };
}

// ── Horas y horario ──────────────────────────────────────────────────────────────────────────

/** 2750 → «45h 50m»; nada → «—». */
export function horasTexto(min: number | null | undefined): string {
  if (!min || min <= 0) return '—';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** `[RH.6.4]` Saldo de horas extra: «−3h 00m», «2h 30m», «0»; sin saldo calculado, ''. */
export function saldoHorasTexto(min: number | null | undefined): string {
  if (min == null) return '';
  if (min === 0) return '0';
  return (min < 0 ? '−' : '') + horasTexto(Math.abs(min));
}

/** Diferencia contra el horario: «+1h 10m», «−0h 40m», «0h 00m»; sin horario asignado, ''. */
export function firmaHoras(min: number | null | undefined): string {
  if (min == null) return '';
  if (min === 0) return '0h 00m';
  return `${min > 0 ? '+' : '−'}${horasTexto(Math.abs(min))}`;
}

/** Horas trabajadas menos las que pide su horario asignado (null si no tiene). */
export function difHorario(p: HrPersonaAsistencia): number | null {
  return p.horarioAsignado && p.minutosEsperados != null ? p.minutosTrabajados - p.minutosEsperados : null;
}

/** «08:00» → «8:00 am». */
export function hora12(h: string | null | undefined): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(h || ''));
  if (!m) return String(h || '');
  const a = Number(m[1]);
  return `${a % 12 || 12}:${m[2]} ${a < 12 ? 'am' : 'pm'}`;
}

/** «8:00–17:00 · sáb 9:00–14:00». */
export function horarioAsignadoCorto(h: HrHorarioAsignado): string {
  const sab = h.sabado ? (h.sabadoEntrada && h.sabadoSalida ? ` · sáb ${h.sabadoEntrada}–${h.sabadoSalida}` : ' · sáb') : '';
  // `[RH.6.3]` Con varios horarios, todos: «8:00–17:00 / 13:00–21:00».
  const turnos = h.horarios?.length ? h.horarios : [h];
  return `${turnos.map((t) => `${t.entrada}–${t.salida}`).join(' / ')}${sab}`;
}

/** La columna Horario: el asignado por RH, o lo que sale de sus checadas. */
export function horarioDe(p: HrPersonaAsistencia): { texto: string; asignado: boolean } {
  if (p.horarioAsignado) return { texto: horarioAsignadoCorto(p.horarioAsignado), asignado: true };
  const turnos = p.turnos.filter((t): t is string => !!t);
  if (turnos.length > 1) return { texto: `Rota · ${turnos.join(' / ')}`, asignado: false };
  if (p.horario) return { texto: `Deducido · ${hora12(p.horario)}`, asignado: false };
  return { texto: '—', asignado: false };
}

/**
 * `[RH.13.5]` El horario para la TABLA: la hora primero y, aparte y en chico, si es deducido o rota. «Deducido · 8:00 am»
 * en las siete filas hacía leer siete veces la misma palabra antes de la hora. El PDF y el Excel siguen con `horarioDe`.
 */
export function horarioPartes(p: HrPersonaAsistencia): { hora: string; nota: string; asignado: boolean } {
  const h = horarioDe(p);
  if (h.asignado) return { hora: h.texto, nota: '', asignado: true };
  if (h.texto.startsWith('Deducido · ')) return { hora: h.texto.slice('Deducido · '.length), nota: 'deducido', asignado: false };
  if (h.texto.startsWith('Rota · ')) return { hora: h.texto.slice('Rota · '.length), nota: 'rota', asignado: false };
  return { hora: h.texto, nota: '', asignado: false };
}

/**
 * `[RH.13.8]` El horario de la tabla en renglones: un turno por renglón y el sábado aparte, cada uno sin partirse.
 * En un solo renglón sin cortes, «10:00–19:00 / 07:30–16:00 / 12:30–21:00 · sáb 07:30–16:00» se salía 208 px de su
 * columna y quedaba ENCIMA de las checadas del jueves y el viernes (medido en Chrome con el CSS de la tabla).
 */
export function horarioRenglones(hora: string): string[] {
  return String(hora || '').split(/ \/ | · /).map((r) => r.trim()).filter(Boolean);
}

// ── Irregularidades (las de la fila en rojo) ───────────────────────────────────────────────

export type NivelIrregularidad = 'alta' | 'baja';
export interface Irregularidad { fecha: string; nivel: NivelIrregularidad; tipo: string; texto: string; }

/** Incidencias que NO justifican el día: con ellas el día sigue siendo irregular. */
const NO_JUSTIFICAN = new Set(['falta_injustificada', 'amonestacion', 'horario_distinto']);

/**
 * `[RH.6.2]` Lo que se dice de un día de DESCANSO: si RH capturó el descanso (o el cambio), y las incidencias que no
 * justifican (FI, AMO…). Las que justifican (vacaciones, permisos) no se dicen: ese día descansaba de todos modos.
 */
export function incidenciasEnDescanso<T extends { tipo: string }>(incs: T[]): { deDescanso: boolean; otras: T[] } {
  return {
    deDescanso: incs.some((i) => i.tipo === 'descanso' || i.tipo === 'cambio_descanso'),
    otras: incs.filter((i) => NO_JUSTIFICAN.has(i.tipo)),
  };
}

/**
 * Las irregularidades de una persona, día por día (`irregularidadesDe` de Mega Talento). La fila va en rojo con una
 * ALTA; «dentro de su tolerancia» se lista pero no pinta (llegó tarde y le alcanzó la bolsa). El día en curso no
 * cuenta: todavía no termina.
 */
export function irregularidadesDe(p: HrPersonaAsistencia, o: { hoy: string; desayunoAlertaMin: number }): Irregularidad[] {
  const out: Irregularidad[] = [];
  for (const s of p.semanas) for (const d of s.dias) {
    if (d.fecha >= o.hoy) continue;
    if (d.estado === 'justificado' || d.estado === 'descanso') continue;
    if ((d.incidencias ?? []).some((i) => !NO_JUSTIFICAN.has(i.tipo))) continue;
    const base = { fecha: d.fecha };
    if (d.estado === 'falta') out.push({ ...base, nivel: 'alta', tipo: 'falta', texto: 'Falta' });
    // El retardo sólo acusa si el número se puede usar: con el horario por confirmar el minuto no es de fiar.
    if (d.retardoRealMin > 0 && p.usable) {
      const extra = d.atrasoMin > d.retardoRealMin ? ` (${d.retardoRealMin} fuera de tolerancia)` : '';
      out.push({ ...base, nivel: 'alta', tipo: 'retardo', texto: `Llegó ${Math.max(d.atrasoMin, d.retardoRealMin)} min tarde${extra}` });
    } else if (d.atrasoMin > 0 && p.usable) {
      out.push({ ...base, nivel: 'alta', tipo: 'tolerancia', texto: `Llegó ${d.atrasoMin} min tarde (dentro de su tolerancia)` });
    }
    if ((d.desayunoExcesoMin || 0) >= o.desayunoAlertaMin) out.push({ ...base, nivel: 'alta', tipo: 'desayuno', texto: `Desayuno +${d.desayunoExcesoMin} min` });
    if (d.estado === 'marca_faltante') out.push({ ...base, nivel: 'baja', tipo: 'una_marca', texto: 'Sólo checó una vez' });
    if (d.atipico) out.push({ ...base, nivel: 'baja', tipo: 'atipico', texto: 'Fuera de su horario' });
  }
  // `[RH.15.10]` La semana contra la LEY (no contra su horario): lo que pasa de la jornada máxima del año es tiempo
  // extra, y lo que pasa del tope de horas extra se paga al triple. ALTA si hay triples: es dinero y una multa posible.
  for (const s of p.semanas) {
    const l = s.legal;
    if (!l || !l.excedenteMin) continue;
    const triple = l.triplesMin ? `; ${horasTexto(l.triplesMin)} pasan del tope de ${l.extraMaxMin / 60} h extra y se pagan al triple` : '';
    out.push({
      fecha: s.inicio, nivel: l.triplesMin ? 'alta' : 'baja', tipo: 'jornada_legal',
      texto: `Semana de ${horasTexto(s.minutosTrabajados)}: ${horasTexto(l.excedenteMin)} sobre la jornada legal de ${l.jornadaMaxMin / 60} h${triple}`,
    });
  }
  return out;
}

/** Cuántas de cada nivel, sin contar las que caben en la tolerancia (ésas no pintan). */
export function cuentaIrregular(irr: Irregularidad[], nivel: NivelIrregularidad): number {
  return irr.filter((i) => i.nivel === nivel && i.tipo !== 'tolerancia').length;
}

// ── Lo que cuentan las pestañas ─────────────────────────────────────────────────────────────

/** Quien se pasó de la tolerancia de su semana (con su número usable: el resto se lista aparte, «por confirmar»). */
export function rebasados(d: HrAsistenciaResponse | null): { usables: HrPersonaAsistencia[]; porConfirmar: HrPersonaAsistencia[] } {
  const con = (d?.personas ?? []).filter((p) => p.retardoRealMin > 0).sort((a, b) => b.retardoRealMin - a.retardoRealMin);
  return { usables: con.filter((p) => p.usable), porConfirmar: con.filter((p) => !p.usable) };
}

export interface FaltaDia { persona: HrPersonaAsistencia; fecha: string; inc: string; }

/** Las faltas del periodo, día por día, SIN el día de hoy (todavía no termina). */
export function faltasDelPeriodo(d: HrAsistenciaResponse | null, hoy: string): FaltaDia[] {
  const out: FaltaDia[] = [];
  for (const p of d?.personas ?? []) for (const s of p.semanas) for (const dia of s.dias) {
    if (dia.estado !== 'falta' || dia.fecha >= hoy) continue;
    out.push({ persona: p, fecha: dia.fecha, inc: (dia.incidencias ?? []).map((i) => i.codigo).join('·') });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.persona.nombreCompleto || a.persona.nombre).localeCompare(b.persona.nombreCompleto || b.persona.nombre));
}

export interface SalidaTemprana { persona: HrPersonaAsistencia; dia: HrDiaAsistencia; faltoMin: number; saldoMin: number | null; }

/**
 * `[RH.30.7]` Las salidas tempranas del periodo que nadie ha capturado. Sin hoy (no ha terminado) y sin el día que ya tiene una
 * incidencia por calificar. Primero quien tiene horas extra para cubrirla; luego por día y nombre. Saldo null = no se pudo leer.
 */
/** `[RH.30.8]` Lo mínimo de una incidencia que espera calificación para la lista de salidas. */
export type SalidaPendiente = Pick<IncidenciaPendiente, 'person_code' | 'date_from' | 'date_to'> & { incident_type?: string; minutes?: number | null };

/** `[RH.30.8]` Los minutos de «Uso de horas extra» ya capturados que esperan calificación: todavía no bajan del saldo, pero ya están tomados. */
export const usosPendientes = (pendientes: readonly SalidaPendiente[], codigo: string): number =>
  pendientes.filter((i) => i.person_code === codigo && i.incident_type === 'horas_extra').reduce((t, i) => t + Math.max(0, i.minutes ?? 0), 0);

/**
 * `[RH.30.8]` El saldo para proponer en el globo de un día: si el día está en la lista, el que le queda ahí; si no, el
 * saldo menos los usos que esperan calificación. null = no se pudo leer (no es cero).
 */
export function saldoParaElDia(salidas: readonly SalidaTemprana[], pendientes: readonly SalidaPendiente[], saldos: Map<string, number> | null, codigo: string, fecha: string): number | null {
  const fila = salidas.find((s) => s.persona.codigo === codigo && s.dia.fecha === fecha);
  if (fila) return fila.saldoMin;
  return saldos ? Math.max(0, (saldos.get(codigo) ?? 0) - usosPendientes(pendientes, codigo)) : null;
}

export function salidasSinCapturar(
  d: HrAsistenciaResponse | null, hoy: string, pendientes: readonly SalidaPendiente[], saldos: Map<string, number> | null,
): SalidaTemprana[] {
  const out: SalidaTemprana[] = [];
  for (const p of d?.personas ?? []) {
    // `[RH.30.8]` El saldo que queda para cada día, en orden: sin lo que ya espera calificación como «Uso de horas extra»
    // ni lo que se propuso para sus días anteriores. Si no, dos salidas proponían gastar el mismo saldo dos veces.
    let queda = saldos ? Math.max(0, (saldos.get(p.codigo) ?? 0) - usosPendientes(pendientes, p.codigo)) : null;
    const dias = p.semanas.flatMap((s) => s.dias).sort((a, b) => a.fecha.localeCompare(b.fecha));
    for (const dia of dias) {
      if (!dia.faltoPorSalirMin || dia.fecha >= hoy) continue;
      if (pendientes.some((i) => i.person_code === p.codigo && i.date_from <= dia.fecha && (i.date_to || i.date_from) >= dia.fecha)) continue;
      out.push({ persona: p, dia, faltoMin: dia.faltoPorSalirMin, saldoMin: queda });
      if (queda !== null) queda = Math.max(0, queda - Math.min(dia.faltoPorSalirMin, queda));
    }
  }
  const nombre = (x: SalidaTemprana) => x.persona.nombreCompleto || x.persona.nombre;
  return out.sort((a, b) => Number((b.saldoMin ?? 0) > 0) - Number((a.saldoMin ?? 0) > 0) || a.dia.fecha.localeCompare(b.dia.fecha) || nombre(a).localeCompare(nombre(b), 'es'));
}

/** `[RH.34.1]` Un día en que trabajó sin comer y nadie lo ha confirmado. */
export interface SinComer { persona: HrPersonaAsistencia; dia: HrDiaAsistencia; comidaMin: number; extraMin: number; }

/**
 * `[RH.34.1]` Los días del periodo en que checó sólo entrada y salida y su horario trae comida (lo decide el servidor:
 * `sinComerMin`). Sin hoy (no ha terminado) y sin el día que ya tiene una incidencia por calificar. Primero el que más
 * horas extra le daría confirmarlo; luego por día y nombre. Nada cuenta solo: RH lo confirma y otra persona lo califica.
 */
export function sinComerSinConfirmar(d: HrAsistenciaResponse | null, hoy: string, pendientes: readonly SalidaPendiente[]): SinComer[] {
  const out: SinComer[] = [];
  for (const p of d?.personas ?? []) {
    for (const dia of p.semanas.flatMap((s) => s.dias)) {
      if (!dia.sinComerMin || !dia.extraSinComerMin || dia.fecha >= hoy) continue;
      if (pendientes.some((i) => i.person_code === p.codigo && i.date_from <= dia.fecha && (i.date_to || i.date_from) >= dia.fecha)) continue;
      out.push({ persona: p, dia, comidaMin: dia.sinComerMin, extraMin: dia.extraSinComerMin });
    }
  }
  const nombre = (x: SinComer) => x.persona.nombreCompleto || x.persona.nombre;
  return out.sort((a, b) => b.extraMin - a.extraMin || a.dia.fecha.localeCompare(b.dia.fecha) || nombre(a).localeCompare(nombre(b), 'es'));
}

// ── Agrupado por departamento ───────────────────────────────────────────────────────────────

export const SIN_DEPARTAMENTO = 'SIN DEPARTAMENTO';

/** Palabras de relleno en secciones y nombres de plaza heredados de Mega Talento («SUC.», «STAFF»…). */
const RELLENO_PLAZA = new Set(['SUC', 'SUCURSAL', 'STAFF', 'PLAZA', 'RELOJ']);
const normPlaza = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ')
    .split(' ').filter((w) => w && !RELLENO_PLAZA.has(w)).join(' ');

/**
 * `[RH.21]` H5 — ¿La sección lleva el nombre de OTRA plaza? Devuelve el nombre de esa plaza, o null.
 *
 * La sección es sólo un grupo del reporte de la plaza donde la persona checa; la plaza la decide el RELOJ. Las
 * secciones heredadas de Mega Talento mezclaban áreas con plazas («PH» dentro de 8-Esquinas, «STAFF LA PIEDAD» en otras
 * cinco), y elegir una así PARECE mover a la persona de plaza sin moverla (medido el 2026-11-25: ~15 personas). La
 * ficha lo usa para decirlo ANTES de guardar. Compara por palabras completas: «PH» es «Sucursal PH», no «PHILIPS».
 */
export function plazaEnLaSeccion(seccion: string | null | undefined, plazas: ReadonlyArray<{ code: string; name: string }>, actual: string | null): string | null {
  const s = normPlaza(String(seccion || ''));
  if (!s) return null;
  for (const p of plazas) {
    if (p.code === actual) continue;
    const n = normPlaza(p.name);
    if (!n) continue;
    if (s === n || ` ${s} `.includes(` ${n} `) || ` ${n} `.includes(` ${s} `)) return p.name;
  }
  return null;
}

/** El departamento como lo lee RH: el nombre (sin el código interno), en mayúsculas. */
export function departamentoDe(p: HrPersonaAsistencia): string {
  const d = String(p.departamento || '').split(' · ')[0].trim();
  return d ? d.toUpperCase() : SIN_DEPARTAMENTO;
}

export interface GrupoDepartamento { departamento: string; personas: HrPersonaAsistencia[]; total: number; }

/**
 * Las personas por departamento, en orden alfabético y con «SIN DEPARTAMENTO» al final. `total` es el departamento
 * COMPLETO (para decir «3 de 8» cuando hay filtro), y el orden de las personas, por nombre.
 */
export function porDepartamento(todas: HrPersonaAsistencia[], visibles: HrPersonaAsistencia[]): GrupoDepartamento[] {
  const total = new Map<string, number>();
  for (const p of todas) total.set(departamentoDe(p), (total.get(departamentoDe(p)) ?? 0) + 1);
  const grupos = new Map<string, HrPersonaAsistencia[]>();
  for (const p of visibles) {
    const k = departamentoDe(p);
    if (!grupos.has(k)) grupos.set(k, []);
    (grupos.get(k) as HrPersonaAsistencia[]).push(p);
  }
  const nombre = (p: HrPersonaAsistencia) => p.nombreCompleto || p.nombre;
  return [...grupos.entries()]
    .sort(([a], [b]) => (a === SIN_DEPARTAMENTO ? 1 : b === SIN_DEPARTAMENTO ? -1 : a.localeCompare(b)))
    .map(([departamento, personas]) => ({
      departamento, total: total.get(departamento) ?? personas.length,
      personas: personas.slice().sort((a, b) => nombre(a).localeCompare(nombre(b))),
    }));
}

/** «solo SISTEMAS», «solo 3 personas», «solo Daniela Ortiz»: los reportes parciales dicen que lo son (regla 8 de RH). */
export function etiquetaParcial(o: {
  unica: HrPersonaAsistencia | null; departamentos: string[]; buscar: string; soloIrregulares: boolean;
  /** `[RH.13.5]` Cuántas personas sueltas se eligieron (fuera de los departamentos enteros). */
  sueltas?: number;
}): string {
  if (o.unica) return `solo ${o.unica.nombreCompleto || o.unica.nombre}`;
  const partes: string[] = [];
  const n = o.sueltas ?? 0;
  const mas = n ? ` y ${n} persona${n === 1 ? '' : 's'} más` : '';
  if (o.departamentos.length === 1) partes.push(`solo ${o.departamentos[0]}${mas}`);
  else if (o.departamentos.length > 1) partes.push(`solo ${o.departamentos.length} departamentos${mas}`);
  else if (n) partes.push(`solo ${n} persona${n === 1 ? '' : 's'}`);
  if (o.buscar.trim()) partes.push(`quien coincide con «${o.buscar.trim()}»`);
  if (o.soloIrregulares) partes.push('sólo con irregularidades');
  return partes.join(' · ');
}

// ── `[RH.18.7]` La semana en rejilla (pantalla): la incidencia como BLOQUE en su día, y los totales por día ──────────
// Sólo para la pantalla: el PDF y el Excel (el papel de RH) siguen con `celdaDe` tal cual.

/** El grupo de una incidencia: decide su tinte (Q.6: determinista, sutil, con leyenda y nunca sin su nombre). */
export type GrupoIncidencia = 'permiso' | 'salud' | 'vacaciones' | 'horario' | 'otros';
/** El nombre de cada grupo, para la leyenda (en este orden). */
export const GRUPOS_INCIDENCIA: ReadonlyArray<{ grupo: GrupoIncidencia; nombre: string }> = [
  { grupo: 'permiso', nombre: 'Permisos' },
  { grupo: 'salud', nombre: 'Incapacidad y salud' },
  { grupo: 'vacaciones', nombre: 'Vacaciones y descanso' },
  { grupo: 'horario', nombre: 'Horario distinto' },
  { grupo: 'otros', nombre: 'Otros' },
];
const GRUPO_DE_TIPO: Readonly<Record<string, GrupoIncidencia>> = {
  permiso_sin_goce: 'permiso', permiso_con_goce: 'permiso',
  incapacidad: 'salud', paternidad: 'salud', maternidad: 'salud', riesgo_trabajo: 'salud',
  vacaciones: 'vacaciones', descanso: 'vacaciones', cambio_descanso: 'vacaciones',
  horario_distinto: 'horario', desayuno_distinto: 'horario', comida_distinta: 'horario', horas_extra: 'horario',
};
export const grupoDeTipo = (tipo: string): GrupoIncidencia => GRUPO_DE_TIPO[tipo] ?? 'otros';

/** El nombre corto que cabe en la celda (el completo va en el `title`). */
const NOMBRE_CORTO: Readonly<Record<string, string>> = {
  vacaciones: 'Vacaciones', permiso_sin_goce: 'Permiso s/goce', permiso_con_goce: 'Permiso c/goce', falta_injustificada: 'Falta injust.',
  incapacidad: 'Incapacidad', paternidad: 'Paternidad', maternidad: 'Maternidad', riesgo_trabajo: 'Riesgo trabajo',
  amonestacion: 'Amonestación', semana_reducida: 'Sem. reducida', horas_extra: 'Usó h. extra', visita_fuera: 'Visita fuera',
  pago_horas_extra: 'Pago h. extra', otros: 'Otros', horario_distinto: 'Horario dist.', desayuno_distinto: 'Desayuno dist.',
  comida_distinta: 'Comida dist.', cambio_descanso: 'Cambio desc.', descanso: 'Descanso',
};

export interface BloqueIncidencia {
  tipo: string;
  grupo: GrupoIncidencia;
  /** Lo que cabe en la celda: «Vacaciones», «Permiso s/goce». */
  nombre: string;
  /** El nombre completo y la nota, para el `title`. */
  titulo: string;
  /** Capturada y todavía sin calificar: se ve (con borde punteado) aunque todavía no cuente. */
  pendiente: boolean;
}

/** Lo mínimo de una incidencia capturada sin calificar (`HrIncidenciaDto`), para no atar esta lógica al DTO entero. */
export interface IncidenciaPendiente { person_code: string; incident_type: string; date_from: string; date_to: string; note: string | null }

/**
 * `[RH.18.7]` Los bloques de incidencia de una celda: las que ya cuentan (las del día o del periodo, como `celdaDe`) y las
 * capturadas por calificar. En su día de descanso, lo que justifica no se pinta (`[RH.6.2]`: su descanso no se vuelve
 * vacaciones); sí lo que no justifica.
 */
export function bloquesDeCelda(
  p: HrPersonaAsistencia, dias: Map<string, HrDiaAsistencia>, fecha: string,
  pendientes: readonly IncidenciaPendiente[], etiquetas: ReadonlyMap<string, string>,
): BloqueIncidencia[] {
  const d = dias.get(fecha);
  let incs = d?.incidencias?.length ? d.incidencias : p.incidencias.filter((i) => i.desde <= fecha && i.hasta >= fecha);
  if (d?.estado === 'descanso') incs = incidenciasEnDescanso(incs).otras;
  const bloque = (tipo: string, etiqueta: string, nota: string | null | undefined, pendiente: boolean): BloqueIncidencia => ({
    tipo, grupo: grupoDeTipo(tipo), nombre: NOMBRE_CORTO[tipo] ?? etiqueta,
    titulo: etiqueta + (nota ? ` — ${nota}` : '') + (pendiente ? ' (por calificar)' : ''), pendiente,
  });
  return [
    ...incs.map((i) => bloque(i.tipo, i.etiqueta, i.nota, false)),
    ...pendientes.filter((x) => x.person_code === p.codigo && x.date_from <= fecha && x.date_to >= fecha)
      .map((x) => bloque(x.incident_type, etiquetas.get(x.incident_type) ?? NOMBRE_CORTO[x.incident_type] ?? x.incident_type, x.note, true)),
  ];
}

/** `[RH.18.7]` Lo de un día en la tabla: las horas de lo que se ve y cuántos checaron (sin checar no cuenta). */
export function totalesPorDia(personas: readonly HrPersonaAsistencia[], fechas: readonly string[]): Array<{ fecha: string; min: number; checaron: number }> {
  const porPersona = personas.map((p) => diasPorFecha(p));
  return fechas.map((fecha) => {
    let min = 0, checaron = 0;
    for (const dias of porPersona) {
      const d = dias.get(fecha);
      if (!d || !(d.entrada || d.hora)) continue;
      checaron++;
      min += d.netasMin || 0;
    }
    return { fecha, min, checaron };
  });
}
