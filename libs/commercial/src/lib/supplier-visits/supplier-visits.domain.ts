import {
  LIMITES_VISITA, ORIGENES_VISITA, PRIMER_ANIO_PLAN, TIPOS_REUNION, ULTIMO_ANIO_PLAN, diaSemanaIso, sumarDias,
  type CrearOfertaVisitaDto, type EstadoOfertaVisita, type HuecoVisita, type OrigenVisita, type RangoVisitas,
  type SituacionOfertaVisita, type TipoReunion,
} from '@megadulces/contracts';
// El WhatsApp de México se normaliza con el MISMO ayudante del aviso de pago (`[PGP.193]`): uno solo (ADR-056).
import { normalizarWhatsApp } from '@megadulces/contracts/finance/aviso-de-pago';

/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › Visitas por WhatsApp — el dominio, sin base de datos (C1).
 *
 * Plan: anexo C §10.4 y §10.25 (DC20, DC21, DC57–DC60). Puras: no leen el reloj (`hoy`/`ahora` llegan como argumento)
 * ni la base. Las horas son de la Ciudad de México, en texto `HH:MM`; lo ocupado llega ya en esa hora (lo convierte la
 * base, que sabe de zonas horarias).
 */

export class VisitasError extends Error {
  constructor(readonly tipo: 'no_encontrada' | 'invalida' | 'conflicto', mensaje: string) {
    super(mensaje);
  }
}

const invalida = (m: string) => new VisitasError('invalida', m);
const conflicto = (m: string) => new VisitasError('conflicto', m);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

export const aMinutos = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const aHora = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** La visita más corta (DC59): un rango del horario más corto no alcanza para ninguna. */
const MINIMO_RANGO = 60;

/**
 * El horario de visitas que guarda una persona (DC21): la lista COMPLETA (vacía = ya no recibe). Cada rango, un día ISO
 * y dos horas `HH:MM` con al menos una hora entre ellas; los del mismo día no se enciman (tocarse sí: 10–12 y 12–14).
 * Regresa los rangos ordenados por día y hora.
 */
export function validarHorario(dto: unknown): RangoVisitas[] {
  const xs = (dto as { rangos?: unknown } | null)?.rangos;
  if (!Array.isArray(xs)) throw invalida('Falta el horario de visitas.');
  if (xs.length > LIMITES_VISITA.rangos) throw invalida(`El horario de visitas admite hasta ${LIMITES_VISITA.rangos} rangos.`);
  const rangos: RangoVisitas[] = xs.map((x: unknown) => {
    const r = (x ?? {}) as { weekday?: unknown; start_time?: unknown; end_time?: unknown };
    const weekday = Number(r.weekday);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) throw invalida('Cada rango necesita su día de la semana.');
    const ini = texto(r.start_time);
    const fin = texto(r.end_time);
    if (!HHMM.test(ini) || !HHMM.test(fin)) throw invalida(`El ${DIAS[weekday - 1]}: las horas van como 10:00.`);
    if (aMinutos(fin) - aMinutos(ini) < MINIMO_RANGO) {
      throw invalida(`El ${DIAS[weekday - 1]} de ${ini} a ${fin}: un rango de menos de una hora no alcanza para ninguna visita.`);
    }
    return { weekday, start_time: ini, end_time: fin };
  }).sort((a, b) => a.weekday - b.weekday || aMinutos(a.start_time) - aMinutos(b.start_time));
  for (let i = 1; i < rangos.length; i++) {
    const a = rangos[i - 1];
    const b = rangos[i];
    if (a.weekday === b.weekday && aMinutos(b.start_time) < aMinutos(a.end_time)) {
      throw invalida(`El ${DIAS[a.weekday - 1]}: los rangos de ${a.start_time} a ${a.end_time} y de ${b.start_time} a ${b.end_time} se enciman.`);
    }
  }
  return rangos;
}

/** Algo que ya ocupa a quien recibe, en la hora de México: una reunión abierta o un horario ofrecido que espera (DC57). */
export interface Ocupado {
  readonly fecha: string;
  readonly desde_min: number;
  readonly hasta_min: number;
}

