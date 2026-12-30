/**
 * `[CAH.1.4]` Lo que comparten los actos del préstamo (pedir, autorizar y los que siguen): cómo se lee
 * una fila, cómo se vuelve respuesta, quién hace el movimiento y cómo sale un rechazo de la base.
 * Una sola pieza por cosa (ley 9): si pedir y autorizar leyeran el préstamo cada uno a su modo,
 * la misma fila diría cosas distintas en dos pantallas.
 */
import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import type { Knex } from 'knex';
import type { TenantContextService, TenantKnexService } from '@megadulces/platform-core';
import type { CondicionDelSolicitanteHttp, EstadoDelPrestamoHttp, PrestamoHttp } from '@megadulces/contracts';
import { traducirErrorDelLibro } from '@megadulces/finance';
import { ppmAPct } from './caja-de-ahorro-prestamo.lecturas';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuid(x: string): boolean {
  return UUID.test(x);
}

/**
 * Las columnas que la pantalla ve de un préstamo. ⛔ Sin la firma: es un PNG de decenas de KB.
 * Quién pidió y quién autorizó salen por su nombre de usuario; si el usuario ya no existe, `null`.
 */
export const SELECT_PRESTAMO = `
  SELECT l.folio, l.status, l.employee_code, l.employee_name, l.applicant_kind,
         l.guarantor_employee_code, l.guarantor_name, l.weeks, l.term_rate_ppm::text AS term_rate_ppm,
         l.principal_minor::text AS principal_minor, l.interest_minor::text AS interest_minor,
         l.fee_minor::text AS fee_minor, l.total_minor::text AS total_minor,
         l.first_payment_on::text AS first_payment_on, l.last_payment_on::text AS last_payment_on,
         l.requested_at, l.requested_by::text AS requested_by, l.cancel_reason,
         l.authorized_at, l.authorization_expires_at, l.authorized_by::text AS authorized_by,
         up.username AS requested_by_name, ua.username AS authorized_by_name,
         l.delivered_at, l.delivery_method, l.transfer_account_id::text AS transfer_account_id, l.transfer_reference,
         l.bank_movement_id::text AS bank_movement_id, l.bank_linked_at,
         ud.username AS delivered_by_name, ul.username AS bank_linked_by_name,
         l.settled_at, l.settled_week::text AS settled_week, us.username AS settled_by_name,
         coalesce(ba.alias, ba.bank || ' ' || ba.account_label, ba.id::text) AS transfer_account_name,
         l.cash_reason, coalesce(nullif(btrim(uw.nombre), ''), uw.username) AS cash_witness_name
    FROM hr.savings_loans l
    LEFT JOIN identity.users up ON up.id = l.requested_by
    LEFT JOIN identity.users ua ON ua.id = l.authorized_by
    LEFT JOIN identity.users ud ON ud.id = l.delivered_by
    LEFT JOIN identity.users ul ON ul.id = l.bank_linked_by
    LEFT JOIN identity.users us ON us.id = l.settled_by
    LEFT JOIN identity.users uw ON uw.id = l.cash_witness_user_id
    LEFT JOIN finance.bank_accounts ba ON ba.id = l.transfer_account_id`;

export interface FilaPrestamo {
  folio: string; status: EstadoDelPrestamoHttp; employee_code: string; employee_name: string;
  applicant_kind: CondicionDelSolicitanteHttp; guarantor_employee_code: string; guarantor_name: string;
  weeks: number; term_rate_ppm: string; principal_minor: string; interest_minor: string; fee_minor: string;
  total_minor: string; first_payment_on: string; last_payment_on: string; requested_at: Date | string;
  requested_by: string; cancel_reason: string | null;
  authorized_at: Date | string | null; authorization_expires_at: Date | string | null;
  requested_by_name: string | null; authorized_by_name: string | null;
  /** `[CAH.1.4b]` La entrega y su liga con el banco. */
  authorized_by: string | null;
  delivered_at: Date | string | null; delivery_method: 'transferencia' | 'efectivo' | null;
  transfer_account_id: string | null; transfer_reference: string | null; transfer_account_name: string | null;
  bank_movement_id: string | null; bank_linked_at: Date | string | null;
  delivered_by_name: string | null; bank_linked_by_name: string | null;
  /** `[CAH.1.4d]` Cuándo, quién y con qué semana del recibo se dio por saldado. */
  settled_at: Date | string | null; settled_week: string | null; settled_by_name: string | null;
  /** `[CAH.1.4e]` La entrega en efectivo: por qué y quién la atestiguó. */
  cash_reason: string | null; cash_witness_name: string | null;
}

