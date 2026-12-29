/**
 * `[PGP.260]` R1.4 — **La salida de un pago que se marcó pagado con su comprobante, cuando ese pago rebotó.**
 *
 * `confirmarPorElBanco` liga la salida a esos pagos, pero nunca lo hace si el banco la devolvió: `sqlLibroNoDevuelta` la
 * descarta. Sin salida ligada, «Rebotó…» no tenía contra qué buscar la devolución (reporte de Tesorería, 2026-12-29). Aquí
 * se busca, sólo al preguntar por el rebote, y con ella se piden las MISMAS pruebas que a un pago del banco.
 *
 * Decisiones de Edgar (2026-12-29):
 *  · **D1** vale para los pagos marcados con su PDF: misma cuenta, importe exacto, a no más de 3 días del comprobante;
 *  · **D2** si hay varias salidas posibles, u otro pago igual que pueda reclamar la misma, se niega y se dice por qué;
 *  · **D3** si el banco no muestra la salida, se niega: no basta la palabra de una persona.
 */
import type { Knex } from 'knex';
import { sqlPudoSerSuSalida } from './comision-o-tarjeta';
import { SQL_SALIDAS_LIGADAS, sqlSalidaAOtraCuenta } from './pago-por-el-banco.sql';
import { TOLERANCIA_BANCO } from './pago-por-el-banco';
import { DIAS_PARA_CONFIRMAR } from './pago-por-comprobante';
import { EVENTO_REBOTADO, type MovimientoDelBanco } from './pago-rebotado';

/** Una salida posible. `otros`: cuántos pagos más, sin salida ligada, la pueden reclamar. */
export interface SalidaCandidata extends MovimientoDelBanco { otros: number }

export type SalidaDelComprobante =
  | { estado: 'encontrada'; salida: MovimientoDelBanco }
  | { estado: 'sin_cuenta' }
  | { estado: 'sin_fecha' }
  | { estado: 'sin_salida'; dia: string }
  | { estado: 'varias'; salidas: number }
  | { estado: 'otro_pago'; salida: MovimientoDelBanco; otros: number };

/** Pura. `candidatas`: las de esa cuenta, por ese importe y en esos días, que no son ya la salida de otro pago. */
export function decidirSalidaDelComprobante(cuenta: string | null, dia: string | null, candidatas: readonly SalidaCandidata[]): SalidaDelComprobante {
  if (!cuenta) return { estado: 'sin_cuenta' };
  if (!dia) return { estado: 'sin_fecha' };
  if (!candidatas.length) return { estado: 'sin_salida', dia };
  if (candidatas.length > 1) return { estado: 'varias', salidas: candidatas.length };
  const { otros, ...salida } = candidatas[0];
  return otros > 0 ? { estado: 'otro_pago', salida, otros } : { estado: 'encontrada', salida };
}

const enPalabras = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Por qué no se sabe cuál fue su salida, en palabras de Tesorería; null si se encontró. Pura. */
export function motivoSinSalidaDelComprobante(s: SalidaDelComprobante): string | null {
  switch (s.estado) {
    case 'encontrada': return null;
    case 'sin_cuenta': return 'Este pago se marcó con su comprobante y no dice de qué cuenta salió: la Suite no sabe dónde buscar la devolución. Pide a Sistemas que lo revise.';
    case 'sin_fecha': return 'El comprobante de este pago no trae fecha: la Suite no sabe en qué días buscar su salida. Pide a Sistemas que lo revise.';
    case 'sin_salida':
      return `Este pago se marcó con su comprobante del ${enPalabras(s.dia)}, y el estado de cuenta no muestra una salida por ese importe exacto en esa cuenta, a no más de ${DIAS_PARA_CONFIRMAR} días. `
        + 'Si falta cargar esos días, espera a que se carguen. Si ya están, pide a Sistemas que lo revise.';
    case 'varias':
      return `Hay ${s.salidas} salidas por ese importe en esa cuenta en los días del comprobante, y no se sabe cuál es la de este pago. Pide a Sistemas que lo revise.`;
    case 'otro_pago':
      return `La salida del ${enPalabras(s.salida.fecha)} también puede ser de ${s.otros === 1 ? 'otro pago' : `otros ${s.otros} pagos`} por el mismo importe, y no se sabe de cuál es. Pide a Sistemas que lo revise.`;
  }
}

