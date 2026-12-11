import type { Knex } from 'knex';
import {
  DESTINO_DE_LA_NOMINA, ESTADOS_DIA_AUTORIZADO, autorizadoPorContrato, decidirProvision, estimarProvision,
  metodoDeLaNomina, notaDeProvision, provisionesPorProgramar, semanaDelGasto, semanasPorProvisionar, serieDeNomina, subtipoDelCargo,
  sucursalesEsperadas, sumarDias, viernesCerrados, viernesDelBanco,
  type ConceptoRenglonCargo, type NominaDelViernes, type ReglaImporteCargo, type TipoContratoCargo,
} from '@megadulces/contracts';
import { recalcularObligacion } from '../payment-calendar/recalcular-obligacion';
import { SQL_SALIDAS_LIGADAS } from '../payment-calendar/pago-por-el-banco.sql';
import { EVENTO_PROGRAMADO_POR_CONTRATO, EVENTO_RECALCULADO_POR_CONTRATO, ajustarImporteEstimado } from './cargo-del-mes.sql';

/**
 * `[PGP.215]` C1 — **La nómina provisionada** (anexo CR §3.5; DCR3, DCR7, DCR12). Los únicos caminos que escriben la
 * provisión de un contrato semanal (regla 14; el contrato mismo nace en `contratos-de-cargo.sql.ts`):
 *
 *  · `programarProvisionesDeNomina` — por cada renglón de un contrato semanal CONFIRMADO y cada semana del horizonte (la
 *    de hoy y la siguiente): la provisión en `finance.financial_commitments` (periodo = la semana ISO, `2026-W49`) y su
 *    pago en el día de nómina desde la cuenta del contrato, ya autorizado por el contrato. El importe es DCR7: lo que la
 *    cuenta pagó de nómina los 4 viernes cerrados, entre 4. El método es el de la cuenta: cheque o transferencia a
 *    «Dispersión de nómina». Idempotente; lo que no genera, lo dice.
 *  · `cerrarProvisionesDeNomina` — DCR12, «con lo primero» (la regla pura es `decidirProvision`): mientras vive, aparta lo
 *    estimado menos lo que el banco ya pagó de nómina en la semana y menos la nómina REAL que Tesorería ya programó en el
 *    Calendario desde esa cuenta. Se RETIRA (cancelada, con su motivo en la nota y la bitácora) cuando el banco pagó y el
 *    viernes pasó, cuando las sucursales pasaron su gasto (DCR3) o cuando lo programado ya cubre lo estimado. ⚠️ Una
 *    provisión no es un pago: nunca se marca pagada ni se queda con las salidas del banco, que son de los pagos reales
 *    (corregido el 2026-11-30: desde el 13-nov Tesorería programa en el Calendario cada gasto de nómina y lo marca pagado).
 *
 * Quién los llama: la pasada de los cargos del banco (`ChargeContractsService.pasada`, con cada carga del banco).
 */

/** Hasta dónde se miran provisiones que alguien marcó pagadas a mano (se retiran): más atrás ya no es de hoy. */
export const DIAS_PARA_ANOTAR_EL_GASTO = 60;

const PERIODO_SEMANAL = `'^[0-9]{4}-W[0-9]{2}$'`;
const redondo = (n: number) => Math.round(n * 100) / 100;
const existe = async (trx: Knex | Knex.Transaction, rel: string) => Boolean((await trx.raw(`SELECT to_regclass(?) IS NOT NULL AS t`, [rel])).rows[0]?.t);

// ─── Lo que se lee ───────────────────────────────────────────────────────────────────────────────

/** Una salida del banco categorizada como nómina («nomina» de Bancos), de una cuenta de banco. */
export interface SalidaDeNomina { id: string; cuenta: string; fecha: string; importe: number; cheque: boolean }

