import { Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import type { Knex } from 'knex';
import { TenantKnexService, TenantContextService, todayMx } from '@megadulces/platform-core';
import {
  COMMISSION_EXPENSE_REQUEST_PORT, type CommissionExpenseRequestPort, type LineaParaSolicitud,
} from '@megadulces/contracts';
import {
  ACREEDOR_COMISIONES, CONCEPTO_COMISIONES, MINUTOS_PROCESANDO_VENCIDO, comentarioDeComision, folioDeRecibo,
  idClienteDe, planDeGeneracion, type DestinoParaGenerar, type EstadoGeneracion,
} from './commission-generacion.logic';
import { reciboDeComisionPdf } from './commission-recibo.pdf';

const TIPO_INTERRUPTOR = 'comisiones_solicitudes';

export interface SolicitudGenerada {
  id: string;
  group_key: string;
  sucursal: string | null;
  project_code: string | null;
  department_code: string | null;
  total: number;
  renglones: number;
  status: EstadoGeneracion;
  motivo: string | null;
  expense_proof_id: string | null;
  folio_solicitud: string | null;
  kepler_request_status: string | null;
  attempts: number;
  updated_at: string;
  /** Minutos desde el último cambio: un `procesando` viejo ya no lo procesa nadie. */
  hace_min: number;
}

export interface GeneracionDeLaCorrida {
  run_id: string;
  /** Falso si la catorcena se pagó antes de que la Suite generara (ésas las tecleó Prevención). */
  genera: boolean;
  solicitudes: SolicitudGenerada[];
}

const fecha = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? '').slice(0, 10));
const dmy = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

/**
 * `[RD.C1.7]` / `[RD.C2.8]` **Autorizar la catorcena genera y firma sus solicitudes de gasto.**
 *
 * 1. `encolar` corre DENTRO de la transacción que aprueba (ley 6): escribe una fila por zona y tipo en la bandeja
 *    `commercial.commission_request_generations`, `pendiente` o `no_generada` con su motivo. Si la aprobación se
 *    deshace, la bandeja también.
 * 2. `procesar` corre después del commit: toma las filas, arma el recibo y pide cada solicitud por el puerto de
 *    Finanzas, que la crea a nombre de quien revisó y la firma a nombre de quien autorizó. La firma es la que la
 *    escribe en Kepler (interruptor `solicitud_gasto`). Un fallo queda dicho y se reintenta con un botón.
 *
 * Repetir no duplica: el id del vale es estable por corrida y grupo (`idClienteDe`).
 */
@Injectable()
export class CommissionGeneracionService {
  private readonly logger = new Logger(CommissionGeneracionService.name);

  constructor(
    private readonly tk: TenantKnexService,
    private readonly tenantCtx: TenantContextService,
    @Optional() @Inject(COMMISSION_EXPENSE_REQUEST_PORT) private readonly finanzas?: CommissionExpenseRequestPort,
  ) {}

  /** Dentro de la transacción que aprueba. Devuelve cuántos grupos quedaron por pedir. */
  async encolar(trx: Knex.Transaction, runId: string): Promise<number> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId;
    if (!(await trx.schema.withSchema('commercial').hasTable('commission_request_generations'))) {
      this.logger.warn('[RD.C1.7] falta la migración de la bandeja: la aprobación sigue sin generar solicitudes');
      return 0;
    }
    const p = (await trx.raw(
      `SELECT p.id, p.genera_solicitudes, to_char(p.pay_date, 'YYYY-MM-DD') pay_date
         FROM commercial.commission_runs r JOIN commercial.commission_periods p ON p.id = r.period_id
        WHERE r.id = ? AND r.tenant_id = ?`, [runId, tenantId])).rows[0] as { id: string; genera_solicitudes: boolean; pay_date: string } | undefined;
    if (!p) throw new NotFoundException(`Corrida ${runId} no existe`);
    if (!p.genera_solicitudes) return 0;

    const lines = (await trx('commercial.commission_run_lines').where({ run_id: runId }).whereNull('deleted_at')
      .select('route_code', 'zona', 'beneficiario', 'beneficiario_nombre', 'a_pagar', 'motivo_no_pago')) as LineaParaSolicitud[];
    const destinos = new Map<string, DestinoParaGenerar>(((await trx.raw(
      `SELECT DISTINCT ON (group_key) group_key, sucursal, project_code, department_code
         FROM commercial.commission_request_destinations
        WHERE tenant_id = ? AND valid_from <= ?::date
        ORDER BY group_key, valid_from DESC, created_at DESC, id DESC`, [tenantId, p.pay_date])).rows as Array<DestinoParaGenerar & { group_key: string }>)
      .map((d) => [d.group_key, d]));
    const sw = new Map<string, boolean>(((await trx.raw(
      `SELECT sucursal, encendida FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`,
      [tenantId, TIPO_INTERRUPTOR])).rows as Array<{ sucursal: string; encendida: boolean }>).map((r) => [r.sucursal, r.encendida]));