/** El día en que el comprobante dice que salió. ⛔ Sin respaldo en el día del programa: no es una prueba. Parámetros: `[tenant, comprobante]`. */
export const SQL_DIA_DEL_COMPROBANTE = `
SELECT to_char(coalesce(ocr_fecha, pago_date), 'YYYY-MM-DD') AS dia
  FROM finance.supplier_payment_proofs WHERE tenant_id = ? AND id = ?::uuid`;

/**
 * Las salidas posibles: esa cuenta, importe EXACTO y a no más de `DIAS_PARA_CONFIRMAR` días del comprobante, sin las que ya
 * regresaron por otro pago, las que el banco mandó a otra cuenta destino ni las comisiones. **Vienen también las devueltas**: es la que se
 * busca. Las ya ligadas a otro pago las quita `SQL_SALIDAS_LIGADAS`.
 * `otros` usa la ventana con la que el banco liga (±$1, ±3 días): todo pago que el worker pudiera casar con esa salida
 * cuenta. Un pendiente, aunque se haya preparado en otra cuenta, porque `pagarPorElBanco` le pone la de la salida.
 * Parámetros: `[tenant, cuenta, importe, día, hoy, pago, destino]`.
 */
export const SQL_SALIDAS_DEL_COMPROBANTE = `
WITH p AS (SELECT ?::uuid AS tenant, ?::uuid AS cuenta, ?::numeric AS importe, ?::date AS dia, ?::date AS hoy, ?::uuid AS pago, ?::text AS destino)
SELECT bm.id::text AS id, to_char(bm.movement_date, 'YYYY-MM-DD') AS fecha, bm.amount_out::float8 AS importe, bm.concept AS concepto,
       (SELECT count(*) FROM finance.payment_allocations o
          JOIN finance.payment_calendar_lots ol ON ol.id = o.lot_id
          LEFT JOIN finance.supplier_payment_proofs op ON op.id = o.paid_proof_id
         WHERE o.tenant_id = p.tenant AND o.id <> p.pago AND o.status IN ('pending', 'executed', 'failed')
           AND o.paid_bank_movement_id IS NULL AND o.payment_method IS DISTINCT FROM 'efectivo'
           AND abs(o.amount_assigned - bm.amount_out) <= ${TOLERANCIA_BANCO}
           AND (o.status = 'pending' OR o.bank_account_id IS NULL OR o.bank_account_id = p.cuenta)
           AND bm.movement_date BETWEEN coalesce(op.ocr_fecha, op.pago_date, ol.lot_date) - ${DIAS_PARA_CONFIRMAR}
                                    AND coalesce(op.ocr_fecha, op.pago_date, ol.lot_date) + ${DIAS_PARA_CONFIRMAR})::int AS otros
  FROM p
  JOIN finance.bank_movements bm
    ON bm.tenant_id = p.tenant AND bm.bank_account_id = p.cuenta AND bm.deleted_at IS NULL AND bm.amount_out = p.importe
   AND bm.movement_date BETWEEN p.dia - ${DIAS_PARA_CONFIRMAR} AND least(p.dia + ${DIAS_PARA_CONFIRMAR}, p.hoy)
  JOIN finance.bank_accounts ba ON ba.id = bm.bank_account_id AND ba.kind = 'bank'
 WHERE NOT ${sqlSalidaAOtraCuenta('bm.concept', 'p.destino')}
   AND ${sqlPudoSerSuSalida('bm.concept', 'p.pago')}
   AND NOT EXISTS (SELECT 1 FROM finance.payment_allocation_history h
                    WHERE h.tenant_id = p.tenant AND h.event = '${EVENTO_REBOTADO}'
                      AND h.detail -> 'banco' -> 'salida' ->> 'id' = bm.id::text)
 ORDER BY bm.movement_date, bm.id`;

