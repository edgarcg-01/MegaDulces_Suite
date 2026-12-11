import type { Knex } from 'knex';
import {
  CORTE_OFICINAS, esDeOtraFactura, leerLlaveDeObligacion,
  type CopiaEnOficinas, type CorteEvidenciaHttp, type CorteLiberacionRow, type NotaAplicada, type PagoOficinasDelCorte,
} from '@megadulces/contracts';
import { keplerPayableId } from '@megadulces/contracts/finance/kepler-payable-key';

/**
 * `[PGP.257]` **La evidencia de una factura «por confirmar» y las liberaciones a mano.**
 *
 * La regla vive en `libs/contracts/src/finance/corte-liberacion.contract.ts`; acá se MIDE, con las mismas llaves que
 * la regla del corte (`corte-suelta.sql.ts`): copias y pagos de Oficinas por el importe o lo pendiente (±$1) del mismo
 * acreedor, y lo aplicado a la factura con la llave de la vista (sucursal + tipo/subtipo/folio), marcando lo que aplicó
 * un documento cancelado (`[PGP.237]`, la misma llave que la vista en `[PGP.67]`/`[PGP.99]`).
 *
 * ⛔ La factura se lee de `v_supplier_payables` dentro de un CTE MATERIALIZED con el mismo filtro que la regla del
 * corte (sucursal ≠ 00, vencida antes del corte): filtrada por folio directo, el planificador cruzaba la vista entera
 * en ciclo anidado (medido el 2026-12-01: más de 2 minutos; así, menos de 1 s).
 */

export const TABLA_LIBERACIONES = 'finance.cutoff_releases';

