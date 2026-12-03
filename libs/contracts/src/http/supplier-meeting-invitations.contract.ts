import type { LadoParticipante } from './supplier-meetings.contract';

/**
 * `[PQ.3.12]` Compras › Proveedores › Citas — la invitación de calendario por correo (anexo C §9.5 y §10.26; DC13,
 * DC42, DC61–DC64).
 *
 * La invitación es un `.ics` (RFC 5546) que abren Google Calendar y Outlook. Sale DESPUÉS de guardar la reunión y nunca
 * la frena: si el correo de la Suite no sale, la reunión queda igual y se dice por qué (nunca finge que avisó). Cada
 * intento queda escrito (`commercial.supplier_meeting_invitations`): a quién, a quién no le llegó y por qué.
 */

/** Por qué salió (o se intentó) la invitación. */
export type MotivoInvitacion = 'agendada' | 'reprogramada' | 'confirmada' | 'cancelada' | 'quitado' | 'reenvio';
export const MOTIVOS_INVITACION: readonly MotivoInvitacion[] = ['agendada', 'reprogramada', 'confirmada', 'cancelada', 'quitado', 'reenvio'];

/**
 * Qué pasó con el envío.
 *  - `sent`: el servidor de correo la recibió;
 *  - `failed`: la rechazó (con su porqué);
 *  - `off`: el correo de la Suite está apagado (sin configurar): no se intentó;
 *  - `no_recipients`: nadie de la reunión tiene correo;
 *  - `timeout`: el servidor no contestó a tiempo: puede que haya salido.
 */
export type EstadoEnvioInvitacion = 'sent' | 'failed' | 'off' | 'no_recipients' | 'timeout';
export const ESTADOS_ENVIO_INVITACION: readonly EstadoEnvioInvitacion[] = ['sent', 'failed', 'off', 'no_recipients', 'timeout'];

/** Una persona de la invitación, por nombre (el correo no se publica en la pantalla). */
export interface DestinoInvitacion {
  readonly nombre: string;
  readonly lado: LadoParticipante;
}

/** Un intento de invitación, como se ve. */
export interface ResultadoInvitacion {
  readonly motivo: MotivoInvitacion;
  readonly estado: EstadoEnvioInvitacion;
  /** A quién se le mandó (o se le iba a mandar). */
  readonly a: readonly DestinoInvitacion[];
  /** Quién de la reunión no tiene correo: no le llegó. */
  readonly faltan: readonly DestinoInvitacion[];
  /** Por qué no salió, en palabras (el error crudo del servidor de correo se queda en la base). */
  readonly por_que: string | null;
  /** ISO 8601. */
  readonly cuando: string;
  /** Nombre de quien hizo el cambio que la mandó. */
  readonly por: string | null;
}

/** `GET /compras/proveedores/citas/:id` → `invitacion`. */
export interface InvitacionReunion {
  /** La última que se intentó (de las versiones de la reunión, no de los avisos a quien se quitó). `null`: nunca. */
  readonly ultima: ResultadoInvitacion | null;
  /** Hoy, quién de la reunión no tiene correo (no le llegaría). */
  readonly sin_correo: readonly DestinoInvitacion[];
  /** Si se puede mandar otra vez: abierta, sin terminar y con alguien con correo. */
  readonly se_puede_mandar: boolean;
  /** Por qué no se puede, en palabras. */
  readonly no_se_puede: string | null;
}

export const ETIQUETA_MOTIVO_INVITACION: Readonly<Record<MotivoInvitacion, string>> = {
  agendada: 'al agendarla',
  reprogramada: 'al cambiarla',
  confirmada: 'al confirmarla',
  cancelada: 'al cancelarla',
  quitado: 'a quien se quitó de la reunión',
  reenvio: 'al mandarla otra vez',
};
