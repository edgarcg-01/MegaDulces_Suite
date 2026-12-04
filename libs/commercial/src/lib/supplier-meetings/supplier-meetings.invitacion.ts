import {
  diaSemanaIso, ETIQUETA_MODALIDAD_REUNION, ETIQUETA_TIPO_REUNION,
  type DestinoInvitacion, type EstadoEnvioInvitacion, type LadoParticipante, type MotivoInvitacion, type ReunionVista,
} from '@megadulces/contracts';
import type { EstadoEventoIcs, EventoIcs, PersonaIcs } from '@megadulces/platform-core';

/**
 * `[PQ.3.12]` Compras › Proveedores › Citas — la invitación de calendario por correo, sin base ni correo (C1).
 *
 * Plan: anexo C §9.5 y §10.26 (DC13, DC42, DC61–DC64). Puras: el reloj (`sello`, `ahora`) llega como argumento.
 *
 *  - A quién (DC62): la gente de la reunión con correo (Mega Dulces, el de su usuario; el proveedor, el capturado) y quien
 *    la organiza. Sin repetir un correo. Quien no tiene correo se dice: no le llegó.
 *  - La secuencia del `.ics` (DC64): sube con cada versión de la reunión (agendar, cambiar, confirmar, cancelar), así el
 *    calendario actualiza la cita en vez de duplicarla. Mandarla otra vez y avisar a quien se quitó usan la vigente.
 *  - A quien se quitó y ya la tenía (le pudo llegar cualquier invitación —una versión o «mandarla otra vez»— y no se le
 *    canceló después), se le manda la cancelación.
 */

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** «jueves 3 de diciembre, de 10:00 a 11:00» (fecha y horas de la Ciudad de México). */
export function cuandoEnPalabras(r: Pick<ReunionVista, 'date' | 'start_time' | 'end_time'>): string {
  const [, m, d] = r.date.split('-').map(Number);
  return `${DIAS[diaSemanaIso(r.date) - 1]} ${d} de ${MESES[m - 1]}, de ${r.start_time} a ${r.end_time}`;
}

/** Una persona de la reunión, con o sin correo. */
export interface Invitable {
  readonly nombre: string;
  readonly lado: LadoParticipante;
  readonly correo: string | null;
}

export interface Destinatario {
  readonly nombre: string;
  readonly lado: LadoParticipante;
  readonly correo: string;
}

/** Un intento anterior, como lo guarda la base (del más viejo al más nuevo). */
export interface RegistroPrevio {
  readonly reason: MotivoInvitacion;
  readonly sequence: number;
  readonly status: EstadoEnvioInvitacion;
  readonly recipients: readonly Destinatario[];
}

const correoDe = (c: string | null) => (c ?? '').trim().toLowerCase();

/**
 * A quién le llega: la gente con correo, sin repetir correo, y quien organiza (si tiene correo y no va ya en la lista:
 * así la cita le queda también en su calendario). Quien no tiene correo va en `faltan`, por nombre.
 */
export function destinatarios(gente: readonly Invitable[], organizador: Invitable | null): { a: Destinatario[]; faltan: DestinoInvitacion[] } {
  const a: Destinatario[] = [];
  const faltan: DestinoInvitacion[] = [];
  const vistos = new Set<string>();
  for (const p of [...gente, ...(organizador ? [organizador] : [])]) {
    const c = correoDe(p.correo);
    if (!c) {
      // El organizador sin correo se dice como cualquiera, pero una sola vez.
      if (!faltan.some((f) => f.nombre === p.nombre && f.lado === p.lado)) faltan.push({ nombre: p.nombre, lado: p.lado });
      continue;
    }
    if (vistos.has(c)) continue;
    vistos.add(c);
    a.push({ nombre: p.nombre, lado: p.lado, correo: c });
  }
  return { a, faltan };
}

const VERSION = (m: MotivoInvitacion) => m !== 'quitado' && m !== 'reenvio';