/** Las salidas de nómina del banco entre dos fechas (descarga y estados subidos, como `[PGP.209]`). */
export async function leerNominaDelBanco(
  trx: Knex | Knex.Transaction, tenantId: string, desde: string, hasta: string, cuentas?: readonly string[],
): Promise<SalidaDeNomina[]> {
  const params: Knex.RawBinding[] = [tenantId, desde, hasta];
  if (cuentas) params.push([...cuentas] as unknown as Knex.RawBinding);
  return (await trx.raw(`
    SELECT m.id::text AS id, m.bank_account_id::text AS cuenta, to_char(m.movement_date, 'YYYY-MM-DD') AS fecha,
           m.amount_out::float AS importe, (upper(coalesce(m.concept, '')) ~ 'CHEQUE') AS cheque
      FROM finance.bank_movements m
      JOIN finance.movement_categories c ON c.id = m.category_id
      JOIN finance.bank_accounts ba ON ba.id = m.bank_account_id
     WHERE m.tenant_id = ? AND m.deleted_at IS NULL AND c.code = 'nomina' AND m.amount_out > 0 AND ba.kind = 'bank'
       AND m.sync_source IN ('banco', 'upload') AND m.movement_date BETWEEN ?::date AND ?::date
       ${cuentas ? 'AND m.bank_account_id = ANY(?::uuid[])' : ''}
     ORDER BY m.movement_date, m.id`, params)).rows as SalidaDeNomina[];
}

export interface NominaDeLaCuenta { pagos: NominaDelViernes[]; cheques: number; total: number }

/** Las salidas de nómina, por cuenta y por viernes del banco (sábado → viernes). */
export function nominaPorCuenta(salidas: readonly SalidaDeNomina[]): Map<string, NominaDeLaCuenta> {
  const out = new Map<string, NominaDeLaCuenta>();
  for (const s of salidas) {
    const c = out.get(s.cuenta) ?? { pagos: [], cheques: 0, total: 0 };
    const viernes = viernesDelBanco(s.fecha);
    const p = c.pagos.find((x) => x.viernes === viernes);
    if (p) p.importe = redondo(p.importe + s.importe); else c.pagos.push({ viernes, importe: redondo(s.importe) });
    c.total = redondo(c.total + s.importe);
    if (s.cheque) c.cheques = redondo(c.cheques + s.importe);
    out.set(s.cuenta, c);
  }
  return out;
}

/** El acreedor de nómina en el catálogo de Kepler (`kdxd`, nombre «NOMINA»). `null` si no está o hay más de uno. */
export async function acreedorDeNomina(trx: Knex | Knex.Transaction): Promise<string | null> {
  if (!(await existe(trx, 'kepler_ods.kdxd'))) return null;
  const filas = (await trx.raw(`SELECT DISTINCT btrim(c2) AS codigo FROM kepler_ods.kdxd WHERE upper(btrim(c3)) = 'NOMINA'`)).rows as { codigo: string }[];
  return filas.length === 1 ? filas[0].codigo : null;
}

/**
 * Una semana de nómina en Kepler: qué sucursales pasaron su gasto y la llave de cada gasto en el Calendario (la de
 * `analytics.v_supplier_payables`, `sqlKeplerPayableId`): con ella se ve si Tesorería ya programó esa nómina real.
 */
export interface SemanaDeGasto { sucursales: Set<string>; llaves: string[] }
/** Por acreedor: cada semana de nómina (la del texto del gasto o, si no la dice, la de su fecha). */
export type GastoDeNomina = Map<string, Map<string, SemanaDeGasto>>;

/**
 * Los gastos de nómina de Kepler (`X-A-10` del acreedor, no cancelados) desde una fecha. `null` si el ODS no está: el gasto
 * no se pudo medir, y entonces ninguna provisión se da por cubierta (regla 11). La llave es la MISMA fórmula que
 * `sqlKeplerPayableId` (`kepler-payable-key.contract.ts`) sobre las columnas del documento.
 */