export function iso(x: Date | string | null): string | null {
  return x === null ? null : new Date(x).toISOString();
}

/** Una fila, como la ve la pantalla. `usuario` es quien mira: dice si lo pidió él. */
export function prestamoAHttp(f: FilaPrestamo, usuario: string | null): PrestamoHttp {
  return {
    folio: f.folio, estado: f.status, employeeCode: f.employee_code, nombre: f.employee_name,
    condicion: f.applicant_kind, avalCode: f.guarantor_employee_code, avalNombre: f.guarantor_name,
    semanas: Number(f.weeks), tasaDelPlazoPct: ppmAPct(BigInt(f.term_rate_ppm)) ?? '',
    importeMinor: f.principal_minor, interesMinor: f.interest_minor, cargoMinor: f.fee_minor, totalMinor: f.total_minor,
    abonoMinor: (BigInt(f.total_minor) / BigInt(f.weeks)).toString(),
    abonosConCentavo: Number(BigInt(f.total_minor) % BigInt(f.weeks)),
    primerAbono: f.first_payment_on, ultimoAbono: f.last_payment_on, pedidoEl: new Date(f.requested_at).toISOString(),
    pedidoPorMi: usuario !== null && f.requested_by === usuario,
    motivoDeCancelacion: f.cancel_reason,
    pedidoPor: f.requested_by_name ?? null,
    autorizadoEl: iso(f.authorized_at ?? null),
    autorizacionVence: iso(f.authorization_expires_at ?? null),
    autorizadoPor: f.authorized_by_name ?? null,
    autorizadoPorMi: usuario !== null && (f.authorized_by ?? null) === usuario,
  };
}

/** Quién hace el movimiento. Sin un usuario válido no se escribe: la base exige quién. */
export function quienHace(u: { id?: string } | null | undefined): string {
  const id = u?.id;
  if (!id || !UUID.test(id)) throw new BadRequestException({ codigo: 'sin_usuario', mensaje: 'No se pudo identificar quién hace el movimiento.' });
  return id;
}

/** Corre en una transacción con el tenant puesto. Lo que la base rechaza sale con su frase, no como un 500. */
export function enTenantDelPrestamo<T>(
  tenantCtx: TenantContextService, tk: TenantKnexService,
  tenantId: string | undefined, fn: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> {
  // `[CAH.1.4c]` La entrega escribe en el libro: lo que el libro rechaza (sin jornada abierta, el
  // hecho que cambió) sale con su nombre y su frase, por la misma traducción del libro (ley 9).
  const correr = () => tk.run(fn).catch(traducirErrorDelPrestamo).catch(traducirErrorDelLibro);
  if (tenantId) return tenantCtx.run({ tenantId }, correr);
  tenantCtx.requireTenantId();
  return correr();
}

/** Los rechazos de los candados de `cah17` traen su frase; salen como 422 con ella, sin el prefijo. */
export function traducirErrorDelPrestamo(e: unknown): never {
  const pg = e as { code?: string; constraint?: string; message?: string };
  // `[CAH.1.1c]`/`[CAH.1.5]` Las guardias de la baja (cah18) y del cierre (cah19) hablan igual.
  const guardia = /cah1[789]: /.exec(String(pg?.message ?? ''));
  if (pg?.code === 'P0001' && guardia) {
    const frase = String(pg.message).split(guardia[0]).pop() ?? '';
    throw new UnprocessableEntityException({ codigo: 'regla_del_prestamo', mensaje: frase.charAt(0).toUpperCase() + frase.slice(1) + '.' });
  }
  if ((pg?.code === '23514' || pg?.code === '23505') && pg.constraint?.startsWith('savings_')) {
    throw new UnprocessableEntityException({ codigo: pg.constraint, mensaje: 'La base rechazó el préstamo por una de sus reglas. Revisa los datos y vuelve a intentarlo.' });
  }
  if ((pg?.code === '23505') && pg.constraint?.startsWith('ux_savings_')) {
    throw new UnprocessableEntityException({ codigo: pg.constraint, mensaje: 'Ese préstamo ya existe. Recarga la pantalla.' });
  }
  throw e;
}
