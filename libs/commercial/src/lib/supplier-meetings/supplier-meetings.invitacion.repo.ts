import type { Knex } from 'knex';
import type {
  DestinoInvitacion, EstadoEnvioInvitacion, InvitacionReunion, MotivoInvitacion, ResultadoInvitacion, ReunionVista,
} from '@megadulces/contracts';
import {
  destinatarios, porQueNoSalio, sePuedeMandar, type Destinatario, type Invitable, type RegistroPrevio,
} from './supplier-meetings.invitacion';

/**
 * `[PQ.3.12]` La invitación de Citas por correo — el acceso a la base (C2). Cada función recibe la transacción con el
 * tenant ya puesto (`TenantKnexService.run`). No importa del repositorio de Citas: recibe la reunión ya leída.
 *
 * Tabla: `commercial.supplier_meeting_invitations` (migración 20261202160634), sólo se agrega. Los correos de Mega
 * Dulces salen de `identity.users.email` (DC63); los del proveedor, de su renglón en la reunión (DC62).
 */

const PARTS = 'commercial.supplier_meeting_participants';
const INVS = 'commercial.supplier_meeting_invitations';
const ISO = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** La gente viva de la reunión con su correo (el de su usuario o el capturado), y quien la organiza. */
export async function genteParaInvitar(
  trx: Knex.Transaction, tenant: string, reunion: Pick<ReunionVista, 'id' | 'organizer'>,
): Promise<{ gente: Invitable[]; organizador: Invitable }> {
  const { rows } = await trx.raw(`
    SELECT p.side AS lado, COALESCE(u.nombre, p.name, '(sin nombre)') AS nombre,
           NULLIF(btrim(CASE WHEN p.side = 'internal' THEN u.email ELSE p.email END), '') AS correo
      FROM ${PARTS} p
      LEFT JOIN identity.users u ON u.id = p.user_id
     WHERE p.tenant_id = ? AND p.meeting_id = ? AND p.removed_at IS NULL
     ORDER BY p.side, lower(COALESCE(u.nombre, p.name, '')), p.id`, [tenant, reunion.id]);
  const org: { nombre: string | null; email: string | null } | undefined = await trx('identity.users')
    .where({ id: reunion.organizer.user_id }).first('nombre', 'email');
  return {
    gente: rows as Invitable[],
    organizador: { nombre: org?.nombre ?? reunion.organizer.nombre, lado: 'internal', correo: (org?.email ?? '').trim() || null },
  };
}

interface FilaInvitacion {
  reason: MotivoInvitacion;
  sequence: number;
  status: EstadoEnvioInvitacion;
  recipients: Destinatario[];
  missing: DestinoInvitacion[];
  error: string | null;
  created_at: string;
  por: string | null;
}

/**
 * Los intentos anteriores de la reunión, del más viejo al más nuevo, por `orden` (identidad): `created_at` es el mismo
 * para lo que se escribe en una transacción (lo encontró la prueba contra Postgres real).
 */
export async function intentosDe(trx: Knex.Transaction, tenant: string, meetingId: string): Promise<FilaInvitacion[]> {
  const { rows } = await trx.raw(`
    SELECT i.reason, i.sequence, i.status, i.recipients, i.missing, i.error, ${ISO('i.created_at')} AS created_at, u.nombre AS por
      FROM ${INVS} i LEFT JOIN identity.users u ON u.id::text = i.created_by
     WHERE i.tenant_id = ? AND i.meeting_id = ?
     ORDER BY i.orden`, [tenant, meetingId]);
  return rows;
}

export const comoPrevios = (xs: readonly FilaInvitacion[]): RegistroPrevio[] =>
  xs.map((x) => ({ reason: x.reason, sequence: Number(x.sequence), status: x.status, recipients: x.recipients ?? [] }));

/** Un intento, como lo ve la persona (sin correos ni el error crudo). */
export const comoResultado = (x: FilaInvitacion): ResultadoInvitacion => ({
  motivo: x.reason, estado: x.status,
  a: (x.recipients ?? []).map((d) => ({ nombre: d.nombre, lado: d.lado })),
  faltan: x.missing ?? [],
  por_que: porQueNoSalio(x.status, x.error),
  cuando: x.created_at, por: x.por,
});

/** Escribe un intento. Sólo se agrega (a `app_runtime` se le revocó UPDATE y DELETE). */
export async function registrarIntento(trx: Knex.Transaction, tenant: string, quien: string, f: {
  readonly meetingId: string; readonly motivo: MotivoInvitacion; readonly metodo: 'REQUEST' | 'CANCEL'; readonly secuencia: number;
  readonly estado: EstadoEnvioInvitacion; readonly a: readonly Destinatario[]; readonly faltan: readonly DestinoInvitacion[];
  readonly error: string | null;
}): Promise<FilaInvitacion> {
  const { rows } = await trx.raw(`
    INSERT INTO ${INVS} (tenant_id, meeting_id, reason, method, sequence, status, recipients, missing, error, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)
    RETURNING reason, sequence, status, recipients, missing, error, ${ISO('created_at')} AS created_at`, [
    tenant, f.meetingId, f.motivo, f.metodo, f.secuencia, f.estado, JSON.stringify(f.a), JSON.stringify(f.faltan),
    f.error ? f.error.slice(0, 2000) : null, quien,
  ]);
  const por: { nombre: string | null } | undefined = await trx('identity.users').where({ id: quien }).first('nombre').catch(() => undefined);
  return { ...rows[0], por: por?.nombre ?? null };
}

/**
 * `invitacion` del detalle: la última VERSIÓN que se intentó (los avisos a quien se quitó no cuentan como la invitación
 * de la reunión), quién hoy no tiene correo y si se puede mandar otra vez.
 */
export async function estadoDeInvitacion(
  trx: Knex.Transaction, tenant: string, reunion: ReunionVista, ahora: string,
): Promise<InvitacionReunion> {
  const intentos = await intentosDe(trx, tenant, reunion.id);
  const versiones = intentos.filter((x) => x.reason !== 'quitado');
  const { gente, organizador } = await genteParaInvitar(trx, tenant, reunion);
  const { a, faltan } = destinatarios(gente, organizador);
  const puede = sePuedeMandar(reunion, ahora, a.length);
  return {
    ultima: versiones.length ? comoResultado(versiones[versiones.length - 1]) : null,
    sin_correo: faltan,
    se_puede_mandar: puede.si,
    no_se_puede: puede.no,
  };
}
