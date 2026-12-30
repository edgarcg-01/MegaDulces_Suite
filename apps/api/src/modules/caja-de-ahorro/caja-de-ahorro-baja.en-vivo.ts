/**
 * `[CAH.1.1c]` **La liquidación de una baja, en vivo**: lo que la bandeja de bajas muestra y lo que la caja
 * de efectivo necesita para cobrar el cheque de una baja (`[CAH.1.7]`). Vive aparte del servicio de bajas
 * para que la bandeja de entrega lo lea sin depender de él. NO escribe.
 */
import type { Knex } from 'knex';
import {
  CONCEPTO_AHORRO, REPO_NOMINA_VIGENTE, liquidarBaja, motivoParaNoLiquidar, sabadoDeLaSemana, ultimaSemanaComoSocio,
  type LiquidacionDeBaja,
} from '@megadulces/hr';
import { CajaDeAhorroPrestamoAbonosService } from './caja-de-ahorro-prestamo-abonos.service';
import { ultimoDatoDelRecibo } from './caja-de-ahorro.recibo';

/** Quien registró la baja no la entrega (dos personas). La dicen la baja y la caja de efectivo. */
export const NO_ENTREGA_QUIEN_REGISTRO_LA_BAJA = 'Tú registraste esta baja: la entrega la hace otra persona de Tesorería.';

export const SELECT_BAJA = `
  SELECT w.id::text AS id, w.folio, w.status, w.employee_code, w.employee_name, w.left_on::text AS left_on,
         m.left_reason, to_char(m.joined_on, 'YYYY-MM-DD') AS joined_on,
         w.savings_minor::text AS savings_minor, w.loan_pending_minor::text AS loan_pending_minor,
         w.offset_minor::text AS offset_minor, w.payout_minor::text AS payout_minor, w.shortfall_minor::text AS shortfall_minor,
         l.folio AS loan_folio, l.guarantor_employee_code, l.guarantor_name,
         w.delivery_method, w.transfer_reference, w.delivered_at, w.created_at, w.created_by::text AS created_by,
         w.cash_reason, coalesce(nullif(btrim(uw.nombre), ''), uw.username) AS cash_witness_name,
         w.cancelled_at, w.cancel_reason,
         (SELECT to_char(bm.movement_date, 'YYYY-MM-DD') FROM finance.bank_movements bm WHERE bm.id = w.bank_movement_id) AS bank_movement_date,
         coalesce(ba.alias, ba.bank || ' ' || ba.account_label) AS transfer_account_name,
         coalesce(nullif(btrim(uc.nombre), ''), uc.username) AS created_by_name,
         coalesce(nullif(btrim(ud.nombre), ''), ud.username) AS delivered_by_name,
         coalesce(nullif(btrim(ux.nombre), ''), ux.username) AS cancelled_by_name
    FROM hr.savings_withdrawals w
    JOIN hr.savings_members m ON m.id = w.member_id
    LEFT JOIN hr.savings_loans l ON l.id = w.loan_id
    LEFT JOIN finance.bank_accounts ba ON ba.id = w.transfer_account_id
    LEFT JOIN identity.users uc ON uc.id = w.created_by
    LEFT JOIN identity.users ud ON ud.id = w.delivered_by
    LEFT JOIN identity.users ux ON ux.id = w.cancelled_by
    LEFT JOIN identity.users uw ON uw.id = w.cash_witness_user_id`;

export interface FilaBaja {
  id: string; folio: string; status: 'por_entregar' | 'entregado' | 'cancelado'; employee_code: string; employee_name: string;
  left_on: string; left_reason: string | null; joined_on: string;
  savings_minor: string | null; loan_pending_minor: string | null; offset_minor: string | null; payout_minor: string | null;
  shortfall_minor: string | null; loan_folio: string | null; guarantor_employee_code: string | null; guarantor_name: string | null;
  delivery_method: 'transferencia' | 'efectivo' | 'sin_dinero' | null; transfer_reference: string | null;
  cash_reason: string | null; cash_witness_name: string | null;
  /** `[CAH.1.8]` El día del movimiento del banco que confirma la transferencia. */
  bank_movement_date: string | null;
  delivered_at: Date | string | null; created_at: Date | string; created_by: string | null;
  cancelled_at: Date | string | null; cancel_reason: string | null; transfer_account_name: string | null;
  created_by_name: string | null; delivered_by_name: string | null; cancelled_by_name: string | null;
}

/** Lo que se sabe en vivo de una baja por entregar. */
export interface EnVivo {
  ahorro: bigint;
  ahorroRegistradoHasta: string | null;
  prestamo: { id: string; folio: string; pendiente: bigint; avalCodigo: string; avalNombre: string } | null;
  liquidacion: LiquidacionDeBaja | null;
  bloqueo: { motivo: string; razon: string } | null;
}

