/**
 * `[CAH.1.4d]` **La lectura del recibo de nómina para la caja de ahorro, en UN lugar** (ley 9).
 *
 * Salió de `caja-de-ahorro.service.ts` cuando los abonos del préstamo necesitaron leer el mismo
 * recibo: dos consultas con sus propias columnas son cómo la semana y el préstamo empiezan a contar
 * universos distintos. Las columnas, la forma del renglón y «hasta dónde llegó el dato» viven aquí;
 * cada servicio pone sólo su \`WHERE\`.
 */
import type { Knex } from 'knex';
import {
  CONCEPTO_PRESTAMO, CONCEPTOS_DE_CAJA_DE_AHORRO, REPO_NOMINA_VIGENTE, SQL_REPO_VIGENTE,
  derivarSemanaDeAhorro, sabadoDeLaSemana, type RenglonDeRecibo, type SemanaDelRecibo,
} from '@megadulces/hr';

/** Las columnas de un renglón de `contpaqi_ods.v_nomina_detalle_concepto` (alias `d`), ya como texto. */
export const COLUMNAS_DEL_RENGLON = `d.source_repo, d.employee_code, d.payroll_doc::text AS payroll_doc, d.concept_code,
              d.amount::text AS amount,
              to_char(d.period_from,'YYYY-MM-DD') AS period_from,
              to_char(d.period_to,'YYYY-MM-DD')   AS period_to,
              to_char(d.paid_on,'YYYY-MM-DD')     AS paid_on,
              d.payroll_type, d.periodicity`;

/** Los renglones del ODS y, aparte, cómo se llama cada persona. */
export interface Lectura { renglones: RenglonDeRecibo[]; nombres: Map<string, string> }

export function aLectura(rows: Record<string, string | null>[]): Lectura {
  const nombres = new Map<string, string>();
  const renglones = rows.map((r) => {
    const code = String(r['employee_code']);
    if (r['full_name']) nombres.set(code, String(r['full_name']));
    return {
      sourceRepo: String(r['source_repo']), employeeCode: code, payrollDoc: String(r['payroll_doc']),
      conceptCode: String(r['concept_code']), amount: String(r['amount']),
      periodFrom: String(r['period_from']), periodTo: String(r['period_to']), paidOn: String(r['paid_on']),
      payrollType: String(r['payroll_type']), periodicity: String(r['periodicity']),
    };
  });
  return { renglones, nombres };
}

/**
 * Hasta dónde llegó el dato. ⛔ Sin esto, una semana sin renglones se leería como «nadie ahorró»
 * (o «no abonó») cuando lo que pasa es que la carga del recibo no ha llegado.
 */
export async function ultimoDatoDelRecibo(trx: Knex.Transaction): Promise<{ ultimaSemanaConDato: string | null; datoRecibidoEl: string | null }> {
  const { rows } = await trx.raw(
    `SELECT to_char(max(d.period_from),'YYYY-MM-DD') AS ultimo,
            max(d.synced_at)::text AS recibido
       FROM contpaqi_ods.v_nomina_detalle_concepto d
      WHERE d.${SQL_REPO_VIGENTE} AND d.concept_code = ANY(?)`,
    [REPO_NOMINA_VIGENTE, [...CONCEPTOS_DE_CAJA_DE_AHORRO]],
  );
  const u = rows[0]?.ultimo as string | null;
  let semana: string | null = null;
  if (u) { try { semana = sabadoDeLaSemana(u); } catch { semana = null; } }
  return { ultimaSemanaConDato: semana, datoRecibidoEl: (rows[0]?.recibido as string) ?? null };
}

/**
 * Lo que el recibo descontó de PRÉSTAMO (\`057\`) a cada persona desde un sábado, semana por semana,
 * con la MISMA derivación que asienta la semana (\`derivarSemanaDeAhorro\`: copias fuera, conflictos
 * declarados). Una semana con conflicto llega con \`cobradoMinor: null\` y su motivo.
 */
export async function prestamoEnElRecibo(trx: Knex.Transaction, empleados: readonly string[], desde: string): Promise<Map<string, SemanaDelRecibo[]>> {
  const porPersona = new Map<string, SemanaDelRecibo[]>();
  if (!empleados.length) return porPersona;
  const { rows } = await trx.raw(
    `SELECT ${COLUMNAS_DEL_RENGLON}
       FROM contpaqi_ods.v_nomina_detalle_concepto d
      WHERE d.${SQL_REPO_VIGENTE}
        AND d.concept_code = ?
        AND d.employee_code = ANY(?)
        AND d.period_from >= ?::date
      ORDER BY d.employee_code`,
    [REPO_NOMINA_VIGENTE, CONCEPTO_PRESTAMO, [...empleados], desde],
  );
  const d = derivarSemanaDeAhorro(aLectura(rows).renglones);
  const agregar = (empleado: string, s: SemanaDelRecibo) => {
    const l = porPersona.get(empleado);
    if (l) l.push(s); else porPersona.set(empleado, [s]);
  };
  for (const a of d.asientos) agregar(a.employeeCode, { sabado: a.semana, cobradoMinor: a.centavos, conflicto: null });
  for (const c of d.conflictos) if (c.semana) agregar(c.employeeCode, { sabado: c.semana, cobradoMinor: null, conflicto: c.motivo });
  for (const l of porPersona.values()) l.sort((a, b) => a.sabado.localeCompare(b.sabado));
  return porPersona;
}
