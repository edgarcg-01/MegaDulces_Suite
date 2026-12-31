/**
 * `[CAH.1.4p]` Lo que leen de la base las reglas del préstamo y la solicitud: tasas, topes y cierres.
 * Una sola lectura para los dos servicios (ley 9): si la pantalla de reglas y la de pedir leyeran cada
 * una a su modo, podrían decir que rige una tasa distinta.
 */
import type { Knex } from 'knex';
import type { CierreDelCiclo, TasaRegistrada, TopeRegistrado } from '@megadulces/hr';
import type { CondicionDelSolicitanteHttp } from '@megadulces/contracts';

export type TasaLeida = TasaRegistrada & { authority: string; decisionRef: string | null };
export type TopeLeido = TopeRegistrado & { authority: string; decisionRef: string | null };
export type CierreLeido = CierreDelCiclo & { authority: string; decisionRef: string | null; enUso: boolean };

/** Las tasas y los topes del tenant, con quién los dictó. */
export async function leerHistoriaDeReglas(trx: Knex.Transaction): Promise<{ tasas: TasaLeida[]; topes: TopeLeido[] }> {
  const { rows: t } = await trx.raw(
    `SELECT id::text, applicant_kind, weeks, rate_pct::text AS rate_pct, rate_basis,
            valid_from::text AS valid_from, valid_to::text AS valid_to, authority, decision_ref
       FROM hr.savings_loan_terms
      WHERE tenant_id = current_tenant_id() AND deleted_at IS NULL
      ORDER BY weeks, applicant_kind, valid_from`);
  const { rows: l } = await trx.raw(
    `SELECT id::text, max_amount_minor::text AS max_amount_minor,
            valid_from::text AS valid_from, valid_to::text AS valid_to, authority, decision_ref
       FROM hr.savings_loan_limits
      WHERE tenant_id = current_tenant_id() AND deleted_at IS NULL
      ORDER BY valid_from`);
  type FilaTasa = { id: string; applicant_kind: string; weeks: number; rate_pct: string; rate_basis: string; valid_from: string; valid_to: string | null; authority: string; decision_ref: string | null };
  type FilaTope = { id: string; max_amount_minor: string; valid_from: string; valid_to: string | null; authority: string; decision_ref: string | null };
  return {
    tasas: (t as FilaTasa[]).map((r) => ({
      id: r.id, condicion: r.applicant_kind as CondicionDelSolicitanteHttp, weeks: Number(r.weeks),
      ratePct: r.rate_pct, rateBasis: r.rate_basis as TasaRegistrada['rateBasis'],
      validFrom: r.valid_from, validTo: r.valid_to, authority: r.authority, decisionRef: r.decision_ref,
    })),
    topes: (l as FilaTope[]).map((r) => ({
      id: r.id, maxAmountMinor: BigInt(r.max_amount_minor), validFrom: r.valid_from, validTo: r.valid_to,
      authority: r.authority, decisionRef: r.decision_ref,
    })),
  };
}

/** Los cierres de ciclo del tenant, del más nuevo al más viejo, y si ya los usa un préstamo. */
export async function leerCierres(trx: Knex.Transaction): Promise<CierreLeido[]> {
  const { rows } = await trx.raw(
    `SELECT c.id::text, c.year, c.last_deduction_on::text AS last_deduction_on, c.authority, c.decision_ref,
            EXISTS (SELECT 1 FROM hr.savings_loans l WHERE l.cycle_id = c.id) AS en_uso
       FROM hr.savings_cycles c
      WHERE c.tenant_id = current_tenant_id() AND c.deleted_at IS NULL
      ORDER BY c.year DESC`);
  type Fila = { id: string; year: number; last_deduction_on: string; authority: string; decision_ref: string | null; en_uso: boolean };
  return (rows as Fila[]).map((r) => ({
    id: r.id, year: Number(r.year), lastDeductionOn: r.last_deduction_on,
    authority: r.authority, decisionRef: r.decision_ref, enUso: Boolean(r.en_uso),
  }));
}

/** `ppm` → por ciento con 4 decimales, como lo guarda la base: 40,000 ppm = `'4.0000'`. */
export function ppmAPct(ppm: bigint | null): string | null {
  return ppm === null ? null : `${ppm / 10_000n}.${String(ppm % 10_000n).padStart(4, '0')}`;
}