export async function leerGastoDeNomina(trx: Knex | Knex.Transaction, acreedores: readonly string[], desde: string): Promise<GastoDeNomina | null> {
  if (!(await existe(trx, 'kepler_ods.kdm1'))) return null;
  const out: GastoDeNomina = new Map(acreedores.map((a) => [a, new Map()]));
  if (!acreedores.length) return out;
  const filas = (await trx.raw(`
    SELECT btrim(m.c10) AS acreedor, m.sucursal, to_char(m.c9, 'YYYY-MM-DD') AS fecha, concat_ws(' ', m.c24, m.c25, m.c26) AS texto,
           md5('kepler_payable|' || m.sucursal || '|' || m.c4 || '|' || m.c5 || '|' || btrim(m.c6))::uuid::text AS llave
      FROM kepler_ods.kdm1 m
     WHERE btrim(m.c1) = m.sucursal AND m.c2 = 'X' AND m.c3 = 'A' AND m.c4 = 10 AND btrim(m.c10) = ANY(?::text[])
       AND m.c43 IS DISTINCT FROM 'C' AND m.c9 >= ?::date`, [[...acreedores], desde])).rows as
    { acreedor: string; sucursal: string; fecha: string; texto: string | null; llave: string }[];
  for (const f of filas) {
    const porSemana = out.get(f.acreedor);
    if (!porSemana) continue;
    const { periodo } = semanaDelGasto(f.texto, f.fecha);
    const s = porSemana.get(periodo) ?? { sucursales: new Set<string>(), llaves: [] };
    s.sucursales.add(f.sucursal);
    s.llaves.push(f.llave);
    porSemana.set(periodo, s);
  }
  return out;
}

/**
 * Lo que el gasto dice de una semana: qué sucursales se esperan, cuáles ya lo pasaron y las llaves de sus gastos.
 * `esperadas = null`: sin medir.
 */
function gastoDeLaSemana(gasto: GastoDeNomina | null, acreedor: string | null, periodo: string): { esperadas: string[] | null; conGasto: string[]; llaves: string[] } {
  const porSemana = acreedor && gasto ? gasto.get(acreedor) : undefined;
  if (!porSemana) return { esperadas: null, conGasto: [], llaves: [] };
  const sucursales = new Map([...porSemana].map(([p, s]) => [p, s.sucursales]));
  const esta = porSemana.get(periodo);
  return { esperadas: sucursalesEsperadas(periodo, sucursales), conGasto: [...(esta?.sucursales ?? [])].sort(), llaves: esta?.llaves ?? [] };
}

/**
 * `[PGP.215]` La nómina REAL de una semana que Tesorería ya programó en el Calendario (desde el 13-nov programa cada gasto el
 * viernes que se paga, medido): por cuenta de origen, lo de los pagos pendientes o pagados que llevan esos gastos. Ese
 * dinero ya cuenta en el aviso de saldo como pago con cuenta: la provisión no lo vuelve a apartar.
 */
async function leerNominaProgramada(trx: Knex.Transaction, tenantId: string, llaves: readonly string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!llaves.length) return out;
  const filas = (await trx.raw(`
    SELECT a.bank_account_id::text AS cuenta, i.obligation_id::text AS llave, sum(i.applied_amount)::float AS importe
      FROM finance.payment_allocation_items i
      JOIN finance.payment_allocations a ON a.id = i.allocation_id
     WHERE a.tenant_id = ? AND a.status IN ('pending', 'executed') AND a.bank_account_id IS NOT NULL
       AND i.obligation_source = 'kepler_payable' AND i.obligation_id::text = ANY(?::text[])
     GROUP BY 1, 2`, [tenantId, [...llaves]])).rows as { cuenta: string; llave: string; importe: number }[];
  for (const f of filas) {
    const c = out.get(f.cuenta) ?? new Map<string, number>();
    c.set(f.llave, redondo((c.get(f.llave) ?? 0) + f.importe));
    out.set(f.cuenta, c);
  }
  return out;
}

// ─── Programar ───────────────────────────────────────────────────────────────────────────────────

