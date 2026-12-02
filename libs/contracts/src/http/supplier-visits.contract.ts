/**
 * `[PQ.3.13]` Compras › Proveedores › Citas › **Visitas por WhatsApp** — el vocabulario (anexo C §10.4 y §10.25; DC20,
 * DC21, DC57–DC60).
 *
 * Dos sentidos (DC20): el proveedor pide visita y se le ofrecen horarios; Mega Dulces pide visita, con motivo. La Suite
 * toma los huecos libres de quien recibe (su horario de visitas menos sus reuniones y los horarios ya ofrecidos, DC57),
 * arma el mensaje con los tres primeros (DC60) y abre WhatsApp con el texto escrito (`wa.me`, sin BSP). La Suite NO lee
 * la respuesta: la persona marca el horario que eligió el ejecutivo y la visita queda agendada en Citas.
 *
 * Tablas: `commercial.supplier_visit_hours`, `commercial.supplier_executives`, `commercial.supplier_visit_offers` y
 * `commercial.supplier_visit_offer_slots` (migración de `[PQ.3.13]`). Sus CHECK aceptan EXACTAMENTE las listas de este
 * archivo. Sólo tipos, constantes y funciones puras: no lee el reloj ni la base.
 */
import type { TipoReunion } from './supplier-meetings.contract';
// El día de la semana ISO (1 = lunes … 7 = domingo) ya existe para las normas de las checklists: uno solo (ADR-056).
import { diaSemanaIso } from '../work/checklist.contract';

/** DC59: cuánto dura cada tipo de visita, en minutos. Con esto se calculan los huecos. */
export const DURACION_VISITA_MIN: Readonly<Record<TipoReunion, number>> = {
  executive: 60,
  business_review: 90,
  work_plan: 120,
};

/** Quién pidió la visita (DC20). Cuando la pide Mega Dulces, el motivo es obligatorio. */
export type OrigenVisita = 'supplier' | 'mega_dulces';
export const ORIGENES_VISITA: readonly OrigenVisita[] = ['supplier', 'mega_dulces'];
export const ETIQUETA_ORIGEN_VISITA: Readonly<Record<OrigenVisita, string>> = {
  supplier: 'La pidió el proveedor',
  mega_dulces: 'La pidió Mega Dulces',
};

/**
 * El estado guardado de una oferta. `waiting` = esperando que el ejecutivo elija; `scheduled` = eligió y la visita quedó
 * en Citas; `cancelled` = ya no procede (con nota). «Vencida» NO se guarda: se deriva de que todos sus horarios pasaron.
 */
export type EstadoOfertaVisita = 'waiting' | 'scheduled' | 'cancelled';
export const ESTADOS_OFERTA_VISITA: readonly EstadoOfertaVisita[] = ['waiting', 'scheduled', 'cancelled'];

/** Cómo va, para la persona (derivado del estado y del reloj). */
export type SituacionOfertaVisita = 'esperando' | 'vencida' | 'agendada' | 'cancelada';
export const ETIQUETA_SITUACION_OFERTA_VISITA: Readonly<Record<SituacionOfertaVisita, string>> = {
  esperando: 'Esperando respuesta',
  vencida: 'Vencida',
  agendada: 'Agendada',
  cancelada: 'Cancelada',
};

/** Los topes: el CHECK de las tablas tiene los mismos. */
export const LIMITES_VISITA = {
  /** Los horarios que se ofrecen (DC60). */
  horarios: 3,
  /** Cuántos días adelante se buscan huecos, a partir de mañana. */
  dias_busqueda: 28,
  /** Cada cuántos minutos puede empezar una visita dentro del horario. */
  paso_min: 30,
  /** Rangos del horario de visitas de una persona. */
  rangos: 21,
  motivo: 500,
  nombre: 120,
  nota: 500,
  /** Las ofertas cerradas (agendadas, canceladas) que se ven: las más recientes. */
  recientes: 30,
} as const;

/** Un rango del horario de visitas: día de la semana ISO (1 = lunes … 7 = domingo) y horas de la Ciudad de México. */
export interface RangoVisitas {
  readonly weekday: number;
  /** `HH:MM`. */
  readonly start_time: string;
  /** `HH:MM`, el mismo día, después del inicio. */
  readonly end_time: string;
}

export const DIAS_SEMANA_ISO: readonly string[] = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** `POST /compras/proveedores/visitas/horario` — el horario de quien lo guarda (la lista completa: reemplaza el anterior). */
export interface GuardarHorarioDto {
  rangos: RangoVisitas[];
}

/** El horario de visitas de una persona. */
export interface HorarioVisitas {
  readonly user_id: string;
  readonly nombre: string;
  readonly rangos: readonly RangoVisitas[];
  /** Quién lo cambió por última vez y cuándo (`null` si nunca se declaró). */
  readonly actualizado_por: string | null;
  readonly actualizado_at: string | null;
}

/** Un horario libre, en la hora de la Ciudad de México. */
export interface HuecoVisita {
  /** `AAAA-MM-DD`. */
  readonly date: string;
  readonly start_time: string;
  readonly end_time: string;
}

/** `GET /compras/proveedores/visitas/huecos?host=&kind=` — los tres primeros huecos de quien recibe, o por qué no hay. */
export interface HuecosVisita {
  readonly host: { readonly user_id: string; readonly nombre: string };
  readonly kind: TipoReunion;
  readonly duracion_min: number;
  readonly huecos: readonly HuecoVisita[];
  /** `null` si hay los tres; si no, por qué (sin horario declarado, o no alcanzan en las próximas semanas). */
  readonly falta: string | null;
}

