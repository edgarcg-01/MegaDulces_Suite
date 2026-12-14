/**
 * [ICR.R3b] **El único camino para cambiar el estado de un documento** (ley 3, ADR-134).
 *
 * ── POR QUÉ EXISTE ───────────────────────────────────────────────────────────────────────
 * Medido el 2026-12-11: el estado del folio de inventario se escribía en **ocho** lugares, cada uno
 * con su propia guarda escrita a mano, y `reconcile()` sólo rechazaba `reconciled` y `cancelled`:
 * un folio podía conciliarse mientras todavía contaba. No había historial; el motivo de una
 * cancelación se pegaba al texto de notas. Y fuera del inventario hay **tres** máquinas de estado
 * más, cada una inventada en su fase (service-desk, contratos de cargo, `order_status_history`).
 *
 * ── QUÉ HACE, EN ORDEN ───────────────────────────────────────────────────────────────────
 *  1. Bloquea la fila (`FOR UPDATE`) y lee su estado y su tenant.
 *  2. Pregunta al **mapa** (`analytics.state_machine_transitions`, ley 5: la regla es un dato con
 *     dueño y vigencia) si `de → a` está permitida para ese tenant hoy. Si no, 409
 *     `TRANSICION_NO_PERMITIDA` con los dos estados en palabras.
 *  3. Escribe el estado nuevo **y** las demás columnas del acto en el mismo `UPDATE`, con
 *     `app.actor` y `app.reason` puestos sólo durante esa sentencia: el disparador de R3a los anota
 *     en `analytics.state_transitions`. Después los devuelve a como estaban, para que la siguiente
 *     escritura de la misma transacción (los recuentos que se cancelan con el folio) no herede el
 *     motivo de otro documento.
 *
 * ⛔ El disparador es el respaldo: lo que no pase por aquí y caiga fuera del mapa, la base lo rechaza
 * igual (R3b). Este método existe para que el rechazo sea un 409 con palabras y no un error de base.
 *
 * Mismo estado (`de === a`): no es una transición. Se escriben las demás columnas y se devuelve
 * `cambio: false`, como hacían los caminos de antes (repetir un cálculo no debe romper).
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';

export interface CambioDeEstado {
  /** La máquina tal como está en el mapa: `inventory_count`, `inventory_count_recount`. */
  machine: string;
  /** `esquema.tabla`. Sólo minúsculas y guion bajo: va como identificador. */
  table: string;
  id: string;
  to: string;
  /** Quién: el id del usuario o, si no hay, su nombre. `null` sólo en procesos sin persona. */
  actor: string | null;
  /** Por qué. Obligatorio donde el acto lo exige (cancelar, D26): lo valida quien llama. */
  reason?: string | null;
  /** Las demás columnas del acto, en el mismo `UPDATE` (fechas, quién, banderas). */
  set?: Record<string, unknown>;
  /** Cómo se nombra el documento en el mensaje de error: «El folio INV-2026-00027». */
  nombre?: string;
}

export interface ResultadoDelCambio {
  from: string;
  to: string;
  cambio: boolean;
}

const IDENTIFICADOR = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/;

export class TransicionNoPermitida extends ConflictException {
  constructor(readonly from: string | null, readonly to: string, nombre: string) {
    super({
      statusCode: 409,
      error: 'Conflict',
      code: 'TRANSICION_NO_PERMITIDA',
      message: `${nombre} está en «${from ?? 'sin estado'}» y de ahí no puede pasar a «${to}».`,
      from,
      to,
    });
  }
}

/**
 * [ICR.R3c] ¿El mapa permite `de → a` para este tenant hoy? La misma pregunta que hace
 * `cambiarEstado()`, para el que necesita saberlo ANTES de trabajar (avisar en la pantalla, frenar
 * un cierre antes de calcularlo). Lee el dato, no una lista escrita en el código (ley 5).
 */
export async function transicionPermitida(
  trx: Knex.Transaction | Knex,
  t: { machine: string; tenantId: string; from: string | null; to: string },
): Promise<boolean> {
  const fila = await trx('analytics.state_machine_transitions')
    .first(trx.raw('1 AS ok'))
    .where({ tenant_id: t.tenantId, machine: t.machine, to_status: t.to })
    .whereRaw('from_status IS NOT DISTINCT FROM ?', [t.from])
    .whereRaw('valid_from <= current_date');
  return !!fila;
}

export async function cambiarEstado(trx: Knex.Transaction, c: CambioDeEstado): Promise<ResultadoDelCambio> {
  if (!IDENTIFICADOR.test(c.table)) throw new Error(`cambiarEstado: tabla inválida «${c.table}»`);
  if (!c.to) throw new Error('cambiarEstado: falta el estado destino');
  const nombre = c.nombre ?? 'El documento';

  const fila = await trx(c.table).select('status', 'tenant_id').where({ id: c.id }).forUpdate().first();
  if (!fila) throw new NotFoundException(`${nombre} no existe.`);
  const from: string = fila.status;

  if (from === c.to) {
    if (c.set && Object.keys(c.set).length) await trx(c.table).where({ id: c.id }).update(c.set);
    return { from, to: c.to, cambio: false };
  }

  const permitida = await transicionPermitida(trx, { machine: c.machine, tenantId: fila.tenant_id, from, to: c.to });
  if (!permitida) throw new TransicionNoPermitida(from, c.to, nombre);

  const antes = (
    await trx.raw(`SELECT current_setting('app.actor', true) AS actor, current_setting('app.reason', true) AS reason`)
  ).rows[0] as { actor: string | null; reason: string | null };

  await trx.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', ?, true)`, [
    c.actor ?? '',
    (c.reason ?? '').trim(),
  ]);
  // Sin try/finally a propósito: si el UPDATE falla, la transacción queda abortada y restaurar
  // fallaría tapando el error real; y si iba en un savepoint, su ROLLBACK ya devuelve los valores.
  await trx(c.table).where({ id: c.id }).update({ ...(c.set ?? {}), status: c.to });
  await trx.raw(`SELECT set_config('app.actor', ?, true), set_config('app.reason', ?, true)`, [
    antes.actor ?? '',
    antes.reason ?? '',
  ]);
  return { from, to: c.to, cambio: true };
}