/** ¿Ya existe la tabla? (la migración `pgp257` se aplica antes de soltar; sin ella no hay liberaciones). */
export async function hayTablaDeLiberaciones(trx: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS existe`, [TABLA_LIBERACIONES]);
  return !!rows[0]?.existe;
}

interface FilaLiberacion {
  entity_ref: string; blocked_entity_refs: string[] | null; reason: string; created_by: string; created_by_name?: string | null; created_at: Date | string;
}
const comoFila = (r: FilaLiberacion): CorteLiberacionRow => ({
  entity_ref: r.entity_ref,
  bloquea: r.blocked_entity_refs ?? [],
  motivo: r.reason,
  // Se pinta el nombre de la persona; sin él (o una fila vieja), su usuario.
  por: (r.created_by_name ?? '').trim() || r.created_by,
  cuando: new Date(r.created_at).toISOString(),
});

/** Las liberaciones vivas (sin revocar). Sin la tabla, ninguna. */
export async function leerLiberaciones(trx: Knex | Knex.Transaction, tenantId: string): Promise<CorteLiberacionRow[]> {
  if (!(await hayTablaDeLiberaciones(trx))) return [];
  const rows = await trx(TABLA_LIBERACIONES).where({ tenant_id: tenantId }).whereNull('revoked_at')
    .orderBy('created_at', 'desc').select('entity_ref', 'blocked_entity_refs', 'reason', 'created_by', 'created_by_name', 'created_at') as FilaLiberacion[];
  return rows.map(comoFila);
}

/** La liberación viva que bloquea esta obligación (es la copia de Oficinas de una factura liberada), o `null`. */
export async function liberacionQueBloquea(trx: Knex | Knex.Transaction, tenantId: string, obligationId: string): Promise<CorteLiberacionRow | null> {
  if (!(await hayTablaDeLiberaciones(trx))) return null;
  const r = await trx(TABLA_LIBERACIONES).where({ tenant_id: tenantId }).whereNull('revoked_at')
    .whereRaw('?::uuid = ANY(blocked_obligation_ids)', [obligationId])
    .first('entity_ref', 'blocked_entity_refs', 'reason', 'created_by', 'created_by_name', 'created_at') as FilaLiberacion | undefined;
  return r ? comoFila(r) : null;
}

const SQL_FACTURA = `
  WITH v AS MATERIALIZED (
    SELECT p.sucursal, p.proveedor, p.doc_tipo, p.doc_sub, btrim(p.folio) AS folio, p.referencia,
           p.importe::float8 AS importe, p.pendiente::float8 AS pendiente, p.vencimiento
      FROM analytics.v_supplier_payables p
     WHERE p.tenant_id = ? AND p.sucursal <> '00' AND p.vencimiento < ?::date
  )
  SELECT sucursal, proveedor, doc_tipo::text AS doc_tipo, doc_sub::text AS doc_sub, folio, referencia, importe, pendiente,
         to_char(vencimiento, 'YYYY-MM-DD') AS vencimiento
    FROM v
   WHERE sucursal = ? AND doc_tipo::text = ? AND doc_sub::text = ? AND folio = ?`;

/**
 * Por qué una factura sigue «por confirmar»: sus copias y pagos en Oficinas, lo aplicado (y si se canceló), y si ya se
 * liberó. `null` si no es una factura de sucursal anterior al corte que Kepler todavía debe.
 */
export async function leerEvidenciaCorte(trx: Knex | Knex.Transaction, tenantId: string, entityRef: string): Promise<CorteEvidenciaHttp | null> {
  const k = leerLlaveDeObligacion(entityRef);
  if (!k || k.sucursal === '00') return null;
  const f = (await trx.raw(SQL_FACTURA, [tenantId, CORTE_OFICINAS, k.sucursal, k.tipo, k.subtipo, k.folio])).rows[0] as
    | { sucursal: string; proveedor: string; doc_tipo: string; doc_sub: string; folio: string; referencia: string | null; importe: number; pendiente: number; vencimiento: string | null }
    | undefined;
  if (!f) return null;

  // Copias: cargos de Oficinas del mismo acreedor por el importe o lo pendiente (±$1), con lo que Kepler guarda que se debe.
  const copiasRaw = (await trx.raw(`
    SELECT e.c4::text AS tipo, e.c5::text AS sub, btrim(e.c6) AS folio, nullif(btrim(e.c16), '') AS referencia,
           e.c11::float8 AS importe, coalesce(e.c20, 0)::float8 AS saldo
      FROM kepler_ods.kdxe e
     WHERE e.sucursal = '00' AND btrim(e.c1) = '00' AND btrim(e.c2) = ? AND e.c3 = 'A'
       AND (abs(e.c11 - ?) <= 1 OR abs(e.c11 - ?) <= 1)
     ORDER BY e.c6`, [f.proveedor, f.importe, f.pendiente])).rows as { tipo: string; sub: string; folio: string; referencia: string | null; importe: number; saldo: number }[];
  const idsCopias = copiasRaw.map((c) => keplerPayableId('00', c.tipo, c.sub, c.folio));
  const enCalendario = new Map<string, string>();
  if (idsCopias.length) {
    const vivos = (await trx.raw(`
      SELECT i.obligation_id::text AS id, min(l.lot_date)::text AS dia
        FROM finance.payment_allocation_items i
        JOIN finance.payment_allocations a ON a.id = i.allocation_id
        JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
       WHERE i.tenant_id = ? AND i.obligation_source = 'kepler_payable' AND i.obligation_id::text = ANY(?::text[])
         AND a.status IN ('pending', 'executed')
       GROUP BY 1`, [tenantId, idsCopias])).rows as { id: string; dia: string }[];
    for (const r of vivos) enCalendario.set(r.id, String(r.dia).slice(0, 10));
  }
  const factura = { sucursal: f.sucursal, folio: f.folio, referencia: f.referencia };
  const copias: CopiaEnOficinas[] = copiasRaw.map((c, i) => ({
    entity_ref: `oblig:00|${c.tipo}|${c.sub}|${c.folio}`,
    folio: c.folio, referencia: c.referencia, importe: Number(c.importe), saldo: Number(c.saldo),
    de_otra_factura: esDeOtraFactura(c.referencia, factura),
    en_calendario: enCalendario.get(idsCopias[i]) ?? null,
  }));

  // Pagos y anticipos de Oficinas al acreedor por el importe o lo pendiente (±$1).
  const pagos = ((await trx.raw(`
    SELECT btrim(e.c6) AS folio, e.c4::int AS tipo, e.c11::float8 AS importe,
           CASE WHEN e.c7 >= '1900-01-01'::timestamp THEN to_char(e.c7::date, 'YYYY-MM-DD') END AS fecha
      FROM kepler_ods.kdxe e
     WHERE e.sucursal = '00' AND btrim(e.c1) = '00' AND btrim(e.c2) = ? AND e.c3 = 'D' AND e.c4::int IN (25, 26, 60)
       AND (abs(e.c11 - ?) <= 1 OR abs(e.c11 - ?) <= 1)
     ORDER BY e.c7`, [f.proveedor, f.importe, f.pendiente])).rows as PagoOficinasDelCorte[])
    .map((p) => ({ ...p, importe: Number(p.importe) }));

  // Lo aplicado a la factura en su sucursal que no es pago ni anticipo propio, y si su documento se canceló en Kepler.
  const notas = ((await trx.raw(`
    SELECT CASE WHEN f.c4 IS NULL THEN NULL ELSE f.c4::int END AS tipo, btrim(f.c6) AS folio, f.c10::float8 AS aplicado,
           EXISTS (SELECT 1 FROM kepler_ods.kdm1 m
                    WHERE m.sucursal = f.sucursal AND m.c1 = f.c1 AND m.c10 = f.c2 AND m.c3 = 'D'
                      AND m.c4 = f.c4 AND m.c5 = f.c5 AND m.c6 = f.c6 AND m.c43 = 'C') AS cancelada
      FROM kepler_ods.kdxf f
     WHERE f.sucursal = ? AND btrim(f.c1) = f.sucursal AND f.c7::text = ? AND f.c8::text = ? AND btrim(f.c9) = ?
       AND f.c10 > 0 AND (f.c4 IS NULL OR f.c4::int NOT IN (25, 26, 60))
     ORDER BY f.c6`, [f.sucursal, f.doc_tipo, f.doc_sub, f.folio])).rows as NotaAplicada[])
    .map((n) => ({ ...n, aplicado: Number(n.aplicado), cancelada: !!n.cancelada }));

  let liberada: CorteLiberacionRow | null = null;
  if (await hayTablaDeLiberaciones(trx)) {
    const r = await trx(TABLA_LIBERACIONES).where({ tenant_id: tenantId, entity_ref: entityRef.trim() }).whereNull('revoked_at')
      .first('entity_ref', 'blocked_entity_refs', 'reason', 'created_by', 'created_by_name', 'created_at') as FilaLiberacion | undefined;
    liberada = r ? comoFila(r) : null;
  }

  return {
    entity_ref: `oblig:${f.sucursal}|${f.doc_tipo}|${f.doc_sub}|${f.folio}`,
    sucursal: f.sucursal, proveedor: f.proveedor, folio: f.folio, referencia: f.referencia,
    importe: Number(f.importe), pendiente: Number(f.pendiente), vencimiento: f.vencimiento,
    copias, pagos_en_oficinas: pagos, notas, liberada,
  };
}