/** El ejecutivo del proveedor (DC58: uno por proveedor), dato propio de la Suite. */
export interface EjecutivoProveedor {
  readonly supplier_code: string;
  readonly name: string;
  /** Normalizado (`52` + 10 dígitos) o `null` si no se capturó. */
  readonly whatsapp: string | null;
  readonly updated_by: string | null;
  readonly updated_at: string;
}

/** `GET /compras/proveedores/visitas/ejecutivo/:codigo` — el ejecutivo guardado y los teléfonos que trae Kepler. */
export interface ContactoVisita {
  readonly supplier_code: string;
  readonly supplier_name: string | null;
  readonly ejecutivo: EjecutivoProveedor | null;
  /**
   * Los teléfonos de la ficha del acreedor en Kepler (`kdxd.c7`, uno por sucursal, sin repetir). NO se sabe si son del
   * ejecutivo o del conmutador: se muestran para copiarlos, nunca se usan solos. `null` = no se pudo leer Kepler.
   */
  readonly telefonos_kepler: readonly string[] | null;
}

/** `POST /compras/proveedores/visitas` — ofrecer horarios (el proveedor pidió) o pedir visita (Mega Dulces, con motivo). */
export interface CrearOfertaVisitaDto {
  supplier_code: string;
  kind: TipoReunion;
  /** Sólo y siempre en el plan de trabajo (DC12), como al agendarlo en Citas. */
  work_plan_year?: number | null;
  origin: OrigenVisita;
  /** Obligatorio si la pide Mega Dulces; si la pidió el proveedor, lo que quiere tratar (opcional). */
  reason?: string | null;
  /** Quién recibe la visita; sin él, quien la ofrece. Tiene que agendar Citas. */
  host_user_id?: string | null;
  executive: { name: string; whatsapp?: string | null };
  /** El acuerdo del que sale, si se pide desde uno. */
  agreement_id?: string | null;
}

/** Un horario ofrecido, con su id (para marcar el que eligió). */
export interface HorarioOfrecido extends HuecoVisita {
  readonly id: string;
  readonly position: number;
  /** Ya pasó: no se puede elegir. */
  readonly paso: boolean;
}

/** Una oferta de horarios, como la ve la persona. */
export interface OfertaVisita {
  readonly id: string;
  readonly supplier_code: string;
  readonly supplier_name: string | null;
  readonly kind: TipoReunion;
  readonly work_plan_year: number | null;
  readonly origin: OrigenVisita;
  readonly reason: string | null;
  readonly host: { readonly user_id: string; readonly nombre: string };
  readonly executive_name: string;
  readonly executive_whatsapp: string | null;
  readonly status: EstadoOfertaVisita;
  readonly situacion: SituacionOfertaVisita;
  readonly horarios: readonly HorarioOfrecido[];
  /** El mensaje que se mandó y su liga de WhatsApp (para volver a abrirla). */
  readonly mensaje: string;
  readonly whatsapp_url: string;
  readonly meeting_id: string | null;
  readonly agreement_id: string | null;
  readonly created_by: string | null;
  readonly created_at: string;
  readonly closed_by: string | null;
  readonly closed_at: string | null;
  readonly closing_note: string | null;
}

/** `GET /compras/proveedores/visitas` — lo que espera respuesta (con las vencidas) y lo último que se cerró. */
export interface ListaVisitas {
  readonly hoy: string;
  readonly esperando: readonly OfertaVisita[];
  readonly recientes: { readonly total: number; readonly tope: number; readonly ofertas: readonly OfertaVisita[] };
  /** El horario de visitas de quien mira. */
  readonly mi_horario: HorarioVisitas;
}

/** Lo que regresa ofrecer horarios: la oferta guardada, con su mensaje y su liga de WhatsApp. */
export type OfertaGuardada = OfertaVisita;

/** `POST /compras/proveedores/visitas/:id/elegir` — el horario que eligió el ejecutivo. */
export interface ElegirHorarioDto {
  slot_id: string;
}

/** `POST /compras/proveedores/visitas/:id/cancelar` — ya no procede, con nota. */
export interface CancelarOfertaDto {
  note: string;
}

// ── El mensaje (puro: lo usa el servidor para guardarlo y la pantalla para mostrarlo) ──────────────────────────────

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «martes 8 de diciembre, de 10:00 a 11:00». */
export function huecoEnPalabras(h: HuecoVisita): string {
  const [, m, d] = h.date.split('-').map(Number);
  return `${DIAS_SEMANA_ISO[diaSemanaIso(h.date) - 1]} ${d} de ${MESES[m - 1]}, de ${h.start_time} a ${h.end_time}`;
}

/**
 * El mensaje que se le manda al ejecutivo: quién escribe, para qué (lo que pidió el proveedor o el motivo de Mega
 * Dulces), los horarios numerados y la pregunta. Sin montos ni datos internos.
 */
export function mensajeVisita(a: {
  readonly ejecutivo: string;
  readonly quien: string;
  readonly origin: OrigenVisita;
  readonly reason: string | null;
  readonly huecos: readonly HuecoVisita[];
}): string {
  const saludo = `Hola, ${a.ejecutivo.trim()}. Le escribe ${a.quien.trim()}, de Compras de Mega Dulces.`;
  const para = a.origin === 'mega_dulces'
    ? `Nos gustaría que nos visitara${a.reason ? ` para ${a.reason.trim().replace(/[.\s]+$/, '')}` : ''}.`
    : `Sobre la visita que nos pidió${a.reason ? ` (${a.reason.trim().replace(/[.\s]+$/, '')})` : ''}:`;
  const lista = a.huecos.map((h, i) => `${i + 1}) ${huecoEnPalabras(h)}`);
  return [saludo, para, 'Le propongo estos horarios:', ...lista, '¿Cuál le acomoda? Con su respuesta la dejamos agendada.'].join('\n');
}