/**
 * Los huecos libres de quien recibe (DC21, DC57, DC60): su horario de visitas menos lo ocupado, desde `desde` (mañana)
 * y por `dias` días; una visita empieza cada `paso_min` dentro de cada rango y dura `duracion_min`. Los `cuantos`
 * primeros, aunque caigan el mismo día (DC60). Tocarse no es encimarse: una que termina a las 11 deja libre las 11.
 */
export function huecosLibres(a: {
  readonly horario: readonly RangoVisitas[];
  readonly ocupados: readonly Ocupado[];
  readonly desde: string;
  readonly dias: number;
  readonly duracion_min: number;
  readonly paso_min: number;
  readonly cuantos: number;
}): HuecoVisita[] {
  const out: HuecoVisita[] = [];
  if (!a.horario.length || a.duracion_min <= 0 || a.paso_min <= 0) return out;
  const porFecha = new Map<string, Ocupado[]>();
  for (const o of a.ocupados) porFecha.set(o.fecha, [...(porFecha.get(o.fecha) ?? []), o]);
  for (let d = 0; d < a.dias && out.length < a.cuantos; d++) {
    const fecha = sumarDias(a.desde, d);
    const wd = diaSemanaIso(fecha);
    const ocupados = porFecha.get(fecha) ?? [];
    for (const r of a.horario.filter((x) => x.weekday === wd)) {
      const fin = aMinutos(r.end_time);
      for (let s = aMinutos(r.start_time); s + a.duracion_min <= fin && out.length < a.cuantos; s += a.paso_min) {
        const e = s + a.duracion_min;
        if (ocupados.some((o) => o.desde_min < e && s < o.hasta_min)) continue;
        out.push({ date: fecha, start_time: aHora(s), end_time: aHora(e) });
        // Lo que se acaba de proponer también ocupa: el siguiente no se le encima.
        ocupados.push({ fecha, desde_min: s, hasta_min: e });
      }
    }
  }
  return out;
}

/** Por qué no hay los `cuantos` huecos (o `null` si sí): sin horario declarado no se inventan (DC21). */
export function porQueFaltanHuecos(a: { readonly nombre: string; readonly horario: readonly RangoVisitas[]; readonly huecos: number; readonly cuantos: number; readonly dias: number }): string | null {
  if (!a.horario.length) return `${a.nombre} no tiene horario de visitas declarado: sin él la Suite no inventa huecos.`;
  if (a.huecos >= a.cuantos) return null;
  const semanas = Math.round(a.dias / 7);
  if (!a.huecos) return `En las próximas ${semanas} semanas no queda ningún hueco libre en el horario de visitas de ${a.nombre}.`;
  return `En las próximas ${semanas} semanas sólo ${a.huecos === 1 ? 'queda 1 hueco libre' : `quedan ${a.huecos} huecos libres`} en el horario de visitas de ${a.nombre}.`;
}

export interface OfertaNormalizada {
  readonly supplier_code: string;
  readonly kind: TipoReunion;
  readonly work_plan_year: number | null;
  readonly origin: OrigenVisita;
  readonly reason: string | null;
  readonly host_user_id: string | null;
  readonly executive: { readonly name: string; readonly whatsapp: string | null };
  readonly agreement_id: string | null;
}

/**
 * Ofrecer horarios o pedir visita (DC20). Cuando la pide Mega Dulces, el motivo es obligatorio. El ejecutivo, con nombre;
 * su WhatsApp, si llega, tiene que ser un número de México (sin él, WhatsApp deja elegir el chat).
 */
