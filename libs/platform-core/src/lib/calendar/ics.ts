/**
 * `[PQ.3.12]` Un evento de calendario en formato iCalendar (RFC 5545 / RFC 5546), el que abren Google Calendar y Outlook.
 *
 * Primitivo de plataforma (ADR-056): cualquier módulo que necesite mandar o descargar una cita lo arma aquí, no a mano.
 * Puro: no lee el reloj (el sello `DTSTAMP` llega como argumento) ni manda nada.
 *
 * Lo que cuida, porque cada cosa rompe la importación en algún cliente:
 *  - renglones terminados en CRLF y doblados a 75 BYTES (no caracteres: una «ñ» son dos), sin partir una letra;
 *  - el texto escapado (`\` `;` `,` y el salto de línea);
 *  - los instantes en UTC (`20261203T160000Z`): sin zona horaria que el cliente tenga que conocer;
 *  - `REQUEST` y `CANCEL` llevan organizador (sin él Gmail no ofrece responder); `PUBLISH` es la cita para «agregar a
 *    mi calendario», sin invitados.
 */

export type MetodoIcs = 'PUBLISH' | 'REQUEST' | 'CANCEL';
export type EstadoEventoIcs = 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';

export interface PersonaIcs {
  readonly nombre: string;
  readonly correo: string;
}

export interface EventoIcs {
  /** El mismo para todas las versiones de la cita: con él el calendario la actualiza en vez de duplicarla. */
  readonly uid: string;
  /** Sube con cada versión (reprogramar, cancelar): el calendario se queda con la más alta. */
  readonly secuencia: number;
  readonly metodo: MetodoIcs;
  readonly estado: EstadoEventoIcs;
  /** Instantes ISO 8601. */
  readonly inicio: string;
  readonly fin: string;
  /** Cuándo se armó (`DTSTAMP`), ISO 8601. */
  readonly sello: string;
  readonly titulo: string;
  readonly descripcion?: string | null;
  readonly lugar?: string | null;
  readonly organizador?: PersonaIcs | null;
  readonly asistentes?: readonly PersonaIcs[];
}

const CORREO = /^[^@\s"<>]+@[^@\s"<>]+\.[^@\s"<>]+$/;

/** Un instante ISO a la forma UTC de iCalendar. */
export function instanteIcs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error(`Instante inválido para el calendario: ${iso}`);
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** Texto de una propiedad (RFC 5545 §3.3.11). */
export function escaparIcs(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
}

/** El valor de un parámetro (`CN=`): entre comillas, sin comillas dentro ni saltos (RFC 5545 §3.2). */
const parametro = (s: string) => `"${s.replace(/["\r\n]/g, ' ').trim()}"`;

/** Dobla un renglón a 75 bytes de UTF-8; la continuación empieza con un espacio (RFC 5545 §3.1). */
export function doblarIcs(renglon: string): string {
  const partes: string[] = [];
  let actual = '';
  let bytes = 0;
  for (const letra of renglon) {
    const b = Buffer.byteLength(letra, 'utf8');
    // El primer renglón tiene 75 bytes; los siguientes, 74 más el espacio de la continuación.
    const tope = partes.length ? 74 : 75;
    if (bytes + b > tope) {
      partes.push(actual);
      actual = '';
      bytes = 0;
    }
    actual += letra;
    bytes += b;
  }
  partes.push(actual);
  return partes.join('\r\n ');
}

function persona(prop: 'ORGANIZER' | 'ATTENDEE', p: PersonaIcs, extra = ''): string {
  const correo = p.correo.trim();
  if (!CORREO.test(correo)) throw new Error(`Correo inválido para el calendario: ${correo}`);
  return `${prop};CN=${parametro(p.nombre || correo)}${extra}:mailto:${correo}`;
}

/** El archivo `.ics` completo (un `VCALENDAR` con un `VEVENT`), con CRLF. */
export function armarIcs(e: EventoIcs): string {
  if (!e.uid.trim()) throw new Error('El evento necesita su UID.');
  if (!Number.isInteger(e.secuencia) || e.secuencia < 0) throw new Error('La secuencia es un entero desde 0.');
  if (e.metodo !== 'PUBLISH' && !e.organizador) throw new Error(`Una invitación ${e.metodo} necesita organizador.`);
  if (e.metodo === 'CANCEL' && e.estado !== 'CANCELLED') throw new Error('Una cancelación lleva el estado CANCELLED.');
  const inicio = instanteIcs(e.inicio);
  const fin = instanteIcs(e.fin);
  if (fin <= inicio) throw new Error('El evento termina después de empezar.');
  const renglones = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mega Dulces//Suite//ES',
    'CALSCALE:GREGORIAN',
    `METHOD:${e.metodo}`,
    'BEGIN:VEVENT',
    `UID:${e.uid}`,
    `SEQUENCE:${e.secuencia}`,
    `DTSTAMP:${instanteIcs(e.sello)}`,
    `DTSTART:${inicio}`,
    `DTEND:${fin}`,
    `STATUS:${e.estado}`,
    `SUMMARY:${escaparIcs(e.titulo)}`,
  ];
  if (e.descripcion) renglones.push(`DESCRIPTION:${escaparIcs(e.descripcion)}`);
  if (e.lugar) renglones.push(`LOCATION:${escaparIcs(e.lugar)}`);
  if (e.organizador) renglones.push(persona('ORGANIZER', e.organizador));
  if (e.metodo !== 'PUBLISH') {
    for (const a of e.asistentes ?? []) {
      renglones.push(persona('ATTENDEE', a, `;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=${e.metodo === 'REQUEST' ? 'TRUE' : 'FALSE'}`));
    }
  }
  renglones.push('END:VEVENT', 'END:VCALENDAR');
  return renglones.map(doblarIcs).join('\r\n') + '\r\n';
}