    const plan = planDeGeneracion(lines, destinos, (s) => sw.get(s) === true, todayMx());
    if (!plan.length) return 0;
    await trx('commercial.commission_request_generations').insert(plan.map((g) => ({
      tenant_id: tenantId, period_id: p.id, run_id: runId, group_key: g.group_key,
      sucursal: g.sucursal, project_code: g.project_code, department_code: g.department_code,
      total: g.total, renglones: g.renglones, detalle: JSON.stringify(g.detalle),
      id_cliente: idClienteDe(tenantId, runId, g.group_key), status: g.status, motivo: g.motivo,
      created_by: userId, updated_by: userId,
    }))).onConflict(['tenant_id', 'run_id', 'group_key']).ignore();
    const n = plan.filter((g) => g.status === 'pendiente').length;
    this.logger.log(`[RD.C1.7] corrida ${runId}: ${n} solicitud(es) por pedir, ${plan.length - n} sin generar`);
    return n;
  }

  /**
   * Pide y firma las solicitudes pendientes de la corrida. Con `reintentar`, también las que fallaron y las que
   * se quedaron «procesando» más de `MINUTOS_PROCESANDO_VENCIDO` (la API se reinició a medio camino).
   */
  async procesar(runId: string, opts: { reintentar?: boolean } = {}): Promise<GeneracionDeLaCorrida> {
    const tenantId = this.tenantCtx.requireTenantId();
    const userId = this.tenantCtx.get()?.userId ?? null;
    // El candado de la corrida (FOR SHARE) ordena este reclamo contra un «anular» que corra a la vez: si anular va
    // primero, aquí ya no se toma nada; si va después, su disparador ve las filas «procesando» y no la anula.
    const tomadas = await this.tk.run(async (trx) => {
      const viva = (await trx.raw(
        `SELECT 1 FROM commercial.commission_runs WHERE tenant_id = ? AND id = ? AND status IN ('aprobado', 'pagado') FOR SHARE`,
        [tenantId, runId])).rows.length > 0;
      if (!viva) return [];
      return (await trx.raw(
        `UPDATE commercial.commission_request_generations
            SET status = 'procesando', attempts = attempts + 1, updated_at = now(), updated_by = ?
          WHERE tenant_id = ? AND run_id = ?
            AND (status = 'pendiente'
                 ${opts.reintentar ? `OR status = 'fallo' OR (status = 'procesando' AND updated_at < now() - interval '${MINUTOS_PROCESANDO_VENCIDO} minutes')` : ''})
          RETURNING id, group_key, sucursal, project_code, department_code, total::float8 total, detalle, id_cliente`,
        [userId, tenantId, runId])).rows as Array<{ id: string; group_key: string; sucursal: string; project_code: string;
          department_code: string; total: number; detalle: Array<{ route_code: string; persona: string; importe: number }>; id_cliente: string }>;
    });
    if (!tomadas.length) return this.leer(runId);

    const ctx = await this.tk.run(async (trx) => (await trx.raw(
      `SELECT p.period_no, p.anio, to_char(p.date_from, 'YYYY-MM-DD') del, to_char(p.date_to, 'YYYY-MM-DD') al,
              to_char(p.pay_date, 'YYYY-MM-DD') pago,
              to_char(r.approved_at AT TIME ZONE 'America/Mexico_City', 'DD/MM/YYYY') autorizado_el,
              coalesce(nullif(btrim(ua.nombre), ''), ua.username) autorizo_nombre, ua.username autorizo_usuario,
              coalesce(nullif(btrim(ur.nombre), ''), ur.username) reviso_nombre, ur.username reviso_usuario
         FROM commercial.commission_runs r
         JOIN commercial.commission_periods p ON p.id = r.period_id
         LEFT JOIN identity.users ua ON ua.id = r.approved_by
         LEFT JOIN LATERAL (
           SELECT created_by FROM commercial.commission_run_reviews v
            WHERE v.tenant_id = r.tenant_id AND v.run_id = r.id AND v.verdict = 'visto_bueno'
            ORDER BY v.created_at DESC LIMIT 1) rv ON true
         LEFT JOIN identity.users ur ON ur.id = rv.created_by
        WHERE r.tenant_id = ? AND r.id = ?`, [tenantId, runId])).rows[0] as Record<string, string | number | null> | undefined);

    for (const g of tomadas) {
      let resultado: { status: 'creada' | 'fallo'; motivo?: string; expense_proof_id?: string; kepler?: string | null };
      try {
        if (!this.finanzas) throw new Error('La puerta de Finanzas para pedir solicitudes no está conectada en este servidor');
        if (!ctx?.autorizo_usuario) throw new Error('No se sabe quién autorizó la catorcena');
        if (!ctx.reviso_usuario) throw new Error('No se sabe quién de Prevención dio el visto bueno');
        const [zona, familia] = g.group_key.split('|') as [string, 'ruta_directa' | 'vecinal'];
        const periodo = Number(ctx.period_no);
        const folio = folioDeRecibo(Number(ctx.anio), periodo, zona, familia);
        const recibo = await reciboDeComisionPdf({
          folio, zona, tipo: familia === 'vecinal' ? 'Vecinal' : 'Ruta directa', periodo: String(periodo),
          del: dmy(fecha(ctx.del)), al: dmy(fecha(ctx.al)), pago: dmy(fecha(ctx.pago)),
          renglones: g.detalle, total: g.total,
          reviso: String(ctx.reviso_nombre), autorizo: String(ctx.autorizo_nombre), autorizado_el: String(ctx.autorizado_el ?? ''),
        });
        const r = await this.finanzas.pedirYFirmar({
          id_cliente: g.id_cliente, sucursal: g.sucursal, acreedor: ACREEDOR_COMISIONES,
          renglones: g.detalle.map((d) => ({
            concepto: CONCEPTO_COMISIONES, proyecto: g.project_code, departamento: g.department_code, importe: d.importe,
          })),
          comentario: comentarioDeComision(periodo, zona, familia),
          periodo_del: fecha(ctx.del), periodo_al: fecha(ctx.al), necesita_para: fecha(ctx.pago),
          comprobante: { folio, fecha: todayMx() }, recibo_pdf: recibo,
          solicitante: { nombre: String(ctx.reviso_nombre), usuario: String(ctx.reviso_usuario) },
          firmante: { nombre: String(ctx.autorizo_nombre), usuario: String(ctx.autorizo_usuario) },
        });
        resultado = { status: 'creada', expense_proof_id: r.expense_proof_id, kepler: r.kepler_request_status };
      } catch (e) {
        const motivo = String((e as { response?: { message?: unknown } })?.response?.message ?? (e as Error)?.message ?? e).slice(0, 500);
        this.logger.warn(`[RD.C1.7] solicitud ${g.group_key} de la corrida ${runId} falló: ${motivo}`);
        resultado = { status: 'fallo', motivo };
      }
      await this.tk.run((trx) => trx('commercial.commission_request_generations').where({ id: g.id }).update({
        status: resultado.status, motivo: resultado.motivo ?? null, expense_proof_id: resultado.expense_proof_id ?? null,
        kepler_request_status: resultado.kepler ?? null, updated_at: trx.fn.now(), updated_by: userId,
      }));
    }
    return this.leer(runId);
  }

  async leer(runId: string): Promise<GeneracionDeLaCorrida> {
    const tenantId = this.tenantCtx.requireTenantId();
    const out: GeneracionDeLaCorrida = await this.tk.run(async (trx) => {
      const p = (await trx.raw(
        `SELECT p.genera_solicitudes FROM commercial.commission_runs r JOIN commercial.commission_periods p ON p.id = r.period_id
          WHERE r.tenant_id = ? AND r.id = ?`, [tenantId, runId])).rows[0] as { genera_solicitudes?: boolean } | undefined;
      if (!p) throw new NotFoundException(`Corrida ${runId} no existe`);
      const r = await trx.raw(
        `SELECT g.id, g.group_key, g.sucursal, g.project_code, g.department_code, g.total::float8 total, g.renglones,
                g.status, g.motivo, g.expense_proof_id, NULL::text folio_solicitud, g.kepler_request_status, g.attempts,
                to_char(g.updated_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI:SS') updated_at,
                floor(extract(epoch FROM now() - g.updated_at) / 60)::int hace_min
           FROM commercial.commission_request_generations g
          WHERE g.tenant_id = ? AND g.run_id = ?
          ORDER BY g.group_key`, [tenantId, runId]);
      return { run_id: runId, genera: p.genera_solicitudes === true, solicitudes: r.rows as SolicitudGenerada[] };
    });
    // El folio y cómo va en Kepler los dice Finanzas, que es su dueña (ley 7): no se lee su tabla.
    const ids = out.solicitudes.map((s) => s.expense_proof_id).filter((x): x is string => !!x);
    if (ids.length && this.finanzas) {
      try {
        const e = new Map((await this.finanzas.estados(ids)).map((x) => [x.expense_proof_id, x]));
        for (const s of out.solicitudes) {
          const x = s.expense_proof_id ? e.get(s.expense_proof_id) : undefined;
          if (x) { s.folio_solicitud = x.folio_solicitud; s.kepler_request_status = x.kepler_request_status ?? s.kepler_request_status; }
        }
      } catch (err) {
        this.logger.warn(`[RD.C1.7] no se pudo leer el estado en Finanzas de la corrida ${runId}: ${(err as Error)?.message ?? err}`);
      }
    }
    return out;
  }
}