export function validarOferta(dto: CrearOfertaVisitaDto): OfertaNormalizada {
  if (!dto || typeof dto !== 'object') throw invalida('Faltan los datos de la visita.');
  const supplier_code = texto(dto.supplier_code);
  if (!supplier_code) throw invalida('Elige el proveedor.');
  if (!TIPOS_REUNION.includes(dto.kind)) throw invalida('Elige el tipo de visita.');
  let work_plan_year: number | null = null;
  if (dto.kind === 'work_plan') {
    const y = Number(dto.work_plan_year);
    if (!Number.isInteger(y) || y < PRIMER_ANIO_PLAN || y > ULTIMO_ANIO_PLAN) throw invalida('El plan de trabajo necesita su año.');
    work_plan_year = y;
  }
  if (!ORIGENES_VISITA.includes(dto.origin)) throw invalida('Di quién pidió la visita.');
  const reason = texto(dto.reason) || null;
  if (dto.origin === 'mega_dulces' && !reason) throw invalida('Escribe el motivo: para qué necesitamos que venga.');
  if (reason && reason.length > LIMITES_VISITA.motivo) throw invalida(`El motivo, máximo ${LIMITES_VISITA.motivo} caracteres (tiene ${reason.length}).`);
  const host = texto(dto.host_user_id).toLowerCase();
  if (host && !UUID.test(host)) throw invalida('Quien recibe la visita no es válido.');
  const name = texto(dto.executive?.name);
  if (!name) throw invalida('Escribe el nombre del ejecutivo del proveedor.');
  if (name.length > LIMITES_VISITA.nombre) throw invalida(`El nombre del ejecutivo, máximo ${LIMITES_VISITA.nombre} caracteres.`);
  const crudo = texto(dto.executive?.whatsapp);
  const whatsapp = crudo ? normalizarWhatsApp(crudo) : null;
  if (crudo && !whatsapp) throw invalida('El WhatsApp del ejecutivo no es un número de México (10 dígitos).');
  const agreement = texto(dto.agreement_id).toLowerCase();
  if (agreement && !UUID.test(agreement)) throw invalida('El acuerdo no es válido.');
  return {
    supplier_code, kind: dto.kind, work_plan_year, origin: dto.origin, reason, host_user_id: host || null,
    executive: { name, whatsapp }, agreement_id: agreement || null,
  };
}

/** Cómo va una oferta, para la persona: «vencida» = espera, pero todos sus horarios ya empezaron (DC57: se vence sola). */
export function situacionOferta(o: { readonly status: EstadoOfertaVisita; readonly horarios: readonly { readonly starts_at: string }[] }, ahora: string): SituacionOfertaVisita {
  if (o.status === 'scheduled') return 'agendada';
  if (o.status === 'cancelled') return 'cancelada';
  const a = Date.parse(ahora);
  return o.horarios.length && o.horarios.every((h) => Date.parse(h.starts_at) <= a) ? 'vencida' : 'esperando';
}

/** Por qué no se puede marcar ESTE horario como el que eligió el ejecutivo (o `null` si sí). */
export function porQueNoElige(o: { readonly status: EstadoOfertaVisita }, horario: { readonly starts_at: string }, ahora: string): string | null {
  if (o.status === 'scheduled') return 'La visita ya quedó agendada.';
  if (o.status === 'cancelled') return 'La oferta está cancelada.';
  if (Date.parse(horario.starts_at) <= Date.parse(ahora)) return 'Ese horario ya pasó: ofrece otros.';
  return null;
}

/** Por qué no se puede cancelar (o `null` si sí): sólo la que espera respuesta (también la vencida). */
export function porQueNoCancela(o: { readonly status: EstadoOfertaVisita }): string | null {
  if (o.status === 'scheduled') return 'La visita ya quedó agendada: cancélala en Citas.';
  if (o.status === 'cancelled') return 'La oferta ya está cancelada.';
  return null;
}

export function exigirElegir(o: { readonly status: EstadoOfertaVisita }, horario: { readonly starts_at: string }, ahora: string): void {
  const m = porQueNoElige(o, horario, ahora);
  if (m) throw conflicto(m);
}

export function exigirCancelar(o: { readonly status: EstadoOfertaVisita }): void {
  const m = porQueNoCancela(o);
  if (m) throw conflicto(m);
}

/** La nota con que se cancela una oferta. */
export function validarNota(dto: unknown): string {
  const t = texto((dto as { note?: unknown } | null)?.note);
  if (!t) throw invalida('Escribe por qué ya no procede.');
  if (t.length > LIMITES_VISITA.nota) throw invalida(`La nota, máximo ${LIMITES_VISITA.nota} caracteres (tiene ${t.length}).`);
  return t;
}