/** La liquidación en vivo: su ahorro, su préstamo y lo que frena entregarla. NO escribe. */
export async function liquidacionEnVivo(
trx: Knex.Transaction, abonos: CajaDeAhorroPrestamoAbonosService, f: FilaBaja, paraEscribir: boolean,
): Promise<EnVivo> {
  const empleado = f.employee_code;
  const { ultimaSemanaConDato } = await ultimoDatoDelRecibo(trx);
  const { rows: [cta] } = await trx.raw(
    `SELECT coalesce(sum(b.balance_minor), 0)::text AS saldo
       FROM cashbook.accounts a LEFT JOIN cashbook.account_balances b ON b.account_id = a.id
      WHERE a.holder_kind = 'empleado' AND a.holder_ref = ? AND a.code LIKE 'AHORRO:%'`, [empleado]);
  const ahorro = BigInt(String(cta?.saldo ?? '0'));

  // Las semanas con ahorro que el recibo descontó y el libro no tiene, desde que entró al fondo hasta
  // la última que se le pagó como socio (lo descontado después de la baja lo marca el registro aparte).
  const desde = sabadoDeLaSemana(f.joined_on);
  const hasta = ultimaSemanaComoSocio(f.left_on);
  const { rows: delRecibo } = await trx.raw(
    `SELECT DISTINCT to_char(d.period_from::date - ((extract(isodow FROM d.period_from)::int + 1) % 7), 'YYYY-MM-DD') AS sabado
       FROM contpaqi_ods.v_nomina_detalle_concepto d
      WHERE d.employee_code = ? AND d.concept_code = ? AND d.source_repo = ?
        AND d.amount IS NOT NULL AND d.amount <> 0 AND d.period_from >= ?::date AND d.period_from < ?::date + 7`,
    [empleado, CONCEPTO_AHORRO, REPO_NOMINA_VIGENTE, desde, hasta]);
  const { rows: vivos } = await trx.raw(
    `SELECT split_part(e.event_ref, ':', 3) AS sabado
       FROM cashbook.entries e
      WHERE e.event_kind = 'caja_ahorro_semana' AND e.event_ref LIKE ? AND e.reverses_entry_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM cashbook.entries r WHERE r.reverses_entry_id = e.id)`,
    [`cah:${empleado}:%:${CONCEPTO_AHORRO}`]);
  const registradas = new Set((vivos as { sabado: string }[]).map((x) => x.sabado));
  const semanasSinRegistrar = (delRecibo as { sabado: string }[]).map((x) => x.sabado).filter((s) => !registradas.has(s));
  const ahorroRegistradoHasta = [...registradas].sort().pop() ?? null;

  // Sus préstamos: los pedidos o autorizados frenan; el entregado se cobra.
  const { rows: pendientes } = await trx.raw(
    `SELECT folio FROM hr.savings_loans WHERE employee_code = ? AND status IN ('por_autorizar', 'autorizado') ORDER BY folio`, [empleado]);
  const { rows: entregados } = await trx.raw(
    `SELECT id::text AS id, folio, guarantor_employee_code, guarantor_name FROM hr.savings_loans
      WHERE employee_code = ? AND status = 'entregado' ORDER BY first_payment_on${paraEscribir ? ' FOR UPDATE' : ''}`, [empleado]);
  const vivosP = entregados as { id: string; folio: string; guarantor_employee_code: string; guarantor_name: string }[];
  let prestamo: EnVivo['prestamo'] = null;
  let conflicto = false;
  if (vivosP.length === 1) {
    const cobro = (await abonos.cobrosDe(trx, empleado)).find((x) => x.f.folio === vivosP[0].folio);
    conflicto = !cobro || cobro.c.semanasConConflicto > 0;
    prestamo = {
      id: vivosP[0].id, folio: vivosP[0].folio, pendiente: cobro ? cobro.c.estado.pendienteMinor : 0n,
      avalCodigo: vivosP[0].guarantor_employee_code, avalNombre: vivosP[0].guarantor_name,
    };
  }
  const bloqueo = motivoParaNoLiquidar({
    estado: f.status, semanaDeLaBaja: hasta, ultimaSemanaConDato,
    semanasSinRegistrar, prestamosPorEntregar: (pendientes as { folio: string }[]).map((x) => x.folio),
    prestamosVivos: vivosP.map((x) => x.folio), prestamoConConflicto: conflicto,
  });
  let liquidacion: LiquidacionDeBaja | null = null;
  if (ahorro >= 0n && vivosP.length <= 1 && !conflicto) liquidacion = liquidarBaja(ahorro, prestamo?.pendiente ?? 0n);
  if (ahorro < 0n) {
    return { ahorro, ahorroRegistradoHasta, prestamo, liquidacion: null,
      bloqueo: { motivo: 'ahorro_negativo', razon: 'Su cuenta de ahorro está en negativo: alguien escribió por fuera del acto. Revísalo antes de entregar.' } };
  }
  return { ahorro, ahorroRegistradoHasta, prestamo, liquidacion, bloqueo };
}
