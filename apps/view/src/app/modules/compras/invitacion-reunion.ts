import { ETIQUETA_MOTIVO_INVITACION, type DestinoInvitacion, type ResultadoInvitacion } from '@megadulces/contracts';
import { diaLargo } from './citas-proveedores';
import { fechaMx } from './acuerdos-proveedores';

/**
 * `[PQ.3.12]` Compras › Proveedores › Citas — la invitación por correo, en palabras (sin Angular: se prueba con vitest).
 * El porqué de lo que no salió lo arma la API (`por_que`); aquí sólo se dice. Nunca se publica un correo.
 */

const personas = (n: number) => (n === 1 ? '1 persona' : `${n} personas`);
const yLista = (xs: readonly string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`);
const queSalio = (r: Pick<ResultadoInvitacion, 'motivo'>) => (r.motivo === 'cancelada' || r.motivo === 'quitado' ? 'El aviso de cancelación' : 'La invitación');

/** La última invitación de la reunión, en una frase. */
export function invitacionEnPalabras(r: ResultadoInvitacion | null): string {
  if (!r) return 'Todavía no se ha mandado ninguna invitación de esta reunión.';
  const dia = diaLargo(fechaMx(r.cuando));
  const cuando = `el ${dia} (${ETIQUETA_MOTIVO_INVITACION[r.motivo]}${r.por ? `, ${r.por}` : ''})`;
  if (r.estado === 'sent') return `${queSalio(r)} se mandó ${cuando} a ${personas(r.a.length)}.`;
  if (r.estado === 'timeout') return `${queSalio(r)} no se confirmó ${cuando}: ${r.por_que ?? 'el correo no contestó'}.`;
  return `${queSalio(r)} no salió ${cuando}: ${r.por_que ?? 'sin detalle'}.`;
}

/** Lo que se agrega al aviso de «Reunión agendada» (o cambiada, confirmada, cancelada). Sin invitación, nada. */
export function avisoDeInvitacion(r: ResultadoInvitacion | null | undefined): string {
  if (!r) return '';
  if (r.estado === 'sent') return ` ${queSalio(r)} salió a ${personas(r.a.length)}.`;
  if (r.estado === 'timeout') return ` ${queSalio(r)}: ${r.por_que ?? 'el correo no contestó'}.`;
  return ` ${queSalio(r)} no salió: ${r.por_que ?? 'sin detalle'}.`;
}

/** Quién no tiene correo (no le llega). Sin nadie, `null`. */
export function faltanEnPalabras(xs: readonly DestinoInvitacion[]): string | null {
  if (!xs.length) return null;
  const nombres = xs.map((x) => (x.lado === 'supplier' ? `${x.nombre} (del proveedor)` : x.nombre));
  return `No le llega a ${yLista(nombres)}: ${xs.length === 1 ? 'no tiene' : 'no tienen'} correo registrado.`;
}
