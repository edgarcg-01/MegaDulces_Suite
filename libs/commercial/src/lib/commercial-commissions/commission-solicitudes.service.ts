import { Injectable } from '@nestjs/common';
import { TenantKnexService, TenantContextService } from '@megadulces/platform-core';

/** Un renglón tecleado: el monto y dónde se cargó. NO dice a quién se paga (no hay columna). */
export interface RenglonTecleado {
  line_no: number;
  amount: number;
  project_code: string | null;
  department_code: string | null;
}

/** `[RD.C2.4]` Una solicitud de gasto de comisiones tecleada en la catorcena, con sus renglones. */
export interface SolicitudTecleada {
  proof_id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  status: string;
  created_at: string;
  comentarios: string | null;
  /** Lo que dice la cabecera. Se entrega aparte de la suma de renglones para que no se presuman iguales. */
  importe: number | null;
  kepler_expense_folio: string | null;
  kepler_expense_status: string | null;
  renglones: RenglonTecleado[];
}

/** La fila de `analytics.v_rd_commission_solicitudes_tecleadas` tal como la devuelve la consulta. */
export interface FilaTecleada {
  proof_id: string;
  folio_solicitud: string | null;
  sucursal: string | null;
  status: string;
  created_at: string;
  comentarios: string | null;
  importe: number | string | null;
  kepler_expense_folio: string | null;
  kepler_expense_status: string | null;
  line_no: number;
  amount: number | string;
  project_code: string | null;
  department_code: string | null;
}

/**
 * Agrupa las filas de la vista (una por renglón) en solicitudes, con los renglones en el orden en
 * que se capturaron. El orden importa: es lo único que permite poner un renglón tecleado frente a
 * una persona, porque el renglón no la nombra.
 *
 * ⛔ No empareja ni adivina a qué grupo de la corrida pertenece cada solicitud: el proyecto y el
 * departamento no son estables por sucursal y tipo (medido el 2026-12-20), así que eso lo elige
 * quien compara, en la pantalla.
 */
export function agruparTecleadas(filas: FilaTecleada[]): SolicitudTecleada[] {
  const porId = new Map<string, SolicitudTecleada>();
  for (const f of filas) {
    let s = porId.get(f.proof_id);
    if (!s) {
      s = {
        proof_id: f.proof_id,
        folio_solicitud: f.folio_solicitud,
        sucursal: f.sucursal,
        status: f.status,
        created_at: f.created_at,
        comentarios: f.comentarios,
        importe: f.importe == null ? null : Number(f.importe),
        kepler_expense_folio: f.kepler_expense_folio,
        kepler_expense_status: f.kepler_expense_status,
        renglones: [],
      };
      porId.set(f.proof_id, s);
    }
    s.renglones.push({
      line_no: Number(f.line_no),
      amount: Number(f.amount),
      project_code: f.project_code,
      department_code: f.department_code,
    });
  }
  const out = [...porId.values()];
  for (const s of out) s.renglones.sort((a, b) => a.line_no - b.line_no);
  // Por sucursal y folio: así se leen en Kepler. Las que no tienen folio (rechazadas) al final.
  out.sort((a, b) =>
    (a.sucursal ?? '').localeCompare(b.sucursal ?? '')
    || (a.folio_solicitud ?? '\uffff').localeCompare(b.folio_solicitud ?? '\uffff'));
  return out;
}

/**
 * `[RD.C2.4]` Lo que Prevención tecleó para pagar una catorcena, para ponerlo junto a lo que la
 * Suite habría generado. Sólo lee: es la rebanada de ensayo y nada se escribe, ni aquí ni en Kepler.
 *
 * Lee la vista de `analytics` y no las tablas de Finanzas: Comercial no importa Finanzas (ADR-028).
 */
@Injectable()
export class CommissionSolicitudesService {
  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
  ) {}

  async tecleadasDelPeriodo(periodId: string): Promise<SolicitudTecleada[]> {
    const tenantId = this.tenantCtx.requireTenantId();
    const { rows } = await this.tk.run(async (trx) => trx.raw(
      `SELECT proof_id::text proof_id, folio_solicitud, sucursal, status,
              to_char(created_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') created_at,
              comentarios, importe::float8 importe, kepler_expense_folio, kepler_expense_status,
              line_no, amount::float8 amount, project_code, department_code
         FROM analytics.v_rd_commission_solicitudes_tecleadas
        WHERE tenant_id = ? AND period_id = ?`, [tenantId, periodId]));
    return agruparTecleadas(rows as FilaTecleada[]);
  }
}