/**
 * La secuencia del `.ics` para `motivo`, dados los intentos anteriores. Sin anteriores, 0. Una versión nueva supera a TODA
 * secuencia ya mandada, también la de «mandarla otra vez»: en una reunión de antes de PQ.3.12 la primera invitación es un
 * reenvío con secuencia 0, y el cambio que le sigue tiene que ser 1 (con 0 otra vez, el calendario puede darla por vista
 * y quedarse con la hora vieja; lo encontró la prueba visual).
 */
export function secuenciaDe(previos: readonly RegistroPrevio[], motivo: MotivoInvitacion): number {
  if (!previos.length) return 0;
  const vigente = Math.max(...previos.map((p) => p.sequence));
  return VERSION(motivo) ? vigente + 1 : vigente;
}

const PUDO_LLEGAR = (s: EstadoEnvioInvitacion) => s === 'sent' || s === 'timeout';
const CANCELA = (m: MotivoInvitacion) => m === 'cancelada' || m === 'quitado';

/**
 * Quién la tenía y ya no va. La tiene quien estuvo en un envío que pudo llegar (salió, o el correo no contestó a tiempo)
 * —una versión o «mandarla otra vez»— y no recibió después su cancelación; ya no va si no está en la lista de ahora. A
 * ellos se les manda la cancelación. (Mirar sólo la última versión dejaba sin cancelación a quien la recibió por
 * «mandarla otra vez», o por una versión anterior a una que no salió.)
 */
export function quitados(previos: readonly RegistroPrevio[], ahora: readonly Destinatario[]): Destinatario[] {
  const tienen = new Map<string, Destinatario>();
  for (const p of previos) {
    if (!PUDO_LLEGAR(p.status)) continue;
    for (const d of p.recipients) {
      const c = correoDe(d.correo);
      if (!c) continue;
      if (CANCELA(p.reason)) tienen.delete(c);
      else tienen.set(c, d);
    }
  }
  const siguen = new Set(ahora.map((d) => correoDe(d.correo)));
  return [...tienen.entries()].filter(([c]) => !siguen.has(c)).map(([, d]) => d);
}

/** El estado de la cita en el calendario. */
export function estadoIcs(status: ReunionVista['status'], motivo: MotivoInvitacion): EstadoEventoIcs {
  if (motivo === 'cancelada' || motivo === 'quitado' || status === 'cancelled') return 'CANCELLED';
  return status === 'to_confirm' ? 'TENTATIVE' : 'CONFIRMED';
}

const proveedorDe = (r: Pick<ReunionVista, 'supplier_name' | 'supplier_code'>) => r.supplier_name || `Clave ${r.supplier_code}`;

/** Título, descripción y lugar de la cita (lo mismo en el correo y en «agregar a mi calendario»). */
export function textoDeReunion(r: ReunionVista): { titulo: string; descripcion: string; lugar: string } {
  const titulo = `${ETIQUETA_TIPO_REUNION[r.kind]} con ${proveedorDe(r)}${r.status === 'to_confirm' ? ' (por confirmar)' : ''}`;
  const modo = ETIQUETA_MODALIDAD_REUNION[r.mode];
  const gente = r.participants.map((p) => `${p.nombre}${p.side === 'supplier' ? ` (${proveedorDe(r)}${p.job_title ? `, ${p.job_title}` : ''})` : ''}`);
  const descripcion = [
    `Reunión de Mega Dulces con ${proveedorDe(r)} (clave ${r.supplier_code}).`,
    `Cómo: ${modo}${r.location ? ` · ${r.location}` : ''}.`,
    ...(r.topics.length ? ['Temas:', ...r.topics.map((t, i) => `${i + 1}) ${t}`)] : ['Sin temas escritos.']),
    `Quién va: ${gente.join('; ') || 'nadie registrado'}.`,
    `La agendó ${r.organizer.nombre}. Se coordina en la Suite: Compras › Proveedores › Citas.`,
  ].join('\n');
  return { titulo, descripcion, lugar: r.location || modo };
}