export interface ProvisionGenerada {
  contrato_id: string; renglon_id: string; periodo: string; fecha: string; importe: number; metodo: 'cheque' | 'transferencia'; allocation_id: string;
}
export interface ProvisionOmitida { contrato_id: string; renglon_id: string; periodo: string; motivo: string }
export interface ResultadoProvisiones { generadas: ProvisionGenerada[]; ya_estaban: number; omitidas: ProvisionOmitida[] }

interface RenglonSemanal {
  contrato_id: string; kind: TipoContratoCargo; creditor_name: string; cuenta: string; day_from: number; inicio: string | null; fin: string | null;
  kepler_creditor_code: string | null; confirmed_at: Date | string; renglon_id: string; concept: ConceptoRenglonCargo; description: string;
  amount_rule: ReglaImporteCargo; fixed_amount: number | null; charges_per_period: number; series_key: string | null;
}

export async function programarProvisionesDeNomina(trx: Knex.Transaction, tenantId: string, actor: string, hoy: string): Promise<ResultadoProvisiones> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`pgp215:provisionar:${tenantId}`]);
  const out: ResultadoProvisiones = { generadas: [], ya_estaban: 0, omitidas: [] };
  const renglones = (await trx.raw(`
    SELECT c.id::text AS contrato_id, c.kind, c.creditor_name, c.charge_bank_account_id::text AS cuenta, c.day_from,
           to_char(c.starts_on, 'YYYY-MM-DD') AS inicio, to_char(c.ends_on, 'YYYY-MM-DD') AS fin, c.kepler_creditor_code, c.confirmed_at,
           l.id::text AS renglon_id, l.concept, l.description, l.amount_rule, l.fixed_amount::float AS fixed_amount, l.charges_per_period, l.series_key
      FROM finance.charge_contracts c
      JOIN finance.charge_contract_lines l ON l.tenant_id = c.tenant_id AND l.contract_id = c.id
     WHERE c.tenant_id = ? AND c.status = 'confirmado' AND c.cadence = 'semanal'
     ORDER BY c.id, l.sort_order, l.id`, [tenantId])).rows as RenglonSemanal[];
  if (!renglones.length) return out;

  const periodos = semanasPorProvisionar(hoy);
  const yaEstan = new Set(((await trx.raw(`
    SELECT contract_line_id::text || '|' || period AS k FROM finance.financial_commitments
     WHERE tenant_id = ? AND contract_line_id = ANY(?::uuid[]) AND period = ANY(?::text[])`,
  [tenantId, renglones.map((r) => r.renglon_id), periodos])).rows as { k: string }[]).map((r) => r.k));

  // DCR7: lo que pagó cada cuenta los 4 viernes cerrados.
  const cerrados = viernesCerrados(hoy);
  const nomina = nominaPorCuenta(await leerNominaDelBanco(trx, tenantId, sumarDias(cerrados[cerrados.length - 1], -6), cerrados[0],
    [...new Set(renglones.map((r) => r.cuenta))]));
  const acreedores = [...new Set(renglones.map((r) => r.kepler_creditor_code).filter((a): a is string => !!a))];
  const gasto = acreedores.length ? await leerGastoDeNomina(trx, acreedores, sumarDias(hoy, -42)) : null;
  // Una cuenta, una nómina: un contrato semanal ES la nómina de su cuenta (lo cierran el pago del banco y el gasto de esa
  // cuenta). Un segundo renglón semanal sobre la misma cuenta la apartaría dos veces: aparta el de la serie de nómina de la
  // cuenta (el que propone el banco) o, si no hay, el primero; los demás se omiten y dicen por qué (revisión del PR, 2026-12-10).
  const apartaLaCuenta = new Map<string, RenglonSemanal>();
  for (const r of renglones) {
    const ya = apartaLaCuenta.get(r.cuenta);
    if (!ya || (r.series_key === serieDeNomina(r.cuenta) && ya.series_key !== serieDeNomina(r.cuenta))) apartaLaCuenta.set(r.cuenta, r);
  }

  for (const r of renglones) {
    const cuenta = nomina.get(r.cuenta) ?? { pagos: [], cheques: 0, total: 0 };
    const estimado = estimarProvision(cuenta.pagos, cerrados);
    const metodo = metodoDeLaNomina(cuenta.cheques, cuenta.total);
    const quienAparta = apartaLaCuenta.get(r.cuenta);
    // Su día de esta semana ya pasó: no entra (lo cierra `cerrarProvisionesDeNomina`). La misma regla que el texto de «al confirmar».
    for (const { periodo, fecha } of provisionesPorProgramar(hoy, r.day_from)) {
      const omitir = (motivo: string) => out.omitidas.push({ contrato_id: r.contrato_id, renglon_id: r.renglon_id, periodo, motivo });
      if (quienAparta && quienAparta.renglon_id !== r.renglon_id) {
        omitir(`La nómina de esta cuenta ya la aparta «${quienAparta.description}»: un segundo renglón semanal la apartaría dos veces.`);
        continue;
      }
      if (yaEstan.has(`${r.renglon_id}|${periodo}`)) { out.ya_estaban++; continue; }
      if (r.inicio && fecha < r.inicio) { omitir('El contrato todavía no empieza.'); continue; }
      if (r.fin && fecha > r.fin) { omitir('El contrato ya terminó.'); continue; }
      const g = gastoDeLaSemana(gasto, r.kepler_creditor_code, periodo);
      if (g.esperadas?.length && g.esperadas.every((s) => g.conGasto.includes(s))) { omitir('El gasto de esa semana ya está en Kepler.'); continue; }

      let importe: number;
      if (r.amount_rule === 'fijo') importe = redondo(Number(r.fixed_amount) * Math.max(1, r.charges_per_period));
      else if (r.amount_rule === 'estimado') importe = estimado.importe;
      else { omitir('Un contrato semanal no lleva tabla de amortización.'); continue; }
      if (!(importe > 0)) {
        omitir(`La cuenta no pagó nómina los viernes ${cerrados.join(', ')}: no hay con qué estimar (DCR7).`);
        continue;
      }

      await trx.raw(`INSERT INTO finance.payment_calendar_lots (tenant_id, lot_date) VALUES (?, ?) ON CONFLICT (tenant_id, lot_date) DO NOTHING`, [tenantId, fecha]);
      const lote = await trx('finance.payment_calendar_lots').where({ tenant_id: tenantId, lot_date: fecha }).first('id', 'status') as { id: string; status: string };
      if (ESTADOS_DIA_AUTORIZADO.includes(lote.status)) { omitir(`El ${fecha} ya se autorizó completo: no admite pagos nuevos.`); continue; }

      const firma = autorizadoPorContrato(r.contrato_id);
      const semana = periodo.slice(6);
      const [fc] = await trx('finance.financial_commitments').insert({
        tenant_id: tenantId, concept: `${r.description} · semana ${semana}`, subtype: subtipoDelCargo(r.kind, r.concept), beneficiary: r.creditor_name,
        bank_account_id: r.cuenta, original_amount: importe, original_due_date: fecha, status: 'pending', is_critical: false,
        authorized_by: firma, authorized_at: r.confirmed_at,
        notes: r.amount_rule === 'estimado' ? notaDeProvision({ viernes_usados: estimado.viernes, metodo }) : 'Provisión de importe fijo del contrato semanal.',
        contract_id: r.contrato_id, contract_line_id: r.renglon_id, period: periodo, amount_basis: r.amount_rule,
        created_by: actor, updated_by: actor,
      }).returning('id');
      const [a] = await trx('finance.payment_allocations').insert({
        tenant_id: tenantId, lot_id: lote.id, classification: 'compromiso_financiero', amount_assigned: importe, status: 'pending',
        payment_method: metodo, bank_account_id: r.cuenta, destination_account_text: metodo === 'transferencia' ? DESTINO_DE_LA_NOMINA : null,
        authorized_by: firma, authorized_at: trx.fn.now(),
        notes: 'Provisión de nómina: aparta el dinero del viernes; se cierra sola con lo que pague el banco o cuando las sucursales pasen su gasto (DCR12).',
        created_by: actor, updated_by: actor,
      }).returning('id');
      const commitmentId = (fc as { id: string }).id, allocationId = (a as { id: string }).id;
      await trx('finance.payment_allocation_items').insert({
        tenant_id: tenantId, allocation_id: allocationId, obligation_source: 'financial_commitment', obligation_id: commitmentId, applied_amount: importe,
      });
      await trx('finance.payment_allocation_history').insert({
        tenant_id: tenantId, allocation_id: allocationId, event: EVENTO_PROGRAMADO_POR_CONTRATO, status_from: null, status_to: 'pending', created_by: actor,
        detail: JSON.stringify({ regla: 'PGP.215', contrato: r.contrato_id, renglon: r.renglon_id, periodo, fecha, estimado: importe, base: r.amount_rule, metodo,
          ...(r.amount_rule === 'estimado' ? { viernes: estimado.viernes } : {}) }),
      });
      await recalcularObligacion(trx, 'financial_commitment', commitmentId);
      out.generadas.push({ contrato_id: r.contrato_id, renglon_id: r.renglon_id, periodo, fecha, importe, metodo, allocation_id: allocationId });
    }
  }
  return out;
}