/**
 * El mismo candado que `SQL_EN_FILA_POR_LA_DEVOLUCION`, cuando todavía no hay salida ligada: el importe es exacto, así que
 * la cuenta y el importe del pago son los de la salida. Se toma ANTES de buscarla. Parámetros: `[cuenta, importe]`.
 */
export const SQL_EN_FILA_POR_CUENTA_E_IMPORTE = `
SELECT pg_advisory_xact_lock(hashtextextended('PGP.260|' || (?::uuid)::text || '|' || trim_scale(?::numeric)::text, 0))`;

export interface PagoConComprobante {
  id: string;
  amount_assigned: string | number;
  bank_account_id?: string | null;
  paid_proof_id?: string | null;
  destination_account_text?: string | null;
}

/** Busca la salida del pago que se marcó con su comprobante. Sólo lee. */
export async function buscarSalidaDelComprobante(trx: Knex | Knex.Transaction, tenantId: string, a: PagoConComprobante, hoy: string): Promise<SalidaDelComprobante> {
  const cuenta = a.bank_account_id ?? null;
  const dia = ((await trx.raw(SQL_DIA_DEL_COMPROBANTE, [tenantId, a.paid_proof_id ?? null])).rows as { dia: string | null }[])[0]?.dia ?? null;
  if (!cuenta || !dia) return decidirSalidaDelComprobante(cuenta, dia, []);
  const filas = (await trx.raw(SQL_SALIDAS_DEL_COMPROBANTE, [tenantId, cuenta, a.amount_assigned, dia, hoy, a.id, a.destination_account_text ?? null])).rows as SalidaCandidata[];
  const ligadas = filas.length ? new Set(((await trx.raw(SQL_SALIDAS_LIGADAS, [tenantId])).rows as { id: string }[]).map((r) => r.id)) : new Set<string>();
  return decidirSalidaDelComprobante(cuenta, dia, filas.filter((f) => !ligadas.has(f.id)));
}

/**
 * ¿El banco trae una salida que pudo ser la de este pago, aunque la haya devuelto o nadie la haya ligado? Con una, el aviso
 * de `[PGP.232]` («el estado de cuenta no trae la salida») sería falso. Libro o descarga: la que tenga más salidas de ese
 * importe que pagos ya ligados a una de ellas (la descarga no comparte id con el libro, se cuenta).
 * Parámetros: `[tenant, cuenta, importe, día]`.
 */
export const SQL_HAY_SALIDA_SIN_LIGAR = `
WITH p AS (SELECT ?::uuid AS tenant, ?::uuid AS cuenta, ?::numeric AS importe, ?::date AS dia),
     libro AS (SELECT bm.id, EXISTS (SELECT 1 FROM finance.payment_allocations o
                                      WHERE o.tenant_id = p.tenant AND o.status <> 'cancelled' AND o.paid_bank_movement_id = bm.id) AS ligada
                 FROM p JOIN finance.bank_movements bm
                   ON bm.tenant_id = p.tenant AND bm.bank_account_id = p.cuenta AND bm.deleted_at IS NULL
                  AND abs(bm.amount_out - p.importe) <= ${TOLERANCIA_BANCO}
                  AND bm.movement_date BETWEEN p.dia - ${DIAS_PARA_CONFIRMAR} AND p.dia + ${DIAS_PARA_CONFIRMAR}),
     descarga AS (SELECT count(*) AS n
                    FROM p JOIN finance.bank_statement_lines s
                      ON s.tenant_id = p.tenant AND s.bank_account_id = p.cuenta
                     AND abs(s.amount_out - p.importe) <= ${TOLERANCIA_BANCO}
                     AND s.movement_date BETWEEN p.dia - ${DIAS_PARA_CONFIRMAR} AND p.dia + ${DIAS_PARA_CONFIRMAR})
SELECT greatest((SELECT count(*) FROM libro), (SELECT n FROM descarga)) > (SELECT count(*) FROM libro WHERE ligada) AS hay`;