/** El asunto y el texto del correo. */
export function correoDeInvitacion(r: ReunionVista, motivo: MotivoInvitacion): { asunto: string; texto: string } {
  const { titulo, descripcion } = textoDeReunion(r);
  const cuando = cuandoEnPalabras(r);
  if (motivo === 'cancelada' || motivo === 'quitado') {
    const por = motivo === 'cancelada'
      ? `Se canceló${r.cancelled_reason ? `: ${r.cancelled_reason}` : '.'}`
      : 'Ya no está en la lista de quienes van a esta reunión.';
    return { asunto: `Cancelada: ${titulo} · ${cuando}`, texto: `${por}\n\n${titulo}\n${cuando}\n\n${descripcion}` };
  }
  const prefijo = motivo === 'reprogramada' ? 'Cambió' : motivo === 'confirmada' ? 'Confirmada' : 'Invitación';
  return { asunto: `${prefijo}: ${titulo} · ${cuando}`, texto: `${titulo}\n${cuando}\n\n${descripcion}` };
}

/** El UID de la cita: el mismo para todas sus versiones (y para «agregar a mi calendario»). */
export const uidDeReunion = (id: string) => `cita-${id}@megadulcessuite.com`;

/** El evento `.ics` de una reunión. */
export function eventoDeReunion(r: ReunionVista, a: {
  readonly metodo: EventoIcs['metodo']; readonly motivo: MotivoInvitacion; readonly secuencia: number; readonly sello: string;
  readonly organizador: PersonaIcs | null; readonly asistentes: readonly PersonaIcs[];
}): EventoIcs {
  const { titulo, descripcion, lugar } = textoDeReunion(r);
  return {
    uid: uidDeReunion(r.id), secuencia: a.secuencia, metodo: a.metodo, estado: estadoIcs(r.status, a.motivo),
    inicio: r.starts_at, fin: r.ends_at, sello: a.sello, titulo, descripcion, lugar,
    organizador: a.organizador, asistentes: a.asistentes,
  };
}

/**
 * Por qué no salió, en palabras para la persona. El error crudo del servidor de correo (que puede traer direcciones y
 * códigos) se queda en la base; aquí sólo su lectura.
 */
export function porQueNoSalio(estado: EstadoEnvioInvitacion, error: string | null): string | null {
  if (estado === 'sent') return null;
  if (estado === 'off') return 'el correo de la Suite está apagado (sin configurar): no se intentó';
  if (estado === 'no_recipients') return 'nadie de la reunión tiene correo registrado';
  if (estado === 'timeout') return 'el servidor de correo no contestó a tiempo: puede que haya salido';
  const e = error ?? '';
  if (/534|application-specific password|invalid login|auth/i.test(e)) {
    return 'el correo de la Suite no tiene su contraseña de aplicación de Google (lo arregla Sistemas)';
  }
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|connect/i.test(e)) return 'no se pudo conectar con el servidor de correo';
  if (/recipient|mailbox|address|55[0-3]/i.test(e)) return 'el servidor de correo rechazó una de las direcciones';
  return 'el servidor de correo la rechazó';
}

/** Si se puede mandar (otra vez): abierta, sin terminar y con alguien con correo. */
export function sePuedeMandar(r: Pick<ReunionVista, 'status' | 'ends_at'>, ahora: string, conCorreo: number): { si: boolean; no: string | null } {
  if (r.status === 'cancelled') return { si: false, no: 'La reunión está cancelada.' };
  if (r.status === 'held') return { si: false, no: 'La reunión ya se realizó.' };
  if (Date.parse(r.ends_at) <= Date.parse(ahora)) return { si: false, no: 'La reunión ya pasó.' };
  if (!conCorreo) return { si: false, no: 'Nadie de la reunión tiene correo registrado.' };
  return { si: true, no: null };
}