// ─── Cerrar (DCR12) ──────────────────────────────────────────────────────────────────────────────

/**
 * Por qué se retiró una provisión. ⚠️ Una provisión NO es un pago (corregido el 2026-11-30, al medir que Tesorería ya
 * programa en el Calendario cada gasto de nómina y lo marca pagado): al cerrarse se RETIRA con su motivo, nunca se marca
 * pagada ni se queda con las salidas del banco, que son de los pagos reales.
 */
export type CierreDeProvision = 'pagada_por_el_banco' | 'cubierta_por_el_gasto' | 'cubierta_por_lo_programado' | 'marcada_pagada_a_mano';
export interface ProvisionCerrada { allocation_id: string; periodo: string; accion: CierreDeProvision; faltan: string[] }
export interface ResultadoCierreNomina {
  revisadas: number;
  cerradas: ProvisionCerrada[];
  /** Lo que falta apartar cambió: el banco ya pagó parte de la semana o Tesorería ya programó parte de la nómina real. */
  ajustadas: { allocation_id: string; periodo: string; antes: number; despues: number }[];
  /** Pasado su día, sin pago del banco ni gasto completo: se quedan y dicen qué falta. */
  vencidas: { allocation_id: string; periodo: string; faltan: string[]; gasto_medido: boolean }[];
}

