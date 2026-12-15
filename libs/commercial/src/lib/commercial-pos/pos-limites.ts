import type { Knex } from 'knex';
import type { LimiteGaveta } from '@megadulces/contracts/pos/protocolo-caja';

/**
 * `[PDV.AUT]` AUT.3 R1 — El límite de la gaveta que rige un día para un equipo, leído de `commercial.pos_cash_limits`
 * (ley 5: dato con dueño y vigencia; sin Kepler, decisión DI).
 *
 *  · **DL1:** la regla del equipo gana sobre la de su sucursal; si el equipo no tiene, rige la de la sucursal.
 *  · **Vigencia:** `valid_from` inclusivo, `valid_to` exclusivo. El `EXCLUDE` de la tabla garantiza que para cada
 *    alcance haya a lo más una regla vigente: el `LIMIT 1` no está escogiendo entre dos.
 *  · La sucursal es la del EQUIPO registrado, nunca la que diga quien pregunta.
 *
 * Devuelve null si el equipo no está registrado; `limite: null` si nadie ha fijado una regla (DL3: la caja lo dice).
 */
export async function limiteVigente(
  trx: Knex.Transaction, tenantId: string, deviceId: string, fecha: string,
): Promise<{ warehouse_code: string; limite: LimiteGaveta | null } | null> {
  const { rows } = await trx.raw(
    `SELECT d.warehouse_code, l.id, l.warn_at, l.max_at, l.currency, l.device_id,
            to_char(l.valid_from, 'YYYY-MM-DD') AS valid_from, to_char(l.valid_to, 'YYYY-MM-DD') AS valid_to
       FROM commercial.pos_devices d
       LEFT JOIN LATERAL (
         SELECT l.* FROM commercial.pos_cash_limits l
          WHERE l.tenant_id = d.tenant_id AND l.warehouse_code = d.warehouse_code
            AND (l.device_id = d.id OR l.device_id IS NULL)
            AND l.valid_from <= ?::date AND (l.valid_to IS NULL OR l.valid_to > ?::date)
          ORDER BY (l.device_id IS NULL), l.valid_from DESC
          LIMIT 1
       ) l ON true
      WHERE d.tenant_id = ? AND d.id = ?`,
    [fecha, fecha, tenantId, deviceId],
  );
  const r = rows[0];
  if (!r) return null;
  const warehouse_code = String(r.warehouse_code).trim();
  if (!r.id) return { warehouse_code, limite: null };
  return {
    warehouse_code,
    limite: {
      id: r.id,
      aviso: Number(r.warn_at),
      maximo: Number(r.max_at),
      moneda: 'MXN',
      alcance: r.device_id ? 'caja' : 'sucursal',
      vigente_desde: r.valid_from,
      vigente_hasta: r.valid_to ?? null,
    },
  };
}
