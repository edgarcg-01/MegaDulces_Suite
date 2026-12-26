import { randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Knex } from 'knex';

/**
 * `[MCP.72]` Código de un solo uso: una persona con permiso autoriza UN asunto y otra lo teclea (anexo DV §4, DV10).
 *
 * Pieza compartida (ley 9): `purpose` + `subjectId` dicen qué se autoriza. El QR de PDV (DH) puede usar el mismo registro.
 * Se guarda la huella, nunca los números, y también los intentos fallidos. Por eso `usarCodigo` NO lanza: quien la llama
 * tiene que dejar que la transacción termine y contestar el error después; si lanza adentro, se pierde el intento.
 */
export const VIGENCIA_SEGUNDOS = 120;
export const MAX_FALLOS_POR_CODIGO = 5;
/** Por persona, en 15 minutos, sumando todos los asuntos. */
export const MAX_FALLOS_POR_PERSONA = 10;

export interface AsuntoAutorizado { tenantId: string; purpose: string; subjectId: string }
export type UsoDelCodigo = { ok: true; authorizedBy: string } | { ok: false; reason: string };

const huella = (id: string, code: string): string => scryptSync(code, id, 32).toString('hex');
const iguales = (a: string, b: string): boolean => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Anula el anterior del mismo asunto y entrega uno nuevo. Los números sólo existen en esta respuesta. */
export async function generarCodigo(trx: Knex.Transaction, a: AsuntoAutorizado, userId: string): Promise<{ code: string; expires_at: string; seconds: number }> {
  await anularCodigos(trx, a, 'Se generó otro');
  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const { rows } = await trx.raw(
    `INSERT INTO commercial.authorization_codes (id, tenant_id, purpose, subject_id, code_hash, expires_at, created_by)
     VALUES (?, ?, ?, ?, ?, clock_timestamp() + make_interval(secs => ?), ?) RETURNING expires_at`,
    [id, a.tenantId, a.purpose, a.subjectId, huella(id, code), VIGENCIA_SEGUNDOS, userId],
  );
  return { code, expires_at: new Date(rows[0].expires_at as string).toISOString(), seconds: VIGENCIA_SEGUNDOS };
}

export async function anularCodigos(trx: Knex.Transaction, a: AsuntoAutorizado, motivo: string): Promise<void> {
  await trx.raw(
    `UPDATE commercial.authorization_codes SET voided_at = now(), voided_reason = ?
      WHERE tenant_id = ? AND purpose = ? AND subject_id = ? AND used_at IS NULL AND voided_at IS NULL`,
    [motivo, a.tenantId, a.purpose, a.subjectId],
  );
}

/**
 * Gasta el código. Bloquea la fila: dos personas con los mismos números no autorizan dos veces.
 * Quien lo generó no lo puede teclear: hacen falta dos personas.
 */
export async function usarCodigo(trx: Knex.Transaction, a: AsuntoAutorizado, userId: string, tecleado: string): Promise<UsoDelCodigo> {
  const code = String(tecleado ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return { ok: false, reason: 'El código son seis números' };
  const de = [a.tenantId, a.purpose, a.subjectId];
  // Uno a la vez por persona: sin esto, muchos intentos a la vez leen el mismo conteo y pasan el tope.
  await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`authorization_code:${userId}`]);
  const fallosPersona = Number((await trx.raw(
    `SELECT count(*)::int AS n FROM commercial.authorization_code_attempts
      WHERE tenant_id = ? AND tried_by = ? AND NOT ok AND tried_at > now() - interval '15 minutes'`, [a.tenantId, userId])).rows[0].n);
  if (fallosPersona >= MAX_FALLOS_POR_PERSONA) return { ok: false, reason: 'Demasiados intentos fallidos: espera 15 minutos' };

  const c = (await trx.raw(
    `SELECT id::text AS id, code_hash, created_by::text AS created_by, expires_at > clock_timestamp() AS vigente
       FROM commercial.authorization_codes
      WHERE tenant_id = ? AND purpose = ? AND subject_id = ? AND used_at IS NULL AND voided_at IS NULL FOR UPDATE`, de)).rows[0] as
    { id: string; code_hash: string; created_by: string; vigente: boolean } | undefined;
  const anotar = (ok: boolean) => trx.raw(
    `INSERT INTO commercial.authorization_code_attempts (tenant_id, purpose, subject_id, code_id, ok, tried_by) VALUES (?, ?, ?, ?, ?, ?)`,
    [...de, c?.id ?? null, ok, userId]);

  if (!c) {
    await anotar(false);
    return { ok: false, reason: 'No hay un código vigente para esto: pide que generen uno' };
  }
  if (c.created_by === userId) return { ok: false, reason: 'El código lo tiene que teclear otra persona, no quien lo generó' };
  if (!c.vigente) {
    await anotar(false);
    await anularCodigos(trx, a, 'Venció');
    return { ok: false, reason: 'El código ya venció: pide que generen otro' };
  }
  if (!iguales(huella(c.id, code), c.code_hash)) {
    await anotar(false);
    const n = Number((await trx.raw('SELECT count(*)::int AS n FROM commercial.authorization_code_attempts WHERE tenant_id = ? AND code_id = ? AND NOT ok', [a.tenantId, c.id])).rows[0].n);
    if (n >= MAX_FALLOS_POR_CODIGO) {
      await anularCodigos(trx, a, 'Cinco intentos fallidos');
      return { ok: false, reason: 'Cinco intentos fallidos: el código se anuló, pide que generen otro' };
    }
    return { ok: false, reason: `El código no coincide. Te ${MAX_FALLOS_POR_CODIGO - n === 1 ? 'queda 1 intento' : `quedan ${MAX_FALLOS_POR_CODIGO - n} intentos`}` };
  }
  await anotar(true);
  await trx.raw('UPDATE commercial.authorization_codes SET used_at = now(), used_by = ? WHERE id = ?', [userId, c.id]);
  return { ok: true, authorizedBy: c.created_by };
}