export const EVENTO_PROVISION_RETIRADA = 'provision_de_nomina_retirada';

interface ProvisionViva {
  allocation_id: string; status: 'pending' | 'executed'; asignado: number; item_id: string; commitment_id: string;
  original: number; periodo: string; base: ReglaImporteCargo; cuenta: string; fecha: string; notes: string | null; acreedor: string | null;
  estimado: number | null;
}

/** La nota de la provisión: la primera línea (con qué se estimó) y su estado de hoy. */
function notaConEstado(notas: string | null, estado: string): string {
  const base = String(notas ?? '').split('\n')[0];
  return base ? `${base}\n${estado}` : estado;
}
const textoDelGasto = (faltan: readonly string[], medido: boolean): string =>
  !medido ? 'El gasto de Kepler no se pudo medir (el contrato no dice su acreedor de Kepler).'
    : faltan.length ? `Sin gasto en Kepler: ${faltan.length === 1 ? 'falta la' : 'faltan las'} ${faltan.join(', ')}.`
      : 'El gasto ya está en Kepler.';
const pesos = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export async function cerrarProvisionesDeNomina(trx: Knex.Transaction, tenantId: string, actor: string, hoy: string): Promise<ResultadoCierreNomina> {
  await trx.raw(`SELECT pg_advisory_xact_lock(hashtext(?))`, [`pgp215:cerrar:${tenantId}`]);
  const out: ResultadoCierreNomina = { revisadas: 0, cerradas: [], ajustadas: [], vencidas: [] };
  const vivas = (await trx.raw(`
    SELECT a.id::text AS allocation_id, a.status, a.amount_assigned::float AS asignado,
           i.id::text AS item_id, fc.id::text AS commitment_id, fc.original_amount::float AS original, fc.period AS periodo,
           fc.amount_basis AS base, a.bank_account_id::text AS cuenta, to_char(fc.original_due_date, 'YYYY-MM-DD') AS fecha, fc.notes,
           c.kepler_creditor_code AS acreedor,
           (SELECT (h.detail ->> 'estimado')::float FROM finance.payment_allocation_history h
             WHERE h.allocation_id = a.id AND h.event = '${EVENTO_PROGRAMADO_POR_CONTRATO}' ORDER BY h.created_at LIMIT 1) AS estimado
      FROM finance.payment_allocations a
      JOIN finance.payment_allocation_items i ON i.allocation_id = a.id AND i.obligation_source = 'financial_commitment'
      JOIN finance.financial_commitments fc ON fc.id = i.obligation_id AND fc.contract_id IS NOT NULL
      JOIN finance.charge_contracts c ON c.id = fc.contract_id
     WHERE a.tenant_id = ? AND fc.period ~ ${PERIODO_SEMANAL} AND a.bank_account_id IS NOT NULL
       AND (a.status = 'pending' OR (a.status = 'executed' AND fc.original_due_date >= ?::date))
     ORDER BY fc.original_due_date, a.id`, [tenantId, sumarDias(hoy, -DIAS_PARA_ANOTAR_EL_GASTO)])).rows as ProvisionViva[];
  out.revisadas = vivas.length;
  if (!vivas.length) return out;

  const fechas = vivas.map((p) => p.fecha).sort();
  const salidas = await leerNominaDelBanco(trx, tenantId, sumarDias(fechas[0], -6), fechas[fechas.length - 1], [...new Set(vivas.map((p) => p.cuenta))]);
  // Las salidas que ya casó un pago real (la nómina programada y pagada en el Calendario) no son «lo que el banco pagó
  // por fuera»: ese pago ya cuenta como programado. Contarlas dos veces dejaría la provisión corta.
  const ligadas = new Set(((await trx.raw(SQL_SALIDAS_LIGADAS, [tenantId])).rows as { id: string }[]).map((r) => r.id));
  const acreedores = [...new Set(vivas.map((p) => p.acreedor).filter((a): a is string => !!a))];
  const gasto = acreedores.length ? await leerGastoDeNomina(trx, acreedores, sumarDias(fechas[0], -42)) : null;
  const semanas = vivas.map((p) => gastoDeLaSemana(gasto, p.acreedor, p.periodo));
  const programada = await leerNominaProgramada(trx, tenantId, [...new Set(semanas.flatMap((g) => g.llaves))]);

  /** Retira la provisión: el pago y su compromiso quedan cancelados con el motivo; la bitácora dice con qué se cerró. */
  const retirar = async (p: ProvisionViva, accion: CierreDeProvision, nota: string, detalle: Record<string, unknown>) => {
    const n = await trx('finance.payment_allocations').where({ tenant_id: tenantId, id: p.allocation_id }).whereIn('status', ['pending', 'executed'])
      .update({ status: 'cancelled', updated_by: actor, updated_at: trx.fn.now() });
    if (!n) return;
    await trx('finance.payment_allocation_history').insert({
      tenant_id: tenantId, allocation_id: p.allocation_id, event: EVENTO_PROVISION_RETIRADA, status_from: p.status, status_to: 'cancelled', created_by: actor,
      detail: JSON.stringify({ regla: 'PGP.215', motivo: accion, periodo: p.periodo, apartado: p.asignado, estimado: p.estimado, ...detalle }),
    });
    await trx('finance.financial_commitments').where({ id: p.commitment_id }).update({ status: 'cancelled', notes: notaConEstado(p.notes, nota), updated_by: actor, updated_at: trx.fn.now() });
    await recalcularObligacion(trx, 'financial_commitment', p.commitment_id);
    out.cerradas.push({ allocation_id: p.allocation_id, periodo: p.periodo, accion, faltan: (detalle['faltan'] as string[] | undefined) ?? [] });
  };

  for (let k = 0; k < vivas.length; k++) {
    const p = vivas[k];
    const g = semanas[k];
    // Una provisión no se paga: si alguien la marcó pagada, se retira (la nómina real va en sus propios pagos).
    if (p.status === 'executed') {
      await retirar(p, 'marcada_pagada_a_mano', `Retirada el ${hoy}: una provisión no se paga; la nómina real va en sus propios pagos.`, {});
      continue;
    }
    const ventana = salidas.filter((s) => s.cuenta === p.cuenta && s.fecha >= sumarDias(p.fecha, -6) && s.fecha <= p.fecha && !ligadas.has(s.id));
    const pagado = redondo(ventana.reduce((t, s) => t + s.importe, 0));
    const deLaCuenta = programada.get(p.cuenta);
    const programado = redondo(g.llaves.reduce((t, l) => t + (deLaCuenta?.get(l) ?? 0), 0));
    const d = decidirProvision({ hoy, viernes: p.fecha, estimado: p.estimado ?? p.original, pagado, programado, esperadas: g.esperadas, conGasto: g.conGasto });
    const detalle = { pagado, programado, faltan: d.faltan, gasto_medido: d.gasto_medido, salidas: ventana.map((s) => s.id) };

    if (d.accion === 'pagada_por_el_banco') {
      await retirar(p, d.accion, `Retirada el ${hoy}: el banco ya pagó ${pesos(pagado)} de nómina de esta semana desde la cuenta. ${textoDelGasto(d.faltan, d.gasto_medido)}`, detalle);
      continue;
    }
    if (d.accion === 'cubierta_por_el_gasto') {
      await retirar(p, d.accion, `Retirada el ${hoy}: las ${g.conGasto.length} sucursales pasaron su nómina de la semana ${p.periodo.slice(6)} en Kepler (DCR3).`, detalle);
      continue;
    }
    if (d.accion === 'cubierta_por_lo_programado') {
      await retirar(p, d.accion, `Retirada el ${hoy}: la nómina real de esta semana ya está programada en el Calendario desde la cuenta (${pesos(programado)}).`, detalle);
      continue;
    }

    // Apartar: lo estimado menos lo que el banco ya pagó y lo que Tesorería ya programó de la nómina real.
    if (Math.abs(d.importe - p.asignado) > 0.005) {
      await ajustarImporteEstimado(trx, actor, p, d.importe);
      await trx('finance.payment_allocation_history').insert({
        tenant_id: tenantId, allocation_id: p.allocation_id, event: EVENTO_RECALCULADO_POR_CONTRATO, status_from: 'pending', status_to: 'pending', created_by: actor,
        detail: JSON.stringify({ regla: 'PGP.215', periodo: p.periodo, antes: p.asignado, despues: d.importe, estimado: p.estimado, pagado, programado, salidas: ventana.map((s) => s.id) }),
      });
      out.ajustadas.push({ allocation_id: p.allocation_id, periodo: p.periodo, antes: p.asignado, despues: d.importe });
    }
    if (hoy > p.fecha) {
      const nota = notaConEstado(p.notes, `Vencida: el banco no ha pagado nómina de esta semana desde la cuenta. ${textoDelGasto(d.faltan, d.gasto_medido)}`);
      if (nota !== p.notes) await trx('finance.financial_commitments').where({ id: p.commitment_id }).update({ notes: nota, updated_by: actor, updated_at: trx.fn.now() });
      out.vencidas.push({ allocation_id: p.allocation_id, periodo: p.periodo, faltan: d.faltan, gasto_medido: d.gasto_medido });
    }
  }
  return out;
}
